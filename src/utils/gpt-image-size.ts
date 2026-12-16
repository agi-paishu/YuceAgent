import { isGeminiModelName, isGptImageModelName, resolveMappedModelName, stripImageResolutionSuffix } from './model-routing';

export const ALL_IMAGE_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9'] as const;
export const GPT_IMAGE_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '9:16', '16:9', '9:21'] as const;
export const IMAGE_RESOLUTIONS = ['2K', '4K'] as const;

const GEMINI_PRO_IMAGE_RATIOS = ALL_IMAGE_RATIOS;
const GEMINI_31_FLASH_IMAGE_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '1:8'] as const;

const GPT_IMAGE_SIZE_TABLE: Record<string, Record<string, string>> = {
  '1:1': {
    '1K': '1024x1024',
    '2K': '2048x2048',
    '4K': '2880x2880',
  },
  '4:5': {
    '1K': '1024x1280',
    '2K': '1600x2000',
    '4K': '2560x3200',
  },
  '5:4': {
    '1K': '1280x1024',
    '2K': '2000x1600',
    '4K': '3200x2560',
  },
  '3:4': {
    '1K': '768x1024',
    '2K': '1440x1920',
    '4K': '2448x3264',
  },
  '4:3': {
    '1K': '1024x768',
    '2K': '2048x1536',
    '4K': '3264x2448',
  },
  '2:3': {
    '1K': '1024x1536',
    '2K': '1344x2016',
    '4K': '2336x3504',
  },
  '3:2': {
    '1K': '1536x1024',
    '2K': '2016x1344',
    '4K': '3504x2336',
  },
  '9:16': {
    '1K': '720x1280',
    '2K': '1152x2048',
    '4K': '2160x3840',
  },
  '16:9': {
    '1K': '1280x720',
    '2K': '2048x1152',
    '4K': '3840x2160',
  },
  '21:9': {
    '1K': '1344x576',
    '2K': '2352x1008',
    '4K': '3696x1584',
  },
  '9:21': {
    '1K': '576x1344',
    '2K': '1008x2352',
    '4K': '1632x3808',
  },
};

export function getGptImageSize(aspectRatio: string, resolution: string): string | null {
  return GPT_IMAGE_SIZE_TABLE[aspectRatio]?.[resolution] ?? null;
}

export function getSupportedAspectRatios(model: string): readonly string[] {
  const baseModel = stripImageResolutionSuffix(model);
  if (baseModel === '图片-全能模型-快速版-V3.1') return GEMINI_31_FLASH_IMAGE_RATIOS;
  const normalized = resolveMappedModelName(baseModel).toLowerCase();
  if (!normalized) return ALL_IMAGE_RATIOS;
  if (isGptImageModelName(baseModel)) return GPT_IMAGE_RATIOS;
  if (normalized === 'gemini-3-pro-image-preview') return GEMINI_PRO_IMAGE_RATIOS;
  if (normalized === 'gemini-3.1-flash-image-preview') return GEMINI_31_FLASH_IMAGE_RATIOS;
  if (isGeminiModelName(baseModel)) return GEMINI_PRO_IMAGE_RATIOS;
  return ALL_IMAGE_RATIOS;
}
