import type { CSSProperties } from 'react';
import type { ThemeId } from '../../types';
import { useI18n } from '../../i18n';

interface ThemeSelectProps {
  theme: ThemeId;
  onThemeChange: (theme: ThemeId) => void;
}

const THEMES: Array<{ id: ThemeId; labelKey: string }> = [
  { id: 'cyberpunk', labelKey: 'common.theme.options.cyberpunk' },
  { id: 'apple-glass', labelKey: 'common.theme.options.appleGlass' },
  { id: 'neo-brutalism', labelKey: 'common.theme.options.neoBrutalism' },
  { id: 'retro-terminal', labelKey: 'common.theme.options.retroTerminal' },
  { id: 'polar-aurora', labelKey: 'common.theme.options.polarAurora' },
  { id: 'event-horizon', labelKey: 'common.theme.options.eventHorizon' },
  { id: 'deep-abyss', labelKey: 'common.theme.options.deepAbyss' },
  { id: 'cyber-pulse', labelKey: 'common.theme.options.cyberPulse' },
  { id: 'mech-dawn', labelKey: 'common.theme.options.mechDawn' },
  { id: 'biosphere', labelKey: 'common.theme.options.biosphere' },
  { id: 'quantum-void', labelKey: 'common.theme.options.quantumVoid' },
  { id: 'molten-core', labelKey: 'common.theme.options.moltenCore' },
  { id: 'android-white', labelKey: 'common.theme.options.androidWhite' },
  { id: 'electrolyte-pulse', labelKey: 'common.theme.options.electrolytePulse' },
];

const selectSurfaceStyle: CSSProperties = {
  backgroundColor: 'rgb(var(--color-bg-input))',
  color: 'rgb(var(--color-text-main))',
};

const optionSurfaceStyle: CSSProperties = {
  backgroundColor: 'rgb(var(--color-bg-panel))',
  color: 'rgb(var(--color-text-main))',
};

export default function ThemeSelect({ theme, onThemeChange }: ThemeSelectProps) {
  const { t } = useI18n();

  return (
    <label className="flex min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-ui-md border-line border-border-line/15 bg-bg-input/75 px-2.5 py-2 shadow-panel">
      <span className="min-w-0 max-w-[42%] shrink-0 truncate text-ui-micro font-bold text-text-main/55">
        {t('common.theme.label')}
      </span>
      <select
        value={theme}
        onChange={(event) => onThemeChange(event.target.value as ThemeId)}
        className="min-w-0 max-w-full flex-1 truncate bg-bg-input text-ui-caption font-bold text-text-main outline-none"
        style={selectSurfaceStyle}
        title={t('common.theme.label')}
      >
        {THEMES.map(option => (
          <option key={option.id} value={option.id} style={optionSurfaceStyle}>
            {t(option.labelKey)}
          </option>
        ))}
      </select>
    </label>
  );
}
