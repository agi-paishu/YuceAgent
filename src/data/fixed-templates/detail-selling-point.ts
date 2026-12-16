import type { FixedTemplateDefinition } from './types';

export const detailSellingPointTemplate: FixedTemplateDefinition = {
  id: 'detail-selling-point',
  mode: 'fixed-detail-selling-point',
  name: '详情页核心卖点图',
  icon: '💎',
  category: '详情页',
  purpose: 'detail',
  productCategory: 'general',
  thumbnail: {
    title: 'SELL',
    subtitle: 'Key benefit',
    tone: 'purple',
    layout: 'detail',
  },
  description: '生成详情页单屏核心卖点图，突出一个最强购买理由。',
  supportsSmartExtract: true,
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：轻薄防晒外套' },
    { key: 'focusPoint', label: '核心卖点', type: 'textarea', enableToggle: true, placeholder: '可智能提取，例如：轻薄透气、防晒、显瘦版型' },
    { key: 'detailStyle', label: '详情页风格', type: 'text', placeholder: '可选，例如：科技感 / 高级灰 / 轻奢电商风' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：重点表现面料纹理和穿着舒适感' },
  ],
};
