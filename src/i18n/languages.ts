export const LANGUAGES = [
  { id: 'en', name: 'English' },
  { id: 'fr', name: 'Français' },
  { id: 'es', name: 'Español' },
  { id: 'de', name: 'Deutsch' },
  { id: 'it', name: 'Italiano' },
  { id: 'pt-BR', name: 'Português (Brasil)' },
  { id: 'ru', name: 'Русский' },
  { id: 'ja', name: '日本語' },
  { id: 'ko', name: '한국어' },
  { id: 'zh-Hans', name: '简体中文' },
] as const;

export type Language = (typeof LANGUAGES)[number]['id'];
export type LanguageSetting = Language | 'system';

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some((entry) => entry.id === value);
}

/** Maps a BCP 47 tag ("fr-CA", "zh-Hant-TW") to a shipped language. */
export function matchLanguage(tag: string): Language | null {
  const [base, ...rest] = tag.toLowerCase().split(/[-_]/);
  if (base === 'pt') return 'pt-BR';
  if (base === 'zh') {
    // Only Simplified Chinese ships; Traditional readers get English rather than the wrong script.
    const traditional = rest.includes('hant') || (!rest.includes('hans') && rest.some((part) => ['tw', 'hk', 'mo'].includes(part)));
    return traditional ? null : 'zh-Hans';
  }
  return isLanguage(base) ? base : null;
}

/** First preferred tag that ships, else English. */
export function resolveLanguage(setting: LanguageSetting, preferred: readonly string[]): Language {
  if (isLanguage(setting)) return setting;
  for (const tag of preferred) {
    const match = matchLanguage(tag);
    if (match) return match;
  }
  return 'en';
}
