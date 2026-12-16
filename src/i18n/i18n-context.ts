import { createContext } from 'react';
import type { LanguageOption, SupportedLocale } from '../../languages';

export type TranslationValues = Record<string, string | number | boolean | null | undefined>;

export interface I18nContextValue {
  locale: SupportedLocale;
  languageOptions: LanguageOption[];
  setLocale: (locale: SupportedLocale) => void;
  t: (key: string, values?: TranslationValues) => string;
}

export const I18nContext = createContext<I18nContextValue | null>(null);
