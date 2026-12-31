import { create } from 'zustand';

import type { BaseItem, SessionInfo } from '@/api/types';
import { secondsToTicks } from '@/lib/format';
import { extrapolatePosition, mirrorFromSession, type Hold } from '@/playback/cast-state';
import type { Handoff } from '@/playback/transfer';

export type CastTarget = { id: string; label: string; client?: string | null; queue?: string[]; handoff?: Handoff };

type CastState = {
  target: CastTarget | null;
  remote: SessionInfo | null;
  /** The last report that had a track, kept for taking back from a device that has gone idle. */
  heard: SessionInfo | null;
  fetchedAt: number;
  /** The device's queue in its own order, null until it reports one. */
  queue: BaseItem[] | null;
  setQueue: (queue: BaseItem[] | null) => void;
  seekHold: Hold | null;
  /** A chosen song or collection is on its way to the device. */
  sending: boolean;
  /** The device stopped answering. Casting stays on until "This device" is chosen. */
  unreachable: boolean;
  setSending: (sending: boolean) => void;
  markUnreachable: () => void;
  begin: (target: CastTarget) => void;
  /** Same device, new queue: what it reports stays. */
  setTarget: (target: CastTarget) => void;
  update: (remote: SessionInfo | null) => void;
  holdSeek: (seconds: number) => void;
  end: () => void;
};

/** Which other device this one is controlling. `target` is null when audio plays here. */
export const useCast = create<CastState>((set) => ({
  target: null,
  remote: null,
  heard: null,
  fetchedAt: 0,
  seekHold: null,
  sending: false,
  unreachable: false,
  queue: null,
  setQueue: (queue) => set({ queue }),
  setSending: (sending) => set({ sending }),
  // Freeze what was last heard: paused, at the position it had reached.
  markUnreachable: () =>
    set((state) => {
      const now = Date.now();
      const mirror = mirrorFromSession(state.remote);
      return {
        unreachable: true,
        sending: false,
        fetchedAt: now,
        remote: state.remote && {
          ...state.remote,
          playState: {
            ...state.remote.playState,
            isPaused: true,
            positionTicks: secondsToTicks(extrapolatePosition(mirror, state.fetchedAt, now)),
          },
        },
      };
    }),
  begin: (target) =>
    set({
      target,
      remote: null,
      heard: null,
      queue: null,
      fetchedAt: 0,
      seekHold: null,
      sending: false,
      unreachable: false,
    }),
  setTarget: (target) => set({ target, seekHold: null, heard: null }),
  update: (remote) =>
    set((state) => ({
      remote,
      heard: remote?.nowPlayingItem ? remote : state.heard,
      fetchedAt: Date.now(),
      unreachable: false,
    })),
  holdSeek: (seconds) =>
    set((state) => ({ seekHold: { value: seconds, at: Date.now(), itemId: state.remote?.nowPlayingItem?.id } })),
  end: () =>
    set({
      target: null,
      remote: null,
      heard: null,
      queue: null,
      fetchedAt: 0,
      seekHold: null,
      sending: false,
      unreachable: false,
    }),
}));
