import type { WorkflowVideoReplicationConfig } from '../../../workflow-types';
import { parseWorkflowTextModels } from '../../analysis/image-smart-analysis/image-smart-analysis-utils';

export type VideoReplicationSummaryLabels = {
  emptySummary: string;
  filledSummary: string;
};

export const getDefaultVideoReplicationConfig = (models?: string): WorkflowVideoReplicationConfig => ({
  textModel: parseWorkflowTextModels(models)[0] || '',
  durationSeconds: 10,
  shotCount: 5,
  granularity: 'scene',
  detailLevel: 'full',
  outputLanguage: 'zh',
  subtitleMode: 'full',
  audioMode: 'full',
  keepCharacterConsistency: true,
  keepStyleConsistency: true,
  keepProductConsistency: true,
  includeCameraMotion: true,
  includeTransition: true,
  includeNegativePrompt: true,
  negativeConstraints: '',
  customContent: '',
});

export const normalizeVideoReplicationConfig = (
  config?: Partial<WorkflowVideoReplicationConfig>,
  models?: string,
): WorkflowVideoReplicationConfig => {
  const defaultConfig = getDefaultVideoReplicationConfig(models);
  const durationSeconds = Math.max(3, Math.min(300, Math.round(Number(config?.durationSeconds) || defaultConfig.durationSeconds)));
  const shotCount = Math.max(1, Math.min(60, Math.round(Number(config?.shotCount) || defaultConfig.shotCount)));
  return {
    textModel: config?.textModel || defaultConfig.textModel,
    durationSeconds,
    shotCount,
    granularity: config?.granularity || defaultConfig.granularity,
    detailLevel: config?.detailLevel || defaultConfig.detailLevel,
    outputLanguage: config?.outputLanguage || defaultConfig.outputLanguage,
    subtitleMode: config?.subtitleMode || defaultConfig.subtitleMode,
    audioMode: config?.audioMode || defaultConfig.audioMode,
    keepCharacterConsistency: config?.keepCharacterConsistency ?? defaultConfig.keepCharacterConsistency,
    keepStyleConsistency: config?.keepStyleConsistency ?? defaultConfig.keepStyleConsistency,
    keepProductConsistency: config?.keepProductConsistency ?? defaultConfig.keepProductConsistency,
    includeCameraMotion: config?.includeCameraMotion ?? defaultConfig.includeCameraMotion,
    includeTransition: config?.includeTransition ?? defaultConfig.includeTransition,
    includeNegativePrompt: config?.includeNegativePrompt ?? defaultConfig.includeNegativePrompt,
    negativeConstraints: config?.negativeConstraints || '',
    customContent: config?.customContent || '',
  };
};

const describeGranularity = (value?: WorkflowVideoReplicationConfig['granularity']) => {
  if (value === 'frame') return '按关键帧/固定时间片拆解，优先输出更细的关键画面变化。';
  if (value === 'shot') return '按镜头拆解，优先识别切镜、运镜和动作段落。';
  return '按场景拆解，优先保证场景结构、剧情段落和复刻稳定性。';
};

const describeLanguage = (value?: WorkflowVideoReplicationConfig['outputLanguage']) => {
  if (value === 'en') return '英文输出。';
  if (value === 'source') return '尽量跟随原视频语言输出，无法判断时使用中文。';
  return '中文输出。';
};

const describeSubtitle = (value?: WorkflowVideoReplicationConfig['subtitleMode']) => {
  if (value === 'ignore') return '忽略字幕和大字报，只在画面事实中客观提及明显文字。';
  if (value === 'summary') return '提取字幕和大字报的核心含义，不逐字复写。';
  return '完整提取字幕、大字报、屏幕文字的位置、样式、出现时机和原文。';
};

const describeAudio = (value?: WorkflowVideoReplicationConfig['audioMode']) => {
  if (value === 'ignore') return '不解析音频，只分析画面。';
  if (value === 'speech') return '重点解析口播、台词、语气和语速，音乐/环境音只概述。';
  return '完整解析口播、台词、语气、音乐、环境音、节奏和声音转场。';
};

