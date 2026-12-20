import { describe, expect, it } from 'vitest';

import {
  EQ_FREQUENCIES,
  EQ_PRESETS,
  bandsForPreset,
  clampGain,
  clampVolume,
  eqCommandPayload,
  formatEqFrequency,
  formatGain,
  gainsForCenters,
  normalizeBands,
  playbackEqSupported,
  presetForBands,
} from '@/playback/eq';

describe('playback tone', () => {
  it('clamps volume to a percentage and gain to half-decibel steps', () => {
    expect(clampVolume(1.4)).toBe(1);
    expect(clampVolume(-0.2)).toBe(0);
    expect(clampVolume(Number.NaN)).toBe(1);
    expect(clampVolume(0.726)).toBe(0.73);
    expect(clampGain(12.4)).toBe(12);
    expect(clampGain(-12.2)).toBe(-12);
    expect(clampGain(1.24)).toBe(1);
    expect(clampGain(Number.NaN)).toBe(0);
  });

  it('keeps ten bands and names a matching preset', () => {
    expect(normalizeBands([1, 2])).toEqual([1, 2, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(normalizeBands('nope')).toEqual(bandsForPreset('flat'));
    expect(presetForBands(EQ_PRESETS.bass)).toBe('bass');
    expect(presetForBands([1, 0, 0, 0, 0, 0, 0, 0, 0, 0])).toBe('custom');
    expect(presetForBands(bandsForPreset('vocal'))).toBe('vocal');
  });

  it('maps each device center onto the nearest UI band', () => {
    const curve = [6, 0, 0, 0, 0, 0, 0, 0, 0, 4];
    expect(gainsForCenters(curve, [30, 1000, 14000])).toEqual([6, 0, 4]);
    expect(gainsForCenters(curve, [0, Number.NaN])).toEqual([0, 0]);
    expect(EQ_FREQUENCIES).toHaveLength(10);
  });

  it('sends the saved curve even when the effect is off', () => {
    expect(eqCommandPayload(false, EQ_PRESETS.rock)).toEqual({
      enabled: false,
      hz: [...EQ_FREQUENCIES],
      db: [...EQ_PRESETS.rock],
    });
  });

  it('formats labels and knows where EQ can run', () => {
    expect(formatEqFrequency(1000)).toBe('1k');
    expect(formatEqFrequency(62)).toBe('62');
    expect(formatGain(0)).toBe('0');
    expect(formatGain(3)).toBe('+3');
    expect(formatGain(-1.5)).toBe('-1.5');
    expect(playbackEqSupported('android')).toBe(true);
    expect(playbackEqSupported('web')).toBe(true);
    expect(playbackEqSupported('ios')).toBe(false);
  });
});
