import type { WorkflowWhiteBackgroundConfig } from '../../../workflow-types';

export const normalizeWhiteBackgroundConfig = (
  config?: WorkflowWhiteBackgroundConfig,
): WorkflowWhiteBackgroundConfig => ({
  productName: config?.productName || '',
  extraRequirements: config?.extraRequirements || '',
});

export const createWhiteBackgroundSummary = (
  config: WorkflowWhiteBackgroundConfig,
  labels: {
    emptySummary: string;
    filledSummary: string;
  },
) => {
  const productName = (config.productName || '').trim();
  if (!productName) return labels.emptySummary;
  return labels.filledSummary.replace('{product}', productName);
};

export const renderWhiteBackgroundPrompt = (config: WorkflowWhiteBackgroundConfig) => {
  const productName = (config.productName || '').trim() || 'the product in the uploaded product image';
  const extraRequirements = (config.extraRequirements || '').trim();
  return [
    'Create a clean commercial white-background product image.',
    `Product name or target product: ${productName}.`,
    'Use the uploaded product image as the only reliable source for product identity, color, shape, structure, material, pattern, texture, logo, label, seams, edges, accessories, and all key recognizable details.',
    'Generate a pure white or near-white studio background with soft natural shadow. Keep the product centered, complete, clear, realistic, and suitable for ecommerce catalog use.',
    'Do not change the product style, color, structure, key design, logo, text, material, or proportions. Do not add unrelated props, borders, watermarks, extra text, duplicate products, or messy background elements.',
    'Use realistic lighting, accurate perspective, clean cutout edges, high clarity, and natural product shadow.',
    extraRequirements ? `Additional user requirements: ${extraRequirements}` : '',
  ].filter(Boolean).join('\n');
};
