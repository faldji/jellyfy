import { create } from 'zustand';

import { createApi } from '@/api/jellyfin';
import type { BaseItem, PlayCommand, SessionInfo } from '@/api/types';
import { secondsToTicks, ticksToSeconds } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { setCastGate, type CastAction } from '@/playback/cast-gate';
import { castQueueFromSession, repeatArgument, shuffledAround, type CastQueue } from '@/playback/cast-view';
import { playRequestForQueue, sessionDeviceLabel } from '@/playback/device-target';
import { playback } from '@/playback/engine';
import type { PlaybackSnapshot } from '@/playback/engine-types';
import { loadTracks } from '@/playback/handoff';
import { cycleRepeatMode } from '@/playback/remote';
import { getSession } from '@/store/auth';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const POLL_MS = 3000;
const TICK_MS = 1000;
const FAILED = 'Could not play on that device.';

type Publish = (patch: Partial<PlaybackSnapshot>) => void;

export const useCast = create<{ sessionId: string | null; name: string | null }>(() => ({
  sessionId: null,
  name: null,
}));

let publish: Publish = () => undefined;
let target: SessionInfo | null = null;
let queue: CastQueue | null = null;
let canonical: BaseItem[] | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let tickTimer: ReturnType<typeof setInterval> | null = null;
let generation = 0;
let misses = 0;
let unavailable = new Set<string>();
let volumeUnsub: (() => void) | null = null;

export function bindCast(next: Publish) {
  publish = next;
  setCastGate({
    active: isCasting,
    handle: (action, seconds) => {
      void handleGate(action, seconds);
    },
  });
  volumeUnsub?.();
  volumeUnsub = useSettings.subscribe((state, prev) => {
    if (state.volume === prev.volume || !isCasting()) return;
    void castVolume(state.volume);
  });
}

export function isCasting(): boolean {
  return target != null;
}

export function castDeviceName(): string | null {
  return target ? sessionDeviceLabel(target) : null;
}

/** Move the current queue onto this client and keep controlling it from here. */
export async function controlRemote(next: SessionInfo): Promise<void> {
  if (!next.id) {
    useToast.getState().show(FAILED);
    return;
  }
  if (target?.id === next.id) return;

  const previous = target;
  const local = playback.snapshot();
  const wasPlaying = queue?.playing ?? local.playing;
  const carried = queue ?? (local.queue.length && local.current ? queueFromSnapshot(local) : null);

  if (!target && local.playing) await playback.pause();

  const gen = begin(next);
  try {
    if (carried && carried.items.length) {
      queue = { ...carried, playing: wasPlaying };
      canonical = canonical ?? carried.items;
      publishQueue();
      await sendQueue(carried.items, carried.index, carried.position, wasPlaying);
    } else {
      await refresh(gen);
    }
    if (previous?.id && previous.id !== next.id) {
      void createApi(requireSession()).sendPlaystateCommand(previous.id, 'Stop').catch(() => undefined);
    }
    useToast.getState().show(`Playing on ${sessionDeviceLabel(next)}`);
  } catch {
    if (generation === gen) stopCast();
    useToast.getState().show(FAILED);
  }
}

/** Bring the remote queue back to this device and stop the other one. */
export async function controlHere(): Promise<void> {
  const remote = queue;
  const sessionId = target?.id;
  const playing = remote?.playing === true;
  stopCast({ restore: false });
  if (sessionId && playing) {
    const auth = getSession();
    if (auth) void createApi(auth).sendPlaystateCommand(sessionId, 'Stop').catch(() => undefined);
  }
  if (!remote?.items.length) return;
  await playback.playItems(remote.items, remote.index, {
    keepOrder: true,
    startPosition: remote.position,
    paused: !playing,
    shuffle: false,
    repeat: remote.repeat,
  });
}

/** Another device is already playing and this one has nothing. Follow it instead of taking over. */
export async function followRemote(next: SessionInfo): Promise<boolean> {
  if (!next.id || target) return false;
  const gen = begin(next);
  try {
    await refresh(gen);
    if (generation !== gen || !queue) {
      if (generation === gen) stopCast();
      return false;
    }
    useToast.getState().show(`Playing on ${sessionDeviceLabel(next)}`);
    return true;
  } catch {
    if (generation === gen) stopCast();
    return false;
  }
}

export function stopCast(options?: { restore?: boolean }) {
  const remote = options?.restore === false ? null : queue;
  generation += 1;
  misses = 0;
  target = null;
  queue = null;
  canonical = null;
  unavailable = new Set();
  if (pollTimer) clearInterval(pollTimer);
  if (tickTimer) clearInterval(tickTimer);
  pollTimer = null;
  tickTimer = null;
  useCast.setState({ sessionId: null, name: null });
  if (remote?.items.length) {
    void playback
      .playItems(remote.items, remote.index, {
        keepOrder: true,
        startPosition: remote.position,
        paused: true,
        silent: true,
        shuffle: remote.shuffle,
        repeat: remote.repeat,
      })
      .finally(() => {
        if (!isCasting()) publish(playback.snapshot());
      });
    return;
  }
  publish(playback.snapshot());
}

