import { translate } from '@/i18n';
import type { SessionInfo } from '@/api/types';

/** Same hyphen and case folding as `sameId`. Kept here so this module does not load expo-crypto. */
function idsMatch(a?: string | null, b?: string | null): boolean {
  const left = (a ?? '').replace(/-/g, '').toLowerCase();
  const right = (b ?? '').replace(/-/g, '').toLowerCase();
  return Boolean(left && right && left === right);
}

/** Sessions older than this are not offered and are not pulled on attach. */
export const SESSION_ACTIVE_SECONDS = 120;

export type PlayOnQuery = {
  playCommand: 'PlayNow';
  itemIds: string[];
  startIndex: number;
  startPositionTicks: number;
};

export function sessionDeviceLabel(entry: Pick<SessionInfo, 'deviceName' | 'client'>): string {
  return entry.deviceName?.trim() || entry.client?.trim() || translate('errors.anotherDevice');
}

function checkedInAt(entry: SessionInfo): number {
  const stamps = [entry.lastPlaybackCheckIn, entry.lastActivityDate].map((s) => Date.parse(s || '')).filter(Number.isFinite);
  return stamps.length ? Math.max(...stamps) : 0;
}

/** Other clients that can take a remote Play command. Stricter than the idle handoff pull. */
export function listTargetSessions(
  sessions: SessionInfo[],
  local: { userId: string; deviceId: string },
  now = Date.now(),
): SessionInfo[] {
  // No upper bound: the server clock can run ahead of ours, so a device that just checked in looks "in the future".
  const oldest = now - SESSION_ACTIVE_SECONDS * 1000;
  return sessions
    .filter((entry) => {
      const seen = checkedInAt(entry);
      return (
        Boolean(entry.id) &&
        idsMatch(entry.userId, local.userId) &&
        Boolean(entry.deviceId) &&
        !idsMatch(entry.deviceId, local.deviceId) &&
        entry.supportsRemoteControl === true &&
        seen >= oldest
      );
    })
    .sort((a, b) => checkedInAt(b) - checkedInAt(a));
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

/**
 * Which queue to take back from a cast target. Jellyfin only updates a session's queue on a
 * stop report, so the server list can still be the one from before the transfer.
 */
export function takeBackIds(server: string[], sent: string[] | undefined, currentId: string | null | undefined): string[] {
  if (!sent?.length || !currentId) return server;
  const norm = (id: string) => id.replace(/-/g, '').toLowerCase();
  const listed = new Set(server.map(norm));
  if (sent.every((id) => listed.has(norm(id)))) return server;
  return sent.some((id) => norm(id) === norm(currentId)) ? sent : server;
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
