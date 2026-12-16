import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const sportFashionDynamicMainTemplate: FixedTemplateDefinition = {
  id: 'sport-fashion-dynamic-main',
  mode: 'fixed-sport-fashion-dynamic-main',
  name: '运动时尚动态主图',
  icon: '▰',
  category: '主图',
  purpose: 'main',
  productCategory: 'general',
  thumbnail: {
    title: 'SPORT',
    subtitle: 'Dynamic fashion',
    tone: 'blue',
    layout: 'poster',
  },
  description: '高端商业运动时尚广告主图，适合服装、鞋子、包袋、配饰等动态模特展示。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productType',
      label: '产品类型',
      type: 'text',
      required: true,
      placeholder: '例如：冲锋衣 / 运动鞋 / 腰包 / 瑜伽套装 / 潮流外套',
    },
    {
      key: 'modelStyle',
      label: '模特类型',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女性模特', '男性模特', '中性模特', '青年潮流模特', '运动广告模特', CUSTOM_OPTION],
    },
    {
      key: 'poseStyle',
      label: '动作姿势',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '街头舞蹈动态', '运动奔跑感', '跳跃定格', '自信站姿', '走秀步态', CUSTOM_OPTION],
    },
    {
      key: 'adStyle',
      label: '广告风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '运动时尚大片', '街头潮流广告', '高级杂志封面', '多彩活力广告', '极简棚拍广告', CUSTOM_OPTION],
    },
    {
      key: 'backgroundStrategy',
      label: '背景颜色策略',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '根据产品主色智能匹配', '纯白背景', '彩色渐变背景', '高级灰背景', '品牌色背景', CUSTOM_OPTION],
    },
    {
      key: 'colorStrategy',
      label: '色彩策略',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高对比撞色', '同色系高级感', '明亮活力色彩', '低饱和杂志感', CUSTOM_OPTION],
    },
    {
      key: 'doodleStyle',
      label: '涂鸦元素',
      type: 'select',
      default: '智能添加',
      options: ['智能添加', '少量速度线', '几何图案', '手绘运动符号', '品牌感线条装饰', CUSTOM_OPTION],
    },
    {
      key: 'compositionStyle',
      label: '镜头构图',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '全身居中', '全身偏左留文案区', '全身偏右留文案区', '低机位动感', '杂志封面构图', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：色彩更有冲击力，动作更有活力，产品轮廓必须清楚，不要文字',
    },
  ],
};
