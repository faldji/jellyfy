import { normalizeServerUrl } from '@/lib/format';

/** First-letter camelCase, same rule as the HTTP client. Socket frames have no preserved keys. */
function camelize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelize);
  if (!value || typeof value !== 'object') return value;
  const next: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const mapped = key.length > 0 && key[0] === key[0].toUpperCase() && key[0] !== key[0].toLowerCase()
      ? key.charAt(0).toLowerCase() + key.slice(1)
      : key;
    next[mapped] = camelize(child);
  }
  return next;
}

function query(params: Record<string, string>): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) qs.set(key, value);
  }
  return qs.toString();
}

/** Play command this client accepts from another device. */
export type RemotePlay = {
  playCommand: string;
  itemIds: string[];
  startIndex: number;
  startPositionTicks: number;
};

export type SessionInbound =
  | { kind: 'keepAlive'; seconds: number }
  | { kind: 'play'; request: RemotePlay }
  | { kind: 'playstate'; command: string; seekPositionTicks?: number }
  | { kind: 'general'; name: string; arguments: Record<string, string> }
  | { kind: 'ignore' };

/**
 * Browser sockets cannot set Authorization. Jellyfin 12 reads `ApiKey`.
 * Older servers read `api_key`. Send both; a request with only `api_key` is rejected here.
 */
export function sessionSocketUrl(serverUrl: string, accessToken: string, deviceId: string): string {
  const base = normalizeServerUrl(serverUrl).replace(/^http/i, 'ws');
  return `${base}/socket?${query({ ApiKey: accessToken, api_key: accessToken, deviceId })}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return asRecord(JSON.parse(value));
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return camelize(value) as Record<string, unknown>;
}

function asIds(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean);
  if (typeof value === 'string' && value) return [value];
  return [];
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

/** Jellyfin socket frames are PascalCase unless the server honors camelCase. */
export function parseSessionMessage(raw: string): SessionInbound {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'ignore' };
  }
  const message = asRecord(parsed);
  if (!message) return { kind: 'ignore' };
  const type = typeof message.messageType === 'string' ? message.messageType : '';
  if (type === 'ForceKeepAlive') {
    const seconds = asNumber(message.data, 60);
    return { kind: 'keepAlive', seconds: seconds > 0 ? seconds : 60 };
  }
  if (type === 'Play') {
    const data = asRecord(message.data);
    if (!data) return { kind: 'ignore' };
    return {
      kind: 'play',
      request: {
        playCommand: typeof data.playCommand === 'string' ? data.playCommand : 'PlayNow',
        itemIds: asIds(data.itemIds),
        startIndex: Math.max(0, Math.round(asNumber(data.startIndex))),
        startPositionTicks: Math.max(0, Math.round(asNumber(data.startPositionTicks))),
      },
    };
  }
  if (type === 'Playstate') {
    const data = asRecord(message.data);
    if (!data || typeof data.command !== 'string' || !data.command) return { kind: 'ignore' };
    const ticks = data.seekPositionTicks;
    return {
      kind: 'playstate',
      command: data.command,
      seekPositionTicks: ticks == null ? undefined : Math.max(0, Math.round(asNumber(ticks))),
    };
  }
  if (type === 'GeneralCommand') {
    const data = asRecord(message.data);
    if (!data || typeof data.name !== 'string' || !data.name) return { kind: 'ignore' };
    const raw = asRecord(data.arguments) ?? {};
    const args: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === 'string' || typeof value === 'number') args[key] = String(value);
    }
    return { kind: 'general', name: data.name, arguments: args };
  }
  return { kind: 'ignore' };
}
