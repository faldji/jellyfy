import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createAudioPlayer,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioSample,
  type AudioStatus,
} from 'expo-audio';
import { Appearance, Platform } from 'react-native';

import { createApi, imageUrl, streamHeaders, streamUrl, type Session } from '@/api/jellyfin';
import { fetchAlbumTracks, fetchArtistTracks, fetchPlaylistTracks } from '@/api/library';
import { emitNet } from '@/api/net';
import { queryClient } from '@/api/query';
import { queryKeys } from '@/api/query-keys';
import { adoptSrSession, fetchSrRadio, hydrateSrTracks, isSrEnabled, postSrEventSafe, srClientSessionId } from '@/api/sr';
import { canResumeListen, type OpenListen } from '@/playback/listen';
import type { BaseItem, PlaybackOrder, PlayMethod, RepeatMode } from '@/api/types';
import { translate } from '@/i18n';
import { playbackErrorText } from '@/i18n/playback-error';
import { COLLECTION_PAGE, takeLoadedPages } from '@/api/paging';
import { artistLine, secondsToTicks, ticksToSeconds } from '@/lib/format';
import { createPlaySessionId, sameId } from '@/lib/ids';
import { logger } from '@/lib/logger';
import { isAudio } from '@/lib/media';
import { EXTEND_TIMEOUT_MS, withTimeout } from '@/lib/transport-busy';
import { rangeContaining } from '@/lib/media-buffer';
import { resolvePlayAllLimit, takePlayAll } from '@/lib/play-all';
import { openingIndex } from '@/playback/queue-order';
import { jellyfinRepeat } from '@/playback/cast-state';
import {
  acceptCompletion,
  armCompletion,
  disarmCompletion,
  idleCompletionGate,
  isNativeTrackComplete,
  resolveAutoAdvance,
  resolveUserNext,
  type CompletionGate,
} from '@/playback/advance';
import { createPersistThrottle } from '@/playback/persist-throttle';
import { loadContinuationTracks } from '@/playback/catalog';
import { silenceHtmlAudio } from '@/playback/html-audio';
import { bindMediaSessionTransport } from '@/playback/media-session';
import {
  acceptRemoteSkip,
  classifyRemoteSeek,
  cycleRepeatMode,
  isExternalSeek,
  lockScreenControls,
  repeatModeFromRemote,
  shuffleFromRemote,
  wallFromPlayerClock,
  type RemoteSeekDecision,
  type RepeatModeName,
} from '@/playback/remote';
import { buildPlayingBody, queueKey, queueSyncBody } from '@/playback/report';
import {
  isNativeLoopWrap,
  leaveEventType,
  playheadLooksStuckAtEnd,
} from '@/playback/transport';
import {
  canPumpMp3,
  createMediaSourceHandle,
  pumpIntoMediaSource,
  revokeMediaSourceUrl,
  servesOriginalFile,
} from '@/playback/web-source';
import { clampVolume, normalizeBands, type PlaybackTone } from '@/playback/eq';
import { clampPlaybackSpeed, cyclePlaybackSpeed as nextPlaybackSpeed, type CastKey } from '@/playback/engine-types';
import { applyWebTone, resumeWebTone } from '@/playback/web-tone';
import { useDownloads } from '@/store/downloads';
import { useRecents } from '@/store/recents';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';
import { resolveColors } from '@/theme/palettes';

export type RepeatModeUi = 'off' | 'all' | 'one';

export type PlayItemsOptions = {
  /** Force shuffle on/off for this new queue. Omit to keep the current mode. */
  shuffle?: boolean;
  /** Collection the queue was started from (album / playlist / artist / likes). */
  contextId?: string;
  /** Collection item to fetch when the local list is still empty. */
  seed?: BaseItem;
  /** Wall-clock seconds to open the starting track at. */
  startPosition?: number;
  /** Load the queue without autoplay (cold restore / handoff). */
  paused?: boolean;
  /** Keep the given item order even when shuffle is on (already-ordered remote queue). */
  keepOrder?: boolean;
  repeat?: RepeatModeUi;
  /** When the queue runs out, try SR next-track (radio / recommended). */
  continueWithSr?: boolean;
  /** This queue was transferred from another device: the listen continues. */
  transfer?: { srSessionId?: string; startedItemId?: string };
};

export type PlaybackSnapshot = {
  queue: BaseItem[];
  index: number;
  current: BaseItem | null;
  playing: boolean;
  buffering: boolean;
  loaded: boolean;
  position: number;
  duration: number;
  /** Wall-clock end of the loaded range that contains the playhead. */
  buffered: number;
  /** Wall-clock start of that loaded range (0 unless we opened mid-track). */
  bufferedStart: number;
  shuffle: boolean;
  repeat: RepeatModeUi;
  /** 1 is normal speed. The native player owns the clock. */
  playbackSpeed: number;
  contextId: string | null;
  continueWithSr: boolean;
  preparing: boolean;
  /** An SR "next" request is in flight to extend a finished queue. */
  extending: boolean;
  error: string | null;
  revision: number;
};

const emptySnapshot: PlaybackSnapshot = {
  queue: [],
  index: -1,
  current: null,
  playing: false,
  buffering: false,
  loaded: false,
  position: 0,
  duration: 0,
  buffered: 0,
  bufferedStart: 0,
  shuffle: false,
  repeat: 'off',
  playbackSpeed: 1,
  contextId: null,
  continueWithSr: false,
  preparing: false,
  extending: false,
  error: null,
  revision: 0,
};

const PERSIST_KEY = 'jellyfy.playback';

type PersistedPlayback = {
  listen?: OpenListen;
  source: BaseItem[];
  order: number[];
  index: number;
  shuffle: boolean;
  repeat: RepeatModeUi;
  playbackSpeed?: number;
  position: number;
  contextId?: string | null;
  continueWithSr?: boolean;
  userId?: string;
  serverId?: string;
  serverUrl?: string;
};

type Listener = (snapshot: PlaybackSnapshot) => void;

function isMixContext(contextId?: string | null): boolean {
  return Boolean(contextId && (contextId.startsWith('radio:') || contextId.startsWith('mix:')));
}

function identityOrder(length: number): number[] {
  return Array.from({ length }, (_, i) => i);
}

function shuffleInPlace<T>(list: T[]): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

function shuffledOrder(length: number, first: number): number[] {
  const start = Math.max(0, Math.min(first, Math.max(0, length - 1)));
  const rest = identityOrder(length).filter((i) => i !== start);
  return length === 0 ? [] : [start, ...shuffleInPlace(rest)];
}

function sameTrackList(a: BaseItem[], b: BaseItem[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, i) => item.id === b[i]?.id);
}

function bandsFromFrames(frames: number[], count: number): number[] {
  const n = frames.length;
  if (!n) return Array.from({ length: count }, () => 0);
  const size = Math.max(1, Math.floor(n / count));
  const levels: number[] = [];
  for (let i = 0; i < count; i += 1) {
    const start = i * size;
    const end = i === count - 1 ? n : Math.min(n, start + size);
    let sum = 0;
    for (let j = start; j < end; j += 1) sum += frames[j] * frames[j];
    levels.push(Math.min(1, Math.sqrt(sum / Math.max(1, end - start)) * 3.4));
  }
  return levels;
}

function htmlMedia(player: AudioPlayer | null): HTMLAudioElement | null {
  if (Platform.OS !== 'web' || !player) return null;
  const raw = player as AudioPlayer & { media?: HTMLAudioElement };
  const media = raw.media;
  if (media && typeof media.buffered !== 'undefined' && typeof media.addEventListener === 'function') {
    return media;
  }
  return null;
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && (error as { name: string }).name === 'AbortError');
}

/**
 * One process-wide player.
 *
 * Position is always wall-clock time in the current song (0..duration).
 * startOffset exists only when a transcoded stream was opened at startTimeTicks.
 * pendingSeek is the playhead we still owe the user until seekTo lands.
 * wantPlaying is the UI transport state; audio is driven to match it.
 */
