import { enUS } from './en-US';
import { extraCatalogs } from './extra-locales';
import { zhCN } from './zh-CN';
import type { LanguageDirection, LanguageOption, SupportedLocale, TranslationTree } from './types';

export type { LanguageDirection, LanguageOption, SupportedLocale, TranslationTree };

export const DEFAULT_LOCALE: SupportedLocale = 'zh-CN';

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'zh-CN', label: 'Chinese Simplified', nativeLabel: '简体中文', dir: 'ltr' },
  { code: 'zh-TW', label: 'Chinese Traditional', nativeLabel: '繁體中文', dir: 'ltr' },
  { code: 'en-US', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  { code: 'ja-JP', label: 'Japanese', nativeLabel: '日本語', dir: 'ltr' },
  { code: 'ko-KR', label: 'Korean', nativeLabel: '한국어', dir: 'ltr' },
  { code: 'es-ES', label: 'Spanish', nativeLabel: 'Español', dir: 'ltr' },
  { code: 'fr-FR', label: 'French', nativeLabel: 'Français', dir: 'ltr' },
  { code: 'de-DE', label: 'German', nativeLabel: 'Deutsch', dir: 'ltr' },
  { code: 'pt-BR', label: 'Portuguese Brazil', nativeLabel: 'Português', dir: 'ltr' },
  { code: 'ru-RU', label: 'Russian', nativeLabel: 'Русский', dir: 'ltr' },
  { code: 'ar-SA', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
  { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी', dir: 'ltr' },
  { code: 'id-ID', label: 'Indonesian', nativeLabel: 'Indonesia', dir: 'ltr' },
  { code: 'vi-VN', label: 'Vietnamese', nativeLabel: 'Tiếng Việt', dir: 'ltr' },
  { code: 'th-TH', label: 'Thai', nativeLabel: 'ไทย', dir: 'ltr' },
];

const isRecord = (value: TranslationTree | string | undefined): value is TranslationTree =>
  Boolean(value && typeof value === 'object');

const mergeCatalog = (base: TranslationTree, overlay?: TranslationTree): TranslationTree => {
  if (!overlay) return base;
  const merged: TranslationTree = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const baseValue = merged[key];
    merged[key] = isRecord(baseValue) && isRecord(value)
      ? mergeCatalog(baseValue, value)
      : value;
  }
  return merged;
};

const buildLanguageCatalogs = () => {
  const catalogs = {} as Record<SupportedLocale, TranslationTree>;
  for (const option of LANGUAGE_OPTIONS) {
    if (option.code === 'zh-CN') {
      catalogs[option.code] = zhCN;
    } else if (option.code === 'en-US') {
      catalogs[option.code] = enUS;
    } else {
      catalogs[option.code] = mergeCatalog(enUS, extraCatalogs[option.code]);
    }
  }
  return catalogs;
};

export const isSupportedLocale = (value: string | null): value is SupportedLocale =>
  LANGUAGE_OPTIONS.some(option => option.code === value);

export const getLanguageDirection = (locale: SupportedLocale): LanguageDirection =>
  LANGUAGE_OPTIONS.find(option => option.code === locale)?.dir || 'ltr';

export const languageCatalogs: Record<SupportedLocale, TranslationTree> = {
  ...buildLanguageCatalogs(),
};
