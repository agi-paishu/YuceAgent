import type {
  WorkflowVideoSmartAnalysisConfig,
  WorkflowVideoSmartAnalysisCustomDimension,
  WorkflowVideoSmartAnalysisDetailLevel,
  WorkflowVideoSmartAnalysisDimensionId,
  WorkflowVideoSmartAnalysisMode,
  WorkflowVideoSmartAnalysisTemplateId,
} from '../../../workflow-types';
import { parseWorkflowTextModels } from '../image-smart-analysis/image-smart-analysis-utils';
import { DEFAULT_ANALYZE_PROMPT } from '../../../../../components/video/prompts';

export type VideoSmartAnalysisSummaryLabels = {
  emptySummary: string;
  filledSummary: string;
};

export const VIDEO_SMART_ANALYSIS_DIMENSIONS: Array<{
  id: WorkflowVideoSmartAnalysisDimensionId;
  promptLabel: string;
}> = [
  { id: 'basic', promptLabel: '基础信息：时长、画幅、清晰度、主体、视频类型、整体风格' },
  { id: 'scene', promptLabel: '场景空间：地点、空间层次、道具、背景、前中后景关系' },
  { id: 'lighting', promptLabel: '光线与色彩：主光、辅光、逆光、色温、色调、阴影、曝光' },
  { id: 'people', promptLabel: '人物与动作：人物身份、外观、姿态、表情、动作、互动关系' },
  { id: 'product', promptLabel: '产品与卖点：产品位置、外观、细节展示、使用方式、卖点承接' },
  { id: 'camera', promptLabel: '镜头语言：景别、机位、角度、运动、转场、构图、焦点变化' },
  { id: 'speech', promptLabel: '语音与语气：旁白、台词、语速、情绪、语气、口播节奏' },
  { id: 'screenText', promptLabel: '字幕与大字报：字幕内容、屏幕文字、卖点标题、出现时机、位置样式' },
  { id: 'rhythm', promptLabel: '节奏结构：片段节奏、剪辑点、音乐卡点、信息密度、高潮位置' },
  { id: 'emotion', promptLabel: '情绪氛围：情绪曲线、品牌调性、感染力、可信度、观众感受' },
];

const VIDEO_SMART_ANALYSIS_DIMENSION_PROMPTS: Record<WorkflowVideoSmartAnalysisDimensionId, string[]> = {
  basic: [
    '【基础信息解析】',
    '请识别视频的整体类型、主要用途、内容主题、画幅比例、画面清晰度、主体对象、整体风格和受众感受。',
    '如果能判断视频是电商展示、口播种草、剧情广告、教程演示、品牌片、探店或生活方式内容，请明确写出，并说明判断依据。',
  ],
  scene: [
    '【场景空间解析】',
    '请详细解析每个场景的地点、空间结构、背景层次、前景/中景/后景、道具陈设、环境材质、空间纵深和主体所在位置。',
    '需要说明场景变化如何服务内容表达，例如从生活场景切换到产品特写、从室内切换到户外、从静态展示切换到使用场景。',
  ],
  lighting: [
    '【光线与色彩解析】',
    '请解析主光方向、辅助光、逆光、环境光、阴影形态、曝光状态、色温、整体色调、对比度、饱和度和画面质感。',
    '需要说明光线和色彩如何影响产品质感、人物气质、场景氛围和商业高级感。',
  ],
  people: [
    '【人物与动作解析】',
    '请解析人物数量、外观特征、年龄感、气质、服装妆发、姿态、表情、动作路径、手部动作、视线方向和人物之间的互动关系。',
    '如果人物与产品有穿戴、拿取、展示、使用、对比或推荐关系，需要明确描述遮挡关系、身体比例和动作合理性。',
  ],
  product: [
    '【产品与卖点解析】',
    '请解析产品出现时机、位置、大小、展示角度、材质细节、颜色、轮廓、使用方式、卖点呈现、与人物/场景/字幕的关系。',
    '需要提取视频中明确出现的卖点信息，不要编造未出现的功能参数；无法确认的内容写入不确定项。',
  ],
  camera: [
    '【镜头语言解析】',
    '请解析景别、机位、拍摄角度、构图方式、镜头运动、焦点变化、景深、转场方式、镜头节奏和视觉重心。',
    '需要说明每个镜头如何引导观众注意力，例如先建立场景、再展示人物、再切产品特写、再给卖点文字。',
  ],
  speech: [
    '【语音与语气解析】',
    '请解析口播、旁白、对白、语速、停顿、语气、情绪、强调词、转折词、号召行动和声音与画面的配合关系。',
    '如果无法完整听清语音，请根据可见字幕和画面信息标注“推测”，不要把推测当成确定台词。',
  ],
  screenText: [
    '【字幕与大字报解析】',
    '请尽量提取画面中的字幕、大字报、标题、卖点文字、价格/参数文字、角标、贴纸字和按钮式文案。',
    '需要说明文字的出现时机、屏幕位置、字号层级、颜色、描边/阴影/底板、与主体的遮挡关系和商业表达作用。',
  ],
  rhythm: [
    '【节奏结构解析】',
    '请解析剪辑节奏、镜头时长、信息密度、音乐卡点、情绪推进、高潮位置、停顿位置和结尾收束方式。',
    '需要说明视频如何从开场吸引、信息铺垫、产品展示、卖点强化到转化收尾。',
  ],
  emotion: [
    '【情绪氛围解析】',
    '请解析整体情绪、品牌调性、人物气质、画面感染力、真实感、信任感、高级感、生活感或冲击力。',
    '需要说明情绪氛围由哪些画面元素共同形成，例如光线、色彩、人物表情、音乐、镜头运动、字幕语气和场景选择。',
  ],
};

