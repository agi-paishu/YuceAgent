import type { FixedTemplateDefinition } from './types';
import apparelCollageMainPreview from '../../assets/fixed-templates/apparel-collage-main-preview.jpg';
import apparelCollageMainThumb from '../../assets/fixed-templates/apparel-collage-main-thumb.jpg';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const apparelCollageMainTemplate: FixedTemplateDefinition = {
  id: 'apparel-collage-main',
  mode: 'fixed-apparel-collage-main',
  name: '五姿势穿搭主图',
  icon: '▥',
  category: '主图',
  purpose: 'main',
  productCategory: 'apparel',
  thumbnail: {
    title: 'LOOKBOOK',
    subtitle: '5 poses collage',
    tone: 'warm',
    layout: 'grid',
    imageSrc: apparelCollageMainThumb,
    previewImageSrc: apparelCollageMainPreview,
  },
  description: '同一模特五姿势服装拼贴主图，适合服装款式展示、穿搭主图和韩系画册风商品图。',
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
    { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：羊毛大衣 / 针织开衫 / 连衣裙' },
    {
      key: 'subjectStyle',
      label: '模特主体',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '韩国女性', '东亚女性', '欧美女性', '男性模特', '中性模特', CUSTOM_OPTION],
      visibleWhen: { field: 'imageSourceType', equals: '白底图' },
    },
    {
      key: 'sceneStyle',
      label: '场景风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '暖阳公寓', '奶油风室内', '韩系工作室', '现代家居', CUSTOM_OPTION],
    },
    {
      key: 'collageLayout',
      label: '拼贴布局',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '对角白边拼贴', '杂志拼贴', '主图加细节', '五宫格拼贴', CUSTOM_OPTION],
    },
    {
      key: 'shotMix',
      label: '镜头组合',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '全身为主', '半身加特写', '细节褶皱重点', '均衡展示', CUSTOM_OPTION],
    },
    {
      key: 'lightingMood',
      label: '光线氛围',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '金色时段', '柔和窗光', '电影暖光', '明亮自然光', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：保留衣服颜色，不要夸张姿势，边框不要遮挡服装',
    },
  ],
};
