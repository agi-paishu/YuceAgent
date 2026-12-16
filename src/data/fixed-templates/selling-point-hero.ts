import type { FixedTemplateDefinition } from './types';

export const sellingPointHeroTemplate: FixedTemplateDefinition = {
  id: 'selling-point-hero',
  mode: 'fixed-selling-point-hero',
  name: '卖点主视觉',
  icon: '💡',
  category: '广告图',
  purpose: 'ad',
  productCategory: 'general',
  thumbnail: {
    title: 'HERO',
    subtitle: 'Selling point',
    tone: 'purple',
    layout: 'poster',
  },
  description: '围绕一个核心卖点做强转化主视觉。',
  supportsSmartExtract: true,
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：高腰阔腿裤' },
    { key: 'focusPoint', label: '核心卖点', type: 'textarea', enableToggle: true, placeholder: '可智能提取，例如：显瘦、高腰、垂感强、不易皱' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：突出面料垂坠感' },
  ],
};
