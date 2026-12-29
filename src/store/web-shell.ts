import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 380;
export const SIDEBAR_DEFAULT = 248;
export const SIDEBAR_RAIL = 68;

type WebShellState = {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  queueOpen: boolean;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setQueueOpen: (open: boolean) => void;
  toggleQueue: () => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
};

/** Desktop web chrome state. Sidebar prefs persist; overlays do not. */
export const useWebShell = create<WebShellState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      sidebarWidth: SIDEBAR_DEFAULT,
      queueOpen: false,
      paletteOpen: false,
      shortcutsOpen: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarWidth: (width) =>
        set({ sidebarWidth: Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(width))) }),
      setQueueOpen: (queueOpen) => set({ queueOpen }),
      toggleQueue: () => set((s) => ({ queueOpen: !s.queueOpen })),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
    }),
    {
      name: 'jellyfy-web-shell',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed, sidebarWidth: s.sidebarWidth }),
    }
  )
);
