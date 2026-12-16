import {
  customTemplateUsesBackgroundReferenceImage,
  customTemplateUsesPersonReferenceImage,
  getCustomTemplateVisualParams,
  type CustomTemplateDefinition,
  type CustomTemplateVisualParams,
} from './custom-template-model';

type TranslateFn = (key: string, values?: Record<string, string | number | boolean | null | undefined>) => string;

const CUSTOM_TEMPLATE_PROMPT_MARKERS = [
  '# 自定义模板',
  '# 商业生图任务',
  '# 上传图片使用规则',
  '# 输入图使用规则',
  '# 画面执行要求',
  '# 创作指令',
  '# 结构化参数字段',
  '# 结构化提示词',
  '# 用户补充要求',
  '# 用户真实需求',
  '# 质量与交付标准',
  '# 生产要求',
  '# 负面规则',
];

function parseTemplateReferenceDetails(value: string) {
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

function formatTemplateReferenceDetails(value: string, detailRoot: string, t: TranslateFn) {
  const details = parseTemplateReferenceDetails(value);
  return details.map(detail => t(`${detailRoot}.${detail}`)).join('、');
}

function appendDetailReferenceRules(
  lines: string[],
  subject: '人物' | '背景',
  referenceDetails: string,
  forbiddenDetails: string,
  detailRoot: string,
  t: TranslateFn,
) {
  const allowed = formatTemplateReferenceDetails(referenceDetails, detailRoot, t);
  const forbidden = formatTemplateReferenceDetails(forbiddenDetails, detailRoot, t);
  if (allowed) {
    lines.push(`${subject}细节参考范围：只参考 ${allowed}，其他未列出的${subject}特征按文字参数和产品图真实信息处理。`);
  } else {
    lines.push(`${subject}细节参考范围：未指定具体细节范围，参考图只作为轻量辅助，不得覆盖产品真实性和文字参数。`);
  }
  if (forbidden) {
    lines.push(`${subject}禁止参考范围：不要参考 ${forbidden}，这些内容必须按文字参数、产品图或自动设计重新生成。`);
  }
}

export function stripTemplateManagementText(value?: string) {
  const text = value?.trim();
  if (!text) return '';
  return text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => {
      if (!line) return false;
      if (/^#\s*自定义模板\b/.test(line)) return false;
      if (/^模板(?:名称|分类)\s*[:：]/.test(line)) return false;
      if (/^-?\s*用户自由提示词\s*[:：].*只能作为补充条件/.test(line)) return false;
      if (/^用户自由提示词\s*[:：].*只能作为补充条件/.test(line)) return false;
      return true;
    })
    .join('\n')
    .trim();
}

export function normalizeUserSupplementPrompt(value?: string) {
  const trimmed = value?.trim();
  if (!trimmed) return '';
  const markerCount = CUSTOM_TEMPLATE_PROMPT_MARKERS.filter(marker => trimmed.includes(marker)).length;
  if (markerCount >= 2) return '';
  return stripTemplateManagementText(trimmed)
    .replace(/^用户(?:自由提示词|补充要求|真实需求)\s*[:：]\s*/i, '')
    .trim();
}

function visualValueLabel(
  template: CustomTemplateDefinition,
  key: keyof CustomTemplateVisualParams,
  value: string,
  t: TranslateFn,
) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'smart') return '';
  if (trimmed === 'custom') {
    return template.visualCustomValues?.[key]?.trim() || '';
  }
  return t(`skills.customTemplate.visual.options.${trimmed}`);
}

const textTypeContentKey = (textType: string) => `textTypeContent.${textType}`;
const textTypeStyleKey = (textType: string) => `textTypeStyle.${textType}`;
const textTypeCustomStyleKey = (textType: string) => `textTypeCustomStyle.${textType}`;

function buildSelectedParameterLine(
  lines: string[],
  label: string,
  value: string,
) {
  const cleanValue = value.trim();
  if (cleanValue) {
    lines.push(`${label}：${cleanValue}`);
  }
}

