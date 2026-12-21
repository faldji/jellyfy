import type { SessionInfo } from '@/api/types';

/** Same hyphen and case folding as `sameId`. Kept here so this module does not load expo-crypto. */
function idsMatch(a?: string | null, b?: string | null): boolean {
  const left = (a ?? '').replace(/-/g, '').toLowerCase();
  const right = (b ?? '').replace(/-/g, '').toLowerCase();
  return Boolean(left && right && left === right);
}

/** Sessions older than this are not offered and are not pulled on attach. */
export const SESSION_ACTIVE_SECONDS = 120;

/** Jellyfin's unset `DateTime` is year 0001. That string is truthy and not a real check-in. */
const REAL_STAMP = Date.parse('2000-01-01T00:00:00Z');

function stampOf(value?: string | null): number {
  if (!value) return 0;
  const stamp = Date.parse(value);
  if (!Number.isFinite(stamp) || stamp < REAL_STAMP) return 0;
  return stamp;
}

/** Prefer a real playback check-in, otherwise the session's last activity. */
export function sessionActivityAt(entry: Pick<SessionInfo, 'lastPlaybackCheckIn' | 'lastActivityDate'>): number {
  return stampOf(entry.lastPlaybackCheckIn) || stampOf(entry.lastActivityDate);
}

export type PlayOnQuery = {
  playCommand: 'PlayNow';
  itemIds: string[];
  startIndex: number;
  startPositionTicks: number;
};

export function sessionDeviceLabel(entry: Pick<SessionInfo, 'deviceName' | 'client'>): string {
  return entry.deviceName?.trim() || entry.client?.trim() || 'another device';
}

function canControl(entry: SessionInfo): boolean {
  // Jellyfin sets both from the open socket. Some clients report only one.
  return entry.supportsRemoteControl === true || entry.supportsMediaControl === true;
}

/** Other clients that can take a remote Play command. Stricter than the idle handoff pull. */
export function listTargetSessions(
  sessions: SessionInfo[],
  local: { userId: string; deviceId: string },
  now = Date.now(),
): SessionInfo[] {
  const newest = now;
  const oldest = newest - SESSION_ACTIVE_SECONDS * 1000;
  return sessions
    .filter((entry) => {
      const seen = sessionActivityAt(entry);
      return (
        Boolean(entry.id) &&
        idsMatch(entry.userId, local.userId) &&
        Boolean(entry.deviceId) &&
        !idsMatch(entry.deviceId, local.deviceId) &&
        canControl(entry) &&
        seen >= oldest &&
        seen <= newest
      );
    })
    .sort((a, b) => sessionActivityAt(b) - sessionActivityAt(a));
}

/** Current item plus neighbors, capped. The id order is the order already playing. */
export function windowAround(ids: string[], current: number, cap: number): { ids: string[]; index: number } {
  const limit = Math.max(1, Math.floor(cap));
  const index = Math.min(Math.max(0, current), Math.max(0, ids.length - 1));
  if (ids.length <= limit) return { ids, index };
  const before = Math.min(index, Math.floor(limit / 4));
  const from = Math.max(0, index - before);
  const sliced = ids.slice(from, from + limit);
  return { ids: sliced, index: index - from };
}

export function playRequestForQueue(
  ids: string[],
  index: number,
  positionTicks: number,
  cap: number,
): PlayOnQuery | null {
  const clean = ids.filter((id) => Boolean(id));
  if (!clean.length) return null;
  const window = windowAround(clean, index, cap);
  const ticks = Number.isFinite(positionTicks) ? Math.max(0, Math.round(positionTicks)) : 0;
  return {
    playCommand: 'PlayNow',
    itemIds: window.ids,
    startIndex: window.index,
    startPositionTicks: ticks,
  };
}
