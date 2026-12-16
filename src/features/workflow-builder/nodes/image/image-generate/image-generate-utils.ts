import { DEFAULT_RUNTIME_CONFIG } from '../../../../../config/runtime';
import { getSupportedAspectRatios, IMAGE_RESOLUTIONS } from '../../../../../utils/gpt-image-size';
import type { WorkflowImageGenerationConfig } from '../../../workflow-types';

export const WORKFLOW_IMAGE_QUALITIES = ['low', 'medium', 'high'] as const;
export const WORKFLOW_IMAGE_OUTPUT_FORMATS = ['png', 'jpeg'] as const;

export const parseWorkflowImageModels = (models = DEFAULT_RUNTIME_CONFIG.imageModel) => (
  models
    .split(',')
    .map(model => model.trim())
    .filter(Boolean)
    .filter(model => !/-[24]K$/i.test(model))
);

const firstSupportedRatio = (model: string) => getSupportedAspectRatios(model)[0] || '1:1';

export const clampImageOutputCount = (value: number) => {
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(10, Math.round(value)));
};

export const getDefaultImageGenerationConfig = (
  imageModels = DEFAULT_RUNTIME_CONFIG.imageModel,
): WorkflowImageGenerationConfig => {
  const model = parseWorkflowImageModels(imageModels)[0] || '';
  return {
    imageModel: model,
    aspectRatio: firstSupportedRatio(model),
    resolution: IMAGE_RESOLUTIONS[0],
    outputCount: 1,
    quality: 'low',
    outputFormat: 'png',
  };
};

export const normalizeImageGenerationConfig = (
  config?: WorkflowImageGenerationConfig,
  imageModels = DEFAULT_RUNTIME_CONFIG.imageModel,
): WorkflowImageGenerationConfig => {
  const fallback = getDefaultImageGenerationConfig(imageModels);
  const model = config?.imageModel || fallback.imageModel;
  const supportedRatios = getSupportedAspectRatios(model);
  const aspectRatio = supportedRatios.includes(config?.aspectRatio || '')
    ? config?.aspectRatio || fallback.aspectRatio
    : supportedRatios[0] || fallback.aspectRatio;
  const resolution = IMAGE_RESOLUTIONS.includes(config?.resolution as typeof IMAGE_RESOLUTIONS[number])
    ? config?.resolution || fallback.resolution
    : fallback.resolution;
  const quality = WORKFLOW_IMAGE_QUALITIES.includes(config?.quality as typeof WORKFLOW_IMAGE_QUALITIES[number])
    ? config?.quality || fallback.quality
    : fallback.quality;
  const outputFormat = WORKFLOW_IMAGE_OUTPUT_FORMATS.includes(config?.outputFormat as typeof WORKFLOW_IMAGE_OUTPUT_FORMATS[number])
    ? config?.outputFormat || fallback.outputFormat
    : fallback.outputFormat;

  return {
    imageModel: model,
    aspectRatio,
    resolution,
    outputCount: clampImageOutputCount(config?.outputCount ?? fallback.outputCount),
    quality,
    outputFormat,
  };
};

export const createImageGenerationSummary = (
  config: WorkflowImageGenerationConfig,
  labels: {
    summary: string;
  },
) => labels.summary
  .replace('{model}', config.imageModel || '-')
  .replace('{ratio}', config.aspectRatio)
  .replace('{resolution}', config.resolution)
  .replace('{count}', String(config.outputCount));
