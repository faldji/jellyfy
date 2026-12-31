import type { RepeatModeUi } from '@/playback/engine-types';

/**
 * Pure decisions for the Android client.
 * Media3 owns the playlist. These functions only say which command to send
 * and which Smart Recommendations side effects a native event implies.
 * Jellyfin session reporting is not decided here. The native service posts it.
 */

export type NativeReason =
  | 'position'
  | 'state'
  | 'queue'
  | 'track'
  | 'seek'
  | 'error'
  | 'replay'
  | 'session'
  | 'ended';

export type NativeQueueMeta = {
  queueItemId: string;
  sourceIndex: number;
  itemId: string;
  title: string;
  artist: string;
  album: string;
  artworkUri: string | null;
  durationMs: number;
};

export type NativeEvent = {
  queueItemIds: string[];
  index: number;
  positionMs: number;
  durationMs: number;
  bufferedPositionMs: number;
  bufferedStartMs: number;
  playing: boolean;
  buffering: boolean;
  shuffle: boolean;
  repeat: RepeatModeUi;
  speed: number;
  error: string | null;
  authExpired: boolean;
  playSessionId: string | null;
  itemId: string | null;
  ended: boolean;
  generation: number;
  reason: NativeReason;
  naturalEnd: boolean;
  revision: number;
  items?: NativeQueueMeta[];
};

export type SrEffect =
  | { type: 'leave'; trackId: string; positionMs: number; durationMs: number; naturalEnd: boolean }
  | { type: 'start'; trackId: string; positionMs: number; durationMs: number }
  | { type: 'pause'; trackId: string; positionMs: number; durationMs: number }
  | { type: 'resume'; trackId: string; positionMs: number; durationMs: number }
  | { type: 'replay'; trackId: string; positionMs: number; durationMs: number }
  | { type: 'extend' }
  | { type: 'unauthorized' };

export type VisitState = {
  /** Play-order queue item ids last accepted from native or from a local command. */
  queueItemIds: string[];
  index: number;
  itemId: string | null;
  positionMs: number;
  durationMs: number;
  playing: boolean;
  playSessionId: string | null;
  generation: number;
  revision: number;
  /** SR extend already requested for this end-of-queue. */
  extended: boolean;
  /** PLAY_START already sent for this play session. */
  started: boolean;
  /** Playback moved elsewhere: replacing this visit before it plays again is not a skip. */
  released?: boolean;
  /** The current item is being reloaded: its next play session is the same listen. */
  reloading?: boolean;
  /** Logout already requested for this auth failure. */
  authNotified: boolean;
  /** A REPLAY was just sent; the next session roll-over of the same item is not a new visit. */
  replayed: boolean;
};

export function idleVisit(): VisitState {
  return {
    queueItemIds: [],
    index: -1,
    itemId: null,
    positionMs: 0,
    durationMs: 0,
    playing: false,
    playSessionId: null,
    generation: 0,
    revision: -1,
    extended: false,
    started: false,
    authNotified: false,
    replayed: false,
  };
}

type PauseEffect = Extract<SrEffect, { type: 'pause' }>;

/**
 * Next on the last item pauses the player, then emits end.
 * Hold that PAUSE so it is not stored as a user pause.
 * A later extend drops it (posted only if the extend adds nothing).
 * A leave drops it. Any other effect means the pause was real.
 */
export function takeSrEffects(
  held: PauseEffect | null,
  effects: SrEffect[],
): { post: SrEffect[]; held: PauseEffect | null; restoreIfExtendEmpty: PauseEffect | null } {
  const post: SrEffect[] = [];
  let pause = held;
  let restoreIfExtendEmpty: PauseEffect | null = null;
  for (const effect of effects) {
    if (effect.type === 'pause') {
      pause = effect;
      continue;
    }
    if (effect.type === 'extend' || effect.type === 'leave') {
      restoreIfExtendEmpty = effect.type === 'extend' ? pause : null;
      pause = null;
      post.push(effect);
      continue;
    }
    if (pause) {
      post.push(pause);
      pause = null;
      restoreIfExtendEmpty = null;
    }
    post.push(effect);
  }
  return { post, held: pause, restoreIfExtendEmpty };
}

/** Next on the last item of an SR queue fetches the next batch before skipping, so audio never pauses. */
export function shouldExtendBeforeNext(
  index: number,
  length: number,
  repeat: RepeatModeUi,
  canExtend: boolean,
): boolean {
  return canExtend && repeat !== 'all' && length > 0 && index >= length - 1;
}

/** Prefetch the SR batch once the final two tracks are playing. */
export function shouldPrefetchSr(index: number, length: number, repeat: RepeatModeUi): boolean {
  return repeat === 'off' && length > 0 && index >= 0 && index >= length - 2;
}

/** A living native playlist wins over a cold JavaScript restore. */
export function shouldAdoptNativeQueue(nativeItemCount: number): boolean {
  return nativeItemCount > 0;
}

