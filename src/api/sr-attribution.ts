/**
 * Recommendation provenance travels on the item that was recommended, so only a play
 * started from that recommendation is reported against it.
 */

import type { BaseItem, SrRef } from '@/api/types';

/** Long enough for a full radio queue, short enough that an old restored queue stops counting. */
export const SR_REF_TTL_MS = 24 * 60 * 60 * 1000;

// Not `normId` from lib/ids: that module loads expo-crypto, which unit tests cannot.
const trackKey = (trackId: string) => trackId.replace(/-/g, '').toLowerCase();

/** Hydrated items in recommendation order, each tagged with its request and position. */
export function orderRecommended(
  payload: { requestId: string; recommendations: { trackId: string }[] },
  items: BaseItem[],
  at: number,
): BaseItem[] {
  const byId = new Map(items.map((item) => [trackKey(item.id), item]));
  return payload.recommendations.flatMap(({ trackId }, position) => {
    const item = byId.get(trackKey(trackId));
    return item ? [{ ...item, srRef: { requestId: payload.requestId, position, at } }] : [];
  });
}

export function recommendationRef(item: { srRef?: SrRef }, now: number): { requestId: string; position: number } | undefined {
  const ref = item.srRef;
  if (!ref || now - ref.at > SR_REF_TTL_MS) return undefined;
  return { requestId: ref.requestId, position: ref.position };
}

/** Positions not yet reported as on screen, grouped by request; marks them as reported. */
export function takeNewDisplays(items: { srRef?: SrRef }[], reported: Set<string>, now: number): Map<string, number[]> {
  const grouped = new Map<string, number[]>();
  for (const item of items) {
    const ref = recommendationRef(item, now);
    if (!ref) continue;
    const key = `${ref.requestId}:${ref.position}`;
    if (reported.has(key)) continue;
    reported.add(key);
    grouped.set(ref.requestId, [...(grouped.get(ref.requestId) ?? []), ref.position]);
  }
  return grouped;
}