function buildSmartAwareParameter(
  template: CustomTemplateDefinition,
  key: keyof CustomTemplateVisualParams,
  value: string,
  label: string,
  smartInstruction: string,
  t: TranslateFn,
) {
  const trimmed = value.trim();
  if (!trimmed || trimmed === 'smart') return `${label}=${smartInstruction}`;
  const labelValue = visualValueLabel(template, key, trimmed, t);
  return labelValue ? `${label}=${labelValue}` : `${label}=${smartInstruction}`;
}

function pushJoinedRequirement(lines: string[], prefix: string, parts: string[]) {
  const cleanParts = parts.map(part => part.trim()).filter(Boolean);
  if (cleanParts.length > 0) {
    lines.push(`${prefix}${cleanParts.join('、')}。`);
  }
}

function buildLayoutRequirement(
  template: CustomTemplateDefinition,
  visualParams: CustomTemplateVisualParams,
  t: TranslateFn,
) {
  const compositionLabel = visualValueLabel(template, 'composition', visualParams.composition, t);
  if (visualParams.composition === 'detailPage') {
    return `版式结构：${compositionLabel}。按电商详情页模块执行，画面需要有清晰的信息层级、产品卖点展示区、细节展示区和留白呼吸感；产品关键结构必须完整可见，画面适合直接嵌入详情页。`;
  }
  if (visualParams.composition === 'posterImage') {
    return `版式结构：${compositionLabel}。按商业海报执行，主体产品、人物、背景和文字形成明确视觉层级；需要广告感、传播感和高级完成度，适合投放、首屏 banner 或社媒封面。`;
  }
  return `版式结构：${compositionLabel}。按电商主图执行，产品是第一视觉主体，画面干净、主体明确、边缘不裁切；背景、人物和道具只服务于产品识别和转化，不抢占产品。`;
}

function buildTextRequirement(
  template: CustomTemplateDefinition,
  visualParams: CustomTemplateVisualParams,
  t: TranslateFn,
) {
  if (visualParams.textPolicy === 'noText') {
    return [
      `文字策略：${visualValueLabel(template, 'textPolicy', visualParams.textPolicy, t)}`,
      '执行要求：最终画面不新增任何营销文字、标题、参数、二维码或水印；产品包装上原本存在的 Logo 和文字可以保留并保持清晰。',
    ];
  }

  const textTypeValues = parseTemplateReferenceDetails(visualParams.textTypes);
  const textLines = [
    `文字策略：${visualValueLabel(template, 'textPolicy', visualParams.textPolicy, t)}`,
    `默认文字方案：${visualValueLabel(template, 'textStyle', visualParams.textStyle, t)}`,
  ];
  if (textTypeValues.length > 0) {
    const textTypeDescriptions = textTypeValues.map(textType => {
      const typeLabel = t(`skills.customTemplate.visual.textTypes.${textType}`);
      const content = template.visualCustomValues?.[textTypeContentKey(textType)]?.trim() || '按产品、版式和用户需求自动生成';
      const styleValue = template.visualCustomValues?.[textTypeStyleKey(textType)]?.trim() || visualParams.textStyle;
      const styleLabel = styleValue === 'custom'
        ? template.visualCustomValues?.[textTypeCustomStyleKey(textType)]?.trim() || visualValueLabel(template, 'textStyle', 'custom', t)
        : visualValueLabel(template, 'textStyle', styleValue, t);
      return `${typeLabel}（内容：${content}；方案：${styleLabel}）`;
    });
    textLines.push(`文字类型：${textTypeDescriptions.join('、')}`);
  } else {
    textLines.push('文字类型：按版式结构和用户需求自动判断，只生成必要且可读的少量文字。');
  }
  textLines.push('执行要求：所有文字必须少量、清晰、可读、排版专业，不生成乱码、伪字符、错误品牌名或无意义参数。');
  return textLines;
}

