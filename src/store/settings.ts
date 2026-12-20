import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { StreamQuality } from '@/api/types';
import { DEFAULT_PLAY_ALL_LIMIT, type PlayAllLimit } from '@/lib/play-all';
import type { AccentId, ThemeId } from '@/theme/palettes';

type SettingsState = {
  quality: StreamQuality;
  themeId: ThemeId;
  accentId: AccentId;
  playAllLimit: PlayAllLimit;
  lastServerUrl: string;
  lastUsername: string;
  srEnabled: boolean;
  srBaseUrl: string;
  /** When on, Now playing can list other clients. Off skips that request. */
  remoteControlEnabled: boolean;
  setQuality: (quality: StreamQuality) => void;
  setThemeId: (themeId: ThemeId) => void;
  setAccentId: (accentId: AccentId) => void;
  setPlayAllLimit: (playAllLimit: PlayAllLimit) => void;
  rememberLogin: (serverUrl: string, username: string) => void;
  setSrEnabled: (srEnabled: boolean) => void;
  setSrBaseUrl: (srBaseUrl: string) => void;
  setRemoteControlEnabled: (remoteControlEnabled: boolean) => void;
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      quality: 'original',
      themeId: 'system',
      accentId: 'theme',
      playAllLimit: DEFAULT_PLAY_ALL_LIMIT,
      lastServerUrl: '',
      lastUsername: '',
      srEnabled: false,
      srBaseUrl: '',
      remoteControlEnabled: false,
      setQuality: (quality) => set({ quality }),
      setThemeId: (themeId) => set({ themeId }),
      setAccentId: (accentId) => set({ accentId }),
      setPlayAllLimit: (playAllLimit) => set({ playAllLimit }),
      rememberLogin: (serverUrl, username) => set({ lastServerUrl: serverUrl, lastUsername: username }),
      setSrEnabled: (srEnabled) => set({ srEnabled }),
      setSrBaseUrl: (srBaseUrl) => set({ srBaseUrl }),
      setRemoteControlEnabled: (remoteControlEnabled) => set({ remoteControlEnabled }),
    }),
    {
      name: 'jellyfy.settings',
      version: 3,
      storage: createJSONStorage(() => AsyncStorage),
      migrate: (persisted, version) => {
        const saved = { ...((persisted ?? {}) as Partial<SettingsState>) };
        if (version < 2) {
          if (saved.quality === 'high') saved.quality = 'original';
          if (saved.themeId === 'dark') saved.themeId = 'system';
        }
        if (version < 3) saved.remoteControlEnabled = false;
        return saved;
      },
      partialize: (state) => ({
        quality: state.quality,
        themeId: state.themeId,
        accentId: state.accentId,
        playAllLimit: state.playAllLimit,
        lastServerUrl: state.lastServerUrl,
        lastUsername: state.lastUsername,
        srEnabled: Boolean(state.srEnabled),
        srBaseUrl: state.srBaseUrl ?? '',
        remoteControlEnabled: Boolean(state.remoteControlEnabled),
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<SettingsState>;
        return {
          ...current,
          ...saved,
          srEnabled: Boolean(saved.srEnabled),
          srBaseUrl: typeof saved.srBaseUrl === 'string' ? saved.srBaseUrl : current.srBaseUrl,
          remoteControlEnabled: Boolean(saved.remoteControlEnabled),
          setSrEnabled: current.setSrEnabled,
          setSrBaseUrl: current.setSrBaseUrl,
          setRemoteControlEnabled: current.setRemoteControlEnabled,
          rememberLogin: current.rememberLogin,
        };
      },
    }
  )
);
