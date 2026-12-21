import { create } from 'zustand';

import { columnAfterBand, type DeskBand, type DeskColumn } from '@/lib/web-shell';

type DeskState = {
  column: DeskColumn;
  fullscreen: boolean;
  band: DeskBand | null;
  syncBand: (band: DeskBand | null) => void;
  toggleColumn: (next: Exclude<DeskColumn, 'closed'>) => void;
  showQueue: () => void;
  openFullscreen: () => void;
  closeFullscreen: () => void;
  toggleFullscreen: () => void;
};

export const useDesk = create<DeskState>((set) => ({
  column: 'closed',
  fullscreen: false,
  band: null,
  syncBand: (band) =>
    set((state) => {
      if (state.band === band) return state;
      if (band == null) return { band, fullscreen: false };
      return { band, column: columnAfterBand(band, state.band, state.column) };
    }),
  toggleColumn: (next) => set((state) => ({ column: state.column === next ? 'closed' : next })),
  showQueue: () => set({ column: 'queue' }),
  openFullscreen: () => set((state) => ({ fullscreen: true, column: state.column === 'closed' ? 'queue' : state.column })),
  closeFullscreen: () => set({ fullscreen: false }),
  toggleFullscreen: () =>
    set((state) => ({
      fullscreen: !state.fullscreen,
      column: state.fullscreen || state.column !== 'closed' ? state.column : 'queue',
    })),
}));
