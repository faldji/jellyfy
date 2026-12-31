import { describe, expect, it } from 'vitest';

import {
  castView,
  extrapolatePosition,
  HOLD_MS,
  isRemotePlaying,
  mirrorFromSession,
  nextMissCount,
} from '@/playback/cast-state';

describe('isRemotePlaying', () => {
  it('does not take an idle device for a playing one', () => {
    expect(isRemotePlaying({ playState: { isPaused: false } })).toBe(false);
    expect(isRemotePlaying({ nowPlayingItem: { Id: 'a' } as never, playState: { isPaused: false } })).toBe(true);
    expect(isRemotePlaying({ nowPlayingItem: { Id: 'a' } as never, playState: { isPaused: true } })).toBe(false);
  });
});

describe('cast view', () => {
  const item = { id: 'b', name: 'B', runTimeTicks: 100 * 10_000_000 };
  const local = {
    queue: [{ id: 'a' }, { id: 'b', userData: { isFavorite: true } }] as never[],
    current: { id: 'a' },
    position: 12,
  };
  const mirror = mirrorFromSession({
    nowPlayingItem: item,
    playState: { positionTicks: 30 * 10_000_000, isPaused: false },
  } as never);
  const view = (patch: Partial<Parameters<typeof castView>[0]> = {}) =>
    castView({ mirror, connected: true, fetchedAt: 1000, now: 2000, seekHold: null, local, ...patch });

  it("shows the remote track with this queue's copy of it", () => {
    expect(view()).toMatchObject({ index: 1, playing: true, position: 31, duration: 100, pending: false, idle: false });
    expect(view().item?.userData?.isFavorite).toBe(true);
  });

  it('falls back to the sent track until the device answers', () => {
    const silent = view({ mirror: mirrorFromSession(null), connected: false });
    expect(silent).toMatchObject({ index: 0, playing: false, position: 12, pending: true });
    expect(view({ mirror: mirrorFromSession(null) }).idle).toBe(true);
  });

  it('holds a seek until the device reports it, only for that track', () => {
    const seekHold = { value: 80, at: 1500, itemId: 'b' };
    expect(view({ seekHold }).position).toBe(80.5);
    expect(view({ seekHold, now: 1500 + HOLD_MS }).position).toBeLessThan(80);
    expect(view({ seekHold: { ...seekHold, itemId: 'a' } }).position).toBe(31);
  });
});

describe('cast state', () => {
  const session = {
    nowPlayingItem: { id: 'a', name: 'A', runTimeTicks: 200 * 10_000_000 },
    playState: { positionTicks: 50 * 10_000_000, isPaused: false, volumeLevel: 40 },
  };

  it('mirrors a remote session', () => {
    const m = mirrorFromSession(session as never);
    expect(m).toMatchObject({ paused: false, position: 50, duration: 200, volume: 0.4 });
    expect(mirrorFromSession(null).paused).toBe(true);
  });

  it('extrapolates only while playing and clamps to the duration', () => {
    const m = mirrorFromSession(session as never);
    expect(extrapolatePosition(m, 1000, 3000)).toBe(52);
    expect(extrapolatePosition(m, 1000, 1_000_000)).toBe(200);
    expect(extrapolatePosition({ ...m, paused: true }, 1000, 3000)).toBe(50);
  });

  it('counts consecutive misses', () => {
    expect(nextMissCount(false, 1)).toBe(2);
    expect(nextMissCount(true, 2)).toBe(0);
  });
});
