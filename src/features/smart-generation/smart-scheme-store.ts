import type { SmartGenerationScheme } from './types';
import { buildPresetSmartTemplates, createDefaultValues } from './smart-template-presets';

const STORAGE_KEY = 'guanghe_smart_generation_schemes_v1';
const ACTIVE_SCHEME_KEY = 'guanghe_smart_generation_active_scheme_v1';

export const createEmptySmartScheme = (): SmartGenerationScheme => ({
  id: `scheme_${Date.now().toString(36)}`,
  name: '默认智能套图方案',
  items: [],
  updatedAt: new Date().toISOString(),
});

const normalizeScheme = (value: unknown): SmartGenerationScheme | null => {
  if (!value || typeof value !== 'object') return null;
  const source = value as Partial<SmartGenerationScheme>;
  if (!source.id || !source.name || !Array.isArray(source.items)) return null;
  const presets = buildPresetSmartTemplates();
  const items = (source.items as SmartGenerationScheme['items'])
    .filter(item => item && item.source === 'preset' && item.templateId.startsWith('smart-'))
    .map(item => {
      const preset = presets.find(candidate => (
        candidate.source === item.source && candidate.templateId === item.templateId
      ));
      return {
        ...item,
        title: item.title || preset?.name || '',
        aspectRatio: item.aspectRatio || preset?.defaultAspectRatio || '1:1',
        resolution: item.resolution || preset?.defaultResolution || '2K',
        count: 1,
        builtinPrompt: item.builtinPrompt || preset?.builtinPrompt,
        values: {
          ...(preset?.fixedTemplate ? createDefaultValues(preset.fixedTemplate) : {}),
          ...(item.values || {}),
        },
        promptMode: item.type === 'white'
          ? 'fixed'
          : item.type === 'main' || item.type === 'detail'
            ? 'ai_composed'
            : item.promptMode,
      };
    });
  return {
    id: String(source.id),
    name: String(source.name),
    items,
    updatedAt: source.updatedAt || new Date().toISOString(),
  };
};

export function readSmartSchemes(): SmartGenerationScheme[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [createEmptySmartScheme()];
    const parsed = JSON.parse(raw) as unknown;
    const schemes = Array.isArray(parsed)
      ? parsed.map(normalizeScheme).filter((item): item is SmartGenerationScheme => Boolean(item))
      : [];
    return schemes.length > 0 ? schemes : [createEmptySmartScheme()];
  } catch {
    return [createEmptySmartScheme()];
  }
}

export function writeSmartSchemes(schemes: SmartGenerationScheme[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(schemes));
}

export function readActiveSmartSchemeId() {
  return window.localStorage.getItem(ACTIVE_SCHEME_KEY) || '';
}

export function writeActiveSmartSchemeId(id: string) {
  window.localStorage.setItem(ACTIVE_SCHEME_KEY, id);
}
