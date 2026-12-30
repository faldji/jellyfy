import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { enterBrowserFullscreen, exitBrowserFullscreen } from '@/lib/browser-fullscreen';
import { usePlayer } from '@/store/player';

export const SIDEBAR_MIN = 200;
export const SIDEBAR_MAX = 380;
export const SIDEBAR_DEFAULT = 248;
export const SIDEBAR_RAIL = 68;

export type NowPlayingPanel = 'queue' | 'lyrics';

type WebShellState = {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  volume: number;
  muted: boolean;
  queueOpen: boolean;
  lyricsOpen: boolean;
  nowPlayingOpen: boolean;
  nowPlayingFullscreen: boolean;
  nowPlayingPanel: NowPlayingPanel;
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  toggleSidebar: () => void;
  setSidebarWidth: (width: number) => void;
  setVolumeLevel: (volume: number) => void;
  toggleMute: () => void;
  applyVolume: () => void;
  setQueueOpen: (open: boolean) => void;
  toggleQueue: () => void;
  setLyricsOpen: (open: boolean) => void;
  toggleLyrics: () => void;
  setNowPlayingOpen: (open: boolean) => void;
  setNowPlayingFullscreen: (on: boolean) => void;
  toggleNowPlayingFullscreen: () => void;
  setNowPlayingPanel: (panel: NowPlayingPanel) => void;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
};

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Desktop web chrome state. Sidebar and volume prefs persist; overlays do not. */
export const useWebShell = create<WebShellState>()(
  persist(
    (set, get) => ({
      sidebarCollapsed: false,
      sidebarWidth: SIDEBAR_DEFAULT,
      volume: 1,
      muted: false,
      queueOpen: false,
      lyricsOpen: false,
      nowPlayingOpen: false,
      nowPlayingFullscreen: false,
      nowPlayingPanel: 'queue',
      paletteOpen: false,
      shortcutsOpen: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarWidth: (width) =>
        set({ sidebarWidth: Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Math.round(width))) }),
      setVolumeLevel: (volume) => {
        const next = clamp01(volume);
        set({ volume: next, muted: false });
        usePlayer.getState().setVolume(next);
      },
      toggleMute: () => {
        const muted = !get().muted;
        set({ muted });
        usePlayer.getState().setVolume(muted ? 0 : get().volume || 1);
      },
      applyVolume: () => {
        const { muted, volume } = get();
        usePlayer.getState().setVolume(muted ? 0 : volume);
      },
      setQueueOpen: (queueOpen) =>
        set({ queueOpen, ...(queueOpen ? { nowPlayingOpen: false, lyricsOpen: false } : {}) }),
      toggleQueue: () => get().setQueueOpen(!get().queueOpen),
      setLyricsOpen: (lyricsOpen) =>
        set({ lyricsOpen, ...(lyricsOpen ? { nowPlayingOpen: false, queueOpen: false } : {}) }),
      toggleLyrics: () => get().setLyricsOpen(!get().lyricsOpen),
      setNowPlayingOpen: (nowPlayingOpen) => {
        if (nowPlayingOpen) set({ nowPlayingOpen, queueOpen: false, lyricsOpen: false });
        else {
          set({ nowPlayingOpen, nowPlayingFullscreen: false });
          void exitBrowserFullscreen();
        }
      },
      setNowPlayingFullscreen: (nowPlayingFullscreen) => set({ nowPlayingFullscreen }),
      toggleNowPlayingFullscreen: () => {
        if (get().nowPlayingOpen && get().nowPlayingFullscreen) {
          set({ nowPlayingFullscreen: false });
          void exitBrowserFullscreen();
          return;
        }
        set({ nowPlayingOpen: true, nowPlayingFullscreen: true, queueOpen: false, lyricsOpen: false });
        // Without the Fullscreen API the overlay still covers the whole viewport.
        void enterBrowserFullscreen();
      },
      setNowPlayingPanel: (nowPlayingPanel) => set({ nowPlayingPanel }),
      setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
      setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
    }),
    {
      name: 'jellyfy-web-shell',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (s) => ({
        sidebarCollapsed: s.sidebarCollapsed,
        sidebarWidth: s.sidebarWidth,
        volume: s.volume,
        muted: s.muted,
        nowPlayingPanel: s.nowPlayingPanel,
      }),
    }
  )
);
