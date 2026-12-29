/** Slice a home rail to the configured cap. Never pads. Show-all only if more exist. */
export function takeRail<T>(items: T[], limit: number): { shown: T[]; hasMore: boolean } {
  const cap = Math.max(0, Math.floor(Number.isFinite(limit) ? limit : 0));
  const shown = items.slice(0, cap);
  return { shown, hasMore: items.length > shown.length };
}

/** Index range [from, to) of equally spaced items whose centre is inside the viewport. */
export function visibleRange(
  offset: number,
  viewport: number,
  start: number,
  stride: number,
  count: number
): [number, number] {
  if (!(stride > 0) || !(viewport > 0) || count <= 0) return [0, 0];
  const from = Math.max(0, Math.ceil((offset - start) / stride - 0.5));
  const to = Math.min(count, Math.floor((offset + viewport - start) / stride - 0.5) + 1);
  return to > from ? [from, to] : [0, 0];
}

/**
 * Show all only when the *destination* has more items than the rail.
 * The rail mix (e.g. artists from liked songs) can be larger than the
 * liked-only library tab — do not send the user to an empty screen.
 */
export function canSeeAll(destinationCount: number, shownCount: number): boolean {
  return destinationCount > shownCount && shownCount > 0;
}
