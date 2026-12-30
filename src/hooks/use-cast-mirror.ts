import { useEffect, useState } from 'react';

import { castView, mirrorFromSession, type CastView } from '@/playback/cast-state';
import { useCast, type CastTarget } from '@/store/cast';
import { usePlayer } from '@/store/player';

/** The cast target's playback as this device should draw it, or null when audio plays here. */
export function useCastMirror(): (CastView & { target: CastTarget }) | null {
  const target = useCast((s) => s.target);
  const remote = useCast((s) => s.remote);
  const fetchedAt = useCast((s) => s.fetchedAt);
  const seekHold = useCast((s) => s.seekHold);
  const queue = usePlayer((s) => s.queue);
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
  return { ...view, target };
}
