import { createApi, type Session } from '@/api/jellyfin';
import { ticksToSeconds } from '@/lib/format';
import { logger } from '@/lib/logger';
import { isCasting } from '@/playback/cast';
import { playback } from '@/playback/engine';
import { receiveRemotePlay } from '@/playback/handoff';
import { parseSessionMessage, sessionSocketUrl } from '@/playback/session-messages';
import { useSettings } from '@/store/settings';

const RETRY_MAX_MS = 30_000;

/**
 * Keep the Jellyfin session controllable.
 * SupportsRemoteControl is true only after capabilities are posted and this socket is open.
 * The socket is not used to refresh the library.
 */
export function startSessionControl(session: Session): () => void {
  if (typeof WebSocket === 'undefined') return () => undefined;

  let stopped = false;
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let keepTimer: ReturnType<typeof setInterval> | null = null;
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  let attempt = 0;
  let tail: Promise<void> = Promise.resolve();

  const clearKeep = () => {
    if (keepTimer) clearInterval(keepTimer);
    keepTimer = null;
  };

  const send = (ws: WebSocket, body: unknown) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify(body));
  };

  const later = (work: () => Promise<void>) => {
    tail = tail.catch(() => undefined).then(() => work().catch(() => undefined));
  };

  const connect = () => {
    if (stopped) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(sessionSocketUrl(session.serverUrl, session.accessToken, session.deviceId));
    } catch (error) {
      logger.warn('Session control socket failed to open', { error: error instanceof Error ? error.message : 'unknown' });
      scheduleRetry();
      return;
    }
    socket = ws;
    let announced = false;

    const announce = () => {
      if (announced || stopped || socket !== ws) return;
      announced = true;
      void createApi(session)
        .postCapabilities()
        .catch(() => {
          announced = false;
        });
    };

    let fallback: ReturnType<typeof setTimeout> | null = null;
    ws.onopen = () => {
      attempt = 0;
      send(ws, { MessageType: 'KeepAlive' });
      // ForceKeepAlive arrives after the server binds this socket to the session.
      // Posting before that bind does not stick, so wait for it and fall back.
      fallback = setTimeout(announce, 1000);
      announceTimer = fallback;
    };

    ws.onmessage = (event) => {
      const raw = typeof event.data === 'string' ? event.data : '';
      if (!raw) return;
      const inbound = parseSessionMessage(raw);
      if (inbound.kind === 'keepAlive') {
        announce();
        const interval = Math.min(60, Math.max(15, inbound.seconds / 2)) * 1000;
        clearKeep();
        keepTimer = setInterval(() => send(ws, { MessageType: 'KeepAlive' }), interval);
        send(ws, { MessageType: 'KeepAlive' });
        return;
      }
      if (inbound.kind === 'play') {
        later(() => receiveRemotePlay(inbound.request));
        return;
      }
      if (inbound.kind === 'playstate') {
        later(() => applyPlaystate(inbound.command, inbound.seekPositionTicks));
        return;
      }
      if (inbound.kind === 'general') {
        later(() => applyGeneral(inbound.name, inbound.arguments));
      }
    };

    ws.onclose = () => {
      if (fallback) clearTimeout(fallback);
      if (announceTimer === fallback) announceTimer = null;
      if (socket === ws) socket = null;
      clearKeep();
      scheduleRetry();
    };
  };

  const scheduleRetry = () => {
    if (stopped) return;
    const delay = Math.min(RETRY_MAX_MS, 1000 * 2 ** attempt);
    attempt += 1;
    retryTimer = setTimeout(connect, delay);
  };

  connect();

  return () => {
    stopped = true;
    if (retryTimer) clearTimeout(retryTimer);
    if (announceTimer) clearTimeout(announceTimer);
    clearKeep();
    const ws = socket;
    socket = null;
    ws?.close();
  };
}

async function applyPlaystate(command: string, seekPositionTicks?: number): Promise<void> {
  const position = playback.snapshot().position;
  if (command === 'Pause' || command === 'Stop') {
    await playback.pause();
    return;
  }
  if (command === 'Unpause') {
    await playback.resume();
    return;
  }
  if (command === 'PlayPause') {
    await playback.togglePlay();
    return;
  }
  if (command === 'NextTrack') {
    await playback.userNext();
    return;
  }
  if (command === 'PreviousTrack') {
    await playback.previous();
    return;
  }
  if (command === 'Seek' && seekPositionTicks != null) {
    await playback.seek(ticksToSeconds(seekPositionTicks));
    return;
  }
  if (command === 'Rewind') {
    await playback.seek(Math.max(0, position - 10));
    return;
  }
  if (command === 'FastForward') {
    await playback.seek(position + 10);
  }
}

/** Volume and repeat from the device that is controlling this one. Ignored while we are the remote. */
async function applyGeneral(name: string, args: Record<string, string>): Promise<void> {
  if (isCasting()) return;
  if (name === 'SetVolume') {
    const level = Number(args.volume);
    if (!Number.isFinite(level)) return;
    const volume = Math.min(1, Math.max(0, level / 100));
    playback.setVolume(volume);
    useSettings.getState().setVolume(volume);
    return;
  }
  if (name === 'SetRepeatMode') {
    if (args.repeatMode === 'RepeatOne') playback.setRepeat('one');
    else if (args.repeatMode === 'RepeatAll') playback.setRepeat('all');
    else if (args.repeatMode === 'RepeatNone') playback.setRepeat('off');
  }
}
