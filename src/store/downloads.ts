import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { authorizationHeader } from '@/api/client';
import { createApi, imageUrl, type Session } from '@/api/jellyfin';
import { fetchAlbumTracks, fetchArtistTracks, fetchPlaylistTracks } from '@/api/library';
import type { BaseItem } from '@/api/types';
import {
  DownloadCancelledError,
  tracksToSave,
  type DownloadBatch,
  audioExtension,
  downloadFileName,
} from '@/lib/download';
import { logger } from '@/lib/logger';
import { isAudio } from '@/lib/media';
import { resolvePlayAllLimit } from '@/lib/play-all';
import { getSession } from '@/store/auth';
import { useLibrary } from '@/store/library';
import { useSettings } from '@/store/settings';

export type DownloadRecord = {
  id: string;
  name: string;
  artists?: string[];
  /** Jellyfin artist id, so Now Playing can open the artist while offline. */
  artistId?: string;
  album?: string;
  albumId?: string;
  imageTags?: BaseItem['imageTags'];
  albumPrimaryImageTag?: string;
  runTimeTicks?: number;
  uri: string;
  /** Cover saved beside the audio. Absent when Jellyfin had no image. */
  artworkUri?: string;
  container?: string;
  bytes?: number;
  downloadedAt: string;
  ownerId?: string;
};

export type PendingDownload = {
  id: string;
  name: string;
  ownerId?: string;
};

type DownloadsState = {
  items: Record<string, DownloadRecord>;
  progress: Record<string, number>;
  pending: Record<string, PendingDownload>;
  download: (item: BaseItem) => Promise<void>;
  /** Album, playlist, artist, or one Audio item. Capped by the play-all setting. */
  downloadCollection: (item: BaseItem) => Promise<DownloadBatch>;
  /** Liked songs, same cap as play. */
  downloadLiked: () => Promise<DownloadBatch>;
  remove: (id: string) => Promise<void>;
  isDownloaded: (id: string) => boolean;
  recordFor: (id: string) => DownloadRecord | undefined;
  pruneMissing: () => Promise<void>;
};

type DownloadJob = {
  token: number;
  controller: AbortController;
};

const inflight = new Map<string, Promise<void>>();
const jobs = new Map<string, DownloadJob>();
const collections = new Map<string, Promise<DownloadBatch>>();
let nextJobToken = 0;

function beginJob(id: string): DownloadJob {
  jobs.get(id)?.controller.abort();
  const job: DownloadJob = { token: ++nextJobToken, controller: new AbortController() };
  jobs.set(id, job);
  return job;
}

function jobIsCurrent(id: string, job: DownloadJob): boolean {
  return jobs.get(id)?.token === job.token && !job.controller.signal.aborted;
}

/** A newer save owns the destination. This attempt must not delete that file. */
function jobWasReplaced(id: string, job: DownloadJob): boolean {
  const current = jobs.get(id);
  return Boolean(current && current.token !== job.token);
}

function downloadsDir(): Directory {
  const dir = new Directory(Paths.document, 'jellyfy-downloads');
  if (!dir.exists) dir.create({ idempotent: true });
  return dir;
}

function assertNative() {
  if (Platform.OS === 'web') {
    throw new Error('Downloads are available in the iOS and Android apps.');
  }
}

function deleteIfExists(uri?: string) {
  if (!uri || Platform.OS === 'web') return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The file is already gone.
  }
}

function fileExists(uri?: string): boolean {
  if (!uri || Platform.OS === 'web') return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}

function requireSession(): Session {
  const session = getSession();
  if (!session) throw new Error('Not signed in.');
  return session;
}

/**
 * Android streams the body into the destination. A failed response can leave a
 * partial file there, so covers land on a temp name and move only after the
 * bytes check out. That keeps the previous `{id}.jpg` when the new fetch fails.
 */
async function saveArtwork(
  session: Session,
  item: BaseItem,
  dir: Directory,
  signal: AbortSignal,
  token: number,
): Promise<string | undefined> {
  const url = imageUrl(session, item, 600, { tokenInQuery: false });
  if (!url || signal.aborted) return undefined;
  const finalFile = new File(dir, downloadFileName(item.id, 'jpg'));
  const partial = new File(dir, `${downloadFileName(item.id, 'jpg')}.${token}.part`);
  try {
    const saved = await File.downloadFileAsync(url, partial, {
      headers: { Authorization: authorizationHeader(session) },
      idempotent: true,
      signal,
    });
    if (signal.aborted || (saved.size ?? 0) < 32) {
      deleteIfExists(partial.uri);
      return undefined;
    }
    await saved.move(finalFile, { overwrite: true });
    return finalFile.uri;
  } catch {
    deleteIfExists(partial.uri);
    return undefined;
  }
}

