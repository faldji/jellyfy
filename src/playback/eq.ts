/** Fixed graphic EQ. Device equalizers have fewer bands; each device band uses the nearest of these. */
export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_GAIN_MIN = -12;
export const EQ_GAIN_MAX = 12;

export const EQ_PRESET_IDS = ['flat', 'bass', 'treble', 'vocal', 'rock', 'classical', 'custom'] as const;

export type EqPresetId = (typeof EQ_PRESET_IDS)[number];

export type NamedEqPreset = Exclude<EqPresetId, 'custom'>;

/** Gains in dB, one per EQ_FREQUENCIES entry, from low to high. */
export const EQ_PRESETS: Record<NamedEqPreset, readonly number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [6, 5, 4, 2, 1, 0, 0, 0, 0, 0],
  treble: [0, 0, 0, 0, 0, 1, 2, 4, 5, 6],
  vocal: [-2, -1, 0, 1, 3, 4, 3, 1, 0, -1],
  rock: [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
  classical: [3, 2, 1, 0, 0, 0, 0, 1, 2, 3],
};

export const EQ_PRESET_LABELS: Record<EqPresetId, string> = {
  flat: 'Flat',
  bass: 'Bass',
  treble: 'Treble',
  vocal: 'Vocal',
  rock: 'Rock',
  classical: 'Classical',
  custom: 'Custom',
};

export type PlaybackTone = {
  enabled: boolean;
  bands: number[];
};

export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(1, Math.max(0, Math.round(value * 100) / 100));
}

export function clampGain(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(EQ_GAIN_MAX, Math.max(EQ_GAIN_MIN, value));
  return Math.round(clamped * 2) / 2;
}

export function flatBands(): number[] {
  return EQ_FREQUENCIES.map(() => 0);
}

export function normalizeBands(value: unknown): number[] {
  const source = Array.isArray(value) ? value : [];
  return EQ_FREQUENCIES.map((_, index) => clampGain(typeof source[index] === 'number' ? source[index] : 0));
}

export function isEqPreset(value: unknown): value is EqPresetId {
  return typeof value === 'string' && (EQ_PRESET_IDS as readonly string[]).includes(value);
}

export function bandsForPreset(preset: EqPresetId): number[] {
  if (preset === 'custom') return flatBands();
  return [...EQ_PRESETS[preset]];
}

export function presetForBands(bands: readonly number[]): EqPresetId {
  const next = normalizeBands(bands);
  const named = Object.keys(EQ_PRESETS) as NamedEqPreset[];
  for (const preset of named) {
    if (EQ_PRESETS[preset].every((gain, index) => gain === next[index])) return preset;
  }
  return 'custom';
}

export function formatEqFrequency(hz: number): string {
  if (!Number.isFinite(hz) || hz <= 0) return '';
  if (hz >= 1000) {
    const kilo = hz / 1000;
    return Number.isInteger(kilo) ? `${kilo}k` : `${kilo.toFixed(1)}k`;
  }
  return String(Math.round(hz));
}

export function formatGain(db: number): string {
  const gain = clampGain(db);
  if (gain === 0) return '0';
  const text = Number.isInteger(gain) ? String(gain) : gain.toFixed(1);
  return gain > 0 ? `+${text}` : text;
}

/** In-app EQ is applied on Android (audio effect) and web (biquad chain). iOS playback has volume only. */
export function playbackEqSupported(platform: string): boolean {
  return platform === 'android' || platform === 'web';
}

/**
 * Map the UI curve onto device center frequencies.
 * Distance is logarithmic so octave-spaced bands match the nearest center.
 */
export function gainsForCenters(bands: readonly number[], centerHz: readonly number[]): number[] {
  const gains = normalizeBands(bands);
  return centerHz.map((center) => {
    if (!Number.isFinite(center) || center <= 0) return 0;
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    const target = Math.log(center);
    for (let index = 0; index < EQ_FREQUENCIES.length; index += 1) {
      const distance = Math.abs(target - Math.log(EQ_FREQUENCIES[index]));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = index;
      }
    }
    return gains[best] ?? 0;
  });
}

export function eqCommandPayload(enabled: boolean, bands: readonly number[]) {
  return {
    enabled: Boolean(enabled),
    hz: [...EQ_FREQUENCIES],
    db: normalizeBands(bands),
  };
}
