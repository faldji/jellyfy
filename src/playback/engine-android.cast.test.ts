import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BaseItem } from '@/api/types';
import { loadContinuationTracks } from '@/playback/catalog';
import { AndroidPlaybackEngine } from './engine-android';

const sr = vi.hoisted(() => ({ events: [] as string[] }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
vi.mock('react-native', () => ({ PermissionsAndroid: {}, Platform: { OS: 'android', Version: 30 } }));
vi.mock('expo-crypto', () => ({ randomUUID: () => Math.random().toString(36).slice(2) }));
vi.mock('@/api/client', () => ({ notifyUnauthorized: vi.fn(), authorizationHeader: () => '' }));
vi.mock('@/api/jellyfin', () => ({ imageUrl: () => '', streamUrl: () => '' }));
vi.mock('@/api/sr', () => ({
  adoptSrSession: vi.fn(),
  postSrEventSafe: (e: { eventType: string; item: { id: string } }) => sr.events.push(`${e.eventType} ${e.item.id}`),
}));
vi.mock('@/playback/catalog', () => ({
  loadContinuationTracks: vi.fn(),
  loadTracksForItem: vi.fn(),
  loadTracksForMix: vi.fn(),
}));
vi.mock('@/store/downloads', () => ({
  useDownloads: { getState: () => ({ entries: {}, items: {}, recordFor: () => null }), subscribe: () => () => undefined },
}));
vi.mock('@/store/recents', () => ({ useRecents: { getState: () => ({ touch: vi.fn() }) } }));
const restoreRemoteVolume = vi.hoisted(() => vi.fn());
vi.mock('@/store/settings', () => ({
  useSettings: {
    getState: () => ({ quality: 'original', volume: 1, eqEnabled: false, eqBands: [], restoreRemoteVolume }),
  },
}));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: vi.fn() }) } }));

const track = (id: string) => ({ id, type: 'Audio', name: id, runTimeTicks: 2_000_000_000 }) as BaseItem;

function setup() {
  let listener: (json: string) => void = () => undefined;
  let generation = 0;
  let queue: string[] = [];
  let revision = 0;
  const engine = new AndroidPlaybackEngine({
    command: async (name, payload) => {
      if (name !== 'setQueue') return;
      const data = JSON.parse(payload) as { generation: number; items: { queueItemId: string }[] };
      generation = data.generation;
      queue = data.items.map((item) => item.queueItemId);
    },
    getSnapshot: async () => '{}',
    subscribe: (next) => {
      listener = next;
      return () => undefined;
    },
  });
  const native = (itemId: string, playSessionId: string, reason: 'queue' | 'state' | 'ended', playing: boolean) =>
    listener(
      JSON.stringify({
        queueItemIds: queue,
        index: 0,
        itemId,
        playSessionId,
        reason,
        playing,
        repeat: 'off',
        generation,
        revision: ++revision,
      }),
    );
  return { engine, native, raw: (json: object) => listener(JSON.stringify(json)) };
}

beforeEach(() => {
  sr.events.length = 0;
  restoreRemoteVolume.mockClear();
});

describe('Play from the notification or a media key', () => {
  it('gives this device its own volume back', async () => {
    const { engine, raw } = setup();
    await engine.attach({ serverId: 's', userId: 'u' } as never);

    raw({ reason: 'castKey', key: 'toggle' });
    expect(restoreRemoteVolume).not.toHaveBeenCalled();

    raw({ reason: 'userPlay' });
    expect(restoreRemoteVolume).toHaveBeenCalledTimes(1);
  });
});

describe('end of the queue while the next batch is prefetching', () => {
  it('shows the spinner until the batch lands', async () => {
    let land: (items: BaseItem[]) => void = () => undefined;
    vi.mocked(loadContinuationTracks).mockReturnValue(new Promise((resolve) => (land = resolve)));
    const { engine, native } = setup();
    let extending = false;
    engine.subscribe((state) => (extending = state.extending));
    await engine.attach({ serverId: 's', userId: 'u' } as never);
    await engine.playItems([track('a')], 0, { continueWithSr: true });
    native('a', 'p1', 'queue', true);
    native('a', 'p1', 'state', true);
    expect(loadContinuationTracks).toHaveBeenCalledTimes(1);
    expect(extending).toBe(false);

    native('a', 'p1', 'ended', false);
    expect(extending).toBe(true);

    land([track('b')]);
    await vi.waitFor(() => expect(extending).toBe(false));
  });
});

describe('SR events after a cast hand-off', () => {
  it('still reports when the queue is replaced before the released track reports its pause', async () => {
    const { engine, native } = setup();
    await engine.attach({ serverId: 's', userId: 'u' } as never);
    await engine.playItems([track('a')]);
    native('a', 'p1', 'queue', true);

    engine.releaseForCast();
    await engine.playItems([track('b')]);
    native('b', 'p2', 'queue', true);

    expect(sr.events).toEqual(['PLAY_START a', 'PLAY_START b']);
  });
});
