import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { BaseItem } from '@/api/types';
import { castPlay } from './cast-play';
import { useCast } from '@/store/cast';

const mocks = vi.hoisted(() => ({
  sessions: [] as unknown[],
  queue: [] as { id: string }[],
  playItems: vi.fn(async (..._args: unknown[]) => undefined),
  release: vi.fn(),
  toast: vi.fn(),
  toggle: vi.fn(),
  send: vi.fn(async (..._args: unknown[]) => undefined),
  command: vi.fn(async (..._args: unknown[]) => undefined),
  playOnSession: vi.fn(async (..._args: unknown[]) => undefined),
  enqueue: vi.fn(),
  move: vi.fn(),
}));

vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@/api/jellyfin', () => ({
  createApi: () => ({ sendPlaystateCommand: mocks.command, playOnSession: mocks.playOnSession }),
}));
vi.mock('@/api/sr', () => ({ isSrEnabled: () => true, srClientSessionId: () => 'listen-1' }));
vi.mock('@/constants/app', () => ({ APP_NAME: 'Jellyfy' }));
vi.mock('@/lib/media', () => ({ isAudio: (item: BaseItem) => item.type === 'Audio' }));
vi.mock('@/playback/catalog', () => ({ loadTracksForItem: vi.fn(), loadTracksForMix: vi.fn() }));
vi.mock('@/playback/engine', () => ({
  playback: {
    snapshot: () => ({ shuffle: false, queue: mocks.queue, index: 0, current: null }),
    playItems: mocks.playItems,
    releaseForCast: mocks.release,
    handoffState: () => ({ continueWithSr: false }),
    enqueue: mocks.enqueue,
    move: mocks.move,
  },
}));
vi.mock('@/playback/handoff', () => ({
  playOnTarget: mocks.send,
  loadTracks: vi.fn(async () => []),
  queueIds: (remote: { nowPlayingQueue?: { id: string }[] }) => (remote.nowPlayingQueue ?? []).map((q) => q.id),
}));
vi.mock('@/playback/cast', () => ({
  castControl: { togglePlay: mocks.toggle },
  fetchTarget: async () => mocks.sessions.shift() ?? null,
}));
vi.mock('@/store/auth', () => ({ getSession: () => ({}) }));
vi.mock('@/store/settings', () => ({ useSettings: { getState: () => ({ playAllLimit: 100 }) } }));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: mocks.toast }) } }));

const track = (id: string) => ({ id, type: 'Audio' }) as BaseItem;
const target = { id: 'web', label: 'Web', client: 'Jellyfy' };

describe('playing something while casting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.sessions = [];
    mocks.queue = [];
    useCast.getState().begin(target);
  });

  it('sends the list to the device with its context, then holds it here without playing', async () => {
    mocks.sessions = [{ id: 'web' }, { id: 'web', nowPlayingItem: { id: 'b' } }];
    await castPlay.playItems(target, [track('a'), track('b')], 1, { contextId: 'radio:x' });

    const [, id, , query, handoff] = mocks.send.mock.calls[0] as unknown[];
    expect(id).toBe('web');
    expect(query).toMatchObject({ itemIds: ['a', 'b'], startIndex: 1 });
    expect(handoff).toMatchObject({ srSessionId: 'listen-1', contextId: 'radio:x', continueWithSr: true, started: false });
    expect(mocks.playItems.mock.calls[0]?.[2]).toMatchObject({ paused: true, contextId: 'radio:x' });
    expect(mocks.release).toHaveBeenCalled();
    expect(useCast.getState().target?.queue).toEqual(['a', 'b']);
    expect(useCast.getState().sending).toBe(false);
  });

  it('leaves shuffling to a device that can, so it can be turned off there', async () => {
    const device = { id: 'web', supportedCommands: ['SetShuffleQueue'] };
    mocks.sessions = [device, { ...device, nowPlayingItem: { id: 'b' } }];
    await castPlay.playItems(target, [track('a'), track('b'), track('c')], 1, { shuffle: true });

    const [, , , query, handoff] = mocks.send.mock.calls[0] as unknown[];
    expect(query).toMatchObject({ itemIds: ['a', 'b', 'c'], startIndex: 1 });
    expect(handoff).toMatchObject({ shuffle: true, reorder: true });
  });

  it('shuffles the list itself for a device that cannot', async () => {
    mocks.sessions = [{ id: 'web' }, { id: 'web', nowPlayingItem: { id: 'b' } }];
    await castPlay.playItems(target, [track('a'), track('b'), track('c')], 1, { shuffle: true });

    const [, , , query, handoff] = mocks.send.mock.calls[0] as unknown[];
    expect(query).toMatchObject({ startIndex: 0 });
    expect((query as { itemIds: string[] }).itemIds[0]).toBe('b');
    expect(handoff).toMatchObject({ reorder: false });
  });

  it("keeps the device's repeat mode for what is played on it", async () => {
    const device = { id: 'web', playState: { repeatMode: 'RepeatOne' } };
    mocks.sessions = [device, { ...device, nowPlayingItem: { id: 'a' } }];
    await castPlay.playItems(target, [track('a')], 0);

    expect(mocks.send.mock.calls[0]?.[4]).toMatchObject({ repeat: 'one' });
    expect(mocks.playItems.mock.calls[0]?.[2]).toMatchObject({ repeat: 'one' });
  });

  it('plays nothing here and says so when the device cannot be reached', async () => {
    await castPlay.playItems(target, [track('a')], 0);

    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.playItems).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('reach Web'));
    expect(useCast.getState().target?.id).toBe('web');
  });
});