function buildPersonExecutionLines(
  template: CustomTemplateDefinition,
  visualParams: CustomTemplateVisualParams,
  t: TranslateFn,
) {
  const lines: string[] = [];

  buildSelectedParameterLine(lines, '人物类型', visualValueLabel(template, 'personPresence', visualParams.personPresence, t));
  if (visualParams.personPresence === 'no') {
    lines.push('人物执行要求：画面中不要出现人物、手部、人体局部或拟人角色，所有视觉注意力集中在产品本身。');
  } else if (visualParams.personPresence === 'personReference') {
    buildSelectedParameterLine(lines, '人物参考方式', visualValueLabel(template, 'personReferenceMode', visualParams.personReferenceMode, t));
    if (visualParams.personReferenceMode === 'detailPersonReference') {
      const allowed = formatTemplateReferenceDetails(
        visualParams.personReferenceDetails,
        'skills.customTemplate.visual.personReferenceDetails',
        t,
      );
      const forbidden = formatTemplateReferenceDetails(
        visualParams.personReferenceForbiddenDetails,
        'skills.customTemplate.visual.personReferenceDetails',
        t,
      );
      buildSelectedParameterLine(lines, '人物细节参考项', allowed || '未指定，人物参考图只作为轻量辅助');
      buildSelectedParameterLine(lines, '人物禁止参考项', forbidden);
    }
    lines.push('人物执行要求：如已上传人物参考图，只参考当前参数允许的人物身份、姿态、五官、发型、肤色、服装和人物细节；人物必须自然服务于产品展示，不能覆盖产品真实性。');
  } else {
    const personParts = [
      buildSmartAwareParameter(template, 'gender', visualParams.gender, '性别', '根据产品品类、版式结构和目标消费场景自动选择合适性别', t),
      buildSmartAwareParameter(template, 'nationality', visualParams.nationality, '国籍/地区', '根据产品定位、背景氛围和商业受众自动选择合适人群地域特征', t),
      buildSmartAwareParameter(template, 'ageRange', visualParams.ageRange, '年龄感', '根据产品客群和画面调性自动选择合适年龄感', t),
      buildSmartAwareParameter(template, 'skinTone', visualParams.skinTone, '肤色', '根据人物设定、光影环境和整体色彩自动选择自然肤色', t),
      buildSmartAwareParameter(template, 'hairColor', visualParams.hairColor, '发色', '根据人物设定、服装/产品色彩和商业风格自动选择协调发色', t),
      buildSmartAwareParameter(template, 'expression', visualParams.expression, '表情气质', '根据产品卖点、场景情绪和版式目标自动选择合适表情气质', t),
      buildSmartAwareParameter(template, 'pose', visualParams.pose, '人物姿势', '根据产品使用方式、画面构图和人物与产品关系自动选择自然姿势', t),
      buildSmartAwareParameter(template, 'shotType', visualParams.shotType, '镜头范围', '根据版式结构、产品主体占比和人物参与程度自动选择镜头范围', t),
    ];
    pushJoinedRequirement(lines, '人物具体参数：', personParts);
    lines.push('人物执行要求：用户指定的人物参数必须严格执行；标记为自动选择的参数由模型根据产品、背景、版式和用户真实需求自行选择最合适方案。人物与产品的互动关系自然可信，人物不能抢占产品主体。');
  }

  return lines;
}

function buildProductExecutionLines(
  template: CustomTemplateDefinition,
  visualParams: CustomTemplateVisualParams,
  t: TranslateFn,
) {
  const lines: string[] = [];
  buildSelectedParameterLine(lines, '产品图类型', visualValueLabel(template, 'productImageUsage', visualParams.productImageUsage, t));
  if (visualParams.productImageUsage === 'productWhiteBg') {
    lines.push('产品图为白底素材时，只提取产品真实外观、颜色、结构、材质和包装信息，不沿用白底作为最终背景。');
  } else {
    lines.push('产品图如包含原始场景，只保留对产品真实性有帮助的信息，最终场景以本模板背景和用户需求为准。');
  }

  if (visualParams.productName.trim()) {
    lines.push(`产品名称/品类参考：${visualParams.productName.trim()}。`);
  }

  return lines;
}

