import { useMemo } from 'react';
import { create } from 'zustand';

import { useSettings } from '@/store/settings';

import { resolveLanguage, type Language } from './languages';
import { en } from './locales/en';
import { catalogs, type MessageKey, type PluralMessage } from './locales';
import { pluralCategory } from './plural';

export * from './languages';
export type { Catalog, MessageKey, PluralMessage } from './locales';

export type MessageParams = Record<string, string | number>;
export type Translate = (key: MessageKey, params?: MessageParams) => string;

/** React Native has no navigator.languages; Hermes reports the system locale through Intl. */
function systemTags(): string[] {
  const preferred = typeof navigator !== 'undefined' ? navigator.languages : undefined;
  if (preferred?.length) return [...preferred];
  try {
    return [Intl.DateTimeFormat().resolvedOptions().locale];
  } catch {
    return [];
  }
}

const useSystemLocales = create<{ tags: string[] }>(() => ({ tags: systemTags() }));

export function refreshSystemLocales(): void {
  const tags = systemTags();
  if (tags.join() !== useSystemLocales.getState().tags.join()) useSystemLocales.setState({ tags });
}

export function formatNumber(language: Language, value: number, options?: Intl.NumberFormatOptions): string {
  try {
    return new Intl.NumberFormat(language, options).format(value);
  } catch {
    return String(value);
  }
}

const translators = new Map<Language, Translate>();

export function translatorFor(language: Language): Translate {
  let translator = translators.get(language);
  if (!translator) {
    translator = (key, params) => {
      let message: string | PluralMessage = catalogs[language][key] ?? en[key] ?? key;
      if (typeof message !== 'string') {
        message = message[pluralCategory(language, Number(params?.count ?? 0))] ?? message.other;
      }
      if (!params) return message;
      return message.replace(/\{(\w+)\}/g, (placeholder, name: string) => {
        const value = params[name];
        if (value === undefined) return placeholder;
        return typeof value === 'number' ? formatNumber(language, value) : value;
      });
    };
    translators.set(language, translator);
  }
  return translator;
}

export function currentLanguage(): Language {
  return resolveLanguage(useSettings.getState().language, useSystemLocales.getState().tags);
}

/** For toasts, handlers and other code outside React. Components use useT so they re-render on a language change. */
export const translate: Translate = (key, params) => translatorFor(currentLanguage())(key, params);

export function useLanguage(): Language {
  const setting = useSettings((s) => s.language);
  const tags = useSystemLocales((s) => s.tags);
  return resolveLanguage(setting, tags);
}

/** What the "System" choice currently resolves to. */
export function useSystemLanguage(): Language {
  const tags = useSystemLocales((s) => s.tags);
  return resolveLanguage('system', tags);
}

export function useT(): Translate {
  const language = useLanguage();
  return useMemo(() => translatorFor(language), [language]);
}