export const createVideoReplicationSummary = (
  config: WorkflowVideoReplicationConfig,
  labels: VideoReplicationSummaryLabels,
) => {
  if (!config.textModel) return labels.emptySummary;
  return labels.filledSummary
    .replace('{seconds}', String(config.durationSeconds || 10))
    .replace('{shots}', String(config.shotCount || 5))
    .replace('{model}', config.textModel || '-');
};

export const buildVideoReplicationPrompt = (
  config: WorkflowVideoReplicationConfig,
  inputText: string,
) => {
  const durationSeconds = Math.max(3, Math.min(300, Math.round(Number(config.durationSeconds) || 10)));
  const shotCount = Math.max(1, Math.min(60, Math.round(Number(config.shotCount) || 5)));
  const userRequirement = config.customContent?.trim() || '无额外补充要求。';
  const negativeConstraints = config.negativeConstraints?.trim() || '无额外负面约束。';
  const upstream = inputText.trim() || '无上游文本。请直接基于上传视频完成完整复刻拆解。';

  return [
    '你是一名专业视频复刻生产导演、分镜师和 AI 视频生成提示词专家。',
    '你的任务是直接观看上传视频，完成“视频理解 -> 结构化拆解 -> 复刻约束 -> 分镜图提示词 -> 视频生成提示词”的前半段生产流程。',
    '本流程只服务后续 API 生成分镜图和视频，不执行本地下载、抽帧、ASR、TTS、配音、剪辑、合成或文件处理。',
    '',
    '【核心原则】',
    '1. 先写事实层，再写解释层，最后写生成层。',
    '2. 不要把视频压缩成一句泛化提示词，必须逐层还原画面、声音、字幕、动作、场景、镜头、节奏和氛围。',
    '3. 复刻必须保持人物性别、主体数量与核心位置、占画比例、动作意图、构图、机位、透视、景深层次、主光方向、核心场景关系和叙事功能一致；脸部、发型和动作允许自然微调。背景只保留场景类别、空间层次和光线氛围，生成提示词必须要求重新设计可见背景元素，至少改变建筑/木构件、地墙材质颜色、植被布局、远景道具中的三类，禁止像素级临摹或逐项复制原背景。',
    '4. 每个分镜时间片都必须能独立交给图片模型或视频模型使用。',
    '5. 如果无法确定某项事实，写入 unknown 或 uncertain，不要编造。',
    '6. 原视频是结构、镜头、节奏、场景调度和氛围来源；用户上传的产品图和人物/场景/风格参考图是最终生成内容的目标资产来源。',
    '7. 当用户上传产品图时，最终分镜图提示词必须把产品图中的商品替换进原视频结构，不得继续使用原视频里的旧商品；产品图只提供商品外观，不能把产品图中的人物、姿势、构图或背景带入分镜。',
    '8. 当用户上传人物参考图时，最终分镜图提示词必须使用人物参考图中的人物形象替换原视频人物，不得继续沿用原视频人物身份外观。',
    '9. 当用户上传场景/风格参考图时，最终分镜图提示词必须在原视频镜头结构基础上融合这些参考图的场景、光线、材质和风格。',
    '10. 商品替换不是泛化重绘。必须逐时间片测量原商品在画面中的归一化位置、占画比例、朝向、透视、景深层级、遮挡、人与商品接触、承托面、投影和反射，并形成可执行替换约束。',
    '11. keyframe_times_seconds 必须选择商品最清晰、完整、运动模糊最少且最适合替换的起始/中间/结束三个绝对时间点；不能机械返回时间片15%/50%/85%。',
    '12. 分镜图生成层必须输出干净原生画面：移除且不得重新生成抖音/TikTok/快手等平台Logo、账号名或ID、搜索栏、二维码、截图/保存/下载/关注/分享提示、字幕、大字报、日期、角标、贴纸、边框、按钮、界面文字及任何水印；目标产品图自身的Logo、包装文字和必要标识必须准确保留。',
    '13. 先识别原视频真正的可用内容区间。抖音/快手等平台尾页、搜索提示卡、账号关注页、二维码页、品牌或商品广告收尾、下载引导、片尾字幕、纯Logo动画、黑屏/白屏和空白转场都不是复刻镜头，必须写入excluded_tail_ranges，禁止进入scene_segments，禁止占用目标视频时长。',
    '14. 声音必须拆成可执行的三部分：人声（对白/口播/旁白/解说的语言、逐字文案、说话人、语速、情绪与停顿）、背景音乐（只描述节拍、速度、乐器、强弱和情绪，不得引用或复刻具体歌曲、歌词、标志性旋律、影视/游戏配乐）、环境声/动作拟音。不得要求模仿特定真人、歌手、配音演员、公众人物或受保护角色音色。',
    '15. 任何以平台Logo、搜索框、账号名、关注提示、二维码、下载按钮、分享引导、截图保存提示或纯文字卡为主体的画面都属于无关界面，不是内容镜头。即使它紧接在人物动作之后、文字与商品名称有关、画面非常清晰，也必须从scene_segments和keyframe_times_seconds中排除。有效关键帧必须仍能看到真实人物/主体和待替换商品，不能只看到平台UI。',
    '',
    '【用户资产使用规则】',
    '- 产品图：目标产品/商品的唯一真实来源。必须提取产品名称、品类、颜色、版型、材质、图案、Logo、包装、关键结构和识别特征，并在每条分镜图提示词中保持一致。',
    '- 人物参考图：目标人物/模特/角色来源。必须提取脸部特征、发型、体型、气质、服装基调和姿态约束，并替换原视频中对应人物。',
    '- 场景/背景参考图：目标场景来源。必须提取空间结构、背景元素、光线方向、色调、材质和氛围，并与原视频镜头结构融合。',
    '- 风格/品牌参考图：目标视觉风格或品牌资产来源。必须提取品牌色、构图语言、字体/大字报风格、材质质感和画面调性。',
    '- 如果用户没有上传某类资产，则从原视频中保留对应元素；如果用户上传了对应资产，则优先使用用户资产替换原视频对应元素。',
    '',
    '【参考项目流程在本软件中的等价实现】',
    '原流程中的本地工具步骤在本节点中全部改为模型直看视频后的结构化分析：',
    '- 视频全量分析：由当前视频模型直接观察上传视频完成。',
    '- ASR/字幕：由模型从音频、字幕和画面文字中提取，无法听清时标注不确定。',
    '- 关键帧/联系图：由模型按场景变化、镜头变化、动作变化和字幕变化归纳关键画面。',
    '- 角色卡文字版：必须输出稳定角色描述，后续分镜全部继承。',
    '- 分镜脚本：每个时间片必须包含人物、动作、场景、镜头、光线、道具、台词/声音。',
    '- 分镜图提示词：按镜头或段落生成图片模型可用提示词。',
    '- 视频生成提示词：按镜头或段落生成视频模型可用 motion prompt。',
    '- 一致性质检：检查角色、风格、字幕、镜头、动作和关键元素是否会漂移。',
    '',
    '【目标参数】',
    `目标复刻视频总时长：${durationSeconds} 秒。原片可以更长，但新脚本所有镜头的 target_duration_seconds 相加必须精确等于该目标时长。`,
    `最大分镜数量：${shotCount} 个。必须按原视频真实场景和叙事需要智能决定数量，可以少于该数量，但绝对不能超过。不要为了凑数拆分连续场景。`,
    `拆解方式：${describeGranularity(config.granularity)}`,
    `详细度：${config.detailLevel === 'standard' ? '标准详细度，保证可执行但避免过度展开。' : '完整详细度，尽量展开所有可复刻细节。'}`,
    `输出语言：${describeLanguage(config.outputLanguage)}`,
    `字幕/大字报：${describeSubtitle(config.subtitleMode)}`,
    `音频/台词：${describeAudio(config.audioMode)}`,
    `角色一致性：${config.keepCharacterConsistency ? '必须输出并继承稳定角色卡。' : '可以简化角色一致性，只保留必要主体描述。'}`,
    `风格一致性：${config.keepStyleConsistency ? '必须输出全局风格锁定规则。' : '可弱化风格锁定，更重视内容复刻。'}`,
    `产品/主体一致性：${config.keepProductConsistency ? '必须保留产品/主体外观和关键识别特征。' : '可只保留主体类型和展示逻辑。'}`,
    `镜头运动：${config.includeCameraMotion ? '每个视频提示词必须包含运镜、景别、角度和焦点变化。' : '可省略详细运镜，只保留必要景别。'}`,
    `转场节奏：${config.includeTransition ? '每个片段必须描述转场、节奏和前后衔接。' : '可省略转场，只保留镜头内动作。'}`,
    `负面提示词：${config.includeNegativePrompt ? '必须为每个视频生成提示词输出 negative_prompt。' : '不需要逐条输出 negative_prompt。'}`,
    `额外负面约束：${negativeConstraints}`,
    `用户补充要求：${userRequirement}`,
    '',
    '【强制分析顺序】',
    'Step 1. 媒体基线与内容机制：分析比例、时长、横竖屏、清晰度、是否有人声、字幕、大字报、音乐或环境音；判断内容类型和主导理解方式，并逐帧定位平台Logo/搜索框/账号关注/二维码/下载分享引导开始出现的准确时间，把该时间至结束完整标为排除范围。',
    'Step 2. 全局画面风格：分析画风、真实度、色调、光线、质感、氛围、镜头美学、参考关键词和目标视觉形态。',
    'Step 3. 故事/内容结构：总结谁、在哪里、发生什么、表达什么；拆出起承转合、钩子、转折、高潮、收尾。',
    'Step 4. 角色卡文字版：为每个主要人物或主体输出稳定描述，包括身份、作用、性别/年龄感、脸型/体型/气质、发型、服装、情绪基调、风格归属。',
    'Step 5. 六棱镜语义骨架：每个场景必须分析 narrative_prism、subject_prism、action_prism、scene_prism、camera_prism、constraint_prism。',
    'Step 6. 分镜脚本：按场景或时间片输出可直接生成的画面描述；每个时间片必须完整，不允许写“同上”。',
    'Step 7. 分镜图提示词：为每个镜头或段落生成图片模型提示词，强调画面构图、人物/产品、背景、光线、字幕位置和一致性。',
    'Step 8. 视频生成提示词：为每个镜头或段落生成视频模型提示词，强调动作、运镜、时长、转场、节奏、情绪、连续性，并写明人声文案、原创背景声音特征和环境拟音。',
    'Step 9. 质量检查：输出复刻风险、禁止项、必须保留项、可变化项和需要人工确认的不确定项。',
    '',
    '【每个时间片必须包含】',
    '1. 角色完整外观：每个出场角色都要写完整外观和服装，不写“同前”。',
    '2. 台词/声音：按“人声｜背景音乐｜环境声/动作拟音”分别描述。人声必须写语言和实际文案；背景音乐只写原创的节拍、速度、乐器与情绪特征，禁止作品名、歌词和可识别旋律；无对应声音时明确写无。',
    '3. 动作姿态：具体到身体部位、方向、幅度、接触关系。',
    '4. 空间关系：人物/物体距离、朝向、前中后景位置。',
    '5. 场景环境：地点、地面、墙体、天空、植被、建筑、道具。',
    '6. 镜头语言：景别、机位高度、拍摄角度、运动方式、焦点、构图。',
    '7. 光线色调：主光方向、冷暖、明暗、阴影、质感。',
    '8. 道具细节：材质、颜色、大小、新旧、状态。',
    '9. 商品替换定位：坐标均相对完整画布用0-100百分比表达；说明商品中心点、边界框、朝向透视、前后景、遮挡与手指接触关系。',
    '10. 光影融合：说明商品受光方向、色温、亮度、接触阴影、环境反射、景深和运动模糊，供图片模型把新商品自然带入截图。',
    '',
    '【输出格式】',
    '只输出严格 JSON，不要 Markdown，不要解释性前后缀。',
    '必须包含以下顶层字段：',
    JSON.stringify({
      media_baseline: {
        duration: '视频时长或估计时长',
        usable_content_range: '去除平台/广告尾页后真正可用于复刻的时间范围',
        aspect_ratio: '原视频比例',
        orientation: 'horizontal/vertical/square/unknown',
        audio_mode: 'speech/music/environment/mixed/silent/unknown',
        text_mode: 'subtitle/onscreen_text/both/none/unknown',
        dominant_understanding: 'visual/audio/subtitle/mixed',
      },
      excluded_tail_ranges: [
        {
          time_range: '例如12.0-14.1s',
          type: 'platform_end_card/promo_end_card/qr_code_end_card/credits/blank_transition',
          reason: '为什么该范围不属于有效内容',
        },
      ],
      content_mechanism: {
        content_type: 'story/talking_head/product/tutorial/performance/training/documentary/atmosphere/other',
        narrative_driver: '内容如何推动观看',
        hook: '开场钩子',
        conversion_or_purpose: '视频目的',
      },
      global_style: {
        visual_mode: 'live_action/stylized_live_action/anime/3d/illustration/unknown',
        color_palette: '色调',
        lighting: '光线',
        texture: '画面质感',
        mood: '氛围',
        camera_aesthetic: '镜头美学',
        reference_keywords_en: ['keyword'],
      },
      narrative_analysis: {
        synopsis: '故事或内容梗概',
        structure: {
          opening: '开端',
          development: '发展',
          turning_point: '转折',
          ending: '结尾',
        },
      },
      speaker_profile: {
        speaker: '统一说话人身份',
        voice_style: '音色、语速、情绪和停顿规则，供每个Seedance镜头重复使用',
      },
      characters_text_cards: [
        {
          id: 'char_1',
          name: '角色称呼',
          role: '剧情或内容作用',
          appearance: '稳定外观描述',
          hairstyle: '发型',
          outfit: '服装',
          emotion_base: '情绪基调',
          consistency_rules: '后续镜头必须保持的特征',
        },
      ],
      user_asset_analysis: {
        product_assets: ['从产品图提取的目标商品描述'],
        character_assets: ['从人物参考图提取的目标人物描述'],
        scene_style_assets: ['从场景/风格参考图提取的目标场景和风格描述'],
        replacement_mapping: ['原视频元素 -> 用户资产替换关系'],
      },
      scene_segments: [
        {
          id: 'S01',
          global_time_range: '0:00-0:10',
          segment_time_range: '0-10s',
          scene_name: '场景名称',
          content_scene_type: 'content；非内容尾页不得进入scene_segments',
          keep_for_replication: true,
          scene_purpose: '剧情/展示作用',
          narrative_prism: {},
          subject_prism: {},
          action_prism: {},
          scene_prism: {},
          camera_prism: {},
          constraint_prism: {},
          time_slices: [
            {
              time_range: '原视频绝对时间，例如12.4-18.1s',
              target_duration_seconds: 3,
              keyframe_times_seconds: [13.0, 15.0, 17.0],
              visual_prompt: '可直接生成画面的完整描述',
              original_product_position: '旧商品在画面中的位置、大小、朝向和遮挡关系',
              product_replacement_analysis: {
                source_product: '原视频商品可见外观，只写画面中能确认的事实',
                target_asset_mapping: '应使用哪一张用户商品图替换',
                bbox_percent: { x: 35, y: 28, width: 30, height: 45 },
                center_percent: { x: 50, y: 50 },
                scale_and_orientation: '占画比例、旋转角度、朝向和透视缩短',
                depth_and_occlusion: '前中后景层级、被手指/人物/道具遮挡的具体部位',
                human_contact: '手指、手掌、身体与商品的接触点和抓握关系',
                support_surface: '商品所在桌面、地面或承托物及接触关系',
                lighting_match: '主光方向、色温、亮度、高光和暗部',
                shadow_and_reflection: '接触阴影、投影方向、反射和环境色污染',
                focus_and_motion: '景深清晰度、运动方向和运动模糊',
                replacement_constraints: '新商品必须遵守的几何、遮挡、光影和真实性硬约束',
                confidence: 'high/medium/low，并说明不确定项',
              },
              dialogue_or_audio: '人声（语言、逐字文案、语速、情绪）｜背景音乐（原创节拍、速度、乐器、情绪，不引用具体作品）｜环境声/动作拟音',
              camera_motion: '镜头运动',
              transition: '转场',
            },
          ],
        },
      ],
      storyboard_image_prompts: [
        {
          id: 'SB01',
          source_segment: 'S01',
          layout: '单图或多宫格规则',
          prompt: '可直接交给图片模型生成分镜图的提示词',
          reference_requirements: '需要参考的角色/场景/风格',
        },
      ],
      video_generation_prompts: [
        {
          id: 'V01',
          source_segment: 'S01',
          duration_seconds: 4,
          prompt: '可直接交给视频模型的运动提示词',
          negative_prompt: '禁止项',
          continuity_notes: '与前后镜头衔接规则',
        },
      ],
      style_consistency: {
        must_keep: ['必须保留项'],
        can_change: ['允许变化项'],
        forbidden: ['禁止项'],
      },
      quality_check: {
        risks: ['可能失败点'],
        uncertain_items: ['不确定项'],
        manual_review_needed: ['需要用户确认项'],
      },
    }, null, 2),
    '',
    '【上游补充输入】',
    upstream,
  ].join('\n');
};

