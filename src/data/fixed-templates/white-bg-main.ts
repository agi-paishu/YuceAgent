import type { FixedTemplateDefinition } from './types';

export const whiteBgMainTemplate: FixedTemplateDefinition = {
  id: 'white-bg-main',
  mode: 'fixed-white-bg-main',
  name: '白底主图',
  icon: '⬜',
  category: '目录图',
  purpose: 'main',
  productCategory: 'general',
  thumbnail: {
    title: 'WHITE',
    subtitle: 'Clean main image',
    tone: 'light',
    layout: 'product',
  },
  description: '标准电商白底目录主图，适合批量商品主图。',
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：女士针织开衫' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：保留原图颜色，主体更饱满，不要模特' },
  ],
};
