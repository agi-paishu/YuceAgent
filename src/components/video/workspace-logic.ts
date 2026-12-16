import { blobUrlToBase64 } from '../../utils/api';
import { logRuntime } from '../../utils/runtime-logger';
import { parseTolerantJsonObject } from './json-tolerant';
import type { VideoScriptDraft, VideoScriptShot, VideoScriptSource } from './types';

export const SCENE_BACKGROUND_OPTIONS = [
  '智能场景',
  '纯色棚拍',
  '居家生活',
  '户外街拍',
  '高端商业',
  '科技未来',
  '自定义场景',
];

export const SUBTITLE_MODE_OPTIONS = ['有字幕', '没字幕'];

export const VIDEO_LANGUAGE_OPTIONS = ['中文简体', '中文繁体', '英文', '日语', '韩语', '法语', '德语', '西班牙语', '泰语', '越南语', '印尼语', '阿拉伯语'];

export type ProductImagePreview = {
  id: string;
  name: string;
  url: string;
};

type StoryboardShotPayload = {
  shot_index: number;
  title: string;
  time_range: string;
  source_segment_refs: string[];
  replicated_dimensions: string[];
  storyboard_role: string;
  purpose: string;
  hook: string;
  hook_score: string;
  visual_subject: string;
  product_action: string;
  product_visibility: string;
  camera: string;
  camera_parameters: string;
  composition: string;
  voiceover: string;
  subtitle: string;
  screen_text: string;
  speaker: string;
  speech_style: string;
  delivery_note: string;
  audio_cue: string;
  emotion: string;
  selling: string;
  conversion: string;
  viral: string;
  formula: string;
  rhythm: string;
  lighting_setup: string;
  transition: string;
  continuity_note: string;
  product_image_reference: string[];
  storyboard_cell_contract: {
    role: string;
    time_range: string;
    frame_aspect_ratio: string;
    visual_subject: string;
    product_action: string;
    product_visibility: string;
    composition: string;
    camera: string;
    camera_parameters: string;
    lighting_setup: string;
    sound_design: string;
    transition: string;
    continuity_note: string;
    text_policy: string;
    image_prompt: string;
    video_generation_prompt: string;
  };
  storyboard_cell_prompt: string;
  video_generation_prompt: string;
};

type StoryboardScriptPayload = {
  payload_version: 'storyboard-script-payload-v1';
  script_meta: {
    product_name: string;
    custom_requirements: string;
    scene_background_mode: string;
    use_product_image_background: boolean;
    output_video_aspect_ratio: string;
    script_duration_seconds: number;
    final_shot_count: number;
    subtitle_mode: string;
    video_language: string;
    structure: string;
    core_selling_point: string;
    rhythm: string;
  };
  image_generation_contract: {
    output_aspect_ratio: string;
    script_duration_seconds: number;
    shot_count: number;
    subtitle_mode: string;
    video_language: string;
    storyboard_sheet_style: string;
    layout_rule: string;
    shot_card_required_fields: string[];
    product_reference_rule: string;
    text_rendering_rule: string;
    continuity_rule: string;
    negative_prompt: string;
  };
  global_director_plan: {
    video_summary: string;
    product_identity: string;
    scene_system: string;
    visual_style: string;
    lighting_system: string;
    color_palette: string;
    rhythm_rule: string;
    voiceover_rule: string;
    continuity_rule: string;
    negative_rules: string[];
  };
  product_images: { label: string; name: string }[];
  shots: StoryboardShotPayload[];
};

