import type { PreviewTaskItem } from '../../types';
import type { BackendImageBatchRequest } from '../../utils/tauri-bridge';

export type ImageGenerationPromptSnapshotSource =
  | 'direct'
  | 'smart-composer'
  | 'fixed-template'
  | 'skill-text-enhance'
  | 'skill-direct'
  | 'detail-section';

export interface ImageGenerationPromptSnapshot {
  id: string;
  batchId: string;
  itemId: string;
  source: ImageGenerationPromptSnapshotSource;
  promptInputSnapshot: string;
  generatedPromptSnapshot: string;
  finalPromptSnapshot: string;
  productImagePaths: string[];
  referenceImagePaths: string[];
  productImages: string[];
  referenceImages: string[];
  hasImageIndexGrid: boolean;
  createdAtMs: number;
  settingsSnapshot: {
    generationMode: BackendImageBatchRequest['generationMode'];
    aspectRatio: string;
    resolution: string;
    imageQuality?: BackendImageBatchRequest['imageQuality'];
    imageOutputFormat?: BackendImageBatchRequest['imageOutputFormat'];
    labelMode?: BackendImageBatchRequest['labelMode'];
    outputCount?: number;
  };
}

export const createPromptSnapshotHash = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
};

export const createImageGenerationPromptSnapshot = (
  snapshot: Omit<ImageGenerationPromptSnapshot, 'productImagePaths' | 'referenceImagePaths' | 'productImages' | 'referenceImages' | 'createdAtMs'> & {
    productImagePaths?: string[];
    referenceImagePaths?: string[];
    productImages?: string[];
    referenceImages?: string[];
    createdAtMs?: number;
  }
): ImageGenerationPromptSnapshot => ({
  ...snapshot,
  productImagePaths: [...(snapshot.productImagePaths || [])],
  referenceImagePaths: [...(snapshot.referenceImagePaths || [])],
  productImages: [...(snapshot.productImages || [])],
  referenceImages: [...(snapshot.referenceImages || [])],
  createdAtMs: snapshot.createdAtMs || Date.now(),
  settingsSnapshot: { ...snapshot.settingsSnapshot },
});

export interface PreviewTaskRetrySnapshot {
  request: BackendImageBatchRequest;
  baseReferenceImagePaths: string[];
  baseReferenceImageLabels: string[];
  shouldRebuildImageIndex: boolean;
  maxReferenceImagesForModel: number;
  styleName?: string;
  promptInputSnapshot?: string;
  finalPromptSnapshot?: string;
}

export const createPreviewTasks = (batchId: string, count: number, labelPrefix = '生成图') =>
  Array.from({ length: count }).map((_, index): PreviewTaskItem => {
    const itemId = String(index + 1).padStart(6, '0');
    return {
      id: `${batchId}-${itemId}`,
      batchId,
      itemId,
      label: `${labelPrefix} ${index + 1}`,
      status: 'running',
    };
  });

export const createRetryPreviewTask = (
  task: PreviewTaskItem,
  retryBatchId: string,
  retryItemId = '000001'
): PreviewTaskItem => ({
  ...task,
  id: `${retryBatchId}-${retryItemId}`,
  batchId: retryBatchId,
  itemId: retryItemId,
  status: 'running',
  phaseLabel: '图片生成中',
  failureCode: '',
  canRetry: true,
});

export const buildRetryImageBatchRequest = (
  retrySnapshot: PreviewTaskRetrySnapshot,
  retryBatchId: string,
  retryReferenceImagePaths: string[],
  retryReferenceImages: string[] = []
): BackendImageBatchRequest => {
  const nextReferenceImagePaths = retryReferenceImagePaths.slice(0, retrySnapshot.maxReferenceImagesForModel);
  const nextReferenceImages = retryReferenceImages.filter(Boolean);
  const nextStyleTasks = retrySnapshot.request.styleTasks?.map((styleTask, index) => (
    index === 0
      ? {
          ...styleTask,
          referenceImagePaths: nextReferenceImagePaths,
          referenceImages: nextReferenceImages,
        }
      : styleTask
  ));
  return {
    ...retrySnapshot.request,
    batchId: retryBatchId,
    generationMode: retrySnapshot.request.generationMode === 'inline' ? 'inline' : 'single',
    referenceImages: nextReferenceImages,
    referenceImagePaths: nextReferenceImagePaths,
    styleTasks: nextStyleTasks,
    concurrency: 1,
    requestIntervalMs: 0,
  };
};

export const buildRetrySnapshot = (
  retrySnapshot: PreviewTaskRetrySnapshot,
  request: BackendImageBatchRequest
): PreviewTaskRetrySnapshot => ({
  ...retrySnapshot,
  request,
  baseReferenceImagePaths: retrySnapshot.baseReferenceImagePaths,
  baseReferenceImageLabels: retrySnapshot.baseReferenceImageLabels,
});
