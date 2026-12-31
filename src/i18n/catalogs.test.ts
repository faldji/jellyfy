import { describe, expect, it } from 'vitest';

import { LANGUAGES, resolveLanguage } from './languages';
import { catalogs, type PluralMessage } from './locales';
import { en } from './locales/en';
import { pluralCategory } from './plural';

const forms = (message: string | PluralMessage) => (typeof message === 'string' ? [message] : Object.values(message));
const placeholders = (message: string | PluralMessage) =>
  [...new Set(forms(message).flatMap((form) => form.match(/\{\w+\}/g) ?? []))].sort();

describe.each(LANGUAGES.filter((entry) => entry.id !== 'en'))('$name catalog', ({ id }) => {
  const catalog: Record<string, string | PluralMessage> = catalogs[id];

  it('has the English keys and nothing else', () => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
  });

  it('keeps every placeholder and plural shape', () => {
    for (const [key, source] of Object.entries(en as Record<string, string | PluralMessage>)) {
      const message = catalog[key]!;
      expect({ key, plural: typeof message !== 'string' }).toEqual({ key, plural: typeof source !== 'string' });
      expect({ key, placeholders: placeholders(message) }).toEqual({ key, placeholders: placeholders(source) });
      expect({ key, blank: forms(message).some((form) => !form.trim()) }).toEqual({ key, blank: false });
      if (typeof message !== 'string') {
        const needed = [1, 2, 5, 21].map((count) => pluralCategory(id, count));
        expect({ key, missing: needed.filter((category) => !message[category]) }).toEqual({ key, missing: [] });
      }
    }
  });
});

describe('system language', () => {
  it('takes the first shipped preference and falls back to English', () => {
    expect(resolveLanguage('system', ['nl-NL', 'pt-PT', 'fr'])).toBe('pt-BR');
    expect(resolveLanguage('system', ['zh-Hant-TW'])).toBe('en');
    expect(resolveLanguage('system', ['ar'])).toBe('en');
    expect(resolveLanguage('ja', ['fr-FR'])).toBe('ja');
  });

  it('picks Russian plural forms', () => {
    expect([1, 3, 5, 11, 21, 22].map((count) => pluralCategory('ru', count))).toEqual(['one', 'few', 'many', 'many', 'one', 'few']);
  });
});
