export const PHONE_BREAK = 900;
export const WIDE_BREAK = 1100;
export const DESK_BAR_HEIGHT = 104;
export const DESK_SIDEBAR = 220;
export const DESK_COLUMN = 340;

export type WebShell = 'native' | 'phone' | 'desk' | 'wide';
export type DeskBand = 'desk' | 'wide';
export type DeskColumn = 'closed' | 'queue' | 'lyrics';

export function webShell(platform: string, width: number): WebShell {
  if (platform !== 'web') return 'native';
  if (!Number.isFinite(width) || width < PHONE_BREAK) return 'phone';
  if (width < WIDE_BREAK) return 'desk';
  return 'wide';
}

export function isDeskShell(shell: WebShell): shell is DeskBand {
  return shell === 'desk' || shell === 'wide';
}

/** Crossing 1100px follows that band. A toggle sticks until the band changes. */
export function columnAfterBand(next: DeskBand, prev: DeskBand | null, column: DeskColumn): DeskColumn {
  if (prev === next) return column;
  return next === 'wide' ? 'queue' : 'closed';
}
