import { create } from 'zustand';

import type { BaseItem, SessionInfo } from '@/api/types';
import { castControl } from '@/playback/cast';
import { castPlay } from '@/playback/cast-play';
import { canRepeat, canShuffle, isShuffled, repeatOf } from '@/playback/cast-state';
import { sessionDeviceLabel } from '@/playback/device-target';
import { playback, type PlaybackSnapshot, type PlayItemsOptions, type RepeatModeUi } from '@/playback/engine';
import type { PlaybackTone } from '@/playback/eq';
import { loadTargetSessions, playQueueRowOnTarget, sendQueueToSession } from '@/playback/handoff';
import { cycleRepeatMode } from '@/playback/remote';
import { useCast } from '@/store/cast';
import { useSettings } from '@/store/settings';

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
};

// Starting playback from this device's own controls takes it back from a remote controller.
// The remote receiver calls the engine directly, so its commands don't come through here.
function takeBack<T>(run: () => T): T {
  useSettings.getState().restoreRemoteVolume();
  return run();
}

export const usePlayer = create<PlayerState>(() => ({
  ...playback.snapshot(),
  // While casting, "play this" goes to the other device.
  playItems: (items, startIndex, options) => {
    const target = useCast.getState().target;
    return takeBack(() =>
      target ? castPlay.playItems(target, items, startIndex, options) : playback.playItems(items, startIndex, options),
    );
  },
  playItem: (item, options) => {
    const target = useCast.getState().target;
    return takeBack(() => (target ? castPlay.playItem(target, item, options) : playback.playItem(item, options)));
  },
  playMix: (item, options) => {
    const target = useCast.getState().target;
    return takeBack(() => (target ? castPlay.playMix(target, item, options) : playback.playMix(item, options)));
  },
  playCollection: (items, options) => {
    const target = useCast.getState().target;
    return takeBack(() =>
      target ? castPlay.playCollection(target, items, options) : playback.playCollection(items, options),
    );
  },
  playItemInContext: (item, context, options) => {
    const target = useCast.getState().target;
    return takeBack(() =>
      target
        ? castPlay.playItemInContext(target, item, context, options)
        : playback.playItemInContext(item, context, options),
    );
  },
  playNext: (item) => {
    const target = useCast.getState().target;
    return target ? castPlay.add(target, item, 'next') : playback.playNext(item);
  },
  enqueue: (item) => {
    const target = useCast.getState().target;
    if (target) void castPlay.add(target, item, 'last');
    else playback.enqueue(item);
  },
  // While another device plays, transport from any surface controls it instead of starting audio here.
  togglePlay: (): Promise<void> => {
    if (useCast.getState().target) return castControl.togglePlay();
    // Pausing is not taking playback back.
    return usePlayer.getState().playing ? playback.togglePlay() : takeBack(() => playback.togglePlay());
  },
  next: () => (useCast.getState().target ? castControl.next() : takeBack(() => playback.next())),
  previous: () => (useCast.getState().target ? castControl.previous() : takeBack(() => playback.previous())),
  skipTo: (index) => (useCast.getState().target ? playQueueRowOnTarget(index) : takeBack(() => playback.skipTo(index))),
  userNext: () => takeBack(() => playback.userNext()),
  reloadCurrent: () => playback.reloadCurrent(),
  seek: (seconds) => playback.seek(seconds),
  // A device that can't be told to shuffle is left alone rather than only flipping the flag here.
  toggleShuffle: () => {
    const { target, remote } = useCast.getState();
    if (!target) return playback.toggleShuffle();
    return canShuffle(remote) ? castControl.setShuffle(!isShuffled(remote)) : Promise.resolve();
  },
  cycleRepeat: () => {
    const { target, remote } = useCast.getState();
    if (!target) return playback.cycleRepeat();
    if (canRepeat(remote)) void castControl.setRepeat(cycleRepeatMode(repeatOf(remote)));
  },
  cyclePlaybackSpeed: () => playback.cyclePlaybackSpeed(),
  setVolume: (volume) => playback.setVolume(volume),
  setEq: (eq) => playback.setEq(eq),
  removeAt: (index) => playback.removeAt(index),
  move: (from, to) => playback.move(from, to),
  updateItem: (item) => playback.updateItem(item),
  targetSessions: () => loadTargetSessions(),
  playOnDevice: (target) => {
    const current = useCast.getState().target;
    // Already casting: what moves is what that device plays, not the queue held here.
    return takeBack(() =>
      current && target.id && current.id !== target.id
        ? castPlay.switchDevice(current, { id: target.id, label: sessionDeviceLabel(target), client: target.client })
        : sendQueueToSession(target),
    );
  },
}));

// Subscribe for the process lifetime. Do not tear this down on layout remount
// (React Strict Mode would otherwise leave the store frozen).
playback.subscribe((snapshot) => {
  usePlayer.setState(snapshot);
});

export function bindPlayerStore() {
  usePlayer.setState(playback.snapshot());
  return () => undefined;
}

export type { PlayItemsOptions, RepeatModeUi };
