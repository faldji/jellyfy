import AsyncStorage from '@react-native-async-storage/async-storage';
import { PermissionsAndroid, Platform } from 'react-native';

import { notifyUnauthorized, authorizationHeader } from '@/api/client';
import { imageUrl, streamUrl, type Session } from '@/api/jellyfin';
import { adoptSrSession, postSrEventSafe, srClientSessionId } from '@/api/sr';
import { canResumeListen, type OpenListen } from '@/playback/listen';
import type { BaseItem } from '@/api/types';
import { translate } from '@/i18n';
import { playbackErrorText } from '@/i18n/playback-error';
import { artistLine, ticksToSeconds } from '@/lib/format';
import { createPlaySessionId } from '@/lib/ids';
import { logger } from '@/lib/logger';
import { isAudio } from '@/lib/media';
import { EXTEND_TIMEOUT_MS, withTimeout } from '@/lib/transport-busy';
import { resolvePlayAllLimit, takePlayAll } from '@/lib/play-all';
import {
  idleVisit,
  isStaleNativeEvent,
  reduceNativeEvent,
  shouldAdoptNativeQueue,
  shouldExtendBeforeNext,
  shouldPrefetchSr,
  shouldPushRestoredQueue,
  takeSrEffects,
  type NativeEvent,
  type NativeQueueMeta,
  type SrEffect,
  type VisitState,
} from '@/playback/android-plan';
import { alignRows, parseNativeEvent, resolvePlaybackTarget, syntheticItem } from '@/playback/android-queue';
import { loadContinuationTracks, loadTracksForItem, loadTracksForMix } from '@/playback/catalog';
import { clampVolume, eqCommandPayload, normalizeBands, type PlaybackTone } from '@/playback/eq';
import {
  clampPlaybackSpeed,
  cyclePlaybackSpeed as nextPlaybackSpeed,
  type CastKey,
  type PlaybackSnapshot,
  type PlayItemsOptions,
  type RepeatModeUi,
} from '@/playback/engine-types';
import type { NativePort } from '@/playback/native-port';
import { identityOrder, movePlayhead, openingIndex, shuffledOrder } from '@/playback/queue-order';
import { cycleRepeatMode } from '@/playback/remote';
import { leaveEventType } from '@/playback/transport';
import { useDownloads } from '@/store/downloads';
import { useRecents } from '@/store/recents';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const PERSIST_KEY = 'jellyfy.playback';

type Row = {
  item: BaseItem;
  id: string;
  sourceIndex: number;
  usingLocal: boolean;
};

type PersistedPlayback = {
  listen?: OpenListen;
  source: BaseItem[];
  order: number[];
  queueItemIds?: string[];
  index: number;
  shuffle: boolean;
  repeat: RepeatModeUi;
  position: number;
  playbackSpeed?: number;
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

function sameIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}


/**
 * Android playback client. Media3 owns the playlist, the clock, and Jellyfin
 * session posts. This object projects that state into the UI and asks for a
 * new queue. It does not advance tracks.
 */
