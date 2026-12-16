import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const luxuryCommercialProductMainTemplate: FixedTemplateDefinition = {
  id: 'luxury-commercial-product-main',
  mode: 'fixed-luxury-commercial-product-main',
  name: '高端商业产品主图',
  icon: '◆',
  category: '主图',
  purpose: 'main',
  productCategory: 'general',
  thumbnail: {
    title: 'HERO',
    subtitle: 'Luxury product',
    tone: 'warm',
    layout: 'product',
  },
  description: '通用高端商业产品广告主图，适合美妆、护肤、食品、数码、家居、包装类产品的英雄主视觉。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productType',
      label: '产品类型',
      type: 'text',
      required: true,
      placeholder: '例如：精华液 / 香水 / 咖啡罐 / 蓝牙音箱 / 礼盒包装',
    },
    {
      key: 'productDisplayStyle',
      label: '产品展示方式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '竖直站立', '台面中心展示', '悬浮英雄展示', '组合陈列', '微距特写', CUSTOM_OPTION],
    },
    {
      key: 'sceneStyle',
      label: '场景风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '纯净摄影棚', '极简高端台面', '湿润反光表面', '奢华材质台座', '现代科技空间', CUSTOM_OPTION],
    },
    {
      key: 'backgroundColor',
      label: '背景色调',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '纯净白色', '冰蓝色', '米白色', '银灰色', '黑金色', '品牌色渐变', CUSTOM_OPTION],
    },
    {
      key: 'visualElements',
      label: '视觉元素',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '液体飞溅', '泡沫水滴', '雾气光晕', '植物成分', '矿物颗粒', '克制无元素', CUSTOM_OPTION],
    },
    {
      key: 'sellingPointStyle',
      label: '卖点表达',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '清爽补水', '修护功效', '天然成分', '科技专业', '奢华质感', '轻盈洁净', CUSTOM_OPTION],
    },
    {
      key: 'ingredientVisualStyle',
      label: '成分可视化',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '水润液体', '植物萃取', '科技粒子', '矿物晶体', '光感能量', '不强调成分', CUSTOM_OPTION],
    },
    {
      key: 'cameraStyle',
      label: '镜头语言',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '英雄镜头', '微距产品特写', '视平线产品摄影', '轻微俯拍', '轻微仰拍', CUSTOM_OPTION],
    },
    {
      key: 'lightingStyle',
      label: '光影风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '柔和棚拍光', '通透高光', '轮廓光强化', '渐变背景光', '奢华暗调光', CUSTOM_OPTION],
    },
    {
      key: 'visualStyle',
      label: '整体风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高端商业产品摄影', '奢华品牌广告', '现代极简主视觉', '科技感产品大片', '杂志封面级产品图', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考图作为构图参考，产品瓶身必须完整，不要文字，不要遮挡 Logo',
    },
  ],
};
