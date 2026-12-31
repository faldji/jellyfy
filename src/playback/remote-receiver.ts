import { Platform } from 'react-native';

import { createApi, type Session } from '@/api/jellyfin';
import { ticksToSeconds } from '@/lib/format';
import { loadTracks } from '@/playback/handoff';
import { playback } from '@/playback/engine';
import { handoffMatches, HANDOFF_TTL_MS, takeoverPlan, withRefs, type Handoff } from '@/playback/transfer';
import {
  capabilitiesQuery,
  parseRemoteMessage,
  reconnectDelayMs,
  socketUrl,
  type RemoteCommand,
} from '@/playback/remote-commands';
import { useSettings } from '@/store/settings';
import { useWebShell } from '@/store/web-shell';

let volumeBeforeMute = 1;

/** `null` toggles. */
function applyMute(muted: boolean | null) {
  if (Platform.OS === 'web') {
    const shell = useWebShell.getState();
    if (muted !== shell.muted) shell.toggleMute();
    return;
  }
  const { volume, setRemoteVolume } = useSettings.getState();
  const silent = volume <= 0.001;
  if (muted === silent) return;
  if (silent) setRemoteVolume(volumeBeforeMute);
  else {
    volumeBeforeMute = volume;
    setRemoteVolume(0);
  }
}

/** Context for the Play command that follows. */
let pending: { handoff: Handoff; at: number } | null = null;

async function run(session: Session, cmd: RemoteCommand) {
  switch (cmd.kind) {
    case 'handoff':
      pending = { handoff: cmd.handoff, at: Date.now() };
      return;
    case 'play': {
      const sent =
        pending && Date.now() - pending.at < HANDOFF_TTL_MS && handoffMatches(pending.handoff, cmd.itemIds[cmd.startIndex])
          ? pending.handoff
          : null;
      pending = null;
      const tracks = await loadTracks(session, cmd.itemIds);
      if (!tracks.length) return;
      if (cmd.mode === 'next') {
        for (const track of [...tracks].reverse()) await playback.playNext(track);
      } else if (cmd.mode === 'last') {
        tracks.forEach((track) => playback.enqueue(track));
      } else {
        const wanted = cmd.itemIds[cmd.startIndex]?.replace(/-/g, '').toLowerCase();
        const found = tracks.findIndex((t) => t.id.replace(/-/g, '').toLowerCase() === wanted);
        const local = playback.snapshot();
        // Read before releasing, which forgets that this track was reported.
        const takeover = takeoverPlan({
          handoff: sent,
          localId: local.current?.id,
          localPlaying: local.playing,
          localStarted: playback.handoffState().started,
        });
        if (takeover.release) playback.releaseForCast();
        await playback.playItems(sent ? withRefs(tracks, sent.refs) : tracks, found >= 0 ? found : 0, {
          keepOrder: !sent?.reorder,
          shuffle: sent?.shuffle ?? false,
          repeat: sent?.repeat,
          startPosition: ticksToSeconds(cmd.startPositionTicks),
          contextId: sent?.contextId ?? undefined,
          continueWithSr: sent?.continueWithSr,
          transfer: sent?.srSessionId
            ? { srSessionId: sent.srSessionId, startedItemId: takeover.started ? tracks[Math.max(0, found)]?.id : undefined }
            : undefined,
        });
      }
      return;
    }
    case 'pause':
      return playback.pause();
    case 'unpause':
      return playback.resume();
    case 'toggle':
      return playback.togglePlay();
    case 'stop':
      // Sent when another device takes the listen over, so no SR pause is reported here.
      playback.releaseForCast();
      // Only after the audio has stopped, so restoring the level is not heard.
      return useSettings.getState().restoreRemoteVolume();
    case 'next':
      return playback.next();
    case 'previous':
      return playback.previous();
    case 'seek':
      return playback.seek(ticksToSeconds(cmd.positionTicks));
    case 'volume':
      if (Platform.OS === 'web') useWebShell.getState().setVolumeLevel(cmd.volume);
      else useSettings.getState().setRemoteVolume(cmd.volume);
      return;
    case 'mute':
      return applyMute(cmd.muted);
    case 'shuffle':
      return playback.setShuffle(cmd.enabled);
    case 'repeat':
      return playback.setRepeat(cmd.mode);
    default:
      return;
  }
}

/**
 * Registers this client as remote-controllable and listens on the Jellyfin socket.
 * Returns a stop function. Nothing is opened unless the caller starts it.
 */
export function startRemoteReceiver(session: Session): () => void {
  let stopped = false;
  let socket: WebSocket | null = null;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | null = null;
  let keepAlive: ReturnType<typeof setInterval> | null = null;

  const register = () =>
    createApi(session)
      .postCapabilities(capabilitiesQuery())
      .catch(() => undefined);

  const connect = () => {
    if (stopped) return;
    try {
      socket = new WebSocket(socketUrl(session.serverUrl, session.accessToken, session.deviceId));
    } catch {
      schedule();
      return;
    }
    socket.onopen = () => {
      attempt = 0;
      void register();
    };
    socket.onmessage = (event) => {
      let raw: unknown = event.data;
      const cmd = parseRemoteMessage(raw);
      if (!cmd) return;
      if (cmd.kind === 'keepAliveRequest') {
        if (keepAlive) clearInterval(keepAlive);
        keepAlive = setInterval(
          () => socket?.readyState === 1 && socket.send(JSON.stringify({ MessageType: 'KeepAlive' })),
          Math.max(5, cmd.seconds / 2) * 1000,
        );
        return;
      }
      void run(session, cmd).catch(() => undefined);
    };
    socket.onclose = () => {
      if (keepAlive) clearInterval(keepAlive);
      keepAlive = null;
      schedule();
    };
    socket.onerror = () => {
      try {
        socket?.close();
      } catch {
        // onclose handles the retry.
      }
    };
  };

  const schedule = () => {
    if (stopped || retry) return;
    retry = setTimeout(() => {
      retry = null;
      attempt += 1;
      connect();
    }, reconnectDelayMs(attempt));
  };

  connect();
  // Jellyfin only stamps activity on REST calls; without this an idle receiver drops out of device pickers.
  const heartbeat = setInterval(() => void register(), 45_000);
  return () => {
    stopped = true;
    clearInterval(heartbeat);
    if (retry) clearTimeout(retry);
    if (keepAlive) clearInterval(keepAlive);
    try {
      socket?.close();
    } catch {
      // Already closed.
    }
  };
}
