import type { SmartSchemeItem } from './types';
import {
  BACKGROUND_REFERENCE_IMAGE_OPTION,
  getSmartDetailSection,
  parseSmartDetailSections,
  PERSON_REFERENCE_IMAGE_OPTION,
  SMART_DETAIL_SECTION_OPTIONS,
} from './smart-template-presets';
import { formatSmartCustomParameters, SMART_CUSTOM_PARAMETERS_KEY } from './custom-parameters';

const normalizeText = (value: string | undefined) => (value || '').trim();
const SMART_OPTION = '智能';
const CUSTOM_OPTION = '自定义';
const NO_TEXT_OPTION = '无文字';
const AUTO_SELLING_TEXT_OPTION = '自动生成少量中文卖点';
const MANUAL_SELLING_TEXT_OPTION = '手动输入少量中文卖点';
const HEADLINE_SELLING_TEXT_OPTION = '标题+卖点';
const CUSTOM_TEXT_LANGUAGE_OPTION = '自定义语言';

const replaceTemplateVariables = (template: string, variables: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => variables[key] ?? '');

const resolveSmartValue = (
  values: Record<string, string>,
  key: string,
  customKey?: string,
  fallback = SMART_OPTION,
) => {
  const raw = normalizeText(values[key]);
  if (raw === CUSTOM_OPTION && customKey) return normalizeText(values[customKey]) || fallback;
  return raw || fallback;
};

const resolveDetailValue = (
  values: Record<string, string>,
  key: string,
  customKey: string,
  fallback = SMART_OPTION,
) => {
  const raw = normalizeText(values[key]) || fallback;
  if (raw === CUSTOM_OPTION) return normalizeText(values[customKey]) || fallback;
  return raw;
};

const buildOptionalLine = (label: string, value: string) =>
  value ? `- ${label}：${value}` : '';

const buildTemplateReferenceInstruction = (item: SmartSchemeItem) => {
  const lines: string[] = [];
  const personReferenceUsage = normalizeText(item.personReferenceUsage);
  if (item.values.personSetting === PERSON_REFERENCE_IMAGE_OPTION && (item.personReferenceImagePath || item.personReferenceImageSrc) && personReferenceUsage) {
    lines.push(`- 人物参考图：当前模板已上传人物参考图。${personReferenceUsage}`);
  }
  const usesBackgroundReference = (item.backgroundReferenceImagePath || item.backgroundReferenceImageSrc) && (
    item.values.sceneMood === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.backgroundReference === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.backgroundStyle === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.visualSceneStyle === BACKGROUND_REFERENCE_IMAGE_OPTION
  );
  const backgroundReferenceUsage = normalizeText(item.backgroundReferenceUsage);
  if (usesBackgroundReference && backgroundReferenceUsage) {
    lines.push(`- 背景参考图：当前模板已上传背景参考图。${backgroundReferenceUsage}`);
  }
  return lines.join('\n');
};

const resolveTextLanguage = (values: Record<string, string>) => {
  const language = normalizeText(values.textLanguage) || '中文';
  if (language === CUSTOM_TEXT_LANGUAGE_OPTION) {
    return normalizeText(values.customTextLanguage) || '自定义语言';
  }
  return language;
};

const containsNoTextIntent = (...values: string[]) => {
  const text = values.map(normalizeText).filter(Boolean).join('\n');
  if (!text) return false;
  return /(?:不要|禁止|不生成|无|去掉|删除|避免).{0,8}(?:文字|文案|标题|字幕|英文|字)|(?:文字|文案|标题|字幕|英文|字).{0,8}(?:不要|禁止|不生成|无|去掉|删除|避免)/.test(text);
};

const buildTypographyPresentationGuide = (textPresentation: string) => {
  const presentation = textPresentation || SMART_OPTION;
  const commonRules = [
    '文字生成前必须先判断文字是否真的能提升点击、理解和转化；如果文字会破坏产品主体、参考图用途或画面高级感，应主动减少文字面积或改用更克制的信息标签。',
    '文字不是覆盖在图片上的独立图层，而是商业版式系统、海报字体系统和视觉结构的一部分：可以成为背景海报大字、空间透视字、品牌氛围字、图形化标题、精致信息标签或与场景融合的材质文字。',
    '文字必须先作为视觉设计处理，再作为可读信息处理：需要明确主标题、辅助卖点、字距、行距、层级比例、对齐方式、留白、视觉锚点、图形节奏和与产品主体的空间关系。',
    '文字应根据场景和需求选择位置与形态：可放在真实负空间、背景色块、光影留白或产品轮廓旁边，也可作为低对比背景大字、半遮挡海报字、墙面/地面/包装空间中的透视字，和人物视线、产品方向、光线方向形成视觉动线。',
    '文字边缘要清晰锐利，具备真实排版质感；避免像系统默认字体、普通黑字、截图字幕、底部白条、廉价贴纸、随机角落小字或无设计感横排说明。',
    '文字效果必须克制高级，不遮挡产品主体、脸部、手部和关键卖点；文字颜色、透明度、材质、描边和阴影需要根据背景自动选择，既能融入画面又能保持必要可读性。',
  ].join('');

  if (presentation === SMART_OPTION) {
    return [
      '文字呈现方向：智能选择。请根据产品品类、场景氛围、背景明暗和构图负空间，自动选择最合适的高端文字方案。',
      '可在现代杂志标题、背景海报大字、品牌大字背景、空间透视字、柔光立体字、低饱和高级无衬线、手写贴纸感或电商高级标签中选择一种，不要混用太多风格。',
      commonRules,
    ].join('');
  }

  if (presentation === '常规广告排版') {
    return [
      '文字呈现方向：常规广告排版。使用成熟商业广告的网格排版，主标题与辅助卖点形成清晰层级。',
      '建议主标题使用现代中粗无衬线或高级黑体，字距略放松，辅助卖点使用较小字号，左对齐或与主体边缘对齐，保留充足呼吸感。',
      commonRules,
    ].join('');
  }

  if (presentation === '艺术字') {
    return [
      '文字呈现方向：艺术字。把短文案设计成画面主视觉、背景视觉或图形构成的一部分，而不是普通字体叠加。',
      '字体可使用定制感标题字、柔和圆角粗体、轻微拉伸字形、局部连笔、渐变描边、浅浮雕、半透明玻璃、金属高光、柔光发光、镂空描边、立体挤压或与背景材质融合的空间字体，但必须清晰可读。',
      '艺术字需要受画面光源影响，有轻微投影、边缘高光、材质反射或空间贴合关系，可作为画面背景海报字或产品旁的视觉锚点，看起来像真实广告设计完成稿。',
      commonRules,
    ].join('');
  }

  if (presentation === '品牌大字') {
    return [
      '文字呈现方向：品牌大字。使用超大中文标题、品牌感大字或背景海报字作为背景/前景设计元素，形成强视觉记忆点。',
      '大字可位于主体背后、侧后方、画面边缘或留白区域，可被人物或产品局部遮挡，呈现真实空间层次；可做低对比背景字、轮廓描边字、压纹浮雕字、哑光大字、半透明品牌字或与场景墙面/色块融合的海报字。',
      '辅助卖点只保留 1 行小字，避免文字过多。',
      commonRules,
    ].join('');
  }

  if (presentation === '贴纸手写感') {
    return [
      '文字呈现方向：贴纸手写感。使用高级手写贴纸或手绘标注效果，适合年轻、生活方式、户外、社媒传播场景。',
      '贴纸文字应像真实设计贴纸：有不规则但干净的边缘、轻微纸张厚度、自然阴影、少量手绘箭头或线条；不要做成廉价表情包、杂乱涂鸦或遮挡产品。',
      commonRules,
    ].join('');
  }

  if (presentation === '电商标签感') {
    return [
      '文字呈现方向：电商高级标签感。使用少量精致信息标签、胶囊角标、细边框信息牌或半透明磨砂标签表达卖点。',
      '标签应小而高级，贴近产品但不遮挡产品，边框细、圆角克制、阴影轻、透明度自然，像成熟电商主图的信息设计，不像低端促销贴片。',
      commonRules,
    ].join('');
  }

  return [
    `文字呈现方向：${presentation}。`,
    '请把该自定义方向转化为完整字体美术指导，必须说明字体气质、层级、位置、颜色、材质、描边/投影/立体/贴纸/手写/背景海报字/空间透视字等效果和构图关系。',
    commonRules,
  ].join('');
};

const buildTextDesignInstruction = ({
  textStrategy,
  textPresentation,
  textLanguage,
  sellingText,
  headlineText,
  supportingText,
  noTextOverride,
}: {
  textStrategy: string;
  textPresentation: string;
  textLanguage: string;
  sellingText: string;
  headlineText: string;
  supportingText: string;
  noTextOverride: boolean;
}) => {
  if (noTextOverride || textStrategy === NO_TEXT_OPTION) {
    return noTextOverride
      ? '用户补充要求中明确不要文字，最终图片中禁止任何可读文字、标题、卖点、品牌字样、英文竖排字、装饰字、边栏文字、底部字幕条和水印。'
      : '图片中不生成任何可读文字、标题、卖点、品牌字样、装饰性文字、边栏文字或底部字幕条。';
  }

  const typographyPresentationGuide = buildTypographyPresentationGuide(textPresentation);
  const languageRule = `图片中文字必须使用${textLanguage}。如果用户填写的具体文案与所选语言不一致，优先保留用户文案原文；如果需要自动生成文案，则必须按${textLanguage}生成，禁止生成无关语言、乱码或无意义字母。`;
  const typographyBase = [
    languageRule,
    '图片文字必须作为海报级视觉设计的一部分，不是普通字幕、底部说明文字或白条文字。',
    '文字需要融入画面构图，和人物、产品、背景、光影和负空间形成整体视觉系统；可以作为背景海报字、空间透视字、品牌氛围字、图形化标题或产品旁精致信息标签，禁止放在底部白色横条、独立字幕区、廉价贴字区或随机角落。',
    `最终提示词必须写清${textLanguage}文案内容、字体风格、字重、字形、字号层级、排版位置、对齐方式、颜色、材质、透明度、描边/阴影/发光/立体/手写/贴纸/背景大字/空间透视等艺术效果。`,
    typographyPresentationGuide,
  ].join('');

  if (textStrategy === AUTO_SELLING_TEXT_OPTION) {
    return [
      `根据上传产品图、产品图说明、产品品类、场景氛围和目标买家，先自动提炼 1-2 条真实、克制、有商业传播感的${textLanguage}短卖点。`,
      '这些文字应像真实电商主图或品牌广告中的短标题，而不是普通说明句；需要简短、有记忆点、有视觉节奏，并能强化产品购买理由。',
      `最终提示词必须直接写出推荐的${textLanguage}卖点内容，不能只写“自动生成少量卖点”这类界面选项文字。`,
      `文字呈现方向：${textPresentation || SMART_OPTION}。`,
      typographyBase,
      '不得编造具体参数、功效数值或不存在的认证；文字必须短、准、有设计感。',
    ].join('');
  }
  if (textStrategy === MANUAL_SELLING_TEXT_OPTION) {
    return [
      `只使用用户填写的卖点文案：${sellingText || '用户未填写卖点时，改为不生成文字。'}；图片文字语言要求为${textLanguage}。`,
      `文字呈现方向：${textPresentation || SMART_OPTION}。`,
      typographyBase,
    ].join('');
  }
  if (textStrategy === HEADLINE_SELLING_TEXT_OPTION) {
    return [
      `使用${textLanguage}主标题和辅助卖点。主标题：${headlineText || '未填写则根据产品和场景生成一句短标题'}。辅助卖点：${supportingText || '未填写则生成 1-2 条真实短卖点'}。`,
      `文字呈现方向：${textPresentation || SMART_OPTION}。`,
      typographyBase,
    ].join('');
  }
  return [
    `按以下文字策略执行：${textStrategy}。`,
    `文字呈现方向：${textPresentation || SMART_OPTION}。`,
    typographyBase,
  ].join('');
};

