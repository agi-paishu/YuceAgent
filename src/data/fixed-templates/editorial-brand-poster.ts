import type { FixedTemplateDefinition } from './types';
import editorialBrandPosterPreview from '../../assets/fixed-templates/editorial-brand-poster-preview.jpg';
import editorialBrandPosterThumb from '../../assets/fixed-templates/editorial-brand-poster-thumb.jpg';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const editorialBrandPosterTemplate: FixedTemplateDefinition = {
  id: 'editorial-brand-poster',
  mode: 'fixed-editorial-brand-poster',
  name: '高端社论品牌海报',
  icon: '▣',
  category: '海报',
  purpose: 'poster',
  productCategory: ['general', 'apparel'],
  thumbnail: {
    title: 'EDITORIAL',
    subtitle: 'Luxury poster',
    tone: 'green',
    layout: 'poster',
    imageSrc: editorialBrandPosterThumb,
    previewImageSrc: editorialBrandPosterPreview,
  },
  description: '高端现代社论品牌海报，适合时尚、生活方式和品牌活动主视觉。',
  supportsSmartExtract: true,
  fields: [
    { key: 'heroLetter', label: '主视觉字母', type: 'text', required: true, placeholder: '例如：R' },
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：设计师手袋 / 香水 / 外套' },
    {
      key: 'posterTheme',
      label: '海报主题',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '社论时尚', '高端生活方式', '品牌活动', '现代艺术', CUSTOM_OPTION],
    },
    {
      key: 'palette',
      label: '调色板',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '绿色单色', '黑白单色', '米白中性', '冷灰高级', CUSTOM_OPTION],
    },
    {
      key: 'productPlacement',
      label: '产品呈现方式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '前景主体', '模特手持', '与穿搭融合', '家具旁静物', CUSTOM_OPTION],
    },
    {
      key: 'subjectStyle',
      label: '人物主体',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女性坐姿', '女性站姿', '男性坐姿', '男性站姿', '无人物纯产品', CUSTOM_OPTION],
    },
    {
      key: 'layoutStyle',
      label: '版式结构',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '巨大字母背景', '非对称前景', '宽留白杂志', '极简几何', CUSTOM_OPTION],
    },
    {
      key: 'typographyStyle',
      label: '辅助文字风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '极简英文社论', '中文短句海报', '小型杂志信息', '无文字', CUSTOM_OPTION],
    },
    {
      key: 'headlineText',
      label: '主标题文字',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '自动生成中文立体主标题', '自动生成英文立体主标题', '不显示主标题', CUSTOM_OPTION],
    },
    {
      key: 'subheadlineText',
      label: '副标题文字',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '自动生成中文立体副标题', '自动生成英文立体副标题', '不显示副标题', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考用户输入的提示词，产品必须清晰可见，保留真实颜色',
    },
  ],
};
