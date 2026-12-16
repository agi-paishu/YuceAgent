import { parseVideoReplicationPackage } from '../../features/workflow-builder/nodes/skill/video-replication/video-replication-utils';

export type ReplicationProjectStage = 'draft' | 'analyzing' | 'frame_review' | 'image_review' | 'video_generating' | 'composing' | 'completed' | 'failed';
export type ReplicationShotStatus = 'pending' | 'analyzed' | 'frame_ready' | 'image_generating' | 'image_ready' | 'video_generating' | 'video_ready' | 'failed';
export type ReplicationMode = 'semantic' | 'structure';

export type ReplicationFrameCandidate = {
  id: string;
  shotId: string;
  filePath: string;
  depthMapPath?: string;
  depthModel?: string;
  timestampSeconds: number;
  sharpness: number;
  selected: boolean;
};

export type VideoReplicationShot = {
  id: string;
  index: number;
  title: string;
  startSeconds: number;
  endSeconds: number;
  enabled: boolean;
  scene: string;
  visual: string;
  camera: string;
  lighting: string;
  transcript: string;
  transition: string;
  productPosition: string;
  productReplacementSpec: string;
  candidateFrameTimes: number[];
  targetDurationSeconds: number;
  productImageIndexes: number[];
  replacementPrompt: string;
  videoPrompt: string;
  negativePrompt: string;
  continuityNotes: string;
  frameCandidates: ReplicationFrameCandidate[];
  selectedFramePath?: string;
  sceneImagePath?: string;
  sceneImageApproved: boolean;
  sceneImageRelayUrl?: string;
  sceneImageAssetId?: string;
  sceneImageAssetStatus?: string;
  arkTaskId?: string;
  arkStatus?: string;
  videoUrl?: string;
  localVideoPath?: string;
  error?: string;
  status: ReplicationShotStatus;
};

export type VideoReplicationCloudReference = {
  id: string;
  name: string;
  groupId: string;
  groupType: 'LivenessFace' | 'AIGC' | string;
  assetType: 'Image' | string;
  previewUrl?: string;
  assetKeyFingerprint?: string;
  /** Legacy v1 field that stored the ARK API Key fingerprint. */
  keyFingerprint?: string;
  projectName?: string;
};

export type VideoReplicationProject = {
  schemaVersion: 1;
  id: string;
  name: string;
  projectRoot: string;
  outputDir: string;
  sourceVideoPath: string;
  relaySourcePath: string;
  sourceRelayUrl?: string;
  productImagePaths: string[];
  productRelayUrls: string[];
  productAssetIds: string[];
  productAssetStatuses: string[];
  cloudReferences: VideoReplicationCloudReference[];
  temporaryAssetGroupId?: string;
  temporaryAssetProjectName?: string;
  temporaryAssetKeyFingerprint?: string;
  productName: string;
  durationSeconds: number;
  analysisDurationSeconds: number;
  trimStartSeconds: number;
  trimEndSeconds: number;
  targetDurationSeconds: number;
  aspectRatio: string;
  videoResolution: string;
  imageResolution: string;
  textModel: string;
  imageModel: string;
  seedanceModel: string;
  backgroundAudioEnabled: boolean;
  replicationMode: ReplicationMode;
  speakerProfile: string;
  stage: ReplicationProjectStage;
  shots: VideoReplicationShot[];
  rawAnalysis?: Record<string, unknown>;
  scriptGeneratedAt?: string;
  /** 用户可在最终提交前编辑；undefined 表示使用当前分镜自动组装。 */
  finalSeedancePrompt?: string;
  finalArkTaskId?: string;
  finalArkStatus?: string;
  finalGenerationAttempt?: number;
  finalVideoUrl?: string;
  finalVideoPath?: string;
  createdAt: string;
  updatedAt: string;
  error?: string;
};

