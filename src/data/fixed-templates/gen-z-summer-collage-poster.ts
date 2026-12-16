import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const genZSummerCollagePosterTemplate: FixedTemplateDefinition = {
  id: 'gen-z-summer-collage-poster',
  mode: 'fixed-gen-z-summer-collage-poster',
  name: '夏季九宫格拼贴海报',
  icon: '▦',
  category: '海报',
  purpose: 'poster',
  productCategory: 'general',
  thumbnail: {
    title: '3x3',
    subtitle: 'Gen Z summer',
    tone: 'purple',
    layout: 'grid',
  },
  description: 'Z世代夏季3x3照片碎片拼贴商业海报，适合年轻化产品、服装、鞋包、配饰和社媒广告。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productType',
      label: '产品类型',
      type: 'text',
      required: true,
      placeholder: '例如：运动鞋 / 防晒衣 / 双肩包 / 墨镜 / 连衣裙 / 夏季套装',
    },
    {
      key: 'modelPerson',
      label: '模特人物',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '男模特', '女模特', CUSTOM_OPTION],
    },
    {
      key: 'collageStyle',
      label: '九宫格画面风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, 'Z世代夏季拼贴', 'Pinterest剪贴簿', 'Instagram照片碎片', '清爽品牌广告', '高活力社媒广告', CUSTOM_OPTION],
    },
    {
      key: 'actionRhythm',
      label: '动作节奏',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '活力抓拍', '运动跳跃', '自然大笑', '自拍互动', '产品展示动作', CUSTOM_OPTION],
    },
    {
      key: 'backgroundColor',
      label: '背景色彩',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '清爽蓝白', '夏季亮色', '品牌主色协调', '浅灰白棚拍', '高对比撞色', CUSTOM_OPTION],
    },
    {
      key: 'colorStrategy',
      label: '色彩策略',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高活力夏季色彩', '高对比撞色', '清爽蓝白色调', '低饱和高级感', '品牌主色协调', CUSTOM_OPTION],
    },
    {
      key: 'doodleStyle',
      label: '涂鸦装饰',
      type: 'select',
      default: '智能添加',
      options: ['智能添加', '箭头曲线', '星星闪光', '速度线', '手写符号', CUSTOM_OPTION],
    },
    {
      key: 'textStrategy',
      label: '文字策略',
      type: 'select',
      default: '无文字',
      options: ['无文字', '少量英文短句', '手写贴纸短句', '智能添加短句', CUSTOM_OPTION],
    },
    {
      key: 'cameraStyle',
      label: '镜头语言',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '广角抓拍', '自拍视角', '产品前景强化', '杂志拼贴构图', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考图作为人物参考，服装以产品图为准，九宫格要更清爽，不要中文文字',
    },
  ],
};
