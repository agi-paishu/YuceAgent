import type { FixedTemplateDefinition } from './types';
import travelMountainPortraitMainPreview from '../../assets/fixed-templates/travel-mountain-portrait-main-preview.jpg';
import travelMountainPortraitMainThumb from '../../assets/fixed-templates/travel-mountain-portrait-main-thumb.jpg';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const travelMountainPortraitMainTemplate: FixedTemplateDefinition = {
  id: 'travel-mountain-portrait-main',
  mode: 'fixed-travel-mountain-portrait-main',
  name: '山谷旅行人像主图',
  icon: '△',
  category: '主图',
  purpose: 'main',
  productCategory: 'apparel',
  thumbnail: {
    title: 'TRAVEL',
    subtitle: 'Mountain portrait',
    tone: 'green',
    layout: 'poster',
    imageSrc: travelMountainPortraitMainThumb,
    previewImageSrc: travelMountainPortraitMainPreview,
  },
  description: '电影级山谷旅行人像主图，适合户外服装、旅行穿搭、防晒衣、冲锋衣等商品展示。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'imageSourceType',
      label: '上传图类型',
      type: 'select',
      required: true,
      default: '白底图',
      options: ['白底图', '人物图'],
    },
    { key: 'productName', label: '服装/产品名称', type: 'text', required: true, placeholder: '例如：冲锋衣 / 防晒衣 / 旅行连衣裙 / 户外套装' },
    {
      key: 'subjectStyle',
      label: '人物参数',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女性旅行模特', '男性旅行模特', '东亚女性', '东亚男性', '欧美女性', '欧美男性', CUSTOM_OPTION],
      visibleWhen: { field: 'imageSourceType', equals: '白底图' },
    },
    {
      key: 'outfitStyle',
      label: '人物穿着',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '户外机能穿搭', '轻奢旅行穿搭', '清爽夏季旅行穿搭', '秋冬山野穿搭', CUSTOM_OPTION],
      visibleWhen: { field: 'imageSourceType', equals: '白底图' },
    },
    {
      key: 'poseStyle',
      label: '人物姿态',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '双臂伸展靠栏杆', '自然倚靠栏杆', '侧头远望', '背影望山谷', '行走感回头', CUSTOM_OPTION],
    },
    {
      key: 'sceneStyle',
      label: '山谷场景',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '翡翠山谷', '云海山脊', '热带绿植山谷', '高山观景台', CUSTOM_OPTION],
    },
    {
      key: 'lightingMood',
      label: '光线氛围',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '黄金时刻阳光射线', '体积光云层', 'HDR电影光', '蓝天暖云对比', CUSTOM_OPTION],
    },
    {
      key: 'compositionStyle',
      label: '构图',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '广角沉浸构图', '3:4主图构图', '人物前景山谷背景', '电影级远景层次', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：保留服装颜色，人物不要太小，山谷要开阔，衣服细节需要清楚',
    },
  ],
};