const DEFAULT_VIDEO_SMART_ANALYSIS_DIMENSIONS = VIDEO_SMART_ANALYSIS_DIMENSIONS.map(item => item.id);
const VIDEO_ANALYSIS_MODES: WorkflowVideoSmartAnalysisMode[] = ['scene', 'frame'];
const VIDEO_DETAIL_LEVELS: WorkflowVideoSmartAnalysisDetailLevel[] = ['concise', 'standard', 'full'];

const SCENE_ANALYSIS_PROMPT = [
  '你是一名专业视频内容拆解师、广告片导演和电商视觉分析师。请按“场景/镜头段落”解析上传视频，目标是完整还原视频内容、结构、氛围和可复用的拍摄逻辑。',
  '请不要机械按秒切分，而是根据场景变化、镜头切换、主体动作变化、产品展示重点变化、字幕/大字报变化、音乐节奏变化、口播信息变化和情绪转折来划分 scene_segments。',
  '每个 scene_segment 必须尽量包含：时间范围、场景名称、画面内容概述、空间结构、主体/人物状态、产品出现方式、关键动作、镜头景别与机位、运镜方式、构图关系、光线方向、色温色调、背景道具、字幕/大字报内容、语音/口播语气、音乐/音效节奏、情绪氛围、商业信息或卖点承接。',
  '如果同一场景内部存在明显镜头变化，请在该场景内说明镜头推进顺序，不要把连续表达强行拆散成过多碎片。',
  'key_frames 只记录每个场景中最关键、最能代表画面结构或信息转折的画面，不需要按固定秒数逐帧列举。每个关键画面需要说明它为什么重要。',
  '请重点保证 scene_segments 的完整度、连续性和可复用性，让后续可以根据解析结果复原视频的画面结构、节奏和情绪。',
].join('\n');

const FRAME_ANALYSIS_PROMPT = [
  '你是一名专业视频关键帧拆解师、分镜师和视觉连续性分析师。请按“关键帧/固定间隔帧”解析上传视频，目标是完整捕捉画面变化、动作变化、字幕变化和镜头变化。',
  '请优先输出 key_frames。关键帧选择需要覆盖：开场画面、主体首次出现、产品首次出现、人物动作变化、镜头景别变化、机位/运镜变化、字幕或大字报变化、卖点信息变化、场景切换、情绪转折和结尾画面。',
  '每个 key_frame 必须尽量包含：时间点或时间范围、画面主体、人物姿态/表情/动作、产品位置和状态、构图与画面层次、镜头景别、机位角度、焦点位置、光线方向、色彩氛围、背景道具、屏幕文字/字幕/大字报、口播或声音信息、与上一关键帧的变化、该帧在视频叙事中的作用。',
  '如果配置中包含 frame_interval_seconds，请在信息足够时参考该间隔做抽帧；但遇到字幕、动作、产品、镜头或节奏发生重要变化时，即使不在固定间隔点，也必须补充关键帧。',
  'scene_segments 只做简要场景归纳，用于说明这些关键帧分别属于哪些段落；不要让 scene_segments 取代 key_frames。',
  '请重点保证 key_frames 的时间顺序、画面差异和信息完整度，让后续可以根据关键帧复原视频的视觉变化和剪辑节奏。',
].join('\n');

