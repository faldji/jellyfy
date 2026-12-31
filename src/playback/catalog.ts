import { createApi, type Session } from '@/api/jellyfin';
import { fetchAlbumTracks, fetchArtistTracks, fetchPlaylistTracks } from '@/api/library';
import { emitNet } from '@/api/net';
import { COLLECTION_PAGE, takeLoadedPages } from '@/api/paging';
import { queryClient } from '@/api/query';
import { queryKeys } from '@/api/query-keys';
import { fetchSrNext, fetchSrRadio, hydrateSrTracks, isSrEnabled } from '@/api/sr';
import type { BaseItem } from '@/api/types';
import { normId, sameId } from '@/lib/ids';
import { isAudio } from '@/lib/media';
import { rankPopularTracks, songKey } from '@/lib/popular-tracks';

type Paged = { pages?: { items?: BaseItem[] | null; totalRecordCount?: number }[] };

/** Pages already scrolled, or a previous play of this same cap. */
export function cachedCollection(pagesKey: readonly unknown[], playKey: readonly unknown[], limit: number): BaseItem[] | null {
  const paged = queryClient.getQueryData<Paged>(pagesKey);
  const fromPages = takeLoadedPages(paged?.pages, limit, COLLECTION_PAGE);
  if (fromPages) return fromPages;
  const played = queryClient.getQueryData<BaseItem[]>(playKey);
  return played ? played.slice(0, limit) : null;
}

export async function loadTracksForItem(session: Session, item: BaseItem, limit: number): Promise<BaseItem[]> {
  const api = createApi(session);
  const userId = session.userId;
  if (item.type === 'Playlist') {
    const cached = cachedCollection(
      queryKeys.playlistItems.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.playlistItems.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Playlists/${item.id}/Items`, ms: 0, cacheHit: true });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.playlistItems.play(userId, item.id, limit),
      queryFn: () => fetchPlaylistTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  if (item.type === 'MusicAlbum') {
    const cached = cachedCollection(
      queryKeys.albumTracks.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.albumTracks.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'album-play' });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.albumTracks.play(userId, item.id, limit),
      queryFn: () => fetchAlbumTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  if (item.type === 'MusicArtist') {
    const cached = cachedCollection(
      queryKeys.artistTracks.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.artistTracks.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'artist-play' });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.artistTracks.play(userId, item.id, limit),
      queryFn: () => fetchArtistTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  return [];
}

/** The artist, album or track a radio or mix queue was started from. */
export function mixSeedId(contextId?: string | null): string | null {
  const match = /^(?:radio|mix):(.+)$/.exec(contextId ?? '');
  return match?.[1] ?? null;
}

export function radioKindForType(type?: string | null): 'track' | 'artist' | 'album' | null {
  if (type === 'MusicArtist') return 'artist';
  if (type === 'MusicAlbum') return 'album';
  if (type === 'Audio') return 'track';
  return null;
}

const seedKinds = new Map<string, 'track' | 'artist' | 'album' | null>();

async function resolveSeedKind(session: Session, id: string) {
  if (seedKinds.has(id)) return seedKinds.get(id) ?? null;
  try {
    const kind = radioKindForType((await createApi(session).item(id)).type);
    seedKinds.set(id, kind);
    return kind;
  } catch {
    return null;
  }
}

/**
 * Tracks to append when the queue is ending. A radio or mix keeps asking its original seed's radio so
 * later batches stay on topic; otherwise SR next, then Instant Mix. Ids already queued are skipped.
 */
export async function loadContinuationTracks(
  session: Session,
  currentId: string,
  queuedIds: string[],
  limit: number,
  contextId?: string | null,
): Promise<BaseItem[]> {
  const seen = new Set(queuedIds.map((id) => normId(id)).filter(Boolean));
  const seedId = mixSeedId(contextId);
  const kind = seedId ? await resolveSeedKind(session, seedId) : null;
  // Another release of a song the artist mix already queued.
  const queuedSongs = new Set<string>();
  const repeated = (item: BaseItem) =>
    queuedSongs.has(songKey(item)) && Boolean(item.albumArtists?.some((entry) => sameId(entry.id, seedId ?? '')));
  const fresh = (items: BaseItem[]) =>
    items.filter((item) => isAudio(item) && !seen.has(normId(item.id)) && !repeated(item)).slice(0, limit);
  if (seedId && kind === 'artist' && contextId?.startsWith('mix:')) {
    // An artist mix first plays the artist's remaining catalog, best-ranked first, before similar artists.
    try {
      const own = await fetchArtistTracks(createApi(session), seedId, 200);
      for (const item of own) if (seen.has(normId(item.id))) queuedSongs.add(songKey(item));
      const left = own.filter((item) => !seen.has(normId(item.id)) && !queuedSongs.has(songKey(item)));
      const rest = rankPopularTracks(left, seedId, limit);
      if (rest.length) return rest;
    } catch {
      // Fall through to the radio.
    }
  }
  if (isSrEnabled()) {
    if (seedId && kind) {
      try {
        // Radios take no exclusions, so over-fetch and drop what is already queued.
        const payload = await fetchSrRadio(kind, seedId, Math.min(100, limit + queuedIds.length), currentId);
        const extra = fresh(await hydrateSrTracks(session, payload));
        if (extra.length) return extra;
      } catch {
        // Fall back to NEXT below.
      }
    }
    try {
      const payload = await fetchSrNext(currentId, limit);
      const extra = fresh(await hydrateSrTracks(session, payload));
      if (extra.length) return extra;
    } catch {
      // Smart Recommendations is optional. Instant Mix still extends the queue.
    }
  }
  try {
    const mix = await createApi(session).instantMix(currentId, limit);
    return fresh(mix.items ?? []);
  } catch {
    return [];
  }
}

/** SR radio when it is on, otherwise Jellyfin Instant Mix. */
export async function loadTracksForMix(session: Session, item: BaseItem, limit: number): Promise<BaseItem[]> {
  const api = createApi(session);
  if (isSrEnabled()) {
    try {
      const kind = item.type === 'MusicArtist' ? 'artist' : item.type === 'MusicAlbum' ? 'album' : 'track';
      const payload = await fetchSrRadio(kind, item.id, limit);
      const items = await hydrateSrTracks(session, payload);
      if (items.length) return items.filter(isAudio).slice(0, limit);
    } catch {
      // Fall through to Jellyfin Instant Mix.
    }
  }
  const mix = await api.instantMix(item.id, limit);
  return (mix.items ?? []).filter(isAudio).slice(0, limit);
}
