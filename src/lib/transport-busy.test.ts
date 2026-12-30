import { describe, expect, it, vi } from 'vitest';

import { isTransportBusy, withTimeout } from './transport-busy';

describe('isTransportBusy', () => {
  it('spins while the SR queue extension is in flight, even when paused', () => {
    expect(isTransportBusy({ preparing: false, buffering: false, playing: false, extending: true })).toBe(true);
  });

  it('abandons a hung promise after the timeout', async () => {
    vi.useFakeTimers();
    const pending = withTimeout(new Promise<number>(() => undefined), 50);
    const assertion = expect(pending).rejects.toThrow('timeout');
    await vi.advanceTimersByTimeAsync(60);
    await assertion;
    vi.useRealTimers();
    await expect(withTimeout(Promise.resolve(3), 50)).resolves.toBe(3);
  });

  it('shows play, not a spinner, when paused while the queue keeps loading', () => {
    expect(isTransportBusy({ preparing: false, buffering: true, playing: false })).toBe(false);
  });
  it('spins while playback is wanted and audio is buffering', () => {
    expect(isTransportBusy({ preparing: false, buffering: true, playing: true })).toBe(true);
  });
  it('spins while preparing regardless of intent', () => {
    expect(isTransportBusy({ preparing: true, buffering: false, playing: false })).toBe(true);
  });
  it('shows pause during normal playback', () => {
    expect(isTransportBusy({ preparing: false, buffering: false, playing: true })).toBe(false);
  });
});
