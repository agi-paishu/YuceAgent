import type { FixedTemplateDefinition } from './types';
import blackGoldFashionCoverPreview from '../../assets/fixed-templates/black-gold-fashion-cover-preview.jpg';
import blackGoldFashionCoverThumb from '../../assets/fixed-templates/black-gold-fashion-cover-thumb.jpg';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const blackGoldFashionCoverTemplate: FixedTemplateDefinition = {
  id: 'black-gold-fashion-cover',
  mode: 'fixed-black-gold-fashion-cover',
  name: '黑金奢华时尚杂志封面',
  icon: '◆',
  category: '海报',
  purpose: 'poster',
  productCategory: 'apparel',
  thumbnail: {
    title: 'LUXE',
    subtitle: 'Fashion cover',
    tone: 'dark',
    layout: 'poster',
    imageSrc: blackGoldFashionCoverThumb,
    previewImageSrc: blackGoldFashionCoverPreview,
  },
  description: '黑金翡翠奢华时尚杂志封面，适合高定服装、礼服、大衣和高级品牌人物海报。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'imageSourceType',
      label: '上传图类型',
      type: 'select',
      required: true,
      default: '人物图',
      options: ['人物图', '白底图'],
    },
    { key: 'brandName', label: '品牌名', type: 'text', required: true, placeholder: '例如：RUCHI / 语策Agent高级定制' },
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：黑色礼服 / 高定大衣 / 丝绒西装' },
    {
      key: 'subjectStyle',
      label: '模特主体',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女性高定模特', '男性高定模特', '冷艳东亚模特', '欧美高级模特', CUSTOM_OPTION],
      visibleWhen: { field: 'imageSourceType', equals: '白底图' },
    },
    {
      key: 'headlineText',
      label: '主标题文字',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '自动生成中文主标题', '自动生成英文主标题', '不显示主标题', CUSTOM_OPTION],
    },
    {
      key: 'subheadlineText',
      label: '副标题文字',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '自动生成金色副标题', '自动生成英文副标题', '不显示副标题', CUSTOM_OPTION],
    },
    {
      key: 'editorialText',
      label: '小型社论文字',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '极简奢侈品社论短字', '高级刊物详情短字', '不显示小型文字', CUSTOM_OPTION],
    },
    {
      key: 'coverPalette',
      label: '封面调色',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '黑金翡翠', '深黑金色', '黑红戏剧', '深紫金色', CUSTOM_OPTION],
    },
    {
      key: 'poseStyle',
      label: '姿势气质',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '充满力量感', '优雅站姿', '动感社论', '冷艳高定', CUSTOM_OPTION],
    },
    {
      key: 'layoutStyle',
      label: '杂志版式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, 'Vogue级封面', '极简奢华', '满版标题', '品牌大字背景', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：保留参考人物脸型，品牌大字放在模特身后，不要年份和价格',
    },
  ],
};
