/**
 * "Play this" while another device plays: the song, album or radio goes to that device and casting
 * stays on. The queue here is replaced without playing, so nothing is heard or reported to SR.
 */
import { createApi } from '@/api/jellyfin';
import { isSrEnabled, srClientSessionId } from '@/api/sr';
import type { BaseItem } from '@/api/types';
import { APP_NAME } from '@/constants/app';
import { translate } from '@/i18n';
import { secondsToTicks, ticksToSeconds } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { isAudio } from '@/lib/media';
import { resolvePlayAllLimit, takePlayAll } from '@/lib/play-all';
import { castControl, fetchTarget } from '@/playback/cast';
import { canShuffle, isShuffled, repeatOf } from '@/playback/cast-state';
import { loadTracksForItem, loadTracksForMix } from '@/playback/catalog';
import { playRequestForQueue, takeBackIds, windowAround } from '@/playback/device-target';
import { playback, type PlayItemsOptions } from '@/playback/engine';
import { loadTracks, playOnTarget, queueIds } from '@/playback/handoff';
import { openingIndex, shuffledOrder } from '@/playback/queue-order';
import { refsOf, stillSameQueue, type Handoff } from '@/playback/transfer';
import { getSession } from '@/store/auth';
import { useCast, type CastTarget } from '@/store/cast';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';

const CONFIRM_MS = 1000;
const CONFIRM_TRIES = 10;

/** A newer choice abandons the older one. */
let generation = 0;

const isMix = (contextId?: string | null) => Boolean(contextId && /^(radio|mix):/.test(contextId));
const limit = () => resolvePlayAllLimit(useSettings.getState().playAllLimit);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const unreachable = (target: CastTarget) => translate('errors.cantReachPlayHere', { device: target.label });

function begin(): number {
  useCast.getState().setSending(true);
  return ++generation;
}

const stale = (gen: number, target: CastTarget) => gen !== generation || useCast.getState().target?.id !== target.id;

/**
 * The server accepts a Play for a device that has gone quiet, so wait for it to say it plays.
 * Returns its session, or null when it never did or the choice was abandoned.
 */
async function confirmPlaying(id: string, startId: string, abandoned: () => boolean) {
  for (let i = 0; i < CONFIRM_TRIES; i += 1) {
    await wait(CONFIRM_MS);
    if (abandoned()) return null;
    const now = await fetchTarget(id).catch(() => null);
    if (now?.nowPlayingItem && sameId(now.nowPlayingItem.id, startId)) return now;
  }
  return null;
}

function finish(gen: number, message?: string) {
  if (gen !== generation) return;
  useCast.getState().setSending(false);
  if (message) useToast.getState().show(message);
}

/** Resolve tracks, then send them. */
async function resolveAndSend(
  target: CastTarget,
  load: () => Promise<BaseItem[]>,
  options: PlayItemsOptions,
): Promise<void> {
  const gen = begin();
  let tracks: BaseItem[];
  try {
    tracks = await load();
  } catch {
    finish(gen, translate('errors.loadMusic'));
    return;
  }
  if (stale(gen, target)) return finish(gen);
  await send(gen, target, tracks, openingIndex(tracks.length, options.shuffle), options);
}

async function send(
  gen: number,
  target: CastTarget,
  items: BaseItem[],
  startIndex: number,
  options: PlayItemsOptions,
): Promise<void> {
  const session = getSession();
  let tracks = items.filter(isAudio);
  if (!session || !tracks.length) return finish(gen, translate('errors.nothingToPlay'));

  let device;
  try {
    device = await fetchTarget(target.id);
  } catch {
    return finish(gen, unreachable(target));
  }
  if (stale(gen, target)) return finish(gen);
  if (!device) return finish(gen, unreachable(target));

  // Shuffle is the device's setting: it may have been changed there or from the cast bar.
  const shuffle = options.shuffle ?? (device.playState?.playbackOrder ? isShuffled(device) : playback.snapshot().shuffle);
  const repeat = options.repeat ?? (device.playState?.repeatMode ? repeatOf(device) : playback.snapshot().repeat);
  let start = Math.max(0, Math.min(startIndex, tracks.length - 1));
  let reorder = shuffle && !options.keepOrder;
  if (reorder && !(target.client === APP_NAME && canShuffle(device))) {
    tracks = shuffledOrder(tracks.length, start).map((index) => tracks[index] as BaseItem);
    start = 0;
    reorder = false;
  }
  const query = playRequestForQueue(
    tracks.map((item) => item.id),
    start,
    secondsToTicks(options.startPosition ?? 0),
    limit(),
  );
  if (!query) return finish(gen, translate('errors.nothingToPlay'));
  const startId = query.itemIds[query.startIndex] as string;
  const contextId = options.contextId ?? null;
  const continueWithSr = options.continueWithSr ?? isMix(contextId);
  const handoff: Handoff = {
    srSessionId: isSrEnabled() ? srClientSessionId() : undefined,
    startItemId: startId,
    started: false,
    contextId,
    continueWithSr,
    shuffle,
    repeat,
    reorder,
    refs: refsOf(tracks, query.itemIds),
  };

  let now = null;
  try {
    await playOnTarget(session, target.id, target.client, query, handoff);
    now = await confirmPlaying(target.id, startId, () => stale(gen, target));
  } catch {
    return finish(gen, unreachable(target));
  }
  if (stale(gen, target)) return finish(gen);
  if (!now) return finish(gen, translate('errors.didntStart', { device: target.label }));

  useCast.getState().update(now);
  useCast.getState().setTarget({ ...target, client: target.client ?? APP_NAME, queue: query.itemIds, handoff });
  try {
    await holdQueue(tracks, start, {
      shuffle,
      startPosition: options.startPosition ?? 0,
      repeat,
      contextId: contextId ?? undefined,
      continueWithSr,
    });
  } finally {
    finish(gen);
  }
}

