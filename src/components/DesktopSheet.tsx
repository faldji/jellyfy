import type { DesktopSheetProps } from '@/components/desktop-sheet-types';

/** Only the web desktop shell renders this; phones keep the bottom sheet. */
export function DesktopSheet(_: DesktopSheetProps) {
  return null;
}
