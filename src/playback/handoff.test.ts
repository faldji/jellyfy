import { describe, expect, it } from 'vitest';

import type { SessionInfo } from '@/api/types';
import { listTargetSessions, playRequestForQueue, SESSION_ACTIVE_SECONDS } from '@/playback/device-target';

const now = Date.parse('2026-08-16T12:00:00Z');

function session(partial: SessionInfo): SessionInfo {
  return {
    id: 'session-1',
    userId: 'user',
    deviceId: 'other-phone',
    deviceName: 'Living room',
    supportsRemoteControl: true,
    lastPlaybackCheckIn: new Date(now - 30_000).toISOString(),
    ...partial,
  };
}

describe('listTargetSessions', () => {
  const local = { userId: 'user', deviceId: 'this-phone' };

  it('keeps a controllable session that checked in within 120 seconds', () => {
    const target = session({});
    expect(listTargetSessions([target], local, now).map((entry) => entry.id)).toEqual(['session-1']);
  });

  it('drops this device, another user, a stale check-in, and a client that cannot be controlled', () => {
    const rows = [
      session({ id: 'self', deviceId: 'this-phone' }),
      session({ id: 'other-user', userId: 'someone-else' }),
      session({
        id: 'stale',
        lastPlaybackCheckIn: new Date(now - (SESSION_ACTIVE_SECONDS + 5) * 1000).toISOString(),
      }),
      session({ id: 'uncontrolled', supportsRemoteControl: false, supportsMediaControl: false }),
      session({ id: 'unknown', supportsRemoteControl: undefined }),
      session({ id: '' }),
    ];
    expect(listTargetSessions(rows, local, now)).toEqual([]);
  });

  it('keeps an idle client whose playback check-in is unset and a client that only sets media control', () => {
    const rows = [
      session({
        id: 'idle',
        lastPlaybackCheckIn: '0001-01-01T00:00:00.0000000Z',
        lastActivityDate: new Date(now - 20_000).toISOString(),
      }),
      session({
        id: 'media',
        deviceId: 'tablet',
        supportsRemoteControl: false,
        supportsMediaControl: true,
        lastPlaybackCheckIn: '0001-01-01T00:00:00.0000000Z',
        lastActivityDate: new Date(now - 5_000).toISOString(),
      }),
    ];
    expect(listTargetSessions(rows, local, now).map((entry) => entry.id)).toEqual(['media', 'idle']);
  });
});

describe('playRequestForQueue', () => {
  it('returns nothing for an empty queue', () => {
    expect(playRequestForQueue([], 0, 0, 100)).toBeNull();
  });

  it('sends PlayNow for the window around the current song', () => {
    const ids = Array.from({ length: 10 }, (_, index) => `id-${index}`);
    const request = playRequestForQueue(ids, 8, 15_000_000, 4);
    expect(request).toEqual({
      playCommand: 'PlayNow',
      itemIds: ['id-7', 'id-8', 'id-9'],
      startIndex: 1,
      startPositionTicks: 15_000_000,
    });
  });
});
