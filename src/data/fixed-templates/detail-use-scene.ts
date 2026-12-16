import type { FixedTemplateDefinition } from './types';

export const detailUseSceneTemplate: FixedTemplateDefinition = {
  id: 'detail-use-scene',
  mode: 'fixed-detail-use-scene',
  name: '详情页使用场景图',
  icon: '🏞️',
  category: '详情页',
  purpose: 'detail',
  productCategory: 'general',
  thumbnail: {
    title: 'SCENE',
    subtitle: 'Lifestyle use',
    tone: 'warm',
    layout: 'detail',
  },
  description: '根据产品图生成真实使用场景图，展示产品在生活或消费场景中的价值。',
  supportsSmartExtract: true,
  fields: [
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：通勤托特包' },
    { key: 'focusPoint', label: '场景重点', type: 'textarea', enableToggle: true, placeholder: '可智能提取，例如：通勤、户外、居家、送礼、穿搭' },
    { key: 'detailStyle', label: '详情页风格', type: 'text', placeholder: '可选，例如：自然生活方式 / 轻奢室内 / 城市通勤' },
    { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：参考图的场景氛围，产品必须清晰可见' },
  ],
};
