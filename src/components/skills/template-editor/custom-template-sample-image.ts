const SAMPLE_IMAGE_ASPECT_RATIO = 3 / 4;
const SAMPLE_THUMBNAIL_MAX_HEIGHT = 480;
const SAMPLE_PREVIEW_MAX_HEIGHT = 2048;
const SAMPLE_THUMBNAIL_QUALITY = 0.78;
const SAMPLE_PREVIEW_QUALITY = 0.84;

export const fileToDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const loadImageElement = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to load image'));
    image.src = src;
  });

function renderCroppedSampleImage(image: HTMLImageElement, maxHeight: number, quality: number): string {
  const sourceWidth = image.naturalWidth || image.width;
  const sourceHeight = image.naturalHeight || image.height;
  if (sourceWidth <= 0 || sourceHeight <= 0) return '';

  const sourceRatio = sourceWidth / sourceHeight;
  let sx = 0;
  let sy = 0;
  let cropWidth = sourceWidth;
  let cropHeight = sourceHeight;

  if (sourceRatio > SAMPLE_IMAGE_ASPECT_RATIO) {
    cropWidth = sourceHeight * SAMPLE_IMAGE_ASPECT_RATIO;
    sx = (sourceWidth - cropWidth) / 2;
  } else if (sourceRatio < SAMPLE_IMAGE_ASPECT_RATIO) {
    cropHeight = sourceWidth / SAMPLE_IMAGE_ASPECT_RATIO;
    sy = (sourceHeight - cropHeight) / 2;
  }

  const outputHeight = Math.max(1, Math.min(maxHeight, Math.round(cropHeight)));
  const outputWidth = Math.max(1, Math.round(outputHeight * SAMPLE_IMAGE_ASPECT_RATIO));
  const canvas = document.createElement('canvas');
  canvas.width = outputWidth;
  canvas.height = outputHeight;
  const context = canvas.getContext('2d');
  if (!context) return '';

  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, outputWidth, outputHeight);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, sx, sy, cropWidth, cropHeight, 0, 0, outputWidth, outputHeight);
  return canvas.toDataURL('image/jpeg', quality);
}

export const createTemplateSampleImages = async (file: File) => {
  const source = await fileToDataUrl(file);
  const image = await loadImageElement(source);
  const thumbnailSrc = renderCroppedSampleImage(image, SAMPLE_THUMBNAIL_MAX_HEIGHT, SAMPLE_THUMBNAIL_QUALITY);
  const previewImageSrc = renderCroppedSampleImage(image, SAMPLE_PREVIEW_MAX_HEIGHT, SAMPLE_PREVIEW_QUALITY);
  if (!thumbnailSrc || !previewImageSrc) {
    throw new Error('Failed to process sample image');
  }
  return { thumbnailSrc, previewImageSrc };
};
