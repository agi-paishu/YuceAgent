import type { FixedTemplateDefinition } from '../../data/fixed-templates';
import type { SmartPromptMode, SmartTemplatePreset, SmartTemplateType } from './types';

const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';
const NO_TEXT_OPTION = '无文字';
const AUTO_SELLING_TEXT_OPTION = '自动生成少量中文卖点';
const MANUAL_SELLING_TEXT_OPTION = '手动输入少量中文卖点';
const HEADLINE_SELLING_TEXT_OPTION = '标题+卖点';
const CUSTOM_TEXT_LANGUAGE_OPTION = '自定义语言';
const TEXT_LANGUAGE_OPTIONS = ['中文', '英文', CUSTOM_TEXT_LANGUAGE_OPTION];
export const PERSON_REFERENCE_IMAGE_OPTION = '人物参考图';
export const BACKGROUND_REFERENCE_IMAGE_OPTION = '背景图参考';
export const SMART_PERSON_SETTING_OPTIONS = [SMART_OPTION, '无人物', '女模特', '男模特', '手部展示', PERSON_REFERENCE_IMAGE_OPTION, CUSTOM_OPTION];
export const SMART_BACKGROUND_REFERENCE_OPTIONS = [SMART_OPTION, '摄影棚', '生活方式场景', '品牌色背景', '户外清爽', '高级室内', BACKGROUND_REFERENCE_IMAGE_OPTION, CUSTOM_OPTION];
const MAIN_COMMERCIAL_TASK_OPTIONS = [SMART_OPTION, '商品首图', '商品首图+卖点', '人物/使用展示', '场景种草主图', '品牌广告主视觉', '直播/社媒封面', CUSTOM_OPTION];
const MAIN_IMAGE_STRUCTURE_OPTIONS = [SMART_OPTION, '单主体中心构图', '产品+人物展示', '产品+真实场景', '产品+卖点信息', '满版商业主视觉', '左文右图', '上文下图', '局部细节辅助', CUSTOM_OPTION];
const MAIN_INFORMATION_SYSTEM_OPTIONS = [SMART_OPTION, '产品唯一主角', '产品+人物辅助展示', '产品+中文短卖点', '产品+品牌氛围', '产品+使用场景', '产品+局部信息', '无文字纯视觉', CUSTOM_OPTION];
const MAIN_TYPOGRAPHY_OPTIONS = [SMART_OPTION, '现代电商标题字', '品牌海报大字', '艺术字体主视觉', '极简无衬线', '杂志衬线', '手写贴纸字', '空间透视字', '电商信息标签', '背景海报大字', CUSTOM_OPTION];
const POSTER_INFORMATION_SYSTEM_OPTIONS = [SMART_OPTION, '产品+主标题', '产品+活动利益点', '产品+价格/优惠信息', '产品+人物互动', '产品+品牌识别', '产品+社媒种草文案', '产品+菜单/价目', '产品+标签贴纸组', '纯视觉产品KV', CUSTOM_OPTION];
const DETAIL_INFORMATION_SYSTEM_OPTIONS = [SMART_OPTION, '产品首屏标题系统', '产品+卖点信息卡', '产品+局部标注系统', '产品+场景说明系统', '产品+参数表格系统', '产品+图标短标签', '产品+背景大字', '少文字视觉详情页', CUSTOM_OPTION];
export const DEFAULT_DETAIL_SECTIONS = 'productHero,productDetail,sceneShowcase';

export const SMART_DETAIL_SECTION_OPTIONS = [
  {
    key: 'productHero',
    label: '产品主视觉详情页',
    shortLabel: '主视觉',
    description: '适合作为详情页首屏，突出产品主体、标题和整体商业质感。',
  },
  {
    key: 'productCollage',
    label: '产品拼接详情页',
    shortLabel: '拼接',
    description: '用多画面拼接、局部切片或同主体组合强化产品外观识别。',
  },
  {
    key: 'productDetail',
    label: '产品细节详情页',
    shortLabel: '细节',
    description: '放大产品可见细节，用短标签和标注线展示结构、做工和局部亮点。',
  },
  {
    key: 'materialTexture',
    label: '材质质感详情页',
    shortLabel: '质感',
    description: '强化产品可见材质观感、光泽、纹理、柔软度或精致质感。',
  },
  {
    key: 'sceneShowcase',
    label: '场景展示详情页',
    shortLabel: '场景',
    description: '把产品放入商业化场景，帮助用户想象使用方式和生活方式价值。',
  },
  {
    key: 'sellingPoints',
    label: '核心卖点详情页',
    shortLabel: '卖点',
    description: '把用户提供或可安全提炼的购买理由做成信息卡、图标和短文案。',
  },
  {
    key: 'specParams',
    label: '规格参数详情页',
    shortLabel: '参数',
    description: '只在用户提供参数或上传参数图时生成具体数值、规格表和参数卡片。',
  },
] as const;