const compactText = (value: unknown, maxLength = 180): string => {
  let text = '';
  if (typeof value === 'string') {
    text = value;
  } else if (typeof value === 'number' || typeof value === 'boolean') {
    text = String(value);
  } else if (Array.isArray(value)) {
    text = value.map(item => compactText(item, maxLength)).filter(Boolean).join('；');
  } else if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    text = compactText(record.text ?? record.content ?? record.description ?? record.reason ?? record.value, maxLength);
  }

  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength)}…`;
};

const uniqueCompactTexts = (...values: unknown[]) => {
  const seen = new Set<string>();
  return values
    .map(value => compactText(value, 260))
    .filter(text => {
      if (!text || seen.has(text)) return false;
      seen.add(text);
      return true;
    });
};

const pickAnalysisText = (analysis: Record<string, string>, key: string, maxLength = 180) => compactText(analysis[key], maxLength);

const getAutoShotCount = (durationValue: string, customValue: string): number => {
  const duration = Number(durationValue === 'custom' ? customValue : durationValue);
  if (!Number.isFinite(duration) || duration <= 5) return 4;
  if (duration <= 12) return 6;
  return Math.min(15, Math.max(8, Math.ceil(duration / 2)));
};

const formatTimecode = (seconds: number) => {
  const normalized = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(normalized / 60);
  const rest = normalized % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
};

const formatTimecodeRange = (index: number, count: number, totalDuration: number) => {
  const start = Math.round((index * totalDuration) / count);
  const end = Math.round(((index + 1) * totalDuration) / count);
  return `${formatTimecode(start)}-${formatTimecode(end)}`;
};

const textFromValue = (value: unknown, fallback = ''): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (Array.isArray(value)) return value.map(item => textFromValue(item)).filter(Boolean).join('；');
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return textFromValue(record.text ?? record.content ?? record.description ?? record.reason, fallback);
  }
  return fallback;
};

const firstRecordArray = (value: unknown): Record<string, unknown>[] => {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  const candidates = [record.shot_list, record.shots, record.storyboard_shots];
  for (const candidate of candidates) {
    if (Array.isArray(candidate)) {
      return candidate.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object');
    }
  }
  return [];
};

const recordFromValue = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
);

const arrayTextFromValue = (value: unknown): string[] => (
  Array.isArray(value) ? value.map(item => textFromValue(item)).filter(Boolean) : []
);

const storyboardShotPurpose = (shot: VideoScriptShot) => compactText(
  shot.storyboardRole || shot.selling || shot.conversion || shot.hook || `镜头${shot.shotIndex}推进`,
  80,
);

const ensureStoryboardPromptCompleteness = (
  prompt: string,
  payload: StoryboardScriptPayload,
  videoAspectRatio: string,
  subtitleMode: string,
  videoLanguage: string,
) => {
  const missing: string[] = [];
  const totalDuration = payload.script_meta.script_duration_seconds;
  const shotCount = payload.script_meta.final_shot_count;
  if (!prompt.includes(`${totalDuration}`)) missing.push(`总时长必须显示为 ${totalDuration} 秒`);
  if (!prompt.includes(videoAspectRatio)) missing.push(`视频比例必须显示为 ${videoAspectRatio}`);
  if (!prompt.includes(`${shotCount}`)) missing.push(`镜头数量必须显示为 ${shotCount}`);
  if (!prompt.includes(subtitleMode)) missing.push(`字幕模式必须显示为 ${subtitleMode}`);
  if (!prompt.includes(videoLanguage)) missing.push(`语言规则必须显示为 ${videoLanguage}`);
  payload.shots.forEach(shot => {
    if (!prompt.includes(`镜头${shot.shot_index}`) && !prompt.includes(`镜头 ${shot.shot_index}`)) {
      missing.push(`必须包含镜头${shot.shot_index}`);
    }
    if (!prompt.includes(shot.time_range)) {
      missing.push(`镜头${shot.shot_index}必须包含时间段 ${shot.time_range}`);
    }
  });
  if (!/产品图|产品参考|product_images|图片1/.test(prompt)) {
    missing.push('必须说明产品外观、颜色、材质、结构和包装来自上传产品图');
  }
  if (!missing.length) return prompt;

  return `${prompt}

