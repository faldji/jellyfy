import type { Language } from '../languages';
import { en } from './en';

export type MessageKey = keyof typeof en;
export type PluralMessage = { one?: string; few?: string; many?: string; other: string };
/** Every language must provide every English key, with the same shape. */
export type Catalog = { [K in MessageKey]: (typeof en)[K] extends string ? string : PluralMessage };

export const catalogs: Record<Language, Catalog> = {
  en,
  fr: en,
  es: en,
  de: en,
  it: en,
  'pt-BR': en,
  ru: en,
  ja: en,
  ko: en,
  'zh-Hans': en,
};
