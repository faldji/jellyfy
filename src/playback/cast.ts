import { createApi } from '@/api/jellyfin';
import type { BaseItem, SessionInfo } from '@/api/types';
import { translate } from '@/i18n';
import { secondsToTicks } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { CAST_MISSED_POLLS, jellyfinRepeat, nextMissCount } from '@/playback/cast-state';
import { saveCast, savedCast } from '@/playback/cast-resume';
import { SESSION_ACTIVE_SECONDS } from '@/playback/device-target';
import { playback } from '@/playback/engine';
import type { RepeatModeUi } from '@/playback/engine-types';
import { adoptFromRemote, loadTracks, queueIds } from '@/playback/handoff';
import { stillSameQueue } from '@/playback/transfer';
import { getSession } from '@/store/auth';
import { useCast, type CastTarget } from '@/store/cast';
import { useToast } from '@/store/toast';

const POLL_MS = 2000;

/** The target's session, or null when it is gone or no longer takes commands. */
export async function fetchTarget(id: string) {
  const session = getSession();
  if (!session) return undefined;
  const list = await createApi(session).sessions({ activeWithinSeconds: SESSION_ACTIVE_SECONDS });
  return list.find((entry) => entry.id === id && entry.supportsRemoteControl !== false) ?? null;
}

let queueKeySeen = '';

/** Keep the queue shown here in the device's order: it shuffles and extends on its own. */
async function mirrorQueue(remote: SessionInfo | null): Promise<void> {
  const ids = (remote?.nowPlayingQueue ?? []).map((entry) => entry.id).filter((id): id is string => Boolean(id));
  const key = ids.join();
  if (key === queueKeySeen) return;
  queueKeySeen = key;
  const session = getSession();
  if (!ids.length || !session) return useCast.getState().setQueue(null);
  const known = [...playback.snapshot().queue, ...(useCast.getState().queue ?? [])];
  const find = (list: BaseItem[], id: string) => list.find((item) => sameId(item.id, id));
  try {
    const missing = ids.filter((id) => !find(known, id));
    const loaded = missing.length ? await loadTracks(session, missing) : [];
    if (key !== queueKeySeen) return;
    const items = ids.map((id) => find(known, id) ?? find(loaded, id)).filter((item): item is BaseItem => Boolean(item));
    useCast.getState().setQueue(items.length ? items : null);
  } catch {
    // Ask again on the next report.
    queueKeySeen = '';
  }
}

/** Poll the cast target while one is set. Local audio starting ends casting and stops the remote. */
export function initCastController(): () => void {
  let timer: ReturnType<typeof setInterval> | null = null;
  let misses = 0;
  let busy = false;

  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  // Ending the cast here would make the next tap play on this device without being asked.
  const lost = (label: string) => {
    if (misses < CAST_MISSED_POLLS || useCast.getState().unreachable) return;
    useCast.getState().markUnreachable();
    useToast.getState().show(translate('errors.lostDevice', { device: label }));
  };

  // Take up a cast that a page reload forgot, only if the device still plays what it was given.
  // Nothing is sent to it.
  const resume = async (saved: CastTarget) => {
    const remote = await fetchTarget(saved.id).catch(() => undefined);
    if (remote === undefined || useCast.getState().target) return;
    const theirs =
      remote?.nowPlayingItem && !playback.snapshot().playing && stillSameQueue(queueIds(remote), saved.queue);
    if (!theirs) return saveCast(getSession(), null);
    useCast.getState().begin(saved);
    useCast.getState().update(remote);
    playback.releaseForCast();
  };

  const tick = async () => {
    const target = useCast.getState().target;
    if (!target || busy) return;
    busy = true;
    try {
      const remote = await fetchTarget(target.id);
      if (useCast.getState().target?.id !== target.id) return;
      if (remote === undefined) return;
      misses = nextMissCount(remote !== null, misses);
      if (remote) useCast.getState().update(remote);
      else lost(target.label);
    } catch {
      misses = nextMissCount(false, misses);
      if (useCast.getState().target?.id === target.id) lost(target.label);
    } finally {
      busy = false;
    }
  };

  const watch = () => {
    misses = 0;
    stopTimer();
    void tick();
    timer = setInterval(() => void tick(), POLL_MS);
  };

  const unsubCast = useCast.subscribe((state, prev) => {
    playback.setCasting(Boolean(state.target));
    if (state.target !== prev.target) saveCast(getSession(), state.target);
    if (state.remote !== prev.remote) {
      if (state.remote) void mirrorQueue(state.remote);
      else queueKeySeen = '';
    }
    if (state.target && state.target.id !== prev.target?.id) watch();
    else if (!state.target) stopTimer();
  });

  // Only a start counts: ticks still saying "playing" arrive after casting begins, before the pause lands.
  let wasPlaying = playback.snapshot().playing;
  const unsubPlayback = playback.subscribe((snap) => {
    const started = snap.playing && !wasPlaying;
    wasPlaying = snap.playing;
    const target = useCast.getState().target;
    if (!target || !started) return;
    useCast.getState().end();
    const session = getSession();
    if (session) void createApi(session).sendPlaystateCommand(target.id, 'Stop').catch(() => undefined);
  });

  playback.setCasting(Boolean(useCast.getState().target));
  const unsubKeys = playback.onCastKey((key) => {
    if (key === 'next') void castControl.next();
    else if (key === 'previous') void castControl.previous();
    else void castControl.togglePlay();
  });

  // A restart of the controller (new session object) keeps watching the current target.
  if (useCast.getState().target) watch();
  else {
    const saved = savedCast(getSession());
    if (saved) void resume(saved);
  }

  return () => {
    stopTimer();
    unsubCast();
    unsubPlayback();
    unsubKeys();
  };
}