export type SmartDetailSectionKey = typeof SMART_DETAIL_SECTION_OPTIONS[number]['key'];

export const getSmartDetailSection = (key: string) =>
  SMART_DETAIL_SECTION_OPTIONS.find(section => section.key === key);

export const parseSmartDetailSections = (value: string | undefined) => {
  const raw = (value || DEFAULT_DETAIL_SECTIONS)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
  const valid = raw.filter(key => SMART_DETAIL_SECTION_OPTIONS.some(section => section.key === key));
  return valid.length > 0 ? Array.from(new Set(valid)) : DEFAULT_DETAIL_SECTIONS.split(',');
};

const TEMPLATE_TYPE_LABELS: Record<SmartTemplateType, string> = {
  main: '主图',
  white: '白底图',
  poster: '海报图',
  detail: '详情页',
  custom: '自定义模板',
};

const WHITE_CATALOG_FIXED_PROMPT = `任务：生成一张可直接用于电商平台的标准白底产品图。

输入规则：
- 必须以上传产品图或参考图中的产品主体作为唯一真实来源。
- 只提取产品主体本身；忽略人物、模特、手、背景、道具、场景、衣架、人台和非产品元素。
- 产品名称为 {{productName}}；如产品名称为空，以参考图中可见商品主体为准。

{{userExtraRequirementBlock}}

产品还原：
- 完整保留产品主体的结构、轮廓、材质、颜色、纹理、褶皱、缝线、图案、包装形态、关键设计细节和真实立体关系。
- 不得缺失产品任一部分，不得改变产品品类、颜色、材质、版型、比例或关键结构。
- 如原图中产品由人物穿戴或手持，必须完全移除人体，仅保留产品自然立体形态；需要以隐形支撑方式补全产品被人体遮挡后的合理结构。

画面要求：
- 输出类型为电商标准纯白抠图目录图，无人体展示图，不是生活方式场景图，不是摄影棚环境图。
- 背景必须为统一纯白 #FFFFFF，RGB(255,255,255)。产品之外的每一个背景像素都应接近纯白，不允许米白、奶油白、浅灰、暖色、纸面、墙面、布面、摄影棚背景、卡片背景、圆角边框、暗角或柔焦环境。
- 背景必须无渐变、无纹理、无环境、无杂色、无灰边、无边缘污染、无光斑、无装饰、无地面线条。
- 必须删除原图中的墙面、挂钩、衣架、桌面、花瓶、干花、包、布料、地面、室内环境、生活方式布景和所有非产品道具。
- 产品正面居中展示，角度为 0 度，无倾斜，完整展示产品，边距均匀，主体填充画面约 85%-90%。
- 使用均匀柔和的无环境正面光，曝光中性，仅允许产品底部极弱、柔和、干净的接触阴影；如果接触阴影会让背景变灰或变米色，则不要生成阴影。

强约束：
- 画面只允许出现一个产品主体。
- 禁止人物、模特、脸部、手、人体轮廓、透明人体、残影、可见人台、衣架、道具、文字、水印、二维码、价格标签、反射面、渐变背景、杂色背景、重复产品、背景灰边。
- 禁止米白背景、奶油色背景、暖色背景、浅灰背景、摄影棚墙面、纸张背景、布景背景、生活方式背景、阴影布景、卡片边框和圆角图片框。
- 禁止伪 3D、拉伸、畸变、塑料感、低清晰度、边缘锯齿和产品结构错误。
- 如果无法同时满足氛围感和纯白背景，必须优先满足纯白 #FFFFFF 背景，不能生成任何商业场景背景。

质量标准：
- 高分辨率、高清晰度、边缘干净、噪点为零、白平衡中性、锐化适中。
- 最终结果必须符合电商白底主图标准；如果背景不是纯白 #FFFFFF，视为失败结果。
- 直接生成最终图片，不要解释，不要输出 JSON，不要添加说明文字。`;

