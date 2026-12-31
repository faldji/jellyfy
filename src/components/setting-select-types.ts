export type SelectOption<T extends string | number> = {
  value: T;
  label: string;
  /** Short qualifier next to the label, such as the language "System" resolves to. */
  detail?: string;
  hint?: string;
};

export type SettingSelectProps<T extends string | number> = {
  label: string;
  /** Explains the setting: under the sheet title on phones, under the row label on web. */
  description?: string;
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
};
