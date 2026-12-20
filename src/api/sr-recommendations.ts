/** Recommendation ids kept across a process restart. The SR session id is not kept. */

export const SR_RECOMMENDATION_TTL_MS = 30 * 60 * 1000;

export type SrStoredRef = {
  requestId: string;
  position: number;
  /** Epoch milliseconds when this recommendation was received. */
  at: number;
};

export type SrRecommendationMemory = {
  userId: string;
  refs: Record<string, SrStoredRef>;
};

function trackKey(trackId: string): string {
  return trackId.replace(/-/g, '').toLowerCase();
}

function pruneRefs(refs: Record<string, SrStoredRef>, now: number): Record<string, SrStoredRef> {
  const next: Record<string, SrStoredRef> = {};
  for (const [key, ref] of Object.entries(refs)) {
    if (now - ref.at <= SR_RECOMMENDATION_TTL_MS) next[key] = ref;
  }
  return next;
}

export function parseRecommendationMemory(raw: string | null): SrRecommendationMemory | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SrRecommendationMemory>;
    if (!parsed || typeof parsed.userId !== 'string' || !parsed.refs || typeof parsed.refs !== 'object') return null;
    const refs: Record<string, SrStoredRef> = {};
    for (const [key, value] of Object.entries(parsed.refs)) {
      if (!value || typeof value.requestId !== 'string' || typeof value.position !== 'number' || typeof value.at !== 'number') {
        continue;
      }
      const id = trackKey(key);
      if (id) refs[id] = { requestId: value.requestId, position: value.position, at: value.at };
    }
    return { userId: parsed.userId, refs };
  } catch {
    return null;
  }
}

export function rememberTrackRecommendation(
  memory: SrRecommendationMemory | null,
  userId: string,
  trackId: string,
  requestId: string,
  position: number,
  at: number,
): SrRecommendationMemory {
  const key = trackKey(trackId);
  const base = memory && memory.userId === userId ? memory : { userId, refs: {} };
  if (!key) return { userId, refs: pruneRefs(base.refs, at) };
  return {
    userId,
    refs: {
      ...pruneRefs(base.refs, at),
      [key]: { requestId, position, at },
    },
  };
}

/** Stored refs fill gaps. Refs already in memory win, so a load cannot clobber a newer response. */
export function mergeRecommendationMemory(
  stored: SrRecommendationMemory | null,
  current: SrRecommendationMemory | null,
  now: number,
): SrRecommendationMemory | null {
  if (!stored) return current ? { userId: current.userId, refs: pruneRefs(current.refs, now) } : null;
  if (!current) return { userId: stored.userId, refs: pruneRefs(stored.refs, now) };
  if (stored.userId !== current.userId) return { userId: current.userId, refs: pruneRefs(current.refs, now) };
  return {
    userId: current.userId,
    refs: { ...pruneRefs(stored.refs, now), ...pruneRefs(current.refs, now) },
  };
}

export function serializeRecommendationMemory(memory: SrRecommendationMemory): string {
  return JSON.stringify(memory);
}

export function recommendationForTrack(
  memory: SrRecommendationMemory | null,
  userId: string,
  trackId: string,
  now: number,
): { requestId: string; position: number } | undefined {
  if (!memory || memory.userId !== userId) return undefined;
  const ref = memory.refs[trackKey(trackId)];
  if (!ref || now - ref.at > SR_RECOMMENDATION_TTL_MS) return undefined;
  return { requestId: ref.requestId, position: ref.position };
}
