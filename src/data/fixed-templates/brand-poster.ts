import type { FixedTemplateDefinition } from './types';

export const brandPosterTemplate: FixedTemplateDefinition = {
  id: 'brand-poster',
  mode: 'fixed-brand-poster',
  name: '品牌海报',
  icon: '🏷️',
  category: '广告图',
  purpose: 'poster',
  productCategory: 'general',
  thumbnail: {
    title: 'POSTER',
    subtitle: 'Brand visual',
    tone: 'dark',
    layout: 'poster',
  },
  description: '品牌感主视觉海报，适合新品发布和活动投放。',
  supportsSmartExtract: true,
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：法式连衣裙' },
    { key: 'brandName', label: '品牌名称', type: 'text', placeholder: '例如：AURORA' },
    { key: 'headline', label: '主标题', type: 'text', enableToggle: true, placeholder: '可智能提取，例如：春夏新品上市' },
    { key: 'subheadline', label: '副标题', type: 'text', enableToggle: true, placeholder: '可智能提取，例如：轻盈、柔软、自然垂坠' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：极简高级、杂志封面感' },
  ],
};