const normalizeMode = (mode?: string): WorkflowVideoSmartAnalysisMode => (
  VIDEO_ANALYSIS_MODES.includes(mode as WorkflowVideoSmartAnalysisMode)
    ? mode as WorkflowVideoSmartAnalysisMode
    : 'scene'
);

const normalizeTemplateId = (templateId?: string): WorkflowVideoSmartAnalysisTemplateId => {
  if (templateId === 'videoFrameBreakdown') return 'videoFrameBreakdown';
  if (templateId === 'videoSceneBreakdown' || templateId === 'videoBreakdown') return 'videoSceneBreakdown';
  return 'manual';
};

const getModeFromTemplate = (templateId?: string): WorkflowVideoSmartAnalysisMode => (
  templateId === 'videoFrameBreakdown' ? 'frame' : 'scene'
);

const normalizeDetailLevel = (level?: string): WorkflowVideoSmartAnalysisDetailLevel => (
  VIDEO_DETAIL_LEVELS.includes(level as WorkflowVideoSmartAnalysisDetailLevel)
    ? level as WorkflowVideoSmartAnalysisDetailLevel
    : 'full'
);

const normalizeDimensions = (
  dimensions?: WorkflowVideoSmartAnalysisDimensionId[],
): WorkflowVideoSmartAnalysisDimensionId[] => {
  const validIds = new Set(VIDEO_SMART_ANALYSIS_DIMENSIONS.map(item => item.id));
  const next = Array.from(new Set((dimensions || []).filter(id => validIds.has(id))));
  return next.length > 0 ? next : DEFAULT_VIDEO_SMART_ANALYSIS_DIMENSIONS;
};

const normalizeCustomDimensions = (
  dimensions?: WorkflowVideoSmartAnalysisCustomDimension[],
): WorkflowVideoSmartAnalysisCustomDimension[] => (
  (dimensions || [])
    .map((item, index) => ({
      id: item.id || `custom-${index + 1}`,
      key: item.key?.trim() || `custom_field_${index + 1}`,
      label: item.label?.trim() || item.key?.trim() || `自定义字段 ${index + 1}`,
      description: item.description?.trim() || '',
    }))
    .filter(item => item.key || item.label || item.description)
);

export const getDefaultVideoSmartAnalysisConfig = (models?: string): WorkflowVideoSmartAnalysisConfig => ({
  templateId: 'manual',
  textModel: parseWorkflowTextModels(models)[0] || '',
  instruction: '',
  analysisMode: 'scene',
  frameIntervalSeconds: '3',
  detailLevel: 'full',
  selectedDimensions: DEFAULT_VIDEO_SMART_ANALYSIS_DIMENSIONS,
  customDimensions: [],
  customRequirement: '',
});

export const normalizeVideoSmartAnalysisConfig = (
  config?: Partial<WorkflowVideoSmartAnalysisConfig>,
  models?: string,
): WorkflowVideoSmartAnalysisConfig => {
  const defaultConfig = getDefaultVideoSmartAnalysisConfig(models);
  const templateId = normalizeTemplateId(config?.templateId);
  return {
    templateId,
    textModel: config?.textModel || defaultConfig.textModel,
    instruction: config?.instruction || (templateId !== 'manual' ? DEFAULT_ANALYZE_PROMPT : ''),
    analysisMode: templateId === 'manual' ? normalizeMode(config?.analysisMode) : getModeFromTemplate(templateId),
    frameIntervalSeconds: String(config?.frameIntervalSeconds || defaultConfig.frameIntervalSeconds || '3'),
    detailLevel: normalizeDetailLevel(config?.detailLevel),
    selectedDimensions: normalizeDimensions(config?.selectedDimensions),
    customDimensions: normalizeCustomDimensions(config?.customDimensions),
    customRequirement: config?.customRequirement || '',
  };
};