function command(run: (api: ReturnType<typeof createApi>, id: string) => Promise<unknown>) {
  const session = getSession();
  const target = useCast.getState().target;
  if (!session || !target) return Promise.resolve();
  return run(createApi(session), target.id)
    .then(() => fetchTarget(target.id))
    .then((remote) => {
      if (remote && useCast.getState().target?.id === target.id) useCast.getState().update(remote);
    })
    .catch(() => useToast.getState().show(translate('errors.controlDevice')));
}

/** Remote control of the cast target. Nothing is reported to SR from here. */
export const castControl = {
  togglePlay: () => {
    const paused = useCast.getState().remote?.playState?.isPaused !== false;
    return command((api, id) => api.sendPlaystateCommand(id, paused ? 'Unpause' : 'Pause'));
  },
  next: () => command((api, id) => api.sendPlaystateCommand(id, 'NextTrack')),
  previous: () => command((api, id) => api.sendPlaystateCommand(id, 'PreviousTrack')),
  seek: (seconds: number) => {
    useCast.getState().holdSeek(seconds);
    return command((api, id) => api.sendPlaystateCommand(id, 'Seek', { seekPositionTicks: secondsToTicks(seconds) }));
  },
  setVolume: (volume: number) =>
    command((api, id) =>
      api.sendGeneralCommand(id, 'SetVolume', { Volume: String(Math.round(Math.min(1, Math.max(0, volume)) * 100)) }),
    ),
  setShuffle: (enabled: boolean) =>
    command((api, id) => api.sendGeneralCommand(id, 'SetShuffleQueue', { ShuffleMode: enabled ? 'Shuffle' : 'Sorted' })),
  setRepeat: (mode: RepeatModeUi) =>
    command((api, id) => api.sendGeneralCommand(id, 'SetRepeatMode', { RepeatMode: jellyfinRepeat(mode) })),
  setMuted: (muted: boolean) => command((api, id) => api.sendGeneralCommand(id, muted ? 'Mute' : 'Unmute')),
  /** Ask a lost device again. */
  retry: async () => {
    const target = useCast.getState().target;
    if (!target) return;
    const remote = await fetchTarget(target.id).catch(() => null);
    if (useCast.getState().target?.id !== target.id) return;
    if (remote) useCast.getState().update(remote);
    else useToast.getState().show(translate('errors.stillUnreachable', { device: target.label }));
  },
  /** Stop the other device and go back to controlling this one. */
  stop: async () => {
    await command((api, id) => api.sendPlaystateCommand(id, 'Stop'));
    useCast.getState().end();
  },
};

/** "This device": take the remote queue and position back, stop the remote, and end casting. */
export async function returnToThisDevice(): Promise<void> {
  const session = getSession();
  const target = useCast.getState().target;
  if (!session || !target) return;
  let remote = null;
  try {
    remote = await fetchTarget(target.id);
  } catch {
    // Use what was last heard from it.
  }
  if (!remote && useCast.getState().unreachable) {
    remote = useCast.getState().remote;
    // It may only be cut off from us and still playing.
    void createApi(session).sendPlaystateCommand(target.id, 'Stop').catch(() => undefined);
  }
  const { heard } = useCast.getState();
  useCast.getState().end();
  if (remote?.nowPlayingItem) {
    await adoptFromRemote(session, remote, true, target.queue, target.handoff);
  } else if (heard) {
    // It has gone idle, so carry on paused from where it was last heard.
    const played = heard.playState?.isPaused === false;
    await adoptFromRemote(
      session,
      { ...heard, playState: { ...heard.playState, isPaused: true } },
      true,
      target.queue,
      target.handoff && { ...target.handoff, started: target.handoff.started || played },
    );
  }
}
