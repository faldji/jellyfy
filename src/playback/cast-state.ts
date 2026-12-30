import type { BaseItem, SessionInfo } from '@/api/types';
import { ticksToSeconds } from '@/lib/format';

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

/** Position to draw now: the last reported one plus elapsed time while the remote plays. */
export function extrapolatePosition(mirror: CastMirror, fetchedAt: number, now: number): number {
  if (mirror.paused) return mirror.position;
  const value = mirror.position + Math.max(0, now - fetchedAt) / 1000;
  return mirror.duration > 0 ? Math.min(value, mirror.duration) : value;
}

/** Stop casting after the session has been missing this many polls in a row. */
export const CAST_MISSED_POLLS = 3;

export function nextMissCount(found: boolean, misses: number): number {
  return found ? 0 : misses + 1;
}