/** Keep what the other device plays as the queue here, without playing it. */
async function holdQueue(tracks: BaseItem[], start: number, options: PlayItemsOptions) {
  await playback.playItems(tracks, start, { ...options, keepOrder: true, paused: true });
  // Loaded, never played: let go of it so that replacing it later reports nothing.
  playback.releaseForCast();
}

/** The queue here, in the order the items were given, with the other device's additions loaded. */
async function tracksFor(ids: string[], playing: BaseItem | null | undefined): Promise<BaseItem[]> {
  const local = [...playback.snapshot().queue, ...(playing ? [playing] : [])];
  const known = (id: string) => local.find((item) => sameId(item.id, id));
  const missing = ids.filter((id) => !known(id));
  const loaded = missing.length ? await loadTracks(getSession()!, missing) : [];
  return ids
    .map((id) => known(id) ?? loaded.find((item) => sameId(item.id, id)))
    .filter((item): item is BaseItem => Boolean(item) && isAudio(item));
}

/**
 * Move the cast to another device with what the current one is playing right now, under the
 * same SR session. The old device is stopped only once the new one plays.
 */
async function switchDevice(from: CastTarget, next: CastTarget): Promise<void> {
  const gen = begin();
  const abandoned = () => stale(gen, from);
  const session = getSession();
  if (!session) return finish(gen);
  const remote = (await fetchTarget(from.id).catch(() => null)) ?? useCast.getState().remote;
  if (abandoned()) return finish(gen);

  const snap = playback.snapshot();
  const playing = remote?.nowPlayingItem;
  const listed = remote ? queueIds(remote) : [];
  const nowId = playing?.id ?? snap.current?.id;
  const known = from.queue ?? snap.queue.map((item) => item.id);
  const all = listed.length ? takeBackIds(listed, from.queue, nowId) : known;
  if (!all.length || !nowId) return finish(gen, translate('errors.nothingToPlay'));
  const index = Math.max(0, all.findIndex((id) => sameId(id, nowId)));
  const window = windowAround(all, index, limit());

  let tracks: BaseItem[];
  try {
    tracks = await tracksFor(window.ids, playing);
  } catch {
    return finish(gen, translate('errors.loadMusic'));
  }
  const start = Math.max(0, tracks.findIndex((item) => sameId(item.id, nowId)));
  const position = ticksToSeconds(remote?.playState?.positionTicks);
  const query = playRequestForQueue(tracks.map((item) => item.id), start, secondsToTicks(position), limit());
  if (!query) return finish(gen, translate('errors.nothingToPlay'));
  const startId = query.itemIds[query.startIndex] as string;

  const shuffle = remote?.playState?.playbackOrder ? isShuffled(remote) : snap.shuffle;
  const repeat = remote?.playState?.repeatMode ? repeatOf(remote) : snap.repeat;
  // Context and SR session carry over only while the old device plays what it was given.
  const sent = from.handoff && (!listed.length || stillSameQueue(listed, from.queue)) ? from.handoff : null;
  const reporting = isSrEnabled();
  const held = playback.handoffState();
  const handoff: Handoff = {
    srSessionId: reporting ? (sent?.srSessionId ?? srClientSessionId()) : undefined,
    startItemId: startId,
    started:
      reporting &&
      Boolean(sent && (sent.started || remote?.playState?.isPaused === false || !sameId(sent.startItemId, startId))),
    contextId: sent ? sent.contextId : held.contextId,
    continueWithSr: sent ? sent.continueWithSr : held.continueWithSr,
    shuffle,
    repeat,
    refs: { ...sent?.refs, ...refsOf(tracks, query.itemIds) },
  };

  let now = null;
  try {
    const ready = await fetchTarget(next.id);
    if (abandoned()) return finish(gen);
    if (!ready) return finish(gen, translate('errors.cantReach', { device: next.label }));
    await playOnTarget(session, next.id, next.client, query, handoff);
    now = await confirmPlaying(next.id, startId, abandoned);
  } catch {
    return finish(gen, translate('errors.cantReach', { device: next.label }));
  }
  if (abandoned()) return finish(gen);
  if (!now) return finish(gen, translate('errors.didntStart', { device: next.label }));

  useCast.getState().begin({ ...next, queue: query.itemIds, handoff });
  useCast.getState().update(now);
  void createApi(session)
    .sendPlaystateCommand(from.id, 'Stop')
    .catch(() => undefined);
  try {
    await holdQueue(tracks, start, {
      shuffle,
      startPosition: position,
      repeat,
      contextId: handoff.contextId ?? undefined,
      continueWithSr: handoff.continueWithSr,
    });
  } finally {
    finish(gen, translate('errors.playingOn', { device: next.label }));
  }
}