type RecordValue = Record<string, unknown>;
const record = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const text = (value: unknown, fallback = '') => typeof value === 'string' && value.trim() ? value.trim() : fallback;
const describeValue = (value: unknown) => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  if (value && typeof value === 'object') return JSON.stringify(value);
  return '';
};

const containsChinese = (value: string) => /[\u3400-\u9fff]/.test(value);
const chineseScenePrompt = (candidate: string, scene: string, visual: string, replacementSpec: string) => {
  if (containsChinese(candidate)) return candidate;
  return [
    `生成“${scene}”商品替换分镜图。`,
    `画面与动作：${visual || '参考原视频关键帧的人物性别、主体位置、景别、机位、透视、景深和光线；保持同类场景氛围，但重新设计背景元素，禁止像素级临摹。'}`,
    `商品替换要求：${replacementSpec || '只替换原商品，保持目标产品外形、颜色、材质、Logo和结构准确。'}`,
    '输出干净原生画面：不得出现平台Logo、账号名、搜索栏、二维码、字幕、贴纸、界面元素或任何水印。',
  ].join('\n');
};

const formatProductReplacementSpec = (value: unknown, fallback: string) => {
  const item = record(value);
  const fields: Array<[string, unknown]> = [
    ['原商品', item.source_product],
    ['目标商品图', item.target_asset_mapping],
    ['边界框(画布%)', item.bbox_percent],
    ['中心点(画布%)', item.center_percent],
    ['比例/朝向/透视', item.scale_and_orientation],
    ['景深/遮挡', item.depth_and_occlusion],
    ['人物接触', item.human_contact],
    ['承托面', item.support_surface],
    ['光线匹配', item.lighting_match],
    ['阴影/反射', item.shadow_and_reflection],
    ['焦点/运动', item.focus_and_motion],
    ['替换硬约束', item.replacement_constraints],
    ['可信度', item.confidence],
  ];
  const lines = fields.map(([label, field]) => [label, describeValue(field)] as const).filter(([, field]) => Boolean(field));
  return lines.length ? lines.map(([label, field]) => `${label}：${field}`).join('\n') : fallback;
};
export const parseTimeRange = (value: unknown, fallbackStart: number, fallbackEnd: number) => {
  const raw = text(value);
  const matches = raw.match(/(\d+(?::\d+)?(?:\.\d+)?)\s*(?:-|–|—|~|至)\s*(\d+(?::\d+)?(?:\.\d+)?)/);
  const parsePart = (part?: string) => {
    if (!part) return Number.NaN;
    const items = part.split(':').map(Number);
    return items.length === 2 ? items[0] * 60 + items[1] : items[0];
  };
  const start = parsePart(matches?.[1]);
  const end = parsePart(matches?.[2]);
  return {
    startSeconds: Number.isFinite(start) ? start : fallbackStart,
    endSeconds: Number.isFinite(end) && end > start ? end : fallbackEnd,
  };
};

const EXCLUDED_SCENE_TYPES = new Set([
  'platform_end_card',
  'promo_end_card',
  'advertisement_end_card',
  'qr_code_end_card',
  'credits',
  'blank_transition',
]);

const excludedTailRanges = (parsed: Record<string, unknown>) => array(parsed.excluded_tail_ranges)
  .map(value => {
    const item = record(value);
    return parseTimeRange(item.time_range || item.range, Number.NaN, Number.NaN);
  })
  .filter(range => Number.isFinite(range.startSeconds) && Number.isFinite(range.endSeconds));

const shouldKeepReplicationSegment = (
  value: unknown,
  excludedRanges: Array<{ startSeconds: number; endSeconds: number }>,
) => {
  const segment = record(value);
  if (segment.keep_for_replication === false) return false;
  const sceneType = text(segment.content_scene_type || segment.scene_type).toLowerCase();
  if (EXCLUDED_SCENE_TYPES.has(sceneType)) return false;
  const timeValue = segment.global_time_range || segment.segment_time_range;
  if (!timeValue) return true;
  const range = parseTimeRange(timeValue, Number.NaN, Number.NaN);
  if (!Number.isFinite(range.startSeconds) || !Number.isFinite(range.endSeconds)) return true;
  const span = Math.max(0.01, range.endSeconds - range.startSeconds);
  return !excludedRanges.some(excluded => {
    const overlap = Math.max(0, Math.min(range.endSeconds, excluded.endSeconds) - Math.max(range.startSeconds, excluded.startSeconds));
    return overlap / span >= 0.5;
  });
};