function buildBackgroundExecutionLines(
  template: CustomTemplateDefinition,
  visualParams: CustomTemplateVisualParams,
  t: TranslateFn,
) {
  const lines: string[] = [];
  buildSelectedParameterLine(lines, '背景方式', visualValueLabel(template, 'backgroundMode', visualParams.backgroundMode, t));
  if (visualParams.backgroundMode === 'imageBackground') {
    buildSelectedParameterLine(lines, '背景参考方式', visualValueLabel(template, 'backgroundReferenceMode', visualParams.backgroundReferenceMode, t));
    if (visualParams.backgroundImageAction === 'analyzeImageBackground' && visualParams.backgroundDescription.trim()) {
      buildSelectedParameterLine(lines, '背景图片处理', visualValueLabel(template, 'backgroundImageAction', visualParams.backgroundImageAction, t));
      lines.push(`背景执行要求：${visualParams.backgroundDescription.trim()}`);
    } else if (visualParams.backgroundReferenceMode === 'detailBackgroundReference') {
      const allowed = formatTemplateReferenceDetails(
        visualParams.backgroundReferenceDetails,
        'skills.customTemplate.visual.backgroundReferenceDetails',
        t,
      );
      const forbidden = formatTemplateReferenceDetails(
        visualParams.backgroundReferenceForbiddenDetails,
        'skills.customTemplate.visual.backgroundReferenceDetails',
        t,
      );
      buildSelectedParameterLine(lines, '背景细节参考项', allowed || '未指定，背景参考图只作为轻量辅助');
      buildSelectedParameterLine(lines, '背景禁止参考项', forbidden);
      lines.push('背景执行要求：只继承允许的背景空间、构图、光影、色彩和氛围；未列出的背景元素按产品商业场景重新设计，不能改变产品真实外观。');
    } else {
      buildSelectedParameterLine(lines, '背景图片处理', visualValueLabel(template, 'backgroundImageAction', visualParams.backgroundImageAction, t));
      lines.push('背景执行要求：参考背景图的空间结构、构图、光影、色彩和环境氛围，将产品自然融入背景中；不得让背景改变产品真实外观。');
    }
  } else if (visualParams.backgroundDescription.trim()) {
    lines.push(`背景执行要求：${visualParams.backgroundDescription.trim()}`);
  } else {
    lines.push('背景执行要求：根据产品品类自动生成真实、干净、有商业质感的背景空间，背景只服务于产品展示。');
  }

  return lines;
}

function buildProductionExecutionLines(
  template: CustomTemplateDefinition,
  t: TranslateFn,
) {
  const visualParams = getCustomTemplateVisualParams(template);
  const lines: string[] = [
    buildLayoutRequirement(template, visualParams, t),
    ...buildProductExecutionLines(template, visualParams, t),
    ...buildPersonExecutionLines(template, visualParams, t),
    ...buildBackgroundExecutionLines(template, visualParams, t),
    ...buildTextRequirement(template, visualParams, t),
  ];

  return lines;
}

