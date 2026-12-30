import type { BaseItem } from '@/api/types';

export type RepeatModeUi = 'off' | 'all' | 'one';

export type PlayItemsOptions = {
  /** Force shuffle on/off for this new queue. Omit to keep the current mode. */
  shuffle?: boolean;
  /** Collection the queue was started from (album / playlist / artist / likes). */
  contextId?: string;
  /** Collection item to fetch when the local list is still empty. */
  seed?: BaseItem;
  /** Wall-clock seconds to open the starting track at. */
  startPosition?: number;
  /** Load the queue without autoplay (cold restore / handoff). */
  paused?: boolean;
  /** Keep the given item order even when shuffle is on (already-ordered remote queue). */
  keepOrder?: boolean;
  repeat?: RepeatModeUi;
  /** When the queue runs out, try SR next-track (radio / recommended). */
  continueWithSr?: boolean;
  /** This queue was transferred from another device: the listen continues. */
  transfer?: { srSessionId?: string; startedItemId?: string };
};

/** A media button pressed on this device while it controls another one. */
export type CastKey = 'toggle' | 'next' | 'previous';

export type PlaybackSnapshot = {
  queue: BaseItem[];
  index: number;
  current: BaseItem | null;
  playing: boolean;
  buffering: boolean;
  loaded: boolean;
  position: number;
  duration: number;
  /** Wall-clock end of the loaded range that contains the playhead. */
  buffered: number;
  /** Wall-clock start of that loaded range (0 unless we opened mid-track). */
  bufferedStart: number;
  shuffle: boolean;
  repeat: RepeatModeUi;
  /** 1 is normal speed. The native player owns the clock. */
  playbackSpeed: number;
  contextId: string | null;
  continueWithSr: boolean;
  preparing: boolean;
  /** An SR "next" request is in flight to extend a finished queue. */
  extending: boolean;
  error: string | null;
  revision: number;
};

export const PLAYBACK_SPEEDS = [1, 1.25, 1.5, 2, 0.75] as const;

export function clampPlaybackSpeed(speed: number): number {
  if (!Number.isFinite(speed)) return 1;
  return Math.min(2, Math.max(0.5, Math.round(speed * 100) / 100));
}

export function cyclePlaybackSpeed(current: number): number {
  const index = PLAYBACK_SPEEDS.findIndex((speed) => Math.abs(speed - current) < 0.01);
  const next = PLAYBACK_SPEEDS[(index < 0 ? 0 : index + 1) % PLAYBACK_SPEEDS.length];
  return next ?? 1;
}

export function formatPlaybackSpeed(speed: number): string {
  const clamped = clampPlaybackSpeed(speed);
  const text = Number.isInteger(clamped) ? String(clamped) : String(clamped);
  return `${text}×`;
}

export const emptySnapshot: PlaybackSnapshot = {
  queue: [],
  index: -1,
  current: null,
  playing: false,
  buffering: false,
  loaded: false,
  position: 0,
  duration: 0,
  buffered: 0,
  bufferedStart: 0,
  shuffle: false,
  repeat: 'off',
  playbackSpeed: 1,
  contextId: null,
  continueWithSr: false,
  preparing: false,
  extending: false,
  error: null,
  revision: 0,
};