const SMART_PRESET_TEMPLATES: FixedTemplateDefinition[] = [
  {
    id: 'smart-main-hero-1',
    mode: 'smart-main-hero-1',
    name: '主图 1｜商业主视觉',
    icon: 'M1',
    category: '智能主图',
    purpose: 'main',
    productCategory: 'general',
    description: '根据产品图、参考图和参数生成高质感商业主图，适合商品首图或广告主视觉。',
    supportsSmartExtract: true,
    fields: [
      { key: 'productName', label: '产品名称', type: 'text', placeholder: '可选，例如：女士针织开衫 / 精华液 / 蓝牙音箱' },
      { key: 'productDescription', label: '产品图说明', type: 'textarea', placeholder: '可选，说明主图需要如何使用产品，例如：服装穿在模特身上，突出面料和版型；包包手持展示并放大五金细节。' },
      { key: 'commercialTask', label: '商业任务', type: 'select', default: SMART_OPTION, options: MAIN_COMMERCIAL_TASK_OPTIONS },
      { key: 'customCommercialTask', label: '自定义商业任务', type: 'textarea', visibleWhen: { field: 'commercialTask', equals: CUSTOM_OPTION }, placeholder: '说明这张主图要承担什么商业任务，例如商品首图、社媒封面、广告首图、活动主视觉。' },
      { key: 'mainStyle', label: '主图方向', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '高端商业主图', '人物穿搭主图', '产品场景主图', '强卖点主图', CUSTOM_OPTION] },
      { key: 'customMainStyle', label: '自定义主图方向', type: 'textarea', visibleWhen: { field: 'mainStyle', equals: CUSTOM_OPTION }, placeholder: '说明想要的主图方向、画面结构和商业目标。' },
      { key: 'imageStructure', label: '画面组织', type: 'select', default: SMART_OPTION, options: MAIN_IMAGE_STRUCTURE_OPTIONS },
      { key: 'customImageStructure', label: '自定义画面组织', type: 'textarea', visibleWhen: { field: 'imageStructure', equals: CUSTOM_OPTION }, placeholder: '说明产品、人物、文字、背景和留白如何组织，例如左文右图、产品居中、产品+真实场景。' },
      { key: 'informationSystem', label: '信息系统', type: 'select', default: SMART_OPTION, options: MAIN_INFORMATION_SYSTEM_OPTIONS },
      { key: 'customInformationSystem', label: '自定义信息系统', type: 'textarea', visibleWhen: { field: 'informationSystem', equals: CUSTOM_OPTION }, placeholder: '说明图片需要表达哪些信息，例如只展示产品、产品+卖点、产品+品牌氛围、产品+使用场景。' },
      { key: 'personSetting', label: '人物设定', type: 'select', default: SMART_OPTION, options: SMART_PERSON_SETTING_OPTIONS },
      { key: 'customPersonSetting', label: '自定义人物设定', type: 'textarea', visibleWhen: { field: 'personSetting', equals: CUSTOM_OPTION }, placeholder: '说明人物性别、年龄感、气质、动作、镜头范围等。' },
      { key: 'sceneMood', label: '背景参考', type: 'select', default: SMART_OPTION, options: SMART_BACKGROUND_REFERENCE_OPTIONS },
      { key: 'customSceneMood', label: '自定义背景参考', type: 'textarea', visibleWhen: { field: 'sceneMood', equals: CUSTOM_OPTION }, placeholder: '说明背景、空间、色调、氛围和光影方向。' },
      { key: 'referenceUsage', label: '参考图用途', type: 'textarea', placeholder: '可选，例如：参考人物姿势、背景构图、光影氛围，不改变产品外观' },
      { key: 'textStrategy', label: '文字策略', type: 'select', default: NO_TEXT_OPTION, options: [NO_TEXT_OPTION, AUTO_SELLING_TEXT_OPTION, MANUAL_SELLING_TEXT_OPTION, HEADLINE_SELLING_TEXT_OPTION, CUSTOM_OPTION] },
      { key: 'textLanguage', label: '文字语言', type: 'select', default: '中文', visibleWhen: { field: 'textStrategy', notEquals: NO_TEXT_OPTION }, options: TEXT_LANGUAGE_OPTIONS },
      { key: 'customTextLanguage', label: '自定义文字语言', type: 'text', visibleWhen: { field: 'textLanguage', equals: CUSTOM_TEXT_LANGUAGE_OPTION }, placeholder: '例如：日文 / 韩文 / 法文 / 中英双语' },
      { key: 'sellingText', label: '卖点文案', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: MANUAL_SELLING_TEXT_OPTION }, placeholder: '输入 1-3 条短卖点，每条尽量 4-12 个字。' },
      { key: 'headlineText', label: '主标题', type: 'text', visibleWhen: { field: 'textStrategy', equals: HEADLINE_SELLING_TEXT_OPTION }, placeholder: '例如：轻盈入夏 / 焕亮新肌 / 通勤新选择' },
      { key: 'supportingText', label: '辅助卖点', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: HEADLINE_SELLING_TEXT_OPTION }, placeholder: '输入 1-3 条辅助卖点或短句。' },
      { key: 'customTextStrategy', label: '自定义文字策略', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: CUSTOM_OPTION }, placeholder: '说明图片中文字写什么、放哪里、占比多少、是否需要留白。' },
      { key: 'textPresentation', label: '字体规则', type: 'select', default: SMART_OPTION, visibleWhen: { field: 'textStrategy', notEquals: NO_TEXT_OPTION }, options: MAIN_TYPOGRAPHY_OPTIONS },
      { key: 'customTextPresentation', label: '自定义字体规则', type: 'textarea', visibleWhen: { field: 'textPresentation', equals: CUSTOM_OPTION }, placeholder: '例如：背景海报大字、空间透视字、左上角粗体艺术字、右下角精致信息标签。' },
      { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：产品完整清晰，突出材质，不要文字' },
    ],
  },
  {
    id: 'smart-main-hero-2',
    mode: 'smart-main-hero-2',
    name: '主图 2｜人物场景',
    icon: 'M2',
    category: '智能主图',
    purpose: 'main',
    productCategory: 'general',
    description: '适合需要模特、真实使用场景或生活方式表达的主图版本。',
    supportsSmartExtract: true,
    fields: [
      { key: 'productName', label: '产品名称', type: 'text', placeholder: '可选，例如：运动外套 / 通勤包 / 护肤套装' },
      { key: 'productDescription', label: '产品图说明', type: 'textarea', placeholder: '可选，说明主图需要如何使用产品，例如：模特自然穿着外套，突出剪裁、颜色和面料纹理。' },
      { key: 'commercialTask', label: '商业任务', type: 'select', default: '人物/使用展示', options: MAIN_COMMERCIAL_TASK_OPTIONS },
      { key: 'customCommercialTask', label: '自定义商业任务', type: 'textarea', visibleWhen: { field: 'commercialTask', equals: CUSTOM_OPTION }, placeholder: '说明这张主图要承担什么商业任务，例如商品首图、社媒封面、广告首图、活动主视觉。' },
      { key: 'mainStyle', label: '主图方向', type: 'select', default: '人物穿搭主图', options: [SMART_OPTION, '高端商业主图', '人物穿搭主图', '产品场景主图', '强卖点主图', CUSTOM_OPTION] },
      { key: 'customMainStyle', label: '自定义主图方向', type: 'textarea', visibleWhen: { field: 'mainStyle', equals: CUSTOM_OPTION }, placeholder: '说明想要的主图方向、画面结构和商业目标。' },
      { key: 'imageStructure', label: '画面组织', type: 'select', default: '产品+人物展示', options: MAIN_IMAGE_STRUCTURE_OPTIONS },
      { key: 'customImageStructure', label: '自定义画面组织', type: 'textarea', visibleWhen: { field: 'imageStructure', equals: CUSTOM_OPTION }, placeholder: '说明产品、人物、文字、背景和留白如何组织，例如模特全身展示、产品居中、左文右图。' },
      { key: 'informationSystem', label: '信息系统', type: 'select', default: '产品+人物辅助展示', options: MAIN_INFORMATION_SYSTEM_OPTIONS },
      { key: 'customInformationSystem', label: '自定义信息系统', type: 'textarea', visibleWhen: { field: 'informationSystem', equals: CUSTOM_OPTION }, placeholder: '说明图片需要表达哪些信息，例如产品穿着效果、人物气质、短卖点、品牌氛围。' },
      { key: 'personSetting', label: '人物设定', type: 'select', default: SMART_OPTION, options: SMART_PERSON_SETTING_OPTIONS },
      { key: 'customPersonSetting', label: '自定义人物设定', type: 'textarea', visibleWhen: { field: 'personSetting', equals: CUSTOM_OPTION }, placeholder: '说明人物性别、年龄感、气质、动作、镜头范围等。' },
      { key: 'sceneMood', label: '背景参考', type: 'select', default: SMART_OPTION, options: SMART_BACKGROUND_REFERENCE_OPTIONS },
      { key: 'customSceneMood', label: '自定义背景参考', type: 'textarea', visibleWhen: { field: 'sceneMood', equals: CUSTOM_OPTION }, placeholder: '说明背景、空间、色调、氛围和光影方向。' },
      { key: 'referenceUsage', label: '参考图用途', type: 'textarea', placeholder: '可选，例如：参考人物姿势、背景构图、光影氛围，不改变产品外观' },
      { key: 'textStrategy', label: '文字策略', type: 'select', default: NO_TEXT_OPTION, options: [NO_TEXT_OPTION, AUTO_SELLING_TEXT_OPTION, MANUAL_SELLING_TEXT_OPTION, HEADLINE_SELLING_TEXT_OPTION, CUSTOM_OPTION] },
      { key: 'textLanguage', label: '文字语言', type: 'select', default: '中文', visibleWhen: { field: 'textStrategy', notEquals: NO_TEXT_OPTION }, options: TEXT_LANGUAGE_OPTIONS },
      { key: 'customTextLanguage', label: '自定义文字语言', type: 'text', visibleWhen: { field: 'textLanguage', equals: CUSTOM_TEXT_LANGUAGE_OPTION }, placeholder: '例如：日文 / 韩文 / 法文 / 中英双语' },
      { key: 'sellingText', label: '卖点文案', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: MANUAL_SELLING_TEXT_OPTION }, placeholder: '输入 1-3 条短卖点，每条尽量 4-12 个字。' },
      { key: 'headlineText', label: '主标题', type: 'text', visibleWhen: { field: 'textStrategy', equals: HEADLINE_SELLING_TEXT_OPTION }, placeholder: '例如：轻盈入夏 / 焕亮新肌 / 通勤新选择' },
      { key: 'supportingText', label: '辅助卖点', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: HEADLINE_SELLING_TEXT_OPTION }, placeholder: '输入 1-3 条辅助卖点或短句。' },
      { key: 'customTextStrategy', label: '自定义文字策略', type: 'textarea', visibleWhen: { field: 'textStrategy', equals: CUSTOM_OPTION }, placeholder: '说明图片中文字写什么、放哪里、占比多少、是否需要留白。' },
      { key: 'textPresentation', label: '字体规则', type: 'select', default: SMART_OPTION, visibleWhen: { field: 'textStrategy', notEquals: NO_TEXT_OPTION }, options: MAIN_TYPOGRAPHY_OPTIONS },
      { key: 'customTextPresentation', label: '自定义字体规则', type: 'textarea', visibleWhen: { field: 'textPresentation', equals: CUSTOM_OPTION }, placeholder: '例如：背景海报大字、空间透视字、左上角粗体艺术字、右下角精致信息标签。' },
      { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：参考图作为人物参考，产品必须来自产品图' },
    ],
  },
  {
    id: 'smart-white-catalog',
    mode: 'smart-white-catalog',
    name: '白底图｜标准目录',
    icon: 'W',
    category: '智能白底图',
    purpose: 'main',
    productCategory: 'general',
    description: '固定规则白底图，不调用文字模型，强调产品真实、完整、干净。',
    fields: [
      { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：女士针织开衫' },
    ],
  },
  {
    id: 'smart-poster-brand',
    mode: 'smart-poster-brand',
    name: '海报图｜电商营销',
    icon: 'P',
    category: '智能海报',
    purpose: 'poster',
    productCategory: 'general',
    description: '围绕产品、品牌、活动和场景生成强视觉单张电商海报，支持写实、卡通化、插画、拼贴、杂志、3D 等通用海报风格。',
    supportsSmartExtract: true,
    fields: [
      { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：夏季防晒衣 / 香氛蜡烛 / 便携榨汁杯' },
      { key: 'brandName', label: '品牌名称', type: 'text', placeholder: '可选，产品仍为画面主角' },
      { key: 'productDescription', label: '产品图说明', type: 'textarea', placeholder: '可选，说明产品需要如何出现在海报里，例如：产品放大为主视觉，突出礼赠感；服装穿在模特身上。' },
      { key: 'posterCategory', label: '海报类型', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '产品主视觉海报', '促销海报', '节日海报', '新品海报', '品牌KV海报', '社媒种草海报', '人物场景海报', '食品饮品海报', '菜单价目海报', '标签贴纸海报', '复古插画海报', CUSTOM_OPTION] },
      { key: 'customPosterCategory', label: '自定义海报类型', type: 'textarea', visibleWhen: { field: 'posterCategory', equals: CUSTOM_OPTION }, placeholder: '说明这张海报的宣传目的，例如：线下门店开业海报、夏日饮品海报、运动鞋品牌海报。' },
      { key: 'personSetting', label: '人物设定', type: 'select', default: SMART_OPTION, options: SMART_PERSON_SETTING_OPTIONS },
      { key: 'customPersonSetting', label: '自定义人物设定', type: 'textarea', visibleWhen: { field: 'personSetting', equals: CUSTOM_OPTION }, placeholder: '说明海报中人物性别、姿势、气质、镜头范围，以及人物如何服务产品展示。' },
      { key: 'backgroundReference', label: '背景参考', type: 'select', default: SMART_OPTION, options: SMART_BACKGROUND_REFERENCE_OPTIONS },
      { key: 'customBackgroundReference', label: '自定义背景参考', type: 'textarea', visibleWhen: { field: 'backgroundReference', equals: CUSTOM_OPTION }, placeholder: '说明海报背景空间、色调、光影、构图和氛围。' },
      { key: 'festivalName', label: '节日名称', type: 'text', visibleWhen: { field: 'posterCategory', equals: '节日海报' }, placeholder: '例如：母亲节 / 520 / 七夕 / 中秋 / 春节 / 圣诞' },
      { key: 'posterTheme', label: '主题/活动说明', type: 'textarea', placeholder: '可选，例如：夏日新品、会员日、门店试营业、第二杯半价、巧克力奶昔新品、复古汉堡品牌海报。' },
      { key: 'campaignInfo', label: '活动/利益点', type: 'textarea', placeholder: '可选，例如：满300减50、限时买赠、新品首发、清爽解渴、现烤出炉、门店试营业。没有真实信息则留空。' },
      { key: 'posterCopyStrategy', label: '文案策略', type: 'select', default: AUTO_SELLING_TEXT_OPTION, options: [NO_TEXT_OPTION, AUTO_SELLING_TEXT_OPTION, '手动输入海报文案', '标题+副标题+CTA', CUSTOM_OPTION] },
      { key: 'textLanguage', label: '文字语言', type: 'select', default: '中文', visibleWhen: { field: 'posterCopyStrategy', notEquals: NO_TEXT_OPTION }, options: TEXT_LANGUAGE_OPTIONS },
      { key: 'customTextLanguage', label: '自定义文字语言', type: 'text', visibleWhen: { field: 'textLanguage', equals: CUSTOM_TEXT_LANGUAGE_OPTION }, placeholder: '例如：中英双语 / 日文 / 韩文 / 法文' },
      { key: 'posterText', label: '海报文案', type: 'textarea', visibleWhen: { field: 'posterCopyStrategy', notEquals: NO_TEXT_OPTION }, placeholder: '可选，输入主标题、辅助文案、活动语；不填则按产品、海报类型和主题自动生成。' },
      { key: 'ctaText', label: 'CTA/行动文案', type: 'text', visibleWhen: { field: 'posterCopyStrategy', notEquals: NO_TEXT_OPTION }, placeholder: '可选，例如：立即抢购 / 限时开售 / 送给妈妈 / 了解更多' },
      { key: 'customPosterCopyStrategy', label: '自定义文案策略', type: 'textarea', visibleWhen: { field: 'posterCopyStrategy', equals: CUSTOM_OPTION }, placeholder: '说明文案数量、语气、标题位置、是否需要价格/优惠/节日祝福/品牌标语。' },
      { key: 'informationSystem', label: '信息系统', type: 'select', default: SMART_OPTION, options: POSTER_INFORMATION_SYSTEM_OPTIONS },
      { key: 'customInformationSystem', label: '自定义信息系统', type: 'textarea', visibleWhen: { field: 'informationSystem', equals: CUSTOM_OPTION }, placeholder: '说明海报主要承载什么信息，例如产品+主标题、产品+活动利益点、产品+价目、纯视觉KV。' },
      { key: 'visualSceneStyle', label: '画面风格', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '写实商业摄影', '高端杂志广告', '卡通化', '复古插画', '扁平图形设计', '3D渲染', '波普漫画', '拼贴剪贴簿', '手绘涂鸦', '国潮/新中式', '赛博未来', '极简高级', CUSTOM_OPTION] },
      { key: 'customVisualSceneStyle', label: '自定义画面风格', type: 'textarea', visibleWhen: { field: 'visualSceneStyle', equals: CUSTOM_OPTION }, placeholder: '说明整体美术风格，例如：可爱卡通化、复古美式插画、高级杂志大片、3D产品KV、拼贴海报。' },
      { key: 'layoutStructure', label: '版式结构', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '中心主视觉', '左右分栏', '上下分区', '大标题主导', '满版场景', '对角线动势', '环绕式构图', '拼贴网格', '信息卡片', '价格促销版', '杂志封面版', CUSTOM_OPTION] },
      { key: 'customLayoutStructure', label: '自定义版式结构', type: 'textarea', visibleWhen: { field: 'layoutStructure', equals: CUSTOM_OPTION }, placeholder: '说明海报排版方式，例如主视觉位置、标题层级、卖点区、CTA、留白、视觉动线和阅读顺序。' },
      { key: 'typographyStyle', label: '字体规则', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '海报大标题', '品牌字标', '复古招牌字', '卡通手写字', '杂志衬线字', '无衬线粗体', '3D立体字', '描边发光字', '背景大字', '价格数字字', CUSTOM_OPTION] },
      { key: 'customTypographyStyle', label: '自定义字体规则', type: 'textarea', visibleWhen: { field: 'typographyStyle', equals: CUSTOM_OPTION }, placeholder: '说明字体气质、字号层级、字形、字距、材质、描边、投影、立体、发光或背景大字效果。' },
      { key: 'colorStrategy', label: '色彩策略', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '品牌主色', '高对比撞色', '单色主视觉', '渐变光感', '复古胶片色', '清爽高明度', '暗色高级', '节日氛围色', '国潮红金', '黑金奢华', '柔和低饱和', CUSTOM_OPTION] },
      { key: 'customColorStrategy', label: '自定义色彩策略', type: 'textarea', visibleWhen: { field: 'colorStrategy', equals: CUSTOM_OPTION }, placeholder: '说明主色、辅助色、强调色、明暗关系、对比方式和是否延续产品/品牌色。' },
      { key: 'graphicElements', label: '图形元素', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '无装饰', '标题底板', '几何色块', '贴纸标签', '价格牌', '促销角标', '手绘线条', '速度线/动势线', '光效/闪光', '纹理颗粒', '装饰图案', '边框/分割线', CUSTOM_OPTION] },
      { key: 'customGraphicElements', label: '自定义图形元素', type: 'textarea', visibleWhen: { field: 'graphicElements', equals: CUSTOM_OPTION }, placeholder: '说明需要的海报设计元素，例如标题底板、几何色块、贴纸、价格牌、手绘线条、光效、边框或纹理。' },
      { key: 'referenceUsage', label: '参考图用途', type: 'textarea', placeholder: '可选，例如：参考版式、背景、构图、人物姿势、光影氛围，不改变产品外观。' },
      { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：强视觉但不要廉价，突出产品，不要编造价格，不要二维码。' },
    ],
  },
  {
    id: 'smart-detail-page',
    mode: 'smart-detail-page',
    name: '详情页｜多图组合',
    icon: 'D',
    category: '智能详情页',
    purpose: 'detail',
    productCategory: 'general',
    description: '勾选多个详情页类型后，系统逐张生成独立详情页图，适合组成一套商品详情页。',
    supportsSmartExtract: true,
    fields: [
      { key: 'productName', label: '产品名称', type: 'text', required: true, placeholder: '例如：便携榨汁杯 / 女士风衣 / 护肤精华' },
      { key: 'visualStyle', label: '统一视觉风格', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '高端极简', '清爽自然', '科技专业', '年轻潮流', '奢华质感', '温暖生活方式', '杂志编辑风', '玻璃拟态高级感', '品牌色块设计', '科技信息图风', CUSTOM_OPTION] },
      { key: 'customVisualStyle', label: '自定义视觉风格', type: 'textarea', visibleWhen: { field: 'visualStyle', equals: CUSTOM_OPTION }, placeholder: '说明整套详情页希望统一的视觉风格、色彩、版式和商业气质。' },
      { key: 'informationSystem', label: '信息系统', type: 'select', default: SMART_OPTION, options: DETAIL_INFORMATION_SYSTEM_OPTIONS },
      { key: 'customInformationSystem', label: '自定义信息系统', type: 'textarea', visibleWhen: { field: 'informationSystem', equals: CUSTOM_OPTION }, placeholder: '说明详情页整体的信息表达方式，例如产品+卖点卡、产品+局部标注、产品+参数表、少文字视觉详情页。' },
      { key: 'typographyStyle', label: '字体规则', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '标题层级清晰', '杂志大标题', '现代无衬线粗体', '极简细线字', '背景海报大字', '空间透视字', '玻璃拟态信息字', '3D浮雕质感字', '手写标注字', '电商信息卡标签', '参数表格清晰字', CUSTOM_OPTION] },
      { key: 'customTypographyStyle', label: '自定义字体规则', type: 'textarea', visibleWhen: { field: 'typographyStyle', equals: CUSTOM_OPTION }, placeholder: '说明整套详情页的字体规则，例如标题层级、字重、主副标题比例、标签字、背景大字、参数表文字和可读性。' },
      { key: 'graphicElements', label: '图形风格', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '极简无装饰', '信息卡片风', '图标标签风', '细线标注风', '局部放大标注风', '参数表格风', '品牌色块风', '手写贴纸风', '科技信息图风', '材质切片风', CUSTOM_OPTION] },
      { key: 'customGraphicElements', label: '自定义图形风格', type: 'textarea', visibleWhen: { field: 'graphicElements', equals: CUSTOM_OPTION }, placeholder: '说明整套详情页的信息图形规则，例如卖点卡、图标标签、标注线、局部放大、参数表、对比线、流程箭头或标题底板。' },
      { key: 'personSetting', label: '人物设定', type: 'select', default: SMART_OPTION, options: SMART_PERSON_SETTING_OPTIONS },
      { key: 'customPersonSetting', label: '自定义人物设定', type: 'textarea', visibleWhen: { field: 'personSetting', equals: CUSTOM_OPTION }, placeholder: '说明详情页中是否需要人物、模特、手持、穿戴或使用状态，以及人物参考图如何服务产品展示。' },
      { key: 'backgroundStyle', label: '背景参考', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '纯白/浅灰电商背景', '室内家居空间', '都市街道/街拍环境', '办公桌面/工作场景', '厨房/餐桌场景', '浴室/洗漱台场景', '卧室/衣帽间场景', '户外自然/公园场景', '健身/运动场景', '商场/门店陈列场景', '摄影棚布景/品牌色背景', '奢华酒店/高级室内', '科技展台/数码场景', BACKGROUND_REFERENCE_IMAGE_OPTION, CUSTOM_OPTION] },
      { key: 'customBackgroundStyle', label: '自定义背景参考', type: 'textarea', visibleWhen: { field: 'backgroundStyle', equals: CUSTOM_OPTION }, placeholder: '说明整套详情页的场景倾向、地面/台面材质、道具、光线、空间层次和留白，例如室内客厅、都市街道、办公桌、厨房、浴室、户外公园等。' },
      { key: 'textDensity', label: '文字密度', type: 'select', default: SMART_OPTION, options: [SMART_OPTION, '无文字或极少文字', '少量标题', '标题+短卖点', '适中信息卡', '较多文字但强层级', CUSTOM_OPTION] },
      { key: 'customTextDensity', label: '自定义文字密度', type: 'textarea', visibleWhen: { field: 'textDensity', equals: CUSTOM_OPTION }, placeholder: '说明文字数量、信息层级、是否需要标题/卖点/参数/标签。' },
      { key: 'textLanguage', label: '文字语言', type: 'select', default: '中文', options: TEXT_LANGUAGE_OPTIONS },
      { key: 'customTextLanguage', label: '自定义文字语言', type: 'text', visibleWhen: { field: 'textLanguage', equals: CUSTOM_TEXT_LANGUAGE_OPTION }, placeholder: '例如：中英双语 / 日文 / 韩文 / 法文' },
      { key: 'detailSections', label: '生成内容', type: 'textarea', default: DEFAULT_DETAIL_SECTIONS, placeholder: '选择需要生成的详情页类型。' },
      { key: 'productInfo', label: '产品资料', type: 'textarea', placeholder: '可选，可输入品类、材质、卖点、适用场景、品牌语气；没有资料时不编造具体参数。' },
      { key: 'productSpecs', label: '产品参数/规格资料', type: 'textarea', placeholder: '可选。只有这里填写或上传参数图时，规格参数详情页才允许生成具体数值。' },
      { key: 'referenceUsage', label: '参考图用途', type: 'textarea', placeholder: '可选，例如：参考版式、背景、构图、人物姿势、光影氛围，不改变产品外观。' },
      { key: 'extraRequirement', label: '补充要求', type: 'textarea', placeholder: '可选，例如：整体高级、不要夸大功效、不要编造数据、图片文字保持中文。' },
    ],
  },
  {
    id: 'smart-custom-prompt',
    mode: 'smart-custom-prompt',
    name: '自定义模板｜自由配置',
    icon: 'C',
    category: '智能自定义',
    purpose: 'other',
    productCategory: 'general',
    description: '完全自由的图片生产入口，用户通过“添加参数”自行定义图片用途、版式、文字、风格和限制。',
    supportsSmartExtract: true,
    fields: [],
  },
];

