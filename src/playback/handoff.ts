import { createApi, type Session } from '@/api/jellyfin';
import { isSrEnabled, srClientSessionId } from '@/api/sr';
import type { BaseItem, SessionInfo } from '@/api/types';
import { APP_NAME } from '@/constants/app';
import { translate } from '@/i18n';
import { secondsToTicks, ticksToSeconds } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { isAudio } from '@/lib/media';
import { resolvePlayAllLimit } from '@/lib/play-all';
import { savedCast } from '@/playback/cast-resume';
import { isShuffled, jellyfinRepeat, repeatOf } from '@/playback/cast-state';
import {
  playRequestForQueue,
  SESSION_ACTIVE_SECONDS,
  sessionDeviceLabel,
  takeBackIds,
  windowAround,
  listTargetSessions,
} from '@/playback/device-target';
import { playback, type RepeatModeUi } from '@/playback/engine';
import { HANDOFF_ARGUMENT, refsOf, stillSameQueue, withRefs, type Handoff } from '@/playback/transfer';
import { getSession } from '@/store/auth';
import { useCast } from '@/store/cast';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const ID_CHUNK = 50;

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
  candidates.sort((a, b) => {
    const ta = Date.parse(a.lastPlaybackCheckIn || a.lastActivityDate || '') || 0;
    const tb = Date.parse(b.lastPlaybackCheckIn || b.lastActivityDate || '') || 0;
    return tb - ta;
  });
  return candidates[0] ?? null;
}

