import type { DesktopPromptProps, DesktopSheetProps } from '@/components/desktop-sheet-types';

/** Only the web desktop shell renders these; phones keep the bottom sheets. */
export function DesktopSheet(_: DesktopSheetProps) {
  return null;
}

export function DesktopPrompt(_: DesktopPromptProps) {
  return null;
}
