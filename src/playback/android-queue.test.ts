import { describe, expect, it } from 'vitest';

import { alignRows, parseNativeEvent, resolvePlaybackTarget, syntheticItem } from '@/playback/android-queue';

describe('android queue targets', () => {
  it('plays a download as a local file with no authorization header', () => {
    expect(
      resolvePlaybackTarget({
        localUri: 'file:///music/track.flac',
        remoteUri: 'https://jellyfin.example/Audio/1/stream?api_key=secret',
        authorization: 'MediaBrowser token',
        directFile: true,
        startOffsetMs: 12_000,
        isStartItem: true,
      })
    ).toEqual({
      baseUri: 'file:///music/track.flac',
      authorization: '',
      seekMode: 'range',
      playMethod: 'DirectPlay',
      startOffsetMs: 0,
      canSeek: true,
    });
  });

  it('seeks original audio in place and reopens a transcode with one start offset', () => {
    const original = resolvePlaybackTarget({
      remoteUri: 'https://jellyfin.example/Audio/1/stream',
      authorization: 'MediaBrowser token',
      directFile: true,
      startOffsetMs: 8_000,
      isStartItem: true,
    });
    expect(original.seekMode).toBe('range');
    expect(original.playMethod).toBe('DirectPlay');
    expect(original.startOffsetMs).toBe(0);
    expect(original.authorization).toBe('MediaBrowser token');

    const start = resolvePlaybackTarget({
      remoteUri: 'https://jellyfin.example/Audio/1/universal',
      authorization: 'MediaBrowser token',
      directFile: false,
      startOffsetMs: 8_000,
      isStartItem: true,
    });
    const upcoming = resolvePlaybackTarget({
      remoteUri: 'https://jellyfin.example/Audio/2/universal',
      authorization: 'MediaBrowser token',
      directFile: false,
      startOffsetMs: 8_000,
      isStartItem: false,
    });
    expect(start).toMatchObject({ seekMode: 'reopen', playMethod: 'Transcode', startOffsetMs: 8_000 });
    expect(upcoming.startOffsetMs).toBe(0);
  });

  it('keeps queue rows in the native play order', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(alignRows(rows, ['c', 'a'])).toEqual([{ id: 'c' }, { id: 'a' }]);
    expect(alignRows(rows, [])).toEqual([]);
  });

  it('rejects a malformed event and keeps a null error as empty', () => {
    expect(parseNativeEvent({ reason: 'nope' })).toBeNull();
    const event = parseNativeEvent({
      queueItemIds: ['q1'],
      index: 0,
      positionMs: 0,
      durationMs: 1000,
      bufferedPositionMs: 0,
      bufferedStartMs: 0,
      playing: false,
      buffering: false,
      shuffle: false,
      repeat: 'off',
      speed: 1,
      error: null,
      authExpired: false,
      playSessionId: null,
      itemId: 'track',
      ended: false,
      generation: 1,
      reason: 'queue',
      naturalEnd: false,
      revision: 2,
      items: [{ queueItemId: 'q1', sourceIndex: 3, itemId: 'track', title: 'Song', artist: 'A, B', album: 'Album', artworkUri: '', durationMs: 1000 }],
    });
    expect(event?.error).toBeNull();
    expect(event?.items?.[0]?.sourceIndex).toBe(3);
    expect(syntheticItem(event!.items![0])).toMatchObject({ id: 'track', artists: ['A', 'B'], type: 'Audio', runTimeTicks: 10_000_000 });
  });
});
