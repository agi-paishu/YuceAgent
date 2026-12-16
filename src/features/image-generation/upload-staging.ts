import { blobUrlToBase64 } from '../../utils/api';
import { createImageIndexGridDataUrl } from '../../utils/canvas';
import { isTauri } from '../../hooks/usePlatform';
import { readLocalImageAsDataUrl, stageBackendUploadedImages } from '../../utils/tauri-bridge';
import type { ImageItem } from '../../types';
import { logRuntime } from '../../utils/runtime-logger';
import { fileToNumberArrayCooperative } from '../../utils/file-bytes';
import {
  getPathLeaf,
  hasExplicitImageIndexReference,
  shouldBuildImageIndexGrid,
  summarizeDebugPaths,
} from './image-generation-utils';

export interface StagedImageFile {
  filePath: string;
  directory: string;
}

const getLocalFilePath = (file: File) => {
  const candidate = file as File & { path?: string };
  return typeof candidate.path === 'string' && candidate.path.trim()
    ? candidate.path
    : '';
};

export const dataUrlToFile = async (dataUrl: string, name: string) => {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) {
    throw new Error('无效的图片 data URL，无法暂存索引图。');
  }
  const mimeType = match[1] || 'image/png';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  const binary = isBase64
    ? atob(payload.replace(/\s/g, ''))
    : decodeURIComponent(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], name, { type: mimeType });
};

export const prepareImageForModel = async (image: ImageItem) => {
  const sourceUrl = (isTauri() && image.tempFilePath)
    ? await readLocalImageAsDataUrl(image.tempFilePath)
    : image.url;
  return blobUrlToBase64(sourceUrl);
};

export const resolveImageItemDataUrl = async (image: ImageItem) => (
  isTauri() && image.tempFilePath
    ? readLocalImageAsDataUrl(image.tempFilePath)
    : image.url
);

export const stageUploadedImageFile = async (
  requestId: string,
  group: string,
  file: File,
): Promise<StagedImageFile> => {
  const staged = await stageUploadedImageFiles(requestId, group, [file]);
  const filePath = staged.files[0]?.filePath;
  if (!filePath) throw new Error('图片上传处理失败');
  return {
    filePath,
    directory: staged.directory,
  };
};

export const stageUploadedImageFiles = async (
  requestId: string,
  group: string,
  files: File[],
) => {
  const staged = await stageBackendUploadedImages({
    requestId,
    group,
    files: await Promise.all(files.map(async file => ({
      name: file.name,
      ...(getLocalFilePath(file)
        ? { sourcePath: getLocalFilePath(file) }
        : { bytes: await fileToNumberArrayCooperative(file) }),
    }))),
  });
  return staged;
};

export const stageUploadedImagePaths = async (
  requestId: string,
  group: string,
  filePaths: string[],
) => {
  const staged = await stageBackendUploadedImages({
    requestId,
    group,
    files: filePaths.map(filePath => ({
      name: getPathLeaf(filePath) || 'upload.png',
      sourcePath: filePath,
    })),
  });
  return staged;
};

