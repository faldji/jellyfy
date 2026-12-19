import { describe, expect, it } from 'vitest';

import {
  idleVisit,
  isStaleNativeEvent,
  planNext,
  planUserNext,
  reduceNativeEvent,
  shouldAdoptNativeQueue,
  shouldPushRestoredQueue,
  type NativeEvent,
} from '@/playback/android-plan';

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
  it('replays in the app on repeat-one and always skips from the lock screen', () => {
    expect(planNext('one')).toBe('replay');
    expect(planNext('all')).toBe('skip');
    expect(planNext('off')).toBe('skip');
    expect(planUserNext()).toBe('skip');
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

  it('pauses and resumes without treating that as a new session', () => {
    const playing = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    const paused = reduceNativeEvent(playing, event({ reason: 'state', revision: 2, playing: false }));
    const resumed = reduceNativeEvent(paused.state, event({ reason: 'state', revision: 3, playing: true }));
    expect(paused.effects.map((effect) => effect.type)).toEqual(['pause']);
    expect(resumed.effects.map((effect) => effect.type)).toEqual(['resume']);
  });

  it('extends the queue once per end and notifies auth failure once per episode', () => {
    let state = reduceNativeEvent(idleVisit(), event({ reason: 'track', revision: 1 })).state;
    const firstEnd = reduceNativeEvent(state, event({ reason: 'ended', revision: 2, ended: true, playing: false, naturalEnd: true }));
    const secondEnd = reduceNativeEvent(firstEnd.state, event({ reason: 'ended', revision: 3, ended: true, playing: false }));
    expect(firstEnd.effects.map((effect) => effect.type)).toEqual(['extend']);
    expect(secondEnd.effects).toEqual([]);

    state = reduceNativeEvent(idleVisit(), event({ reason: 'error', revision: 1, authExpired: true, playing: false })).state;
    const again = reduceNativeEvent(state, event({ reason: 'error', revision: 2, authExpired: true, playing: false }));
    const recovered = reduceNativeEvent(again.state, event({ reason: 'state', revision: 3, authExpired: false }));
    const nextFailure = reduceNativeEvent(recovered.state, event({ reason: 'error', revision: 4, authExpired: true, playing: false }));
    expect(again.effects).toEqual([]);
    expect(nextFailure.effects.map((effect) => effect.type)).toEqual(['unauthorized']);
  });
});