const trimRangeByExcluded = (
  range: { startSeconds: number; endSeconds: number },
  excludedRanges: Array<{ startSeconds: number; endSeconds: number }>,
) => excludedRanges.reduce((current, excluded) => {
  const overlapStart = Math.max(current.startSeconds, excluded.startSeconds);
  const overlapEnd = Math.min(current.endSeconds, excluded.endSeconds);
  if (overlapEnd <= overlapStart) return current;
  const before = Math.max(0, excluded.startSeconds - current.startSeconds);
  const after = Math.max(0, current.endSeconds - excluded.endSeconds);
  return before >= after
    ? { ...current, endSeconds: Math.min(current.endSeconds, excluded.startSeconds) }
    : { ...current, startSeconds: Math.max(current.startSeconds, excluded.endSeconds) };
}, range);

const findPrompt = (items: unknown[], sourceId: string, index: number) => {
  const selected = items.map(record).find(item => text(item.source_segment) === sourceId) || record(items[index]);
  return selected;
};

export const normalizeTargetDurations = (shots: VideoReplicationShot[], targetDurationSeconds: number) => {
  if (!shots.length) return shots;
  const desired = Math.max(1, targetDurationSeconds);
  const weights = shots.map(shot => Math.max(0.5, shot.targetDurationSeconds || shot.endSeconds - shot.startSeconds));
  const total = weights.reduce((sum, value) => sum + value, 0) || 1;
  const totalUnits = Math.max(shots.length, Math.round(desired * 10));
  const remainingUnits = totalUnits - shots.length;
  const rawShares = weights.map(weight => remainingUnits * weight / total);
  const extraUnits = rawShares.map(Math.floor);
  const unassigned = remainingUnits - extraUnits.reduce((sum, value) => sum + value, 0);
  const remainderOrder = rawShares
    .map((value, index) => ({ index, remainder: value - extraUnits[index] }))
    .sort((left, right) => right.remainder - left.remainder);
  for (let index = 0; index < unassigned; index += 1) {
    extraUnits[remainderOrder[index % remainderOrder.length].index] += 1;
  }
  return shots.map((shot, index) => ({ ...shot, targetDurationSeconds: (1 + extraUnits[index]) / 10 }));
};

