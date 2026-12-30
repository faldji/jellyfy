import { create } from 'zustand';

import type { SessionInfo } from '@/api/types';
import type { Hold } from '@/playback/cast-state';
import type { Handoff } from '@/playback/transfer';

export type CastTarget = { id: string; label: string; client?: string | null; queue?: string[]; handoff?: Handoff };

type CastState = {
  target: CastTarget | null;
  remote: SessionInfo | null;
  fetchedAt: number;
  seekHold: Hold | null;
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
  fetchedAt: 0,
  seekHold: null,
  begin: (target) => set({ target, remote: null, fetchedAt: 0, seekHold: null }),
  setTarget: (target) => set({ target, seekHold: null }),
  update: (remote) => set({ remote, fetchedAt: Date.now() }),
  holdSeek: (seconds) =>
    set((state) => ({ seekHold: { value: seconds, at: Date.now(), itemId: state.remote?.nowPlayingItem?.id } })),
  end: () => set({ target: null, remote: null, fetchedAt: 0, seekHold: null }),
}));