function clearTransfer(id: string) {
  useDownloads.setState((state) => {
    if (!(id in state.progress) && !(id in state.pending)) return state;
    const progress = { ...state.progress };
    const pending = { ...state.pending };
    delete progress[id];
    delete pending[id];
    return { progress, pending };
  });
}

async function loadCollectionTracks(item: BaseItem): Promise<BaseItem[]> {
  if (isAudio(item)) return [item];
  const session = requireSession();
  const api = createApi(session);
  const limit = resolvePlayAllLimit(useSettings.getState().playAllLimit);
  if (item.type === 'MusicAlbum') return fetchAlbumTracks(api, item.id, limit);
  if (item.type === 'Playlist') return fetchPlaylistTracks(api, item.id, limit);
  if (item.type === 'MusicArtist') return fetchArtistTracks(api, item.id, limit);
  return [];
}

export const useDownloads = create<DownloadsState>()(
  persist(
    (set, get) => {
      const saveTracks = async (items: BaseItem[]): Promise<DownloadBatch> => {
        const plan = tracksToSave(items, (id) => get().isDownloaded(id));
        let saved = 0;
        let failed = 0;
        let cancelled = 0;
        for (const item of plan.todo) {
          try {
            await get().download(item);
            saved += 1;
          } catch (error) {
            if (error instanceof DownloadCancelledError) cancelled += 1;
            else failed += 1;
          }
        }
        return { saved, skipped: plan.skipped, failed, cancelled };
      };

      return {
        items: {},
        progress: {},
        pending: {},

        recordFor(id) {
          const record = get().items[id];
          if (!record) return undefined;
          const uid = getSession()?.userId;
          if (record.ownerId && uid && record.ownerId !== uid) return undefined;
          return record;
        },

        isDownloaded(id) {
          return Boolean(get().recordFor(id));
        },

        async pruneMissing() {
          if (Platform.OS === 'web') return;
          const items = { ...get().items };
          let changed = false;
          for (const [id, record] of Object.entries(items)) {
            if (!fileExists(record.uri)) {
              deleteIfExists(record.artworkUri);
              delete items[id];
              changed = true;
              continue;
            }
            if (record.artworkUri && !fileExists(record.artworkUri)) {
              items[id] = { ...record, artworkUri: undefined };
              changed = true;
            }
          }
          if (changed) set({ items });
        },

        async download(item) {
          assertNative();
          if (!isAudio(item)) throw new Error('Nothing to download.');
          if (item.canDownload === false) throw new Error('This item cannot be downloaded.');
          const existing = inflight.get(item.id);
          if (existing) return existing;
          const job = beginJob(item.id);
          const work = saveItem(item, job).finally(() => {
            if (inflight.get(item.id) === work) inflight.delete(item.id);
            if (jobs.get(item.id)?.token === job.token) jobs.delete(item.id);
          });
          inflight.set(item.id, work);
          return work;
        },

        downloadCollection(item) {
          const current = collections.get(item.id);
          if (current) return current;
          const job = (async () => {
            assertNative();
            if (isAudio(item) && item.canDownload === false) throw new Error('This item cannot be downloaded.');
            const tracks = await loadCollectionTracks(item);
            if (!tracks.length) throw new Error('Nothing to download.');
            return saveTracks(tracks);
          })().finally(() => {
            collections.delete(item.id);
          });
          collections.set(item.id, job);
          return job;
        },

        downloadLiked() {
          const current = collections.get('likes');
          if (current) return current;
          const job = (async () => {
            assertNative();
            const session = requireSession();
            const api = createApi(session);
            const limit = resolvePlayAllLimit(useSettings.getState().playAllLimit);
            const parentId = useLibrary.getState().musicViewId;
            const page = await api.items({
              includeItemTypes: ['Audio'],
              filters: ['IsFavorite'],
              sortBy: ['DatePlayed'],
              sortOrder: 'Descending',
              limit,
              ...(parentId ? { parentId, recursive: true } : { recursive: true }),
            });
            return saveTracks(page.items ?? []);
          })().finally(() => {
            collections.delete('likes');
          });
          collections.set('likes', job);
          return job;
        },

        async remove(id) {
          inflight.delete(id);
          const job = jobs.get(id);
          if (job) {
            jobs.delete(id);
            job.controller.abort();
          }
          const record = get().items[id];
          if (record) {
            deleteIfExists(record.uri);
            deleteIfExists(record.artworkUri);
          }
          set((state) => {
            const items = { ...state.items };
            const pending = { ...state.pending };
            const progress = { ...state.progress };
            delete items[id];
            delete pending[id];
            delete progress[id];
            return { items, pending, progress };
          });
        },
      };
    },
    {
      name: 'jellyfy.downloads',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ items: state.items }),
    }
  )
);

function downloadFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  if (/https?:|api_key|authorization/i.test(message)) return 'Could not download.';
  return message || 'Could not download.';
}

async function saveItem(item: BaseItem, job: DownloadJob) {
  const session = requireSession();
  const api = createApi(session);
  const dir = downloadsDir();
  const extension = audioExtension(item.container);
  const fileName = downloadFileName(item.id, extension);
  const file = new File(dir, fileName);
  const partial = new File(dir, `${fileName}.${job.token}.part`);
  const previous = useDownloads.getState().items[item.id];
  const signal = job.controller.signal;

  const cancelled = (): never => {
    deleteIfExists(partial.uri);
    if (!jobWasReplaced(item.id, job)) {
      deleteIfExists(file.uri);
      deleteIfExists(new File(dir, downloadFileName(item.id, 'jpg')).uri);
      clearTransfer(item.id);
    }
    throw new DownloadCancelledError();
  };

  if (!jobIsCurrent(item.id, job)) cancelled();
  useDownloads.setState((state) => ({
    progress: { ...state.progress, [item.id]: 0 },
    pending: {
      ...state.pending,
      [item.id]: { id: item.id, name: item.name ?? 'Track', ownerId: session.userId },
    },
  }));
  try {
    const downloaded = await File.downloadFileAsync(api.downloadUrl(item.id), partial, {
      headers: { Authorization: authorizationHeader(session) },
      idempotent: true,
      signal,
      onProgress: ({ bytesWritten, totalBytes }) => {
        if (!jobIsCurrent(item.id, job)) return;
        const ratio = totalBytes > 0 ? bytesWritten / totalBytes : 0;
        useDownloads.setState((state) => ({ progress: { ...state.progress, [item.id]: ratio } }));
      },
    });
    if (!jobIsCurrent(item.id, job)) cancelled();
    if (downloaded.size === 0) {
      deleteIfExists(partial.uri);
      throw new Error('Could not download.');
    }
    const bytes = downloaded.size ?? undefined;
    await downloaded.move(file, { overwrite: true });
    if (!jobIsCurrent(item.id, job)) cancelled();
    const artworkUri =
      (await saveArtwork(session, item, dir, signal, job.token)) ??
      (fileExists(previous?.artworkUri) ? previous.artworkUri : undefined);
    if (!jobIsCurrent(item.id, job)) cancelled();
    if (previous?.uri && previous.uri !== file.uri) deleteIfExists(previous.uri);
    if (previous?.artworkUri && artworkUri && previous.artworkUri !== artworkUri) deleteIfExists(previous.artworkUri);
    const record: DownloadRecord = {
      id: item.id,
      name: item.name ?? 'Track',
      artists: item.artists,
      artistId: item.artistItems?.[0]?.id ?? item.albumArtists?.[0]?.id,
      album: item.album,
      albumId: item.albumId,
      imageTags: item.imageTags,
      albumPrimaryImageTag: item.albumPrimaryImageTag,
      runTimeTicks: item.runTimeTicks,
      uri: file.uri,
      artworkUri,
      container: extension === 'audio' ? item.container : extension,
      bytes,
      downloadedAt: new Date().toISOString(),
      ownerId: session.userId,
    };
    if (!jobIsCurrent(item.id, job)) cancelled();
    let wrote = false;
    useDownloads.setState((state) => {
      if (!jobIsCurrent(item.id, job)) return state;
      wrote = true;
      const progress = { ...state.progress };
      const pending = { ...state.pending };
      delete progress[item.id];
      delete pending[item.id];
      return { items: { ...state.items, [item.id]: record }, progress, pending };
    });
    if (!wrote) cancelled();
  } catch (error) {
    deleteIfExists(partial.uri);
    if (error instanceof DownloadCancelledError || signal.aborted || !jobIsCurrent(item.id, job)) {
      if (!jobWasReplaced(item.id, job)) {
        deleteIfExists(file.uri);
        deleteIfExists(new File(dir, downloadFileName(item.id, 'jpg')).uri);
        clearTransfer(item.id);
      }
      throw error instanceof DownloadCancelledError ? error : new DownloadCancelledError();
    }
    clearTransfer(item.id);
    logger.warn('Download failed', { itemId: item.id, message: downloadFailure(error) });
    throw error;
  }
}