export const analysisToShots = (rawText: string, durationSeconds: number, targetDurationSeconds = durationSeconds): { raw: Record<string, unknown>; shots: VideoReplicationShot[]; speakerProfile: string } => {
  const parsed = parseVideoReplicationPackage(rawText);
  if (!parsed) throw new Error('Gemini返回内容不是有效的视频复刻JSON');
  const excludedRanges = excludedTailRanges(parsed);
  const segments = array(parsed.scene_segments).filter(segment => shouldKeepReplicationSegment(segment, excludedRanges));
  if (!segments.length) throw new Error('Gemini没有返回可用于复刻的内容镜头；平台尾页、广告收尾和空白转场已排除');
  const imagePrompts = array(parsed.storyboard_image_prompts);
  const videoPrompts = array(parsed.video_generation_prompts);
  const speaker = record(parsed.speaker_profile);
  const speakerProfile = [text(speaker.speaker), text(speaker.voice_style)].filter(Boolean).join('，');
  let cursor = 0;
  const shots: VideoReplicationShot[] = [];
  segments.forEach((segmentValue, segmentIndex) => {
    const segment = record(segmentValue);
    const sourceId = text(segment.id, `S${String(segmentIndex + 1).padStart(2, '0')}`);
    const slices = array(segment.time_slices);
    const normalizedSlices = slices.length ? slices : [segment];
    normalizedSlices.forEach((sliceValue, sliceIndex) => {
      const slice = record(sliceValue);
      const fallbackDuration = Math.max(1, durationSeconds / Math.max(segments.length, 1) / normalizedSlices.length);
      const range = trimRangeByExcluded(
        parseTimeRange(slice.time_range || segment.global_time_range || segment.segment_time_range, cursor, Math.min(durationSeconds, cursor + fallbackDuration)),
        excludedRanges,
      );
      const startSeconds = Math.max(0, Math.min(durationSeconds, range.startSeconds));
      const endSeconds = Math.min(durationSeconds, range.endSeconds);
      if (endSeconds - startSeconds < 0.2) return;
      cursor = endSeconds;
      const imagePrompt = findPrompt(imagePrompts, sourceId, segmentIndex);
      const videoPrompt = findPrompt(videoPrompts, sourceId, segmentIndex);
      const scene = text(segment.scene_name, `镜头${shots.length + 1}`);
      const visual = text(slice.visual_prompt, text(record(segment.scene_prism).description, scene));
      const productPosition = text(slice.original_product_position, text(record(segment.subject_prism).product_position));
      const candidateFrameTimes = array(slice.keyframe_times_seconds)
        .map(value => Number(value))
        .filter(value => Number.isFinite(value) && value >= startSeconds && value <= endSeconds)
        .slice(0, 3);
      const productReplacementSpec = formatProductReplacementSpec(slice.product_replacement_analysis, productPosition);
      const replacementPrompt = chineseScenePrompt(text(imagePrompt.prompt), scene, visual, productReplacementSpec);
      const requestedTargetDuration = Number(slice.target_duration_seconds ?? videoPrompt.duration_seconds);
      shots.push({
        id: `${sourceId}-${sliceIndex + 1}`,
        index: shots.length + 1,
        title: scene,
        startSeconds,
        endSeconds,
        enabled: true,
        scene,
        visual,
        camera: text(slice.camera_motion, text(record(segment.camera_prism).description)),
        lighting: text(record(segment.scene_prism).lighting, text(record(parsed.global_style).lighting)),
        transcript: text(slice.dialogue_or_audio),
        transition: text(slice.transition),
        productPosition,
        productReplacementSpec,
        candidateFrameTimes,
        targetDurationSeconds: Number.isFinite(requestedTargetDuration) ? Math.max(0.5, requestedTargetDuration) : Math.max(0.5, endSeconds - startSeconds),
        productImageIndexes: [0],
        replacementPrompt,
        videoPrompt: text(videoPrompt.prompt, visual),
        negativePrompt: text(videoPrompt.negative_prompt),
        continuityNotes: text(videoPrompt.continuity_notes),
        frameCandidates: [],
        sceneImageApproved: false,
        status: 'analyzed',
      });
    });
  });
  return { raw: parsed, shots: normalizeTargetDurations(shots.slice(0, 6), targetDurationSeconds), speakerProfile };
};

