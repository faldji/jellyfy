import { afterEach, describe, expect, it, vi } from 'vitest';

import { marqueeEase, rampShare, runMarquee, travelMs } from './marquee';

afterEach(() => vi.useRealTimers());

describe('marquee timing', () => {
  it('runs the middle at a constant speed, about 58 ms per pixel', () => {
    const travel = travelMs(200);
    const ramp = rampShare(travel);
    const at = (ms: number) => marqueeEase(ms / travel, ramp) * 200;

    expect(at(3000) - at(2000)).toBeCloseTo(1000 / 58, 5);
    expect(at(9000) - at(8000)).toBeCloseTo(1000 / 58, 5);
    expect(at(100) - at(0)).toBeLessThan(100 / 58);
    expect(at(0)).toBe(0);
    expect(at(travel)).toBeCloseTo(200, 5);
  });

  it('never moves a short overflow faster than the minimum travel', () => {
    expect(travelMs(12)).toBe(2500);
  });

  it('holds 6 s before each run and 2 s at the end', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const moves: [number, boolean][] = [];
    const stop = runMarquee(3000, (out) => moves.push([Date.now(), out]));

    vi.advanceTimersByTime(23_000);
    stop();
    vi.advanceTimersByTime(60_000);

    expect(moves).toEqual([
      [6000, true],
      [11_000, false],
      [20_000, true],
    ]);
  });
});
