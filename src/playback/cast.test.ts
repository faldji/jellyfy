import { describe, expect, it, vi } from 'vitest';

import { initCastController, returnToThisDevice } from './cast';
import { adoptFromRemote } from './handoff';
import { useCast } from '@/store/cast';

const mocks = vi.hoisted(() => ({
  playing: true,
  sessions: [{ id: 'web' }] as unknown[],
  listeners: new Set<(snap: { playing: boolean }) => void>(),
  send: vi.fn(() => Promise.resolve()),
}));

vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@/playback/engine', () => ({
  playback: {
    snapshot: () => ({ playing: mocks.playing, queue: [] }),
    subscribe: (listener: (snap: { playing: boolean }) => void) => {
      mocks.listeners.add(listener);
      return () => mocks.listeners.delete(listener);
    },
    setCasting: () => {},
    releaseForCast: () => {},
    onCastKey: () => () => {},
  },
}));
vi.mock('@/api/jellyfin', () => ({
  createApi: () => ({ sessions: () => Promise.resolve(mocks.sessions), sendPlaystateCommand: mocks.send }),
}));
vi.mock('@/store/auth', () => ({ getSession: () => ({ userId: 'u', serverUrl: 's' }) }));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: () => {} }) } }));
vi.mock('@/playback/handoff', () => ({
  adoptFromRemote: vi.fn(),
  queueIds: (remote: { nowPlayingQueue?: { id: string }[] }) => (remote.nowPlayingQueue ?? []).map((q) => q.id),
}));

const tick = (playing: boolean) => mocks.listeners.forEach((listener) => listener({ playing }));

describe('cast controller after a page reload', () => {
  const stored = new Map<string, string>();
  const reload = async (nowPlaying: string) => {
    useCast.getState().end();
    const target = { id: 'web', label: 'Web', queue: ['a', 'b'] };
    stored.set('jellyfy.cast', JSON.stringify({ userId: 'u', serverUrl: 's', target }));
    mocks.playing = false;
    mocks.sessions = [{ id: 'web', nowPlayingItem: { id: nowPlaying }, nowPlayingQueue: [{ id: nowPlaying }] }];
    const stop = initCastController();
    await new Promise((resolve) => setTimeout(resolve, 0));
    stop();
  };

  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });

  it('takes the remote up again only while it still plays the queue handed over', async () => {
    await reload('a');
    expect(useCast.getState().target?.id).toBe('web');

    await reload('z');
    expect(useCast.getState().target).toBeNull();
    expect(stored.has('jellyfy.cast')).toBe(false);
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.sessions = [{ id: 'web' }];
  });
});

describe('cast controller', () => {
  it('keeps watching the target when it is restarted mid-cast', async () => {
    mocks.playing = false;
    mocks.sessions = [{ id: 'web', nowPlayingItem: { id: 'a' } }];
    useCast.getState().begin({ id: 'web', label: 'Web' });
    const stop = initCastController();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(useCast.getState().remote?.nowPlayingItem?.id).toBe('a');
    stop();
    useCast.getState().end();
    mocks.sessions = [{ id: 'web' }];
  });

  it('takes back from a device that has gone idle where it was last heard, paused', async () => {
    vi.mocked(adoptFromRemote).mockClear();
    useCast.getState().begin({ id: 'web', label: 'Web' });
    useCast.getState().update({ id: 'web', nowPlayingItem: { id: 'a' }, playState: { positionTicks: 220_000_000 } });
    mocks.sessions = [{ id: 'web' }];

    await returnToThisDevice();

    expect(vi.mocked(adoptFromRemote).mock.calls[0]?.[1]).toMatchObject({
      nowPlayingItem: { id: 'a' },
      playState: { positionTicks: 220_000_000, isPaused: true },
    });
  });

  it('survives a late "playing" tick after the transfer, and ends when local audio starts again', () => {
    mocks.send.mockClear();
    mocks.playing = true;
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