export const buildSceneReplacementPrompt = (shot: VideoReplicationShot, productImageCount = 1, mode: ReplicationMode = 'semantic') => [
  '这是商品替换型视频复刻关键帧。输入图片有严格角色分工，禁止互相挪用：',
  `前${Math.max(1, productImageCount)}张图片只提供目标商品的外形、颜色、Logo、包装文字、材质和比例，不提供人物、姿势、构图、背景或机位。`,
  mode === 'structure'
    ? '最后一张图片是由单目深度模型从原视频关键帧预测的空间深度图，近处更亮、远处更暗。它只用于约束主体轮廓、位置、占画比例、动作轮廓、景别、构图、机位、透视和前中后景距离；不得把灰阶当成画面颜色，不得生成黑白成片。根据下面的中文语义重新生成真实彩色场景。'
    : '最后一张图片是原视频关键帧，只作为人物性别、主体数量与位置、主体占画比例、动作意图、景别、构图、机位、透视、前中后景层次、景深和主光方向的结构参考；禁止复制其中的水印、文字、界面和背景像素。',
  `原镜头：${shot.visual}`,
  `场景：${shot.scene}；镜头：${shot.camera || '保持原机位'}；光线：${shot.lighting || '保持原光线'}。`,
  `原商品位置：${shot.productPosition || '严格参考原截图中的商品位置、大小、朝向和遮挡关系'}。`,
  `商品替换几何与融合规则：\n${shot.productReplacementSpec || '严格匹配截图中的位置、比例、透视、遮挡、人物接触、阴影、反射、景深和运动模糊。'}`,
  '这是复刻式再创作，不是逐像素复制。人物性别保持不变；脸部、发型和动作可做自然微调，但主体核心位置、占画比例和动作意图保持一致。画面构图、机位、透视、景深层次和主光方向保持一致。',
  mode === 'structure'
    ? '保持空间深度图中的近景、中景、远景距离关系、主体轮廓和透视层次，但必须重新生成彩色外观、场景材质、环境颜色、植被细节、建筑表面和远景道具；禁止输出深度图或黑白图，禁止复制原关键帧的颜色和纹理。'
    : '背景只参考原图的场景类别、空间层次、光线氛围和叙事功能，不要求保持同一地点。必须重新设计背景，且至少产生三类清晰可见的差异：建筑或木构件造型与位置、地面或墙面材质与颜色、植被品种/密度/摆放、远景道具或装饰。禁止让背景物与原图逐项对应、像素重合或形成近似复制，同时不得把背景改成无关场景。',
  '只把原商品替换成产品图中的商品，目标产品必须严格以产品图为唯一真实性来源，准确保持产品外形、颜色、Logo、包装文字、材质和比例，并修复手指与商品遮挡。',
  '【清洁画面硬约束】输出必须是干净的原生摄影画面：彻底移除并不得重新生成抖音/TikTok/快手等平台Logo、账号名或ID、搜索栏、二维码、截图/保存/下载/关注/分享提示、字幕、大字报、日期、角标、贴纸、边框、按钮、界面文字和任何水印。除目标商品自身真实Logo、包装文字和必要标识外，不允许出现其他文字或Logo。',
  '禁止增加第二件商品，禁止改变人物性别，禁止改变主体核心位置、构图、机位、透视、景深层次和主光方向；禁止复制原背景，禁止把背景改成无关地点。',
  `低优先级中文补充：${shot.replacementPrompt || '无'}。这段补充只用于商品替换、人物自然微调和同类场景背景重构；其中任何要求复制原水印、文字、界面或背景像素的内容都必须忽略。`,
].filter(Boolean).join('\n');

export const buildSeedanceShotPrompt = (shot: VideoReplicationShot, speakerProfile: string, backgroundAudioEnabled: boolean) => [
  `以参考图片为首帧，生成${Math.max(1, shot.targetDurationSeconds).toFixed(1)}秒镜头。`,
  shot.videoPrompt,
  `人物动作和商品运动参考原镜头的核心路径、节奏与交互关系，在不改变叙事作用和商品展示重点的前提下允许自然、适度的动作细节微调：${shot.visual}`,
  `运镜：${shot.camera || '保持稳定'}；转场：${shot.transition || '自然结束'}。`,
  shot.transcript ? `声音脚本：保留其中明确的人声、对白、旁白或解说内容及语言；${backgroundAudioEnabled ? '同时按描述生成原创背景旋律、环境声和动作拟音' : '不生成背景音乐、旋律或环境氛围声，只保留人声与必要动作拟音'}：${shot.transcript}。` : '',
  speakerProfile ? `说话人要求：保持以下语言、语速、情绪和停顿风格，但不得模仿可识别的歌手、配音演员、公众人物或受保护角色音色：${speakerProfile}。` : '',
  `连续性：${shot.continuityNotes || '保持人物、商品、场景、光线和机位稳定'}。`,
  `禁止项：${shot.negativePrompt || '商品变形、Logo漂移、多余人物、多余商品、场景突变、镜头抖动、字幕乱码、水印'}。`,
].filter(Boolean).join('\n');

