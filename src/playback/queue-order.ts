/** Play-order math shared by the Android client. iOS keeps its own copy in the expo engine. */

export function identityOrder(length: number): number[] {
  return Array.from({ length }, (_, index) => index);
}

export function shuffleInPlace<T>(list: T[], random: () => number = Math.random): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

/** Track a new queue opens on: a random one for an explicit Shuffle, else the first. */
export function openingIndex(length: number, shuffle?: boolean, random: () => number = Math.random): number {
  return shuffle && length > 0 ? Math.floor(random() * length) : 0;
}

/** Current source index stays first. Every other index appears once. */
export function shuffledOrder(length: number, first: number, random: () => number = Math.random): number[] {
  if (length <= 0) return [];
  const start = Math.max(0, Math.min(first, length - 1));
  const rest = identityOrder(length).filter((index) => index !== start);
  return [start, ...shuffleInPlace(rest, random)];
}

export function movePlayhead(index: number, from: number, to: number): number {
  if (index === from) return to;
  if (from < index && to >= index) return index - 1;
  if (from > index && to <= index) return index + 1;
  return index;
}

/**
 * Index after removing one play-order slot.
 * Removing the current item lands on the next slot, or the new tail.
 */
export function indexAfterRemoval(index: number, removed: number, lengthBefore: number): number {
  if (lengthBefore <= 1) return -1;
  if (removed < index) return index - 1;
  if (removed > index) return index;
  return Math.min(removed, lengthBefore - 2);
}
