import type { PlaybackOrder, PlaybackStartInfo, PlaybackStopInfo, PlayMethod, RepeatMode } from '@/api/types';

export type PlayingReportKind = 'start' | 'progress';

/** Periodic progress is dropped inside this window unless pause or the queue changed. */
export const PROGRESS_MIN_GAP_MS = 8_000;

export function shouldSendProgress(input: {
  now: number;
  lastProgressPostAt: number;
  lastPostedPaused: boolean | null;
  isPaused: boolean;
  includeQueue?: boolean;
  minGapMs?: number;
}): boolean {
  if (input.includeQueue) return true;
  if (input.lastPostedPaused !== input.isPaused) return true;
  return input.now - input.lastProgressPostAt >= (input.minGapMs ?? PROGRESS_MIN_GAP_MS);
}

export function queueKey(queue: { id: string }[]): string {
  return queue.map((entry) => entry.id).join(',');
}

/**
 * Jellyfin stores a session's queue only from a stopped report, so a live queue change is
 * published as one. Without an item or play session it touches no user data or transcode,
 * and the playing or progress report that follows restores "now playing".
 */
export function queueSyncBody(queue: { id: string }[]): PlaybackStopInfo {
  return { failed: true, nowPlayingQueue: queue };
}

export function buildPlayingBody(input: {
  kind: PlayingReportKind;
  itemId: string;
  playSessionId: string;
  isPaused: boolean;
  canSeek: boolean;
  positionTicks: number;
  playMethod: PlayMethod;
  repeatMode: RepeatMode;
  playbackOrder: PlaybackOrder;
  queue: { id: string }[];
  /** Output level 0..1, mirrored by a controlling device. */
  volume?: number;
  /** Shuffle replaces the upcoming order, so that one progress post includes the queue. */
  includeQueue?: boolean;
}): PlaybackStartInfo {
  const body: PlaybackStartInfo = {
    itemId: input.itemId,
    playSessionId: input.playSessionId,
    isPaused: input.isPaused,
    isMuted: input.volume !== undefined && input.volume <= 0.001,
    volumeLevel: input.volume === undefined ? undefined : Math.round(input.volume * 100),
    canSeek: input.canSeek,
    positionTicks: input.positionTicks,
    playMethod: input.playMethod,
    repeatMode: input.repeatMode,
    playbackOrder: input.playbackOrder,
  };
  if (input.kind === 'start' || input.includeQueue) {
    body.nowPlayingQueue = input.queue;
  }
  return body;
}
