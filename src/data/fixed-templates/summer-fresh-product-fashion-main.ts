import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const summerFreshProductFashionMainTemplate: FixedTemplateDefinition = {
  id: 'summer-fresh-product-fashion-main',
  mode: 'fixed-summer-fresh-product-fashion-main',
  name: '夏日清爽人物广告主图',
  icon: '◍',
  category: '主图',
  purpose: 'main',
  productCategory: 'general',
  thumbnail: {
    title: 'SUMMER',
    subtitle: 'Fresh model ad',
    tone: 'green',
    layout: 'poster',
  },
  description: '夏日清爽活力人物商业广告主图，适合服装、鞋履、包袋、配饰、饮品、美妆和年轻化产品。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productType',
      label: '产品类型',
      type: 'text',
      required: true,
      placeholder: '例如：防晒衣 / 运动鞋 / 手提包 / 饮品 / 精华液 / 墨镜',
    },
    {
      key: 'modelPerson',
      label: '人物设定',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女模特', '男模特', '青年潮流模特', '夏日活力模特', '运动时尚模特', CUSTOM_OPTION],
    },
    {
      key: 'productDisplayStyle',
      label: '产品展示方式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '穿着展示', '手持展示', '搭配展示', '使用中展示', '产品装置强化', CUSTOM_OPTION],
    },
    {
      key: 'backgroundColor',
      label: '场景色调',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '薄荷绿', '浅绿冰白', '清爽蓝白', '夏日亮色渐变', '品牌主色协调', CUSTOM_OPTION],
    },
    {
      key: 'visualElements',
      label: '辅助元素',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '冰块水滴', '水泡冷凝', '果片清爽感', '透明装饰元素', '液体飞溅', '克制无元素', CUSTOM_OPTION],
    },
    {
      key: 'cameraStyle',
      label: '镜头构图',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '正面英雄镜头', '轻微低机位', '全身广告构图', '产品装置同框', '时尚宣传角度', CUSTOM_OPTION],
    },
    {
      key: 'lightingStyle',
      label: '光影风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '清爽棚拍光', '明亮柔光', '通透轮廓光', '夏日高光', '干净反射光', CUSTOM_OPTION],
    },
    {
      key: 'visualStyle',
      label: '整体风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '夏日清爽品牌大片', '年轻活力商业广告', '高端时尚人物广告', '电商可投放主视觉', '清新产品宣传图', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考图作为姿势参考，产品装置必须由产品图主体提取，不要文字，不要遮挡 Logo',
    },
  ],
};
