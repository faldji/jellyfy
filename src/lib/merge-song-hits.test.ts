import { describe, expect, it } from 'vitest';

import { mergeSongHits } from './merge-song-hits';

const s = (id: string) => ({ id });

describe('mergeSongHits', () => {
  it('keeps artist songs when name paging returns a single title hit', () => {
    const out = mergeSongHits([], [s('a'), s('b'), s('c')], [s('x')]);
    expect(out.map((r) => r.id)).toEqual(['a', 'b', 'c', 'x']);
  });

  it('puts SR hits first and drops duplicates', () => {
    const out = mergeSongHits([s('b')], [s('a'), s('b')], [s('a'), s('x')]);
    expect(out.map((r) => r.id)).toEqual(['b', 'a', 'x']);
  });
});