type VideoReplicationOutputMode = 'package' | 'storyboard' | 'video';

const stripJsonFence = (text: string) => {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced?.[1]?.trim() || trimmed;
};

export const parseVideoReplicationPackage = (text: string): Record<string, unknown> | undefined => {
  const stripped = stripJsonFence(text);
  try {
    const parsed = JSON.parse(stripped);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    const firstBrace = stripped.indexOf('{');
    const lastBrace = stripped.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const parsed = JSON.parse(stripped.slice(firstBrace, lastBrace + 1));
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
      } catch {
        return undefined;
      }
    }
    return undefined;
  }
};

const formatPromptList = (items: unknown, fallbackTitle: string) => {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items.map((item, index) => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    const record = item as Record<string, unknown>;
    const id = String(record.id || `${fallbackTitle}${index + 1}`).trim();
    const prompt = String(record.prompt || record.visual_prompt || record.motion_prompt || '').trim();
    const duration = record.duration_seconds ? `\n时长：${record.duration_seconds} 秒` : '';
    const negative = record.negative_prompt ? `\n禁止项：${record.negative_prompt}` : '';
    const continuity = record.continuity_notes ? `\n衔接规则：${record.continuity_notes}` : '';
    const reference = record.reference_requirements ? `\n参考要求：${record.reference_requirements}` : '';
    const source = record.source_segment ? `\n来源片段：${record.source_segment}` : '';
    return [`【${id}】`, source, duration, prompt, reference, negative, continuity]
      .filter(Boolean)
      .join('\n')
      .trim();
  }).filter(Boolean).join('\n\n');
};

export const extractVideoReplicationOutput = (
  text: string,
  mode: VideoReplicationOutputMode,
) => {
  const trimmed = text.trim();
  if (!trimmed || mode === 'package') return trimmed;
  const parsed = parseVideoReplicationPackage(trimmed);
  if (!parsed || typeof parsed !== 'object') return trimmed;
  if (mode === 'storyboard') {
    return formatPromptList(parsed.storyboard_image_prompts, 'SB') || trimmed;
  }
  return formatPromptList(parsed.video_generation_prompts, 'V') || trimmed;
};