【分镜表完整性补充】
${missing.map(item => `- ${item}`).join('\n')}
- 每个镜头卡片必须包含：目的、画面、产品动作、产品可见度、口播/旁白、情绪、表演、构图、景别/机位/运镜、摄像机参数、灯光、声音、转场、连续性、视频提示词。
- subtitle_mode=${subtitleMode}；${subtitleMode === '没字幕' ? '禁止字幕字段、屏幕字幕、字幕条、歌词和额外画面文字。' : `字幕必须使用${videoLanguage}短句。`}
- 整张分镜表和每个镜头缩略图画面框都必须为 ${videoAspectRatio}，只生成一张完整分镜表图。`;
};

export const buildBreakdownPayload = (source: VideoScriptSource | null) => {
  if (!source?.segments.length) {
    return {
      source: 'no-video-breakdown',
      sentAt: '',
      global_analysis: null,
      selectedAnalysisOptions: [],
      segmentCount: 0,
      timeline_digest: [],
      instruction: '用户尚未生成或发送视频拆解内容；不要使用占位拆解，不要假装参考原视频。',
    };
  }

  const summary = source.summary;
  return {
    source: 'video-breakdown-result',
    sentAt: source.sentAt,
    digest_version: 'v2-compact-no-duplicate-voice',
    selectedAnalysisOptions: source.selectedAnalysisOptions,
    segmentCount: source.segments.length,
    global_analysis: summary ? {
      video_summary: compactText(summary.videoSummary, 260),
      target_audience: compactText(summary.targetAudience, 160),
      hook: compactText(summary.hook, 220),
      hook_score: compactText(summary.hookScore, 120),
      rhythm_structure: compactText(summary.rhythmStructure, 220),
      selling_logic: compactText(summary.sellingLogic, 260),
      conversion_path: compactText(summary.conversionPath, 220),
      viral_points: compactText(summary.viralPoints, 180),
      formula: compactText(summary.formula, 220),
      replication_advice: compactText(summary.replicationAdvice, 260),
    } : null,
    timeline_digest: source.segments.map((segment, index) => {
      const voiceTexts = uniqueCompactTexts(segment.voice, segment.subtitle, segment.analysis.subtitle);
      return {
        segment_index: index + 1,
        start_time: segment.second,
        end_time: segment.endSecond,
        purpose: compactText(segment.purpose, 140),
        visual: compactText(segment.visual || segment.analysis.visual, 200),
        camera: compactText(segment.camera || segment.analysis.camera, 160),
        composition: pickAnalysisText(segment.analysis, 'composition', 160),
        voice_brief: voiceTexts[0] || '',
        voice_key_lines: voiceTexts.slice(0, 2),
        screen_text: pickAnalysisText(segment.analysis, 'screenText', 160),
        selling: pickAnalysisText(segment.analysis, 'selling', 180),
        emotion: pickAnalysisText(segment.analysis, 'emotion', 120),
        rhythm: pickAnalysisText(segment.analysis, 'rhythm', 140),
        conversion: pickAnalysisText(segment.analysis, 'conversion', 160),
        viral: pickAnalysisText(segment.analysis, 'viral', 120),
        formula: pickAnalysisText(segment.analysis, 'formula', 160),
        replication_rule: compactText(segment.replication, 180),
      };
    }),
    instruction: 'timeline_digest 是原视频复刻摘要，不是原文素材库。只迁移片段功能、节奏、镜头、构图、口播函数、画面文字策略和转化逻辑；禁止复制原字幕原文、人物、品牌、版权场景。',
  };
};

export const readStoredPrompt = (key: string, fallback: string) => {
  try {
    return window.localStorage.getItem(key) || fallback;
  } catch {
    return fallback;
  }
};

export const resolveShotCount = (shotCount: string, durationValue: string, customValue: string): number => {
  if (shotCount === 'auto') return getAutoShotCount(durationValue, customValue);
  const parsed = Number(shotCount);
  if (!Number.isFinite(parsed)) return getAutoShotCount(durationValue, customValue);
  return Math.min(15, Math.max(1, Math.round(parsed)));
};

export const getScriptDurationSeconds = (durationValue: string, customValue: string): number => {
  const duration = Number(durationValue === 'custom' ? customValue : durationValue);
  if (!Number.isFinite(duration) || duration <= 0) return 15;
  return Math.min(Math.round(duration), 30);
};

export const normalizeShotTiming = (scriptJson: unknown, totalDuration: number, fallbackShotCount: number): unknown => {
  if (!scriptJson || typeof scriptJson !== 'object') return scriptJson;
  const root = scriptJson as Record<string, unknown>;
  const shotRecords = firstRecordArray(root);
  const shotCount = shotRecords.length || fallbackShotCount;
  if (!shotCount) return scriptJson;
  shotRecords.forEach((shot, index) => {
    const start = Math.round((index * totalDuration) / shotCount);
    const end = Math.round(((index + 1) * totalDuration) / shotCount);
    shot.start_time = formatTimecode(start);
    shot.end_time = formatTimecode(end);
    shot.time_range = `${formatTimecode(start)}-${formatTimecode(end)}`;
    shot.duration_seconds = Math.max(1, end - start);
  });
  if (root.script_meta && typeof root.script_meta === 'object') {
    const meta = root.script_meta as Record<string, unknown>;
    meta.total_duration_seconds = totalDuration;
    meta.final_shot_count = shotCount;
  }
  return root;
};

export const createId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const isCanceledError = (error: unknown) => (
  error instanceof DOMException && error.name === 'AbortError'
) || (
  error instanceof Error && (error.name === 'AbortError' || /cancel|abort|中止|停止/i.test(error.message))
);

export const extractJsonObject = (text: string, requestId?: string): unknown => {
  const result = parseTolerantJsonObject(text);
  if (result.recovered || result.warnings.length) {
    logRuntime('video', 'warn', '视频脚本 JSON 容错解析完成', {
      source: result.source,
      recovered: result.recovered,
      warnings: result.warnings.slice(-8),
      rawChars: text.length,
    }, requestId);
  }
  return result.value;
};

export const normalizeScriptDraft = (
  scriptJson: unknown,
  totalDuration: number,
  fallbackShotCount: number,
  productName: string,
  customRequirements: string,
  videoAspectRatio: string,
): VideoScriptDraft => {
  const root = (scriptJson && typeof scriptJson === 'object' ? scriptJson : {}) as Record<string, unknown>;
  const meta = (root.script_meta && typeof root.script_meta === 'object' ? root.script_meta : {}) as Record<string, unknown>;
  const contentArc = (root.content_arc && typeof root.content_arc === 'object' ? root.content_arc : {}) as Record<string, unknown>;
  const shotRecords = firstRecordArray(root);
  const effectiveShotCount = shotRecords.length || Number(meta.final_shot_count) || fallbackShotCount;
  const shots = (shotRecords.length ? shotRecords : Array.from({ length: effectiveShotCount }, (_, index) => ({ shot_index: index + 1 }))).map((shot, index) => {
    const shotRecord = shot as Record<string, unknown>;
    const storyboardCell = recordFromValue(shotRecord.storyboard_cell_contract);
    const shotIndex = Number(shotRecord.shot_index) || index + 1;
    const voiceover = textFromValue(shotRecord.voiceover ?? shotRecord.voice ?? shotRecord.dialogue, '');
    const subtitle = textFromValue(shotRecord.subtitle ?? shotRecord.caption, '');
    const camera = [
      textFromValue(shotRecord.shot_size, ''),
      textFromValue(shotRecord.camera_angle, ''),
      textFromValue(shotRecord.camera_movement, ''),
    ].filter(Boolean).join('｜') || textFromValue(shotRecord.camera, '稳定镜头，产品主体清晰');
    return {
      id: `script-shot-${shotIndex}`,
      title: textFromValue(shotRecord.title, `镜头 ${shotIndex}`),
      duration: textFromValue(shotRecord.time_range, formatTimecodeRange(index, effectiveShotCount, totalDuration)),
      sourceSegmentRefs: arrayTextFromValue(shotRecord.source_segment_refs),
      replicatedDimensions: arrayTextFromValue(shotRecord.replicated_dimensions),
      storyboardRole: textFromValue(shotRecord.storyboard_role ?? storyboardCell.role, ''),
      hook: textFromValue(shotRecord.hook, ''),
      hookScore: textFromValue(shotRecord.hookScore ?? shotRecord.hook_score, ''),
      visual: textFromValue(shotRecord.visual_description ?? shotRecord.visual, `展示${productName || '新产品'}的核心画面`),
      productAction: textFromValue(shotRecord.product_action ?? storyboardCell.product_action, ''),
      productVisibility: textFromValue(shotRecord.product_visibility ?? storyboardCell.product_visibility, ''),
      camera,
      cameraParameters: [
        textFromValue(shotRecord.lens_mm ?? storyboardCell.lens_mm, ''),
        textFromValue(shotRecord.aperture ?? storyboardCell.aperture, ''),
        textFromValue(shotRecord.shutter ?? storyboardCell.shutter, ''),
        textFromValue(shotRecord.iso ?? storyboardCell.iso, ''),
        textFromValue(shotRecord.white_balance ?? storyboardCell.white_balance, ''),
      ].filter(Boolean).join(' '),
      composition: textFromValue(shotRecord.composition, ''),
      voice: voiceover || subtitle || '无口播',
      subtitle: subtitle || '无字幕',
      screenText: textFromValue(shotRecord.screenText ?? shotRecord.screen_text ?? shotRecord.onscreen_text, ''),
      speaker: textFromValue(shotRecord.speaker, voiceover ? '旁白' : '无'),
      speechStyle: textFromValue(shotRecord.speech_style, '自然种草'),
      deliveryNote: textFromValue(shotRecord.delivery_note, '短句表达，停顿清晰'),
      audioCue: textFromValue(shotRecord.audio_cue, '轻音乐配合镜头节奏'),
      emotion: textFromValue(shotRecord.emotion, ''),
      selling: textFromValue(shotRecord.selling, ''),
      conversion: textFromValue(shotRecord.conversion, ''),
      viral: textFromValue(shotRecord.viral, ''),
      formula: textFromValue(shotRecord.formula, ''),
      rhythm: textFromValue(shotRecord.rhythm ?? shotRecord.emotion, '按脚本节奏推进'),
      lightingSetup: textFromValue(shotRecord.lighting_setup ?? storyboardCell.lighting_setup, ''),
      transition: textFromValue(shotRecord.transition ?? storyboardCell.transition, ''),
      continuityNote: textFromValue(shotRecord.continuity_note ?? storyboardCell.continuity_note, ''),
      productImageReference: arrayTextFromValue(shotRecord.product_image_reference ?? storyboardCell.product_image_reference),
      imagePrompt: textFromValue(shotRecord.storyboard_cell_prompt ?? storyboardCell.image_prompt ?? storyboardCell.cell_prompt, `生成镜头 ${shotIndex} 的 ${videoAspectRatio} 分镜缩略图，产品主体清晰完整。`),
      videoPrompt: textFromValue(shotRecord.video_generation_prompt ?? storyboardCell.video_generation_prompt, `生成镜头 ${shotIndex} 的视频片段。`),
      shotIndex,
    };
  });
  return {
    totalDuration,
    shotCount: shots.length,
    structure: textFromValue(meta.creative_strategy ?? meta.original_video_structure_used ?? contentArc.selling_flow, `${shots.length} 个镜头，按 ${totalDuration} 秒电商短视频节奏生成。`),
    coreSellingPoint: textFromValue(meta.core_selling_points, customRequirements || `围绕${productName || '新产品'}自动提炼产品重点。`),
    rhythm: textFromValue(contentArc.rhythm_rule ?? root.rhythm_function, '按新视频脚本的钩子、展示、证明、转化节奏推进。'),
    shots,
    rawJson: scriptJson,
  };
};

export const buildStoryboardScriptPayload = (
  draft: VideoScriptDraft,
  params: {
    productName: string;
    customRequirements: string;
    sceneBackground: string;
    useProductImageBackground: boolean;
    subtitleMode: string;
    videoLanguage: string;
    videoAspectRatio: string;
    scriptDurationSeconds: number;
    productImages: { label: string; name: string }[];
  },
): StoryboardScriptPayload => {
  const shotCardFields = [
    '镜头序号',
    '时间段',
    '镜头目的',
    '画面',
    '产品动作',
    '产品可见度',
    '口播/旁白',
    ...(params.subtitleMode === '有字幕' ? ['字幕'] : []),
    '情绪',
    '表演',
    '构图',
    '景别/机位/运镜',
    '摄像机参数',
    '灯光',
    '声音',
    '转场',
    '连续性',
    '视频提示词',
  ];
  const textPolicy = params.subtitleMode === '有字幕'
    ? `允许显示短字幕，字幕和画面文字必须使用${params.videoLanguage}，避免错别字。`
    : '禁止屏幕字幕、字幕条、歌词、字幕字段和额外画面文字，只保留口播/旁白字段。';
  const productReferenceRule = params.useProductImageBackground
    ? '产品外观、材质、颜色、结构和背景环境均可参考上传产品图，但不得生成错误品牌或乱码。'
    : '只提取上传产品图中的产品主体，禁止复制原图背景，按场景背景重新生成环境。';
  const defaultReferences = params.productImages.length ? params.productImages.map(image => image.label) : ['图片1'];

  return {
    payload_version: 'storyboard-script-payload-v1',
    script_meta: {
      product_name: compactText(params.productName, 120) || '未填写产品名称，请根据产品图识别主体',
      custom_requirements: compactText(params.customRequirements, 420) || '无额外自定义需求',
      scene_background_mode: params.sceneBackground,
      use_product_image_background: params.useProductImageBackground,
      output_video_aspect_ratio: params.videoAspectRatio,
      script_duration_seconds: params.scriptDurationSeconds,
      final_shot_count: draft.shotCount,
      subtitle_mode: params.subtitleMode,
      video_language: params.videoLanguage,
      structure: compactText(draft.structure, 360),
      core_selling_point: compactText(draft.coreSellingPoint, 260),
      rhythm: compactText(draft.rhythm, 260),
    },
    image_generation_contract: {
      output_aspect_ratio: params.videoAspectRatio,
      script_duration_seconds: params.scriptDurationSeconds,
      shot_count: draft.shotCount,
      subtitle_mode: params.subtitleMode,
      video_language: params.videoLanguage,
      storyboard_sheet_style: '黑底白线、专业导演分镜表、中文工业制片表格、高密度但清晰可读',
      layout_rule: '顶部标题区 + 全局导演设定区 + 产品设定区 + 主分镜区 + 底部视频模型读取备注；只生成一张完整分镜表图。',
      shot_card_required_fields: shotCardFields,
      product_reference_rule: productReferenceRule,
      text_rendering_rule: textPolicy,
      continuity_rule: '所有镜头保持同一产品身份、同一场景体系、同一光线色调、同一手部/人物风格，时间码连续推进。',
      negative_prompt: 'no wrong logo, no watermark, no random brand text, no gibberish, no distorted product, no wrong product color, no duplicated distorted product, no cropped subject, no wrong aspect ratio, no square thumbnails unless output ratio is 1:1',
    },
    global_director_plan: {
      video_summary: compactText(draft.structure, 420) || `${draft.shotCount} 个镜头，生成 ${params.scriptDurationSeconds} 秒电商短视频。`,
      product_identity: compactText(draft.coreSellingPoint, 260) || compactText(params.customRequirements, 260) || params.productName,
      scene_system: params.sceneBackground,
      visual_style: compactText(draft.rhythm, 220) || '电商广告真实摄影质感，产品清晰，高转化表达。',
      lighting_system: '统一商业摄影光线，产品边缘清楚，材质和结构可辨识。',
      color_palette: '根据产品图提取主色并保持统一，避免产品颜色偏移。',
      rhythm_rule: compactText(draft.rhythm, 260) || '按钩子、产品露出、卖点证明、转化收口推进。',
      voiceover_rule: `${params.videoLanguage}口播/旁白，短句清楚，符合电商转化语气。`,
      continuity_rule: '镜头之间保持产品状态、场景、手部/人物、光线和色彩连续，不跳变。',
      negative_rules: [
        '禁止复制原视频品牌和人物',
        '禁止产品变形和错色',
        '禁止随机文字和乱码',
        params.subtitleMode === '没字幕' ? '禁止画面字幕和文字叠加' : `字幕必须使用${params.videoLanguage}`,
      ],
    },
    product_images: params.productImages,
    shots: draft.shots.map((shot): StoryboardShotPayload => {
      const references = shot.productImageReference.length ? shot.productImageReference : defaultReferences;
      const subtitle = params.subtitleMode === '有字幕' && shot.subtitle !== '无字幕' ? compactText(shot.subtitle, 120) : '';
      const screenText = params.subtitleMode === '有字幕' ? compactText(shot.screenText, 120) : '';
      const purpose = storyboardShotPurpose(shot);
      const visualSubject = compactText(shot.visual, 220) || `${params.productName || '产品'}展示画面`;
      const productAction = compactText(shot.productAction, 180) || '突出产品主体和关键使用动作';
      const productVisibility = compactText(shot.productVisibility, 180) || '产品主体清晰完整，颜色和结构保持参考图一致';
      const composition = compactText(shot.composition, 180) || '产品主体居中，留出安全边距，画面层次清晰';
      const camera = compactText(shot.camera, 180) || '稳定镜头，产品清晰';
      const cameraParameters = compactText(shot.cameraParameters, 120) || '35mm T2.8 1/50 ISO800 3200K';
      const lighting = compactText(shot.lightingSetup, 180) || '商业柔光，产品边缘清楚，材质真实';
      const sound = compactText(shot.audioCue, 160) || '轻音乐配合动作节奏';
      const transition = compactText(shot.transition, 120) || '自然切入下一镜';
      const continuity = compactText(shot.continuityNote, 180) || '保持产品、场景、光线和动作连续';
      const imagePrompt = compactText(shot.imagePrompt, 360) || `生成镜头${shot.shotIndex}的${params.videoAspectRatio}分镜画面，产品主体清晰完整。`;
      const videoPrompt = compactText(shot.videoPrompt, 360) || `生成镜头${shot.shotIndex}的视频片段，保持产品和场景连续。`;

      return {
        shot_index: shot.shotIndex,
        title: compactText(shot.title, 80) || `镜头${shot.shotIndex}`,
        time_range: shot.duration,
        source_segment_refs: shot.sourceSegmentRefs.slice(0, 4),
        replicated_dimensions: shot.replicatedDimensions.slice(0, 8),
        storyboard_role: compactText(shot.storyboardRole, 100),
        purpose,
        hook: compactText(shot.hook, 160),
        hook_score: compactText(shot.hookScore, 80),
        visual_subject: visualSubject,
        product_action: productAction,
        product_visibility: productVisibility,
        camera,
        camera_parameters: cameraParameters,
        composition,
        voiceover: shot.voice === '无口播' ? '' : compactText(shot.voice, 160),
        subtitle,
        screen_text: screenText,
        speaker: compactText(shot.speaker, 80),
        speech_style: compactText(shot.speechStyle, 120),
        delivery_note: compactText(shot.deliveryNote, 140),
        audio_cue: sound,
        emotion: compactText(shot.emotion, 80),
        selling: compactText(shot.selling, 160),
        conversion: compactText(shot.conversion, 160),
        viral: compactText(shot.viral, 160),
        formula: compactText(shot.formula, 160),
        rhythm: compactText(shot.rhythm, 140),
        lighting_setup: lighting,
        transition,
        continuity_note: continuity,
        product_image_reference: references,
        storyboard_cell_contract: {
          role: purpose,
          time_range: shot.duration,
          frame_aspect_ratio: params.videoAspectRatio,
          visual_subject: visualSubject,
          product_action: productAction,
          product_visibility: productVisibility,
          composition,
          camera,
          camera_parameters: cameraParameters,
          lighting_setup: lighting,
          sound_design: sound,
          transition,
          continuity_note: continuity,
          text_policy: textPolicy,
          image_prompt: imagePrompt,
          video_generation_prompt: videoPrompt,
        },
        storyboard_cell_prompt: imagePrompt,
        video_generation_prompt: videoPrompt,
      };
    }),
  };
};

export const buildStoryboardVideoPrompt = (payload: StoryboardScriptPayload) => (
  payload.shots
    .map(shot => `镜头${shot.shot_index} ${shot.time_range}：${shot.video_generation_prompt}`)
    .join('\n')
);

export const buildLabeledProductImages = async (images: ProductImagePreview[]) =>
  Promise.all(images.map(image => blobUrlToBase64(image.url)));

export const extractStoryboardImagePrompt = (
  json: unknown,
  videoAspectRatio: string,
  subtitleMode: string,
  videoLanguage: string,
  payload: StoryboardScriptPayload,
): string => {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const prompt = textFromValue(root.storyboard_sheet_prompt ?? root.prompt ?? root.image_prompt, '');
  if (!prompt.trim()) {
    // i18n-check-ignore-line
    throw new Error('分镜表提示词结果缺少 storyboard_sheet_prompt');
  }
  return ensureStoryboardPromptCompleteness(`${prompt}

