import { useEffect, useRef } from 'react';

import { createApi } from '@/api/jellyfin';
import { clearSrRecommendations } from '@/api/sr';
import { queryClient } from '@/api/query';
import { queryKeys } from '@/api/query-keys';
import { stopCast } from '@/playback/cast';
import { playback } from '@/playback/engine';
import { adoptRemoteIfIdle } from '@/playback/handoff';
import { startSessionControl } from '@/playback/session-socket';
import { bindPlayerStore } from '@/store/player';
import { useAuth } from '@/store/auth';
import { useDownloads } from '@/store/downloads';
import { useLibrary } from '@/store/library';
import { useRecents } from '@/store/recents';
import { useSettings } from '@/store/settings';

export function PlaybackHost() {
  const session = useAuth((s) => s.session);
  const hadSession = useRef(false);
  const identity = useRef<string | null>(null);

  useEffect(() => {
    const unbind = bindPlayerStore();
    return () => {
      unbind();
    };
  }, []);

  useEffect(() => {
    const push = () => {
      const tone = useSettings.getState();
      playback.setVolume(tone.volume);
      playback.setEq({ enabled: tone.eqEnabled, bands: tone.eqBands });
    };
    push();
    const unsub = useSettings.subscribe((state, prev) => {
      if (state.volume === prev.volume && state.eqEnabled === prev.eqEnabled && state.eqBands === prev.eqBands) return;
      playback.setVolume(state.volume);
      playback.setEq({ enabled: state.eqEnabled, bands: state.eqBands });
    });
    const unsubHydrate = useSettings.persist.onFinishHydration(push);
    return () => {
      unsub();
      unsubHydrate();
    };
  }, []);

  useEffect(() => {
    if (!session) {
      stopCast({ restore: false });
      playback.detach();
      if (hadSession.current) {
        void playback.reset();
        queryClient.clear();
        clearSrRecommendations();
      }
      hadSession.current = false;
      identity.current = null;
      useLibrary.getState().setMusicViewId(null);
      return;
    }

    const key = `${session.serverUrl}:${session.userId}`;
    useRecents.getState().adopt(key);
    if (identity.current && identity.current !== key) {
      queryClient.clear();
      clearSrRecommendations();
    }
    identity.current = key;
    hadSession.current = true;
    const stopControl = startSessionControl(session);
    let cancelled = false;
    (async () => {
      void useDownloads.getState().pruneMissing();
      try {
        await playback.attach(session);
      } catch {
        // The engine keeps the failure on the player. Library loading continues.
      }
      if (cancelled) return;
      try {
        await adoptRemoteIfIdle(session);
      } catch {
        // Handoff is best-effort; local persist / idle start still works.
      }
      try {
        const views = await queryClient.fetchQuery({
          queryKey: queryKeys.userViews.detail(session.userId),
          queryFn: () => createApi(session).userViews(),
          staleTime: 10 * 60_000,
        });
        const music = views.items?.find((view) => view.collectionType === 'music');
        if (!cancelled) {
          useLibrary.getState().setMusicViewId(music?.id ?? null);
        }
      } catch {
        if (!cancelled) useLibrary.getState().setMusicViewId(null);
      }
    })();

    return () => {
      cancelled = true;
      stopControl();
    };
  }, [session]);

  return null;
}
