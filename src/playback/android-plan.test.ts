import { describe, expect, it } from 'vitest';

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
} from '@/playback/android-plan';

describe('end-of-queue SR extension', () => {
  it('extends before Next on the last item unless the queue wraps', () => {
    expect(shouldExtendBeforeNext(9, 10, 'off', true)).toBe(true);
    expect(shouldExtendBeforeNext(9, 10, 'one', true)).toBe(true);
    expect(shouldExtendBeforeNext(8, 10, 'off', true)).toBe(false);
    expect(shouldExtendBeforeNext(9, 10, 'all', true)).toBe(false);
    expect(shouldExtendBeforeNext(9, 10, 'off', false)).toBe(false);
  });

  it('extends after a notification Next on the last item under repeat-one', () => {
    const state = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1, repeat: 'one' })).state;
    const next = reduceNativeEvent(state, event({ reason: 'ended', revision: 2, playing: false, repeat: 'one' }));
    expect(next.effects).toContainEqual({ type: 'extend' });
  });

  it('prefetches once the last two tracks play, never under repeat', () => {
    expect(shouldPrefetchSr(7, 10, 'off')).toBe(false);
    expect(shouldPrefetchSr(8, 10, 'off')).toBe(true);
    expect(shouldPrefetchSr(9, 10, 'off')).toBe(true);
    expect(shouldPrefetchSr(9, 10, 'one')).toBe(false);
    expect(shouldPrefetchSr(-1, 0, 'off')).toBe(false);
  });
});

function event(patch: Partial<NativeEvent> = {}): NativeEvent {
  return {
    queueItemIds: ['q1'],
    index: 0,
    positionMs: 1_000,
    durationMs: 180_000,
    bufferedPositionMs: 5_000,
    bufferedStartMs: 0,
    playing: true,
    buffering: false,
    shuffle: false,
    repeat: 'off',
    speed: 1,
    error: null,
    authExpired: false,
    playSessionId: 'session-a',
    itemId: 'track-a',
    ended: false,
    generation: 1,
    reason: 'state',
    naturalEnd: false,
    revision: 1,
    ...patch,
  };
}