export class PlaybackEngine {
  private player: AudioPlayer | null = null;
  private session: Session | null = null;
  private source: BaseItem[] = [];
  private order: number[] = [];
  private index = -1;
  private shuffle = false;
  private repeat: RepeatModeUi = 'off';
  private playbackSpeed = 1;
  private volume = 1;
  private eqEnabled = false;
  private eqBands = normalizeBands(undefined);
  private playSessionId: string | null = null;
  private lastProgressAt = 0;
  private lastProgressPostAt = 0;
  private lastPostedPaused: boolean | null = null;
  /** The queue Jellyfin holds for this session. */
  private publishedQueue = '';
  private reportedStartFor: string | null = null;
  private listeners = new Set<Listener>();
  private error: string | null = null;
  private unsub: { remove: () => void } | null = null;
  private lastStatus: AudioStatus | null = null;
  private revision = 0;
  private startOffset = 0;
  private pendingSeek = 0;
  private persistGen = 0;
  private persistThrottle = createPersistThrottle(() => void this.persist(), 600);
  private restorePosition = 0;
  private advancing = false;
  private releasedForCast = false;
  private loadStart = 0;
  private probing = false;
  private adoptedStartId: string | null = null;
  private endedHandled = false;
  private ignoreEndUntil = 0;
  private lastPos = 0;
  private lastPosAt = 0;
  private completion: CompletionGate = idleCompletionGate();
  private nextGate: Promise<void> | null = null;
  private attachGate: Promise<void> | null = null;
  private loadGen = 0;
  private wantPlaying = false;
  private contextId: string | null = null;
  private continueWithSr = false;
  private pendingItem: BaseItem | null = null;
  private preparing = false;
  private extending = false;
  private prepareGen = 0;
  private htmlBufferUnsub: (() => void) | null = null;
  private sourceAbort: AbortController | null = null;
  private sourceObjectUrl: string | null = null;
  private lastEmittedBuffered = -1;
  private sampleListeners = new Set<(levels: number[]) => void>();
  private sampleUnsub: { remove: () => void } | null = null;
  /** After a track change, the first status can still carry the previous item's currentTime. */
  private resetPlayhead = false;
  /** Repeat-one already posted REPLAY; do not also post PLAY_START. */
  private emitSrOnStart = true;
  /** Track id that already emitted PLAY_START for this load. */
  private srStartFor: string | null = null;
  private listenAt = 0;
  private lastMediaTime = 0;
  private lastMediaAt = 0;
  /** Wall-clock target of a lock-screen scrub until the player clock catches up. */
  private externalSeekWall: number | null = null;
  /** Ignore playhead jumps caused by our own seek or replace. */
  private suppressRemoteSeekUntil = 0;
  private lastRemoteSkipAt = 0;
  /** Lock-screen next/previous stays busy until the new track is actually loaded. */
  private remoteNavBusy = false;
  private lastRemoteShuffleAt = 0;
  private lastRemoteRepeatAt = 0;
  /** Item whose lock-screen duration was already published. Avoids a second seek on every duration tick. */
  private publishedForItem: string | null = null;
  /** This load has produced a real playing tick, so a stale `didJustFinish` cannot skip again. */
  private heardLoadGen = -1;
  /** Playhead was observed near 0 for this open, so a leftover end position is not completion. */
  private heardStart = false;
  /** When the current source was opened. System catch-up seeks land just after this. */
  private openedAt = 0;
  /** Position of the item we just left. A session resync seeks back here. */
  private staleSeekWall: number | null = null;
  private remoteNavToken = 0;
  private remoteUnsub: { remove: () => void } | null = null;
  private lockScreenOwned = false;
  private moveGen = 0;
  private transition: Promise<void> = Promise.resolve();
  /** One SR leave per visit. Re-armed when the track is entered or replayed. */
  private leaveTicket = 0;
  private consumedLeave = -1;
  private queued: BaseItem[] | null = null;
  private reportChain: Promise<void> = Promise.resolve();
  private volumeReportTimer: ReturnType<typeof setTimeout> | null = null;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Best-effort spectrum levels 0..1. Live samples on web; no mic permission. */
  subscribeSamples(listener: (levels: number[]) => void): () => void {
    this.sampleListeners.add(listener);
    this.ensureSampling();
    return () => {
      this.sampleListeners.delete(listener);
      if (this.sampleListeners.size === 0) this.stopSampling();
    };
  }

  snapshot(): PlaybackSnapshot {
    const player = this.player;
    const status = this.lastStatus;
    const current = this.currentItem();
    return {
      queue: this.playQueue(),
      index: this.index,
      current: this.preparing && this.pendingItem ? this.pendingItem : current,
      playing: this.wantPlaying,
      buffering:
        this.preparing ||
        (player?.isBuffering ?? status?.isBuffering ?? false) ||
        this.htmlStarved(),
      preparing: this.preparing,
      extending: this.extending,
      loaded: player?.isLoaded ?? status?.isLoaded ?? false,
      position: this.displayPosition(),
      duration: this.displayDuration(),
      buffered: this.displayBuffered(),
      bufferedStart: this.displayBufferedStart(),
      shuffle: this.shuffle,
      repeat: this.repeat,
      playbackSpeed: this.playbackSpeed,
      contextId: this.contextId,
      continueWithSr: this.continueWithSr,
      error: this.error,
      revision: this.revision,
    };
  }

  async attach(session: Session) {
    this.session = session;
    if (!this.attachGate) {
      this.attachGate = this.attachImpl().finally(() => {
        this.attachGate = null;
      });
    }
    await this.attachGate;
  }

