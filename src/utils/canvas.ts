// Canvas utilities for upload compression and image index grids.

const LARGE_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_MODEL_INPUT_EDGE = 2048;
const MODEL_INPUT_EDGE = 1024;
const IMAGE_INDEX_HORIZONTAL_WIDTH = 1600;
const IMAGE_INDEX_HORIZONTAL_HEIGHT = 900;
const IMAGE_INDEX_VERTICAL_WIDTH = 900;
const IMAGE_INDEX_VERTICAL_HEIGHT = 1600;
const UPLOAD_JPEG_QUALITY = 0.85;
const LARGE_UPLOAD_JPEG_QUALITY = 0.75;
const MODEL_IMAGE_JPEG_QUALITY = 0.82;
const IMAGE_INDEX_JPEG_QUALITY = 0.78;

export interface ImageIndexGridItem {
  url: string;
  label: string;
}

export interface ImageIndexGridInput {
  productImages: ImageIndexGridItem[];
  referenceImages: ImageIndexGridItem[];
}

const drawContainImage = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  const sourceWidth = img.naturalWidth || img.width;
  const sourceHeight = img.naturalHeight || img.height;
  const scale = Math.min(width / sourceWidth, height / sourceHeight);
  const drawWidth = sourceWidth * scale;
  const drawHeight = sourceHeight * scale;
  ctx.drawImage(img, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight);
};

const drawIndexCell = (
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  label: string,
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, width, height);
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, width, height);

  const labelHeight = 44;
  ctx.fillStyle = '#f3f4f6';
  ctx.fillRect(x, y, width, labelHeight);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + width / 2, y + labelHeight / 2);

  drawContainImage(ctx, img, x + 10, y + labelHeight + 10, width - 20, height - labelHeight - 20);
};

/**
 * Build an extra index image for model input. Originals stay unchanged; this image only
 * tells the model which uploaded image is product/reference and its number.
 */
export const createImageIndexGridDataUrl = async ({
  productImages,
  referenceImages,
}: ImageIndexGridInput): Promise<string> => {
  const productEntries = productImages.slice(0, 5);
  const referenceEntries = referenceImages.slice(0, 5);
  const loadEntries = (entries: ImageIndexGridItem[]) => Promise.all(entries.map(async item => ({
    item,
    image: await loadImageFromSource(item.url, item.label),
  })));
  const [loadedProducts, loadedReferences] = await Promise.all([
    loadEntries(productEntries),
    loadEntries(referenceEntries),
  ]);
  const loaded = [...loadedProducts, ...loadedReferences];
  if (loaded.length === 0) return '';

  const verticalCount = loaded.filter(entry => {
    const width = entry.image.naturalWidth || entry.image.width;
    const height = entry.image.naturalHeight || entry.image.height;
    return height / Math.max(width, 1) >= 1.25;
  }).length;
  const useVerticalLayout = loaded.length > 0 && verticalCount / loaded.length >= 0.7;

  const canvas = document.createElement('canvas');
  canvas.width = useVerticalLayout ? IMAGE_INDEX_VERTICAL_WIDTH : IMAGE_INDEX_HORIZONTAL_WIDTH;
  canvas.height = useVerticalLayout ? IMAGE_INDEX_VERTICAL_HEIGHT : IMAGE_INDEX_HORIZONTAL_HEIGHT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前环境不支持图片索引图生成');

  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#111827';
  ctx.font = 'bold 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('图片索引图', canvas.width / 2, 46);

  const padding = 24;
  const gap = 14;
  const top = 92;
  const cols = useVerticalLayout
    ? Math.min(2, loaded.length)
    : Math.min(5, Math.max(1, Math.ceil(loaded.length / 2)));
  const rows = Math.max(1, Math.ceil(loaded.length / cols));
  const cellWidth = (canvas.width - padding * 2 - gap * (cols - 1)) / cols;
  const cellHeight = (canvas.height - top - padding - gap * (rows - 1)) / rows;

  loaded.forEach((entry, index) => {
    const col = index % cols;
    const row = Math.floor(index / cols);
    const x = padding + col * (cellWidth + gap);
    const y = top + row * (cellHeight + gap);
    drawIndexCell(ctx, entry.image, entry.item.label, x, y, cellWidth, cellHeight);
  });

  return canvas.toDataURL('image/jpeg', IMAGE_INDEX_JPEG_QUALITY);
};

const loadImageFromFile = (file: File): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`图片读取失败：${file.name}`));
    };
    img.src = url;
  });

const loadImageFromSource = (source: string, name = 'image'): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`图片读取失败：${name}`));
    img.src = source;
  });

const canvasToBlob = (canvas: HTMLCanvasElement, quality: number): Promise<Blob> =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => blob ? resolve(blob) : reject(new Error('图片压缩失败')),
      'image/jpeg',
      quality
    );
  });

export const compressImageFileForUpload = async (file: File): Promise<File> => {
  const img = await loadImageFromFile(file);
  const longestEdge = Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height);
  if (longestEdge <= MAX_MODEL_INPUT_EDGE) {
    return file;
  }

  const scale = longestEdge > MAX_MODEL_INPUT_EDGE ? MAX_MODEL_INPUT_EDGE / longestEdge : 1;
  const targetWidth = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
  const targetHeight = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前环境不支持图片压缩');
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

  const quality = file.size > LARGE_UPLOAD_BYTES ? LARGE_UPLOAD_JPEG_QUALITY : UPLOAD_JPEG_QUALITY;
  const blob = await canvasToBlob(canvas, quality);

  const stem = file.name.replace(/\.[^.]+$/, '') || 'upload';
  return new File([blob], `${stem}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
};

export const compressImageSourceForModel = async (
  source: File | string,
  name = 'model-image',
): Promise<string> => {
  const img = typeof source === 'string'
    ? await loadImageFromSource(source, name)
    : await loadImageFromFile(source);
  const width = img.naturalWidth || img.width;
  const height = img.naturalHeight || img.height;
  const longestEdge = Math.max(width, height);
  const scale = longestEdge > MODEL_INPUT_EDGE ? MODEL_INPUT_EDGE / longestEdge : 1;
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前环境不支持图片压缩');
  ctx.drawImage(img, 0, 0, targetWidth, targetHeight);
  return canvas.toDataURL('image/jpeg', MODEL_IMAGE_JPEG_QUALITY);
};
