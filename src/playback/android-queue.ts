import type { BaseItem } from '@/api/types';
import type { NativeEvent, NativeQueueMeta, NativeReason } from '@/playback/android-plan';

export type PlaybackTarget = {
  baseUri: string;
  authorization: string;
  seekMode: 'range' | 'reopen';
  playMethod: 'DirectPlay' | 'Transcode';
  startOffsetMs: number;
  canSeek: boolean;
};

const REASONS = new Set<NativeReason>([
  'position',
  'state',
  'queue',
  'track',
  'seek',
  'error',
  'replay',
  'session',
  'ended',
]);

/**
 * Local files and original-quality streams seek in place.
 * A transcode reopens with startTimeTicks, and only the item being opened carries that offset.
 */
export function resolvePlaybackTarget(input: {
  localUri?: string | null;
  remoteUri: string;
  authorization: string;
  directFile: boolean;
  startOffsetMs: number;
  isStartItem: boolean;
}): PlaybackTarget {
  if (input.localUri) {
    return {
      baseUri: input.localUri,
      authorization: '',
      seekMode: 'range',
      playMethod: 'DirectPlay',
      startOffsetMs: 0,
      canSeek: true,
    };
  }
  const reopen = !input.directFile;
  const offset = reopen && input.isStartItem ? Math.max(0, Math.round(input.startOffsetMs)) : 0;
  return {
    baseUri: input.remoteUri,
    authorization: input.authorization,
    seekMode: reopen ? 'reopen' : 'range',
    playMethod: input.directFile ? 'DirectPlay' : 'Transcode',
    startOffsetMs: offset,
    canSeek: true,
  };
}

/** Keep rows that the native playlist still contains, in native play order. */
export function alignRows<T extends { id: string }>(rows: T[], ids: string[]): T[] {
  if (ids.length === 0) return [];
  const byId = new Map(rows.map((row) => [row.id, row]));
  const next: T[] = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (row) next.push(row);
  }
  return next;
}

export function syntheticItem(meta: NativeQueueMeta): BaseItem {
  const artist = meta.artist && meta.artist !== 'Unknown' ? meta.artist : '';
  return {
    id: meta.itemId,
    name: meta.title || 'Unknown',
    artists: artist ? artist.split(', ') : undefined,
    album: meta.album || undefined,
    runTimeTicks: meta.durationMs > 0 ? meta.durationMs * 10_000 : undefined,
    type: 'Audio',
  };
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function parseMeta(value: unknown): NativeQueueMeta | null {
  if (!value || typeof value !== 'object') return null;
  const meta = value as Record<string, unknown>;
  if (typeof meta.queueItemId !== 'string' || typeof meta.itemId !== 'string') return null;
  return {
    queueItemId: meta.queueItemId,
    sourceIndex: numberOr(meta.sourceIndex, 0),
    itemId: meta.itemId,
    title: typeof meta.title === 'string' ? meta.title : 'Unknown',
    artist: typeof meta.artist === 'string' ? meta.artist : '',
    album: typeof meta.album === 'string' ? meta.album : '',
    artworkUri: typeof meta.artworkUri === 'string' && meta.artworkUri ? meta.artworkUri : null,
    durationMs: numberOr(meta.durationMs, 0),
  };
}

export function parseNativeEvent(raw: unknown): NativeEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const event = raw as Record<string, unknown>;
  if (!Array.isArray(event.queueItemIds) || event.queueItemIds.some((id) => typeof id !== 'string')) return null;
  if (typeof event.reason !== 'string' || !REASONS.has(event.reason as NativeReason)) return null;
  if (typeof event.revision !== 'number' || typeof event.generation !== 'number') return null;
  const items = Array.isArray(event.items)
    ? event.items.map(parseMeta).filter((meta): meta is NativeQueueMeta => Boolean(meta))
    : undefined;
  return {
    queueItemIds: event.queueItemIds as string[],
    index: numberOr(event.index, -1),
    positionMs: numberOr(event.positionMs, 0),
    durationMs: numberOr(event.durationMs, 0),
    bufferedPositionMs: numberOr(event.bufferedPositionMs, 0),
    bufferedStartMs: numberOr(event.bufferedStartMs, 0),
    playing: Boolean(event.playing),
    buffering: Boolean(event.buffering),
    shuffle: Boolean(event.shuffle),
    repeat: event.repeat === 'all' || event.repeat === 'one' ? event.repeat : 'off',
    speed: numberOr(event.speed, 1),
    error: typeof event.error === 'string' ? event.error : null,
    authExpired: Boolean(event.authExpired),
    playSessionId: typeof event.playSessionId === 'string' ? event.playSessionId : null,
    itemId: typeof event.itemId === 'string' ? event.itemId : null,
    ended: Boolean(event.ended),
    generation: event.generation,
    reason: event.reason as NativeReason,
    naturalEnd: Boolean(event.naturalEnd),
    revision: event.revision,
    items: items && items.length > 0 ? items : undefined,
  };
}
