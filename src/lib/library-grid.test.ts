import { describe, expect, it } from 'vitest';

import { LIBRARY_GRID_GAP, LIBRARY_GRID_PAD, libraryGrid } from '@/lib/library-grid';

function rowWidth(pageWidth: number, desk: boolean): number {
  const { cols, tile } = libraryGrid(pageWidth, desk);
  return LIBRARY_GRID_PAD + cols * tile + LIBRARY_GRID_GAP * (cols - 1);
}

describe('libraryGrid', () => {
  it('keeps the phone grid at three columns', () => {
    expect(libraryGrid(390, false)).toEqual({ cols: 3, tile: 111 });
    expect(rowWidth(390, false)).toBeLessThanOrEqual(390);
  });

  it('keeps a wide native layout at four columns', () => {
    expect(libraryGrid(1000, false).cols).toBe(4);
    expect(rowWidth(1000, false)).toBeLessThanOrEqual(1000);
  });

  it('fits desktop covers in the page without growing them to the window', () => {
    const page = 1040;
    const grid = libraryGrid(page, true);
    expect(grid.cols).toBe(6);
    expect(grid.tile).toBe(158);
    expect(rowWidth(page, true)).toBeLessThanOrEqual(page);
    expect(libraryGrid(680, true)).toEqual({ cols: 4, tile: 153 });
    expect(rowWidth(680, true)).toBeLessThanOrEqual(680);
  });
});
