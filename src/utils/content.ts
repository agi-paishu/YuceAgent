// Content assembly: build messages content array with interleaved text labels
// Handles 4 scenarios: product only, reference only, both, none

import type { ImageItem, LabelMode } from '../types';
import { blobUrlToBase64 } from './api';

interface ContentBlock {
  type: 'text' | 'image_url';
  text?: string;
  image_url?: { url: string };
}

/**
 * Build the content array for chat/completions with interleaved text labels.
 * 
 * @param productImages - uploaded product images
 * @param refImages - uploaded reference images
 * @param userPrompt - user's prompt text
 * @param labelMode - retained for compatibility; images are always sent raw
 * @returns assembled content array ready for messages.content
 */
export const buildContentArray = async (
  productImages: ImageItem[],
  refImages: ImageItem[],
  userPrompt: string,
  labelMode: LabelMode
): Promise<ContentBlock[]> => {
  void labelMode;
  const content: ContentBlock[] = [];
  const hasProduct = productImages.length > 0;
  const hasRef = refImages.length > 0;

  if (hasProduct) {
    for (const img of productImages) {
      const base64 = await blobUrlToBase64(img.url);
      content.push({ type: 'image_url', image_url: { url: base64 } });
    }
  }

  if (hasRef) {
    for (const img of refImages) {
      const base64 = await blobUrlToBase64(img.url);
      content.push({ type: 'image_url', image_url: { url: base64 } });
    }
  }

  content.push({ type: 'text', text: userPrompt });

  return content;
};
