import type { BaseItem } from '@/api/types';
import { currentLanguage, formatNumber, translate, type MessageKey } from '@/i18n';
import { isAudio } from '@/lib/media';

const AUDIO_EXTENSIONS = new Set([
  'aac',
  'aiff',
  'flac',
  'm4a',
  'm4b',
  'mp3',
  'mp4',
  'oga',
  'ogg',
  'opus',
  'wav',
  'webm',
  'wma',
]);

const EXTENSION_ALIAS: Record<string, string> = {
  alac: 'm4a',
  mp4a: 'm4a',
};

/** Errors the download code throws itself; anything else gets the general message. */
const SAFE_DOWNLOAD_ERRORS = new Map<string, MessageKey>([
  ['Downloads are available in the iOS and Android apps.', 'errors.downloadsUnavailable'],
  ['Not signed in.', 'errors.notSignedIn'],
  ['This item cannot be downloaded.', 'errors.cannotDownload'],
  ['Nothing to download.', 'errors.nothingToDownload'],
  ['Could not download.', 'errors.download'],
]);

export type DownloadBatch = {
  saved: number;
  skipped: number;
  failed: number;
  /** In-flight saves the user removed before the file landed. */
  cancelled?: number;
};

/** The download was aborted because the user removed it. Callers should not toast a failure. */
export class DownloadCancelledError extends Error {
  constructor() {
    super('Download cancelled.');
    this.name = 'DownloadCancelledError';
  }
}

export function isDownloadCancelled(error: unknown): boolean {
  return error instanceof DownloadCancelledError;
}

/** Container token Jellyfin puts on an Audio item, restricted to a file extension. */
export function audioExtension(container?: string | null): string {
  const token = (container ?? '').toLowerCase().split(/[^a-z0-9]+/).find(Boolean) ?? '';
  const extension = EXTENSION_ALIAS[token] ?? token;
  return AUDIO_EXTENSIONS.has(extension) ? extension : 'audio';
}

/** Stable file name. The item id stays the record key; the name cannot leave the downloads folder. */
export function downloadFileName(id: string, extension: string): string {
  const safeId = id.replace(/[^a-zA-Z0-9-]/g, '');
  if (!safeId) throw new Error('Could not download.');
  const normalized = extension.toLowerCase().replace(/[^a-z0-9]/g, '');
  const safeExtension = normalized === 'jpg' ? 'jpg' : audioExtension(normalized);
  return `${safeId}.${safeExtension}`;
}

export function downloadErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : '';
  return translate(SAFE_DOWNLOAD_ERRORS.get(message) ?? 'errors.download');
}

export function downloadBatchMessage(batch: DownloadBatch): string {
  if ((batch.cancelled ?? 0) > 0 && batch.saved === 0 && batch.failed === 0) return translate('errors.downloadCancelled');
  if (batch.saved === 0 && batch.failed === 0 && batch.skipped === 0) return translate('errors.nothingToDownload');
  if (batch.saved === 0 && batch.failed === 0) return translate('errors.alreadyDownloaded');
  if (batch.saved === 0) return translate('errors.download');
  const saved =
    batch.saved === 1 ? translate('errors.downloaded') : translate('errors.downloadedCount', { count: batch.saved });
  if (batch.failed === 0) return saved;
  return translate('errors.downloadPartial', { saved, failed: batch.failed });
}

export function watchDownload(work: Promise<DownloadBatch>, toast: (message: string) => void) {
  toast(translate('errors.downloading'));
  void work
    .then((batch) => {
      const message = downloadBatchMessage(batch);
      if (message) toast(message);
    })
    .catch((error: unknown) => {
      if (isDownloadCancelled(error)) return;
      toast(downloadErrorMessage(error));
    });
}

/** Audio items still missing a local file. Skips collections, duplicates, and items Jellyfin marks undownloadable. */
export function tracksToSave(items: BaseItem[], downloaded: (id: string) => boolean): { todo: BaseItem[]; skipped: number } {
  const seen = new Set<string>();
  const todo: BaseItem[] = [];
  let skipped = 0;
  for (const item of items) {
    if (!isAudio(item) || item.canDownload === false || seen.has(item.id)) continue;
    seen.add(item.id);
    if (downloaded(item.id)) skipped += 1;
    else todo.push(item);
  }
  return { todo, skipped };
}

/** Queue row for a saved download. Keeps the artist id when the save stored one. */
export function itemFromDownload(record: {
  id: string;
  name: string;
  artists?: string[];
  artistId?: string;
  album?: string;
  albumId?: string;
  imageTags?: BaseItem['imageTags'];
  albumPrimaryImageTag?: string;
  runTimeTicks?: number;
}): BaseItem {
  const artistName = record.artists?.find((name) => name.trim()) ?? '';
  const person = record.artistId ? [{ id: record.artistId, name: artistName }] : undefined;
  return {
    id: record.id,
    name: record.name,
    type: 'Audio',
    mediaType: 'Audio',
    artists: record.artists,
    artistItems: person,
    albumArtists: person,
    album: record.album,
    albumId: record.albumId,
    imageTags: record.imageTags,
    albumPrimaryImageTag: record.albumPrimaryImageTag,
    runTimeTicks: record.runTimeTicks,
  };
}

export function formatBytes(bytes?: number | null): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  const giga = bytes >= 1024 * 1024 * 1024;
  const value = bytes / (giga ? 1024 * 1024 * 1024 : 1024 * 1024);
  const text = formatNumber(currentLanguage(), value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${text} ${giga ? 'GB' : 'MB'}`;
}
