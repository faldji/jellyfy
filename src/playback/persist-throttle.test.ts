import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPersistThrottle } from './persist-throttle';

afterEach(() => vi.useRealTimers());

describe('createPersistThrottle', () => {
  it('saves while updates keep arriving faster than the delay', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const throttle = createPersistThrottle(run, 600);
    for (let i = 0; i < 12; i += 1) {
      throttle.schedule();
      vi.advanceTimersByTime(250);
    }
    expect(run.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('drops a pending save when cancelled', () => {
    vi.useFakeTimers();
    const run = vi.fn();
    const throttle = createPersistThrottle(run, 600);
    throttle.schedule();
    throttle.cancel();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });
});
