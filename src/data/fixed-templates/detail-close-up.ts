import type { FixedTemplateDefinition } from './types';

export const detailCloseUpTemplate: FixedTemplateDefinition = {
  id: 'detail-close-up',
  mode: 'fixed-detail-close-up',
  name: '详情页细节特写图',
  icon: '🔍',
  category: '详情页',
  purpose: 'detail',
  productCategory: 'general',
  thumbnail: {
    title: 'DETAIL',
    subtitle: 'Close-up proof',
    tone: 'light',
    layout: 'detail',
  },
  description: '生成材质、工艺、结构等细节特写图，适合详情页中段说明。',
  supportsSmartExtract: true,
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：牛仔阔腿裤' },
    { key: 'focusPoint', label: '特写重点', type: 'textarea', enableToggle: true, placeholder: '可智能提取，例如：面料纹理、走线、五金、瓶身质感' },
    { key: 'detailStyle', label: '详情页风格', type: 'text', placeholder: '可选，例如：微距棚拍 / 干净白底 / 高级质感' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：不要出现手，保持产品颜色准确' },
  ],
};
