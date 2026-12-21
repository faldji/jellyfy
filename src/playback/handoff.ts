import { createApi, type Session } from '@/api/jellyfin';
import type { BaseItem, RepeatMode, SessionInfo } from '@/api/types';
import { ticksToSeconds } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { isAudio } from '@/lib/media';
import { resolvePlayAllLimit } from '@/lib/play-all';
import {
  SESSION_ACTIVE_SECONDS,
  sessionActivityAt,
  sessionDeviceLabel,
  windowAround,
  listTargetSessions,
} from '@/playback/device-target';
import type { RemotePlay } from '@/playback/session-messages';
import { playback, type RepeatModeUi } from '@/playback/engine';
import { getSession } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const ID_CHUNK = 50;

function toRepeat(mode?: RepeatMode): RepeatModeUi {
  if (mode === 'RepeatOne') return 'one';
  if (mode === 'RepeatAll') return 'all';
  return 'off';
}

export function pickHandoffSession(
  sessions: SessionInfo[],
  local: { userId: string; deviceId: string }
): SessionInfo | null {
  const candidates = sessions.filter(
    (entry) =>
      sameId(entry.userId, local.userId) &&
      Boolean(entry.deviceId) &&
      !sameId(entry.deviceId, local.deviceId) &&
      isAudio(entry.nowPlayingItem)
  );
  if (!candidates.length) return null;
  candidates.sort((a, b) => sessionActivityAt(b) - sessionActivityAt(a));
  return candidates[0] ?? null;
}

function queueIds(remote: SessionInfo): string[] {
  const fromQueue = (remote.nowPlayingQueue ?? [])
    .map((entry) => entry.id)
    .filter((id): id is string => Boolean(id));
  if (fromQueue.length) return fromQueue;
  const current = remote.nowPlayingItem?.id;
  return current ? [current] : [];
}

function startIndexOf(remote: SessionInfo, ids: string[]): number {
  const playlistItemId = remote.playlistItemId;
  if (playlistItemId) {
    const fromPlaylist = (remote.nowPlayingQueue ?? []).findIndex(
      (entry) => entry.playlistItemId === playlistItemId
    );
    if (fromPlaylist >= 0) return fromPlaylist;
  }
  const currentId = remote.nowPlayingItem?.id;
  if (currentId) {
    const fromItem = ids.findIndex((id) => sameId(id, currentId));
    if (fromItem >= 0) return fromItem;
  }
  return 0;
}

export async function loadTracks(session: Session, ids: string[]): Promise<BaseItem[]> {
  if (!ids.length) return [];
  const api = createApi(session);
  const byId = new Map<string, BaseItem>();
  for (let i = 0; i < ids.length; i += ID_CHUNK) {
    const slice = ids.slice(i, i + ID_CHUNK);
    const result = await api.items({
      ids: slice,
      includeItemTypes: ['Audio'],
      mediaTypes: ['Audio'],
      limit: slice.length,
    });
    for (const item of result.items ?? []) {
      if (item.id) byId.set(item.id.replace(/-/g, '').toLowerCase(), item);
    }
  }
  return ids
    .map((id) => byId.get(id.replace(/-/g, '').toLowerCase()))
    .filter((item): item is BaseItem => Boolean(item) && isAudio(item));
}

/**
 * If this device has no local queue, copy another same-user audio session
 * (GET /Sessions) and stop the remote player. Jellyfin has no transfer API.
 */
async function whenSettingsReady() {
  if (useSettings.persist.hasHydrated()) return;
  await new Promise<void>((resolve) => {
    const unsub = useSettings.persist.onFinishHydration(() => {
      unsub();
      resolve();
    });
  });
}

export async function adoptRemoteIfIdle(session: Session): Promise<boolean> {
  await whenSettingsReady();
  const snap = playback.snapshot();
  if (snap.current || snap.queue.length || snap.preparing) return false;

  let remote: SessionInfo | null = null;
  try {
    const sessions = await createApi(session).sessions({ activeWithinSeconds: SESSION_ACTIVE_SECONDS });
    remote = pickHandoffSession(sessions, { userId: session.userId, deviceId: session.deviceId });
  } catch {
    return false;
  }
  if (!remote) return false;

  if (useSettings.getState().remoteControlEnabled) {
    const { followRemote } = await import('@/playback/cast');
    return followRemote(remote);
  }

  const allIds = queueIds(remote);
  if (!allIds.length) return false;
  const current = startIndexOf(remote, allIds);
  const cap = resolvePlayAllLimit(useSettings.getState().playAllLimit);
  const window = windowAround(allIds, current, cap);

  let tracks: BaseItem[] = [];
  try {
    tracks = await loadTracks(session, window.ids);
  } catch {
    return false;
  }
  const playing = remote.nowPlayingItem;
  if (playing && isAudio(playing) && !tracks.some((item) => item.id === playing.id)) {
    tracks = [playing, ...tracks];
  }
  if (!tracks.length) return false;
  if (playback.snapshot().current || playback.snapshot().queue.length) return false;

  const currentId = remote.nowPlayingItem?.id ?? window.ids[window.index];
  const found = tracks.findIndex((item) => sameId(item.id, currentId));
  const startIndex = found >= 0 ? found : 0;
  const duration = ticksToSeconds(tracks[startIndex]?.runTimeTicks);
  let position = ticksToSeconds(remote.playState?.positionTicks);
  if (duration > 0 && position > duration - 2) position = 0;

  const remotePlaying = remote.playState?.isPaused === false;
  await playback.playItems(tracks, startIndex, {
    shuffle: remote.playState?.playbackOrder === 'Shuffle',
    keepOrder: true,
    startPosition: position,
    paused: !remotePlaying,
    repeat: toRepeat(remote.playState?.repeatMode),
  });

  if (remote.id && remotePlaying) {
    try {
      await createApi(session).sendPlaystateCommand(remote.id, 'Stop');
    } catch {
      // Remote may not accept control; local queue is already ours.
    }
  }

  useToast.getState().show(`Continuing from ${sessionDeviceLabel(remote)}`);
  return true;
}

/** Play a queue another client sent over the session socket. */
export async function receiveRemotePlay(request: RemotePlay): Promise<void> {
  const session = getSession();
  if (!session || request.itemIds.length === 0) return;
  const tracks = await loadTracks(session, request.itemIds);
  if (!tracks.length) return;
  if (request.playCommand === 'PlayNext') {
    for (const item of tracks) await playback.playNext(item);
    return;
  }
  if (request.playCommand === 'PlayLast') {
    for (const item of tracks) playback.enqueue(item);
    return;
  }
  if (request.playCommand !== 'PlayNow') return;
  const start = Math.min(Math.max(0, request.startIndex), tracks.length - 1);
  const position = ticksToSeconds(request.startPositionTicks);
  await playback.playItems(tracks, start, {
    keepOrder: true,
    startPosition: position > 0 ? position : undefined,
    paused: false,
  });
}

/** One session list for the device sheet. Empty when signed out or the request fails. */
export async function loadTargetSessions(): Promise<SessionInfo[]> {
  const session = getSession();
  if (!session) return [];
  try {
    const sessions = await createApi(session).sessions({ activeWithinSeconds: SESSION_ACTIVE_SECONDS });
    return listTargetSessions(sessions ?? [], { userId: session.userId, deviceId: session.deviceId });
  } catch {
    return [];
  }
}