export const getSeedanceImageMentions = (
  project: Pick<VideoReplicationProject, 'productImagePaths' | 'cloudReferences' | 'shots'>,
  shotId: string,
) => {
  const productMentions = project.productImagePaths
    .slice(0, 3)
    .map((_, index) => `@图片${index + 1}`);
  const enabledShots = project.shots.filter(shot => shot.enabled).slice(0, 6);
  const cloudMentions = (project.cloudReferences || []).map((_, index) => `@图片${productMentions.length + index + 1}`);
  const storyboardIndex = enabledShots.findIndex(shot => shot.id === shotId);
  return {
    productMentions,
    cloudMentions,
    storyboardMention: storyboardIndex >= 0
      ? `@图片${productMentions.length + cloudMentions.length + storyboardIndex + 1}`
      : '',
  };
};

export const getSeedanceExpectedMentions = (project: VideoReplicationProject) => [
  ...project.productImagePaths.slice(0, 3).map((_, index) => `@图片${index + 1}`),
  ...(project.cloudReferences || []).map((_, index) => `@图片${project.productImagePaths.slice(0, 3).length + index + 1}`),
  ...project.shots.filter(shot => shot.enabled).slice(0, 6).map(shot => getSeedanceImageMentions(project, shot.id).storyboardMention),
].filter(Boolean);

export const buildSeedanceProjectPrompt = (project: VideoReplicationProject, preferSaved = true) => {
  const audioRequirement = project.backgroundAudioEnabled !== false
    ? '音频要求（背景声音开启）：保留脚本中明确的人声、对白、旁白和解说，使用脚本指定语言；背景部分只生成原创、无歌词、不可识别为任何现有作品的器乐氛围与环境声，不复刻具体歌曲、歌词、标志性旋律、影视/游戏配乐，不模仿特定真人或受保护角色音色。'
    : '音频要求（背景声音关闭）：保留脚本中明确的人声、对白、旁白和解说，使用脚本指定语言；不生成背景音乐、歌曲、旋律或环境氛围声，仅保留必要的动作拟音；不得模仿特定真人或受保护角色音色。';
  const ensureAudioPolicy = (value: string) => {
    const cleaned = value
      .split('\n')
      .filter(line => !line.trim().startsWith('音频要求：全片静音') && !line.trim().startsWith('音频要求（背景声音'))
      .join('\n')
      .trim();
    return `${cleaned}\n\n${audioRequirement}`.trim();
  };
  if (preferSaved && typeof project.finalSeedancePrompt === 'string') return ensureAudioPolicy(project.finalSeedancePrompt);
  const enabledShots = project.shots.filter(shot => shot.enabled).slice(0, 6);
  const productMentions = project.productImagePaths.slice(0, 3).map((_, index) => `@图片${index + 1}`);
  const cloudMentions = (project.cloudReferences || []).map((item, index) => ({
    mention: `@图片${productMentions.length + index + 1}`,
    item,
  }));
  let cursor = 0;
  const timeline = enabledShots.map((shot, index) => {
    const start = cursor;
    const end = index === enabledShots.length - 1
      ? project.targetDurationSeconds
      : Math.min(project.targetDurationSeconds, start + shot.targetDurationSeconds);
    cursor = end;
    const { storyboardMention } = getSeedanceImageMentions(project, shot.id);
    return [
      `【${start.toFixed(1)}-${end.toFixed(1)}秒｜镜头${shot.index}｜${storyboardMention}】`,
      project.cloudReferences.length
        ? `${storyboardMention}只作为这一时间段的商品位置、构图、场景、动作和光线参考；人物身份必须以云端人物图片为准，不得沿用分镜图中的其他真人身份。`
        : `${storyboardMention}是这一时间段的画面、人物、商品位置、构图、场景和光线参考。`,
      buildSeedanceShotPrompt(shot, project.speakerProfile, project.backgroundAudioEnabled !== false),
    ].join('\n');
  });
  const prompt = [
    `生成一个完整、连续、总时长严格为${project.targetDurationSeconds}秒的电商复刻视频；只生成一个视频文件，不拆成多个独立视频。`,
    productMentions.length
      ? `${productMentions.join('、')}是“${project.productName}”的同一件商品多视角真实性参考，所有时间段都必须保持商品外形、颜色、材质、Logo、包装文字和结构一致。`
      : `所有时间段都必须保持“${project.productName}”的商品外观一致。`,
    ...cloudMentions.map(({ mention, item }) => `${mention}是${item.groupType === 'LivenessFace' ? '已完成授权的真人身份' : '虚拟人物形象'}参考；全片保持该人物的脸部、体态和身份一致，不得替换成其他人物。`),
    `按以下时间线依次生成${enabledShots.length}个场景，各场景时长总和必须为${project.targetDurationSeconds}秒；严格使用每段指定的@图片作为该段分镜参考。`,
    ...timeline,
    `全片统一要求：画幅${project.aspectRatio}，目标清晰度${project.videoResolution}；人物身份、商品、色彩和光线风格连续，场景切换严格按各镜头转场执行。`,
    '禁止改变时间顺序，禁止遗漏或合并场景，禁止生成多个视频，禁止商品变形、Logo漂移、多余商品、多余人物、字幕乱码和水印。',
  ].join('\n\n');
  return ensureAudioPolicy(prompt);
};