const defaultAspectRatioForType = (type: SmartTemplateType) => {
  if (type === 'poster') return '9:16';
  if (type === 'detail') return '9:16';
  return '1:1';
};

const defaultPromptModeForType = (type: SmartTemplateType): SmartPromptMode =>
  type === 'white' ? 'fixed' : 'ai_composed';

const resolveType = (template: FixedTemplateDefinition): SmartTemplateType => {
  if (template.id.includes('white')) return 'white';
  if (template.purpose === 'detail') return 'detail';
  if (template.purpose === 'poster' || template.purpose === 'ad') return 'poster';
  if (template.id.includes('custom')) return 'custom';
  return 'main';
};

export const getSmartTemplateTypeLabel = (type: SmartTemplateType) => TEMPLATE_TYPE_LABELS[type];

export function buildPresetSmartTemplates(): SmartTemplatePreset[] {
  return SMART_PRESET_TEMPLATES.map(template => {
    const type = resolveType(template);
    return {
      id: `smart-preset:${template.id}`,
      type,
      source: 'preset',
      templateId: template.id,
      name: template.name,
      description: template.description,
      icon: template.icon,
      defaultPromptMode: defaultPromptModeForType(type),
      defaultAspectRatio: defaultAspectRatioForType(type),
      defaultResolution: '2K',
      builtinPrompt: type === 'white' ? WHITE_CATALOG_FIXED_PROMPT : undefined,
      fixedTemplate: template,
    };
  });
}

export function createDefaultValues(template?: FixedTemplateDefinition) {
  const values: Record<string, string> = {};
  template?.fields.forEach(field => {
    values[field.key] = field.default || '';
  });
  return values;
}
