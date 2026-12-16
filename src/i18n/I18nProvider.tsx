import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  DEFAULT_LOCALE,
  LANGUAGE_OPTIONS,
  getLanguageDirection,
  isSupportedLocale,
  languageCatalogs,
  type SupportedLocale,
  type TranslationTree,
} from '../../languages';
import { startLegacyDomLocalization } from './legacyDomLocalizer';
import { I18nContext, type I18nContextValue, type TranslationValues } from './i18n-context';

const STORAGE_KEY = 'guanghe_locale';

const LOCALE_ALIASES: Record<string, SupportedLocale> = {
  zh: 'zh-CN',
  'zh-cn': 'zh-CN',
  'zh-hans': 'zh-CN',
  'zh-sg': 'zh-CN',
  'zh-my': 'zh-CN',
  'zh-tw': 'zh-TW',
  'zh-hant': 'zh-TW',
  'zh-hk': 'zh-TW',
  'zh-mo': 'zh-TW',
  en: 'en-US',
  ja: 'ja-JP',
  ko: 'ko-KR',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
  ru: 'ru-RU',
  ar: 'ar-SA',
  hi: 'hi-IN',
  id: 'id-ID',
  in: 'id-ID',
  vi: 'vi-VN',
  th: 'th-TH',
};

const normalizedSupportedLocales = new Map(
  LANGUAGE_OPTIONS.map(option => [option.code.toLowerCase(), option.code] as const)
);

const normalizeSystemLocale = (value: string) =>
  value.trim().replace(/_/g, '-').toLowerCase();

const resolveSupportedLocaleFromSystemLanguages = (
  languages: readonly string[] | undefined,
): SupportedLocale | null => {
  for (const rawLanguage of languages || []) {
    const normalized = normalizeSystemLocale(rawLanguage);
    if (!normalized) continue;

    const exact = normalizedSupportedLocales.get(normalized);
    if (exact) return exact;

    if (normalized.includes('hant')) return 'zh-TW';
    if (normalized.includes('hans')) return 'zh-CN';

    const alias = LOCALE_ALIASES[normalized] || LOCALE_ALIASES[normalized.split('-')[0]];
    if (alias) return alias;
  }
  return null;
};

const getSystemLanguages = () => {
  if (typeof navigator === 'undefined') return [];
  return navigator.languages?.length ? navigator.languages : [navigator.language].filter(Boolean);
};

const resolveInitialLocale = (): SupportedLocale => {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isSupportedLocale(saved)) return saved;
  } catch {
    // Ignore storage failures and keep resolving from the system language.
  }

  return resolveSupportedLocaleFromSystemLanguages(getSystemLanguages()) || DEFAULT_LOCALE;
};

const findTranslation = (catalog: TranslationTree, key: string): string | undefined => {
  let current: TranslationTree | string | undefined = catalog;
  for (const part of key.split('.')) {
    if (!current || typeof current === 'string') return undefined;
    current = current[part];
  }
  return typeof current === 'string' ? current : undefined;
};

const interpolate = (template: string, values?: TranslationValues) => {
  if (!values) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? ''));
};

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<SupportedLocale>(resolveInitialLocale);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, locale);
    } catch {
      // Ignore storage failures.
    }
    document.documentElement.lang = locale;
    document.documentElement.dir = getLanguageDirection(locale);
  }, [locale]);

  useEffect(() => startLegacyDomLocalization(locale), [locale]);

  const value = useMemo<I18nContextValue>(() => {
    const t = (key: string, values?: TranslationValues) => {
      const translated = findTranslation(languageCatalogs[locale], key)
        ?? findTranslation(languageCatalogs[DEFAULT_LOCALE], key)
        ?? key;
      return interpolate(translated, values);
    };

    return {
      locale,
      languageOptions: LANGUAGE_OPTIONS,
      setLocale: setLocaleState,
      t,
    };
  }, [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