export const applyRegeneratedScript = (
  rawText: string,
  currentShots: VideoReplicationShot[],
  targetDurationSeconds: number,
) => {
  const parsed = parseVideoReplicationPackage(rawText);
  if (!parsed) throw new Error('脚本模型返回内容不是有效JSON');
  const root = record(parsed.adapted_script);
  const scriptShots = array(root.shots).length ? array(root.shots) : array(parsed.shots);
  if (!scriptShots.length) throw new Error('脚本模型没有返回shots');
  const updated = currentShots.map((shot, index) => {
    const value = scriptShots.map(record).find(item => text(item.source_shot_id || item.id) === shot.id) || record(scriptShots[index]);
    if (!Object.keys(value).length) return shot;
    const requestedDuration = Number(value.target_duration_seconds);
    return {
      ...shot,
      title: text(value.title, shot.title),
      visual: text(value.visual, shot.visual),
      camera: text(value.camera, shot.camera),
      transcript: text(value.dialogue_or_audio || value.transcript, shot.transcript),
      transition: text(value.transition, shot.transition),
      replacementPrompt: chineseScenePrompt(
        text(value.scene_image_prompt || value.replacement_prompt),
        text(value.title, shot.title),
        text(value.visual, shot.visual),
        shot.productReplacementSpec,
      ),
      videoPrompt: text(value.video_prompt, shot.videoPrompt),
      continuityNotes: text(value.continuity_notes, shot.continuityNotes),
      targetDurationSeconds: Number.isFinite(requestedDuration) ? Math.max(0.5, requestedDuration) : shot.targetDurationSeconds,
    };
  });
  return normalizeTargetDurations(updated, targetDurationSeconds);
};

