import type { FixedTemplateDefinition } from './types';
import popArtBeautyCoverPreview from '../../assets/fixed-templates/pop-art-beauty-cover-preview.jpg';
import popArtBeautyCoverThumb from '../../assets/fixed-templates/pop-art-beauty-cover-thumb.jpg';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const popArtBeautyCoverTemplate: FixedTemplateDefinition = {
  id: 'pop-art-beauty-cover',
  mode: 'fixed-pop-art-beauty-cover',
  name: '流行艺术美容杂志封面',
  icon: '◉',
  category: '海报',
  purpose: 'poster',
  productCategory: 'apparel',
  thumbnail: {
    title: 'POP',
    subtitle: 'Beauty cover',
    tone: 'warm',
    layout: 'poster',
    imageSrc: popArtBeautyCoverThumb,
    previewImageSrc: popArtBeautyCoverPreview,
  },
  description: '超现实主义流行艺术奢侈美容杂志封面，适合服装、穿搭和人物封面海报。',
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
    { key: 'coverTitle', label: '封面标题文字', type: 'text', required: true, placeholder: '例如：NEW POP / 光彩登场' },
    { key: 'productName', label: '服装/产品名称', type: 'text', required: true, placeholder: '例如：亮面短夹克 / 高腰连衣裙' },
    {
      key: 'subjectStyle',
      label: '人物主体',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '韩国女性', '东亚女性', '欧美女性', CUSTOM_OPTION],
    },
    {
      key: 'hairstyle',
      label: '发型',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '光滑高马尾', '短发', '湿发背头', '波浪长发', CUSTOM_OPTION],
    },
    {
      key: 'hairTipColor',
      label: '发尾颜色',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '钴蓝色', '樱桃红', '金色', '紫色', CUSTOM_OPTION],
    },
    {
      key: 'makeupStyle',
      label: '妆容风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '图形流行艺术妆容', '浓黑眼线点缀', '卡通平滑腮红圆圈', '樱桃红光泽嘴唇', CUSTOM_OPTION],
    },
    {
      key: 'backgroundPalette',
      label: '背景配色',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '主黄色到纯白', '红白半色调', '蓝黄撞色', '黑黄高反差', CUSTOM_OPTION],
    },
    {
      key: 'titleStyle',
      label: '标题风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '粗体描边图形标题', '漫画爆炸字', '奢侈杂志封面标题', '复古流行艺术标题', CUSTOM_OPTION],
    },
    {
      key: 'accessoryStyle',
      label: '配饰风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '铬球耳环和黄金手镯', '极简金属配饰', '夸张杂志配饰', '无配饰', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：保留红色外套，不要改变人物脸型，标题放在画面上方',
    },
  ],
};