硬性比例：整张分镜表图片与每个镜头缩略图画面框都必须为 ${videoAspectRatio}。
如果比例是 9:16，每个镜头缩略图必须是竖版 9:16，禁止方形；如果比例是 16:9，每个镜头缩略图必须是横版 16:9，禁止方形；如果比例是 1:1，才允许方形。
硬性时间：每个镜头卡片左侧必须显示“镜头序号 + 时间段”，例如“镜头1｜00:00-00:03”；禁止显示“竖版 9:16 / 横版 16:9 / 方形 1:1”，比例只允许在顶部全局信息栏显示一次。
硬性时长：所有镜头时间段必须首尾相接，总时长必须等于用户选择的脚本时间，禁止出现超过总时长的镜头时间。
硬性语言：分镜表内所有标题、字段、说明、备注必须使用${videoLanguage}，禁止混用其他语言；摄影参数单位可以保留 mm、T、ISO、K。
硬性字幕：字幕选择为“${subtitleMode}”。如果是“没字幕”，整张分镜表、镜头缩略图和镜头卡片都禁止出现屏幕字幕、字幕条、字幕字段、歌词或额外画面文字；如果是“有字幕”，字幕必须使用${videoLanguage}短句。
硬性用途：这张分镜表会被视频生成模型读取，必须是高密度视觉脚本表，不是普通海报或简单预览图。
硬性全局区：顶部必须显示全局导演设定，包含视频总结、风格、场景、光线、色彩、节奏、口播、连续性${subtitleMode === '有字幕' ? '、字幕' : ''}。
硬性字段：每个镜头卡片必须显示字段：目的、画面、产品动作、口播、情绪、表演、构图、景别、机位、运镜、参数、灯光、声音、转场、连续性、视频提示词；只有选择有字幕时才显示字幕字段。
禁止分割输出多张图，只生成一张完整电商短视频专业分镜表图。`, payload, videoAspectRatio, subtitleMode, videoLanguage);
};
