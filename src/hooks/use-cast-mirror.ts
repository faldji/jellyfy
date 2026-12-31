import { useEffect, useState } from 'react';

import type { BaseItem } from '@/api/types';
import { castView, isRemotePlaying, isShuffled, mirrorFromSession, repeatOf, type CastView } from '@/playback/cast-state';
import type { RepeatModeUi } from '@/playback/engine-types';
import { useCast, type CastTarget } from '@/store/cast';
import { usePlayer } from '@/store/player';

/** The cast target's playback as this device should draw it, or null when audio plays here. */
export function useCastMirror(): (CastView & { target: CastTarget; unreachable: boolean; queue: BaseItem[] }) | null {
  const target = useCast((s) => s.target);
  const remote = useCast((s) => s.remote);
  const fetchedAt = useCast((s) => s.fetchedAt);
  const seekHold = useCast((s) => s.seekHold);
  const sending = useCast((s) => s.sending);
  const unreachable = useCast((s) => s.unreachable);
  const remoteQueue = useCast((s) => s.queue);
  const localQueue = usePlayer((s) => s.queue);
  const queue = remoteQueue ?? localQueue;
  const current = usePlayer((s) => s.current);
  const localPosition = usePlayer((s) => (target ? s.position : 0));
  const [now, setNow] = useState(Date.now);
  const targetId = target?.id;

  useEffect(() => {
    if (!targetId) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [targetId]);

  if (!target) return null;
  const view = castView({
    mirror: mirrorFromSession(remote),
    connected: remote != null,
    fetchedAt,
    now,
    seekHold,
    local: { queue, current, position: localPosition },
  });
  return { ...view, pending: view.pending || sending, target, unreachable, queue };
}

/** Repeat mode of whichever device this one is showing. */
export function useTransportRepeat(): RepeatModeUi {
  const casting = useCast((s) => s.target !== null);
  const remoteRepeat = useCast((s) => repeatOf(s.remote));
  const repeat = usePlayer((s) => s.repeat);
  return casting ? remoteRepeat : repeat;
}

/** Shuffle on whichever device this one is showing. */
export function useTransportShuffle(): boolean {
  const casting = useCast((s) => s.target !== null);
  const remoteShuffle = useCast((s) => isShuffled(s.remote));
  const shuffle = usePlayer((s) => s.shuffle);
  return casting ? remoteShuffle : shuffle;
}

/** Whether music is playing on whichever device this one is showing. */
export function useTransportPlaying(): boolean {
  const casting = useCast((s) => s.target !== null);
  const remotePlaying = useCast((s) => isRemotePlaying(s.remote));
  const playing = usePlayer((s) => s.playing);
  return casting ? remotePlaying : playing;
}