export const createVideoSmartAnalysisSummary = (
  config: WorkflowVideoSmartAnalysisConfig,
  labels: VideoSmartAnalysisSummaryLabels,
) => {
  const instructionChars = (config.instruction || '').trim().length;
  if (!instructionChars) return labels.emptySummary;
  const dimensionCount = normalizeDimensions(config.selectedDimensions).length;
  return labels.filledSummary
    .replace('{count}', `${instructionChars}/${dimensionCount}`)
    .replace('{model}', config.textModel || '-');
};

export const buildVideoSmartAnalysisPrompt = (config: WorkflowVideoSmartAnalysisConfig, inputText: string) => {
  const templateId = normalizeTemplateId(config.templateId);
  if (templateId === 'manual') {
    return [
      config.instruction.trim(),
      inputText.trim() ? `\n【上游输入内容】\n${inputText.trim()}` : '',
    ].filter(Boolean).join('\n\n');
  }
  const selectedDimensions = normalizeDimensions(config.selectedDimensions);
  const customDimensions = normalizeCustomDimensions(config.customDimensions);
  const dimensionInstructions = VIDEO_SMART_ANALYSIS_DIMENSIONS
    .filter(item => selectedDimensions.includes(item.id))
    .map(item => item.promptLabel);
  const dimensionPromptBlocks = selectedDimensions
    .flatMap(id => VIDEO_SMART_ANALYSIS_DIMENSION_PROMPTS[id] || [])
    .join('\n');
  const selectedDimensionNames = VIDEO_SMART_ANALYSIS_DIMENSIONS
    .filter(item => selectedDimensions.includes(item.id))
    .map(item => item.promptLabel.split('：')[0])
    .join('、');
  const customDimensionInstructions = customDimensions.map((item, index) => ({
    key: item.key || `custom_field_${index + 1}`,
    label: item.label,
    requirement: item.description,
  }));
  const analysisMode = getModeFromTemplate(templateId);
  const analysisSpec = {
    analysis_mode: analysisMode,
    ...(analysisMode === 'frame' ? { frame_interval_seconds: config.frameIntervalSeconds || '3' } : {}),
    detail_level: normalizeDetailLevel(config.detailLevel),
    selected_dimensions: selectedDimensions,
    dimension_instructions: dimensionInstructions,
    custom_dimensions: customDimensionInstructions,
    output_language: 'zh-CN',
    output_format: {
      type: 'strict_json',
      required_top_level_keys: [
        'summary',
        'global_analysis',
        'scene_segments',
        'key_frames',
        'replication_notes',
        'custom_analysis',
      ],
      note: '只输出 JSON，不要输出 Markdown 代码块，不要输出解释性前后缀。',
    },
  };

  const modeInstruction = analysisMode === 'frame'
    ? FRAME_ANALYSIS_PROMPT
    : SCENE_ANALYSIS_PROMPT;

  return [
    config.instruction.trim(),
    `【视频解析模式】\n${modeInstruction}`,
    dimensionPromptBlocks ? `【已选解析内容对应要求】\n${dimensionPromptBlocks}` : '',
    `【结构化解析参数】\n${JSON.stringify(analysisSpec, null, 2)}`,
    customDimensions.length
      ? `【自定义解析字段】\n${JSON.stringify(customDimensionInstructions, null, 2)}`
      : '',
    config.customRequirement?.trim() ? `【自定义解析要求】\n${config.customRequirement.trim()}` : '',
    `【输出要求】\n请重点解析用户已勾选的内容：${selectedDimensionNames || '基础内容'}。未勾选维度只在与已勾选内容强相关时简要补充，不要抢占主要篇幅。所有已勾选维度必须在 global_analysis、scene_segments 或 key_frames 中体现。custom_dimensions 的结果必须写入 custom_analysis。`,
    inputText.trim() ? `\n【上游输入内容】\n${inputText.trim()}` : '',
  ].filter(Boolean).join('\n\n');
};