  private async attachImpl() {
    if (this.player) {
      this.emit();
      return;
    }

    silenceHtmlAudio();

    await setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    });

    if (this.player) {
      this.emit();
      return;
    }

    if (Platform.OS === 'android') {
      try {
        await requestNotificationPermissionsAsync();
      } catch {
        // Lock-screen notification may be limited without permission.
      }
    }

    this.player = createAudioPlayer(null, {
      updateInterval: 250,
      keepAudioSessionActive: true,
      // Music: keep minutes of audio, not a 20s "headlight" that rides the playhead.
      preferredForwardBufferDuration: 600,
    });
    this.player.loop = false;
    this.applyPlaybackSpeed();
    this.applyOutput();

    this.unsub = this.player.addListener('playbackStatusUpdate', (status) => {
      this.onStatus(status);
    });
    this.bindRemoteEvents();
    this.ensureSampling();

    if (this.source.length === 0) {
      await this.hydrate();
    }

    if (this.wantPlaying && this.currentItem()) {
      if (!this.player.isLoaded) {
        await this.loadCurrent(true, this.displayPosition() || this.restorePosition);
      } else {
        this.emit();
      }
      this.restorePosition = 0;
      return;
    }

    this.wantPlaying = false;
    if (this.currentItem()) {
      await this.loadCurrent(false, this.restorePosition);
      this.restorePosition = 0;
      return;
    }
    this.emit();
  }

  detach() {
    this.releaseSession();
    this.stopSampling();
    this.abortWebSource(true);
    this.htmlBufferUnsub?.();
    this.htmlBufferUnsub = null;
    this.unsub?.remove();
    this.unsub = null;
    this.remoteUnsub?.remove();
    this.remoteUnsub = null;
    this.wantPlaying = false;
    silenceHtmlAudio();
    this.clearLockScreen();
    try {
      this.player?.pause();
      this.player?.remove();
    } catch {
      // Player may already be released.
    }
    this.player = null;
    this.lastStatus = null;
    this.emit();
  }

  async reset() {
    this.prepareGen += 1;
    this.persistGen += 1;
    this.persistThrottle.cancel();
    this.releaseSession();
    this.abortWebSource(true);
    this.htmlBufferUnsub?.();
    this.htmlBufferUnsub = null;
    this.source = [];
    this.order = [];
    this.index = -1;
    this.shuffle = false;
    this.repeat = 'off';
    this.playbackSpeed = 1;
    this.applyPlaybackSpeed();
    this.startOffset = 0;
    this.pendingSeek = 0;
    this.restorePosition = 0;
    this.wantPlaying = false;
    this.contextId = null;
    this.continueWithSr = false;
    this.pendingItem = null;
    this.preparing = false;
    this.error = null;
    this.reportedStartFor = null;
    this.srStartFor = null;
    this.externalSeekWall = null;
    this.completion = idleCompletionGate();
    silenceHtmlAudio();
    this.clearLockScreen();
    try {
      this.player?.pause();
    } catch {
      // Player may already be released.
    }
    await this.clearPersisted();
    this.emit();
  }

  async playItems(items: BaseItem[], startIndex = 0, options?: PlayItemsOptions) {
    const tracks = items.filter(isAudio);
    if (tracks.length === 0) return;
    this.prepareGen += 1;
    this.preparing = false;
    this.pendingItem = null;

    if (
      options?.shuffle === undefined &&
      options?.startPosition === undefined &&
      !options?.paused &&
      !options?.keepOrder &&
      sameTrackList(tracks, this.source) &&
      this.order.length === tracks.length
    ) {
      if (options?.contextId) this.contextId = options.contextId;
      if (options?.continueWithSr !== undefined) this.continueWithSr = options.continueWithSr;
      // Same ids, but where they came from (recommendation or not) may differ.
      this.source = [...tracks];
      const playIndex = this.shuffle
        ? this.order.findIndex((sourceIndex) => sourceIndex === startIndex)
        : startIndex;
      const nextIndex = playIndex >= 0 ? playIndex : 0;
      if (nextIndex === this.index) {
        await this.togglePlay();
        return;
      }
      this.stopAudible();
      this.leaveCurrent(false);
      this.releaseSession();
      // After the leave, so the replaced track reports under its own session.
      adoptSrSession(null);
      this.index = nextIndex;
      this.wantPlaying = true;
      this.queued = null;
      await this.loadCurrent(true);
      return;
    }

    this.stopAudible();
    this.leaveCurrent(false);
    this.releaseSession();
    this.queued = null;
    // After the leave above, so the replaced track reports under its own session.
    adoptSrSession(options?.transfer?.srSessionId ?? null);
    this.adoptedStartId = options?.transfer?.startedItemId ?? null;
    this.listenAt = Date.now();
    if (options?.shuffle !== undefined) this.shuffle = options.shuffle;
    if (options?.repeat !== undefined) this.repeat = options.repeat;
    this.contextId = options?.contextId ?? null;
    this.continueWithSr =
      options?.continueWithSr !== undefined
        ? Boolean(options.continueWithSr)
        : isMixContext(this.contextId);
    this.source = [...tracks];
    const start = Math.max(0, Math.min(startIndex, tracks.length - 1));
    if (this.shuffle && !options?.keepOrder) {
      this.order = shuffledOrder(tracks.length, start);
      this.index = 0;
    } else {
      this.order = identityOrder(tracks.length);
      this.index = start;
    }
    const startSeconds = Math.max(0, options?.startPosition ?? 0);
    this.startOffset = 0;
    this.pendingSeek = 0;
    this.restorePosition = 0;
    this.wantPlaying = !options?.paused;
    this.lastStatus = null;
    this.emit();
    await this.loadCurrent(this.wantPlaying, startSeconds);
  }

  /** Play a collection that is already in memory, capped by the play-all setting. */
  async playCollection(items: BaseItem[], options?: PlayItemsOptions) {
    const shuffle = options?.shuffle ?? this.shuffle;
    const tracks = takePlayAll(items, useSettings.getState().playAllLimit, shuffle);
    if (!tracks.length) {
      if (options?.seed && isMixContext(options.contextId)) {
        await this.playMix(options.seed, options);
        return;
      }
      if (options?.seed) {
        await this.playItem(options.seed, options);
        return;
      }
      return;
    }
    await this.playItems(tracks, 0, options);
  }

  /** Radio / “This Is” only. Instant Mix is never used for a direct artist/album/playlist play. */
  async playMix(item: BaseItem, options?: PlayItemsOptions) {
    const ctx: PlayItemsOptions = {
      ...options,
      contextId: options?.contextId ?? `mix:${item.id}`,
      continueWithSr: options?.continueWithSr ?? true,
    };
    if (this.preparing && this.contextId === ctx.contextId) return;
    this.stopAudible();
    const gen = ++this.prepareGen;
    this.markPreparing(item, ctx.contextId);
    try {
      const tracks = await this.tracksForMix(item);
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pendingItem = null;
      if (!tracks.length) {
        this.wantPlaying = false;
        this.error = translate('errors.nothingToPlay');
        this.emit();
        useToast.getState().show(this.error);
        return;
      }
      await this.playItems(tracks, 0, ctx);
    } catch (error) {
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pendingItem = null;
      this.wantPlaying = false;
      this.error = playbackErrorText(error, 'errors.start');
      this.emit();
      useToast.getState().show(this.error);
    }
  }

  /** Play a tile: one track, or that album / playlist / artist catalog. Never Instant Mix. */
  async playItem(item: BaseItem, options?: PlayItemsOptions) {
    const ctx: PlayItemsOptions = { ...options, contextId: options?.contextId ?? item.id };
    const collection =
      item.type === 'MusicArtist' || item.type === 'MusicAlbum' || item.type === 'Playlist';
    if (isAudio(item) && !collection) {
      await this.playItems([item], 0, ctx);
      return;
    }
    if (this.preparing && this.contextId === (ctx.contextId ?? item.id)) return;
    this.stopAudible();
    const gen = ++this.prepareGen;
    this.markPreparing(item, ctx.contextId);
    try {
      const tracks = await this.tracksForItem(item);
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pendingItem = null;
      if (!tracks.length) {
        this.wantPlaying = false;
        this.error = translate('errors.nothingToPlay');
        this.emit();
        useToast.getState().show(this.error);
        return;
      }
      await this.playItems(tracks, openingIndex(tracks.length, ctx.shuffle), ctx);
    } catch (error) {
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pendingItem = null;
      this.wantPlaying = false;
      this.error = playbackErrorText(error, 'errors.start');
      this.emit();
      useToast.getState().show(this.error);
    }
  }

  private markPreparing(item: BaseItem, contextId?: string) {
    this.contextId = contextId ?? item.id;
    this.pendingItem = item;
    this.preparing = true;
    this.wantPlaying = true;
    this.error = null;
    this.emit();
  }

  private cancelPrepare() {
    this.prepareGen += 1;
    this.preparing = false;
    this.pendingItem = null;
    this.wantPlaying = false;
    if (!this.currentItem()) this.contextId = null;
    this.stopAudible();
    this.emit();
  }

  /** Stop output now so a new play cannot overlap the previous stream. */
  private stopAudible() {
    this.loadGen += 1;
    this.probing = false;
    this.moveGen += 1;
    this.endedHandled = true;
    this.advancing = true;
    this.ignoreEndUntil = Date.now() + 2000;
    this.completion = disarmCompletion(this.loadGen);
    this.abortWebSource();
    this.htmlBufferUnsub?.();
    this.htmlBufferUnsub = null;
    try {
      this.player?.pause();
    } catch {
      // Player may already be released.
    }
    silenceHtmlAudio();
  }

  private replaceSource(source: { uri: string; headers?: Record<string, string>; name?: string }) {
    try {
      this.player?.pause();
    } catch {
      // Player may already be released.
    }
    silenceHtmlAudio();
    this.player?.replace(source);
    silenceHtmlAudio(htmlMedia(this.player));
    this.applyOutput();
  }

  private playAllCap() {
    return resolvePlayAllLimit(useSettings.getState().playAllLimit);
  }

  /** Pages already scrolled, or a previous play of this same cap. */
  private cachedCollection(pagesKey: readonly unknown[], playKey: readonly unknown[], limit: number): BaseItem[] | null {
    const paged = queryClient.getQueryData<{ pages?: { items?: BaseItem[] | null; totalRecordCount?: number }[] }>(
      pagesKey
    );
    const fromPages = takeLoadedPages(paged?.pages, limit, COLLECTION_PAGE);
    if (fromPages) return fromPages;
    const played = queryClient.getQueryData<BaseItem[]>(playKey);
    return played ? played.slice(0, limit) : null;
  }

  private async tracksForItem(item: BaseItem): Promise<BaseItem[]> {
    const session = this.session;
    if (!session) return [];
    const api = createApi(session);
    const limit = this.playAllCap();
    const userId = session.userId;
    if (item.type === 'Playlist') {
      const cached = this.cachedCollection(
        queryKeys.playlistItems.pages(userId, item.id, COLLECTION_PAGE),
        queryKeys.playlistItems.play(userId, item.id, limit),
        limit
      );
      if (cached) {
        emitNet({ method: 'GET', path: `/Playlists/${item.id}/Items`, ms: 0, cacheHit: true });
        return cached;
      }
      return queryClient
        .fetchQuery({
          queryKey: queryKeys.playlistItems.play(userId, item.id, limit),
          queryFn: () => fetchPlaylistTracks(api, item.id, limit),
        })
        .then((tracks) => tracks.slice(0, limit));
    }
    if (item.type === 'MusicAlbum') {
      const cached = this.cachedCollection(
        queryKeys.albumTracks.pages(userId, item.id, COLLECTION_PAGE),
        queryKeys.albumTracks.play(userId, item.id, limit),
        limit
      );
      if (cached) {
        emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'album-play' });
        return cached;
      }
      return queryClient
        .fetchQuery({
          queryKey: queryKeys.albumTracks.play(userId, item.id, limit),
          queryFn: () => fetchAlbumTracks(api, item.id, limit),
        })
        .then((tracks) => tracks.slice(0, limit));
    }
    if (item.type === 'MusicArtist') {
      const cached = this.cachedCollection(
        queryKeys.artistTracks.pages(userId, item.id, COLLECTION_PAGE),
        queryKeys.artistTracks.play(userId, item.id, limit),
        limit
      );
      if (cached) {
        emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'artist-play' });
        return cached;
      }
      return queryClient
        .fetchQuery({
          queryKey: queryKeys.artistTracks.play(userId, item.id, limit),
          queryFn: () => fetchArtistTracks(api, item.id, limit),
        })
        .then((tracks) => tracks.slice(0, limit));
    }
    return [];
  }

  private async tracksForMix(item: BaseItem): Promise<BaseItem[]> {
    const session = this.session;
    if (!session) return [];
    const api = createApi(session);
    const limit = this.playAllCap();
    if (isSrEnabled()) {
      try {
        const kind =
          item.type === 'MusicArtist' ? 'artist' : item.type === 'MusicAlbum' ? 'album' : 'track';
        const payload = await fetchSrRadio(kind, item.id, limit);
        const items = await hydrateSrTracks(session, payload);
        if (items.length) return items.filter(isAudio).slice(0, limit);
      } catch {
        // Fall through to Jellyfin InstantMix.
      }
    }
    const mix = await api.instantMix(item.id, limit);
    return (mix.items ?? []).filter(isAudio).slice(0, limit);
  }

  async playItemInContext(item: BaseItem, context: BaseItem[], options?: PlayItemsOptions) {
    const tracks = context.filter(isAudio);
    const index = tracks.findIndex((entry) => entry.id === item.id);
    await this.playItems(tracks.length ? tracks : [item], index >= 0 ? index : 0, options);
  }

  async playNext(item: BaseItem) {
    if (!isAudio(item)) {
      if (this.source.length === 0 || this.index < 0) await this.playItem(item);
      return;
    }
    if (this.source.length === 0 || this.index < 0) {
      await this.playItems([item], 0);
      return;
    }
    this.source = [...this.source, item];
    const sourceIndex = this.source.length - 1;
    const next = [...this.order];
    next.splice(this.index + 1, 0, sourceIndex);
    this.order = next;
    this.queued = null;
    this.emit();
    void this.report('progress');
  }

  enqueue(item: BaseItem) {
    if (!isAudio(item)) {
      if (this.source.length === 0) void this.playItem(item);
      return;
    }
    if (this.source.length === 0) {
      void this.playItems([item], 0);
      return;
    }
    this.source = [...this.source, item];
    this.order = [...this.order, this.source.length - 1];
    this.queued = null;
    this.emit();
    void this.report('progress');
  }

  async togglePlay() {
    if (this.preparing) {
      this.cancelPrepare();
      return;
    }
    if (!this.player) return;
    if (this.releasedForCast && !this.wantPlaying) {
      // Its Jellyfin play session is closed, so open a new one at the same place.
      this.wantPlaying = true;
      await this.loadCurrent(true, this.displayPosition());
      return;
    }
    if (!this.wantPlaying && this.listenClosed()) {
      // Playing a finished or skipped track again is a new listen.
      this.wantPlaying = true;
      const position = this.displayPosition();
      const duration = this.displayDuration();
      await this.loadCurrent(true, duration > 0 && position > duration - 2 ? 0 : position);
      return;
    }
    if (this.wantPlaying) {
      this.wantPlaying = false;
      silenceHtmlAudio(htmlMedia(this.player));
      this.player.pause();
      this.lastStatus = this.player.currentStatus
        ? { ...this.player.currentStatus, playing: false }
        : this.lastStatus;
      this.emit();
      await this.report('progress', true);
      this.emitSrTransport('PAUSE');
      return;
    }

    this.wantPlaying = true;
    // A first play of a loaded track is a start, not a resume.
    const started = this.srStartFor === this.currentItem()?.id;
    this.emit();
    await this.applyPendingSeek();
    if (!this.player.isLoaded && this.currentItem()) {
      await this.loadCurrent(true, this.displayPosition());
      return;
    }
    await this.safePlay();
    this.lastStatus = this.player.currentStatus
      ? { ...this.player.currentStatus, playing: true }
      : this.lastStatus;
    this.emit();
    await this.report('progress', false);
    if (started) this.emitSrTransport('RESUME');
  }

  async pause() {
    if (!this.wantPlaying) {
      silenceHtmlAudio();
      try {
        this.player?.pause();
      } catch {
        // Player may already be released.
      }
      return;
    }
    this.wantPlaying = false;
    silenceHtmlAudio();
    this.player?.pause();
    await this.report('progress', true);
    this.emitSrTransport('PAUSE');
    this.emit();
  }

  /** What a device taking over this queue needs besides the track ids. */
  handoffState() {
    return {
      contextId: this.contextId,
      continueWithSr: this.continueWithSr,
      started: this.srStartFor !== null && this.srStartFor === this.currentItem()?.id,
    };
  }

  /** Only Android has a system media session to hide while another device plays. */
  setCasting(_casting: boolean) {}

  onCastKey(_listener: (key: CastKey) => void): () => void {
    return () => undefined;
  }

  /**
   * Hand playback to another device: stop here without SR events (the other device reports
   * the listen) and close the Jellyfin play session. The local queue is kept.
   */
  releaseForCast() {
    if (!this.currentItem()) return;
    this.consumedLeave = this.leaveTicket;
    // The element keeps its offset stream, so the offset must survive the stop.
    const startOffset = this.startOffset;
    this.quietStop();
    this.startOffset = startOffset;
    this.releaseSession();
    this.releasedForCast = true;
    this.emit();
  }

  /** Play if paused. A second play command from the lock screen does not pause. */
  async resume() {
    if (this.preparing) return;
    if (!this.wantPlaying) {
      await this.togglePlay();
      return;
    }
    await this.safePlay();
  }

  /** Seek using the player clock. A transcoded stream's 0 is `startOffset` into the song. */
  async seekFromPlayerClock(mediaSeconds: number) {
    await this.seek(wallFromPlayerClock(mediaSeconds, this.startOffset));
  }

  /** A Next press: skips even under repeat-one, which only loops a song that ends by itself. */
  async next() {
    this.holdRemoteNav();
    this.completion = disarmCompletion(this.loadGen);
    return this.enqueueTransition((gen) => this.advance(gen, false));
  }

  private enqueueTransition(work: (gen: number) => Promise<void>) {
    const gen = ++this.moveGen;
    const run = this.transition.then(() => {
      if (gen !== this.moveGen) return;
      return work(gen);
    });
    this.transition = run.then(
      () => undefined,
      () => undefined
    );
    void run.finally(() => {
      if (gen === this.moveGen) this.releaseRemoteNavSoon();
    });
    return run;
  }

  /** Swallow the system's extra next/previous while this skip is still opening. */
  private holdRemoteNav() {
    this.remoteNavBusy = true;
    this.remoteNavToken += 1;
  }

  private releaseRemoteNavSoon() {
    const token = this.remoteNavToken;
    setTimeout(() => {
      if (token === this.remoteNavToken) this.remoteNavBusy = false;
    }, 900);
  }

  private rememberStaleWall() {
    const wall = this.displayPosition();
    this.staleSeekWall = wall > 0.5 ? wall : null;
  }

  private async advance(gen: number, naturalEnd: boolean) {
    if (this.order.length === 0) return;
    this.rememberStaleWall();
    const leaving = this.currentItem();
    this.leaveCurrent(naturalEnd);
    const resolve = naturalEnd ? resolveAutoAdvance : resolveUserNext;
    const decision = resolve({
      index: this.index,
      queueLength: this.order.length,
      repeat: this.repeat,
    });
    if (decision.action === 'replay') {
      this.emitSrReplay(leaving);
      this.emitSrOnStart = false;
      this.armLeave();
      this.endedHandled = false;
      this.advancing = false;
      this.wantPlaying = true;
      this.resetPlayhead = true;
      this.completion = armCompletion(this.loadGen, leaving?.id ?? null);
      await this.seek(0);
      if (gen !== this.moveGen) return;
      await this.safePlay();
      return;
    }
    if (decision.action === 'stop') {
      // Next on the last song goes quiet while the next batch loads. The pause is not the user's.
      if (!naturalEnd && this.continueWithSr) {
        this.advancing = true;
        silenceHtmlAudio();
        this.player?.pause();
      }
      const extended = await this.extendQueueFromSr();
      if (gen !== this.moveGen) return;
      if (extended) {
        this.releaseSession();
        this.index += 1;
        this.queued = null;
        this.wantPlaying = true;
        await this.loadCurrent(true);
        return;
      }
      this.quietStop();
      this.releaseSession();
      this.emit();
      return;
    }
    if (gen !== this.moveGen) return;
    this.releaseSession();
    this.index = decision.index;
    this.queued = null;
    this.wantPlaying = true;
    if (gen !== this.moveGen) return;
    await this.loadCurrent(true);
  }

  private armLeave() {
    this.leaveTicket += 1;
  }

  private leaveCurrent(naturalEnd = false) {
    const leaving = this.currentItem();
    if (!leaving || this.consumedLeave === this.leaveTicket) return;
    this.consumedLeave = this.leaveTicket;
    this.emitSrLeave(leaving, this.displayPosition(), this.displayDuration(), naturalEnd);
  }

  private emitSrTransport(eventType: 'PAUSE' | 'RESUME') {
    const item = this.currentItem();
    if (!item || !isSrEnabled()) return;
    postSrEventSafe({
      eventType,
      item,
      positionMs: this.displayPosition() * 1000,
      durationMs: this.displayDuration() * 1000,
    });
  }

  private emitSrLeave(item: BaseItem | null, position: number, duration: number, naturalEnd: boolean) {
    if (!item || !isSrEnabled()) return;
    postSrEventSafe({
      eventType: leaveEventType(position, duration, naturalEnd),
      item,
      positionMs: position * 1000,
      durationMs: duration * 1000,
    });
  }

  private emitSrReplay(item: BaseItem | null) {
    if (!item || !isSrEnabled()) return;
    postSrEventSafe({
      eventType: 'REPLAY',
      item,
      positionMs: 0,
      durationMs: this.displayDuration() * 1000,
    });
  }

  private async extendQueueFromSr(): Promise<boolean> {
    if (!this.continueWithSr || !this.session) return false;
    const current = this.currentItem();
    if (!current) return false;
    this.extending = true;
    this.emit();
    try {
      const extra = await withTimeout(
        loadContinuationTracks(
          this.session,
          current.id,
          this.source.map((item) => item.id),
          20,
          this.contextId,
        ),
        EXTEND_TIMEOUT_MS,
      );
      if (!extra.length) return false;
      for (const item of extra) {
        this.source = [...this.source, item];
        this.order = [...this.order, this.source.length - 1];
      }
      return true;
    } catch {
      return false;
    } finally {
      this.extending = false;
      this.emit();
    }
  }

  async previous() {
    if (this.order.length === 0) return;
    const restart = this.displayPosition() > 3 || (this.index <= 0 && this.repeat !== 'all');
    if (restart) {
      this.holdRemoteNav();
      try {
        await this.seek(0);
      } finally {
        this.releaseRemoteNavSoon();
      }
      return;
    }
    const target = this.index <= 0 ? this.order.length - 1 : this.index - 1;
    this.rememberStaleWall();
    this.holdRemoteNav();
    return this.enqueueTransition(async (gen) => {
      if (gen !== this.moveGen || this.index === target) return;
      this.completion = disarmCompletion(this.loadGen);
      this.leaveCurrent(false);
      this.releaseSession();
      this.index = target;
      this.queued = null;
      this.wantPlaying = true;
      this.resetPlayhead = true;
      if (gen !== this.moveGen) return;
      await this.loadCurrent(true);
    });
  }

  /** Lock-screen / headset next. */
  async userNext() {
    await this.next();
  }

  async reloadCurrent() {
    if (!this.currentItem() || this.preparing) return;
    await this.loadCurrent(this.wantPlaying, this.displayPosition());
  }

  async skipTo(index: number) {
    if (index < 0 || index >= this.order.length) return;
    if (index === this.index) return;
    this.rememberStaleWall();
    this.holdRemoteNav();
    this.completion = disarmCompletion(this.loadGen);
    return this.enqueueTransition(async (gen) => {
      if (gen !== this.moveGen || index === this.index) return;
      this.leaveCurrent(false);
      this.releaseSession();
      this.index = index;
      this.queued = null;
      this.wantPlaying = true;
      this.resetPlayhead = true;
      if (gen !== this.moveGen) return;
      await this.loadCurrent(true);
    });
  }

  async seek(seconds: number) {
    const duration = this.displayDuration();
    const target = Math.max(0, duration > 0 ? Math.min(seconds, Math.max(0, duration - 0.15)) : seconds);
    const resume = this.wantPlaying;
    this.suppressRemoteSeekUntil = Date.now() + 1600;
    this.ignoreEndUntil = Date.now() + 1600;
    this.endedHandled = true;
    this.pendingSeek = target;
    this.emit();

    const mediaTarget = Math.max(0, target - this.startOffset);
    const mediaBuf = this.mediaBufferedEnd();
    const inBuffer = mediaBuf != null && mediaTarget <= mediaBuf + 0.35;
    const canFileSeek = this.canNativeSeek() && this.startOffset <= 0.05;
    if (this.player && !this.player.currentStatus?.didJustFinish && (canFileSeek || inBuffer)) {
      const nativeTarget = canFileSeek ? target : mediaTarget;
      try {
        await this.player.seekTo(nativeTarget);
        const landed = this.player.currentTime;
        if (Number.isFinite(landed) && Math.abs(landed - nativeTarget) <= 1.25) {
          this.pendingSeek = 0;
          if (canFileSeek) this.startOffset = 0;
          this.lastStatus = this.player.currentStatus
            ? { ...this.player.currentStatus, currentTime: landed, didJustFinish: false }
            : this.lastStatus;
          this.endedHandled = false;
          this.lastMediaTime = landed;
          this.lastMediaAt = Date.now();
          this.lastPos = canFileSeek ? landed : this.startOffset + landed;
          this.lastPosAt = Date.now();
          if (resume) {
            if (Platform.OS === 'web') await resumeWebTone();
            this.player.play();
          }
          await this.report('progress', !resume);
          this.emit();
          return;
        }
      } catch {
        // Native seek did not land — reopen at startTimeTicks.
      }
    }

    await this.loadCurrent(resume, target);
    await this.report('progress', !resume);
  }

  async setShuffle(enabled: boolean) {
    if (this.shuffle === enabled) {
      this.publishTransport();
      return;
    }
    await this.toggleShuffle();
  }

  async toggleShuffle() {
    if (this.source.length === 0) {
      this.shuffle = !this.shuffle;
      this.publishTransport();
      this.emit();
      return;
    }
    const sourceIndex = this.order[this.index] ?? 0;
    this.shuffle = !this.shuffle;
    if (this.shuffle) {
      this.order = shuffledOrder(this.source.length, sourceIndex);
      this.index = 0;
    } else {
      this.order = identityOrder(this.source.length);
      this.index = sourceIndex;
    }
    this.publishTransport();
    this.emit();
    await this.report('progress', !this.wantPlaying, true);
  }

  setRepeat(mode: RepeatModeName) {
    if (this.repeat === mode) {
      this.publishTransport();
      return;
    }
    this.repeat = mode;
    // Native loop swallows ended() and leaves currentTime at duration across replace().
    // Repeat-one is handled in software so REPLAY fires and skip-to-next can start at 0.
    if (this.player) this.player.loop = false;
    this.publishTransport();
    this.emit();
    // Unthrottled, so a controller sees the new mode at once.
    void this.report('progress', !this.wantPlaying, true);
  }

  cycleRepeat() {
    this.setRepeat(cycleRepeatMode(this.repeat));
  }

  setPlaybackSpeed(speed: number) {
    this.playbackSpeed = clampPlaybackSpeed(speed);
    this.applyPlaybackSpeed();
    this.emit();
  }

  cyclePlaybackSpeed() {
    this.setPlaybackSpeed(nextPlaybackSpeed(this.playbackSpeed));
  }

  setVolume(volume: number) {
    const next = clampVolume(volume);
    const changed = next !== this.volume;
    this.volume = next;
    this.applyOutput();
    if (!changed) return;
    if (this.volumeReportTimer) clearTimeout(this.volumeReportTimer);
    this.volumeReportTimer = setTimeout(() => {
      this.lastPostedPaused = null;
      void this.report('progress');
    }, 400);
  }

  setEq(eq: PlaybackTone) {
    this.eqEnabled = Boolean(eq.enabled);
    this.eqBands = normalizeBands(eq.bands);
    this.applyOutput();
  }

  private applyOutput() {
    const player = this.player;
    if (!player) return;
    if (Platform.OS === 'web') {
      applyWebTone(player, this.volume, { enabled: this.eqEnabled, bands: this.eqBands });
      return;
    }
    try {
      player.volume = this.volume;
    } catch {
      // Volume is best-effort. A browser can ignore element volume.
    }
  }

  private applyPlaybackSpeed() {
    const player = this.player as (AudioPlayer & { setPlaybackRate?: (rate: number) => void }) | null;
    try {
      player?.setPlaybackRate?.(this.playbackSpeed);
    } catch {
      // The expo player treats speed as best-effort.
    }
  }

  removeAt(index: number) {
    if (index < 0 || index >= this.order.length) return;
    const sourceIndex = this.order[index];
    const removingCurrent = index === this.index;
    if (removingCurrent) this.leaveCurrent(false);
    if (this.order.length === 1) this.releaseSession();
    this.order = this.order.filter((_, i) => i !== index).map((si) => (si > sourceIndex ? si - 1 : si));
    this.source = this.source.filter((_, i) => i !== sourceIndex);
    if (this.source.length === 0) {
      this.index = -1;
      this.startOffset = 0;
      this.pendingSeek = 0;
      this.wantPlaying = false;
      silenceHtmlAudio();
      this.player?.pause();
      this.clearLockScreen();
      void this.clearPersisted();
      this.emit();
      return;
    }
    if (index < this.index) this.index -= 1;
    else if (removingCurrent) {
      this.index = Math.min(index, this.order.length - 1);
      this.wantPlaying = true;
      void this.loadCurrent(true);
      return;
    }
    this.emit();
  }

  move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= this.order.length || to >= this.order.length) return;
    const next = [...this.order];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    if (this.index === from) this.index = to;
    else if (from < this.index && to >= this.index) this.index -= 1;
    else if (from > this.index && to <= this.index) this.index += 1;
    this.order = next;
    this.emit();
  }

  updateItem(item: BaseItem) {
    const { srRef: _origin, ...changes } = item;
    this.source = this.source.map((entry) => (sameId(entry.id, item.id) ? { ...entry, ...changes } : entry));
    this.emit();
  }

  private currentItem(): BaseItem | null {
    const sourceIndex = this.order[this.index];
    if (sourceIndex == null) return null;
    return this.source[sourceIndex] ?? null;
  }

  private playQueue(): BaseItem[] {
    const next = this.order
      .map((sourceIndex) => this.source[sourceIndex])
      .filter((item): item is BaseItem => Boolean(item));
    if (
      this.queued &&
      this.queued.length === next.length &&
      this.queued.every((item, i) => item === next[i])
    ) {
      return this.queued;
    }
    this.queued = next;
    return next;
  }

  private mediaTime(): number {
    const raw = this.player?.currentTime ?? this.lastStatus?.currentTime ?? 0;
    return Number.isFinite(raw) ? Math.max(0, raw) : 0;
  }

  private displayPosition(): number {
    if (this.externalSeekWall != null) {
      const landed = this.startOffset + this.mediaTime();
      if (Math.abs(landed - this.externalSeekWall) > 1.25) return this.externalSeekWall;
    }
    const media = this.startOffset + this.mediaTime();
    if (this.resetPlayhead && this.mediaTime() > 1.25) {
      return Math.max(0, this.pendingSeek);
    }
    if (this.pendingSeek > 0.05 && this.mediaTime() + 1 < this.pendingSeek) {
      return this.pendingSeek;
    }
    return media;
  }

  private displayBuffered(): number {
    return this.bufferRange().end;
  }

  private displayBufferedStart(): number {
    return this.bufferRange().start;
  }

  /**
   * Loaded region in wall-clock track time.
   * Unknown native buffers stay at the playhead — never a fake lookahead.
   */
  private bufferRange(): { start: number; end: number } {
    const position = this.displayPosition();
    const duration = this.displayDuration();
    const item = this.currentItem();
    if (!item || duration <= 0) return { start: position, end: position };
    if (useDownloads.getState().isDownloaded(item.id)) return { start: 0, end: duration };

    const media = htmlMedia(this.player);
    if (!media) return { start: position, end: position };

    const mediaTime = this.mediaTime();
    const loaded = rangeContaining(media.buffered, mediaTime) ?? rangeContaining(media.seekable, mediaTime);
    if (!loaded) return { start: position, end: position };

    const start = Math.min(duration, Math.max(0, this.startOffset + loaded.start));
    const end = Math.min(duration, Math.max(position, this.startOffset + loaded.end));
    return { start: Math.min(start, end), end };
  }

  /** End of the buffered media-time range that contains the playhead, or null if unknown. */
  private mediaBufferedEnd(): number | null {
    const media = htmlMedia(this.player);
    if (!media) return null;
    const loaded = rangeContaining(media.buffered, this.mediaTime());
    return loaded ? loaded.end : null;
  }

  private abortWebSource(revokeNow = false) {
    this.sourceAbort?.abort();
    this.sourceAbort = null;
    const stale = this.sourceObjectUrl;
    this.sourceObjectUrl = null;
    if (revokeNow) revokeMediaSourceUrl(stale);
    return stale;
  }

  private releaseSession() {
    const sessionId = this.playSessionId;
    const item = this.currentItem();
    const positionTicks = secondsToTicks(this.displayPosition());
    const queue = this.playQueue().map((entry) => ({ id: entry.id }));
    this.playSessionId = null;
    if (!sessionId || !item) return;
    void this.enqueueReport(() => this.reportStopped(item, sessionId, positionTicks, queue));
  }

  private async safePlay() {
    if (Platform.OS === 'web') await resumeWebTone();
    try {
      await Promise.resolve(this.player?.play());
    } catch (error) {
      if (isAbortError(error)) return;
      throw error;
    }
  }

  private ensureSampling() {
    if (Platform.OS !== 'web' || !this.player || this.sampleUnsub || this.sampleListeners.size === 0) return;
    if (!this.player.isAudioSamplingSupported) return;
    try {
      this.player.setAudioSamplingEnabled(true);
      this.sampleUnsub = this.player.addListener('audioSampleUpdate', (sample: AudioSample) => {
        const frames = sample.channels[0]?.frames;
        if (!frames?.length) return;
        const levels = bandsFromFrames(frames, 5);
        this.sampleListeners.forEach((listener) => listener(levels));
      });
    } catch {
      this.sampleUnsub = null;
    }
  }

  private stopSampling() {
    try {
      this.sampleUnsub?.remove();
      this.player?.setAudioSamplingEnabled(false);
    } catch {
      // Sampling is optional.
    }
    this.sampleUnsub = null;
  }

  private lastStarved = false;

  private htmlStarved(): boolean {
    const media = htmlMedia(this.player);
    return Boolean(media && this.wantPlaying && !media.ended && media.readyState < 3);
  }

  private emitBufferOnly() {
    const starved = this.htmlStarved();
    const end = this.displayBuffered();
    if (starved === this.lastStarved && Math.abs(end - this.lastEmittedBuffered) < 0.2) return;
    this.lastStarved = starved;
    this.lastEmittedBuffered = end;
    this.revision += 1;
    const snap = this.snapshot();
    this.listeners.forEach((listener) => listener(snap));
  }

  private bindHtmlBufferWatch() {
    this.htmlBufferUnsub?.();
    this.htmlBufferUnsub = null;
    const media = htmlMedia(this.player);
    if (!media) return;
    try {
      media.preload = 'auto';
    } catch {
      // Some wrappers ignore preload.
    }
    const handler = () => this.emitBufferOnly();
    media.addEventListener('progress', handler);
    media.addEventListener('loadeddata', handler);
    media.addEventListener('canplay', handler);
    media.addEventListener('canplaythrough', handler);
    media.addEventListener('waiting', handler);
    media.addEventListener('playing', handler);
    const timer = setInterval(handler, 350);
    this.htmlBufferUnsub = () => {
      media.removeEventListener('waiting', handler);
      media.removeEventListener('playing', handler);
      media.removeEventListener('progress', handler);
      media.removeEventListener('loadeddata', handler);
      media.removeEventListener('canplay', handler);
      media.removeEventListener('canplaythrough', handler);
      clearInterval(timer);
    };
  }

  private displayDuration(): number {
    const fromItem = ticksToSeconds(this.currentItem()?.runTimeTicks);
    const raw = this.player?.duration ?? this.lastStatus?.duration ?? 0;
    const fromPlayer = Number.isFinite(raw) && raw > 1 ? raw : 0;
    if (this.startOffset > 0) {
      if (fromItem > 0) return fromItem;
      if (fromPlayer > 0) return fromPlayer + this.startOffset;
      return 0;
    }
    return fromPlayer > 1 ? fromPlayer : fromItem;
  }

  private canNativeSeek(): boolean {
    const item = this.currentItem();
    if (!item) return false;
    if (useDownloads.getState().isDownloaded(item.id)) return true;
    const playerDur = this.player?.duration ?? this.lastStatus?.duration ?? 0;
    if (!Number.isFinite(playerDur) || playerDur <= 1) return false;
    const itemDur = ticksToSeconds(item.runTimeTicks);
    if (itemDur > 1 && Math.abs(playerDur - itemDur) > 2.5) return false;
    return true;
  }

  private async applyPendingSeek() {
    const target = this.pendingSeek;
    if (!(target > 0.05) || !this.player) return;
    // A transcode opened at startOffset already begins there.
    if (this.startOffset > 0.05) {
      this.pendingSeek = 0;
      return;
    }
    if (!this.canNativeSeek()) return;
    try {
      await this.player.seekTo(target);
      const landed = this.player.currentTime;
      if (!Number.isFinite(landed) || Math.abs(landed - target) > 1.25) {
        return;
      }
      this.pendingSeek = 0;
      this.startOffset = 0;
      // This source never plays from 0, and song end only counts once it has been heard.
      this.heardStart = true;
      this.lastMediaTime = landed;
      this.lastMediaAt = Date.now();
      this.lastStatus = this.player.currentStatus
        ? { ...this.player.currentStatus, currentTime: landed, didJustFinish: false }
        : this.lastStatus;
      this.lastPos = landed;
      this.lastPosAt = Date.now();
    } catch {
      // Keep pendingSeek; loadCurrent / seek will fall back to startTimeTicks.
    }
  }

  private quietStop() {
    this.wantPlaying = false;
    this.startOffset = 0;
    this.pendingSeek = 0;
    this.advancing = false;
    this.endedHandled = true;
    this.completion = disarmCompletion(this.loadGen);
    silenceHtmlAudio();
    try {
      this.player?.pause();
    } catch {
      // Player may already be released.
    }
    this.lastStatus = this.player?.currentStatus
      ? { ...this.player.currentStatus, playing: false, didJustFinish: false }
      : this.lastStatus;
  }

  private async advanceFromEnd() {
    this.endedHandled = true;
    this.advancing = true;
    // startOffset stays: the leave report below needs the song position, not the stream's.
    this.pendingSeek = 0;
    this.ignoreEndUntil = Date.now() + 1500;
    this.holdRemoteNav();
    await this.enqueueTransition((gen) => this.advance(gen, true));
  }

  private async loadCurrent(autoplay: boolean, startSeconds = 0) {
    const session = this.session;
    const player = this.player;
    const item = this.currentItem();
    const gen = (this.loadGen += 1);
    this.probing = false;
    this.wantPlaying = autoplay;
    if (!item) {
      this.advancing = false;
      this.wantPlaying = false;
      this.completion = disarmCompletion(gen);
      this.emit();
      return;
    }
    if (!session || !player) {
      this.emit();
      return;
    }

    this.error = null;
    this.advancing = true;
    this.endedHandled = true;
    this.ignoreEndUntil = Date.now() + 2500;
    this.suppressRemoteSeekUntil = Date.now() + 4_000;
    this.openedAt = Date.now();
    this.heardStart = false;
    this.completion = armCompletion(gen, item.id);
    this.lastPos = startSeconds;
    this.lastPosAt = Date.now();
    this.lastMediaTime = 0;
    this.lastMediaAt = Date.now();
    this.externalSeekWall = null;
    this.lastStatus = null;
    this.resetPlayhead = startSeconds <= 0.05;
    if (gen !== this.loadGen) return;
    if (this.playSessionId) this.releaseSession();
    this.playSessionId = createPlaySessionId();
    this.releasedForCast = false;
    this.reportedStartFor = null;
    // A reload of the track being listened to (seek, quality, recovery) carries the listen on.
    const continued = this.srStartFor === item.id && this.consumedLeave !== this.leaveTicket;
    this.srStartFor = continued || this.adoptedStartId === item.id ? item.id : null;
    this.adoptedStartId = null;
    this.emitSrOnStart = true;
    this.armLeave();

    const downloaded = useDownloads.getState().isDownloaded(item.id)
      ? useDownloads.getState().items[item.id]
      : undefined;
    const quality = useSettings.getState().quality;
    const start = Math.max(0, startSeconds);
    this.pendingSeek = start;
    this.loadStart = start;
    let fileSeek = Boolean(downloaded) || (Platform.OS !== 'web' && quality === 'original');
    if (!fileSeek && Platform.OS === 'web' && start > 0.05) {
      // The previous source is still loaded; its clock must not be read while we ask the server.
      this.probing = true;
      this.startOffset = 0;
      silenceHtmlAudio();
      try {
        player.pause();
      } catch {
        // Player may already be released.
      }
      fileSeek = await servesOriginalFile(
        streamUrl(session, item.id, quality, { playSessionId: this.playSessionId }),
      );
      if (gen !== this.loadGen) return;
      this.probing = false;
      this.pendingSeek = start;
    }
    this.startOffset = fileSeek || start <= 0.05 ? 0 : start;
    const staleUrl = this.abortWebSource();
    this.lastEmittedBuffered = -1;

    const uri =
      downloaded?.uri ??
      streamUrl(session, item.id, quality, {
        startTimeTicks: this.startOffset > 0.05 ? secondsToTicks(this.startOffset) : undefined,
        playSessionId: this.playSessionId,
      });
    const headers = downloaded || Platform.OS === 'web' ? undefined : streamHeaders(session);

    const useDirect = (reason?: unknown) => {
      if (gen !== this.loadGen) return;
      revokeMediaSourceUrl(this.sourceObjectUrl);
      this.sourceObjectUrl = null;
      try {
        this.replaceSource({ uri, headers, name: item.name });
        this.applyLockScreen(item);
        if (this.wantPlaying) void this.safePlay();
        else player.pause();
        this.bindHtmlBufferWatch();
      } catch (error) {
        if (!isAbortError(error) && reason) {
          this.error = playbackErrorText(error, 'errors.start');
          this.emit();
        }
      }
    };

    try {
      player.loop = false;
      if (gen !== this.loadGen) {
        revokeMediaSourceUrl(staleUrl);
        return;
      }

      const handle =
        !downloaded && Platform.OS === 'web' && canPumpMp3() ? createMediaSourceHandle() : null;

      if (handle) {
        this.sourceAbort = new AbortController();
        this.sourceObjectUrl = handle.objectUrl;
        const abort = this.sourceAbort;
        let gotChunk = false;
        this.replaceSource({ uri: handle.objectUrl, name: item.name });
        revokeMediaSourceUrl(staleUrl);
        this.applyLockScreen(item);
        void pumpIntoMediaSource({
          mediaSource: handle.mediaSource,
          url: uri,
          mime: handle.mime,
          signal: abort.signal,
          duration: fileSeek && start > 0.05 ? ticksToSeconds(item.runTimeTicks) : undefined,
          onProgress: () => {
            if (gen !== this.loadGen || abort.signal.aborted) return;
            const first = !gotChunk;
            gotChunk = true;
            // Seek before the first play so nothing is heard from the start of the file.
            if (first) {
              void this.applyPendingSeek().then(() => {
                if (gen === this.loadGen && this.wantPlaying) void this.safePlay();
              });
            }
            this.emitBufferOnly();
          },
        }).catch((error) => {
          if (abort.signal.aborted || gen !== this.loadGen) return;
          if (isAbortError(error)) return;
          if (gotChunk) return;
          useDirect(error);
        });
      } else {
        this.replaceSource({
          uri,
          headers,
          name: item.name,
        });
        revokeMediaSourceUrl(staleUrl);
        this.applyLockScreen(item);
        if (fileSeek && start > 0.05) {
          try {
            await player.seekTo(start);
            const landed = player.currentTime;
            if (Number.isFinite(landed) && Math.abs(landed - start) <= 1.25) {
              this.pendingSeek = 0;
              this.startOffset = 0;
              this.resetPlayhead = false;
              this.heardStart = true;
            }
          } catch {
            // Status handler will retry via resetPlayhead / pendingSeek.
          }
        }
        if (gen !== this.loadGen) return;
        if (autoplay) await this.safePlay();
        else player.pause();
      }
      if (gen !== this.loadGen) return;
      this.bindHtmlBufferWatch();
      useRecents.getState().touch(item);
      this.emit();
    } catch (error) {
      revokeMediaSourceUrl(staleUrl);
      if (gen !== this.loadGen) return;
      if (isAbortError(error)) return;
      this.advancing = false;
      this.wantPlaying = false;
      this.error = playbackErrorText(error, 'errors.start');
      this.emit();
    }
  }

  private applyLockScreen(item: BaseItem) {
    const session = this.session;
    const player = this.player;
    if (!session || !player) return;
    const artworkUrl = useDownloads.getState().recordFor(item.id)?.artworkUri ?? imageUrl(session, item, 600) ?? undefined;
    const metadata = {
      title: item.name,
      artist: artistLine(item),
      albumTitle: item.album,
      artworkUrl,
    };
    try {
      if (this.lockScreenOwned) {
        player.updateLockScreenMetadata(metadata);
      } else {
        player.setActiveForLockScreen(true, metadata, lockScreenControls(this.transportState()));
        this.lockScreenOwned = true;
      }
    } catch (error) {
      logger.warn('Failed to activate lock-screen controls', { error });
    }
    bindMediaSessionTransport(this);
    this.publishTransport();
  }

  private transportState() {
    const settings = useSettings.getState();
    const scheme = Appearance.getColorScheme() === 'light' ? 'light' : 'dark';
    const colors = resolveColors(settings.themeId ?? 'system', settings.accentId ?? 'theme', scheme);
    const durationMs = Math.max(0, Math.round(this.displayDuration() * 1000));
    this.publishedForItem = this.currentItem()?.id ?? null;
    return {
      shuffle: this.shuffle,
      repeat: this.repeat,
      durationMs,
      positionOffsetMs: Math.max(0, Math.round(this.startOffset * 1000)),
      accentColor: colors.accent,
      iconColor: colors.text,
      mutedColor: colors.textSub,
    };
  }

  private publishTransport() {
    const player = this.player as (AudioPlayer & {
      updateLockScreenTransport?: (
        shuffleEnabled: boolean,
        repeatMode: RepeatModeName,
        durationMs: number,
        positionOffsetMs: number,
        accentColor: string,
        iconColor: string,
        mutedColor: string
      ) => void;
    }) | null;
    const state = this.transportState();
    try {
      player?.updateLockScreenTransport?.(
        state.shuffle,
        state.repeat,
        state.durationMs,
        state.positionOffsetMs,
        state.accentColor,
        state.iconColor,
        state.mutedColor
      );
    } catch {
      // The dev client must be rebuilt before this native method exists.
    }
  }

  private clearLockScreen() {
    this.lockScreenOwned = false;
    try {
      this.player?.clearLockScreenControls();
    } catch {
      // Player may already be released.
    }
  }

  private bindRemoteEvents() {
    this.remoteUnsub?.remove();
    this.remoteUnsub = null;
    const player = this.player;
    if (!player || Platform.OS === 'web') return;
    const remote = player as unknown as {
      addListener: (
        event: string,
        listener: (payload?: { position?: number; enabled?: boolean; mode?: string; perform?: boolean | number }) => void
      ) => { remove: () => void };
    };
    const onSkip = (direction: 'next' | 'previous') => {
      const now = Date.now();
      if (this.remoteNavBusy || this.advancing || !acceptRemoteSkip(this.lastRemoteSkipAt, now)) return;
      this.lastRemoteSkipAt = now;
      if (direction === 'next') void this.userNext();
      else void this.previous();
    };
    const subs = [
      remote.addListener('onRemoteNextTrack', () => onSkip('next')),
      remote.addListener('onRemotePreviousTrack', () => onSkip('previous')),
      remote.addListener('onRemoteShuffle', (payload) => {
        const now = Date.now();
        if (!acceptRemoteSkip(this.lastRemoteShuffleAt, now)) return;
        this.lastRemoteShuffleAt = now;
        void this.setShuffle(shuffleFromRemote(payload?.enabled, this.shuffle));
      }),
      remote.addListener('onRemoteRepeat', (payload) => {
        const now = Date.now();
        if (!acceptRemoteSkip(this.lastRemoteRepeatAt, now)) return;
        this.lastRemoteRepeatAt = now;
        this.setRepeat(repeatModeFromRemote(payload?.mode, this.repeat));
      }),
      remote.addListener('onRemoteSeek', (payload) => {
        const position = payload?.position;
        if (typeof position !== 'number' || !Number.isFinite(position)) return;
        const perform = payload?.perform === true || payload?.perform === 1;
        const decision = this.remoteSeekDecision(position, perform);
        if (decision === 'reopen') {
          void this.seek(wallFromPlayerClock(position, this.startOffset));
          return;
        }
        if (decision === 'note') this.noteExternalSeek(position);
      }),
    ];
    this.remoteUnsub = {
      remove: () => {
        subs.forEach((sub) => sub.remove());
      },
    };
  }

  private remoteSeekDecision(mediaSeconds: number, perform: boolean): RemoteSeekDecision {
    return classifyRemoteSeek({
      mediaSeconds,
      startOffset: this.startOffset,
      displayPosition: this.displayPosition(),
      openedAgoMs: this.openedAt > 0 ? Date.now() - this.openedAt : Number.POSITIVE_INFINITY,
      advancing: this.advancing,
      suppressed: Date.now() < this.suppressRemoteSeekUntil,
      perform,
      staleWall: this.staleSeekWall,
    });
  }

  /** Lock-screen scrub already moved the native playhead. Report that position; do not seek again. */
  private noteExternalSeek(mediaSeconds: number) {
    if (this.advancing || this.preparing || !this.currentItem()) return;
    const now = Date.now();
    if (now < this.suppressRemoteSeekUntil) return;
    this.suppressRemoteSeekUntil = now + 900;
    const wall = wallFromPlayerClock(mediaSeconds, this.startOffset);
    const duration = this.displayDuration();
    const clamped = duration > 0 ? Math.min(wall, Math.max(0, duration - 0.05)) : wall;
    this.externalSeekWall = clamped;
    const nearEnd = duration > 1 && clamped >= duration - 0.4;
    if (!nearEnd) this.ignoreEndUntil = now + 1200;
    this.lastPos = clamped;
    this.lastPosAt = now;
    this.lastMediaTime = Math.max(0, mediaSeconds);
    this.lastMediaAt = now;
    this.lastProgressAt = now;
    void this.report('progress', !this.wantPlaying);
    this.emit();
  }

  private onStatus(status: AudioStatus) {
    if (this.probing) return;
    if (status.error) {
      this.error = playbackErrorText(status.error);
    }

    const nativeComplete = isNativeTrackComplete(status);
    const requestedStart = this.loadStart > 0.05 ? this.loadStart : 0;
    const stuck = playheadLooksStuckAtEnd(
      status.currentTime,
      this.openedAt > 0 ? Date.now() - this.openedAt : 0,
      requestedStart
    );
    // replace() reports the previous item's clock once. Seeking to 0 here
    // rebuffers the new song and starts it again. Keep showing 0 until a real clock arrives.
    if (this.resetPlayhead && stuck && !nativeComplete) {
      this.emit();
      return;
    }
    if (
      this.resetPlayhead &&
      !nativeComplete &&
      status.currentTime <= 1.25 &&
      this.openedAt > 0 &&
      Date.now() - this.openedAt > 600
    ) {
      this.resetPlayhead = false;
    }

    const prevMedia = this.lastMediaTime;
    const prevAt = this.lastMediaAt;
    this.lastMediaTime = Number.isFinite(status.currentTime) ? status.currentTime : 0;
    this.lastMediaAt = Date.now();
    const trackId = this.currentItem()?.id ?? null;
    if (trackId && trackId !== this.publishedForItem && this.displayDuration() > 0) {
      this.publishTransport();
    }
    if (!nativeComplete && status.currentTime <= 1.25) this.heardStart = true;
    if (status.playing && !nativeComplete && (this.heardStart || this.startOffset > 0.05)) {
      this.heardLoadGen = this.loadGen;
      this.listenAt = Date.now();
    }
    if (
      this.externalSeekWall != null &&
      Math.abs(this.startOffset + this.lastMediaTime - this.externalSeekWall) <= 1.25
    ) {
      this.externalSeekWall = null;
    }
    if (
      !nativeComplete &&
      !this.advancing &&
      !this.resetPlayhead &&
      !this.preparing &&
      this.pendingSeek <= 0.05 &&
      Date.now() >= this.suppressRemoteSeekUntil &&
      isExternalSeek({
        previousMediaTime: prevMedia,
        mediaTime: this.lastMediaTime,
        elapsedMs: Date.now() - prevAt,
      }) &&
      this.remoteSeekDecision(this.lastMediaTime, false) === 'note'
    ) {
      this.noteExternalSeek(this.lastMediaTime);
    }
    if (
      this.repeat === 'one' &&
      !this.advancing &&
      !this.resetPlayhead &&
      !nativeComplete &&
      isNativeLoopWrap(prevMedia, this.lastMediaTime, this.displayDuration() || status.duration)
    ) {
      const item = this.currentItem();
      this.emitSrLeave(item, prevMedia, this.displayDuration() || status.duration, true);
      this.emitSrReplay(item);
      this.emitSrOnStart = false;
      this.reportedStartFor = item?.id ?? this.reportedStartFor;
      this.armLeave();
    }

    this.lastStatus = status;
    this.syncWantPlayingFromStatus(status);

    const pos = this.displayPosition();
    if (Math.abs(pos - this.lastPos) >= 0.08) {
      this.lastPos = pos;
      this.lastPosAt = Date.now();
    }

    if (status.playing && !nativeComplete && status.currentTime > 0.12 && !stuck) {
      this.advancing = false;
      this.endedHandled = false;
      this.resetPlayhead = false;
    }

    if (status.isLoaded && this.pendingSeek > 0.05 && !nativeComplete) {
      if (this.canNativeSeek()) {
        void this.applyPendingSeek();
      } else if (this.startOffset > 0.05 || status.duration <= 1) {
        this.pendingSeek = 0;
      }
    }

    const duration = Math.max(this.displayDuration(), status.duration);
    const earlyEnd = nativeComplete && duration > 8 && status.currentTime < 3;
    const heard = this.heardLoadGen === this.loadGen && !earlyEnd;
    const decision = acceptCompletion({
      gate: heard ? this.completion : disarmCompletion(this.loadGen),
      itemId: this.currentItem()?.id ?? null,
      loadGen: this.loadGen,
      status,
      now: Date.now(),
      ignoreEndUntil: this.ignoreEndUntil,
      pendingSeek: this.pendingSeek,
    });
    if (heard) this.completion = decision.gate;
    if (decision.accept) {
      void this.advanceFromEnd();
      this.emit();
      return;
    }

    const now = Date.now();
    if (this.wantPlaying && status.playing && now - this.lastProgressAt > 10_000) {
      this.lastProgressAt = now;
      void this.report('progress', false);
    }
    if (this.wantPlaying && status.playing && this.reportedStartFor !== this.currentItem()?.id) {
      void this.report('start');
    }
    this.emit();
  }

  private enqueueReport(work: () => Promise<void>) {
    this.reportChain = this.reportChain.then(work, work);
    return this.reportChain;
  }

  private async report(kind: 'start' | 'progress', paused?: boolean, includeQueue = false) {
    const session = this.session;
    const item = this.currentItem();
    const playSessionId = this.playSessionId;
    if (!session || !item || !playSessionId) return;
    const isPaused = paused ?? !this.wantPlaying;
    if (kind === 'start') {
      if (this.reportedStartFor === item.id) return;
      this.reportedStartFor = item.id;
    }
    if (
      kind === 'progress' &&
      this.reportedStartFor === item.id &&
      queueKey(this.playQueue()) !== this.publishedQueue
    ) {
      includeQueue = true;
    }
    if (kind === 'progress' && !includeQueue) {
      const pauseChanged = this.lastPostedPaused !== isPaused;
      if (!pauseChanged && Date.now() - this.lastProgressPostAt < 8_000) return;
      this.lastProgressPostAt = Date.now();
      this.lastPostedPaused = isPaused;
    }
    const sendSrStart = kind === 'start' && this.emitSrOnStart && this.srStartFor !== item.id;
    if (kind === 'start') this.emitSrOnStart = true;
    await this.enqueueReport(async () => {
      if (this.playSessionId !== playSessionId) return;
      if (this.session?.accessToken !== session.accessToken) return;
      const api = createApi(session);
      const positionTicks = secondsToTicks(this.displayPosition());
      const queue = this.playQueue().map((entry) => ({ id: entry.id }));
      const quality = useSettings.getState().quality;
      const localFile = useDownloads.getState().isDownloaded(item.id);
      const playMethod: PlayMethod =
        localFile || (Platform.OS !== 'web' && quality === 'original') ? 'DirectPlay' : 'Transcode';
      const body = buildPlayingBody({
        kind,
        itemId: item.id,
        playSessionId,
        isPaused,
        canSeek: localFile || this.startOffset <= 0.05,
        positionTicks,
        playMethod,
        repeatMode: jellyfinRepeat(this.repeat),
        playbackOrder: (this.shuffle ? 'Shuffle' : 'Default') as PlaybackOrder,
        queue,
        includeQueue,
        volume: this.volume,
      });
      if (sendSrStart && this.srStartFor !== item.id) {
        this.srStartFor = item.id;
        postSrEventSafe({
          eventType: 'PLAY_START',
          item,
          positionMs: this.displayPosition() * 1000,
          durationMs: this.displayDuration() * 1000,
        });
      }
      try {
        const key = queueKey(queue);
        if (body.nowPlayingQueue && key !== this.publishedQueue) {
          await api.reportStopped(queueSyncBody(queue));
          this.publishedQueue = key;
        }
        if (kind === 'start') {
          await api.reportPlaying(body);
          if (this.playSessionId !== playSessionId) return;
          this.reportedStartFor = item.id;
        } else {
          await api.reportProgress(body);
        }
      } catch {
        // Reporting is best-effort; streaming still works without it.
      }
    });
  }

  private syncWantPlayingFromStatus(status: AudioStatus) {
    if (this.advancing || this.preparing || this.resetPlayhead) return;
    if (!status.isLoaded || isNativeTrackComplete(status) || status.isBuffering) return;
    if (this.pendingSeek > 0.05) return;
    if (this.wantPlaying === status.playing) return;
    this.wantPlaying = status.playing;
    bindMediaSessionTransport(this);
    if (status.playing) {
      void this.report('progress', false);
      this.emitSrTransport('RESUME');
    } else {
      void this.report('progress', true);
      this.emitSrTransport('PAUSE');
    }
  }

  private async reportStopped(
    item: BaseItem,
    playSessionId: string,
    positionTicks: number,
    queue: { id: string }[]
  ) {
    const session = this.session;
    if (!session) return;
    const api = createApi(session);
    try {
      await api.reportStopped({
        itemId: item.id,
        playSessionId,
        positionTicks,
        nowPlayingQueue: queue,
      });
      this.publishedQueue = queueKey(queue);
    } catch {
      // Best-effort.
    }
  }

  private emit() {
    this.revision += 1;
    const snap = this.snapshot();
    this.listeners.forEach((listener) => listener(snap));
    this.persistThrottle.schedule();
  }

  /** The loaded track's listen was started and then left: finished, skipped or handed away. */
  private listenClosed(): boolean {
    const id = this.currentItem()?.id;
    return Boolean(id) && this.srStartFor === id && this.consumedLeave === this.leaveTicket;
  }

  private openListen(): OpenListen | undefined {
    const id = this.currentItem()?.id;
    if (!id || this.srStartFor !== id || this.consumedLeave === this.leaveTicket) return undefined;
    return { trackId: id, sessionId: srClientSessionId(), at: this.listenAt };
  }

  private async persist(gen = this.persistGen) {
    if (gen !== this.persistGen) return;
    if (this.source.length === 0) {
      await this.clearPersisted();
      return;
    }
    const payload: PersistedPlayback = {
      source: this.source,
      order: this.order,
      index: this.index,
      shuffle: this.shuffle,
      repeat: this.repeat,
      playbackSpeed: this.playbackSpeed,
      position: this.displayPosition(),
      listen: this.openListen(),
      contextId: this.contextId,
      continueWithSr: this.continueWithSr,
      userId: this.session?.userId,
      serverId: this.session?.serverId,
      serverUrl: this.session?.serverUrl,
    };
    try {
      await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify(payload));
      if (gen !== this.persistGen && this.source.length === 0) {
        await AsyncStorage.removeItem(PERSIST_KEY);
      }
    } catch {
      // Persistence is best-effort.
    }
  }

  private async hydrate() {
    try {
      const raw = await AsyncStorage.getItem(PERSIST_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as PersistedPlayback;
      if (!Array.isArray(saved.source) || saved.source.length === 0) return;
      if (this.source.length > 0) return;
      const session = this.session;
      if (saved.userId && session?.userId && saved.userId !== session.userId) return;
      if (saved.serverId && session?.serverId && saved.serverId !== session.serverId) return;
      if (!saved.serverId && saved.serverUrl && session?.serverUrl && saved.serverUrl !== session.serverUrl) return;
      this.source = saved.source;
      this.order =
        Array.isArray(saved.order) && saved.order.length === saved.source.length
          ? saved.order
          : identityOrder(saved.source.length);
      this.index = Math.max(0, Math.min(saved.index ?? 0, this.order.length - 1));
      this.shuffle = Boolean(saved.shuffle);
      this.repeat = saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off';
      this.playbackSpeed = clampPlaybackSpeed(saved.playbackSpeed ?? 1);
      const duration = ticksToSeconds(this.currentItem()?.runTimeTicks);
      const position = Math.max(0, saved.position ?? 0);
      this.restorePosition = duration > 0 && position > duration - 2 ? 0 : position;
      if (canResumeListen(saved.listen, this.currentItem()?.id, this.restorePosition, Date.now())) {
        adoptSrSession(saved.listen.sessionId);
        this.adoptedStartId = saved.listen.trackId;
        this.listenAt = saved.listen.at;
      }
      this.contextId = saved.contextId ?? null;
      this.continueWithSr = Boolean(saved.continueWithSr);
      this.wantPlaying = false;
    } catch {
      // Ignore a corrupt snapshot.
    }
  }

  private async clearPersisted() {
    this.persistGen += 1;
    this.persistThrottle.cancel();
    try {
      await AsyncStorage.removeItem(PERSIST_KEY);
    } catch {
      // Ignore.
    }
  }
}

export const playback = new PlaybackEngine();

export { emptySnapshot };
