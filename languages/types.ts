export type SupportedLocale =
  | 'zh-CN'
  | 'zh-TW'
  | 'en-US'
  | 'ja-JP'
  | 'ko-KR'
  | 'es-ES'
  | 'fr-FR'
  | 'de-DE'
  | 'pt-BR'
  | 'ru-RU'
  | 'ar-SA'
  | 'hi-IN'
  | 'id-ID'
  | 'vi-VN'
  | 'th-TH';

export type LanguageDirection = 'ltr' | 'rtl';

export type TranslationLeaf = string;

export type TranslationTree = {
  [key: string]: TranslationLeaf | TranslationTree;
};

export interface LanguageOption {
  code: SupportedLocale;
  label: string;
  nativeLabel: string;
  dir: LanguageDirection;
}
