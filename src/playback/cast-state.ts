import type { BaseItem, RepeatMode, SessionInfo } from '@/api/types';
import { ticksToSeconds } from '@/lib/format';
import type { RepeatModeUi } from '@/playback/engine-types';

export type CastMirror = {
  item: BaseItem | null;
  paused: boolean;
  position: number;
  duration: number;
  volume: number | null;
  muted: boolean;
};

/** What the controller shows for a remote session. */
export function mirrorFromSession(remote: SessionInfo | null | undefined): CastMirror {
  const item = remote?.nowPlayingItem ?? null;
  const vol = remote?.playState?.volumeLevel;
  return {
    item,
    paused: remote?.playState?.isPaused !== false,
    position: ticksToSeconds(remote?.playState?.positionTicks),
    duration: ticksToSeconds(item?.runTimeTicks),
    volume: typeof vol === 'number' ? Math.min(1, Math.max(0, vol / 100)) : null,
    muted: remote?.playState?.isMuted === true,
  };
}

/** Whether the device can be told to shuffle and unshuffle. */
export function canShuffle(remote: SessionInfo | null | undefined): boolean {
  return Boolean(remote?.supportedCommands?.includes('SetShuffleQueue'));
}

export const isShuffled = (remote: SessionInfo | null | undefined) => remote?.playState?.playbackOrder === 'Shuffle';

export function canRepeat(remote: SessionInfo | null | undefined): boolean {
  return Boolean(remote?.supportedCommands?.includes('SetRepeatMode'));
}

export function jellyfinRepeat(mode: RepeatModeUi): RepeatMode {
  if (mode === 'one') return 'RepeatOne';
  if (mode === 'all') return 'RepeatAll';
  return 'RepeatNone';
}

export function repeatOf(remote: SessionInfo | null | undefined): RepeatModeUi {
  const mode = remote?.playState?.repeatMode;
  return mode === 'RepeatOne' ? 'one' : mode === 'RepeatAll' ? 'all' : 'off';
}

/** An idle device also reports `isPaused: false`, so it takes a track to be playing. */
export const isRemotePlaying = (remote: SessionInfo | null | undefined) =>
  Boolean(remote?.nowPlayingItem) && remote?.playState?.isPaused === false;

/** Position to draw now: the last reported one plus elapsed time while the remote plays. */
export function extrapolatePosition(mirror: CastMirror, fetchedAt: number, now: number): number {
  if (mirror.paused) return mirror.position;
  const value = mirror.position + Math.max(0, now - fetchedAt) / 1000;
  return mirror.duration > 0 ? Math.min(value, mirror.duration) : value;
}

export type Hold = { value: number; at: number; itemId?: string | null };
export const HOLD_MS = 6000;

/** A just-sent seek or volume is shown until the remote reports it, or the hold expires. */
export function holdActive(hold: Hold | null, actual: number | null, now: number, tolerance: number): hold is Hold {
  if (!hold || now - hold.at >= HOLD_MS) return false;
  return actual === null || Math.abs(actual - hold.value) > tolerance;
}

export type CastView = {
  item: BaseItem | null;
  /** Index of `item` in the queue this device sent, -1 when it is not in it. */
  index: number;
  playing: boolean;
  /** No answer from the device yet. */
  pending: boolean;
  /** The device answered and is not playing anything. */
  idle: boolean;
  position: number;
  duration: number;
  volume: number | null;
  muted: boolean;
};

/** What this device draws while another one plays. `local` is the released local player. */
export function castView(input: {
  mirror: CastMirror;
  connected: boolean;
  fetchedAt: number;
  now: number;
  seekHold: Hold | null;
  local: { queue: BaseItem[]; current: BaseItem | null; position: number };
}): CastView {
  const { mirror, connected, fetchedAt, now, seekHold, local } = input;
  const remoteId = mirror.item?.id;
  // The queued copy carries the user data the session payload lacks.
  const item = remoteId ? (local.queue.find((entry) => entry.id === remoteId) ?? mirror.item) : local.current;
  const playing = Boolean(remoteId) && !mirror.paused;
  const duration = mirror.duration || ticksToSeconds(item?.runTimeTicks);
  let position = remoteId ? extrapolatePosition(mirror, fetchedAt, now) : local.position;
  if (remoteId && seekHold?.itemId === remoteId) {
    const elapsed = playing ? Math.max(0, now - seekHold.at) / 1000 : 0;
    const expected = { ...seekHold, value: seekHold.value + elapsed };
    if (holdActive(expected, position, now, 3)) position = expected.value;
  }
  return {
    item,
    index: item ? local.queue.findIndex((entry) => entry.id === item.id) : -1,
    playing,
    pending: !connected,
    idle: connected && !remoteId,
    position: duration > 0 ? Math.min(position, duration) : position,
    duration,
    volume: mirror.volume,
    muted: mirror.muted,
  };
}

/** Stop casting after the session has been missing this many polls in a row. */
export const CAST_MISSED_POLLS = 3;

export function nextMissCount(found: boolean, misses: number): number {
  return found ? 0 : misses + 1;
}
