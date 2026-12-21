import { create } from 'zustand';

import type { BaseItem, SessionInfo } from '@/api/types';
import {
  bindCast,
  castCycleRepeat,
  castEnqueue,
  castMove,
  castNext,
  castPlayResolved,
  castPrevious,
  castReload,
  castRemove,
  castReplaceItem,
  castSeek,
  castSkip,
  castToggle,
  castToggleShuffle,
  controlHere,
  controlRemote,
  isCasting,
  useCast,
} from '@/playback/cast';
import { playback, type PlaybackSnapshot, type PlayItemsOptions, type RepeatModeUi } from '@/playback/engine';
import type { PlaybackTone } from '@/playback/eq';
import { loadTargetSessions } from '@/playback/handoff';

type PlayerState = PlaybackSnapshot & {
  playItems: (items: BaseItem[], startIndex?: number, options?: PlayItemsOptions) => Promise<void>;
  playItem: (item: BaseItem, options?: PlayItemsOptions) => Promise<void>;
  playMix: (item: BaseItem, options?: PlayItemsOptions) => Promise<void>;
  playCollection: (items: BaseItem[], options?: PlayItemsOptions) => Promise<void>;
  playItemInContext: (item: BaseItem, context: BaseItem[], options?: PlayItemsOptions) => Promise<void>;
  playNext: (item: BaseItem) => Promise<void>;
  enqueue: (item: BaseItem) => void;
  togglePlay: () => Promise<void>;
  next: () => Promise<void>;
  previous: () => Promise<void>;
  skipTo: (index: number) => Promise<void>;
  userNext: () => Promise<void>;
  reloadCurrent: () => Promise<void>;
  seek: (seconds: number) => Promise<void>;
  toggleShuffle: () => Promise<void>;
  cycleRepeat: () => void;
  cyclePlaybackSpeed: () => void;
  setVolume: (volume: number) => void;
  setEq: (eq: PlaybackTone) => void;
  removeAt: (index: number) => void;
  move: (from: number, to: number) => void;
  updateItem: (item: BaseItem) => void;
  targetSessions: () => Promise<SessionInfo[]>;
  playOnDevice: (target: SessionInfo) => Promise<void>;
  /** Pull playback back from the controlled device onto this one. */
  playHere: () => Promise<void>;
};

function quietly(options?: PlayItemsOptions): PlayItemsOptions {
  return { ...options, silent: true, paused: true };
}

function resolved(run: () => Promise<void>, options?: PlayItemsOptions): Promise<void> {
  return castPlayResolved(run, options?.paused !== true);
}

export const usePlayer = create<PlayerState>(() => ({
  ...playback.snapshot(),
  playItems: (items, startIndex, options) =>
    isCasting()
      ? resolved(() => playback.playItems(items, startIndex, quietly(options)), options)
      : playback.playItems(items, startIndex, options),
  playItem: (item, options) =>
    isCasting()
      ? resolved(() => playback.playItem(item, quietly(options)), options)
      : playback.playItem(item, options),
  playMix: (item, options) =>
    isCasting()
      ? resolved(() => playback.playMix(item, quietly(options)), options)
      : playback.playMix(item, options),
  playCollection: (items, options) =>
    isCasting()
      ? resolved(() => playback.playCollection(items, quietly(options)), options)
      : playback.playCollection(items, options),
  playItemInContext: (item, context, options) =>
    isCasting()
      ? resolved(() => playback.playItemInContext(item, context, quietly(options)), options)
      : playback.playItemInContext(item, context, options),
  playNext: (item) => (isCasting() ? castEnqueue(item, 'next') : playback.playNext(item)),
  enqueue: (item) => {
    if (isCasting()) {
      void castEnqueue(item, 'last');
      return;
    }
    playback.enqueue(item);
  },
  togglePlay: () => (isCasting() ? castToggle() : playback.togglePlay()),
  next: () => (isCasting() ? castNext() : playback.next()),
  previous: () => (isCasting() ? castPrevious() : playback.previous()),
  skipTo: (index) => (isCasting() ? castSkip(index) : playback.skipTo(index)),
  userNext: () => (isCasting() ? castNext() : playback.userNext()),
  reloadCurrent: () => (isCasting() ? castReload() : playback.reloadCurrent()),
  seek: (seconds) => (isCasting() ? castSeek(seconds) : playback.seek(seconds)),
  toggleShuffle: () => (isCasting() ? castToggleShuffle() : playback.toggleShuffle()),
  cycleRepeat: () => {
    if (isCasting()) {
      void castCycleRepeat();
      return;
    }
    playback.cycleRepeat();
  },
  cyclePlaybackSpeed: () => {
    if (isCasting()) return;
    playback.cyclePlaybackSpeed();
  },
  setVolume: (volume) => playback.setVolume(volume),
  setEq: (eq) => playback.setEq(eq),
  removeAt: (index) => {
    if (isCasting()) {
      void castRemove(index);
      return;
    }
    playback.removeAt(index);
  },
  move: (from, to) => {
    if (isCasting()) {
      void castMove(from, to);
      return;
    }
    playback.move(from, to);
  },
  updateItem: (item) => {
    playback.updateItem(item);
    castReplaceItem(item);
  },
  targetSessions: () => loadTargetSessions(),
  playOnDevice: (target) => controlRemote(target),
  playHere: () => controlHere(),
}));

// Subscribe for the process lifetime. Do not tear this down on layout remount
// (React Strict Mode would otherwise leave the store frozen).
playback.subscribe((snapshot) => {
  if (isCasting()) return;
  usePlayer.setState(snapshot);
});

bindCast((patch) => {
  usePlayer.setState(patch);
});

export function bindPlayerStore() {
  usePlayer.setState(playback.snapshot());
  return () => undefined;
}

export type { PlayItemsOptions, RepeatModeUi };
export { useCast };
