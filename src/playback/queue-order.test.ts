import { describe, expect, it } from 'vitest';

import { identityOrder, indexAfterRemoval, movePlayhead, openingIndex, shuffledOrder } from '@/playback/queue-order';

describe('queue order', () => {
  it('keeps the current source index first and uses every other index once', () => {
    const order = shuffledOrder(5, 2, () => 0);
    expect(order[0]).toBe(2);
    expect(order).toHaveLength(5);
    expect(new Set(order)).toEqual(new Set([0, 1, 2, 3, 4]));
  });

  it('opens an explicit shuffle on a random track and anything else on the first', () => {
    expect(openingIndex(10, true, () => 0.55)).toBe(5);
    expect(openingIndex(10, true, () => 0.999)).toBe(9);
    expect(openingIndex(10, undefined, () => 0.55)).toBe(0);
    expect(openingIndex(0, true, () => 0.55)).toBe(0);
  });

  it('returns an empty permutation for an empty queue', () => {
    expect(shuffledOrder(0, 0)).toEqual([]);
    expect(identityOrder(0)).toEqual([]);
  });

  it('moves the playhead with the item that was dragged', () => {
    expect(movePlayhead(0, 0, 3)).toBe(3);
    expect(movePlayhead(2, 0, 3)).toBe(1);
    expect(movePlayhead(1, 3, 0)).toBe(2);
    expect(movePlayhead(1, 3, 2)).toBe(1);
  });

  it('lands on the next row when the current item is removed', () => {
    expect(indexAfterRemoval(1, 1, 4)).toBe(1);
    expect(indexAfterRemoval(2, 0, 4)).toBe(1);
    expect(indexAfterRemoval(0, 0, 1)).toBe(-1);
  });
});
