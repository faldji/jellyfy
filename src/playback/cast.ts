import { createApi } from '@/api/jellyfin';
import { secondsToTicks } from '@/lib/format';
import { CAST_MISSED_POLLS, nextMissCount } from '@/playback/cast-state';
import { SESSION_ACTIVE_SECONDS } from '@/playback/device-target';
import { playback } from '@/playback/engine';
import { adoptFromRemote } from '@/playback/handoff';
import { getSession } from '@/store/auth';
import { useCast } from '@/store/cast';
import { useToast } from '@/store/toast';

const POLL_MS = 2000;

async function fetchRemote(id: string) {
  const session = getSession();
  if (!session) return undefined;
  const list = await createApi(session).sessions({ activeWithinSeconds: SESSION_ACTIVE_SECONDS });
  return list.find((entry) => entry.id === id) ?? null;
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

  const tick = async () => {
    const target = useCast.getState().target;
    if (!target || busy) return;
    busy = true;
    try {
      const remote = await fetchRemote(target.id);
      if (useCast.getState().target?.id !== target.id) return;
      if (remote === undefined) return;
      misses = nextMissCount(remote !== null, misses);
      if (remote) useCast.getState().update(remote);
      else if (misses >= CAST_MISSED_POLLS) {
        useCast.getState().end();
        useToast.getState().show(`${target.label} disconnected`);
      }
    } catch {
      misses = nextMissCount(false, misses);
    } finally {
      busy = false;
    }
  };

  const unsubCast = useCast.subscribe((state, prev) => {
    playback.setCasting(Boolean(state.target));
    if (state.target && !prev.target) {
      misses = 0;
      stopTimer();
      void tick();
      timer = setInterval(() => void tick(), POLL_MS);
    } else if (!state.target) stopTimer();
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
    .then(() => fetchRemote(target.id))
    .then((remote) => {
      if (remote && useCast.getState().target?.id === target.id) useCast.getState().update(remote);
    })
    .catch(() => useToast.getState().show('Could not control that device.'));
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
  setMuted: (muted: boolean) => command((api, id) => api.sendGeneralCommand(id, muted ? 'Mute' : 'Unmute')),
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
    remote = await fetchRemote(target.id);
  } catch {
    // Fall through to ending the cast.
  }
  useCast.getState().end();
  if (remote?.nowPlayingItem) await adoptFromRemote(session, remote, true, target.queue, target.handoff);
}