export function queueIds(remote: SessionInfo): string[] {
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
export async function adoptRemoteIfIdle(session: Session): Promise<boolean> {
  const snap = playback.snapshot();
  if (snap.current || snap.queue.length || snap.preparing) return false;
  // A reloaded page that was casting takes up the remote control instead.
  if (savedCast(session)) return false;

  let remote: SessionInfo | null = null;
  try {
    const sessions = await createApi(session).sessions({ activeWithinSeconds: SESSION_ACTIVE_SECONDS });
    remote = pickHandoffSession(sessions, { userId: session.userId, deviceId: session.deviceId });
  } catch {
    return false;
  }
  if (!remote) return false;
  return adoptFromRemote(session, remote, false);
}

/** Copy a remote session's queue and position here, then stop it. `force` skips the idle check. */
export async function adoptFromRemote(
  session: Session,
  remote: SessionInfo,
  force: boolean,
  sentIds?: string[],
  sent?: Handoff,
): Promise<boolean> {
  const listed = queueIds(remote);
  const nowId = remote.nowPlayingItem?.id;
  const allIds = takeBackIds(listed, sentIds, nowId);
  if (!allIds.length) return false;
  const current =
    allIds === listed ? startIndexOf(remote, allIds) : Math.max(0, allIds.findIndex((id) => sameId(id, nowId ?? '')));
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
  if (!force && (playback.snapshot().current || playback.snapshot().queue.length)) return false;

  const currentId = remote.nowPlayingItem?.id ?? window.ids[window.index];
  const found = tracks.findIndex((item) => sameId(item.id, currentId));
  const startIndex = found >= 0 ? found : 0;
  const duration = ticksToSeconds(tracks[startIndex]?.runTimeTicks);
  let position = ticksToSeconds(remote.playState?.positionTicks);
  if (duration > 0 && position > duration - 2) position = 0;

  const remotePlaying = remote.playState?.isPaused === false;
  // Context and SR session come back only if the other device still plays what was sent.
  const resumed = sent && stillSameQueue(listed.length ? listed : [currentId], sentIds) ? sent : null;
  const reported = resumed && (resumed.started || remotePlaying || !sameId(resumed.startItemId, currentId));
  await playback.playItems(resumed ? withRefs(tracks, resumed.refs) : tracks, startIndex, {
    shuffle: remote.playState?.playbackOrder === 'Shuffle',
    keepOrder: true,
    startPosition: position,
    paused: !remotePlaying,
    repeat: repeatOf(remote),
    contextId: resumed?.contextId ?? undefined,
    continueWithSr: resumed?.continueWithSr,
    transfer: resumed?.srSessionId
      ? { srSessionId: resumed.srSessionId, startedItemId: reported ? currentId : undefined }
      : undefined,
  });

  if (remote.id && remotePlaying) {
    try {
      await createApi(session).sendPlaystateCommand(remote.id, 'Stop');
    } catch {
      // Remote may not accept control; local queue is already ours.
    }
  }

  useToast.getState().show(translate('errors.continuingFrom', { device: sessionDeviceLabel(remote) }));
  return true;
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

/** Ask another client to play the current window, then pause here. The local queue stays. */
export async function sendQueueToSession(target: SessionInfo): Promise<void> {
  // Picking the device we already cast to would replace its queue with our stale copy.
  if (useCast.getState().target?.id === target.id) return;
  const session = getSession();
  const label = sessionDeviceLabel(target);
  const snap = playback.snapshot();
  const state = playback.handoffState();
  const query = playRequestForQueue(
    snap.queue.map((item) => item.id),
    snap.index,
    secondsToTicks(snap.position),
    resolvePlayAllLimit(useSettings.getState().playAllLimit),
  );
  if (!session || !target.id || !query) {
    useToast.getState().show(translate('errors.castFailed'));
    return;
  }
  const handoff = outgoingHandoff(snap.queue, query.itemIds, query.startIndex, state);
  try {
    await playOnTarget(session, target.id, target.client, query, handoff);
  } catch {
    useToast.getState().show(translate('errors.castFailed'));
    return;
  }
  playback.releaseForCast();
  useCast.getState().begin({ id: target.id, label, client: target.client, queue: query.itemIds, handoff });
  useToast.getState().show(translate('errors.playingOn', { device: label }));
}

function outgoingHandoff(
  queue: BaseItem[],
  ids: string[],
  startIndex: number,
  state: ReturnType<typeof playback.handoffState>,
): Handoff {
  const reporting = isSrEnabled();
  return {
    srSessionId: reporting ? srClientSessionId() : undefined,
    startItemId: ids[startIndex] ?? '',
    started: reporting && state.started,
    contextId: state.contextId,
    continueWithSr: state.continueWithSr,
    shuffle: playback.snapshot().shuffle,
    repeat: playback.snapshot().repeat,
    refs: refsOf(queue, ids),
  };
}

export async function playOnTarget(
  session: Session,
  targetId: string,
  client: string | null | undefined,
  query: NonNullable<ReturnType<typeof playRequestForQueue>>,
  handoff: Handoff,
) {
  const api = createApi(session);
  // Other clients may treat a string command as typed input, so only Jellyfy gets it.
  if (client === APP_NAME) {
    await api
      .sendGeneralCommand(targetId, 'SendString', { [HANDOFF_ARGUMENT]: JSON.stringify(handoff) })
      .catch(() => undefined);
  }
  await api.playOnSession(targetId, query);
  // Jellyfy takes repeat from the handoff; other clients have to be told.
  if (client !== APP_NAME && handoff.repeat) {
    await api
      .sendGeneralCommand(targetId, 'SetRepeatMode', { RepeatMode: jellyfinRepeat(handoff.repeat) })
      .catch(() => undefined);
  }
}

/** A queue row chosen while casting plays on the target and keeps casting. */
export async function playQueueRowOnTarget(index: number): Promise<void> {
  const session = getSession();
  const { target, remote } = useCast.getState();
  if (!session || !target) return;
  // The rows on screen are the device's queue once it has reported one.
  const queue = useCast.getState().queue ?? playback.snapshot().queue;
  const picked = queue[index];
  if (!picked || (remote?.nowPlayingItem && sameId(picked.id, remote.nowPlayingItem.id))) return;
  const query = playRequestForQueue(
    queue.map((item) => item.id),
    index,
    0,
    resolvePlayAllLimit(useSettings.getState().playAllLimit),
  );
  if (!query) return;
  const handoff = {
    ...outgoingHandoff(queue, query.itemIds, query.startIndex, playback.handoffState()),
    started: false,
    shuffle: isShuffled(remote),
    repeat: remote?.playState?.repeatMode ? repeatOf(remote) : playback.snapshot().repeat,
  };
  try {
    await playOnTarget(session, target.id, target.client, query, handoff);
  } catch {
    useToast.getState().show(translate('errors.castFailed'));
    return;
  }
  if (useCast.getState().target?.id === target.id) {
    useCast.getState().setTarget({ ...target, queue: query.itemIds, handoff });
  }
}
