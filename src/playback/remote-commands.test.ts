import { describe, expect, it } from 'vitest';

import { capabilitiesQuery, parseRemoteMessage, reconnectDelayMs, socketUrl } from './remote-commands';

describe('remote commands', () => {
  it('parses Play with start index and position', () => {
    const cmd = parseRemoteMessage(
      JSON.stringify({ MessageType: 'Play', Data: { ItemIds: ['a', 'b', 'c'], StartIndex: 5, StartPositionTicks: 600000000, PlayCommand: 'PlayNow' } }),
    );
    expect(cmd).toEqual({ kind: 'play', itemIds: ['a', 'b', 'c'], startIndex: 2, startPositionTicks: 600000000, mode: 'now' });
  });

  it('maps Playstate commands', () => {
    const f = (Command: string, extra = {}) => parseRemoteMessage({ MessageType: 'Playstate', Data: { Command, ...extra } });
    expect(f('Pause')).toEqual({ kind: 'pause' });
    expect(f('Unpause')).toEqual({ kind: 'unpause' });
    expect(f('PlayPause')).toEqual({ kind: 'toggle' });
    expect(f('NextTrack')).toEqual({ kind: 'next' });
    expect(f('Seek', { SeekPositionTicks: 50000000 })).toEqual({ kind: 'seek', positionTicks: 50000000 });
    expect(f('Bogus')).toBeNull();
  });

  it('maps SetVolume 0-100 to 0-1 and ignores junk', () => {
    expect(parseRemoteMessage({ MessageType: 'GeneralCommand', Data: { Name: 'SetVolume', Arguments: { Volume: '40' } } })).toEqual({
      kind: 'volume',
      volume: 0.4,
    });
    expect(parseRemoteMessage('not json')).toBeNull();
    expect(parseRemoteMessage({ MessageType: 'Play', Data: { ItemIds: [] } })).toBeNull();
    expect(parseRemoteMessage({ MessageType: 'Sessions', Data: [] })).toBeNull();
  });

  it('builds socket url, capabilities and backoff', () => {
    expect(socketUrl('http://h:8096/', 'tok en', 'dev')).toBe('ws://h:8096/socket?ApiKey=tok%20en&deviceId=dev');
    expect(socketUrl('https://h', 't', 'd')).toBe('wss://h/socket?ApiKey=t&deviceId=d');
    expect(capabilitiesQuery().supportsMediaControl).toBe('true');
    expect(reconnectDelayMs(0)).toBe(1000);
    expect(reconnectDelayMs(20)).toBe(30000);
  });
});
