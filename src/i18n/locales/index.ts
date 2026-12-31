import type { Language } from '../languages';
import { de } from './de';
import { en } from './en';
import { es } from './es';
import { fr } from './fr';
import { it } from './it';
import { ja } from './ja';
import { ko } from './ko';
import { ptBR } from './pt-BR';
import { ru } from './ru';
import { zhHans } from './zh-Hans';

export type MessageKey = keyof typeof en;
export type PluralMessage = { one?: string; few?: string; many?: string; other: string };
/** Every language must provide every English key, with the same shape. */
export type Catalog = { [K in MessageKey]: (typeof en)[K] extends string ? string : PluralMessage };

export const catalogs: Record<Language, Catalog> = {
  en,
  fr,
  es,
  de,
  it,
  'pt-BR': ptBR,
  ru,
  ja,
  ko,
  'zh-Hans': zhHans,
};