export class AndroidPlaybackEngine {
  private session: Session | null = null;
  private rows: Row[] = [];
  private replacedRows: Row[] = [];
  private index = -1;
  private shuffle = false;
  private repeat: RepeatModeUi = 'off';
  private playbackSpeed = 1;
  private volume = 1;
  private eqEnabled = false;
  private eqBands = normalizeBands(undefined);
  private toneTimer: ReturnType<typeof setTimeout> | null = null;
  private toneUnsupported = false;
  private playing = false;
  private buffering = false;
  private preparing = false;
  private pending: BaseItem | null = null;
  private contextId: string | null = null;
  private continueWithSr = false;
  private error: string | null = null;
  private positionSec = 0;
  private durationSec = 0;
  private bufferedSec = 0;
  private bufferedStartSec = 0;
  private revision = 0;
  private generation = 0;
  private prepareGen = 0;
  private visit: VisitState = idleVisit();
  private listeners = new Set<Listener>();
  private queued: BaseItem[] | null = null;
  private chain: Promise<void> = Promise.resolve();
  private attached = false;
  private listening = false;
  private unsub: (() => void) | null = null;
  private downloadUnsub: (() => void) | null = null;
  private attachGate: Promise<void> | null = null;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private persistGen = 0;
  private lastPersistRequest = 0;
  private extending = false;
  private extendBusy = false;
  private extendInflight: Promise<boolean> | null = null;
  private prefetchedFor: string | null = null;
  private extendFailedFor: string | null = null;
  private heldPause: Extract<SrEffect, { type: 'pause' }> | null = null;
  /** Set while a cast hand-off pause is in flight, so it reaches SR as nothing. */
  private castQuiet = false;
  private casting = false;
  private castKeyListener: ((key: CastKey) => void) | null = null;
  private adoptedStartId: string | null = null;
  private adoptedFromRestore = false;
  private listenAt = 0;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly port: NativePort) {}

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeSamples(_listener: (levels: number[]) => void): () => void {
    return () => undefined;
  }

  snapshot(): PlaybackSnapshot {
    const current = this.preparing && this.pending ? this.pending : (this.rows[this.index]?.item ?? null);
    return {
      queue: this.playQueue(),
      index: this.rows.length ? this.index : -1,
      current,
      playing: this.playing,
      buffering: this.preparing || this.buffering,
      preparing: this.preparing,
      extending: this.extending,
      loaded: this.rows.length > 0 && !this.preparing,
      position: this.positionSec,
      duration: this.durationSec,
      buffered: this.bufferedSec,
      bufferedStart: this.bufferedStartSec,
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

  detach() {
    if (!this.attached) return;
    this.session = null;
    void this.command('setSession', 'null').catch(() => undefined);
  }

  async reset() {
    this.prepareGen += 1;
    this.persistGen += 1;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    this.rows = [];
    this.queued = null;
    this.index = -1;
    this.shuffle = false;
    this.repeat = 'off';
    this.playbackSpeed = 1;
    this.playing = false;
    this.buffering = false;
    this.preparing = false;
    this.pending = null;
    this.contextId = null;
    this.continueWithSr = false;
    this.error = null;
    this.positionSec = 0;
    this.durationSec = 0;
    this.bufferedSec = 0;
    this.bufferedStartSec = 0;
    this.visit = idleVisit();
    this.generation = 0;
    if (this.attached) {
      try {
        await this.command('stop', '');
      } catch {
        // The service may already be gone.
      }
    }
    await this.clearPersisted();
    this.emit();
  }

  async playItems(items: BaseItem[], startIndex = 0, options?: PlayItemsOptions) {
    const tracks = items.filter(isAudio);
    if (tracks.length === 0) return;
    this.prepareGen += 1;
    this.preparing = false;
    this.pending = null;

    const start = Math.max(0, Math.min(startIndex, tracks.length - 1));
    const sameList =
      options?.shuffle === undefined &&
      options?.startPosition === undefined &&
      !options?.paused &&
      !options?.keepOrder &&
      sameIds(
        [...this.rows].sort((a, b) => a.sourceIndex - b.sourceIndex).map((row) => row.item.id),
        tracks.map((item) => item.id)
      );
    if (sameList) {
      if (options?.contextId) this.contextId = options.contextId;
      if (options?.continueWithSr !== undefined) this.continueWithSr = options.continueWithSr;
      // Same ids, but where they came from (recommendation or not) may differ.
      [...this.rows]
        .sort((a, b) => a.sourceIndex - b.sourceIndex)
        .forEach((row, i) => {
          row.item = tracks[i] as BaseItem;
        });
      this.queued = null;
      const playIndex = this.rows.findIndex((row) => row.sourceIndex === start);
      const nextIndex = playIndex >= 0 ? playIndex : 0;
      if (nextIndex === this.index) {
        await this.togglePlay();
        return;
      }
      this.adoptSession(undefined);
      await this.skipTo(nextIndex);
      return;
    }

    if (options?.shuffle !== undefined) this.shuffle = options.shuffle;
    if (options?.repeat !== undefined) this.repeat = options.repeat;
    this.contextId = options?.contextId ?? null;
    this.continueWithSr =
      options?.continueWithSr !== undefined ? Boolean(options.continueWithSr) : isMixContext(this.contextId);
    const order = this.shuffle && !options?.keepOrder ? shuffledOrder(tracks.length, start) : identityOrder(tracks.length);
    const index = this.shuffle && !options?.keepOrder ? 0 : start;
    this.adoptSession(options?.transfer, tracks[start]?.id);
    this.replacedRows = this.rows;
    this.rows = order.map((sourceIndex) => ({
      item: tracks[sourceIndex] as BaseItem,
      id: createPlaySessionId(),
      sourceIndex,
      usingLocal: false,
    }));
    this.queued = null;
    this.index = index;
    this.positionSec = Math.max(0, options?.startPosition ?? 0);
    this.durationSec = ticksToSeconds(this.rows[index]?.item.runTimeTicks);
    this.playing = !options?.paused;
    this.error = null;
    this.emit();
    try {
      await this.pushQueue(this.playing, index, Math.round(this.positionSec * 1000));
    } catch (error) {
      this.playing = false;
      this.error = playbackErrorText(error);
      this.emit();
      useToast.getState().show(this.error);
    }
  }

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

  async playMix(item: BaseItem, options?: PlayItemsOptions) {
    const ctx: PlayItemsOptions = {
      ...options,
      contextId: options?.contextId ?? `mix:${item.id}`,
      continueWithSr: options?.continueWithSr ?? true,
    };
    if (this.preparing && this.contextId === ctx.contextId) return;
    const gen = ++this.prepareGen;
    this.markPreparing(item, ctx.contextId);
    try {
      const tracks = await this.tracksForMix(item);
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pending = null;
      if (!tracks.length) {
        this.playing = false;
        this.error = translate('errors.nothingToPlay');
        this.emit();
        useToast.getState().show(this.error);
        return;
      }
      await this.playItems(tracks, 0, ctx);
    } catch (error) {
      if (gen !== this.prepareGen) return;
      this.failPrepare(error);
    }
  }

  async playItem(item: BaseItem, options?: PlayItemsOptions) {
    const ctx: PlayItemsOptions = { ...options, contextId: options?.contextId ?? item.id };
    const collection = item.type === 'MusicArtist' || item.type === 'MusicAlbum' || item.type === 'Playlist';
    if (isAudio(item) && !collection) {
      await this.playItems([item], 0, ctx);
      return;
    }
    if (this.preparing && this.contextId === (ctx.contextId ?? item.id)) return;
    const gen = ++this.prepareGen;
    this.markPreparing(item, ctx.contextId);
    try {
      const tracks = await this.tracksForItem(item);
      if (gen !== this.prepareGen) return;
      this.preparing = false;
      this.pending = null;
      if (!tracks.length) {
        this.playing = false;
        this.error = translate('errors.nothingToPlay');
        this.emit();
        useToast.getState().show(this.error);
        return;
      }
      await this.playItems(tracks, openingIndex(tracks.length, ctx.shuffle), ctx);
    } catch (error) {
      if (gen !== this.prepareGen) return;
      this.failPrepare(error);
    }
  }

  async playItemInContext(item: BaseItem, context: BaseItem[], options?: PlayItemsOptions) {
    const tracks = context.filter(isAudio);
    const start = tracks.findIndex((entry) => entry.id === item.id);
    await this.playItems(tracks.length ? tracks : [item], start >= 0 ? start : 0, options);
  }

  async playNext(item: BaseItem) {
    if (!isAudio(item)) {
      if (this.rows.length === 0 || this.index < 0) await this.playItem(item);
      return;
    }
    if (this.rows.length === 0 || this.index < 0) {
      await this.playItems([item], 0);
      return;
    }
    const sourceIndex = this.rows.reduce((max, row) => Math.max(max, row.sourceIndex), -1) + 1;
    const row: Row = { item, id: createPlaySessionId(), sourceIndex, usingLocal: false };
    const at = this.index + 1;
    this.rows.splice(at, 0, row);
    this.queued = null;
    this.emit();
    await this.command('insert', JSON.stringify({ index: at, item: this.entry(row, false, 0) }));
  }

  enqueue(item: BaseItem) {
    if (!isAudio(item)) {
      if (this.rows.length === 0) void this.playItem(item);
      return;
    }
    if (this.rows.length === 0) {
      void this.playItems([item], 0);
      return;
    }
    const sourceIndex = this.rows.reduce((max, row) => Math.max(max, row.sourceIndex), -1) + 1;
    const row: Row = { item, id: createPlaySessionId(), sourceIndex, usingLocal: false };
    this.rows.push(row);
    this.queued = null;
    this.emit();
    void this.command('append', JSON.stringify([this.entry(row, false, 0)]));
  }

  async togglePlay() {
    if (this.preparing) {
      this.cancelPrepare();
      return;
    }
    if (this.rows.length === 0 || this.extending) return;
    this.playing = !this.playing;
    this.emit();
    await this.command(this.playing ? 'play' : 'pause', '');
  }

  async pause() {
    if (!this.playing) return;
    await this.command('pause', '');
  }

  /** What a device taking over this queue needs besides the track ids. */
  handoffState() {
    const id = this.rows[this.index]?.item.id;
    return {
      contextId: this.contextId,
      continueWithSr: this.continueWithSr,
      started: Boolean(id) && (this.adoptedStartId === id || (this.visit.started && this.visit.itemId === id)),
    };
  }

  /** Another device plays: the media notification would show this one, so it is withdrawn. */
  setCasting(casting: boolean) {
    if (casting === this.casting) return;
    this.casting = casting;
    void this.command('casting', casting ? '1' : '0').catch(() => undefined);
  }

  onCastKey(listener: (key: CastKey) => void): () => void {
    this.castKeyListener = listener;
    return () => {
      if (this.castKeyListener === listener) this.castKeyListener = null;
    };
  }

  /** Hand playback to another device: pause here without SR events. The queue stays. */
  releaseForCast() {
    this.heldPause = null;
    if (!this.playing) {
      this.forgetVisit();
      return;
    }
    this.castQuiet = true;
    void this.command('pause', '');
  }

  private forgetVisit() {
    this.visit = { ...this.visit, started: false, released: true };
  }

  async resume() {
    if (this.preparing || this.playing) return;
    await this.command('play', '');
  }

  async seekFromPlayerClock(mediaSeconds: number) {
    await this.seek(mediaSeconds);
  }

  async next() {
    await this.userNext();
  }

  async previous() {
    if (this.rows.length === 0) return;
    await this.command('skipPrevious', '');
  }

  async userNext() {
    if (this.rows.length === 0) return;
    await this.skipNextExtendingFirst();
  }

  async reloadCurrent() {
    const current = this.rows[this.index];
    if (!current || this.preparing || !this.session) return;
    const wall = Math.round(this.positionSec * 1000);
    for (let i = 0; i < this.rows.length; i += 1) {
      const row = this.rows[i];
      if (!row || i === this.index) continue;
      await this.command('replace', JSON.stringify(this.entry(row, false, 0)));
    }
    this.visit = { ...this.visit, reloading: true };
    await this.command('reload', JSON.stringify(this.entry(current, true, wall)));
  }

  async skipTo(index: number) {
    if (index < 0 || index >= this.rows.length || index === this.index) return;
    await this.command('skipTo', JSON.stringify({ index }));
  }

  async seek(seconds: number) {
    const duration = this.durationSec;
    const target = Math.max(0, duration > 0 ? Math.min(seconds, Math.max(0, duration - 0.15)) : seconds);
    this.positionSec = target;
    this.emit();
    await this.command('seek', JSON.stringify({ positionMs: Math.round(target * 1000) }));
  }

  async setShuffle(enabled: boolean) {
    if (this.shuffle === enabled) return;
    this.shuffle = enabled;
    this.emit();
    await this.command('shuffle', JSON.stringify({ enabled }));
  }

  async toggleShuffle() {
    this.shuffle = !this.shuffle;
    this.emit();
    await this.command('shuffle', JSON.stringify({ enabled: this.shuffle }));
  }

  setRepeat(mode: RepeatModeUi) {
    if (this.repeat === mode) return;
    this.repeat = mode;
    this.emit();
    void this.command('repeat', JSON.stringify({ mode }));
  }

  cycleRepeat() {
    this.setRepeat(cycleRepeatMode(this.repeat));
  }

  setPlaybackSpeed(speed: number) {
    const next = clampPlaybackSpeed(speed);
    if (Math.abs(next - this.playbackSpeed) < 0.01) return;
    this.playbackSpeed = next;
    this.emit();
    void this.command('speed', JSON.stringify({ speed: next }));
  }

  cyclePlaybackSpeed() {
    this.setPlaybackSpeed(nextPlaybackSpeed(this.playbackSpeed));
  }

  setVolume(volume: number) {
    this.volume = clampVolume(volume);
    this.scheduleTone();
  }

  setEq(eq: PlaybackTone) {
    this.eqEnabled = Boolean(eq.enabled);
    this.eqBands = normalizeBands(eq.bands);
    this.scheduleTone();
  }

  private scheduleTone() {
    if (!this.attached || this.toneUnsupported) return;
    if (this.toneTimer) clearTimeout(this.toneTimer);
    this.toneTimer = setTimeout(() => {
      this.toneTimer = null;
      const volume = this.volume;
      const eq = eqCommandPayload(this.eqEnabled, this.eqBands);
      void this.runSerialized(async () => {
        if (this.toneUnsupported || !this.attached) return;
        try {
          await this.port.command('volume', JSON.stringify({ volume }));
          await this.port.command('eq', JSON.stringify(eq));
        } catch {
          this.toneUnsupported = true;
          logger.warn('Playback tone was not applied');
        }
      });
    }, 30);
  }

  removeAt(index: number) {
    if (index < 0 || index >= this.rows.length) return;
    this.rows.splice(index, 1);
    this.queued = null;
    if (this.rows.length === 0) {
      this.index = -1;
      this.playing = false;
      this.positionSec = 0;
      void this.command('remove', JSON.stringify({ index }));
      void this.clearPersisted();
      this.emit();
      return;
    }
    if (index < this.index) this.index -= 1;
    else if (index === this.index) this.index = Math.min(index, this.rows.length - 1);
    this.emit();
    void this.command('remove', JSON.stringify({ index }));
  }

  move(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= this.rows.length || to >= this.rows.length) return;
    const [row] = this.rows.splice(from, 1);
    if (!row) return;
    this.rows.splice(to, 0, row);
    this.index = movePlayhead(this.index, from, to);
    this.queued = null;
    this.emit();
    void this.command('move', JSON.stringify({ from, to }));
  }

  updateItem(item: BaseItem) {
    const { srRef: _origin, ...changes } = item;
    this.rows = this.rows.map((row) => (row.item.id === item.id ? { ...row, item: { ...row.item, ...changes } } : row));
    if (this.pending?.id === item.id) this.pending = { ...this.pending, ...changes };
    this.queued = null;
    this.emit();
  }

  private async attachImpl() {
    const session = this.session;
    if (!session) return;
    await this.command('initialize', '');
    await this.command(
      'setSession',
      JSON.stringify({
        serverUrl: session.serverUrl,
        authorization: authorizationHeader(session),
        userId: session.userId,
      })
    );
    this.attached = true;
    this.scheduleTone();
    await this.requestNotifications();
    this.watchDownloads();
    if (this.listening) {
      this.emit();
      return;
    }
    const raw = JSON.parse(await this.runSerialized(() => this.port.getSnapshot())) as unknown;
    const snap = parseNativeEvent(raw);
    if (snap && shouldAdoptNativeQueue(snap.queueItemIds.length)) {
      const saved = await this.readPersisted();
      this.rows = this.rowsFromMetas(snap.items ?? [], saved);
      this.project(snap);
      this.generation = Math.max(this.generation, snap.generation);
      this.visit = {
        ...idleVisit(),
        queueItemIds: snap.queueItemIds,
        index: snap.index,
        itemId: snap.itemId,
        positionMs: snap.positionMs,
        durationMs: snap.durationMs,
        playing: snap.playing,
        playSessionId: snap.playSessionId,
        generation: snap.generation,
        revision: snap.revision,
        extended: snap.ended,
        started: snap.playing || snap.positionMs > 0,
        authNotified: snap.authExpired,
      };
      if (snap.authExpired) notifyUnauthorized();
      // The service kept playing while the app was gone, so its listen is still this one.
      const listen = saved?.listen;
      if (listen && listen.trackId === snap.itemId && (snap.playing || canResumeListen(listen, snap.itemId ?? undefined, snap.positionMs, Date.now()))) {
        adoptSrSession(listen.sessionId);
        this.listenAt = listen.at;
      }
    } else if (this.rows.length === 0) {
      await this.hydrate();
      if (shouldPushRestoredQueue(snap?.queueItemIds.length ?? 0, this.rows.length)) {
        await this.pushQueue(false, this.index, Math.round(this.positionSec * 1000));
      }
    }
    this.unsub = this.port.subscribe((json) => this.onNative(json));
    this.listening = true;
    this.emit();
  }

  private onNative(json: string) {
    let event: NativeEvent | null = null;
    try {
      const raw = JSON.parse(json) as { reason?: unknown; key?: unknown };
      if (raw?.reason === 'userPlay') {
        // Notification, lock screen or media key: the person at this device took playback back.
        useSettings.getState().restoreRemoteVolume();
        return;
      }
      if (raw?.reason === 'castKey') {
        if (raw.key === 'toggle' || raw.key === 'next' || raw.key === 'previous') this.castKeyListener?.(raw.key);
        return;
      }
      event = parseNativeEvent(raw as unknown);
    } catch {
      return;
    }
    if (!event || isStaleNativeEvent(this.visit, event)) return;
    const reduced = reduceNativeEvent(this.visit, event);
    this.visit = reduced.state;
    if (event.playing) this.listenAt = Date.now();
    let effects = reduced.effects;
    if (this.adoptedStartId) {
      // The sender, or this app before it restarted, already reported the start of this track.
      const start = effects.find((effect) => effect.type === 'start');
      if (start?.type === 'start') {
        if (start.trackId === this.adoptedStartId) {
          const resumed = this.adoptedFromRestore;
          effects = resumed
            ? effects.map((effect) => (effect === start ? { ...start, type: 'resume' as const } : effect))
            : effects.filter((effect) => effect !== start);
        }
        this.adoptedStartId = null;
        this.adoptedFromRestore = false;
      }
    }
    if (this.castQuiet) {
      effects = [];
      if (!event.playing) {
        this.castQuiet = false;
        this.forgetVisit();
      }
    }
    if (!this.preparing) this.project(event);
    else if (event.error) this.error = playbackErrorText(event.error);
    if (event.reason === 'position') {
      this.emit(false);
      if (Date.now() - this.lastPersistRequest > 5_000) {
        this.lastPersistRequest = Date.now();
        this.schedulePersist();
      }
    } else {
      this.emit();
    }
    if (this.pauseTimer) {
      clearTimeout(this.pauseTimer);
      this.pauseTimer = null;
    }
    if (event.reason !== 'position') {
      this.maybePrefetchSr();
    }
    const taken = takeSrEffects(this.heldPause, effects);
    this.heldPause = taken.held;
    if (this.heldPause) {
      this.pauseTimer = setTimeout(() => {
        this.pauseTimer = null;
        const paused = this.heldPause;
        this.heldPause = null;
        if (paused) this.postSr(paused);
      }, 800);
    }
    for (const effect of taken.post) {
      if (effect.type === 'unauthorized') notifyUnauthorized();
      else if (effect.type === 'extend') void this.extendFromSr(event.naturalEnd, taken.restoreIfExtendEmpty);
      else this.postSr(effect);
    }
  }

  private project(event: NativeEvent) {
    const sameOrder =
      event.queueItemIds.length === this.rows.length &&
      event.queueItemIds.every((id, index) => id === this.rows[index]?.id);
    if (!sameOrder) {
      if (event.queueItemIds.length === 0) {
        this.rows = [];
      } else {
        const aligned = alignRows(this.rows, event.queueItemIds);
        if (aligned.length === event.queueItemIds.length) {
          this.rows = aligned;
        } else if (event.items && event.items.length === event.queueItemIds.length) {
          const byId = new Map(this.rows.map((row) => [row.id, row]));
          this.rows = event.items.map(
            (meta) =>
              byId.get(meta.queueItemId) ?? {
                item: syntheticItem(meta),
                id: meta.queueItemId,
                sourceIndex: meta.sourceIndex,
                usingLocal: false,
              }
          );
        }
      }
      this.queued = null;
    }
    this.index = this.rows.length === 0 ? -1 : event.index;
    this.positionSec = Math.max(0, event.positionMs / 1000);
    this.durationSec = Math.max(0, event.durationMs / 1000);
    this.bufferedSec = Math.max(0, event.bufferedPositionMs / 1000);
    this.bufferedStartSec = Math.max(0, event.bufferedStartMs / 1000);
    this.playing = event.playing;
    this.buffering = event.buffering;
    this.shuffle = event.shuffle;
    this.repeat = event.repeat;
    this.playbackSpeed = clampPlaybackSpeed(event.speed);
    this.error = event.error ? playbackErrorText(event.error) : null;
  }

  private async pushQueue(play: boolean, startIndex: number, startPositionMs: number) {
    this.generation += 1;
    this.visit = { ...this.visit, generation: this.generation, revision: -1 };
    const items = this.rows.map((row, index) => this.entry(row, index === startIndex, index === startIndex ? startPositionMs : 0));
    await this.command(
      'setQueue',
      JSON.stringify({
        items,
        startIndex,
        startPositionMs,
        play,
        shuffle: this.shuffle,
        repeat: this.repeat,
        speed: this.playbackSpeed,
        generation: this.generation,
      })
    );
    const item = this.rows[startIndex]?.item;
    if (play && item) useRecents.getState().touch(item);
  }

  private entry(row: Row, isStart: boolean, startOffsetMs: number) {
    const session = this.session;
    if (!session) throw new Error('Not signed in');
    const quality = useSettings.getState().quality;
    const record = useDownloads.getState().recordFor(row.item.id);
    const localUri = record?.uri ?? null;
    row.usingLocal = Boolean(localUri);
    const target = resolvePlaybackTarget({
      localUri,
      remoteUri: localUri ? '' : streamUrl(session, row.item.id, quality, {}),
      authorization: authorizationHeader(session),
      directFile: quality === 'original',
      startOffsetMs,
      isStartItem: isStart,
    });
    return {
      queueItemId: row.id,
      sourceIndex: row.sourceIndex,
      itemId: row.item.id,
      baseUri: target.baseUri,
      authorization: target.authorization,
      seekMode: target.seekMode,
      title: row.item.name || 'Unknown',
      artist: artistLine(row.item) || 'Unknown',
      album: row.item.album ?? '',
      artworkUri: record?.artworkUri ?? imageUrl(session, row.item, 600) ?? '',
      durationMs: Math.max(0, Math.round((row.item.runTimeTicks ?? 0) / 10_000)),
      playMethod: target.playMethod,
      canSeek: target.canSeek,
      startOffsetMs: target.startOffsetMs,
    };
  }

  private rowsFromMetas(metas: NativeQueueMeta[], saved: PersistedPlayback | null): Row[] {
    const known = new Map<string, { item: BaseItem; sourceIndex: number }>();
    if (saved && this.persistedMatches(saved) && Array.isArray(saved.source) && Array.isArray(saved.order)) {
      saved.order.forEach((sourceIndex, playIndex) => {
        const id = saved.queueItemIds?.[playIndex];
        const item = saved.source[sourceIndex];
        if (id && item) known.set(id, { item, sourceIndex });
      });
    }
    return metas.map((meta) => {
      const match = known.get(meta.queueItemId);
      return {
        item: match?.item ?? syntheticItem(meta),
        id: meta.queueItemId,
        sourceIndex: match?.sourceIndex ?? meta.sourceIndex,
        usingLocal: false,
      };
    });
  }

  private async extendFromSr(
    naturalEnd: boolean,
    heldPause: Extract<SrEffect, { type: 'pause' }> | null,
    mode: 'end' | 'userNext' | 'prefetch' = 'end',
  ): Promise<boolean> {
    const userDriven = mode === 'userNext' || (mode === 'end' && !naturalEnd);
    if (this.extendBusy && mode !== 'prefetch' && this.extendInflight) {
      // A silent prefetch is already loading the batch. Join it and show the spinner.
      if (heldPause && userDriven) this.postSr(heldPause);
      this.extending = true;
      this.emit();
      let ok = false;
      try {
        ok = await this.extendInflight;
      } finally {
        this.extending = false;
        this.emit();
      }
      // After a natural end the native append resumes on its own.
      if (heldPause && !userDriven && !ok) this.postSr(heldPause);
      if (ok && userDriven && this.rows.length > this.index + 1) await this.command('skipNext', '');
      return ok;
    }
    const run = this.extendFromSrRun(naturalEnd, heldPause, mode);
    if (!this.extendBusy) return run;
    this.extendInflight = run;
    const result = await run;
    if (this.extendInflight === run) this.extendInflight = null;
    return result;
  }

  private async extendFromSrRun(
    naturalEnd: boolean,
    heldPause: Extract<SrEffect, { type: 'pause' }> | null,
    mode: 'end' | 'userNext' | 'prefetch',
  ): Promise<boolean> {
    const lastId = this.rows[this.rows.length - 1]?.id ?? null;
    if (mode === 'end' && !naturalEnd && this.extendFailedFor !== null && this.extendFailedFor === lastId) {
      if (heldPause) this.postSr(heldPause);
      return false;
    }
    if (this.extendBusy || !this.continueWithSr || !this.session) {
      if (heldPause) this.postSr(heldPause);
      return false;
    }
    const current = this.rows[this.index]?.item;
    if (!current) {
      if (heldPause) this.postSr(heldPause);
      return false;
    }
    const silent = mode === 'prefetch';
    this.extendBusy = true;
    this.extending = !silent;
    if (!silent) this.emit();
    try {
      const extra = await withTimeout(
        loadContinuationTracks(
          this.session,
          current.id,
          this.rows.map((row) => row.item.id),
          20,
          this.contextId,
        ),
        EXTEND_TIMEOUT_MS,
      );
      if (!extra.length) {
        this.extendFailedFor = lastId;
        if (heldPause) this.postSr(heldPause);
        return false;
      }
      let sourceIndex = this.rows.reduce((max, row) => Math.max(max, row.sourceIndex), -1) + 1;
      const added = extra.map((item) => {
        const row: Row = { item, id: createPlaySessionId(), sourceIndex, usingLocal: false };
        sourceIndex += 1;
        return row;
      });
      this.rows.push(...added);
      this.queued = null;
      await this.command('append', JSON.stringify(added.map((row) => this.entry(row, false, 0))));
      if (mode === 'userNext' || (mode === 'end' && !naturalEnd)) await this.command('skipNext', '');
      return true;
    } catch {
      // The queue stays as it is and playback stays stopped.
      this.extendFailedFor = lastId;
      if (heldPause) this.postSr(heldPause);
      return false;
    } finally {
      this.extendBusy = false;
      const wasVisible = this.extending;
      this.extending = false;
      if (wasVisible) this.emit();
    }
  }

  /** Next on the last track stops the audio, shows the spinner and starts the first new track once the batch lands. */
  private async skipNextExtendingFirst(): Promise<void> {
    if (shouldExtendBeforeNext(this.index, this.rows.length, this.repeat, this.continueWithSr && !!this.session)) {
      void this.command('pause', '');
      if (await this.extendFromSr(false, null, 'userNext')) return;
    }
    await this.command('skipNext', '');
  }

  /** Fetch the SR batch while the last tracks play so the queue never runs dry. */
  private maybePrefetchSr() {
    if (this.extendBusy || !this.session || !this.continueWithSr) return;
    const lastId = this.rows[this.rows.length - 1]?.id;
    if (!lastId || this.prefetchedFor === lastId) return;
    if (!shouldPrefetchSr(this.index, this.rows.length, this.repeat)) return;
    this.prefetchedFor = lastId;
    void this.extendFromSr(true, null, 'prefetch');
  }

  private postSr(effect: Exclude<SrEffect, { type: 'extend' } | { type: 'unauthorized' }>) {
    const eventType =
      effect.type === 'leave'
        ? leaveEventType(effect.positionMs / 1000, effect.durationMs / 1000, effect.naturalEnd)
        : effect.type === 'start'
          ? 'PLAY_START'
          : effect.type === 'pause'
            ? 'PAUSE'
            : effect.type === 'resume'
              ? 'RESUME'
              : 'REPLAY';
    const item = this.rows.find((row) => row.item.id === effect.trackId)?.item;
    // A skip can arrive after the queue was replaced, so the old rows still name its origin.
    const left = item ?? this.replacedRows.find((row) => row.item.id === effect.trackId)?.item;
    postSrEventSafe({
      eventType,
      item: left ?? { id: effect.trackId },
      positionMs: effect.positionMs,
      durationMs: effect.durationMs,
    });
    if (effect.type === 'start' || effect.type === 'replay') {
      if (item) useRecents.getState().touch(item);
    }
  }

  /** A transferred queue continues the sender's SR session; anything else uses this device's. */
  private adoptSession(transfer: PlayItemsOptions['transfer'], nextId?: string) {
    if (this.castQuiet) {
      // The queue is replaced before the released one reported its pause. Without this the
      // flag would never clear and every later SR event would be dropped.
      this.castQuiet = false;
      this.forgetVisit();
    }
    const current = this.rows[this.index]?.item.id;
    const leavingId = this.visit.started && !this.visit.released && current !== nextId ? current : null;
    adoptSrSession(transfer?.srSessionId ?? null, leavingId);
    this.adoptedStartId = transfer?.startedItemId ?? null;
    this.adoptedFromRestore = false;
    this.listenAt = Date.now();
  }

  private markPreparing(item: BaseItem, contextId?: string) {
    this.contextId = contextId ?? item.id;
    this.pending = item;
    this.preparing = true;
    this.playing = true;
    this.error = null;
    this.emit();
    void this.command('pause', '').catch(() => undefined);
  }

  private cancelPrepare() {
    this.prepareGen += 1;
    this.preparing = false;
    this.pending = null;
    this.playing = false;
    if (this.rows.length === 0) this.contextId = null;
    this.emit();
  }

  private failPrepare(error: unknown) {
    this.preparing = false;
    this.pending = null;
    this.playing = false;
    this.error = playbackErrorText(error, 'errors.start');
    this.emit();
    useToast.getState().show(this.error);
  }

  private async tracksForItem(item: BaseItem): Promise<BaseItem[]> {
    const session = this.session;
    if (!session) return [];
    return loadTracksForItem(session, item, resolvePlayAllLimit(useSettings.getState().playAllLimit));
  }

  private async tracksForMix(item: BaseItem): Promise<BaseItem[]> {
    const session = this.session;
    if (!session) return [];
    return loadTracksForMix(session, item, resolvePlayAllLimit(useSettings.getState().playAllLimit));
  }

  private watchDownloads() {
    if (this.downloadUnsub) return;
    this.downloadUnsub = useDownloads.subscribe((state, previous) => {
      if (state.items === previous.items) return;
      void this.syncDownloaded();
    });
  }

  private async syncDownloaded() {
    if (!this.session || this.rows.length === 0) return;
    for (let i = 0; i < this.rows.length; i += 1) {
      if (i === this.index) continue;
      const row = this.rows[i];
      if (!row) continue;
      const local = Boolean(useDownloads.getState().recordFor(row.item.id)?.uri);
      if (local === row.usingLocal) continue;
      row.usingLocal = local;
      try {
        await this.command('replace', JSON.stringify(this.entry(row, false, 0)));
      } catch {
        row.usingLocal = !local;
      }
    }
  }

  private async requestNotifications() {
    if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
    try {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
    } catch {
      // The media notification may stay hidden without permission.
    }
  }

  private command(name: string, payload: string): Promise<void> {
    return this.runSerialized(async () => {
      try {
        await this.port.command(name, payload);
      } catch (error) {
        logger.warn('Playback command failed', { command: name });
        this.error = playbackErrorText(error);
        this.emit();
        throw error;
      }
    });
  }

  private runSerialized<T>(work: () => Promise<T>): Promise<T> {
    const run = this.chain.then(work, work);
    this.chain = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  private playQueue(): BaseItem[] {
    const next = this.rows.map((row) => row.item);
    if (this.queued && this.queued.length === next.length && this.queued.every((item, index) => item === next[index])) {
      return this.queued;
    }
    this.queued = next;
    return next;
  }

  private emit(persist = true) {
    this.revision += 1;
    const snap = this.snapshot();
    this.listeners.forEach((listener) => listener(snap));
    if (persist) this.schedulePersist();
  }

  private schedulePersist() {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    const gen = this.persistGen;
    this.persistTimer = setTimeout(() => {
      void this.persist(gen);
    }, 600);
  }

  private canonical(): { source: BaseItem[]; order: number[]; queueItemIds: string[] } {
    const sourceIndexes = [...new Set(this.rows.map((row) => row.sourceIndex))].sort((a, b) => a - b);
    const source = sourceIndexes.map((sourceIndex) => this.rows.find((row) => row.sourceIndex === sourceIndex)?.item).filter((item): item is BaseItem => Boolean(item));
    const indexOf = new Map(sourceIndexes.map((sourceIndex, index) => [sourceIndex, index]));
    return {
      source,
      order: this.rows.map((row) => indexOf.get(row.sourceIndex) ?? 0),
      queueItemIds: this.rows.map((row) => row.id),
    };
  }

  private openListen(): OpenListen | undefined {
    const id = this.rows[this.index]?.item.id;
    if (!id || !(this.adoptedStartId === id || (this.visit.started && this.visit.itemId === id))) return undefined;
    return { trackId: id, sessionId: srClientSessionId(), at: this.listenAt };
  }

  private async persist(gen = this.persistGen) {
    if (gen !== this.persistGen) return;
    if (this.rows.length === 0) {
      await this.clearPersisted();
      return;
    }
    const canonical = this.canonical();
    const payload: PersistedPlayback = {
      ...canonical,
      index: this.index,
      shuffle: this.shuffle,
      repeat: this.repeat,
      position: this.positionSec,
      listen: this.openListen(),
      playbackSpeed: this.playbackSpeed,
      contextId: this.contextId,
      continueWithSr: this.continueWithSr,
      userId: this.session?.userId,
      serverId: this.session?.serverId,
      serverUrl: this.session?.serverUrl,
    };
    try {
      await AsyncStorage.setItem(PERSIST_KEY, JSON.stringify(payload));
    } catch {
      // Persistence is best-effort.
    }
  }

  private async readPersisted(): Promise<PersistedPlayback | null> {
    try {
      const raw = await AsyncStorage.getItem(PERSIST_KEY);
      if (!raw) return null;
      const saved = JSON.parse(raw) as PersistedPlayback;
      if (!Array.isArray(saved.source) || saved.source.length === 0) return null;
      if (!this.persistedMatches(saved)) return null;
      return saved;
    } catch {
      return null;
    }
  }

  private persistedMatches(saved: PersistedPlayback): boolean {
    const session = this.session;
    if (saved.userId && session?.userId && saved.userId !== session.userId) return false;
    if (saved.serverId && session?.serverId && saved.serverId !== session.serverId) return false;
    if (!saved.serverId && saved.serverUrl && session?.serverUrl && saved.serverUrl !== session.serverUrl) return false;
    return true;
  }

  private async hydrate() {
    const saved = await this.readPersisted();
    if (!saved || this.rows.length > 0) return;
    const order =
      Array.isArray(saved.order) && saved.order.length === saved.source.length ? saved.order : identityOrder(saved.source.length);
    const ids =
      Array.isArray(saved.queueItemIds) && saved.queueItemIds.length === order.length
        ? saved.queueItemIds
        : order.map(() => createPlaySessionId());
    this.rows = order.flatMap((sourceIndex, playIndex) => {
      const item = saved.source[sourceIndex];
      const id = ids[playIndex];
      if (!item || !id) return [];
      return [{ item, id, sourceIndex, usingLocal: false }];
    });
    if (this.rows.length === 0) return;
    this.index = Math.max(0, Math.min(saved.index ?? 0, this.rows.length - 1));
    this.shuffle = Boolean(saved.shuffle);
    this.repeat = saved.repeat === 'all' || saved.repeat === 'one' ? saved.repeat : 'off';
    this.playbackSpeed = clampPlaybackSpeed(saved.playbackSpeed ?? 1);
    const duration = ticksToSeconds(this.rows[this.index]?.item.runTimeTicks);
    const position = Math.max(0, saved.position ?? 0);
    this.positionSec = duration > 0 && position > duration - 2 ? 0 : position;
    if (canResumeListen(saved.listen, this.rows[this.index]?.item.id, this.positionSec, Date.now())) {
      adoptSrSession(saved.listen.sessionId);
      this.adoptedStartId = saved.listen.trackId;
      this.adoptedFromRestore = true;
      this.listenAt = saved.listen.at;
    }
    this.durationSec = duration;
    this.contextId = saved.contextId ?? null;
    this.continueWithSr = Boolean(saved.continueWithSr);
    this.playing = false;
  }

  private async clearPersisted() {
    this.persistGen += 1;
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    try {
      await AsyncStorage.removeItem(PERSIST_KEY);
    } catch {
      // Ignore.
    }
  }
}
