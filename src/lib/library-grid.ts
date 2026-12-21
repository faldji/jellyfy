import { spacing } from '@/constants/theme';

export const LIBRARY_GRID_GAP = 12;
export const LIBRARY_GRID_PAD = spacing.lg;

/** Desktop tiles stay near the home card size. Smaller than this adds no further column. */
const MIN_DESK_TILE = 148;
const MAX_DESK_COLUMNS = 10;

function tileFor(pageWidth: number, cols: number): number {
  const inner = pageWidth - LIBRARY_GRID_PAD * 2 - LIBRARY_GRID_GAP * (cols - 1);
  if (!Number.isFinite(inner) || cols < 1) return 0;
  return Math.max(0, Math.floor(inner / cols));
}

function deskColumns(pageWidth: number): number {
  let cols = 3;
  for (let next = 4; next <= MAX_DESK_COLUMNS; next += 1) {
    if (tileFor(pageWidth, next) < MIN_DESK_TILE) break;
    cols = next;
  }
  return cols;
}

/**
 * Column count and cover size for the library grid.
 * `pageWidth` is the list, not the window: the desktop shell also has a sidebar and a queue column.
 * Phone and native keep the previous 3-up (4-up from 900px) sizing.
 */
export function libraryGrid(pageWidth: number, desk: boolean): { cols: number; tile: number } {
  const width = Number.isFinite(pageWidth) ? Math.max(0, pageWidth) : 0;
  const cols = desk ? deskColumns(width) : width >= 900 ? 4 : 3;
  return { cols, tile: tileFor(width, cols) };
}