export const createProject = (input: {
  id: string;
  projectRoot: string;
  outputDir: string;
  sourceVideoPath: string;
  relaySourcePath: string;
  productImagePaths: string[];
  productRelayUrls?: string[];
  productName: string;
  durationSeconds: number;
  analysisDurationSeconds?: number;
  trimStartSeconds?: number;
  trimEndSeconds?: number;
  targetDurationSeconds: number;
  aspectRatio: string;
  videoResolution: string;
  imageResolution: string;
  textModel: string;
  imageModel: string;
  seedanceModel?: string;
  backgroundAudioEnabled?: boolean;
  replicationMode?: ReplicationMode;
}): VideoReplicationProject => {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    id: input.id,
    name: `视频复刻 ${new Date().toLocaleString()}`,
    projectRoot: input.projectRoot,
    outputDir: input.outputDir,
    sourceVideoPath: input.sourceVideoPath,
    relaySourcePath: input.relaySourcePath,
    productImagePaths: input.productImagePaths,
    productRelayUrls: input.productRelayUrls || [],
    productAssetIds: [],
    productAssetStatuses: [],
    cloudReferences: [],
    productName: input.productName,
    durationSeconds: input.durationSeconds,
    analysisDurationSeconds: input.analysisDurationSeconds ?? input.durationSeconds,
    trimStartSeconds: input.trimStartSeconds ?? 0,
    trimEndSeconds: input.trimEndSeconds ?? 0,
    targetDurationSeconds: input.targetDurationSeconds,
    aspectRatio: input.aspectRatio,
    videoResolution: input.videoResolution,
    imageResolution: input.imageResolution,
    textModel: input.textModel,
    imageModel: input.imageModel,
    seedanceModel: input.seedanceModel || 'doubao-seedance-2-0-fast-260128',
    backgroundAudioEnabled: input.backgroundAudioEnabled !== false,
    replicationMode: input.replicationMode === 'structure' ? 'structure' : 'semantic',
    speakerProfile: '',
    stage: 'draft',
    shots: [],
    createdAt: now,
    updatedAt: now,
  };
};

export const touchProject = (project: VideoReplicationProject): VideoReplicationProject => ({ ...project, updatedAt: new Date().toISOString() });

export const normalizeProject = (value: unknown): VideoReplicationProject | null => {
  const item = record(value) as Partial<VideoReplicationProject>;
  if (item.schemaVersion !== 1 || !item.id || !item.projectRoot || !item.sourceVideoPath) return null;
  return {
    ...item,
    productName: item.productName || '目标产品',
    productRelayUrls: Array.isArray(item.productRelayUrls) ? item.productRelayUrls : [],
    productAssetIds: Array.isArray(item.productAssetIds) ? item.productAssetIds : [],
    productAssetStatuses: Array.isArray(item.productAssetStatuses) ? item.productAssetStatuses : [],
    cloudReferences: Array.isArray(item.cloudReferences) ? item.cloudReferences : [],
    targetDurationSeconds: Number(item.targetDurationSeconds) || Math.min(15, Number(item.durationSeconds) || 15),
    analysisDurationSeconds: Number(item.analysisDurationSeconds) || Number(item.durationSeconds) || 0,
    trimStartSeconds: Number(item.trimStartSeconds) || 0,
    trimEndSeconds: Number(item.trimEndSeconds) || 0,
    aspectRatio: item.aspectRatio || '9:16',
    videoResolution: item.videoResolution || '720p',
    imageResolution: item.imageResolution || '2K',
    seedanceModel: item.seedanceModel || 'doubao-seedance-2-0-fast-260128',
    backgroundAudioEnabled: item.backgroundAudioEnabled !== false,
    replicationMode: item.replicationMode === 'structure' ? 'structure' : 'semantic',
    shots: Array.isArray(item.shots) ? item.shots.map(shot => ({
      ...shot,
      productReplacementSpec: shot.productReplacementSpec || shot.productPosition || '',
      replacementPrompt: chineseScenePrompt(shot.replacementPrompt || '', shot.scene || shot.title, shot.visual, shot.productReplacementSpec || shot.productPosition || ''),
      candidateFrameTimes: Array.isArray(shot.candidateFrameTimes) ? shot.candidateFrameTimes : [],
      targetDurationSeconds: Number(shot.targetDurationSeconds) || Math.max(0.5, shot.endSeconds - shot.startSeconds),
    })) : [],
  } as VideoReplicationProject;
};
