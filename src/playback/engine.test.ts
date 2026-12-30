import { describe, expect, it, vi } from 'vitest';

import { PlaybackEngine } from './engine';

const sr = vi.hoisted(() => ({ events: [] as { eventType: string; positionMs: number }[] }));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
vi.mock('react-native', () => ({ Appearance: {}, Platform: { OS: 'web' } }));
vi.mock('expo-audio', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@/api/jellyfin', () => ({ createApi: () => null, imageUrl: () => '', streamHeaders: () => ({}), streamUrl: () => '' }));
vi.mock('@/api/library', () => ({}));
vi.mock('@/api/net', () => ({ emitNet: vi.fn() }));
vi.mock('@/api/query', () => ({ queryClient: {} }));
vi.mock('@/api/sr', () => ({
  isSrEnabled: () => true,
  postSrEventSafe: (event: { eventType: string; positionMs: number }) => sr.events.push(event),
}));
vi.mock('@/playback/catalog', () => ({}));
vi.mock('@/playback/web-tone', () => ({ applyWebTone: vi.fn(), resumeWebTone: vi.fn() }));
vi.mock('@/store/downloads', () => ({ useDownloads: { getState: () => ({ items: {}, isDownloaded: () => false }) } }));
vi.mock('@/store/recents', () => ({ useRecents: { getState: () => ({ touch: vi.fn() }) } }));
vi.mock('@/store/settings', () => ({ useSettings: { getState: () => ({ quality: 'original' }) } }));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: vi.fn() }) } }));
vi.mock('@/theme/palettes', () => ({ resolveColors: () => ({}) }));

const track = (id: string) => ({ id, type: 'Audio', name: id, runTimeTicks: 2_000_000_000 });

describe('natural end of a stream opened part-way through', () => {
  it('reports the song position, not the position inside the stream', async () => {
    const engine = new PlaybackEngine() as any;
    engine.source = [track('a'), track('b')];
    engine.order = [0, 1];
    engine.index = 0;
    engine.startOffset = 150;
    engine.player = { currentTime: 50, duration: 50, pause: vi.fn() };
    engine.loadCurrent = vi.fn(async () => undefined);

    await engine.advanceFromEnd();

    expect(sr.events).toMatchObject([{ eventType: 'PLAY_COMPLETE', positionMs: 200_000 }]);
  });
});
