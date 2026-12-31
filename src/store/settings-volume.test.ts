import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettings } from '@/store/settings';

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));

const state = () => useSettings.getState();

describe('volume changed by a remote controller', () => {
  beforeEach(() => state().setVolume(0.6));

  it('returns to the level from before the first remote change', () => {
    state().setRemoteVolume(0.3);
    state().setRemoteVolume(0);
    state().restoreRemoteVolume();
    expect(state().volume).toBe(0.6);
  });

  it('keeps a level set on this device', () => {
    state().setRemoteVolume(0);
    state().setVolume(0.8);
    state().restoreRemoteVolume();
    expect(state().volume).toBe(0.8);
  });

  it('is undone by a restart', () => {
    state().setRemoteVolume(0);
    const { merge, partialize } = useSettings.persist.getOptions();
    const restarted = merge!(partialize!(state()), { ...state(), volume: 1, volumeBeforeRemote: null });
    expect(restarted.volume).toBe(0.6);
    expect(restarted.volumeBeforeRemote).toBeNull();
  });
});
