import type { BaseItem } from '@/api/types';
import { isAudio } from '@/lib/media';

/** Caps how many tracks a Play / Shuffle on a collection will queue. */
export const PLAY_ALL_LIMITS = [
  { key: 50, hint: 'settings.playAll.50' },
  { key: 100, hint: 'settings.playAll.100' },
  { key: 200, hint: 'settings.playAll.200' },
  { key: 500, hint: 'settings.playAll.500' },
  { key: 0, hint: 'settings.playAll.0' },
] as const;

export type PlayAllLimit = (typeof PLAY_ALL_LIMITS)[number]['key'];

export const DEFAULT_PLAY_ALL_LIMIT: PlayAllLimit = 100;

const HARD_CAP = 2000;

export function resolvePlayAllLimit(limit?: number | null): number {
  const n = typeof limit === 'number' ? limit : DEFAULT_PLAY_ALL_LIMIT;
  if (!n || n < 0) return HARD_CAP;
  return Math.min(HARD_CAP, Math.floor(n));
}

function shuffleList<T>(list: T[]): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function takePlayAll(items: BaseItem[], limit?: number | null, shuffle = false): BaseItem[] {
  const audio = items.filter(isAudio);
  const pool = shuffle ? shuffleList(audio) : audio;
  return pool.slice(0, resolvePlayAllLimit(limit));
}
