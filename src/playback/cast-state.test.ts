import { describe, expect, it } from 'vitest';

import { extrapolatePosition, mirrorFromSession, nextMissCount } from '@/playback/cast-state';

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
