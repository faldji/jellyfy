import { create } from 'zustand';

import type { SessionInfo } from '@/api/types';

export type CastTarget = { id: string; label: string; queue?: string[] };

type CastState = {
  target: CastTarget | null;
  remote: SessionInfo | null;
  fetchedAt: number;
  begin: (target: CastTarget) => void;
  update: (remote: SessionInfo | null) => void;
  end: () => void;
};

/** Which other device this one is controlling. `target` is null when audio plays here. */
export const useCast = create<CastState>((set) => ({
  target: null,
  remote: null,
  fetchedAt: 0,
  begin: (target) => set({ target, remote: null, fetchedAt: 0 }),
  update: (remote) => set({ remote, fetchedAt: Date.now() }),
  end: () => set({ target: null, remote: null, fetchedAt: 0 }),
}));