export async function castPlayResolved(run: () => Promise<void>, playing: boolean): Promise<void> {
  await run();
  if (!target) return;
  const snap = playback.snapshot();
  if (!snap.queue.length) return;
  queue = queueFromSnapshot(snap, playing);
  canonical = snap.queue;
  publishQueue();
  await sendQueue(queue.items, queue.index, queue.position, playing);
}

export async function castToggle(): Promise<void> {
  if (!queue || !target?.id) return;
  const next = !queue.playing;
  queue = { ...queue, playing: next };
  publishQueue();
  await command(next ? 'Unpause' : 'Pause');
}

export async function castSeek(seconds: number): Promise<void> {
  if (!queue || !target?.id) return;
  queue = { ...queue, position: Math.max(0, seconds) };
  publishQueue();
  await command('Seek', secondsToTicks(queue.position));
}

export async function castSkip(index: number): Promise<void> {
  if (!queue || index < 0 || index >= queue.items.length) return;
  queue = { ...queue, index, position: 0, playing: true };
  publishQueue();
  await sendQueue(queue.items, index, 0, true);
}

export async function castNext(): Promise<void> {
  await command('NextTrack');
  await refresh(generation);
}

export async function castPrevious(): Promise<void> {
  await command('PreviousTrack');
  await refresh(generation);
}

/** Pull the remote session again. Used when the player asks to reload the current item. */
export function castReload(): Promise<void> {
  return refresh(generation);
}

export async function castEnqueue(item: BaseItem, where: 'next' | 'last'): Promise<void> {
  if (!target?.id) return;
  if (!queue?.items.length) {
    await castPlayResolved(() => playback.playItems([item], 0, { silent: true, paused: true }), true);
    return;
  }
  const items = [...queue.items];
  const index = where === 'next' ? queue.index + 1 : items.length;
  items.splice(index, 0, item);
  queue = { ...queue, items };
  publishQueue();
  await playCommand(where === 'next' ? 'PlayNext' : 'PlayLast', [item.id]);
}

export async function castRemove(index: number): Promise<void> {
  if (!queue || index < 0 || index >= queue.items.length) return;
  const items = queue.items.filter((_, i) => i !== index);
  if (!items.length) {
    const sessionId = target?.id;
    queue = null;
    publishQueue();
    if (sessionId) await command('Stop');
    return;
  }
  let at = queue.index;
  if (index < at) at -= 1;
  if (index === queue.index) at = Math.min(at, items.length - 1);
  queue = { ...queue, items, index: at, position: index === queue.index ? 0 : queue.position };
  publishQueue();
  await sendQueue(items, queue.index, queue.position, queue.playing);
}

export async function castMove(from: number, to: number): Promise<void> {
  if (!queue || from === to || from < 0 || to < 0 || from >= queue.items.length || to >= queue.items.length) return;
  const items = [...queue.items];
  const [moved] = items.splice(from, 1);
  if (!moved) return;
  items.splice(to, 0, moved);
  let index = queue.index;
  if (from === index) index = to;
  else if (from < index && to >= index) index -= 1;
  else if (from > index && to <= index) index += 1;
  queue = { ...queue, items, index };
  publishQueue();
  await sendQueue(items, index, queue.position, queue.playing);
}

export function castReplaceItem(item: BaseItem) {
  if (!queue || !item.id) return;
  const items = queue.items.map((row) => (sameId(row.id, item.id) ? { ...row, ...item } : row));
  queue = { ...queue, items };
  publishQueue();
}

export async function castCycleRepeat(): Promise<void> {
  if (!queue || !target?.id) return;
  const repeat = cycleRepeatMode(queue.repeat);
  queue = { ...queue, repeat };
  publishQueue();
  await general('SetRepeatMode', { RepeatMode: repeatArgument(repeat) });
}

export async function castToggleShuffle(): Promise<void> {
  if (!queue) return;
  if (queue.shuffle && canonical?.length) {
    const index = Math.max(0, canonical.findIndex((item) => sameId(item.id, queue?.items[queue.index]?.id)));
    queue = { ...queue, items: canonical, index: index < 0 ? 0 : index, shuffle: false };
  } else {
    canonical = canonical ?? queue.items;
    const next = shuffledAround(queue.items, queue.index);
    queue = { ...queue, items: next.items, index: next.index, shuffle: true, position: 0 };
  }
  publishQueue();
  await sendQueue(queue.items, queue.index, queue.position, queue.playing);
}

function begin(next: SessionInfo): number {
  generation += 1;
  misses = 0;
  target = next;
  unavailable = new Set();
  useCast.setState({ sessionId: next.id ?? null, name: sessionDeviceLabel(next) });
  if (pollTimer) clearInterval(pollTimer);
  if (tickTimer) clearInterval(tickTimer);
  const gen = generation;
  pollTimer = setInterval(() => void refresh(gen), POLL_MS);
  tickTimer = setInterval(() => tick(gen), TICK_MS);
  return gen;
}