export function buildCustomTemplatePrompt(
  template: CustomTemplateDefinition,
  t: TranslateFn,
  userSupplementPrompt?: string,
) {
  const savedPromptOverride = stripTemplateManagementText(template.productionPromptOverride);
  const normalizedUserSupplementPrompt = normalizeUserSupplementPrompt(userSupplementPrompt);
  if (savedPromptOverride) {
    return [
      savedPromptOverride,
      normalizedUserSupplementPrompt ? `# 用户真实需求\n${normalizedUserSupplementPrompt}` : '',
    ].filter(Boolean).join('\n\n');
  }

  const visualParams = getCustomTemplateVisualParams(template);
  const usesPersonReferenceImage = customTemplateUsesPersonReferenceImage(template);
  const usesBackgroundReferenceImage = customTemplateUsesBackgroundReferenceImage(template);
  const sanitizedPromptTemplate = stripTemplateManagementText(template.promptTemplate);
  const compositionLabel = visualValueLabel(template, 'composition', visualParams.composition, t);
  const productionExecutionLines = buildProductionExecutionLines(template, t);
  const imageRuleLines = [
    '产品图：使用当前上传区的产品图作为最高优先级真实来源，必须保留产品颜色、结构、材质、图案、Logo/包装细节和关键识别点。',
  ];

  if (visualParams.personPresence === 'personReference') {
    if (usesPersonReferenceImage) {
      imageRuleLines.push('人物参考图：模板内人物参考图已作为参考图上传；只用于人物身份、姿态、五官、发型、肤色、服装和人物细节，不得覆盖产品真实性。');
      if (visualParams.personReferenceMode === 'detailPersonReference') {
        appendDetailReferenceRules(
          imageRuleLines,
          '人物',
          visualParams.personReferenceDetails,
          visualParams.personReferenceForbiddenDetails,
          'skills.customTemplate.visual.personReferenceDetails',
          t,
        );
      } else {
        imageRuleLines.push('人物参考方式：完整参考人物图片，但仍以产品图真实性和结构化参数为上级约束。');
      }
    } else {
      imageRuleLines.push('人物参考图：当前模板选择了人物参考，但没有保存人物参考图片；不要引用旧人物参考图，只按结构化文字参数生成人物。');
    }
  } else if (visualParams.personPresence === 'no') {
    imageRuleLines.push('人物规则：当前模板选择无人物，不上传、不引用模板人物参考图。');
  } else {
    imageRuleLines.push('人物规则：按结构化文字参数自动生成或决定人物状态，不上传、不引用模板人物参考图。');
  }

  if (visualParams.backgroundMode === 'imageBackground') {
    if (usesBackgroundReferenceImage) {
      imageRuleLines.push('背景参考图：模板内背景参考图已作为参考图上传；只用于背景空间、构图、光影、色彩和环境氛围，不得覆盖产品和人物真实性。');
      if (visualParams.backgroundReferenceMode === 'detailBackgroundReference') {
        appendDetailReferenceRules(
          imageRuleLines,
          '背景',
          visualParams.backgroundReferenceDetails,
          visualParams.backgroundReferenceForbiddenDetails,
          'skills.customTemplate.visual.backgroundReferenceDetails',
          t,
        );
      } else if (visualParams.backgroundImageAction === 'analyzeImageBackground') {
        imageRuleLines.push('背景参考方式：背景图已用于生成文字背景描述；生成时优先执行结构化参数字段中的背景描述，参考图只辅助理解空间和光影。');
      } else {
        imageRuleLines.push('背景参考方式：完整参考背景图片的空间、构图、光影和色彩，但产品真实性必须来自产品图。');
      }
    } else {
      imageRuleLines.push('背景参考图：当前模板选择背景图片流程但没有保存背景参考图片；不要引用旧背景参考图，只按结构化文字参数生成背景。');
    }
  } else {
    imageRuleLines.push('背景规则：使用结构化参数字段中的文字背景描述，不上传、不引用模板背景参考图。');
  }

  const lines = [
    `# 商业画面目标\n当前版式结构：${compositionLabel}。生成结果必须严格服务于该版式结构，产品真实可信、主体明确、商业质感强，画面不出现模板管理信息。`,
    `# 输入图使用规则\n${imageRuleLines.map(line => `- ${line}`).join('\n')}`,
    productionExecutionLines.length > 0 ? `# 画面执行要求\n${productionExecutionLines.map(line => `- ${line}`).join('\n')}` : '',
    sanitizedPromptTemplate ? `# 创作指令\n${sanitizedPromptTemplate}` : '',
    normalizedUserSupplementPrompt ? `# 用户真实需求\n${normalizedUserSupplementPrompt}` : '',
    '# 质量与交付标准\n最终图必须完整、清晰、真实可信、可商用；产品为画面核心，边缘不裁切、不变形、不丢失关键识别点；背景、人物、文字和光影都必须服务于产品表达，不得喧宾夺主。',
    template.negativePrompt ? `# 负面规则\n${template.negativePrompt}` : '',
  ];
  return lines.filter(Boolean).join('\n\n');
}
