import { describe, expect, it } from 'vitest';

import { parseSessionMessage, sessionSocketUrl } from '@/playback/session-messages';

describe('sessionSocketUrl', () => {
  it('uses ws for http and sends both token query names', () => {
    expect(sessionSocketUrl('http://192.168.1.187:8097/', 'token', 'device-1')).toBe(
      'ws://192.168.1.187:8097/socket?ApiKey=token&api_key=token&deviceId=device-1',
    );
  });

  it('uses wss for https', () => {
    expect(sessionSocketUrl('https://jellyfin.example.com', 'token', 'device 2')).toBe(
      'wss://jellyfin.example.com/socket?ApiKey=token&api_key=token&deviceId=device+2',
    );
  });
});

describe('parseSessionMessage', () => {
  it('reads a PascalCase keep-alive interval', () => {
    expect(parseSessionMessage('{"MessageType":"ForceKeepAlive","Data":60}')).toEqual({
      kind: 'keepAlive',
      seconds: 60,
    });
  });

  it('reads a camelCase Play frame', () => {
    const raw = JSON.stringify({
      messageType: 'Play',
      data: {
        itemIds: ['abc', ''],
        playCommand: 'PlayNow',
        startIndex: 1,
        startPositionTicks: 15_000_000,
      },
    });
    expect(parseSessionMessage(raw)).toEqual({
      kind: 'play',
      request: {
        playCommand: 'PlayNow',
        itemIds: ['abc'],
        startIndex: 1,
        startPositionTicks: 15_000_000,
      },
    });
  });

  it('reads a Playstate seek and ignores other frames', () => {
    expect(parseSessionMessage('{"MessageType":"Playstate","Data":{"Command":"Seek","SeekPositionTicks":100}}')).toEqual({
      kind: 'playstate',
      command: 'Seek',
      seekPositionTicks: 100,
    });
    expect(
      parseSessionMessage(
        '{"MessageType":"GeneralCommand","Data":{"Name":"SetVolume","Arguments":{"Volume":"40"}}}',
      ),
    ).toEqual({
      kind: 'general',
      name: 'SetVolume',
      arguments: { volume: '40' },
    });
    expect(
      parseSessionMessage(
        '{"MessageType":"GeneralCommand","Data":{"Name":"SetRepeatMode","Arguments":{"RepeatMode":"RepeatAll"}}}',
      ),
    ).toEqual({
      kind: 'general',
      name: 'SetRepeatMode',
      arguments: { repeatMode: 'RepeatAll' },
    });
    expect(parseSessionMessage('{"MessageType":"LibraryChanged","Data":{}}')).toEqual({ kind: 'ignore' });
    expect(parseSessionMessage('not-json')).toEqual({ kind: 'ignore' });
  });
});
