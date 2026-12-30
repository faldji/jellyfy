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

  it('keeps a device whose server timestamp is ahead of the local clock', () => {
    const target = session({ lastPlaybackCheckIn: new Date(now + 500).toISOString() });
    expect(listTargetSessions([target], local, now)).toHaveLength(1);
  });

  it('drops this device, another user, a stale check-in, and a client that cannot be controlled', () => {
    const rows = [
      session({ id: 'self', deviceId: 'this-phone' }),
      session({ id: 'other-user', userId: 'someone-else' }),
      session({
        id: 'stale',
        lastPlaybackCheckIn: new Date(now - (SESSION_ACTIVE_SECONDS + 5) * 1000).toISOString(),
      }),
      session({ id: 'uncontrolled', supportsRemoteControl: false }),
      session({ id: 'unknown', supportsRemoteControl: undefined }),
      session({ id: '' }),
    ];
    expect(listTargetSessions(rows, local, now)).toEqual([]);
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