const buildCompositionInstruction = () =>
  [
    '画面整体感必须强，主体、背景、产品和文字需要属于同一套商业视觉系统。',
    '背景必须自然铺满画幅，禁止底部白条、左右白边、卡片边框、硬切空白区、无意义大留白、字幕条和像截图一样的外框。',
    '构图需要完整稳定，人物和产品不能被不合理裁切；头部、手部、衣服主体、袖口、下摆、产品关键细节必须在画面内完整清晰。',
    '主体占比要适合电商主图和广告首图，避免人物太小、产品太小、背景空洞、画面重心偏移或边缘被切断。',
  ].join('');

const buildProductConsistencyInstruction = (productName: string, productDescription: string) =>
  [
    `产品主体：${productName || '上传产品图中的产品'}`,
    productDescription ? `产品使用方式：${productDescription}` : '',
    '上传产品图是产品外观的唯一真实依据，最终图片必须与上传产品图保持一致。',
    '最终提示词不要逐项复写、猜测或扩写产品图中的纹理、图案、刺绣、缝线、五金、Logo、标签、版型、材质和结构细节。',
    '不得把产品细节写成新的设计指令；不得创造产品图中没有的颜色、图案、装饰、结构、材质、卖点或品牌元素。',
    '需要描述产品时，只使用简短品类和“与上传产品图保持一致”的约束，让图片模型从上传产品图读取真实细节。',
    '除非用户在产品名称或产品图说明中明确写出，否则最终提示词不要复述具体颜色、图案、刺绣、内搭、搭配、材质名称或局部工艺。',
  ].filter(Boolean).join('；');

