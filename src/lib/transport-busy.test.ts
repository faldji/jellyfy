import { describe, expect, it } from 'vitest';

import { isTransportBusy } from './transport-busy';

describe('isTransportBusy', () => {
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
