import type { CSSProperties } from 'react';
import { useI18n } from '../../i18n';
import type { SupportedLocale } from '../../../languages';

const selectSurfaceStyle: CSSProperties = {
  backgroundColor: 'rgb(var(--color-bg-input))',
  color: 'rgb(var(--color-text-main))',
};

const optionSurfaceStyle: CSSProperties = {
  backgroundColor: 'rgb(var(--color-bg-panel))',
  color: 'rgb(var(--color-text-main))',
};

export default function LanguageSelect() {
  const { locale, languageOptions, setLocale, t } = useI18n();

  return (
    <label className="flex min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-ui-md border-line border-border-line/15 bg-bg-input/75 px-2.5 py-2 shadow-panel">
      <span className="min-w-0 max-w-[42%] shrink-0 truncate text-ui-micro font-bold text-text-main/55">
        {t('common.language.label')}
      </span>
      <select
        value={locale}
        onChange={(event) => setLocale(event.target.value as SupportedLocale)}
        className="min-w-0 max-w-full flex-1 truncate bg-bg-input text-ui-caption font-bold text-text-main outline-none"
        style={selectSurfaceStyle}
        title={t('common.language.label')}
      >
        {languageOptions.map(option => (
          <option key={option.code} value={option.code} style={optionSurfaceStyle}>
            {option.nativeLabel}
          </option>
        ))}
      </select>
    </label>
  );
}
