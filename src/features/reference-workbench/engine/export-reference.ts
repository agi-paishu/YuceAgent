import type { ExportRatio, ReferenceExportPayload } from '../types';

const ratioSize: Record<ExportRatio, { width: number; height: number }> = {
  '1:1': { width: 1400, height: 1400 },
  '3:4': { width: 1200, height: 1600 },
  '4:3': { width: 1600, height: 1200 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

const FRAME_INSET_X = 36;
const FRAME_INSET_Y = 44;
const HARD_FRAME_INSET_X = 12;
const HARD_FRAME_INSET_Y = 12;

export type ViewportFrameRect = {
  width: number;
  height: number;
  left: number;
  top: number;
};

const dataUrlToFile = (dataUrl: string, filename: string) => {
  const [header, data] = dataUrl.split(',');
  if (!header?.startsWith('data:image/') || !data) {
    throw new Error('导出的图片数据无效');
  }
  const mime = header?.match(/data:(.*?);base64/)?.[1] || 'image/png';
  const binary = atob(data || '');
  if (binary.length === 0) {
    throw new Error('导出的图片数据为空');
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], filename, { type: mime });
};

export const getExportSize = (ratio: ExportRatio) => ratioSize[ratio];

export const getExportAspectRatio = (ratio: ExportRatio) => {
  const size = getExportSize(ratio);
  return size.width / size.height;
};

export const getViewportFrameRect = (
  viewportWidth: number,
  viewportHeight: number,
  ratio: ExportRatio,
  scale = 1,
): ViewportFrameRect => {
  const aspect = getExportAspectRatio(ratio);
  const availableWidth = Math.max(120, viewportWidth - FRAME_INSET_X * 2);
  const availableHeight = Math.max(120, viewportHeight - FRAME_INSET_Y * 2);
  const hardAvailableWidth = Math.max(120, viewportWidth - HARD_FRAME_INSET_X * 2);
  const hardAvailableHeight = Math.max(120, viewportHeight - HARD_FRAME_INSET_Y * 2);
  const availableAspect = availableWidth / availableHeight;
  const baseWidth = availableAspect > aspect ? availableHeight * aspect : availableWidth;
  const safeScale = Number.isFinite(scale) ? Math.min(Math.max(scale, 0.5), 1.1) : 1;
  const width = Math.min(baseWidth * safeScale, hardAvailableWidth, hardAvailableHeight * aspect);
  const height = width / aspect;

  return {
    width,
    height,
    left: (viewportWidth - width) / 2,
    top: (viewportHeight - height) / 2,
  };
};

export const createReferenceExportPayload = (
  dataUrl: string,
  promptSummary: string,
): ReferenceExportPayload => ({
  dataUrl,
  promptSummary,
  file: dataUrlToFile(dataUrl, `reference-workbench-${Date.now()}.png`),
});
