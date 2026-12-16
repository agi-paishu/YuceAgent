import type { BatchProductStyle } from '../../types';
import type { BatchFolderImageItem, BatchStyleFolderItem } from '../../utils/tauri-bridge';
import { logRuntime } from '../../utils/runtime-logger';
import {
  shouldBuildImageIndexGrid,
  summarizeDebugPaths,
} from '../image-generation/image-generation-utils';

export const MAX_BATCH_PRODUCT_IMAGES_PER_STYLE = 5;
export const MAX_REFERENCE_IMAGES_PER_REQUEST = 5;
export const MAX_BATCH_IMAGE_CONCURRENCY = 10;
export const BATCH_REQUEST_INTERVAL_MS = 1000;

export const clampBatchThreadCount = (value: number) => {
  const normalized = Math.floor(Number(value) || 1);
  return Math.min(MAX_BATCH_IMAGE_CONCURRENCY, Math.max(1, normalized));
};

export const mapWithConcurrency = async <T, R>(
  items: T[],
  limit: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  const workers = Array.from({ length: workerCount }).map(async () => {
    while (cursor < items.length) {
      const current = cursor++;
      results[current] = await mapper(items[current], current);
    }
  });
  await Promise.all(workers);
  return results;
};

export const buildBatchProductStyles = (
  rootPath: string,
  images: Array<Pick<BatchFolderImageItem, 'styleName' | 'filePath'>>,
  scannedStyles?: BatchStyleFolderItem[]
): BatchProductStyle[] => {
  if (scannedStyles?.length) {
    return scannedStyles
      .map((style, index) => ({
        id: `style-${index + 1}-${style.styleName}`,
        styleName: style.styleName || '未命名款式',
        folderPath: style.folderPath,
        imageCount: style.productImages.length,
        imagePaths: style.productImages.map(image => image.filePath).sort((a, b) => a.localeCompare(b, 'zh-CN')),
        referenceImageCount: style.referenceImages.length,
        referenceImagePaths: style.referenceImages.map(image => image.filePath).sort((a, b) => a.localeCompare(b, 'zh-CN')),
        parameterText: style.paramText?.trim() || '',
        parameterFilePath: style.paramFilePath || '',
        hasParameterFile: Boolean(style.paramFilePath),
        hasReferenceFolder: style.referenceImages.length > 0,
      }))
      .sort((a, b) => a.styleName.localeCompare(b.styleName, 'zh-CN'));
  }

  const groups = new Map<string, BatchProductStyle>();
  for (const image of images) {
    const styleName = image.styleName || '默认款式';
    const current = groups.get(styleName) || {
      id: `style-${groups.size + 1}-${styleName}`,
      styleName,
      folderPath: '',
      imageCount: 0,
      imagePaths: [],
    };
    current.imagePaths.push(image.filePath);
    current.imageCount = current.imagePaths.length;
    groups.set(styleName, current);
  }
  return Array.from(groups.values()).map(style => {
    const firstPath = style.imagePaths[0] || rootPath;
    const normalized = firstPath.replace(/[\\/][^\\/]+$/, '');
    return {
      ...style,
      folderPath: normalized,
      imagePaths: style.imagePaths.sort((a, b) => a.localeCompare(b, 'zh-CN')),
    };
  }).sort((a, b) => a.styleName.localeCompare(b.styleName, 'zh-CN'));
};

export const buildBatchStylePromptInput = (basePrompt: string, style: BatchProductStyle, useParameterFile: boolean) => {
  const parts = [basePrompt.trim()];
  if (useParameterFile && style.parameterText?.trim()) {
    parts.push(style.parameterText.trim());
  }
  return parts.filter(Boolean).join('\n\n');
};

export const buildBatchPreflightLogLines = (
  details: Array<{
    styleName: string;
    productCount: number;
    productPathCount: number;
    referenceCount: number;
    referencePathCount: number;
    usedFallbackReferences: boolean;
    usedParameterFile: boolean;
    parameterChars: number;
    usedStyleReferenceFolder: boolean;
  }>,
  maxVisibleDetails = 30,
) => {
  const totalProductImages = details.reduce((sum, item) => sum + item.productCount, 0);
  const totalProductUploadImages = details.reduce((sum, item) => sum + item.productPathCount, 0);
  const totalReferenceImages = details.reduce((sum, item) => sum + item.referenceCount, 0);
  const totalReferenceUploadImages = details.reduce((sum, item) => sum + item.referencePathCount, 0);
  const visibleDetails = details.slice(0, maxVisibleDetails);
  const omittedCount = Math.max(details.length - visibleDetails.length, 0);
  const lines = [
    `批量预检 | 款式数: ${details.length} | 产品图: ${totalProductUploadImages}/${totalProductImages} | 参考图: ${totalReferenceUploadImages}/${totalReferenceImages}`,
  ];
  if (details.length === 1 && details[0]?.styleName === '默认款式') {
    lines.push('批量预检 | 提示: 当前扫描结果来自旧兼容格式，新扫描规则要求一级子文件夹作为款式');
  }
  for (const detail of visibleDetails) {
    const parts = [
      `款式: ${detail.styleName}`,
      `产品图: ${detail.productPathCount}/${detail.productCount}`,
      `参考图: ${detail.referencePathCount}/${detail.referenceCount}`,
    ];
    if (detail.usedParameterFile) {
      parts.push(`参数文件: ${detail.parameterChars}字`);
    }
    if (detail.usedStyleReferenceFolder) {
      parts.push('参考图: 使用款式参考文件夹');
    }
    if (detail.usedFallbackReferences && detail.referenceCount > 0) {
      parts.push('参考图: 使用通用参考图');
    }
    if (detail.productPathCount < detail.productCount) {
      parts.push(`限制: 每款最多上传 ${MAX_BATCH_PRODUCT_IMAGES_PER_STYLE} 张`);
    }
    if (detail.referencePathCount < detail.referenceCount) {
      parts.push('提示: 部分参考图未完成临时落盘');
    }
    lines.push(parts.join(' | '));
  }
  if (omittedCount > 0) {
    lines.push(`批量预检 | 还有 ${omittedCount} 个款式未展开显示`);
  }
  return lines;
};