describe('switching the cast to another device', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.queue = [track('a'), track('b'), track('c')];
    useCast.getState().begin({
      ...target,
      queue: ['a', 'b', 'c'],
      handoff: { srSessionId: 'listen-9', startItemId: 'a', started: false, contextId: 'radio:x', continueWithSr: true, refs: {} },
    });
  });

  it("sends the old device's live track and position under the same listen, then stops it", async () => {
    const queue = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const live = { id: 'web', nowPlayingItem: { id: 'b' }, nowPlayingQueue: queue, playState: { positionTicks: 420_000_000, repeatMode: 'RepeatAll' } };
    mocks.sessions = [live, { id: 'tv' }, { id: 'tv', nowPlayingItem: { id: 'b' } }];
    await castPlay.switchDevice(useCast.getState().target!, { id: 'tv', label: 'TV', client: 'Jellyfy' });

    const [, id, , query, handoff] = mocks.send.mock.calls[0] as unknown[];
    expect(id).toBe('tv');
    expect(query).toMatchObject({ itemIds: ['a', 'b', 'c'], startIndex: 1, startPositionTicks: 420_000_000 });
    expect(handoff).toMatchObject({ srSessionId: 'listen-9', contextId: 'radio:x', started: true, repeat: 'all' });
    expect(mocks.command).toHaveBeenCalledWith('web', 'Stop');
    expect(useCast.getState().target?.id).toBe('tv');
  });

  it('stays on the old device and leaves it playing when the new one never starts', async () => {
    mocks.sessions = [{ id: 'web', nowPlayingItem: { id: 'b' } }];
    await castPlay.switchDevice(useCast.getState().target!, { id: 'tv', label: 'TV' });

    expect(mocks.command).not.toHaveBeenCalled();
    expect(useCast.getState().target?.id).toBe('web');
  });
});

describe('adding to the queue while casting', () => {
  it('adds on the device and places it after what that device plays', async () => {
    vi.clearAllMocks();
    mocks.queue = [track('a'), track('b'), track('c')];
    mocks.enqueue.mockImplementation((item: BaseItem) => mocks.queue.push(item));
    useCast.getState().begin({ ...target, queue: ['a', 'b', 'c'] });
    useCast.getState().update({ id: 'web', nowPlayingItem: { id: 'b' } as BaseItem });
    mocks.sessions = [{ id: 'web' }];

    await castPlay.add(useCast.getState().target!, track('n'), 'next');

    expect(mocks.playOnSession).toHaveBeenCalledWith('web', expect.objectContaining({ playCommand: 'PlayNext', itemIds: ['n'] }));
    expect(mocks.move).toHaveBeenCalledWith(3, 2);
    expect(useCast.getState().target?.queue).toContain('n');
  });
});

describe('a device that stops answering', () => {
  it('keeps casting, frozen as paused', () => {
    useCast.getState().begin(target);
    useCast.getState().update({ id: 'web', playState: { isPaused: false, positionTicks: 50_000_000 } });
    useCast.getState().markUnreachable();

    const { unreachable, remote, target: held } = useCast.getState();
    expect(unreachable).toBe(true);
    expect(held?.id).toBe('web');
    expect(remote?.playState?.isPaused).toBe(true);
    expect(remote?.playState?.positionTicks).toBeGreaterThanOrEqual(50_000_000);
  });
});
