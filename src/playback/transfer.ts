/**
 * Jellyfin's remote Play command carries only item ids. What else makes a transfer one
 * continuous listen travels in a command sent just before it, between Jellyfy clients.
 */
import type { BaseItem, SrRef } from '@/api/types';
import type { RepeatModeUi } from '@/playback/engine-types';

export const HANDOFF_ARGUMENT = 'JellyfyHandoff';
/** The command and the Play request arrive back to back. An older one belongs to another transfer. */
export const HANDOFF_TTL_MS = 30_000;

export type Handoff = {
  /** Set when the sender reports to SR; the receiver reports the same listen under it. */
  srSessionId?: string;
  startItemId: string;
  /** The sender already reported PLAY_START for the start item. */
  started: boolean;
  contextId: string | null;
  continueWithSr: boolean;
  /** The receiver shows the queue as shuffled, so it can be turned off there. */
  shuffle?: boolean;
  /** The ids arrive unshuffled and the receiver shuffles them, keeping the order to return to. */
  reorder?: boolean;
  /** Absent from older clients; the receiver then keeps its own. */
  repeat?: RepeatModeUi;
  /** Recommendation provenance by track id: request, position, time. */
  refs: Record<string, [string, number, number]>;
};

const key = (id: string) => id.replace(/-/g, '').toLowerCase();

export function refsOf(items: BaseItem[], ids: string[]): Handoff['refs'] {
  const wanted = new Set(ids.map(key));
  const refs: Handoff['refs'] = {};
  for (const item of items) {
    const ref = item.srRef;
    if (ref && wanted.has(key(item.id))) refs[key(item.id)] = [ref.requestId, ref.position, ref.at];
  }
  return refs;
}

export function withRefs(tracks: BaseItem[], refs: Handoff['refs']): BaseItem[] {
  return tracks.map((item) => {
    const found = refs[key(item.id)];
    if (!found) return item;
    const srRef: SrRef = { requestId: found[0], position: found[1], at: found[2] };
    return { ...item, srRef };
  });
}

export function parseHandoff(raw: unknown): Handoff | null {
  let data: Partial<Handoff> | null = null;
  try {
    data = typeof raw === 'string' ? (JSON.parse(raw) as Partial<Handoff>) : null;
  } catch {
    return null;
  }
  if (!data || typeof data.startItemId !== 'string') return null;
  return {
    srSessionId: typeof data.srSessionId === 'string' && data.srSessionId ? data.srSessionId : undefined,
    startItemId: data.startItemId,
    started: data.started === true,
    contextId: typeof data.contextId === 'string' ? data.contextId : null,
    continueWithSr: data.continueWithSr === true,
    shuffle: data.shuffle === true,
    reorder: data.reorder === true,
    repeat: data.repeat === 'off' || data.repeat === 'all' || data.repeat === 'one' ? data.repeat : undefined,
    refs: data.refs && typeof data.refs === 'object' ? data.refs : {},
  };
}

export function handoffMatches(handoff: Handoff, startItemId: string | undefined): boolean {
  return Boolean(startItemId) && key(handoff.startItemId) === key(startItemId as string);
}

/**
 * How a device takes over a Play while holding a track of its own. A paused track, or the
 * very track being transferred in, is let go quietly: the listener skipped neither.
 */
export function takeoverPlan(input: {
  handoff: Handoff | null;
  localId: string | undefined;
  localPlaying: boolean;
  localStarted: boolean;
}): { release: boolean; started: boolean } {
  const { handoff, localId, localPlaying, localStarted } = input;
  const sameTrack = Boolean(handoff && localId) && handoffMatches(handoff as Handoff, localId);
  return {
    release: !localPlaying || sameTrack,
    started: Boolean(handoff?.started) || (sameTrack && localStarted),
  };
}

/**
 * On take-back the other device's queue is still the one that was sent (it may have grown).
 * A different queue means something else was started there.
 */
export function stillSameQueue(remoteIds: string[], sentIds: string[] | undefined): boolean {
  if (!sentIds?.length || !remoteIds.length) return false;
  const sent = new Set(sentIds.map(key));
  const shared = remoteIds.filter((id) => sent.has(key(id))).length;
  return shared * 2 >= Math.min(sentIds.length, remoteIds.length);
}
