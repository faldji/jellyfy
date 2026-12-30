import { describe, expect, it, vi } from 'vitest';

import { initCastController } from './cast';
import { useCast } from '@/store/cast';

const mocks = vi.hoisted(() => ({
  playing: true,
  listeners: new Set<(snap: { playing: boolean }) => void>(),
  send: vi.fn(() => Promise.resolve()),
}));

vi.mock('@/playback/engine', () => ({
  playback: {
    snapshot: () => ({ playing: mocks.playing }),
    subscribe: (listener: (snap: { playing: boolean }) => void) => {
      mocks.listeners.add(listener);
      return () => mocks.listeners.delete(listener);
    },
    setCasting: () => {},
    onCastKey: () => () => {},
  },
}));
vi.mock('@/api/jellyfin', () => ({
  createApi: () => ({ sessions: () => Promise.resolve([{ id: 'web' }]), sendPlaystateCommand: mocks.send }),
}));
vi.mock('@/store/auth', () => ({ getSession: () => ({}) }));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: () => {} }) } }));
vi.mock('@/playback/handoff', () => ({ adoptFromRemote: vi.fn() }));

const tick = (playing: boolean) => mocks.listeners.forEach((listener) => listener({ playing }));

describe('cast controller', () => {
  it('survives a late "playing" tick after the transfer, and ends when local audio starts again', () => {
    const stop = initCastController();
    useCast.getState().begin({ id: 'web', label: 'Web' });

    tick(true);
    tick(false);
    expect(useCast.getState().target?.id).toBe('web');
    expect(mocks.send).not.toHaveBeenCalled();

    tick(true);
    expect(useCast.getState().target).toBeNull();
    expect(mocks.send).toHaveBeenCalledWith('web', 'Stop');
    stop();
  });
});