export const buildImageIndexGridForItems = async (
  products: ImageItem[],
  references: ImageItem[],
  maxProductImages: number,
  maxReferenceImages: number,
  buildReferenceLabel: (image: ImageItem, index: number) => string,
  debugRequestId?: string,
  promptText = '',
) => {
  const productItems = products.slice(0, maxProductImages);
  const referenceItems = references.slice(0, maxReferenceImages);
  if (!shouldBuildImageIndexGrid(products.length, references.length, promptText)) {
    logRuntime('image', 'debug', '图片索引图跳过', {
      reason: '未同时包含产品图和参考图，且提示词未显式 @ 图片编号',
      productCount: products.length,
      referenceCount: references.length,
      hasExplicitImageIndexReference: hasExplicitImageIndexReference(promptText),
      promptChars: promptText.length,
    }, debugRequestId);
    return '';
  }
  logRuntime('image', 'debug', '图片索引图创建开始', {
    source: 'upload-items',
    productCount: products.length,
    referenceCount: references.length,
    productUsed: productItems.length,
    referenceUsed: referenceItems.length,
    productFiles: productItems.map(image => getPathLeaf(image.tempFilePath || image.file?.name || '')),
    referenceLabels: referenceItems.map(buildReferenceLabel),
  }, debugRequestId);
  return createImageIndexGridDataUrl({
    productImages: await Promise.all(productItems.map(async (image, index) => ({
      url: await resolveImageItemDataUrl(image),
      label: `产品图${index + 1}`,
    }))),
    referenceImages: await Promise.all(referenceItems.map(async (image, index) => ({
      url: await resolveImageItemDataUrl(image),
      label: buildReferenceLabel(image, index),
    }))),
  }).then(dataUrl => {
    logRuntime('image', 'debug', '图片索引图创建完成', {
      source: 'upload-items',
      dataUrlChars: dataUrl.length,
      productUsed: productItems.length,
      referenceUsed: referenceItems.length,
    }, debugRequestId);
    return dataUrl;
  });
};

export const buildImageIndexGridForPaths = async (
  productPaths: string[],
  referencePaths: string[],
  maxProductImages: number,
  maxReferenceImages: number,
  referenceLabels: string[] = [],
  debugRequestId?: string,
  promptText = '',
) => {
  const productItems = productPaths.filter(Boolean).slice(0, maxProductImages);
  const referenceItems = referencePaths.filter(Boolean).slice(0, maxReferenceImages);
  if (!shouldBuildImageIndexGrid(productItems.length, referenceItems.length, promptText)) {
    logRuntime('image', 'debug', '图片索引图跳过', {
      reason: '未同时包含产品图和参考图，且提示词未显式 @ 图片编号',
      productCount: productPaths.filter(Boolean).length,
      referenceCount: referencePaths.filter(Boolean).length,
      hasExplicitImageIndexReference: hasExplicitImageIndexReference(promptText),
      promptChars: promptText.length,
      productPaths: summarizeDebugPaths(productPaths),
      referencePaths: summarizeDebugPaths(referencePaths),
    }, debugRequestId);
    return '';
  }
  logRuntime('image', 'debug', '图片索引图创建开始', {
    source: 'local-paths',
    productPaths: summarizeDebugPaths(productItems),
    referencePaths: summarizeDebugPaths(referenceItems),
    referenceLabels: referenceItems.map((_, index) => referenceLabels[index] || `参考图${index + 1}`),
  }, debugRequestId);
  return createImageIndexGridDataUrl({
    productImages: await Promise.all(productItems.map(async (filePath, index) => ({
      url: await readLocalImageAsDataUrl(filePath),
      label: `产品图${index + 1}`,
    }))),
    referenceImages: await Promise.all(referenceItems.map(async (filePath, index) => ({
      url: await readLocalImageAsDataUrl(filePath),
      label: referenceLabels[index] || `参考图${index + 1}`,
    }))),
  }).then(dataUrl => {
    logRuntime('image', 'debug', '图片索引图创建完成', {
      source: 'local-paths',
      dataUrlChars: dataUrl.length,
      productUsed: productItems.length,
      referenceUsed: referenceItems.length,
    }, debugRequestId);
    return dataUrl;
  });
};

export const stageImageIndexGrid = async (dataUrl: string, requestId: string) => {
  logRuntime('image', 'debug', '图片索引图暂存开始', {
    requestId,
    dataUrlChars: dataUrl.length,
  }, requestId);
  const file = await dataUrlToFile(dataUrl, `image-index-${Date.now()}.jpg`);
  const staged = await stageUploadedImageFile(requestId, 'image-index', file);
  logRuntime('image', 'debug', '图片索引图暂存完成', {
    requestId,
    filePath: staged.filePath,
    fileName: getPathLeaf(staged.filePath),
  }, requestId);
  return staged.filePath;
};
