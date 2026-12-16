import type { WorkflowImageInputConfig } from '../../../workflow-types';

export const IMAGE_INPUT_MAX_IMAGES = 5;

export const getDefaultImageInputConfig = (): WorkflowImageInputConfig => ({
  sourceMode: 'image',
  maxImagesPerStyle: IMAGE_INPUT_MAX_IMAGES,
  imagePaths: [],
});

export const clampImageInputLimit = (value: number) => (
  Number.isFinite(value)
    ? Math.max(1, Math.min(IMAGE_INPUT_MAX_IMAGES, Math.round(value)))
    : IMAGE_INPUT_MAX_IMAGES
);

export const normalizeImageInputConfig = (
  config?: WorkflowImageInputConfig,
): WorkflowImageInputConfig => ({
  ...getDefaultImageInputConfig(),
  ...config,
  maxImagesPerStyle: clampImageInputLimit(config?.maxImagesPerStyle ?? IMAGE_INPUT_MAX_IMAGES),
  imagePaths: config?.imagePaths || [],
});

export const createImageInputSummary = (
  config: WorkflowImageInputConfig,
  labels: {
    imageSummary: string;
    folderSummary: string;
    imageSelectedSummary: string;
    folderSelectedSummary: string;
  },
) => {
  const limit = String(config.maxImagesPerStyle);
  if (config.sourceMode === 'folder') {
    if (config.folderPath && typeof config.styleCount === 'number') {
      return labels.folderSelectedSummary
        .replace('{styles}', String(config.styleCount))
        .replace('{images}', String(config.imageCount || 0));
    }
    return labels.folderSummary.replace('{count}', limit);
  }
  const imageCount = config.imagePaths?.length || 0;
  if (imageCount > 0) {
    return labels.imageSelectedSummary
      .replace('{selected}', String(imageCount))
      .replace('{count}', limit);
  }
  return labels.imageSummary.replace('{count}', limit);
};
