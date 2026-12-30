import { useEffect, useRef } from 'react';

import { createApi } from '@/api/jellyfin';
import { queryClient } from '@/api/query';
import { queryKeys } from '@/api/query-keys';
import { playback } from '@/playback/engine';
import { adoptRemoteIfIdle } from '@/playback/handoff';
import { initCastController } from '@/playback/cast';
import { startRemoteReceiver } from '@/playback/remote-receiver';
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

  const remoteEnabled = useSettings((s) => s.remoteControlEnabled);
  useEffect(() => {
    if (!session || !remoteEnabled) return;
    return startRemoteReceiver(session);
  }, [session, remoteEnabled]);

  useEffect(() => {
    if (!session || !remoteEnabled) return;
    return initCastController();
  }, [session, remoteEnabled]);

  useEffect(() => {
    if (!session) {
      playback.detach();
      if (hadSession.current) {
        void playback.reset();
        queryClient.clear();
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
    }
    identity.current = key;
    hadSession.current = true;
    let cancelled = false;
    (async () => {
      void useDownloads.getState().pruneMissing();
      try {
        await playback.attach(session);
      } catch {
        // The engine keeps the failure on the player. Library loading continues.
      }
      if (cancelled) return;
      if (useSettings.getState().remoteControlEnabled) {
        // Off the startup path: library loading must not wait on a session scan.
        void adoptRemoteIfIdle(session).catch(() => undefined);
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
    };
  }, [session]);

  return null;
}
