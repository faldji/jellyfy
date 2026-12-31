import { describe, expect, it } from 'vitest';

import { idleVisit, reduceNativeEvent, type NativeEvent } from '@/playback/android-plan';
import { takeBackIds } from '@/playback/device-target';
import { parseRemoteMessage } from '@/playback/remote-commands';
import { buildPlayingBody } from '@/playback/report';

const event = (patch: Partial<NativeEvent>): NativeEvent => ({
  reason: 'queue',
  queueItemIds: ['a'],
  index: 0,
  itemId: 'a',
  positionMs: 0,
  durationMs: 200_000,
  playing: false,
  playSessionId: 's1',
  generation: 1,
  revision: 1,
  ended: false,
  naturalEnd: false,
  authExpired: false,
  repeat: 'off',
  ...patch,
}) as NativeEvent;

describe('a visit handed to another device', () => {
  const released = { ...idleVisit(), itemId: 'a', playSessionId: 's1', positionMs: 40_000, released: true };

  it('is replaced without a skip, even after later events for the same item', () => {
    const still = reduceNativeEvent(released, event({ reason: 'state', revision: 2 }));
    const next = reduceNativeEvent(
      still.state,
      event({ itemId: 'b', queueItemIds: ['b'], playSessionId: 's2', playing: true, revision: 3 }),
    );
    expect(next.effects.map((effect) => effect.type)).toEqual(['start']);
    expect(next.state.released).toBe(false);
  });

  it('reports leaves again once it has played here', () => {
    const resumed = reduceNativeEvent(released, event({ reason: 'state', playing: true, revision: 2 }));
    const next = reduceNativeEvent(
      resumed.state,
      event({ reason: 'track', itemId: 'b', playSessionId: 's2', playing: true, revision: 3 }),
    );
    expect(next.effects.map((effect) => effect.type)).toEqual(['leave', 'start']);
  });
});

describe('taking playback back', () => {
  it('uses the queue that was sent when the server still lists an older one', () => {
    expect(takeBackIds(['old1', 'old2'], ['a', 'b', 'c'], 'b')).toEqual(['a', 'b', 'c']);
  });

  it('keeps the server queue once it has caught up or the remote moved elsewhere', () => {
    expect(takeBackIds(['a', 'b', 'c', 'd'], ['a', 'b', 'c'], 'b')).toEqual(['a', 'b', 'c', 'd']);
    expect(takeBackIds(['x', 'y'], ['a', 'b'], 'x')).toEqual(['x', 'y']);
    expect(takeBackIds(['x'], undefined, 'x')).toEqual(['x']);
  });
});

describe('remote volume', () => {
  it('parses mute, unmute and toggle', () => {
    const muted = (Name: string) => parseRemoteMessage({ MessageType: 'GeneralCommand', Data: { Name } });
    expect(muted('Mute')).toEqual({ kind: 'mute', muted: true });
    expect(muted('Unmute')).toEqual({ kind: 'mute', muted: false });
    expect(muted('ToggleMute')).toEqual({ kind: 'mute', muted: null });
  });

  it('parses the shuffle command a controller sends', () => {
    const parsed = (ShuffleMode: string) =>
      parseRemoteMessage({ MessageType: 'GeneralCommand', Data: { Name: 'SetShuffleQueue', Arguments: { ShuffleMode } } });
    expect(parsed('Shuffle')).toEqual({ kind: 'shuffle', enabled: true });
    expect(parsed('Sorted')).toEqual({ kind: 'shuffle', enabled: false });
  });

  it('parses the repeat command a controller sends', () => {
    const parsed = (RepeatMode: string) =>
      parseRemoteMessage({ MessageType: 'GeneralCommand', Data: { Name: 'SetRepeatMode', Arguments: { RepeatMode } } });
    expect(parsed('RepeatOne')).toEqual({ kind: 'repeat', mode: 'one' });
    expect(parsed('RepeatAll')).toEqual({ kind: 'repeat', mode: 'all' });
    expect(parsed('RepeatNone')).toEqual({ kind: 'repeat', mode: 'off' });
    expect(parsed('other')).toBeNull();
  });

  it('reports the output level to the controller', () => {
    const body = (volume: number) =>
      buildPlayingBody({
        kind: 'progress',
        itemId: 'a',
        playSessionId: 's1',
        isPaused: false,
        canSeek: true,
        positionTicks: 0,
        playMethod: 'DirectPlay',
        repeatMode: 'RepeatNone',
        playbackOrder: 'Default',
        queue: [],
        volume,
      });
    expect(body(0.4)).toMatchObject({ volumeLevel: 40, isMuted: false });
    expect(body(0)).toMatchObject({ volumeLevel: 0, isMuted: true });
  });
});