export function shouldPushRestoredQueue(nativeItemCount: number, localItemCount: number): boolean {
  return nativeItemCount === 0 && localItemCount > 0;
}

/**
 * Ignore a stale event from an older playlist generation or an older revision
 * of the generation we already applied. A newer generation always wins, even
 * when the service restarted and its revision counter went back to zero.
 */
export function isStaleNativeEvent(state: VisitState, event: NativeEvent): boolean {
  if (event.generation < state.generation) return true;
  if (event.generation === state.generation && event.revision <= state.revision) return true;
  return false;
}

export function reduceNativeEvent(state: VisitState, event: NativeEvent): { state: VisitState; effects: SrEffect[] } {
  if (isStaleNativeEvent(state, event)) return { state, effects: [] };

  const effects: SrEffect[] = [];
  const previousId = state.itemId;
  const previousSession = state.playSessionId;
  const sessionChanged = event.playSessionId !== previousSession && event.playSessionId != null;

  const sessionCleared = previousSession != null && event.playSessionId == null;
  // Repeat re-mints the play session of the same item. The REPLAY already reported that loop.
  const replayRollover =
    state.replayed && sessionChanged && event.reason === 'track' && event.itemId != null && event.itemId === previousId;
  // A quality change, seek or error recovery reopens the same play under a new play session.
  const sameTrack = sessionChanged && event.itemId != null && event.itemId === previousId;
  const reloaded = Boolean(state.reloading) && sameTrack && event.reason === 'track';
  const continued = reloaded || (sameTrack && event.reason !== 'track' && event.reason !== 'queue');
  if (!state.released && !replayRollover && !reloaded && (event.reason === 'track' || event.reason === 'queue') && previousId && (sessionChanged || sessionCleared)) {
    effects.push({
      type: 'leave',
      trackId: previousId,
      positionMs: state.positionMs,
      durationMs: state.durationMs,
      naturalEnd: event.naturalEnd,
    });
  }

  if (event.reason === 'replay' && event.itemId) {
    effects.push({
      type: 'replay',
      trackId: event.itemId,
      positionMs: 0,
      durationMs: event.durationMs,
    });
  }

  // A skip onto the next item can arrive while playback is still paused.
  // The following play is the start of that visit, not a resume.
  let started = (sessionChanged && !continued) || sessionCleared ? false : state.started;
  if (event.reason === 'state' && state.playing !== event.playing && event.itemId && (!sessionChanged || continued)) {
    if (event.playing && !started) {
      effects.push({
        type: 'start',
        trackId: event.itemId,
        positionMs: event.positionMs,
        durationMs: event.durationMs,
      });
      started = true;
    } else if (started) {
      effects.push({
        type: event.playing ? 'resume' : 'pause',
        trackId: event.itemId,
        positionMs: event.positionMs,
        durationMs: event.durationMs,
      });
    }
  }

  if (replayRollover) {
    started = true;
  } else if ((event.reason === 'track' || event.reason === 'queue') && event.playing && event.itemId && sessionChanged && !reloaded) {
    effects.push({
      type: 'start',
      trackId: event.itemId,
      positionMs: event.positionMs,
      durationMs: event.durationMs,
    });
    started = true;
  }

  // An append while the ended item is still current emits "queue" with the same session.
  // Resetting there requested another SR page for the same end.
  const sameEpisode =
    event.itemId != null && event.itemId === state.itemId && event.playSessionId === state.playSessionId;
  let extended = sameEpisode ? state.extended : false;
  // Next on the last item pauses and emits "ended" without entering STATE_ENDED,
  // so event.ended stays false. The reason is the end-of-queue signal.
  // A song ending by itself never runs out under repeat one or all, so an "ended" then is a
  // native hiccup and must not replace the queue with an SR page. Next does run out under repeat one.
  const ranOut = event.repeat === 'off' || (event.repeat === 'one' && !event.naturalEnd);
  if (event.reason === 'ended' && !extended && ranOut) {
    effects.push({ type: 'extend' });
    extended = true;
  }

  let authNotified = state.authNotified;
  if (event.authExpired && !authNotified) {
    effects.push({ type: 'unauthorized' });
    authNotified = true;
  }
  if (!event.authExpired) authNotified = false;

  return {
    state: {
      queueItemIds: event.queueItemIds,
      index: event.index,
      itemId: event.itemId,
      positionMs: event.positionMs,
      durationMs: event.durationMs,
      playing: event.playing,
      playSessionId: event.playSessionId,
      generation: event.generation,
      revision: event.revision,
      extended,
      started,
      released: Boolean(state.released) && !event.playing,
      reloading: event.reason === 'track' || event.reason === 'queue' ? false : state.reloading,
      authNotified,
      replayed: event.reason === 'replay' || (event.reason !== 'track' && event.reason !== 'queue' && state.replayed),
    },
    effects,
  };
}
