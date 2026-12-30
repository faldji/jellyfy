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
}));

vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@/api/jellyfin', () => ({ createApi: () => ({}) }));
vi.mock('@/api/sr', () => ({ isSrEnabled: () => true, srClientSessionId: () => 'listen-1' }));
vi.mock('@/constants/app', () => ({ APP_NAME: 'Jellyfy' }));
vi.mock('@/lib/media', () => ({ isAudio: (item: BaseItem) => item.type === 'Audio' }));
vi.mock('@/playback/catalog', () => ({ loadTracksForItem: vi.fn(), loadTracksForMix: vi.fn() }));
vi.mock('@/playback/engine', () => ({
  playback: {
    snapshot: () => ({ shuffle: false, queue: mocks.queue }),
    playItems: mocks.playItems,
    releaseForCast: mocks.release,
  },
}));
vi.mock('@/playback/handoff', () => ({ playOnTarget: mocks.send }));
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

  it('plays nothing here and says so when the device cannot be reached', async () => {
    await castPlay.playItems(target, [track('a')], 0);

    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.playItems).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining("Can't reach Web"));
    expect(useCast.getState().target?.id).toBe('web');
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