export const buildCompletionLogLine = (success: number, failed: number, canceled: number) => {
  const parts = ['任务完成'];
  if (success > 0) parts.push(`成功: ${success}`);
  if (failed > 0) parts.push(`失败: ${failed}`);
  if (canceled > 0) parts.push(`取消: ${canceled}`);
  return parts.join(' | ');
};

export const buildStyleCompletionLogLines = (
  results: Array<{ styleName?: string | null; folderName?: string }>,
  failures: Array<{ styleName?: string | null }>,
) => {
  const stats = new Map<string, { success: number; failed: number }>();
  const ensure = (styleName?: string | null, fallback?: string) => {
    const name = styleName?.trim() || fallback?.trim() || '默认款式';
    const current = stats.get(name) || { success: 0, failed: 0 };
    stats.set(name, current);
    return current;
  };
  results.forEach(result => {
    ensure(result.styleName, result.folderName).success += 1;
  });
  failures.forEach(failure => {
    ensure(failure.styleName).failed += 1;
  });
  return Array.from(stats.entries()).map(([styleName, value]) => {
    const parts = [`款式完成 | ${styleName}`];
    if (value.success > 0) parts.push(`成功: ${value.success}`);
    if (value.failed > 0) parts.push(`失败: ${value.failed}`);
    return parts.join(' | ');
  });
};

export interface BatchStyleTaskDetail {
  styleName: string;
  prompts: string[];
  promptTasks: BatchStylePromptTask[];
  promptInput: string;
  productCount: number;
  productPathCount: number;
  referenceCount: number;
  referencePathCount: number;
  usedFallbackReferences: boolean;
  usedParameterFile: boolean;
  parameterChars: number;
  usedStyleReferenceFolder: boolean;
  productImagePaths: string[];
  referenceImagePaths: string[];
  referenceImages: string[];
}

export interface BatchStylePromptTask {
  prompt: string;
  referenceImages?: string[];
  referenceImagePaths: string[];
  referenceImageLabels: string[];
  sourceReferenceImagePaths?: string[];
  sourceReferenceImageLabels?: string[];
  hasImageIndexGrid?: boolean;
}

export type BatchStylePromptOutput = string | BatchStylePromptTask;

export interface BuildBatchStyleTaskDetailsOptions {
  styles: BatchProductStyle[];
  promptConcurrency: number;
  maxProductImages: number;
  maxReferenceImages: number;
  useBatchReferenceFolder: boolean;
  commonReferenceImagePaths: string[];
  commonReferenceImageLabels: string[];
  hasUploadedCommonReferences: boolean;
  basePrompt: string;
  useBatchParameterFile: boolean;
  generationRequestId: string;
  smartRequestId?: string;
  buildPromptsForStyle: (
    style: BatchProductStyle,
    styleIndex: number,
    productImagePaths: string[],
    referenceImagePaths: string[],
    referenceImageLabels: string[],
    hasSemanticReferenceImages: boolean,
    smartRequestId?: string
  ) => Promise<BatchStylePromptOutput[]>;
}

export type BuildBatchStyleTaskDetailOptions = Omit<BuildBatchStyleTaskDetailsOptions, 'styles' | 'promptConcurrency'>;

