import type { WorkflowStoryboardPromptConfig } from '../../../workflow-types';
import { parseWorkflowTextModels } from '../image-smart-analysis/image-smart-analysis-utils';

export type StoryboardPromptSummaryLabels = {
  emptySummary: string;
  filledSummary: string;
};

export const getDefaultStoryboardPromptConfig = (models?: string): WorkflowStoryboardPromptConfig => ({
  textModel: parseWorkflowTextModels(models)[0] || '',
  durationSeconds: 10,
  speechMode: 'narration',
  customContent: '',
});

export const normalizeStoryboardPromptConfig = (
  config?: Partial<WorkflowStoryboardPromptConfig>,
  models?: string,
): WorkflowStoryboardPromptConfig => {
  const defaultConfig = getDefaultStoryboardPromptConfig(models);
  return {
    textModel: config?.textModel || defaultConfig.textModel,
    durationSeconds: Number.isFinite(config?.durationSeconds)
      ? Math.max(1, Math.min(300, Math.round(Number(config?.durationSeconds))))
      : defaultConfig.durationSeconds,
    speechMode: config?.speechMode === 'dialogue' ? 'dialogue' : defaultConfig.speechMode,
    customContent: config?.customContent || '',
  };
};

export const createStoryboardPromptSummary = (
  config: WorkflowStoryboardPromptConfig,
  labels: StoryboardPromptSummaryLabels,
) => {
  if (!config.textModel) return labels.emptySummary;
  return labels.filledSummary
    .replace('{seconds}', String(config.durationSeconds || 10))
    .replace('{model}', config.textModel || '-');
};

export const buildStoryboardPromptInstruction = (
  config: WorkflowStoryboardPromptConfig,
  inputText: string,
) => {
  const durationSeconds = Math.max(1, Math.min(300, Math.round(Number(config.durationSeconds) || 10)));
  const shotCount = Math.max(3, Math.min(15, Math.ceil(durationSeconds / 2)));
  const speechInstruction = config.speechMode === 'dialogue'
    ? '使用角色台词方式：每个镜头优先生成自然的人物对白、模特口播或角色互动台词，字幕跟随角色台词整理。'
    : '使用旁白方式：每个镜头优先生成旁白、口播文案和字幕文案，不强制安排角色对白。';
  const customContent = (config.customContent || '').trim() || '无额外补充要求。';
  const upstream = inputText.trim() || '上游未提供明确视频解析文本，请结合上传产品图、参考图和用户补充要求生成分镜图提示词。';

  return [
    '你是电商短视频分镜图提示词导演、广告摄影指导和 AI 视频生成提示词整理专家。',
    '你的任务不是直接生成图片，而是先把上游视频解析结果、用户文本、产品图和参考图整理成一条可直接交给图片模型生成“完整视频分镜表图”的最终提示词。',
    '',
    '【输出要求】',
    '只输出最终分镜图图片提示词正文，不输出解释、分析过程、Markdown、JSON 或代码块。',
    '最终提示词必须明确要求图片模型只生成一张完整分镜表图，不要生成多张图。',
    '',
    '【硬性参数】',
    `目标视频总时长：${durationSeconds} 秒。`,
    `建议镜头数量：${shotCount} 个镜头。若上游解析结果已有明确镜头，可按原镜头结构整理，但总时长必须接近 ${durationSeconds} 秒。`,
    `文本表达方式：${speechInstruction}`,
    `用户补充要求：${customContent}`,
    '',
    '【必须生成到最终提示词中的内容】',
    '1. 顶部标题区：电商短视频分镜表、产品名称、目标时长、镜头数量、画面比例。',
    '2. 全局导演设定区：人物、产品、场景、视觉风格、光线、节奏、产品一致性和连续性规则。',
    '3. 产品设定区：产品外观、颜色、材质、结构、Logo/图案、核心卖点、使用方式和禁止改变项。',
    '4. 文案表达区：根据选择的文本表达方式，整理整条视频的旁白、口播或角色台词，并同步给出字幕策略。',
    '5. 主分镜区：按镜头顺序排列镜头卡片；每个镜头包含镜头序号、时间段、画面缩略图、人物/产品动作、产品露出、旁白或台词、字幕策略、情绪、景别、机位、运镜、光线、转场和连续性备注。',
    '6. 底部视频模型读取备注区：按镜头顺序生成视频、产品身份一致、场景光线一致、时间码连续。',
    '',
    '【整理规则】',
    '优先读取上游视频解析结果中的镜头顺序、时间段、画面、动作、卖点、情绪、字幕/口播和转化目标。',
    '如果上游内容过长，必须压缩成图片模型能稳定理解的分镜表提示词；保留关键镜头和产品信息，删除重复、无关和过细的分析过程。',
    '如果上游内容缺失，补齐合理短视频结构：开头钩子、产品露出、卖点展示、细节特写、场景证明、转化收口。',
    '结合上传产品图和参考图理解产品外观与视觉参考，但最终提示词不要要求复制无关背景、白底、拍摄台或无关道具。',
    '如果存在图片索引图，只写明它用于识别图片编号和用途，不能出现在最终画面。',
    '',
    '【禁止事项】',
    '禁止输出普通海报提示词；禁止只生成封面图；禁止生成多张图；禁止随机品牌字、乱码、水印、边框外文字、产品变形、镜头顺序混乱、时间码断裂、无意义字幕。',
    '',
    '【上游输入内容】',
    upstream,
  ].join('\n');
};