function tick(gen: number) {
  if (gen !== generation || !queue?.playing) return;
  const duration = ticksToSeconds(queue.items[queue.index]?.runTimeTicks);
  const position = duration > 0 ? Math.min(duration, queue.position + TICK_MS / 1000) : queue.position + TICK_MS / 1000;
  queue = { ...queue, position };
  publishQueue();
}

async function refresh(gen: number) {
  const auth = getSession();
  const sessionId = target?.id;
  if (!auth || !sessionId || gen !== generation) return;
  let sessions: SessionInfo[] = [];
  try {
    sessions = await createApi(auth).sessions({ activeWithinSeconds: 120 });
  } catch {
    return;
  }
  if (gen !== generation) return;
  const found = sessions.find((entry) => entry.id === sessionId);
  if (!found) {
    misses += 1;
    if (misses < 2) return;
    useToast.getState().show(`Lost ${sessionDeviceLabel(target ?? { deviceName: 'that device' })}`);
    stopCast();
    return;
  }
  misses = 0;
  const known = [...(queue?.items ?? []), ...(canonical ?? [])];
  const mapped = castQueueFromSession(found, known);
  if (!mapped) return;
  const missing = mapped.missingIds.filter((id) => !unavailable.has(id));
  if (missing.length) {
    try {
      const loaded = await loadTracks(auth, missing);
      if (gen !== generation) return;
      for (const id of missing) {
        if (!loaded.some((item) => sameId(item.id, id))) unavailable.add(id);
      }
      const again = castQueueFromSession(found, [...known, ...loaded]);
      if (again) {
        queue = again.queue;
        if (!canonical) canonical = again.queue.items;
        publishQueue();
      }
      return;
    } catch {
      // Show the titles we already have.
    }
  }
  queue = mapped.queue;
  if (!canonical) canonical = mapped.queue.items;
  publishQueue();
}

async function sendQueue(items: BaseItem[], index: number, position: number, playing: boolean) {
  const ids = items.map((item) => item.id);
  const request = playRequestForQueue(ids, index, secondsToTicks(position), ids.length);
  const sessionId = target?.id;
  const auth = requireSession();
  if (!request || !sessionId) throw new Error(FAILED);
  await createApi(auth).playOnSession(sessionId, request);
  if (!playing) await createApi(auth).sendPlaystateCommand(sessionId, 'Pause');
}

async function playCommand(playCommand: PlayCommand, itemIds: string[]) {
  const sessionId = target?.id;
  const auth = getSession();
  if (!sessionId || !auth || !itemIds.length) return;
  await createApi(auth).playOnSession(sessionId, {
    playCommand,
    itemIds,
    startIndex: 0,
    startPositionTicks: 0,
  });
}

async function command(name: 'Pause' | 'Unpause' | 'Stop' | 'NextTrack' | 'PreviousTrack' | 'Seek' | 'PlayPause', seekPositionTicks?: number) {
  const sessionId = target?.id;
  const auth = getSession();
  if (!sessionId || !auth) return;
  await createApi(auth).sendPlaystateCommand(sessionId, name, seekPositionTicks != null ? { seekPositionTicks } : undefined);
}

async function general(name: string, args: Record<string, string>) {
  const sessionId = target?.id;
  const auth = getSession();
  if (!sessionId || !auth) return;
  await createApi(auth).sendGeneralCommand(sessionId, name, args);
}

function handleGate(action: CastAction, seconds?: number) {
  if (action === 'toggle') void castToggle();
  else if (action === 'pause' && queue?.playing) void castToggle();
  else if (action === 'resume' && queue && !queue.playing) void castToggle();
  else if (action === 'next') void castNext();
  else if (action === 'previous') void castPrevious();
  else if (action === 'seek' && seconds != null) void castSeek(seconds);
}

function queueFromSnapshot(snap: PlaybackSnapshot, playing = snap.playing): CastQueue {
  return {
    items: snap.queue,
    index: Math.max(0, snap.index),
    position: snap.position,
    playing,
    repeat: snap.repeat,
    shuffle: snap.shuffle,
  };
}

function publishQueue() {
  if (!queue) {
    publish({
      queue: [],
      index: -1,
      current: null,
      playing: false,
      position: 0,
      duration: 0,
      preparing: false,
      error: null,
    });
    return;
  }
  const current = queue.items[queue.index] ?? null;
  publish({
    queue: queue.items,
    index: queue.index,
    current,
    playing: queue.playing,
    buffering: false,
    loaded: true,
    preparing: false,
    error: null,
    position: queue.position,
    duration: ticksToSeconds(current?.runTimeTicks),
    buffered: 0,
    bufferedStart: 0,
    shuffle: queue.shuffle,
    repeat: queue.repeat,
    playbackSpeed: 1,
  });
}

function requireSession() {
  const session = getSession();
  if (!session) throw new Error(FAILED);
  return session;
}

export async function castVolume(volume: number) {
  if (!target?.id) return;
  const level = Math.round(Math.min(1, Math.max(0, volume)) * 100);
  await general('SetVolume', { Volume: String(level) });
}
