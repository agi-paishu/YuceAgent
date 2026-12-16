import type { FixedTemplateDefinition } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';

export const fashionEditorialSeatedDetailTemplate: FixedTemplateDefinition = {
  id: 'fashion-editorial-seated-detail',
  mode: 'fixed-fashion-editorial-seated-detail',
  name: '高质感坐姿场景展示',
  icon: '◩',
  category: '详情页',
  purpose: 'detail',
  productCategory: 'general',
  thumbnail: {
    title: 'SEATED',
    subtitle: 'Editorial detail',
    tone: 'dark',
    layout: 'detail',
  },
  description: '高质感时尚社论坐姿人像详情页模块，适合服装、鞋履、包袋、配饰等产品的高级场景展示。',
  supportsSmartExtract: true,
  fields: [
    {
      key: 'productType',
      label: '产品类型',
      type: 'text',
      required: true,
      placeholder: '例如：高跟鞋 / 连衣裙 / 皮包 / 耳饰 / 西装外套',
    },
    {
      key: 'modelPerson',
      label: '人物设定',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '女模特', '男模特', '成熟女性模特', '年轻时尚模特', '冷峻高级模特', CUSTOM_OPTION],
    },
    {
      key: 'productDisplayStyle',
      label: '产品展示方式',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '穿在模特身上', '手持展示', '近景突出产品', '鞋履前景展示', '包袋自然搭配', CUSTOM_OPTION],
    },
    {
      key: 'poseStyle',
      label: '姿势动作',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '低角度坐姿', '放松斜靠坐姿', '腿部自然前景', '优雅手部姿态', '自信时尚坐姿', CUSTOM_OPTION],
    },
    {
      key: 'sceneStyle',
      label: '场景空间',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '简约客厅', '高层公寓窗边', '豪华酒店卧室', '现代暗调内饰', '精致影棚空间', CUSTOM_OPTION],
    },
    {
      key: 'seatStyle',
      label: '座位类型',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '现代单椅', '低矮沙发', '床边坐姿', '皮质扶手椅', '简约长凳', CUSTOM_OPTION],
    },
    {
      key: 'cameraStyle',
      label: '镜头构图',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '低角度正前方', '低角度左前方', '低角度右前方', '半身到全身构图', '产品前景强化', CUSTOM_OPTION],
    },
    {
      key: 'lightingStyle',
      label: '光影色调',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '柔和室内暖光', '落日窗光', '中性温暖社论色调', '暗调灰色时尚色调', '干净商业棚拍光', CUSTOM_OPTION],
    },
    {
      key: 'visualStyle',
      label: '整体风格',
      type: 'select',
      default: SMART_OPTION,
      options: [SMART_OPTION, '高端时尚社论', '商业女性时尚广告', '奢华生活方式肖像', '现代品牌宣传大片', '克制高级杂志摄影', CUSTOM_OPTION],
    },
    {
      key: 'extraRequirement',
      label: '补充要求',
      type: 'textarea',
      placeholder: '可选，例如：参考图作为姿势参考，产品以产品图为准，不要文字，鞋履必须清晰完整',
    },
  ],
};
