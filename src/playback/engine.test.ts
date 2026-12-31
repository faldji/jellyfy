import { describe, expect, it, vi } from 'vitest';

import { PlaybackEngine } from './engine';
import { canResumeListen, LISTEN_RESUME_MS } from './listen';

const sr = vi.hoisted(() => ({ events: [] as { eventType: string; positionMs: number }[] }));

const web = vi.hoisted(() => ({ original: false, pump: null as any }));

vi.mock('@/playback/web-source', () => ({
  canPumpMp3: () => true,
  createMediaSourceHandle: () => ({ mediaSource: {}, objectUrl: 'blob:x', mime: 'audio/mpeg' }),
  pumpIntoMediaSource: async (input: unknown) => {
    web.pump = input;
  },
  revokeMediaSourceUrl: () => undefined,
  servesOriginalFile: async () => web.original,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
vi.mock('react-native', () => ({ Appearance: { getColorScheme: () => 'dark' }, Platform: { OS: 'web' } }));
vi.mock('expo-audio', () => ({}));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'id' }));
vi.mock('@/api/jellyfin', () => ({
  createApi: () => null,
  imageUrl: () => '',
  streamHeaders: () => ({}),
  streamUrl: (_s: unknown, _id: string, _q: string, options: { startTimeTicks?: number }) =>
    options.startTimeTicks ? `stream@${options.startTimeTicks}` : 'stream',
}));
vi.mock('@/api/library', () => ({}));
vi.mock('@/api/net', () => ({ emitNet: vi.fn() }));
vi.mock('@/api/query', () => ({ queryClient: {} }));
vi.mock('@/api/sr', () => ({
  isSrEnabled: () => true,
  postSrEventSafe: (event: { eventType: string; positionMs: number }) => sr.events.push(event),
}));
vi.mock('@/playback/catalog', () => ({}));
vi.mock('@/playback/web-tone', () => ({ applyWebTone: vi.fn(), resumeWebTone: vi.fn() }));
vi.mock('@/store/downloads', () => ({
  useDownloads: { getState: () => ({ items: {}, isDownloaded: () => false, recordFor: () => undefined }) },
}));
vi.mock('@/store/recents', () => ({ useRecents: { getState: () => ({ touch: vi.fn() }) } }));
vi.mock('@/store/settings', () => ({ useSettings: { getState: () => ({ quality: 'original' }) } }));
vi.mock('@/store/toast', () => ({ useToast: { getState: () => ({ show: vi.fn() }) } }));
vi.mock('@/theme/palettes', () => ({ resolveColors: () => ({}) }));

const track = (id: string) => ({ id, type: 'Audio', name: id, runTimeTicks: 2_000_000_000 });

describe('web playback starting part-way through', () => {
  async function open(original: boolean) {
    web.original = original;
    const engine = new PlaybackEngine() as any;
    engine.session = { accessToken: 't' };
    engine.source = [track('a')];
    engine.order = [0];
    engine.index = 0;
    const media = { time: 0 };
    engine.player = {
      get currentTime() {
        return media.time;
      },
      duration: 200,
      seekTo: vi.fn(async (seconds: number) => {
        media.time = seconds;
      }),
      replace: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
    };
    await engine.loadCurrent(false, 100);
    web.pump.onProgress();
    await Promise.resolve();
    return engine;
  }

  it('seeks inside the file when the server sends it as stored', async () => {
    const engine = await open(true);

    expect(web.pump.url).toBe('stream');
    expect(web.pump.duration).toBe(200);
    expect(engine.player.seekTo).toHaveBeenCalledWith(100);
    expect(engine.startOffset).toBe(0);
    expect(engine.displayPosition()).toBe(100);
  });

  it('opens a transcode at the position and counts it once', async () => {
    const engine = await open(false);

    expect(web.pump.url).toBe('stream@1000000000');
    expect(web.pump.duration).toBeUndefined();
    expect(engine.player.seekTo).not.toHaveBeenCalled();
    expect(engine.displayPosition()).toBe(100);
  });
});

describe('Next and song end under repeat-one', () => {
  function playing(index: number) {
    const engine = new PlaybackEngine() as any;
    engine.source = [track('a'), track('b')];
    engine.order = [0, 1];
    engine.index = index;
    engine.repeat = 'one';
    engine.player = { currentTime: 40, duration: 200, seekTo: vi.fn(), play: vi.fn(), pause: vi.fn() };
    engine.loadCurrent = vi.fn(async () => undefined);
    sr.events.length = 0;
    return engine;
  }

  it('skips to the next song on Next, even right after a load, and keeps repeat-one', async () => {
    const engine = playing(0);
    engine.endedHandled = true;

    await engine.next();

    expect(engine.index).toBe(1);
    expect(engine.repeat).toBe('one');
    expect(sr.events).toMatchObject([{ eventType: 'SKIP' }]);
  });

  it('loops a song that ends by itself', async () => {
    const engine = playing(0);
    engine.player.currentTime = 200;

    await engine.advanceFromEnd();

    expect(engine.index).toBe(0);
    expect(sr.events.map((event) => event.eventType)).toEqual(['PLAY_COMPLETE', 'REPLAY']);
  });
});

describe('one listen across reloads', () => {
  function listening() {
    const engine = new PlaybackEngine() as any;
    engine.session = { accessToken: 't' };
    engine.source = [track('a'), track('b')];
    engine.order = [0, 1];
    engine.index = 0;
    engine.srStartFor = 'a';
    engine.armLeave();
    engine.player = { currentTime: 40, duration: 200, seekTo: vi.fn(), replace: vi.fn(), play: vi.fn(), pause: vi.fn() };
    return engine;
  }

  it('does not start again when the same track is re-prepared', async () => {
    const engine = listening();

    await engine.loadCurrent(false, 40);

    expect(engine.srStartFor).toBe('a');
  });

  it('logs one pause from the button, even though the element then reports it too', async () => {
    const engine = listening();
    engine.wantPlaying = true;
    engine.report = vi.fn(async () => undefined);
    sr.events.length = 0;

    const pausing = engine.togglePlay();
    engine.syncWantPlayingFromStatus({ isLoaded: true, playing: false });
    await pausing;

    expect(sr.events.map((event) => event.eventType)).toEqual(['PAUSE']);
    expect(engine.wantPlaying).toBe(false);
  });

  it('starts again once the listen was left', async () => {
    const engine = listening();
    engine.leaveCurrent(false);

    await engine.loadCurrent(false, 0);

    expect(engine.srStartFor).toBeNull();
  });

  it('resumes a saved listen for 30 minutes, then counts a new one', () => {
    const saved = { trackId: 'a', sessionId: 's', at: 1_000 };

    expect(canResumeListen(saved, 'a', 40, 1_000 + LISTEN_RESUME_MS)).toBe(true);
    expect(canResumeListen(saved, 'a', 40, 1_001 + LISTEN_RESUME_MS)).toBe(false);
    expect(canResumeListen(saved, 'a', 0, 2_000)).toBe(false);
    expect(canResumeListen(saved, 'b', 40, 2_000)).toBe(false);
  });
});

describe('natural end of a stream opened part-way through', () => {
  it('reports the song position, not the position inside the stream', async () => {
    sr.events.length = 0;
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
