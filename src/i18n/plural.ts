import type { Language } from './languages';

export type PluralCategory = 'one' | 'few' | 'many' | 'other';

/** CLDR cardinal rules for whole numbers in the shipped languages. Hermes has no Intl.PluralRules. */
export function pluralCategory(language: Language, count: number): PluralCategory {
  const n = Math.abs(count);
  switch (language) {
    case 'ja':
    case 'ko':
    case 'zh-Hans':
      return 'other';
    case 'fr':
    case 'pt-BR':
      return n < 2 ? 'one' : 'other';
    case 'ru': {
      if (!Number.isInteger(n)) return 'other';
      const last = n % 10;
      const lastTwo = n % 100;
      if (last === 1 && lastTwo !== 11) return 'one';
      if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'few';
      return 'many';
    }
    default:
      return n === 1 ? 'one' : 'other';
  }
}
