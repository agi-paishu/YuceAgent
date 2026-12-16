import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const universalDetailPageLongTemplate: FixedTemplateDefinition = {
  id: 'universal-detail-page-long',
  mode: 'fixed-universal-detail-page-long',
  name: '通用详情页长图',
  icon: '▤',
  category: '详情页',
  purpose: 'detail',
  productCategory: 'general',
  thumbnail: {
    title: 'DETAIL',
    subtitle: 'Long page',
    tone: 'light',
    layout: 'detail',
  },
  description: '通用电商产品详情页长图，支持从产品资料、参数图和参考图中提取卖点、参数、场景和模块信息。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productName',
      label: '产品名称',
      type: 'text',
      required: true,
      placeholder: '例如：便携榨汁杯 / 男士冲锋衣 / 无线蓝牙耳机 / 保湿精华液',
    },
    {
      key: 'brandName',
      label: '品牌名称',
      type: 'text',
      placeholder: '可选，例如：AURORA / 语策Agent优选',
    },
    {
      key: 'productData',
      label: '产品资料',
      type: 'textarea',
      placeholder: '可选，可输入参数、卖点、材质、规格、适用场景、目标人群；也可上传参数图/详情图作为参考图提取',
    },
    {
      key: 'detailPageStyle',
      label: '详情页风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高端品牌官网', '电商平台详情页', '小红书种草风', '科技参数风', '生活方式风', CUSTOM_OPTION],
    },
    {
      key: 'productDisplayStyle',
      label: '产品展示方式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '首屏大产品主视觉', '多角度产品展示', '细节特写展示', '场景化展示', '图文混排展示', CUSTOM_OPTION],
    },
    {
      key: 'layoutStyle',
      label: '信息布局',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '分段式长图', '卡片模块布局', '左右图文混排', '三栏卖点布局', '参数表模块', CUSTOM_OPTION],
    },
    {
      key: 'colorStrategy',
      label: '色彩策略',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '匹配产品主色', '品牌色统一', '浅色干净', '深色高级', '高对比信息层级', CUSTOM_OPTION],
    },
    {
      key: 'sceneMood',
      label: '场景氛围',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '商业摄影棚', '真实生活方式', '科技空间', '家居场景', '户外场景', CUSTOM_OPTION],
    },
    {
      key: 'iconStyle',
      label: '图标风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '极简线性图标', '品牌信息卡图标', '科技参数图标', '圆角功能图标', '不强调图标', CUSTOM_OPTION],
    },
    {
      key: 'modelDisplayStyle',
      label: '模特展示',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '不展示模特', '局部手持展示', '真人使用场景', '试穿佩戴展示', '人物生活方式场景', CUSTOM_OPTION],
    },
    {
      key: 'lightingStyle',
      label: '光影质感',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高端摄影棚光', '明亮生活光', '科技暗调光效', '柔和美妆光', '自然家居光', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考图是参数图，需要提取参数；不要编造数值；文字要清晰可读',
    },
  ],
};
