import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { StreamQuality } from '@/api/types';
import { isLanguage, type LanguageSetting } from '@/i18n/languages';
import {
  bandsForPreset,
  clampVolume,
  flatBands,
  isEqPreset,
  normalizeBands,
  presetForBands,
  type EqPresetId,
} from '@/playback/eq';
import { DEFAULT_PLAY_ALL_LIMIT, type PlayAllLimit } from '@/lib/play-all';
import type { AccentId, ThemeId } from '@/theme/palettes';

type SettingsState = {
  quality: StreamQuality;
  language: LanguageSetting;
  themeId: ThemeId;
  accentId: AccentId;
  playAllLimit: PlayAllLimit;
  lastServerUrl: string;
  lastUsername: string;
  srEnabled: boolean;
  srBaseUrl: string;
  /** When on, Now playing can list other clients. Off skips that request. */
  remoteControlEnabled: boolean;
  /** In-app gain, 0–1. Phone buttons still change the system volume. */
  volume: number;
  /** The level to return to once a remote controller that changed it is done. */
  volumeBeforeRemote: number | null;
  eqEnabled: boolean;
  eqPreset: EqPresetId;
  /** Ten gains in dB, low to high. See EQ_FREQUENCIES. */
  eqBands: number[];
  setQuality: (quality: StreamQuality) => void;
  setThemeId: (themeId: ThemeId) => void;
  setLanguage: (language: LanguageSetting) => void;
  setAccentId: (accentId: AccentId) => void;
  setPlayAllLimit: (playAllLimit: PlayAllLimit) => void;
  rememberLogin: (serverUrl: string, username: string) => void;
  setSrEnabled: (srEnabled: boolean) => void;
  setSrBaseUrl: (srBaseUrl: string) => void;
  setRemoteControlEnabled: (remoteControlEnabled: boolean) => void;
  /** A change made on this device, which is kept. */
  setVolume: (volume: number) => void;
  setRemoteVolume: (volume: number) => void;
  restoreRemoteVolume: () => void;
  setEqEnabled: (eqEnabled: boolean) => void;
  setEqPreset: (eqPreset: EqPresetId) => void;
  setEqBands: (eqBands: number[]) => void;
};

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      quality: 'original',
      language: 'system',
      themeId: 'system',
      accentId: 'theme',
      playAllLimit: DEFAULT_PLAY_ALL_LIMIT,
      lastServerUrl: '',
      lastUsername: '',
      srEnabled: false,
      srBaseUrl: '',
      remoteControlEnabled: false,
      volume: 1,
      volumeBeforeRemote: null,
      eqEnabled: false,
      eqPreset: 'flat',
      eqBands: flatBands(),
      setQuality: (quality) => set({ quality }),
      setThemeId: (themeId) => set({ themeId }),
      setLanguage: (language) => set({ language }),
      setAccentId: (accentId) => set({ accentId }),
      setPlayAllLimit: (playAllLimit) => set({ playAllLimit }),
      rememberLogin: (serverUrl, username) => set({ lastServerUrl: serverUrl, lastUsername: username }),
      setSrEnabled: (srEnabled) => set({ srEnabled }),
      setSrBaseUrl: (srBaseUrl) => set({ srBaseUrl }),
      setRemoteControlEnabled: (remoteControlEnabled) => set({ remoteControlEnabled }),
      setVolume: (volume) => set({ volume: clampVolume(volume), volumeBeforeRemote: null }),
      setRemoteVolume: (volume) =>
        set((state) => ({ volume: clampVolume(volume), volumeBeforeRemote: state.volumeBeforeRemote ?? state.volume })),
      restoreRemoteVolume: () =>
        set((state) =>
          state.volumeBeforeRemote == null ? state : { volume: state.volumeBeforeRemote, volumeBeforeRemote: null },
        ),
      setEqEnabled: (eqEnabled) => set({ eqEnabled }),
      setEqPreset: (eqPreset) => {
        if (eqPreset === 'custom') return;
        set({ eqPreset, eqBands: bandsForPreset(eqPreset) });
      },
      setEqBands: (eqBands) => {
        const bands = normalizeBands(eqBands);
        set({ eqBands: bands, eqPreset: presetForBands(bands) });
      },
    }),
    {
      name: 'jellyfy.settings',
      version: 4,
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
        language: state.language,
        accentId: state.accentId,
        playAllLimit: state.playAllLimit,
        lastServerUrl: state.lastServerUrl,
        lastUsername: state.lastUsername,
        srEnabled: Boolean(state.srEnabled),
        srBaseUrl: state.srBaseUrl ?? '',
        remoteControlEnabled: Boolean(state.remoteControlEnabled),
        volume: clampVolume(state.volume),
        volumeBeforeRemote: state.volumeBeforeRemote,
        eqEnabled: Boolean(state.eqEnabled),
        eqPreset: state.eqPreset,
        eqBands: normalizeBands(state.eqBands),
      }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<SettingsState>;
        const eqBands = normalizeBands(saved.eqBands ?? current.eqBands);
        const eqPreset = isEqPreset(saved.eqPreset) ? saved.eqPreset : presetForBands(eqBands);
        const bands = eqPreset === 'custom' ? eqBands : bandsForPreset(eqPreset);
        return {
          ...current,
          ...saved,
          language: isLanguage(saved.language) ? saved.language : 'system',
          srEnabled: Boolean(saved.srEnabled),
          srBaseUrl: typeof saved.srBaseUrl === 'string' ? saved.srBaseUrl : current.srBaseUrl,
          remoteControlEnabled: Boolean(saved.remoteControlEnabled),
          // A restart ends any remote session, so a level it left behind is undone here.
          volume: clampVolume(saved.volumeBeforeRemote ?? saved.volume ?? current.volume),
          volumeBeforeRemote: null,
          eqEnabled: Boolean(saved.eqEnabled),
          eqPreset: presetForBands(bands),
          eqBands: bands,
          setSrEnabled: current.setSrEnabled,
          setSrBaseUrl: current.setSrBaseUrl,
          setRemoteControlEnabled: current.setRemoteControlEnabled,
          rememberLogin: current.rememberLogin,
          setVolume: current.setVolume,
          setRemoteVolume: current.setRemoteVolume,
          restoreRemoteVolume: current.restoreRemoteVolume,
          setEqEnabled: current.setEqEnabled,
          setEqPreset: current.setEqPreset,
          setEqBands: current.setEqBands,
        };
      },
    }
  )
);