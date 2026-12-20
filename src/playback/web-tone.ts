import type { AudioPlayer } from 'expo-audio';

import type { PlaybackTone } from '@/playback/eq';

/** Native playback sets player volume directly. The web file owns the audio graph. */
export function applyWebTone(_player: AudioPlayer, _volume: number, _eq: PlaybackTone) {}

export function resumeWebTone(): Promise<void> {
  return Promise.resolve();
}