/** Add to the other device's queue, and show it in the queue here. */
async function addToQueue(target: CastTarget, item: BaseItem, where: 'next' | 'last'): Promise<void> {
  const session = getSession();
  if (!session) return;
  try {
    if (!(await fetchTarget(target.id))) return useToast.getState().show(unreachable(target));
    await createApi(session).playOnSession(target.id, {
      playCommand: where === 'next' ? 'PlayNext' : 'PlayLast',
      itemIds: [item.id],
      startIndex: 0,
      startPositionTicks: 0,
    });
  } catch {
    return useToast.getState().show(unreachable(target));
  }
  const held = useCast.getState().target;
  if (held?.id !== target.id) return;
  const playingId = useCast.getState().remote?.nowPlayingItem?.id;
  playback.enqueue(item);
  if (where === 'next') {
    const { queue, index } = playback.snapshot();
    const found = playingId ? queue.findIndex((entry) => sameId(entry.id, playingId)) : -1;
    playback.move(queue.length - 1, (found >= 0 ? found : index) + 1);
  }
  if (held.queue) useCast.getState().setTarget({ ...held, queue: [...held.queue, item.id] });
}

/** The same calls as the player store, aimed at the cast target. */
export const castPlay = {
  switchDevice,

  add(target: CastTarget, item: BaseItem, where: 'next' | 'last') {
    const empty = !playback.snapshot().queue.length;
    if (!isAudio(item)) return empty ? castPlay.playItem(target, item) : Promise.resolve();
    return empty ? castPlay.playItems(target, [item]) : addToQueue(target, item, where);
  },

  playItems(target: CastTarget, items: BaseItem[], startIndex = 0, options: PlayItemsOptions = {}) {
    const chosen = items.filter(isAudio)[startIndex];
    const playingId = useCast.getState().remote?.nowPlayingItem?.id;
    const queued = playback.snapshot().queue;
    // Choosing the song already playing from the same list pauses or resumes, as it does locally.
    if (
      chosen &&
      playingId &&
      sameId(chosen.id, playingId) &&
      options.shuffle === undefined &&
      options.startPosition === undefined &&
      queued.length === items.length &&
      queued.every((entry, index) => entry.id === items[index]?.id)
    ) {
      return castControl.togglePlay();
    }
    return send(begin(), target, items, startIndex, options);
  },

  playItemInContext(target: CastTarget, item: BaseItem, context: BaseItem[], options?: PlayItemsOptions) {
    const tracks = context.filter(isAudio);
    const index = tracks.findIndex((entry) => entry.id === item.id);
    return castPlay.playItems(target, tracks.length ? tracks : [item], Math.max(0, index), options);
  },

  async playCollection(target: CastTarget, items: BaseItem[], options: PlayItemsOptions = {}) {
    const shuffle = options.shuffle ?? playback.snapshot().shuffle;
    const tracks = takePlayAll(items, useSettings.getState().playAllLimit, shuffle);
    if (tracks.length) return send(begin(), target, tracks, 0, options);
    if (options.seed && isMix(options.contextId)) return castPlay.playMix(target, options.seed, options);
    if (options.seed) return castPlay.playItem(target, options.seed, options);
  },

  playItem(target: CastTarget, item: BaseItem, options: PlayItemsOptions = {}) {
    const ctx = { ...options, contextId: options.contextId ?? item.id };
    const collection = item.type === 'MusicArtist' || item.type === 'MusicAlbum' || item.type === 'Playlist';
    if (isAudio(item) && !collection) return castPlay.playItems(target, [item], 0, ctx);
    return resolveAndSend(target, async () => loadTracksForItem(getSession()!, item, limit()), ctx);
  },

  playMix(target: CastTarget, item: BaseItem, options: PlayItemsOptions = {}) {
    const ctx = {
      ...options,
      contextId: options.contextId ?? `mix:${item.id}`,
      continueWithSr: options.continueWithSr ?? true,
    };
    return resolveAndSend(target, async () => loadTracksForMix(getSession()!, item, limit()), ctx);
  },
};
