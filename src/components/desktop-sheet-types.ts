import type { SheetAction } from '@/components/ActionSheet';

export type DesktopSheetProps = {
  title?: string;
  subtitle?: string;
  actions: SheetAction[];
  /** A yes/no question: the single action is the destructive confirmation. */
  confirm?: boolean;
  onClose: () => void;
};

export type DesktopPromptProps = {
  title: string;
  initialValue?: string;
  placeholder?: string;
  submitLabel: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
};
