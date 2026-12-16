import type { FixedTemplateDefinition } from './types';

export const threeDWhiteBgTemplate: FixedTemplateDefinition = {
  id: '3d-white-bg',
  mode: 'fixed-3d-white-bg',
  name: '3D白底图',
  icon: '🧊',
  category: '目录图',
  purpose: 'main',
  productCategory: 'general',
  thumbnail: {
    title: '3D',
    subtitle: 'Studio render',
    tone: 'blue',
    layout: 'product',
  },
  description: '通用产品 3D 白底主图，保留已有模板。',
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '请输入产品名称' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：保持原图材质，正面自然立体展示' },
  ],
};