describe('android playback plan', () => {
  it('keeps one listen when a quality change or recovery opens a new play session', () => {
    const playing = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;

    const reload = reduceNativeEvent({ ...playing, reloading: true }, event({ reason: 'track', revision: 2, playSessionId: 'session-b' }));
    expect(reload.effects).toEqual([]);

    const recovered = reduceNativeEvent(reload.state, event({ reason: 'state', revision: 3, playSessionId: 'session-c', playing: false }));
    expect(recovered.effects.map((effect) => effect.type)).toEqual(['pause']);

    const repeated = reduceNativeEvent(recovered.state, event({ reason: 'track', revision: 4, playSessionId: 'session-d' }));
    expect(repeated.effects.map((effect) => effect.type)).toEqual(['leave', 'start']);
  });

  it('holds an end-of-queue pause until the extend either continues or stops', () => {
    const pause = {
      type: 'pause' as const,
      trackId: 'track-a',
      positionMs: 20_000,
      durationMs: 180_000,
    };
    const held = takeSrEffects(null, [pause]);
    expect(held.post).toEqual([]);
    expect(held.held).toEqual(pause);

    const extended = takeSrEffects(held.held, [{ type: 'extend' }]);
    expect(extended.post.map((effect) => effect.type)).toEqual(['extend']);
    expect(extended.held).toBeNull();
    expect(extended.restoreIfExtendEmpty).toEqual(pause);

    const resumed = takeSrEffects(pause, [
      { type: 'resume', trackId: 'track-a', positionMs: 21_000, durationMs: 180_000 },
    ]);
    expect(resumed.post.map((effect) => effect.type)).toEqual(['pause', 'resume']);
    expect(resumed.held).toBeNull();

    const skipped = takeSrEffects(pause, [
      { type: 'leave', trackId: 'track-a', positionMs: 20_000, durationMs: 180_000, naturalEnd: false },
    ]);
    expect(skipped.post.map((effect) => effect.type)).toEqual(['leave']);
    expect(skipped.restoreIfExtendEmpty).toBeNull();
  });

  it('adopts a living native queue and restores only into an empty one', () => {
    expect(shouldAdoptNativeQueue(3)).toBe(true);
    expect(shouldAdoptNativeQueue(0)).toBe(false);
    expect(shouldPushRestoredQueue(0, 2)).toBe(true);
    expect(shouldPushRestoredQueue(2, 2)).toBe(false);
    expect(shouldPushRestoredQueue(0, 0)).toBe(false);
  });

  it('drops an older generation and an older revision of the current generation', () => {
    const state = { ...idleVisit(), generation: 2, revision: 4 };
    expect(isStaleNativeEvent(state, event({ generation: 1, revision: 99 }))).toBe(true);
    expect(isStaleNativeEvent(state, event({ generation: 2, revision: 4 }))).toBe(true);
    expect(isStaleNativeEvent(state, event({ generation: 2, revision: 5 }))).toBe(false);
    expect(isStaleNativeEvent(state, event({ generation: 3, revision: 0 }))).toBe(false);
  });

  it('starts a queue, leaves when the session changes, and does not leave again for a seek', () => {
    const started = reduceNativeEvent(idleVisit(), event({ reason: 'queue', revision: 1 }));
    expect(started.effects.map((effect) => effect.type)).toEqual(['start']);

    const left = reduceNativeEvent(
      started.state,
      event({
        reason: 'track',
        revision: 2,
        playSessionId: 'session-b',
        itemId: 'track-b',
        queueItemIds: ['q2'],
        naturalEnd: true,
      })
    );
    expect(left.effects.map((effect) => effect.type)).toEqual(['leave', 'start']);
    const leave = left.effects[0];
    expect(leave && leave.type === 'leave' ? leave.naturalEnd : null).toBe(true);

    const seek = reduceNativeEvent(left.state, event({ reason: 'seek', revision: 3, playSessionId: 'session-b', itemId: 'track-b' }));
    expect(seek.effects).toEqual([]);
  });

  it('reports a cleared queue as a leave and a repeat as a replay', () => {
    const playing = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    const cleared = reduceNativeEvent(playing, event({ reason: 'queue', revision: 2, playSessionId: null, itemId: null, queueItemIds: [], playing: false }));
    expect(cleared.effects.map((effect) => effect.type)).toEqual(['leave']);

    const replay = reduceNativeEvent(playing, event({ reason: 'replay', revision: 2, positionMs: 0 }));
    expect(replay.effects.map((effect) => effect.type)).toEqual(['replay']);
  });

  it('keeps repeat-one on the last queue item: replay then a re-minted session with no skip or second start', () => {
    const ids = Array.from({ length: 10 }, (_, i) => `q${i}`);
    const last = { queueItemIds: ids, index: 9, repeat: 'one' as const, itemId: 'track-9' };
    const playing = reduceNativeEvent(idleVisit(), event({ ...last, reason: 'track', revision: 1, playSessionId: 's1' })).state;
    const replay = reduceNativeEvent(playing, event({ ...last, reason: 'replay', revision: 2, naturalEnd: true, positionMs: 16, playSessionId: 's1' }));
    expect(replay.effects.map((effect) => effect.type)).toEqual(['replay']);
    const reminted = reduceNativeEvent(replay.state, event({ ...last, reason: 'track', revision: 3, positionMs: 0, playSessionId: 's2' }));
    expect(reminted.effects).toEqual([]);
  });

  it('pauses and resumes without treating that as a new session', () => {
    const playing = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    const paused = reduceNativeEvent(playing, event({ reason: 'state', revision: 2, playing: false }));
    const resumed = reduceNativeEvent(paused.state, event({ reason: 'state', revision: 3, playing: true }));
    expect(paused.effects.map((effect) => effect.type)).toEqual(['pause']);
    expect(resumed.effects.map((effect) => effect.type)).toEqual(['resume']);
  });

  it('never extends the queue from an end while repeat is on', () => {
    const state = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    for (const repeat of ['one', 'all'] as const) {
      const ended = reduceNativeEvent(
        state,
        event({ reason: 'ended', revision: 2, ended: true, playing: false, naturalEnd: true, repeat }),
      );
      expect(ended.effects).toEqual([]);
    }
  });

  it('extends the queue once per end and notifies auth failure once per episode', () => {
    let state = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    const firstEnd = reduceNativeEvent(state, event({ reason: 'ended', revision: 2, ended: true, playing: false, naturalEnd: true }));
    const secondEnd = reduceNativeEvent(firstEnd.state, event({ reason: 'ended', revision: 3, ended: true, playing: false }));
    expect(firstEnd.effects.map((effect) => effect.type)).toEqual(['extend']);
    expect(secondEnd.effects).toEqual([]);

    const queued = reduceNativeEvent(
      firstEnd.state,
      event({
        reason: 'queue',
        revision: 4,
        ended: true,
        playing: false,
        queueItemIds: ['q1', 'q2'],
      }),
    );
    const endedAfterAppend = reduceNativeEvent(
      queued.state,
      event({ reason: 'ended', revision: 5, ended: true, playing: false, queueItemIds: ['q1', 'q2'] }),
    );
    expect(queued.effects).toEqual([]);
    expect(endedAfterAppend.effects).toEqual([]);

    const nextTrack = reduceNativeEvent(
      endedAfterAppend.state,
      event({
        reason: 'track',
        revision: 6,
        playSessionId: 'session-b',
        itemId: 'track-b',
        queueItemIds: ['q1', 'q2'],
        playing: true,
        ended: false,
      }),
    );
    const nextEnd = reduceNativeEvent(
      nextTrack.state,
      event({
        reason: 'ended',
        revision: 7,
        playSessionId: 'session-b',
        itemId: 'track-b',
        queueItemIds: ['q1', 'q2'],
        ended: true,
        playing: false,
        naturalEnd: true,
      }),
    );
    expect(nextEnd.effects.map((effect) => effect.type)).toEqual(['extend']);

    const early = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 8, positionMs: 20_000 })).state;
    const manualNext = reduceNativeEvent(
      early,
      event({ reason: 'ended', revision: 9, ended: false, playing: false, naturalEnd: false, positionMs: 20_000 }),
    );
    const appended = reduceNativeEvent(
      manualNext.state,
      event({
        reason: 'queue',
        revision: 10,
        ended: false,
        playing: false,
        positionMs: 20_000,
        queueItemIds: ['q1', 'q2'],
      }),
    );
    expect(manualNext.effects.map((effect) => effect.type)).toEqual(['extend']);
    expect(appended.effects).toEqual([]);

    const arrivedPaused = reduceNativeEvent(
      appended.state,
      event({
        reason: 'track',
        revision: 11,
        playSessionId: 'session-b',
        itemId: 'track-b',
        queueItemIds: ['q1', 'q2'],
        playing: false,
        positionMs: 0,
      }),
    );
    const began = reduceNativeEvent(
      arrivedPaused.state,
      event({
        reason: 'state',
        revision: 12,
        playSessionId: 'session-b',
        itemId: 'track-b',
        queueItemIds: ['q1', 'q2'],
        playing: true,
        positionMs: 0,
      }),
    );
    expect(arrivedPaused.effects.map((effect) => effect.type)).toEqual(['leave']);
    expect(began.effects.map((effect) => effect.type)).toEqual(['start']);

    state = reduceNativeEvent(idleVisit(), event({ reason: 'error', revision: 1, authExpired: true, playing: false })).state;
    const again = reduceNativeEvent(state, event({ reason: 'error', revision: 2, authExpired: true, playing: false }));
    const recovered = reduceNativeEvent(again.state, event({ reason: 'state', revision: 3, authExpired: false }));
    const nextFailure = reduceNativeEvent(recovered.state, event({ reason: 'error', revision: 4, authExpired: true, playing: false }));
    expect(again.effects).toEqual([]);
    expect(nextFailure.effects.map((effect) => effect.type)).toEqual(['unauthorized']);
  });
});