export const buildBatchStyleTaskDetail = async (
  style: BatchProductStyle,
  styleIndex: number,
  {
  maxProductImages,
  maxReferenceImages,
  useBatchReferenceFolder,
  commonReferenceImagePaths,
  commonReferenceImageLabels,
  hasUploadedCommonReferences,
  basePrompt,
  useBatchParameterFile,
  generationRequestId,
  buildPromptsForStyle,
  smartRequestId,
}: BuildBatchStyleTaskDetailOptions): Promise<BatchStyleTaskDetail> => {
  const productImagePaths = style.imagePaths.filter(Boolean).slice(0, maxProductImages);
  const styleReferenceFolderPaths = useBatchReferenceFolder
    ? (style.referenceImagePaths || []).filter(Boolean).slice(0, maxReferenceImages)
    : [];
  const usedStyleReferenceFolder = styleReferenceFolderPaths.length > 0;
  const baseStyleReferenceImagePaths = usedStyleReferenceFolder
    ? styleReferenceFolderPaths
    : commonReferenceImagePaths;
  const baseStyleReferenceLabels = usedStyleReferenceFolder
    ? baseStyleReferenceImagePaths.map((_, index) => `参考图${index + 1}`)
    : commonReferenceImageLabels;
  const stylePromptInput = buildBatchStylePromptInput(basePrompt, style, useBatchParameterFile);
  let referenceImagePaths = baseStyleReferenceImagePaths;
  const smartRequestSuffix = smartRequestId
    ? `-task-${smartRequestId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
    : '';
  const styleRequestId = `${generationRequestId}-style-${styleIndex + 1}${smartRequestSuffix}`;
  logRuntime('image', 'debug', '批量款式输入准备', {
    styleName: style.styleName,
    styleIndex: styleIndex + 1,
    productPaths: summarizeDebugPaths(productImagePaths),
    baseReferencePaths: summarizeDebugPaths(baseStyleReferenceImagePaths),
    referenceSource: usedStyleReferenceFolder
      ? 'style-reference-folder'
      : hasUploadedCommonReferences
        ? 'fixed-common-reference'
        : 'none',
    parameterFile: {
      enabled: useBatchParameterFile,
      exists: Boolean(style.parameterText?.trim()),
      chars: useBatchParameterFile ? (style.parameterText?.trim().length || 0) : 0,
    },
    promptInputChars: stylePromptInput.length,
    baseInputNeedsImageIndex: shouldBuildImageIndexGrid(
      productImagePaths.length,
      baseStyleReferenceImagePaths.length,
      stylePromptInput
    ),
  }, styleRequestId);
  const rawPromptOutputs = await buildPromptsForStyle(
    style,
    styleIndex,
    productImagePaths,
    baseStyleReferenceImagePaths,
    baseStyleReferenceLabels,
    baseStyleReferenceImagePaths.length > 0,
    smartRequestId
  );
  const promptTasks = await Promise.all(rawPromptOutputs.map(async (output, promptIndex): Promise<BatchStylePromptTask> => {
    const task = typeof output === 'string'
      ? {
          prompt: output,
          referenceImages: [],
          referenceImagePaths: baseStyleReferenceImagePaths,
          referenceImageLabels: baseStyleReferenceLabels,
        }
      : output;
    logRuntime('image', 'debug', '批量款式提示词任务输入已定稿', {
      styleName: style.styleName,
      promptIndex: promptIndex + 1,
      productPaths: summarizeDebugPaths(productImagePaths),
      finalReferencePaths: summarizeDebugPaths(task.referenceImagePaths),
      referenceLabels: task.referenceImageLabels,
    }, styleRequestId);
    return {
      prompt: task.prompt,
      referenceImages: task.referenceImages || [],
      referenceImagePaths: task.referenceImagePaths,
      referenceImageLabels: task.referenceImageLabels,
      sourceReferenceImagePaths: task.sourceReferenceImagePaths || task.referenceImagePaths,
      sourceReferenceImageLabels: task.sourceReferenceImageLabels || task.referenceImageLabels,
      hasImageIndexGrid: Boolean(task.hasImageIndexGrid),
    };
  }));
  const stylePrompts = promptTasks.map(task => task.prompt);
  if (promptTasks.length > 0) {
    referenceImagePaths = promptTasks[0].referenceImagePaths;
  }
  logRuntime('image', 'debug', '批量款式提示词准备完成', {
    styleName: style.styleName,
    promptCount: stylePrompts.length,
    promptChars: stylePrompts.map(prompt => prompt.length),
    productPaths: summarizeDebugPaths(productImagePaths),
    finalReferencePaths: summarizeDebugPaths(referenceImagePaths),
    promptReferencePaths: promptTasks.map(task => summarizeDebugPaths(task.referenceImagePaths)),
  }, styleRequestId);
  return {
    styleName: style.styleName,
    prompts: stylePrompts,
    promptTasks,
    promptInput: stylePromptInput,
    productCount: style.imageCount,
    productPathCount: productImagePaths.length,
    referenceCount: baseStyleReferenceImagePaths.length,
    referencePathCount: baseStyleReferenceImagePaths.length,
    usedFallbackReferences: !usedStyleReferenceFolder && hasUploadedCommonReferences,
    usedParameterFile: useBatchParameterFile && Boolean(style.parameterText?.trim()),
    parameterChars: useBatchParameterFile ? (style.parameterText?.trim().length || 0) : 0,
    usedStyleReferenceFolder,
    productImagePaths,
    referenceImagePaths,
    referenceImages: promptTasks[0]?.referenceImages || [],
  };
};

export const buildBatchStyleTaskDetails = async ({
  styles,
  promptConcurrency,
  ...options
}: BuildBatchStyleTaskDetailsOptions): Promise<BatchStyleTaskDetail[]> => {
  return mapWithConcurrency(styles, promptConcurrency, (style, styleIndex) =>
    buildBatchStyleTaskDetail(style, styleIndex, options)
  );
};
