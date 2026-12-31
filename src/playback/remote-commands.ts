/** Pure helpers for the Jellyfin remote-control socket. Only pure imports. */

import type { RepeatModeUi } from '@/playback/engine-types';
import { HANDOFF_ARGUMENT, parseHandoff, type Handoff } from '@/playback/transfer';

export type RemoteCommand =
  | { kind: 'play'; itemIds: string[]; startIndex: number; startPositionTicks: number; mode: 'now' | 'next' | 'last' }
  | { kind: 'pause' }
  | { kind: 'unpause' }
  | { kind: 'toggle' }
  | { kind: 'stop' }
  | { kind: 'next' }
  | { kind: 'previous' }
  | { kind: 'seek'; positionTicks: number }
  | { kind: 'volume'; volume: number }
  | { kind: 'mute'; muted: boolean | null }
  | { kind: 'shuffle'; enabled: boolean }
  | { kind: 'repeat'; mode: RepeatModeUi }
  | { kind: 'handoff'; handoff: Handoff }
  | { kind: 'keepAliveRequest'; seconds: number };

export const SUPPORTED_COMMANDS = [
  'SetVolume',
  'VolumeUp',
  'VolumeDown',
  'Mute',
  'Unmute',
  'ToggleMute',
  'SetShuffleQueue',
  'SetRepeatMode',
  'SendString',
];

export function capabilitiesQuery(): Record<string, string> {
  return {
    playableMediaTypes: 'Audio',
    supportedCommands: SUPPORTED_COMMANDS.join(','),
    supportsMediaControl: 'true',
    supportsPersistentIdentifier: 'true',
  };
}

export function socketUrl(serverUrl: string, accessToken: string, deviceId: string): string {
  const base = serverUrl.replace(/\/+$/, '').replace(/^http/i, 'ws');
  return `${base}/socket?ApiKey=${encodeURIComponent(accessToken)}&deviceId=${encodeURIComponent(deviceId)}`;
}

function num(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : (value as number);
  return Number.isFinite(n) ? n : 0;
}

function pick(data: Record<string, unknown>, key: string): unknown {
  const lower = key.charAt(0).toLowerCase() + key.slice(1);
  return data[key] ?? data[lower];
}

/** Turns one socket frame into a command, or null for frames the player ignores. */
export function parseRemoteMessage(raw: unknown): RemoteCommand | null {
  let msg: unknown = raw;
  if (typeof raw === 'string') {
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!msg || typeof msg !== 'object') return null;
  const frame = msg as Record<string, unknown>;
  const type = String(pick(frame, 'MessageType') ?? '');
  const data = ((pick(frame, 'Data') as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>;

  if (type === 'ForceKeepAlive') return { kind: 'keepAliveRequest', seconds: num(pick(frame, 'Data')) || 60 };

  if (type === 'Play') {
    const ids = pick(data, 'ItemIds');
    const itemIds = Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
    if (!itemIds.length) return null;
    const command = String(pick(data, 'PlayCommand') ?? 'PlayNow');
    const mode = command === 'PlayNext' ? 'next' : command === 'PlayLast' ? 'last' : 'now';
    const startIndex = Math.min(Math.max(0, Math.floor(num(pick(data, 'StartIndex')))), itemIds.length - 1);
    return { kind: 'play', itemIds, startIndex, startPositionTicks: Math.max(0, num(pick(data, 'StartPositionTicks'))), mode };
  }

  if (type === 'Playstate') {
    switch (String(pick(data, 'Command') ?? '')) {
      case 'Pause':
        return { kind: 'pause' };
      case 'Unpause':
        return { kind: 'unpause' };
      case 'PlayPause':
        return { kind: 'toggle' };
      case 'Stop':
        return { kind: 'stop' };
      case 'NextTrack':
        return { kind: 'next' };
      case 'PreviousTrack':
        return { kind: 'previous' };
      case 'Seek':
        return { kind: 'seek', positionTicks: Math.max(0, num(pick(data, 'SeekPositionTicks'))) };
      default:
        return null;
    }
  }

  if (type === 'GeneralCommand') {
    const name = String(pick(data, 'Name') ?? '');
    const args = (pick(data, 'Arguments') as Record<string, unknown> | undefined) ?? {};
    if (name === 'SendString') {
      const handoff = parseHandoff(args[HANDOFF_ARGUMENT]);
      return handoff ? { kind: 'handoff', handoff } : null;
    }
    if (name === 'SetVolume') {
      const v = num(pick(args, 'Volume'));
      return { kind: 'volume', volume: Math.min(1, Math.max(0, v / 100)) };
    }
    if (name === 'Mute') return { kind: 'mute', muted: true };
    if (name === 'Unmute') return { kind: 'mute', muted: false };
    if (name === 'ToggleMute') return { kind: 'mute', muted: null };
    if (name === 'SetShuffleQueue') {
      return { kind: 'shuffle', enabled: String(pick(args, 'ShuffleMode')) === 'Shuffle' };
    }
    if (name === 'SetRepeatMode') {
      const mode = String(pick(args, 'RepeatMode'));
      if (mode === 'RepeatOne') return { kind: 'repeat', mode: 'one' };
      if (mode === 'RepeatAll') return { kind: 'repeat', mode: 'all' };
      return mode === 'RepeatNone' ? { kind: 'repeat', mode: 'off' } : null;
    }
    return null;
  }
  return null;
}

/** Reconnect delay: 1s, 2s, 4s ... capped at 30s. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(30_000, 1_000 * 2 ** Math.max(0, Math.min(attempt, 5)));
}
