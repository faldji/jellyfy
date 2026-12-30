/**
 * "Play this" while another device plays: the song, album or radio goes to that device and casting
 * stays on. The queue here is replaced without playing, so nothing is heard or reported to SR.
 */
import { createApi } from '@/api/jellyfin';
import { isSrEnabled, srClientSessionId } from '@/api/sr';
import type { BaseItem } from '@/api/types';
import { APP_NAME } from '@/constants/app';
import { secondsToTicks } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { isAudio } from '@/lib/media';
import { resolvePlayAllLimit, takePlayAll } from '@/lib/play-all';
import { castControl, fetchTarget } from '@/playback/cast';
import { loadTracksForItem, loadTracksForMix } from '@/playback/catalog';
import { playRequestForQueue } from '@/playback/device-target';
import { playback, type PlayItemsOptions } from '@/playback/engine';
import { playOnTarget } from '@/playback/handoff';
import { shuffledOrder } from '@/playback/queue-order';
import { refsOf, type Handoff } from '@/playback/transfer';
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
const unreachable = (target: CastTarget) => `Can't reach ${target.label}. Choose This device to play here.`;

function begin(): number {
  useCast.getState().setSending(true);
  return ++generation;
}

const stale = (gen: number, target: CastTarget) => gen !== generation || useCast.getState().target?.id !== target.id;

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
    finish(gen, 'Could not load that music.');
    return;
  }
  if (stale(gen, target)) return finish(gen);
  await send(gen, target, tracks, 0, options);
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
  if (!session || !tracks.length) return finish(gen, 'Nothing to play');

  const snap = playback.snapshot();
  const shuffle = options.shuffle ?? snap.shuffle;
  let start = Math.max(0, Math.min(startIndex, tracks.length - 1));
  if (shuffle && !options.keepOrder) {
    tracks = shuffledOrder(tracks.length, start).map((index) => tracks[index] as BaseItem);
    start = 0;
  }
  const query = playRequestForQueue(
    tracks.map((item) => item.id),
    start,
    secondsToTicks(options.startPosition ?? 0),
    limit(),
  );
  if (!query) return finish(gen, 'Nothing to play');
  const startId = query.itemIds[query.startIndex] as string;
  const contextId = options.contextId ?? null;
  const continueWithSr = options.continueWithSr ?? isMix(contextId);
  const handoff: Handoff = {
    srSessionId: isSrEnabled() ? srClientSessionId() : undefined,
    startItemId: startId,
    started: false,
    contextId,
    continueWithSr,
    refs: refsOf(tracks, query.itemIds),
  };

  let playing = false;
  try {
    const remote = await fetchTarget(target.id);
    if (stale(gen, target)) return finish(gen);
    if (!remote) return finish(gen, unreachable(target));
    await playOnTarget(session, target.id, target.client, query, handoff);
    // The server accepts a Play for a device that has gone quiet, so wait for it to say so.
    for (let i = 0; i < CONFIRM_TRIES && !playing; i += 1) {
      await wait(CONFIRM_MS);
      if (stale(gen, target)) return finish(gen);
      const now = await fetchTarget(target.id).catch(() => null);
      playing = Boolean(now?.nowPlayingItem && sameId(now.nowPlayingItem.id, startId));
      if (playing && now && !stale(gen, target)) useCast.getState().update(now);
    }
  } catch {
    return finish(gen, unreachable(target));
  }
  if (stale(gen, target)) return finish(gen);
  if (!playing) return finish(gen, `${target.label} didn't start playing. Check that it is still open.`);

  useCast.getState().setTarget({ ...target, client: target.client ?? APP_NAME, queue: query.itemIds, handoff });
  try {
    await playback.playItems(tracks, start, {
      shuffle,
      keepOrder: true,
      startPosition: options.startPosition ?? 0,
      paused: true,
      repeat: options.repeat,
      contextId: contextId ?? undefined,
      continueWithSr,
    });
    // Loaded, never played: let go of it so that replacing it later reports nothing.
    playback.releaseForCast();
  } finally {
    finish(gen);
  }
}

/** The same calls as the player store, aimed at the cast target. */
export const castPlay = {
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
