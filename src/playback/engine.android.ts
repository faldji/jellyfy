import { AndroidPlaybackEngine } from '@/playback/engine-android';
import { liveNativePort } from '@/playback/native-port';

export const playback = new AndroidPlaybackEngine(liveNativePort());

export type { PlaybackSnapshot, PlayItemsOptions, RepeatModeUi } from '@/playback/engine-types';
export { emptySnapshot } from '@/playback/engine-types';
