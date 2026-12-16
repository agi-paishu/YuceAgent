export const TEXT_MODEL_PREFIX = '文字模型';
export const IMAGE_MODEL_PREFIXES = ['图片-', '图片模型-'] as const;

export function stripImageResolutionSuffix(model: string): string {
  return model.trim().replace(/-(2K|4K)$/i, '');
}

export function appendImageResolutionSuffix(model: string, resolution: string): string {
  if (!isImageModelAlias(model)) return model.trim();
  const base = stripImageResolutionSuffix(model);
  const normalizedResolution = resolution.trim().toUpperCase();
  if (normalizedResolution !== '2K' && normalizedResolution !== '4K') return base;
  return `${base}-${normalizedResolution}`;
}

export function resolveMappedModelName(model: string): string {
  return model.trim();
}

export function isGeminiModelName(model: string): boolean {
  const trimmed = model.trim();
  return (
    resolveMappedModelName(trimmed).toLowerCase().startsWith('gemini') ||
    trimmed.includes('文字模型-全能') ||
    trimmed.includes('图片-全能模型')
  );
}

export function isGptImageModelName(model: string): boolean {
  const trimmed = model.trim();
  return (
    resolveMappedModelName(trimmed).toLowerCase().startsWith('gpt') ||
    trimmed.includes('图片模型-海报模型')
  );
}

export function isTextModelAlias(model: string): boolean {
  return model.trim().startsWith(TEXT_MODEL_PREFIX);
}

export function isImageModelAlias(model: string): boolean {
  const trimmed = stripImageResolutionSuffix(model);
  return IMAGE_MODEL_PREFIXES.some(prefix => trimmed.startsWith(prefix));
}

export function normalizeModelsForField(models: string[], field: 'textModel' | 'imageModel' | 'videoModel'): string[] {
  const normalized = field === 'imageModel'
    ? models.map(model => isImageModelAlias(model) ? stripImageResolutionSuffix(model) : model.trim())
    : models.map(model => model.trim());
  return Array.from(new Set(normalized.filter(Boolean)));
}

export function filterModelsForField(models: string[], field: 'textModel' | 'imageModel' | 'videoModel'): string[] {
  return normalizeModelsForField(models, field);
}