export function renderSmartBuiltinPrompt(item: SmartSchemeItem, userPrompt: string) {
  const template = normalizeText(item.builtinPrompt);
  if (!template) return '';

  const productName = normalizeText(item.values.productName) || '参考图中的产品主体';
  const extraRequirement = normalizeText(userPrompt);
  const userExtraRequirementBlock = extraRequirement
    ? `用户额外要求：\n- ${extraRequirement}`
    : '';

  return replaceTemplateVariables(template, {
    productName,
    userExtraRequirementBlock,
  }).replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSmartMainComposerPrompt(
  item: SmartSchemeItem,
  userPrompt: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const productName = normalizeText(values.productName) || '由上传产品图自动识别';
  const productDescription = normalizeText(values.productDescription);
  const commercialTask = resolveSmartValue(values, 'commercialTask', 'customCommercialTask');
  const mainStyle = resolveSmartValue(values, 'mainStyle', 'customMainStyle');
  const imageStructure = resolveSmartValue(values, 'imageStructure', 'customImageStructure');
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const sceneMood = resolveSmartValue(values, 'sceneMood', 'customSceneMood');
  const referenceUsage = normalizeText(values.referenceUsage);
  const textStrategy = resolveSmartValue(values, 'textStrategy', 'customTextStrategy', NO_TEXT_OPTION);
  const textPresentation = resolveSmartValue(values, 'textPresentation', 'customTextPresentation');
  const textLanguage = resolveTextLanguage(values);
  const sellingText = normalizeText(values.sellingText);
  const headlineText = normalizeText(values.headlineText);
  const supportingText = normalizeText(values.supportingText);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const noTextOverride = containsNoTextIntent(extraRequirement, userExtraRequirement);
  const effectiveTextStrategy = noTextOverride ? NO_TEXT_OPTION : textStrategy;
  const effectiveTextPresentation = effectiveTextStrategy === NO_TEXT_OPTION ? '无文字' : textPresentation;
  const textStrategyDetail = buildTextDesignInstruction({
    textStrategy: effectiveTextStrategy,
    textPresentation: effectiveTextPresentation,
    textLanguage,
    sellingText,
    headlineText,
    supportingText,
    noTextOverride,
  });
  const compositionInstruction = buildCompositionInstruction();
  const productConsistencyInstruction = buildProductConsistencyInstruction(productName, productDescription);

  const referenceRule = hasReferenceImages
    ? (referenceUsage
      ? `参考图只按以下用途参与生成：${referenceUsage}。如果参考图与产品图冲突，产品外观必须以产品图为准。`
      : '文字模型需要自行判断参考图更适合作为构图、姿势、场景、光影、风格或背景参考；不得让参考图覆盖产品图中的产品真实性。')
    : '';
  const commercialThinkingInstruction = [
    '先识别产品品类和使用场景：服饰鞋包、美妆护肤、数码家电、家居家具、食品饮品、母婴宠物、运动户外、日用百货等不同类目要采用不同主图逻辑。',
    '再判断电商买家最需要一眼看到什么：外观质感、穿着效果、使用方式、空间比例、功能卖点、材质档次、场景价值、品牌调性或礼赠属性。',
    '根据产品和参数选择核心创意：产品英雄主视觉、人物使用场景、生活方式氛围、强卖点广告、极简质感、品牌色块、社媒传播海报或细节特写主图。',
    '把核心创意转成可执行画面结构：产品主体位置、主体占比、人物/道具是否出现、背景层次、负空间、文字区域、视觉动线、镜头和光线。',
    '先按用户选择的商业任务、画面组织和信息系统决定整张图片的骨架，再决定场景、人物、文字和图形表达；不要先写局部细节再反推画面。',
    '如果需要文字，先确定文字承担的商业作用：标题吸引、卖点解释、品牌氛围、信息标签或视觉装饰；再设计字体、排版和空间关系，禁止把文字简单贴在图上。',
    '最后输出给图片模型的提示词只写最终画面方案，不输出内部推理、分析过程、参数复述或模板说明。',
  ].join('');

  return [
    '你是一名专业的电商视觉专家、资深电商广告创意总监、商业摄影美术指导和图片生成提示词编译器。你能根据用户上传的产品图、可能的参考图和主图参数，设计符合电商买家决策心理的强视觉电商主图提示词。',
    '你的任务不是生成图片，而是把这些输入编译成一条可直接发送给在线图片模型执行的生产级中文提示词。最终提示词必须让图片模型理解并执行，不要写给人看的解释、分析或模板说明。',
    '你必须结合用户上传产品和参数主动设计强视觉电商主图：第一眼识别产品、突出购买理由、形成商业冲击力、提升点击和转化，而不是把参数简单翻译成普通描述图。',
    '你必须先在内部完成产品理解、目标买家判断、市场审美判断、核心创意选择、画面结构设计和文字排版设计，再输出最终图片生成提示词。',
    '最终提示词应该重点写清产品商业定位、核心创意、画面结构、场景、构图、人物、光线、文字设计、画面完整度和产品一致性；不要把产品图细节长篇改写成新设计描述。',
    '下面的模板参数和硬约束只用于你理解并融合进最终提示词，不得在最终提示词末尾原样复制成参数清单，也不要输出“本次模板参数”“用户参数硬约束”“智能模板参数强制执行区”“最终硬约束”等调试标题。',
    '',
    '一、最高优先级和真实性规则：',
    '- 上传产品图是产品外观的唯一真实来源。最终提示词只需要要求图片模型与上传产品图保持一致，不要改色、变形、重设计、替换品类、增删图案或编造细节。',
    '- 不要把产品图中的纹理、图案、刺绣、缝线、五金、Logo、标签、版型、材质和结构逐项扩写成新设计描述；上传图里无法确认的产品细节不要写。',
    '- 产品细节由图片模型从上传产品图读取；提示词负责约束一致性、展示方式、场景、人物、构图、光影和文字设计。',
    '- 除非用户在产品名称或产品图说明中明确写出具体细节，最终提示词不要复述上传图里可见的具体颜色、刺绣、内搭、搭配、材质名或局部工艺，统一用“产品外观与上传产品图保持一致”表达。',
    '- 用户自由提示词、产品图说明、参考图和模板参数只能补充画面方向，不能推翻产品图真实性。',
    '- 如果用户没有给出具体产品名称或品类，你需要从上传产品图中自动识别，但在最终提示词里只做简短品类说明，不展开产品细节清单。',
    '',
    '二、内部商业视觉决策流程（必须先完成，但不要输出过程）：',
    `- ${commercialThinkingInstruction}`,
    '- 类目适配必须明确：服饰类重视穿着效果、版型、身材比例和完整裁切；美妆护肤类重视包装质感、成分氛围、液体/泡沫/水滴等精致元素；数码家电类重视结构边缘、屏幕/金属/玻璃材质、科技空间和精准光影；家具家居类重视空间比例、室内风格、材质纹理和生活方式；食品饮品类重视新鲜感、食欲、冰感、液体动态和原料氛围。',
    '- 审美判断必须服务市场：画面要像成熟电商主图、品牌广告或社媒投放首图，不能像随手拍、普通写真、低端促销图、AI拼贴图或截图。',
    '',
    '三、内部输入参数（只用于理解，不要原样复制）：',
    buildOptionalLine('产品名称', productName),
    buildOptionalLine('产品图说明', productDescription),
    buildOptionalLine('产品一致性规则', productConsistencyInstruction),
    buildOptionalLine('商业任务', commercialTask),
    buildOptionalLine('主图方向', mainStyle),
    buildOptionalLine('画面组织', imageStructure),
    buildOptionalLine('信息系统', informationSystem),
    buildOptionalLine('人物设定', personSetting),
    buildOptionalLine('场景氛围', sceneMood),
    buildOptionalLine('参考图用途', hasReferenceImages ? referenceUsage : ''),
    templateReferenceInstruction,
    buildOptionalLine('图片文字语言', effectiveTextStrategy === NO_TEXT_OPTION ? '' : textLanguage),
    buildOptionalLine('图片文字任务', textStrategyDetail),
    buildOptionalLine('文字呈现方式', effectiveTextPresentation),
    buildOptionalLine('补充要求', extraRequirement),
    buildOptionalLine('用户自由提示词', userExtraRequirement),
    buildOptionalLine('整体构图要求', compositionInstruction),
    buildOptionalLine('画幅比例', item.aspectRatio),
    buildOptionalLine('输出画质', '8K 超清，细节丰富'),
    '',
    '四、用户参数硬约束（必须融合进最终提示词，不要作为独立清单复写）：',
    '- 本节参数不是灵感参考，而是最终提示词必须执行的硬性约束。最终图片提示词必须逐条吸收这些约束，但要写进对应画面段落，不要在末尾复制成重复列表。',
    `- 产品一致性硬约束：${productConsistencyInstruction}`,
    commercialTask ? `- 商业任务硬约束：${commercialTask}。最终提示词必须围绕这个电商任务设计，不得生成与该任务无关的普通图片。` : '',
    imageStructure ? `- 画面组织硬约束：${imageStructure}。最终提示词必须写清产品、人物、文字、背景、留白和视觉动线如何组织。` : '',
    informationSystem ? `- 信息系统硬约束：${informationSystem}。最终提示词必须说明图片主要承载的信息类型和阅读层级。` : '',
    productDescription ? `- 产品使用方式硬约束：${productDescription}。必须说明产品如何出现在画面中，例如穿在模特身上、手持、陈列或场景化使用。` : '',
    personSetting === '无人物'
      ? '- 人物硬约束：画面不得出现人物、模特、手部或身体局部，只能做产品主体。'
      : personSetting
        ? `- 人物硬约束：${personSetting}。如果包含性别、地区/种族、发色、发型、身材、姿势或气质，最终提示词必须明确写入，不得自动改成相反特征。`
        : '',
    sceneMood ? `- 场景硬约束：${sceneMood}。最终提示词必须写清对应空间、背景、光线和氛围，不得改成无关场景。` : '',
    templateReferenceInstruction,
    noTextOverride
      ? '- 文字硬约束：最终图片必须无文字；禁止左侧/右侧边栏文字、英文竖排字、中文标题、卖点、品牌字样、装饰字、字幕、价格、二维码和水印。'
      : `- 文字硬约束：${textStrategyDetail}`,
    `- 整体构图硬约束：${compositionInstruction}`,
    extraRequirement ? `- 补充要求硬约束：${extraRequirement}。` : '',
    userExtraRequirement ? `- 用户自由提示词硬约束：${userExtraRequirement}。` : '',
    '- 如果模板默认风格、参考图、文字模型判断和本节硬约束冲突，必须以本节硬约束为准。',
    '',
    '五、智能参数解释规则：',
    '- 参数为“智能”时，不要把“智能”写进最终提示词；你必须根据产品图、参考图和用户要求，主动选择最合适的商业主图方案。',
    '- 参数为“自定义”或用户填写了补充内容时，最终提示词必须吸收具体内容，并转化为可执行的摄影、设计和生成约束。',
    '- 商业任务决定这张图的销售目标；画面组织决定产品、人物、文字和背景的空间骨架；信息系统决定图片中的信息层级和阅读顺序。三者必须先于字体、光影、道具等局部设计。',
    '- 产品图说明用于决定产品如何进入主图：穿在模特身上、手持、平放、悬浮、置于台面、场景化使用、放大局部细节、组合陈列等。',
    hasReferenceImages
      ? `- 参考图规则：${referenceRule}`
      : '- 本次没有实际参考图输入时，最终提示词不得出现“参考图使用方案”段落，也不要提到参考图、参考图用途或参考图边界。',
    `- 文字规则：${textStrategyDetail}`,
    '',
    '六、最终提示词必须使用以下固定结构输出，且每段都要写具体内容。第 14 段仅在本次实际收到参考图时输出；没有参考图时跳过第 14 段，不要写空段，也不要提参考图：',
    '1. 产品与市场理解：用简短语言说明识别到的产品品类、适合的电商使用场景和买家第一眼需要看到的购买理由；不要扩写产品细节。',
    '2. 商业任务：明确这张图承担的生成任务，例如商品首图、商品首图+卖点、人物/使用展示、场景种草主图、品牌广告主视觉或社媒封面，并说明该任务如何服务点击、理解和转化。',
    '3. 核心创意：提出一个明确商业创意方向，例如高端质感、清爽通勤、科技专业、生活方式、强卖点、户外活力、精致礼赠等，并说明该创意如何服务产品转化。',
    '4. 商业成图目标：说明这是电商主图、商品首图、广告主视觉或社媒投放主图；明确产品是第一视觉中心，画面需要直接可商用。',
    '5. 产品一致性：用一句话说明产品来自上传图，产品外观必须与上传产品图一致；不要列举具体颜色、图案、刺绣、内搭、搭配、材质名、局部工艺或上传图可见细节，不要编造上传图不可确认的信息。',
    '6. 产品展示策略：根据产品类型选择专业展示方式，例如穿着、手持、陈列、悬浮、平放、局部特写或场景化使用；重点说明产品如何出现、如何被看清、如何成为视觉中心，不重复描写产品具体细节。',
    '7. 画面组织：写清产品、人物、文字、背景、留白和视觉动线如何组织；必须回应用户选择的画面组织参数，不能生成普通随手图。',
    '8. 信息系统：写清这张图主要承载哪些信息，如产品唯一主角、产品+人物辅助、产品+卖点、产品+品牌氛围、产品+使用场景或产品+局部信息；明确主次关系和阅读顺序。',
    '9. 主图场景设计：不能只写“高级场景”。必须描述背景空间、台面或地面材质、背景色、道具数量、前中后景、环境深度、留白区域、品牌调性和场景氛围。场景必须服务产品，不抢产品主体。',
    '10. 人物与产品关系：如果有人物，写清人物性别/年龄感/气质/姿势/镜头范围/手部动作/视线方向，以及产品如何被穿着、手持、展示或互动；如果无人物，写清纯产品陈列、静物摄影或场景化产品主视觉。',
    '11. 构图与镜头：写清构图方式、主体位置、镜头角度、景别、焦段感、透视关系、产品占画面比例、视觉动线、负空间和裁切要求。必须避免产品被裁切或关键部位被遮挡。',
    '12. 光线与摄影质感：必须描述主光、辅光、轮廓光、反射高光、阴影软硬、背景光、光比、色温、材质高光、空间层次和商业棚拍/自然光/电影光的具体方向。不能只写“高级光影”。',
    '13. 色彩策略：必须说明产品主色不被改变；背景色、辅助色、强调色如何衬托产品；色彩可以有对比但不能廉价、脏乱或过饱和。',
    `14. 文字与字体方案：如果文字策略不是无文字，必须先根据产品、核心创意、场景和商业需求生成或整理出具体${textLanguage}文案，再像广告字体设计师和海报设计师一样写清完整字体规则：主标题、辅助卖点、字号层级、字距、行距、字体气质、字重、字形、排版网格、对齐方式、放置区域、负空间关系、颜色、材质、透明度、描边、投影、发光、浮雕、立体、手写、贴纸、玻璃、金属、压纹、背景海报大字、空间透视字或图形化标题效果。必须说明文字如何贴合光影、背景色块、人物视线、产品轮廓、场景空间和视觉动线；文字可以作为背景视觉、品牌氛围和构图结构存在，不一定是单纯覆盖在图片上的说明文字。禁止把文字做成底部普通字幕、白色横条说明、随机角落小字、廉价贴字或系统默认字体；除非所选语言或用户文案明确要求，不要生成其他语言文字。如果文字策略是无文字，则明确禁止任何可读文字、标题、卖点、品牌字样和装饰性文字。`,
    '15. 参考图使用方案（仅当实际收到参考图时输出）：写清参考图只用于哪些维度，如人物姿势、构图、光影、场景、风格、背景或色彩；并再次说明参考图不能覆盖产品真实外观。没有参考图时不要输出本段。',
    '16. 整体构图和画面完整度：必须写清画面整体感、主体占比、背景铺满、视觉重心、产品/人物完整性、边缘裁切限制和留白控制。禁止底部白条、左右白边、卡片边框、无意义大留白、主体被裁剪、产品太小、画面重心偏移或像截图一样的外框。',
    '17. 交付限制：直接生成最终商业成图，不输出设计稿说明，不输出 JSON，不要让画面出现软件界面、模板管理信息或提示词说明文字。',
    '',
    '最终提示词建议控制在 900-1500 个中文字符左右。优先写清产品理解、核心创意、画面结构、字体排版和可执行的视觉设计，不用长篇复述产品细节。',
    '',
    '七、字体和文字的专业要求：',
    `- 如果需要文字，最终提示词不能只写“添加文字”。必须具体到：${textLanguage}标题/卖点内容、字体气质、字重、字形、字号层级、字距、行距、排版位置、对齐方式、颜色、材质、阴影或描边、与产品的空间关系、可读性要求和审美目的。`,
    '- 可根据文字呈现方式、产品品类和场景需求选择一种主导字体系统：现代无衬线粗体、杂志标题字体、圆角粗体、手写贴纸字、运动速度感斜体、金属立体字、玻璃透明字、柔光发光字、低饱和高级字、品牌大字背景字、背景海报字、空间透视字、图形化标题字、压纹浮雕字、半透明磨砂标签字等；不要把多种字体风格堆在一起。',
    '- 文字必须有明确版式位置和视觉职能，例如左上负空间、右侧色块、中上方标题区、主体背后背景大字、场景墙面/地面透视字、产品旁精致标签、沿视觉动线排列的图形化标题；位置要服务构图，不要随机漂浮。',
    `- 图片中文字必须使用${textLanguage}。除非用户填写的文案本身就是其他语言或选择了自定义语言，不要生成其他语言、拼音、乱码或无意义字母。`,
    `- 自动卖点模式下，最终提示词必须写出具体${textLanguage}短句和字体方案，禁止保留“自动生成少量卖点”这种界面选项文字。`,
    '- 文字必须与画面有设计关系，可以沿负空间、光影方向、背景色块、产品轮廓、场景透视或视觉动线排布；可成为背景视觉、品牌氛围和画面结构的一部分，但不得贴在画面底部白条里，也不得做成普通字幕、说明栏或截图式边栏文字。',
    '',
    '八、场景和灯光的专业要求：',
    '- 场景必须包含空间、表面、背景、道具、色彩和商业目的，不允许空泛写“高端背景”。',
    '- 灯光必须包含方向和效果，例如左前方大柔光箱、弱辅光、背后轮廓光、产品边缘高光、柔和接触阴影、玻璃反射控制、金属高光控制、低对比柔光或强对比广告光。',
    '- 产品细节必须由上传产品图决定；不要为了氛围创造上传图中没有的结构、颜色、Logo、纹理、图案或卖点。',
    '- 构图必须像完整商业摄影成片，而不是裁剪后的截图；背景、人物、产品和文字之间要有完整视觉关系。',
    '',
    '九、输出格式：',
    '- 只输出最终图片生成提示词。',
    '- 使用中文分段正文，可以保留短标题，但不要输出 JSON。',
    '- 不要解释分析过程。',
    '- 不要提到“软件界面”“提示词输入框”“模板管理”“本次模板参数”“用户参数硬约束”“最终硬约束”等界面或调试词。',
  ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSmartMainParameterGuard(
  item: SmartSchemeItem,
  userPrompt: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const productName = normalizeText(values.productName) || '由上传产品图自动识别的产品';
  const productDescription = normalizeText(values.productDescription);
  const commercialTask = resolveSmartValue(values, 'commercialTask', 'customCommercialTask');
  const imageStructure = resolveSmartValue(values, 'imageStructure', 'customImageStructure');
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const sceneMood = resolveSmartValue(values, 'sceneMood', 'customSceneMood');
  const referenceUsage = normalizeText(values.referenceUsage);
  const textStrategy = resolveSmartValue(values, 'textStrategy', 'customTextStrategy', NO_TEXT_OPTION);
  const textLanguage = resolveTextLanguage(values);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const noTextOverride = containsNoTextIntent(extraRequirement, userExtraRequirement);
  const noTextRequired = noTextOverride || textStrategy === NO_TEXT_OPTION;
  const productGuard = '产品外观以上传产品图为准，保持一致；不要改色、变形、重设计、增删图案、替换品类或编造上传图不可确认的细节。';
  const textGuardSummary = noTextRequired
    ? '无文字；禁止标题、卖点、字幕、边栏字、装饰字、价格、二维码和水印。'
    : `如生成文字，必须使用${textLanguage}短文案，并作为海报级字体设计融入构图；需要明确字体层级、位置、材质、描边/投影/立体/手写/贴纸等艺术效果；禁止生成其他语言、乱码、底部白条、普通字幕和廉价贴字。`;
  const compositionGuard = '背景铺满画幅，主体比例稳定，人物和产品完整清晰；禁止左右白边、底部白条、卡片外框、无意义留白、主体裁切和产品过小。';

  return [
    '【最终硬约束】',
    `- 产品：${productName}。${productGuard}`,
    commercialTask ? `- 商业任务：${commercialTask}。` : '',
    imageStructure ? `- 画面组织：${imageStructure}。` : '',
    informationSystem ? `- 信息系统：${informationSystem}。` : '',
    productDescription ? `- 产品使用方式：${productDescription}` : '',
    personSetting === '无人物'
      ? '- 人物：无人物，不出现模特、手、脸或身体局部。'
      : personSetting
        ? `- 人物：${personSetting}。必须严格执行，不得改成相反特征。`
        : '',
    sceneMood ? `- 场景：${sceneMood}。背景、空间、光线和色彩必须匹配该场景。` : '',
    hasReferenceImages && referenceUsage ? `- 参考图用途：${referenceUsage}` : '',
    templateReferenceInstruction,
    `- 文字：${textGuardSummary}`,
    `- 构图：${compositionGuard}`,
    extraRequirement ? `- 补充要求：${extraRequirement}` : '',
    userExtraRequirement ? `- 用户自由提示词：${userExtraRequirement}` : '',
    `- 输出比例：${item.aspectRatio}`,
    '- 输出画质：8K 超清，细节丰富。',
  ].filter(Boolean).join('\n').trim();
}

const buildPosterCopyInstruction = ({
  copyStrategy,
  textLanguage,
  posterText,
  ctaText,
  campaignInfo,
  posterTheme,
  noTextOverride,
}: {
  copyStrategy: string;
  textLanguage: string;
  posterText: string;
  ctaText: string;
  campaignInfo: string;
  posterTheme: string;
  noTextOverride: boolean;
}) => {
  if (noTextOverride || copyStrategy === NO_TEXT_OPTION) {
    return '本张海报不生成任何可读文字、标题、卖点、价格、CTA、边栏字、装饰字、二维码、活动标签或水印；只通过产品、色彩、构图和图形氛围完成宣传。';
  }

  const base = [
    `图片中文字必须使用${textLanguage}；除非用户文案本身是其他语言，否则禁止生成无关语言、拼音、乱码或无意义字母。`,
    '文字必须是电商海报版式系统的一部分，不是简单盖在图片上的说明层。需要形成主标题、辅助卖点、活动/利益点、CTA 的清晰阅读层级。',
    '文字可以是背景海报大字、3D 立体促销字、空间透视字、品牌氛围字、节日祝福字、价格爆点、促销角标或精致信息标签，但必须与产品、图形元素、光影和负空间形成统一视觉系统。',
    '字体需要写清字重、字形、字号层级、字距、排版网格、对齐方式、位置、颜色、材质、描边/投影/发光/浮雕/立体/压纹/贴纸/金属/玻璃等效果；不能做成底部字幕、白条文字、系统默认字体或廉价贴字。',
  ].join('');

  if (copyStrategy === AUTO_SELLING_TEXT_OPTION) {
    return [
      `根据产品图、产品名称、海报类型、主题/活动说明和活动/利益点，自动生成 1 个${textLanguage}主标题、1-2 条短卖点，必要时生成 1 个短 CTA。`,
      posterTheme ? `主题/活动说明：${posterTheme}。文案需要围绕该主题展开。` : '',
      campaignInfo ? `活动/利益点只能基于用户提供内容：${campaignInfo}；不得编造不存在的价格、折扣、库存、认证或功效数据。` : '用户未提供具体优惠时，不得编造价格、折扣、库存、认证或功效数据；可生成不含具体数值的泛活动文案。',
      '最终提示词必须直接写出推荐文案，不能保留“自动生成少量中文卖点”之类界面选项。',
      base,
    ].filter(Boolean).join('');
  }

  if (copyStrategy === '手动输入海报文案') {
    return [
      posterText
        ? `只使用用户填写的海报文案作为主要文字：${posterText}。`
        : '用户选择手动文案但未填写内容时，改为少文字海报，不主动编造完整活动文案。',
      ctaText ? `CTA 使用：${ctaText}。` : '',
      base,
    ].filter(Boolean).join('');
  }

  if (copyStrategy === '标题+副标题+CTA') {
    return [
      posterText
        ? `将用户填写的内容拆分为主标题、副标题和辅助卖点：${posterText}。`
        : `根据产品、海报类型和主题/活动说明生成${textLanguage}主标题、副标题和 1 条短卖点。`,
      ctaText ? `CTA 使用：${ctaText}。` : 'CTA 可根据海报类型和主题生成 1 个短行动文案，但不得编造具体价格或优惠数值。',
      base,
    ].join('');
  }

  return [
    `按以下自定义文案策略执行：${copyStrategy}。`,
    posterText ? `用户提供的海报文案：${posterText}。` : '',
    ctaText ? `CTA：${ctaText}。` : '',
    base,
  ].filter(Boolean).join('');
};

export function renderSmartPosterComposerPrompt(
  item: SmartSchemeItem,
  userPrompt: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const productName = normalizeText(values.productName) || '由上传产品图自动识别';
  const brandName = normalizeText(values.brandName);
  const productDescription = normalizeText(values.productDescription);
  const posterCategory = resolveSmartValue(values, 'posterCategory', 'customPosterCategory');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const backgroundReference = resolveSmartValue(values, 'backgroundReference', 'customBackgroundReference');
  const festivalName = normalizeText(values.festivalName);
  const posterTheme = normalizeText(values.posterTheme);
  const campaignInfo = normalizeText(values.campaignInfo);
  const copyStrategy = resolveSmartValue(values, 'posterCopyStrategy', 'customPosterCopyStrategy', AUTO_SELLING_TEXT_OPTION);
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const textLanguage = resolveTextLanguage(values);
  const posterText = normalizeText(values.posterText);
  const ctaText = normalizeText(values.ctaText);
  const visualSceneStyle = resolveSmartValue(values, 'visualSceneStyle', 'customVisualSceneStyle');
  const layoutStructure = resolveSmartValue(values, 'layoutStructure', 'customLayoutStructure');
  const typographyStyle = resolveSmartValue(values, 'typographyStyle', 'customTypographyStyle');
  const colorStrategy = resolveSmartValue(values, 'colorStrategy', 'customColorStrategy');
  const graphicElements = resolveSmartValue(values, 'graphicElements', 'customGraphicElements');
  const referenceUsage = normalizeText(values.referenceUsage);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const noTextOverride = containsNoTextIntent(extraRequirement, userExtraRequirement, posterText);
  const effectiveCopyStrategy = noTextOverride ? NO_TEXT_OPTION : copyStrategy;
  const copyInstruction = buildPosterCopyInstruction({
    copyStrategy: effectiveCopyStrategy,
    textLanguage,
    posterText,
    ctaText,
    campaignInfo,
    posterTheme,
    noTextOverride,
  });
  const referenceRule = hasReferenceImages
    ? (referenceUsage || '参考图只用于版式、构图、场景、人物姿势、光影、色彩或风格参考，不得覆盖上传产品图的产品外观。')
    : '';
  const holidayRule = posterCategory === '节日海报'
    ? (festivalName
      ? `本张海报是节日海报，具体节日为：${festivalName}。必须围绕该节日设计情绪、礼赠理由、文案和视觉元素。`
      : '本张海报是节日海报，但用户没有填写具体节日名称；不得擅自写出母亲节、520、七夕、中秋、春节等具体节日，只能生成泛节日礼赠、祝福或庆典氛围。')
    : '';

  return [
    '你是专业电商海报视觉工程专家、广告创意总监、商业美术指导、字体设计师和图片生成提示词编译器。',
    '你会收到上传产品图、可能的参考图、用户自由提示词和当前海报模板参数。你的任务是输出一条可直接发送给图片模型的最终中文生产提示词，用于生成一张单体电商海报成图。',
    '',
    '一、海报定位',
    '- 海报图不是普通产品图、不是详情页模块、不是多图套图，而是一张可单独投放、发布、推广、印刷或作为活动 KV 使用的强视觉电商单张广告图。',
    '- 海报不只等于促销海报。可生成产品主视觉海报、促销海报、节日海报、新品海报、品牌 KV 海报、社媒种草海报、人物场景海报、食品饮品海报、菜单价目海报、标签贴纸海报、复古插画海报或用户自定义海报。',
    '- 画面必须有强主视觉、明确画面风格、清晰文案层级、产品中心地位、电商广告完成度和平台投放感。',
    '',
    '二、产品真实性最高优先级',
    '- 上传产品图是产品外观唯一真实来源。最终图片中的产品必须与上传产品图保持一致，不得改色、变形、重设计、替换品类或编造上传图中没有的结构、材质、图案、Logo、包装、标签和卖点。',
    '- 不要长篇复述、猜测或扩写产品图中的细节。需要描述产品时，只用简短品类和“与上传产品图保持一致”的约束，让图片模型从上传产品图读取真实细节。',
    '- 产品必须是海报核心主体之一；即使文案、图形、节日氛围很强，也不能让产品被遮挡、变小、失焦或被装饰抢走主视觉。',
    '',
    '三、内部分析任务（必须执行，但不要输出分析过程）',
    '1. 识别产品品类、目标买家、购买理由、适合的海报类型、适合的画面风格、适合的文字策略和最有效的商业视觉钩子。',
    '2. 根据海报类型决定创意方向：产品主视觉强调产品英雄感；促销海报强调利益点与转化；节日海报强调具体节日名称、礼赠理由和情绪价值；新品海报强调上市感；品牌 KV 强调品牌识别；社媒种草强调传播记忆点；食品饮品强调食欲、清爽、液体、食材和质感；菜单价目强调清晰价目和分区；标签贴纸强调可爱标签、挂签、贴纸组和系列感；复古插画强调复古漫画、手绘角色、品牌年代感和招牌感。',
    '3. 画面风格是通用美术方向，不是产品题材。必须把用户选择的画面风格转成整体视觉语言，例如写实商业摄影、高端杂志广告、卡通化、复古插画、扁平图形设计、3D渲染、波普漫画、拼贴剪贴簿、手绘涂鸦、国潮/新中式、赛博未来或极简高级。',
    '4. 版式结构是海报排版方式，不是普通产品图构图。必须把用户选择的版式结构转成海报级排版系统，例如中心主视觉、左右分栏、上下分区、大标题主导、满版场景、对角线动势、环绕式构图、拼贴网格、信息卡片、价格促销版或杂志封面版。',
    '5. 根据字体规则、色彩策略和图形元素，设计一张单体海报的产品位置、标题位置、卖点信息、CTA、图形节奏、视觉动线、负空间和裁切边界。',
    '6. 根据信息系统决定海报主要承载的商业信息：产品+主标题、产品+活动利益点、产品+价格/优惠、产品+人物互动、产品+品牌识别、产品+社媒种草、菜单价目、标签贴纸组或纯视觉产品KV。',
    `7. ${holidayRule || '如果不是节日海报，不要强行加入节日元素；只按海报类型、主题/活动说明和产品属性设计。'}`,
    '',
    '四、当前海报参数',
    buildOptionalLine('产品名称', productName),
    buildOptionalLine('品牌名称', brandName),
    buildOptionalLine('产品图说明', productDescription),
    buildOptionalLine('海报类型', posterCategory),
    buildOptionalLine('人物设定', personSetting),
    buildOptionalLine('背景参考', backgroundReference),
    buildOptionalLine('节日名称', posterCategory === '节日海报' ? festivalName : ''),
    buildOptionalLine('主题/活动说明', posterTheme),
    buildOptionalLine('活动/利益点', campaignInfo),
    buildOptionalLine('文案策略', effectiveCopyStrategy),
    buildOptionalLine('海报文案', posterText),
    buildOptionalLine('CTA', ctaText),
    buildOptionalLine('信息系统', informationSystem),
    buildOptionalLine('画面风格', visualSceneStyle),
    buildOptionalLine('版式结构', layoutStructure),
    buildOptionalLine('字体规则', typographyStyle),
    buildOptionalLine('色彩策略', colorStrategy),
    buildOptionalLine('图形元素', graphicElements),
    buildOptionalLine('参考图用途', hasReferenceImages ? referenceRule : ''),
    templateReferenceInstruction,
    buildOptionalLine('补充要求', extraRequirement),
    buildOptionalLine('用户自由提示词', userExtraRequirement),
    buildOptionalLine('画幅比例', item.aspectRatio),
    buildOptionalLine('输出画质', '8K 超清，细节丰富'),
    '',
    '五、文案与字体规则',
    copyInstruction,
    '',
    '六、最终提示词必须包含的内容',
    '1. 商业海报目标：说明这是一张单体电商海报，并明确海报类型、主题/活动说明、使用场景和宣传任务；如果是节日海报且用户填写了节日名称，必须写出该节日名称。',
    '2. 产品一致性：一句话说明产品来自上传产品图，产品外观保持一致，不扩写或编造产品细节。',
    '3. 核心创意与画面风格：明确第一眼看什么，以及画面采用哪种通用美术风格，例如写实商业摄影、高端杂志广告、卡通化、复古插画、扁平图形设计、3D渲染、波普漫画、拼贴剪贴簿、手绘涂鸦、国潮/新中式、赛博未来或极简高级。必须说明该风格如何服务产品和买家感受。',
    '4. 信息系统：写清这张海报主要承载哪类商业信息，如产品+主标题、产品+活动利益点、产品+价格/优惠、产品+人物互动、产品+品牌识别、产品+社媒种草文案、产品+菜单/价目、产品+标签贴纸组或纯视觉产品KV。',
    '5. 版式结构：写清产品、标题、副标题、卖点、CTA、品牌名、图形元素、负空间和阅读顺序的位置关系；如果选择拼贴网格、信息卡片、价格促销版、杂志封面版等版式，必须写清分区、层级、对齐、标题权重和阅读路径，不能只写“高级排版”。',
    '6. 文案与字体设计：如果需要文字，必须写出具体文案内容和字体美术指导；如果不需要文字，明确禁止任何可读文字。',
    '7. 海报图形元素：根据海报设计需要选择标题底板、几何色块、贴纸标签、价格牌、促销角标、手绘线条、速度线/动势线、光效/闪光、纹理颗粒、装饰图案、边框/分割线或无装饰，并说明位置、数量、层级和作用。',
    '8. 色彩策略：说明产品主色不被改变；背景色、辅助色和强调色如何服务海报类型、画面风格和主题；可使用品牌主色、高对比撞色、单色主视觉、渐变光感、复古胶片色、清爽高明度、暗色高级、节日氛围色、国潮红金、黑金奢华或柔和低饱和，但不能脏乱廉价。',
    '9. 背景场景与空间：写清背景空间或平面设计背景如何承托产品和文字，包括真实场景、棚拍背景、插画背景、抽象图形背景、品牌色块背景、拼贴背景或 3D 空间；说明台面/地面/材质/道具克制度。',
    '10. 光影与商业质感：写清主光、辅光、轮廓光、反射高光、阴影软硬、发光元素、产品边缘高光、商业棚拍或广告渲染质感。',
    '11. 参考图使用边界：仅当实际收到参考图时说明参考图用途；没有参考图时不要提参考图。',
    '12. 交付限制：直接生成最终商业海报图，不输出设计稿说明，不输出 JSON，不出现软件界面、模板管理信息或提示词说明文字。',
    '',
    '七、输出格式',
    '- 只输出最终图片生成提示词。',
    '- 使用中文分段正文，可以保留短标题，但不要输出 JSON。',
    '- 不要解释分析过程。',
    '- 不要提到“提示词输入框”“模板参数”“用户参数硬约束”“本次设置”等软件界面词。',
    '- 最终提示词建议 900-1500 个中文字符，重点写清电商海报目的、画面风格、版式结构、文字系统、图形元素、色彩与光影；不要长篇复述产品细节。',
  ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSmartPosterParameterGuard(
  item: SmartSchemeItem,
  userPrompt: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const productName = normalizeText(values.productName) || '由上传产品图自动识别的产品';
  const posterCategory = resolveSmartValue(values, 'posterCategory', 'customPosterCategory');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const backgroundReference = resolveSmartValue(values, 'backgroundReference', 'customBackgroundReference');
  const festivalName = normalizeText(values.festivalName);
  const posterTheme = normalizeText(values.posterTheme);
  const campaignInfo = normalizeText(values.campaignInfo);
  const copyStrategy = resolveSmartValue(values, 'posterCopyStrategy', 'customPosterCopyStrategy', AUTO_SELLING_TEXT_OPTION);
  const posterText = normalizeText(values.posterText);
  const ctaText = normalizeText(values.ctaText);
  const textLanguage = resolveTextLanguage(values);
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const visualSceneStyle = resolveSmartValue(values, 'visualSceneStyle', 'customVisualSceneStyle');
  const layoutStructure = resolveSmartValue(values, 'layoutStructure', 'customLayoutStructure');
  const typographyStyle = resolveSmartValue(values, 'typographyStyle', 'customTypographyStyle');
  const colorStrategy = resolveSmartValue(values, 'colorStrategy', 'customColorStrategy');
  const graphicElements = resolveSmartValue(values, 'graphicElements', 'customGraphicElements');
  const referenceUsage = normalizeText(values.referenceUsage);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const noTextOverride = containsNoTextIntent(extraRequirement, userExtraRequirement, posterText);
  const noTextRequired = noTextOverride || copyStrategy === NO_TEXT_OPTION;

  return [
    '【海报最终硬约束】',
    `- 产品：${productName}。产品外观以上传产品图为准，保持一致；不要改色、变形、重设计、替换品类或编造上传图不可确认的产品细节。`,
    `- 海报类型：${posterCategory}。必须生成单张电商海报，不是普通产品图、详情页模块或多图套图。`,
    personSetting === '无人物'
      ? '- 人物：无人物；禁止生成模特、手部、脸部、人体轮廓或人物残影。'
      : personSetting
        ? `- 人物设定：${personSetting}。人物只服务产品展示，不得覆盖、替换或改变产品真实外观。`
        : '',
    backgroundReference ? `- 背景参考：${backgroundReference}。背景必须服务海报主视觉和产品展示。` : '',
    posterCategory === '节日海报'
      ? (festivalName ? `- 节日名称：${festivalName}。必须围绕该节日设计文案、场景和情绪。` : '- 节日名称：用户未填写具体节日；不得擅自指定具体节日名称，只能做泛节日礼赠或庆典氛围。')
      : '',
    posterTheme ? `- 主题/活动说明：${posterTheme}。` : '',
    campaignInfo ? `- 活动/利益点：${campaignInfo}。不得编造用户未提供的价格、折扣、库存、认证、功效数值或平台规则。` : '- 活动/利益点：用户未提供具体优惠时，不得编造价格、折扣、库存、认证或功效数据。',
    `- 信息系统：${informationSystem}。`,
    `- 视觉：画面风格=${visualSceneStyle}；版式结构=${layoutStructure}；色彩策略=${colorStrategy}；图形元素=${graphicElements}。`,
    noTextRequired
      ? '- 文字：无文字；禁止标题、卖点、活动字、价格、CTA、边栏字、装饰字、二维码和水印。'
      : `- 文字：使用${textLanguage}；文案策略=${copyStrategy}；海报文案=${posterText || '可由文字模型按产品、海报类型和主题生成'}；CTA=${ctaText || '可按海报类型和主题生成短行动文案'}；字体规则=${typographyStyle}。文字必须作为海报视觉系统，不得是底部字幕、白条说明、系统默认字体或乱码。`,
    hasReferenceImages && referenceUsage ? `- 参考图用途：${referenceUsage}` : '',
    templateReferenceInstruction,
    extraRequirement ? `- 补充要求：${extraRequirement}` : '',
    userExtraRequirement ? `- 用户自由提示词：${userExtraRequirement}` : '',
    `- 输出比例：${item.aspectRatio}`,
    '- 输出画质：8K 超清，细节丰富。',
  ].filter(Boolean).join('\n').trim();
}

const buildDetailProductGuard = (productName: string) =>
  [
    `产品主体：${productName || '上传产品图中的产品'}`,
    '所有上传产品图共同构成产品外观真实来源，可能包含正面、背面、侧面、局部、包装、标签、使用状态或不同角度。',
    '最终图片必须综合参考多张产品图中一致的产品轮廓、比例、颜色、结构、材质观感、图案/Logo/标签位置、包装形态和可见细节，并保持产品外观一致。',
    '如果多张产品图存在角度、光线、裁切或展示状态差异，优先提取稳定一致特征；如果信息冲突，以最清晰、最完整、最能代表产品主体的产品图为准，不要混合出不存在的新款式。',
    '不得改色、变形、重设计、替换产品类型、增加上传图中没有的装饰、功能、材质、参数、认证或品牌背书。',
    '最终提示词不要把每张产品图逐项复述成冗长清单；需要描述产品时，只用“综合参考所有上传产品图并保持产品外观一致”的约束，让图片模型从多张产品图读取真实细节。',
  ].join('');

const buildExactDetailLayoutRule = (direction: string, strictness: string) => {
  const normalized = direction.replace(/\s/g, '');
  const strictLead = strictness === '严格按所选版式'
    ? '版式严格度：严格按所选版式。这是硬性版式约束，最终提示词必须明确写入，不允许被自动改成其他布局。'
    : strictness === '允许轻微调整'
      ? '版式严格度：允许轻微调整。可以为适配产品比例做小幅调整，但必须保留所选版式的核心结构。'
      : '版式严格度：更自由创意。可以做商业化创意变化，但不能偏离当前详情页类型和产品主体。';

  if (/3×3|3x3|九宫格/i.test(normalized)) {
    return `${strictLead} 必须生成精确 3×3 九宫格，共 9 个清晰画面单元，单元边界、间距和节奏明确；禁止生成 2×2 四宫格、四张拼图、六宫格、三宫格、单张海报或任意非 9 单元布局。9 个单元必须属于同一套商业详情页视觉系统，产品外观始终与上传产品图一致。`;
  }
  if (/2×2|2x2|四宫格/i.test(normalized)) {
    return `${strictLead} 必须生成精确 2×2 四宫格，共 4 个清晰画面单元；禁止生成 3×3 九宫格、三段式、单张海报或不规则拼贴。`;
  }
  if (/三段式/.test(normalized)) {
    return `${strictLead} 必须生成 3 个纵向或横向清晰分区，分别承担主产品、局部/卖点和氛围/辅助信息；禁止变成 2 段、4 段或普通单图。`;
  }
  if (/主图\+3个局部|3个局部|3个.*(?:局部|细节|标注|放大|callout)/i.test(normalized)) {
    return `${strictLead} 必须出现 1 个产品主视觉和正好 3 个局部细节/放大框/callout，局部框需要与主产品有清晰指引关系；禁止多于或少于 3 个局部点。`;
  }
  if (/4个局部|4个.*(?:局部|细节|标注|放大|callout)/i.test(normalized)) {
    return `${strictLead} 必须出现正好 4 个局部细节/放大框/callout，信息层级整齐统一；禁止多于或少于 4 个局部点。`;
  }
  if (/3个卖点|3.*卖点卡/.test(normalized)) {
    return `${strictLead} 必须生成正好 3 个卖点信息卡，每个卡片包含短标题和极短说明或图标；禁止生成 2 个、4 个或更多卖点卡。`;
  }
  if (/4个卖点|4.*卖点卡/.test(normalized)) {
    return `${strictLead} 必须生成正好 4 个卖点信息卡，使用统一图标、标题和卡片样式；禁止生成 3 个、5 个或更多卖点卡。`;
  }
  if (/5个卖点|5.*卖点卡/.test(normalized)) {
    return `${strictLead} 必须生成正好 5 个卖点信息卡，信息短、齐、可读；禁止生成 4 个、6 个或更多卖点卡。`;
  }
  if (/规格表格|参数表格|对比参数表/.test(normalized)) {
    return `${strictLead} 必须生成清晰表格结构，有明确行列、表头或分组；如果没有用户提供的参数资料，表格不得编造具体数值。`;
  }
  if (/图标参数矩阵|信息卡矩阵|规格信息卡|参数信息条/.test(normalized)) {
    return `${strictLead} 必须生成规整矩阵结构，图标、短标题和信息卡保持统一对齐；禁止变成散乱贴纸或普通段落文字。`;
  }
  if (/产品穿插背景大字|背景大字|产品\+背景大字/.test(normalized)) {
    return `${strictLead} 必须让大字成为背景或版式结构的一部分，可被产品局部遮挡，形成前后层次；禁止做成底部字幕或随机角落小字。`;
  }
  if (/中轴对称/.test(normalized)) {
    return `${strictLead} 必须使用中轴对称或近似中轴的高级详情页构图，产品、标题、信息卡和留白沿中轴建立秩序；禁止变成杂乱拼贴。`;
  }
  return `${strictLead} 最终提示词必须把所选版式结构转化为可执行的产品位置、文字位置、信息层级和视觉动线，不能只复述“${direction}”。`;
};

const buildDetailTuningRule = (visualFocus: string, infoStructure: string) => {
  const focusRule = (() => {
    if (!visualFocus || visualFocus === SMART_OPTION) return '';
    if (visualFocus === '产品主体最大') return '视觉重点：产品主体必须占据最大视觉面积或最高视觉权重，其他文字、道具和背景只能辅助产品。';
    if (visualFocus === '文字视觉更强') return '视觉重点：文字可以成为强视觉元素，但必须服务产品理解，不能压过产品真实性和可见度。';
    if (visualFocus === '信息卡更强') return '视觉重点：信息卡、图标、卖点模块需要成为清晰的信息层级，排版整齐、可读、商业化。';
    if (visualFocus === '细节局部更强') return '视觉重点：局部细节、放大框、callout 和细节路径需要更突出，但所有细节只能来自上传图或用户资料。';
    if (visualFocus === '场景氛围更强') return '视觉重点：场景氛围、空间深度和光影需要更有商业审美，但产品仍是第一主体。';
    return `视觉重点：${visualFocus}。`;
  })();

  const infoStructureRule = (() => {
    if (!infoStructure || infoStructure === SMART_OPTION) return '';
    if (infoStructure === '无文字/极少文字') return '信息结构：无文字或极少文字，只允许必要短标签；禁止大段文字、底部字幕和随机装饰字。';
    if (infoStructure === '主标题+副标题' || infoStructure === '主标题主导') return '信息结构：主标题和副标题承担第一阅读入口，需要有明确字体气质、字号层级、位置和负空间关系。';
    if (infoStructure === '标题+卖点卡' || infoStructure === '卖点卡片主导') return '信息结构：标题负责吸引注意，卖点卡负责信息传递，需要短标题、图标/标识和清晰卡片层级。';
    if (infoStructure === '局部标签说明' || infoStructure === '局部标签主导') return '信息结构：局部标签和标注线承担说明作用，需要贴近细节但不遮挡产品。';
    if (infoStructure === '参数表格' || infoStructure === '参数表格主导') return '信息结构：参数表格或参数卡承担信息主体，只允许使用用户提供的真实参数。';
    if (infoStructure === '图标短标签') return '信息结构：使用图标+短标签组织信息，每个标签只表达一个清晰卖点或属性，保持统一对齐。';
    if (infoStructure === '背景大字+短卖点' || infoStructure === '背景大字主导') return '信息结构：背景大字承担视觉结构，短卖点承担补充说明；背景字可作为低对比海报字、压纹字或空间透视字，但产品必须在前景清晰可见。';
    return `信息结构：${infoStructure}。`;
  })();

  return [focusRule, infoStructureRule].filter(Boolean).join('\n');
};

const buildDetailSectionDirective = (
  sectionKey: string,
  direction: string,
  note: string,
  hasSpecs: boolean,
  strictness: string,
  visualFocus: string,
  infoStructure: string,
) => {
  const effectiveDirection = direction && direction !== SMART_OPTION ? direction : '根据产品图和统一视觉风格智能选择';
  const noteLine = note ? `用户对本张图的细化要求：${note}` : '';
  const exactLayoutRule = buildExactDetailLayoutRule(effectiveDirection, strictness);
  const tuningRule = buildDetailTuningRule(visualFocus, infoStructure);

  if (sectionKey === 'productHero') {
    return [
      '本张图类型：产品主视觉详情页。它应像详情页首屏或模块开头，第一眼让用户看清产品和整体商业气质。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '画面需要有明确主标题、短卖点或留白区，产品为第一视觉中心；可采用大产品、真人展示、手持使用、静物陈列、品牌色块或场景首屏，但不能让背景、人物或文字抢过产品。',
      '如果上传了多张产品图，需要优先用最完整的主产品图确定主视觉外观，其他角度、局部或包装图只用于补充产品一致性和可见细节边界。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'productCollage') {
    return [
      '本张图类型：产品拼接详情页。它应通过多画面拼接、局部切片、不同构图或同一产品的多个视觉片段增强产品识别。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '如果上传了多张产品图，可把它们作为同一产品的正面、背面、侧面、包装、局部或使用状态证据，组合成多角度拼接，但必须保持同一产品外观一致。',
      '如果只有一张产品图或单一角度，不能编造不可见的背面、侧面、内部结构、其他颜色或其他款式；只能基于可见产品主体做同主体重复构图、局部裁切、大小层级、产品图形化排列和安全的细节切片。',
      '如果版式结构包含前后对照或使用前后，只能表现用户资料或产品图能支持的视觉变化；没有依据时改成安全的场景/状态对比，不生成虚假功效。',
      '拼接区域必须统一在同一套详情页视觉系统中，不像随机拼图，不出现不一致型号、颜色或结构。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'productDetail') {
    return [
      '本张图类型：产品细节详情页。它应突出产品可见细节、局部结构、做工、包装局部或设计亮点。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '可以使用放大镜、圆窗细节、线条标注、局部切片、短标签和整体产品小预览；所有细节必须来自上传产品图可见内容或用户明确指定内容。',
      '如果多张产品图包含局部图、包装图、标签图、细节图或不同角度，需要优先提取其中清晰可见且稳定一致的细节；看不清或不确定的局部不要写成确定事实。',
      '禁止创造上传图不可见的接口、缝线、五金、Logo、材质成分、内部结构或功能部件。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'materialTexture') {
    return [
      '本张图类型：材质质感详情页。它应强化产品可见材质观感、触感联想、光泽、纹理、透明度、柔软度、厚实感或精致度。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '可以通过微距、柔光、轮廓光、材质背景、局部高光和克制文字表达质感，但不能把视觉观感写成确定成分或性能。',
      '材质判断必须综合多张产品图的可见光泽、纹理、厚度、透明度、反射和边缘形态；不同图片光线导致的色偏或高光差异不能被当成产品本身变化。',
      '除非用户资料明确提供，否则禁止写真皮、纯棉、防水、防刮、抗菌、食品级、医疗级、专利材质等不可验证属性。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'sceneShowcase') {
    return [
      '本张图类型：场景展示详情页。它应把产品放入真实可信、审美统一的商业化使用场景，让用户想象使用方式、空间比例和生活方式价值。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '场景必须服务产品，产品仍是第一视觉焦点；道具数量克制，背景有前中后景和光源逻辑，不做杂乱生活照。',
      '场景中的产品外观必须综合参考所有上传产品图，不允许因为场景化而改变产品颜色、结构、比例、包装或关键可见细节。',
      '如果出现人物，人物只服务于产品展示，不遮挡产品关键部位，不改变产品外观。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'sellingPoints') {
    return [
      '本张图类型：核心卖点详情页。它应把购买理由做成清晰、可读、有设计感的信息模块。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      '优先使用用户提供的产品资料、卖点资料、参数图、包装图可读文字或补充要求；如果没有明确卖点，只能从可见外观、质感、场景价值和使用感受中提炼克制短文案。',
      '如果多张产品图包含包装文字、标签、局部说明或参数页，只能使用清晰可读且不冲突的信息；读不清的文字不要猜。',
      '禁止编造具体功效百分比、检测结果、认证、销量、排名、专利、医学功效或无法证明的数据。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  if (sectionKey === 'specParams') {
    return [
      '本张图类型：规格参数详情页。它应把用户提供的参数、规格、尺寸、容量、材质说明或包装信息做成清晰的信息卡/表格。',
      `版式结构：${effectiveDirection}。`,
      exactLayoutRule,
      tuningRule,
      hasSpecs
        ? '只允许使用用户在产品参数/规格资料、上传参数图、包装图、标签图或补充要求中提供的具体参数。'
        : '当前没有明确产品参数资料时，不得生成具体数值、尺寸、容量、重量、材质比例、功效数据或认证信息；应改为极简信息卡结构或提示图片模型只做非数值的品类信息展示。',
      '如果多张产品图中包含参数或包装信息，需要只提取清晰可读且互相一致的内容；不清晰、不完整或互相冲突的参数不要写进最终提示词。',
      '参数区文字必须清晰、层级稳定，不能乱码，不能写虚假规格。',
      noteLine,
    ].filter(Boolean).join('\n');
  }

  return [
    '本张图类型：通用详情页。',
    `版式结构：${effectiveDirection}。`,
    exactLayoutRule,
    tuningRule,
    noteLine,
  ].filter(Boolean).join('\n');
};

export function renderSmartDetailComposerPrompt(
  item: SmartSchemeItem,
  userPrompt: string,
  sectionKey: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const section = getSmartDetailSection(sectionKey) || SMART_DETAIL_SECTION_OPTIONS[0];
  const selectedLabels = parseSmartDetailSections(values.detailSections)
    .map(key => getSmartDetailSection(key)?.label)
    .filter(Boolean)
    .join('、');
  const productName = normalizeText(values.productName) || '由上传产品图自动识别';
  const visualStyle = resolveSmartValue(values, 'visualStyle', 'customVisualStyle');
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const typographyStyle = resolveSmartValue(values, 'typographyStyle', 'customTypographyStyle');
  const graphicElements = resolveSmartValue(values, 'graphicElements', 'customGraphicElements');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const backgroundStyle = resolveSmartValue(values, 'backgroundStyle', 'customBackgroundStyle');
  const textDensity = resolveSmartValue(values, 'textDensity', 'customTextDensity');
  const textLanguage = resolveTextLanguage(values);
  const productInfo = normalizeText(values.productInfo);
  const productSpecs = normalizeText(values.productSpecs);
  const referenceUsage = normalizeText(values.referenceUsage);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const rawDirection = normalizeText(values[`detail_${section.key}_direction`]) || SMART_OPTION;
  const customDirection = normalizeText(values[`detail_${section.key}_customDirection`]);
  const direction = rawDirection === CUSTOM_OPTION ? customDirection || CUSTOM_OPTION : rawDirection;
  const strictness = normalizeText(values[`detail_${section.key}_strictness`]) || '严格按所选版式';
  const visualFocus = resolveDetailValue(values, `detail_${section.key}_visualFocus`, `detail_${section.key}_customVisualFocus`);
  const infoStructure = resolveDetailValue(values, `detail_${section.key}_textRole`, `detail_${section.key}_customTextRole`);
  const note = normalizeText(values[`detail_${section.key}_note`]);
  const hasSpecs = Boolean(productSpecs || /参数|规格|尺寸|容量|重量|型号|成分|材质|功率|电压|尺码/.test(userExtraRequirement));
  const productGuard = buildDetailProductGuard(productName);
  const sectionDirective = buildDetailSectionDirective(section.key, direction, note, hasSpecs, strictness, visualFocus, infoStructure);
  const referenceRule = hasReferenceImages
    ? (referenceUsage
      ? `参考图只按以下用途参与生成：${referenceUsage}。如果参考图与产品图冲突，产品外观必须以产品图为准。`
      : '本次有参考图输入。文字模型需要自行判断参考图更适合作为版式、构图、人物、场景、背景、光影、风格或色彩参考；不得让参考图覆盖产品图中的产品真实性。')
    : '本次没有实际参考图输入时，最终提示词不得出现“参考图使用方案”段落，也不要提到参考图、参考图用途或参考图边界。';
  const productAuditGuide = [
    '你必须先在内部完成“产品视觉审计”，但不要把审计过程输出给用户。',
    '如果用户上传了多张产品图，你必须先把它们视为同一产品证据组：识别哪张是主产品图，哪些是角度图、局部图、包装图、标签图、参数图、使用状态图或细节补充图。',
    '产品视觉审计需要判断：产品品类、使用场景、买家最关心的信息、所有产品图中稳定一致的可见结构、不可改变的几何轮廓、固定组件、品牌/包装文字是否可读、主色/辅助色/强调色、材质观感、光学反应、设计风格、适合的目标人群和商业卖点边界。',
    '当多张产品图在角度、光线、比例、裁切、展示状态或文字清晰度上存在差异时，优先保留稳定一致的产品特征；冲突信息以最清晰、最完整、最像主产品图的图片为准，不得把不同图里的差异混合成新设计。',
    '所有不可变特征只能来自上传产品图、产品资料、参数资料、参考图用途、用户自由提示词和补充要求；无法确认、看不清或互相冲突的内容必须保持模糊约束，不得写成事实。',
    '产品视觉审计只用于内部理解，不允许在最终提示词中长篇复述产品颜色、图案、材质、纹理、Logo、包装文字、局部结构或细节清单。',
    '你需要把审计结果转化为最终图片提示词中的产品一致性约束、版式策略、文字策略和交付边界规则，不要输出“识别报告”或“分析结果”。',
  ].join('');
  const designSystemGuide = [
    '你必须像电商视觉设计师一样设计详情页模块，而不是简单描述一张产品图。',
    '每张详情页必须有清晰的商业目标、主视觉层级、阅读顺序、图文关系、信息密度、字体规则、色彩系统、图形风格、场景基调、光影和留白控制。',
    `必须执行用户设置的全局设计参数：统一视觉风格=${visualStyle}；信息系统=${informationSystem}；字体规则=${typographyStyle}；图形风格=${graphicElements}；人物设定=${personSetting}；场景基调=${backgroundStyle}；文字密度=${textDensity}。这些全局参数只用于保持整套详情页审美统一，不决定当前单图的具体排版。参数为“智能”时才允许你根据产品自动选择。`,
    '信息系统决定这张详情页主要承载的图文关系和商业信息，例如产品首屏标题系统、产品+卖点信息卡、产品+局部标注系统、产品+场景说明系统、产品+参数表格系统、产品+图标短标签、产品+背景大字或少文字视觉详情页。',
    '当前单图的具体排版只由“当前类型版式结构”决定。全局参数不得覆盖当前类型版式结构；如果全局审美和当前类型版式结构发生冲突，必须优先执行当前类型版式结构。',
    '场景基调必须按真实拍摄/使用场景理解：例如室内家居、都市街道、办公桌面、厨房餐桌、浴室洗漱台、卧室衣帽间、户外公园、健身运动、商场门店、摄影棚布景、奢华酒店或科技展台。最终提示词必须写清真实空间、地面/台面材质、道具数量、前中后景、光源和留白，不要只写“高级背景”。',
    '图形风格必须按电商详情页信息承载理解：例如卖点信息卡、图标短标签、细线标注、局部放大框、参数表格、对比分割线、步骤序号、流程箭头、品牌色标题底板、材质纹理切片等。每个图形元素都要有信息作用，不能只做无意义装饰。',
    `当前“版式结构”必须服务于【${section.label}】这一类详情页的商业任务，不能把其他详情页类型的结构硬套进来。例如产品拼接要强调多画面组织，产品细节要强调可见局部标注，材质质感要强调光泽/触感/微距，场景展示要强调使用场景，核心卖点要强调信息模块，规格参数要强调真实参数边界。`,
    '根据产品自动选择或执行最合适的详情页视觉语言：高端极简、清爽自然、科技专业、年轻潮流、奢华质感、温暖生活方式、杂志编辑、玻璃拟态、信息卡系统、局部放大标注、品牌色块或其他更适合产品的方式。',
    '文字不是覆盖层。文字可以是主标题、短卖点、局部标签、图标卡、参数卡、背景海报大字、品牌氛围字、空间透视字、材质压纹字、玻璃拟态信息牌或细线标注系统；必须服务产品理解和转化。',
    '字体必须根据产品和场景设计：可用现代无衬线、杂志衬线、圆角粗体、极细线、科技数字字、手写标注、3D 浮雕、玻璃磨砂、金属高光、低对比背景大字等，但同一张图只能有一个主字体气质和一个辅助字体气质，避免字体堆砌。',
    '图形风格必须有用途：用于引导视线、分区、放大细节、承载卖点、表达材质或组织参数；不要生成无意义装饰。',
    '产品主视觉详情页不能只做一张普通海报图；必须像详情页首屏模块：产品、标题、短卖点、场景基调、版式结构和视觉动线形成一个可购物的商业页面模块。',
  ].join('');
  const outputStructureGuide = [
    '最终提示词必须是给图片模型直接执行的生产提示词，建议 1200-2200 个中文字符。',
    '最终提示词必须从“产品一致性最高约束”开始，但产品约束只写 2-4 句：综合参考所有上传产品图、保持产品外观一致、不得改色/变形/重设计/替换品类/编造细节。不要在最终提示词中逐项描述产品颜色、图案、材质、纹理、Logo、包装文字或局部结构。',
    '如果本次有多张产品图，最终提示词需要明确“综合参考所有上传产品图，提取一致的产品外观和可见细节”；如果多图信息冲突，写明以最清晰、最完整的主产品图为准。',
    `最终提示词必须只针对当前【${section.label}】这一张图，不要生成其他详情页类型，不要输出整套详情页计划。`,
    '最终提示词必须包含：商业目标、产品一致性、当前详情页任务、信息系统、画面主视觉、版式结构、文字内容和字体设计、图形/信息卡/标注方式、场景背景、镜头构图、光影质感、色彩策略和数据边界。',
    '如果当前版式结构包含明确数量或网格，例如 3×3 九宫格、2×2 四宫格、3 个卖点卡、4 个局部放大框，最终提示词必须把数量和版式写成硬性要求，不得让图片模型自由改成其他数量或其他版式。',
    '如果需要文字，必须直接写出建议出现在图片中的短文案或文字结构；如果资料不足，则使用安全的审美型短语，不得编造功效、数值、认证或品牌背书。',
    '如果没有参考图，最终提示词不要提参考图；如果有参考图，必须明确参考图只按指定用途使用。',
    '最终只输出图片生成提示词，不输出 JSON、识别报告、内部步骤、软件界面词、模板字段清单或解释。'
  ].join('');

  return [
    '你是一名专业的电商视觉工程专家、详情页设计总监、商业摄影美术指导和提示词工程师。',
    '你的任务不是套用固定画面模板，而是根据上传产品图、可能的参考图、用户参数和当前详情页类型，设计一条可直接发送给在线图片模型执行的商业电商详情页图片生成提示词。',
    '你必须让文字模型承担“理解产品 + 设计详情页视觉方案 + 编译图片提示词”的职责。最终提示词需要像专业电商详情页设计需求，不是给人看的分析报告。',
    '最终图片应是一张独立的 9:16 竖版电商详情页模块图。每次只生成当前指定类型的一张详情页图，不要一次生成整套详情页，不要输出多张图的提示词。',
    '不要输出 JSON，不要解释分析过程，不要出现软件界面、模板管理信息或提示词说明文字。',
    '',
    '一、当前生成任务：',
    `- 当前只生成：${section.label}`,
    selectedLabels ? `- 用户本次勾选的详情页类型：${selectedLabels}。这些类型会被系统拆成多张图逐张生成；你只负责当前这一张。` : '',
    `- 统一视觉风格：${visualStyle}`,
    `- 信息系统：${informationSystem}`,
    `- 字体规则：${typographyStyle}`,
    `- 图形风格：${graphicElements}`,
    `- 人物设定：${personSetting}`,
    `- 场景基调：${backgroundStyle}`,
    `- 文字密度：${textDensity}`,
    `- 图片文字语言：${textLanguage}`,
    `- 当前类型版式结构：${direction}`,
    `- 当前类型版式严格度：${strictness}`,
    `- 当前类型视觉重点：${visualFocus}`,
    `- 当前类型信息结构：${infoStructure}`,
    buildOptionalLine('产品名称', productName),
    buildOptionalLine('产品资料', productInfo),
    buildOptionalLine('产品参数/规格资料', productSpecs),
    templateReferenceInstruction,
    buildOptionalLine('补充要求', extraRequirement),
    buildOptionalLine('用户自由提示词', userExtraRequirement),
    '',
    '二、内部产品视觉审计规则（必须执行，但不要输出审计过程）：',
    productAuditGuide,
    '',
    '三、产品真实性和数据边界：',
    `- ${productGuard}`,
    '- 如果上传产品图不止一张，最终提示词必须把它们作为同一产品的多图证据，不允许生成多个不同产品、不允许把不同角度混合成新款式、不允许让参考图覆盖产品图。',
    '- 用户提供的产品资料、参数资料、参考图用途和补充要求可以指导版式、文案、场景和卖点，但不能推翻产品图真实性。',
    '- 没有用户资料时，允许根据产品可见外观做审美型、场景型、质感型表达；不允许编造参数、功效、步骤、认证、销量、检测数据、配件清单、品牌背书或材质成分。',
    '- 有产品参数/规格资料时，只能使用用户提供的具体参数；没有参数资料时，不得生成具体数值。',
    '',
    '四、当前详情页类型规则：',
    sectionDirective,
    '',
    '五、通用详情页设计系统规则：',
    designSystemGuide,
    `- 图片中文字必须使用${textLanguage}。如果用户给了具体文案，优先使用用户文案；如果需要自动生成文案，必须根据产品、当前详情页类型和商业目标生成短、准、有设计感的${textLanguage}文字。`,
    '- 文字必须与版式协调：需要明确文字的位置、大小层级、字体气质、字重、字距、行距、颜色、材质、阴影/描边/浮雕/玻璃/手写/标签等效果，以及它和产品、背景、留白、图形风格的空间关系。',
    '- 禁止把文字做成底部字幕、白条说明、随机角落小字、乱码、无意义英文、低端促销贴片或系统默认字体。',
    '- 版式应有清晰阅读顺序和视觉层级：产品主体、标题、短卖点、局部细节、信息卡、图标、参数表或场景元素之间必须主次明确。',
    '- 如果场景基调选择了真实场景，最终提示词必须让产品自然存在于该场景中，并保持电商详情页的干净、可读和可购买感；不能生成杂乱生活照。',
    '- 如果图形风格需要功能徽章/认证标识，只能在用户资料或包装图明确提供对应信息时使用；否则只能做普通功能标签或卖点卡，不能编造认证。',
    '',
    '六、画面和摄影要求：',
    '- 默认按 9:16 竖版详情页构图设计，背景自然铺满画幅，产品和文字不互相遮挡。',
    '- 必须写清产品位置、产品占比、前中后景、留白区域、背景色、材质表面、道具克制度、视觉动线和裁切要求。',
    '- 必须写清主光、辅光、轮廓光、反射高光、阴影软硬、色温、空间层次和商业摄影质感。',
    '- 产品边缘清晰、细节真实、材质观感可信，背景和道具不能改变产品本身颜色或结构。',
    '',
    '七、参考图规则：',
    `- ${referenceRule}`,
    '',
    '八、最终提示词输出要求：',
    outputStructureGuide,
    '- 固定写入质量要求：8K 超清，细节丰富，商业详情页成图质感，边缘干净，文字清晰，无水印，无二维码，无乱码，无产品变形，无低清晰度，无明显 AI 瑕疵。',
  ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSmartDetailParameterGuard(
  item: SmartSchemeItem,
  userPrompt: string,
  sectionKey: string,
  hasReferenceImages = false,
) {
  const values = item.values || {};
  const section = getSmartDetailSection(sectionKey) || SMART_DETAIL_SECTION_OPTIONS[0];
  const productName = normalizeText(values.productName) || '由上传产品图自动识别的产品';
  const visualStyle = resolveSmartValue(values, 'visualStyle', 'customVisualStyle');
  const informationSystem = resolveSmartValue(values, 'informationSystem', 'customInformationSystem');
  const typographyStyle = resolveSmartValue(values, 'typographyStyle', 'customTypographyStyle');
  const graphicElements = resolveSmartValue(values, 'graphicElements', 'customGraphicElements');
  const personSetting = resolveSmartValue(values, 'personSetting', 'customPersonSetting');
  const backgroundStyle = resolveSmartValue(values, 'backgroundStyle', 'customBackgroundStyle');
  const textDensity = resolveSmartValue(values, 'textDensity', 'customTextDensity');
  const textLanguage = resolveTextLanguage(values);
  const productSpecs = normalizeText(values.productSpecs);
  const referenceUsage = normalizeText(values.referenceUsage);
  const extraRequirement = normalizeText(values.extraRequirement);
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  const rawDirection = normalizeText(values[`detail_${section.key}_direction`]) || SMART_OPTION;
  const customDirection = normalizeText(values[`detail_${section.key}_customDirection`]);
  const direction = rawDirection === CUSTOM_OPTION ? customDirection || CUSTOM_OPTION : rawDirection;
  const strictness = normalizeText(values[`detail_${section.key}_strictness`]) || '严格按所选版式';
  const visualFocus = resolveDetailValue(values, `detail_${section.key}_visualFocus`, `detail_${section.key}_customVisualFocus`);
  const infoStructure = resolveDetailValue(values, `detail_${section.key}_textRole`, `detail_${section.key}_customTextRole`);
  const exactLayoutRule = buildExactDetailLayoutRule(direction, strictness);
  const hasSpecs = Boolean(productSpecs || /参数|规格|尺寸|容量|重量|型号|成分|材质|功率|电压|尺码/.test(userExtraRequirement));

  return [
    '【详情页最终硬约束】',
    `- 当前类型：${section.label}。只生成这一张详情页图，不生成整套详情页。`,
    `- 产品：${productName}。完整参考上传产品图，产品外观必须保持一致；最终提示词不要逐项复述产品细节，不得改色、变形、重设计、替换品类或编造上传图不可确认的内容。`,
    '- 多图产品规则：如果上传了多张产品图，必须综合参考所有产品图中稳定一致的外观、结构、比例、材质观感、包装/标签位置和可见细节；信息冲突时以最清晰、最完整的主产品图为准，不得混合出不存在的新款式。',
    `- 统一视觉风格：${visualStyle}。`,
    `- 全局审美规则：信息系统=${informationSystem}；字体规则=${typographyStyle}；图形风格=${graphicElements}；人物设定=${personSetting}；场景基调=${backgroundStyle}；文字密度=${textDensity}。这些规则只保持整套详情页统一，不覆盖当前单图版式。`,
    personSetting === '无人物'
      ? '- 人物：无人物；禁止生成模特、手部、脸部、人体轮廓或人物残影。'
      : personSetting
        ? `- 人物设定：${personSetting}。人物只服务当前详情页商业任务，不得遮挡或改变产品真实外观。`
        : '',
    `- 当前版式结构：${direction}。视觉重点：${visualFocus}。信息结构：${infoStructure}。`,
    `- 当前版式结构硬约束：${exactLayoutRule}`,
    `- 图片文字：使用${textLanguage}；文字必须是详情页版式设计的一部分，需要有清晰字体气质、层级、位置、对齐、颜色、材质、图形关系和商业目的；禁止乱码、底部字幕、白条说明、系统默认字体和随机贴字。`,
    '- 设计逻辑：最终图片必须像成熟电商详情页模块，需要有产品视觉审计后的产品一致性约束、商业目标、图文版式、字体规则、信息卡/标注/图形风格、场景光影和数据边界；不能像普通产品图或固定海报套版。',
    hasSpecs
      ? '- 参数数据：只使用用户提供的产品参数/规格资料、参数图或包装图内容。'
      : '- 参数数据：用户未提供明确参数时，禁止生成具体数值、认证、功效百分比、检测数据和虚假规格。',
    hasReferenceImages && referenceUsage ? `- 参考图用途：${referenceUsage}` : '',
    templateReferenceInstruction,
    extraRequirement ? `- 补充要求：${extraRequirement}` : '',
    userExtraRequirement ? `- 用户自由提示词：${userExtraRequirement}` : '',
    `- 输出比例：${item.aspectRatio}`,
    '- 输出画质：8K 超清，细节丰富。',
  ].filter(Boolean).join('\n').trim();
}

const CUSTOM_VALUE_LABELS: Record<string, string> = {
  templateName: '模板名称',
  productName: '产品名称',
  productInfo: '产品资料',
  imagePurpose: '图片用途',
  customImagePurpose: '自定义图片用途',
  commercialTask: '商业任务',
  customCommercialTask: '自定义商业任务',
  imageStructure: '画面组织',
  customImageStructure: '自定义画面组织',
  informationSystem: '信息系统',
  customInformationSystem: '自定义信息系统',
  visualStyle: '视觉风格',
  customVisualStyle: '自定义视觉风格',
  personSetting: '人物设定',
  customPersonSetting: '自定义人物设定',
  backgroundReference: '背景参考',
  customBackgroundReference: '自定义背景参考',
  sceneMood: '场景基调',
  customSceneMood: '自定义场景基调',
  textStrategy: '文字策略',
  textLanguage: '文字语言',
  customTextLanguage: '自定义文字语言',
  sellingText: '卖点文案',
  headlineText: '主标题',
  supportingText: '辅助卖点',
  customTextStrategy: '自定义文字策略',
  typographyStyle: '字体规则',
  customTypographyStyle: '自定义字体规则',
  colorStrategy: '色彩策略',
  customColorStrategy: '自定义色彩策略',
  graphicElements: '图形元素',
  customGraphicElements: '自定义图形元素',
  referenceUsage: '参考图用途',
  extraRequirement: '补充要求',
  fixedPrompt: '固定提示词',
  aiInstruction: 'AI 分析规则',
};

const stringifyValues = (values: Record<string, string>, skipKeys: string[] = []) =>
  Object.entries(values)
    .filter(([key]) => !skipKeys.includes(key))
    .filter(([, value]) => normalizeText(value))
    .map(([key, value]) => `- ${CUSTOM_VALUE_LABELS[key] || key}：${normalizeText(value)}`)
    .join('\n');

const buildCustomImageParameterLines = (values: Record<string, string>) => {
  const structuredReferenceLines = stringifyValues(values, [
    SMART_CUSTOM_PARAMETERS_KEY,
    'fixedPrompt',
    'aiInstruction',
  ]);
  const customParameterLines = formatSmartCustomParameters(values[SMART_CUSTOM_PARAMETERS_KEY]);
  return [structuredReferenceLines, customParameterLines].filter(Boolean).join('\n');
};

export function renderSmartGenericFixedPrompt(item: SmartSchemeItem, userPrompt: string) {
  const values = item.values || {};
  const userExtraRequirement = normalizeText(userPrompt);
  const templateReferenceInstruction = buildTemplateReferenceInstruction(item);
  if (item.type === 'custom') {
    const fixedPrompt = normalizeText(values.fixedPrompt);
    const customParameterLines = buildCustomImageParameterLines(values);
    return [
      fixedPrompt || `任务：根据用户添加参数生成一张${item.title || '自定义模板'}商业成图。`,
      customParameterLines ? `\n用户添加参数：\n${customParameterLines}` : '\n用户添加参数：未添加参数。',
      templateReferenceInstruction ? `\n模板私有参考图：\n${templateReferenceInstruction}` : '',
      userExtraRequirement ? `\n用户额外要求：${userExtraRequirement}` : '',
      `\n画幅比例：${item.aspectRatio}`,
      `输出分辨率：${item.resolution}`,
      '上传产品图是产品外观唯一真实来源；产品必须完整清晰，不得改色、变形、重设计或替换品类。',
      '直接生成最终图片，不要解释，不要输出 JSON，不要添加说明文字。',
    ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }

  return [
    `任务：生成一张${item.title || '智能模板'}商业成图。`,
    '上传产品图是产品外观的唯一真实来源；最终图片必须与上传产品图保持一致，不得改色、变形、重设计、替换产品类型或编造上传图中没有的产品细节。',
    stringifyValues(values),
    templateReferenceInstruction,
    userExtraRequirement ? `用户额外要求：${userExtraRequirement}` : '',
    `画幅比例：${item.aspectRatio}`,
    `输出分辨率：${item.resolution}`,
    '画面需要达到商业投放级质感，主体清晰、边缘干净、材质真实、光影自然、构图稳定。',
    '直接生成最终图片，不要解释，不要输出 JSON，不要添加说明文字。',
  ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function renderSmartGenericComposerPrompt(item: SmartSchemeItem, userPrompt: string) {
  if (item.type === 'main') return renderSmartMainComposerPrompt(item, userPrompt);

  const values = item.values || {};
  const userExtraRequirement = normalizeText(userPrompt);
  const templateValues = item.type === 'custom'
    ? (buildCustomImageParameterLines(values) || '- 用户未添加参数；只根据上传产品图、用户自由提示词和基础规则生成。')
    : (stringifyValues(values) || '- 用户未填写额外模板参数，请根据上传产品图和模板类型自动补全合理商业方案。');

  const typeDirective = (() => {
    if (item.type === 'poster') {
      return [
        '模板类型：海报图。',
        '最终提示词必须生成完整商业海报，不是普通产品图。需要包含产品主视觉、海报版式、中文文案策略、品牌感色彩、图形装饰、构图层级和广告投放完成度。',
        '如果用户填写图片文案，必须使用用户文案；如果未填写，可根据产品自动生成少量中文标题和卖点。图片中文字必须清晰可读，不乱码。',
      ].join('\n');
    }
    if (item.type === 'detail') {
      return [
        '模板类型：详情页。',
        '最终提示词必须生成完整竖版电商详情页长图或详情页段落图，不是普通主图。需要包含首屏主视觉、核心卖点、产品细节、使用场景、参数/资料展示和底部总结的商业页面结构。',
        '如用户没有提供明确参数，不得编造具体数值；可从上传参数图、包装图、产品资料和用户输入中提取信息。',
      ].join('\n');
    }
    if (item.type === 'custom') {
      const fixedPrompt = normalizeText(values.fixedPrompt);
      const aiInstruction = normalizeText(values.aiInstruction);
      return [
        '模板类型：自定义模板。',
        '自定义模板是完全自由的图片生产入口。用户通过“添加参数”提供任意图片生成参数，你必须逐项理解每个参数的名称、内容和使用方式，再编译成一条可直接给图片模型执行的最终提示词。',
        '不要假设存在固定字段，也不要补全用户没有添加的预设参数。用户添加的参数可能是图片用途、版式、字体规则、人物设定、镜头、色彩、图形元素、参考图用途、禁止事项、输出风格或其他任何生产要求。',
        '如果用户填写了固定提示词，可把固定提示词作为基础画面方向；如果用户填写了 AI 分析规则，必须按该规则重写最终图片提示词。',
        fixedPrompt ? `固定提示词基础：${fixedPrompt}` : '',
        aiInstruction ? `AI 分析规则：${aiInstruction}` : '',
        '不要输出独立的限制清单；只在最终提示词中用交付限制、产品一致性和边界规则表达必要限制。',
      ].join('\n');
    }
    return '模板类型：通用智能商业成图。';
  })();

  return [
    '你是资深电商广告创意总监、商业摄影美术指导和图片生成提示词编译器。',
    '你会收到上传产品图、可能的参考图、用户自由提示词和当前智能模板参数。你的任务是输出一条可直接发送给图片模型的最终中文生产提示词。',
    '',
    typeDirective,
    '',
    '最高优先级：',
    '- 上传产品图是产品外观的唯一真实来源。最终图片必须与上传产品图保持一致，不得改色、变形、重设计、替换品类或编造上传图中没有的产品细节。',
    '- 不要把产品图中的纹理、图案、刺绣、缝线、五金、Logo、标签、版型、材质和结构逐项扩写成新设计描述；产品真实细节由图片模型从上传产品图读取。',
    '- 用户自由提示词、参考图和模板参数只能补充场景、风格、构图、人物、文案或版式，不得覆盖上传产品图中的产品外观。',
    '- 如上传参考图，只能按用户或模板参数指定用途使用，例如人物参考、姿势参考、场景参考、风格参考、背景参考、构图参考或版式参考。',
    '',
    item.type === 'custom' ? '当前用户添加参数：' : '当前模板参数：',
    buildOptionalLine('模板名称', item.title),
    buildOptionalLine('模板类型', item.type),
    templateValues,
    buildOptionalLine('用户自由提示词', userExtraRequirement),
    buildOptionalLine('画幅比例', item.aspectRatio),
    buildOptionalLine('输出分辨率', item.resolution),
    '',
    '最终提示词必须包含：',
    '1. 商业成图目标和画面用途。',
    '2. 产品一致性规则：产品外观与上传产品图保持一致，不扩写或编造产品细节。',
    '3. 图片用途、商业任务、画面组织和信息系统；必须说明这张图要解决什么商业问题、怎么组织产品/人物/文字/背景、信息如何被阅读。',
    '4. 产品展示方式、场景、道具、背景和空间层次。',
    '5. 构图、镜头角度、主体比例、视觉动线和留白。',
    '6. 光线方向、主光/辅光/轮廓光、反射高光、阴影和色温。',
    '7. 色彩策略，必须保持产品主色真实，并说明背景色和强调色如何衬托产品。',
    '8. 图形元素和信息承载方式，例如信息卡、图标标签、局部标注、几何色块、贴纸、活动角标或背景纹理；图形必须服务商业信息，不做无意义装饰。',
    '9. 字体规则：如果需要文字，写清文字内容、语言、层级、位置、字体气质、字重、字形、字距、颜色、材质、描边/阴影/立体/贴纸/背景大字/空间透视等呈现方式；如果不需要文字，明确禁止任何可读文字。',
    '10. 参考图用途边界和交付限制。',
    '11. 输出要求：直接生成最终商业成图，不输出设计稿说明，不输出 JSON，不出现软件界面或模板管理信息。',
    '',
    '只输出最终图片生成提示词，不要解释分析过程。',
  ].filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
