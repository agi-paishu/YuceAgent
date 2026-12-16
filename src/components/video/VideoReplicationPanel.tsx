import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiConfig, ImageOutputFormat, ImageQuality, LabelMode } from '../../types';
import {
  openFolderDialog,
  openFolderInExplorer,
  openImageFilesDialog,
  openVideoFilesDialog,
  runBackendImageBatch,
  runBackendTextGeneration,
  runBackendVideoAnalysis,
  toTauriFileUrl,
} from '../../utils/tauri-bridge';
import {
  generateMonocularDepthMap,
  MONOCULAR_DEPTH_VERSION,
} from '../../features/video-replication/monocular-depth';
import {
  buildVideoReplicationPrompt,
  normalizeVideoReplicationConfig,
} from '../../features/workflow-builder/nodes/skill/video-replication/video-replication-utils';
import {
  arkPollingDelay,
  parseArkTaskResponse,
} from './ark-seedance-task';
import {
  allowMediaPreview,
  createArkSeedanceAigcAsset,
  createArkSeedanceAigcGroup,
  createVideoReplicationProject,
  downloadGeneratedVideo,
  extractVideoReplicationFrames,
  getArkSeedanceCredentialState,
  listArkSeedanceCloudCatalog,
  listVideoReplicationProjects,
  queryArkSeedanceTask,
  saveVideoReplicationProject,
  submitArkSeedanceTask,
  uploadVideoRelayPath,
  type ArkSeedanceCloudCatalog,
  type ArkSeedanceCloudAsset,
  type ArkSeedanceCredentialState,
} from './custom-video-api';
import {
  applyRegeneratedScript,
  analysisToShots,
  buildSceneReplacementPrompt,
  buildSeedanceProjectPrompt,
  createProject,
  getSeedanceExpectedMentions,
  getSeedanceImageMentions,
  normalizeProject,
  touchProject,
  type ReplicationFrameCandidate,
  type ReplicationMode,
  type VideoReplicationProject,
  type VideoReplicationCloudReference,
  type VideoReplicationShot,
} from './video-replication';

type Props = {
  apiConfig: ApiConfig;
  textModel: string;
  imageModel: string;
  imageQuality: ImageQuality;
  imageOutputFormat: ImageOutputFormat;
  labelMode: LabelMode;
  savePath: string;
  onSavePathChange: (path: string) => void;
};

type ReplicationStepKey = 'materials' | 'analysis' | 'storyboard' | 'script' | 'video';
type StepFeedbackState = 'idle' | 'running' | 'success' | 'error';
type StepFeedback = { state: StepFeedbackState; message: string };
type StepFeedbackMap = Record<ReplicationStepKey, StepFeedback>;
type CloudTaskSnapshot = { status: string; error?: string; videoUrl?: string; checkedAt: string };

const EMPTY_STEP_FEEDBACK: StepFeedbackMap = {
  materials: { state: 'idle', message: '' },
  analysis: { state: 'idle', message: '' },
  storyboard: { state: 'idle', message: '' },
  script: { state: 'idle', message: '' },
  video: { state: 'idle', message: '' },
};

const SEEDANCE_MODELS = [
  { value: 'doubao-seedance-2-0-260128', label: 'YunDance2.0' },
  { value: 'doubao-seedance-2-0-fast-260128', label: 'YunDance2.0 Fast' },
  { value: 'doubao-seedance-2-0-mini-260615', label: 'YunDance2.0 Mini' },
];

const DEFAULT_REPLICATION_TEXT_MODEL = '文字模型-全能-G3.5';
const DEFAULT_REPLICATION_IMAGE_MODEL = '图片-全能模型-V3-PRO';

const TEMP_ASSET_GROUP_NAME = '视频生成临时素材';
const TEMP_ASSET_GROUP_MARKER = 'guang:seedance-temporary-references:v1';
const shortHash = (value: string) => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0).toString(36);
};
const temporaryAssetName = (projectId: string, kind: 'product' | 'storyboard', index: number, sourceUrl: string) => (
  `gh-tmp-${projectId.slice(-20)}-${kind}-${index + 1}-${shortHash(sourceUrl)}`.slice(0, 64)
);

const joinPath = (root: string, child: string) => `${root.replace(/[\\/]+$/, '')}/${child}`;
const parentDirectory = (filePath: string, fallback: string) => {
  const normalized = filePath.trim().replace(/[\\/]+$/, '');
  const separatorIndex = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
  return separatorIndex > 0 ? normalized.slice(0, separatorIndex) : fallback;
};
const finalVideoDirectory = (project: VideoReplicationProject) => (
  project.finalVideoPath
    ? parentDirectory(project.finalVideoPath, joinPath(project.projectRoot, 'final'))
    : joinPath(project.projectRoot, 'final')
);
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
const imageGenerationErrorText = (error: unknown, model: string) => {
  const message = errorText(error);
  if (/invalid json/i.test(message) && /<!doctype|<html/i.test(message)) {
    return `图片模型“${model}”的 API 端点返回了网站管理页，不是图片生成 JSON。请在模型配置中检查图片模型的独立站点和 Key。`;
  }
  return message;
};
const videoGenerationErrorText = (message: string) => /output audio may be related to copyright restrictions|audio[^\n]{0,80}copyright/i.test(message)
  ? '供应商拒绝了本次声音生成：检测到背景音乐或音色可能涉及版权。可关闭顶部“背景声音”或修改声音描述后重新提交；人声、旁白和解说仍会保留。'
  : message;
const sleep = (milliseconds: number) => new Promise(resolve => window.setTimeout(resolve, milliseconds));
const parseModelOptions = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);

const ensureSpatialDepthMaps = async (
  shots: VideoReplicationShot[],
  projectRoot: string,
  onProgress: (message: string) => void,
) => {
  const prepared: VideoReplicationShot[] = [];
  for (let index = 0; index < shots.length; index += 1) {
    const shot = shots[index];
    const selectedFrame = shot.frameCandidates.find(item => item.filePath === shot.selectedFramePath)
      || shot.frameCandidates.find(item => item.selected)
      || shot.frameCandidates[0];
    if (!selectedFrame) {
      prepared.push(shot);
      continue;
    }
    if (selectedFrame.depthMapPath && selectedFrame.depthModel === MONOCULAR_DEPTH_VERSION) {
      prepared.push(shot);
      continue;
    }
    const targetPath = joinPath(projectRoot, `frames/${shot.id}-spatial-depth.png`);
    const result = await generateMonocularDepthMap({
      sourcePath: selectedFrame.filePath,
      targetPath,
      onProgress: message => onProgress(`镜头${shot.index}（${index + 1}/${shots.length}）：${message}`),
    });
    prepared.push({
      ...shot,
      frameCandidates: shot.frameCandidates.map(frame => frame.id === selectedFrame.id ? {
        ...frame,
        depthMapPath: result.filePath,
        depthModel: result.model,
      } : frame),
    });
  }
  return prepared;
};
const aspectClass = (ratio: string) => ({
  '16:9': 'aspect-video',
  '1:1': 'aspect-square',
  '4:3': 'aspect-[4/3]',
  '3:4': 'aspect-[3/4]',
}[ratio] || 'aspect-[9/16]');
const buildAdaptedScriptPrompt = (project: VideoReplicationProject) => [
  '你是一名电商短视频复刻导演。请根据已经生成的商品替换分镜图、原视频拆解和用户产品图，重新生成最终视频脚本。',
  `目标产品名称：${project.productName}。产品图片是外观唯一真实来源，不得改变颜色、版型、Logo、包装、材质和结构。`,
  `最终视频总时长必须为${project.targetDurationSeconds}秒；场景数量保持当前${project.shots.length}个且不得超过6个。`,
  `最终画幅为${project.aspectRatio}，分镜图为${project.imageResolution}，视频输出为${project.videoResolution}。`,
  `YunDance实际图片顺序固定为：先放${project.productImagePaths.length}张商品图，再放${project.cloudReferences.length}张云端人物图，最后放${project.shots.filter(shot => shot.enabled).length}张启用分镜图，总数不得超过9张。`,
  `商品真实性参考固定写为：${project.productImagePaths.map((_, index) => `@图片${index + 1}`).join('、')}。每个镜头必须再写出自己的分镜图@编号，且编号必须与下方映射完全一致。`,
  project.cloudReferences.length
    ? `云端人物参考：${project.cloudReferences.map((item, index) => `@图片${project.productImagePaths.length + index + 1}（${item.groupType === 'LivenessFace' ? '已授权真人' : '虚拟人'}：${item.name}）`).join('、')}；全片必须保持所选人物身份一致。`
    : '没有额外云端人物参考。',
  '参考原片的核心动作路径、运镜、节奏和转场；人物性别、主体核心位置、构图、机位、透视、景深层次和主光方向不得改变。脸部、发型和动作可自然微调；背景仅继承场景类别、空间层次和氛围，每个镜头都要重新设计可见背景元素，禁止像素级临摹原背景。只围绕目标产品重新组织画面运动、口播和连续性。',
  '清除分镜中的字幕、大字报、水印、角标、贴纸、界面文字和无关Logo；必须准确保留目标产品自身的Logo、包装文字和必要标识。',
  '所有title、visual、dialogue_or_audio、scene_image_prompt、video_prompt、continuity_notes必须使用简体中文，不得输出英文提示词。',
  `声音方案：必须保留原片适合新视频的人声、对白、旁白或解说，写明语言、实际文案、语速、情绪和停顿。${project.backgroundAudioEnabled !== false ? '背景声音已开启：根据原视频理解生成原创背景旋律特征、环境声和动作拟音；背景音乐只能描述节拍、速度、乐器、强弱与情绪，禁止引用作品名、歌词、具体歌曲或可识别旋律。' : '背景声音已关闭：禁止背景音乐、旋律和环境氛围声，只保留人声及必要动作拟音。'}禁止模仿特定歌手、配音演员、公众人物或受保护角色音色。`,
  '每个video_prompt是完整视频时间线中的一个场景段落，必须包含对应分镜图序号、镜头时长、首帧主体与商品、人物动作、商品运动、人物与商品交互、运镜、光线、节奏、口播/环境声、转场、连续性和禁止项；这些段落稍后会按顺序合成一条YunDance完整视频提示词，禁止写“同上”“参考前文”等省略表达。',
  '每个镜头必须引用原source_shot_id，并给出对应图片序号；target_duration_seconds总和必须等于目标总时长。',
  '只输出严格JSON：{"adapted_script":{"shots":[{"source_shot_id":"...","title":"...","target_duration_seconds":3,"visual":"...","camera":"...","dialogue_or_audio":"...","transition":"...","scene_image_prompt":"...","video_prompt":"...","continuity_notes":"..."}]}}',
  '已确认分镜与图片映射：',
  JSON.stringify(project.shots.filter(shot => shot.enabled).map(shot => ({
    source_shot_id: shot.id,
    seedance_storyboard_mention: getSeedanceImageMentions(project, shot.id).storyboardMention,
    seedance_product_mentions: getSeedanceImageMentions(project, shot.id).productMentions,
    seedance_cloud_person_mentions: getSeedanceImageMentions(project, shot.id).cloudMentions,
    source_time_range: `${shot.startSeconds}-${shot.endSeconds}s`,
    target_duration_seconds: shot.targetDurationSeconds,
    scene: shot.scene,
    original_visual: shot.visual,
    product_replacement: shot.productReplacementSpec,
    storyboard_image_prompt: shot.replacementPrompt,
    current_video_prompt: shot.videoPrompt,
    selected_product: project.productName,
    current_dialogue: shot.transcript,
    camera: shot.camera,
    transition: shot.transition,
  }))),
].join('\n');

export default function VideoReplicationPanel({
  apiConfig,
  textModel,
  imageModel,
  imageQuality,
  imageOutputFormat,
  labelMode,
  savePath,
  onSavePathChange,
}: Props) {
  const [sourcePath, setSourcePath] = useState('');
  const [productPaths, setProductPaths] = useState<string[]>([]);
  const [productName, setProductName] = useState('');
  const [draftTargetDuration, setDraftTargetDuration] = useState(15);
  const [draftAspectRatio, setDraftAspectRatio] = useState('9:16');
  const [draftVideoResolution, setDraftVideoResolution] = useState('720p');
  const [draftImageResolution, setDraftImageResolution] = useState('2K');
  const [draftTextModel, setDraftTextModel] = useState(DEFAULT_REPLICATION_TEXT_MODEL);
  const [draftImageModel, setDraftImageModel] = useState(DEFAULT_REPLICATION_IMAGE_MODEL);
  const [draftSeedanceModel, setDraftSeedanceModel] = useState(SEEDANCE_MODELS[1].value);
  const [draftBackgroundAudioEnabled, setDraftBackgroundAudioEnabled] = useState(true);
  const [draftReplicationMode, setDraftReplicationMode] = useState<ReplicationMode>('semantic');
  const [draftTrimStartSeconds, setDraftTrimStartSeconds] = useState(0);
  const [draftTrimEndSeconds, setDraftTrimEndSeconds] = useState(4);
  const [project, setProject] = useState<VideoReplicationProject | null>(null);
  const [history, setHistory] = useState<VideoReplicationProject[]>([]);
  const [previewUrls, setPreviewUrls] = useState<Record<string, string>>({});
  const [videoUrls, setVideoUrls] = useState<Record<string, string>>({});
  const [videoPreviewErrors, setVideoPreviewErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [activeImageGenerationIds, setActiveImageGenerationIds] = useState<string[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [videoHistoryOpen, setVideoHistoryOpen] = useState(false);
  const [cloudTasksOpen, setCloudTasksOpen] = useState(false);
  const [cloudTaskSnapshots, setCloudTaskSnapshots] = useState<Record<string, CloudTaskSnapshot>>({});
  const [cloudTasksRefreshing, setCloudTasksRefreshing] = useState(false);
  const [stepFeedback, setStepFeedback] = useState<StepFeedbackMap>(EMPTY_STEP_FEEDBACK);
  const [cloudPickerOpen, setCloudPickerOpen] = useState(false);
  const [cloudCatalog, setCloudCatalog] = useState<ArkSeedanceCloudCatalog | null>(null);
  const [cloudCatalogBusy, setCloudCatalogBusy] = useState(false);
  const [cloudCatalogError, setCloudCatalogError] = useState('');
  const [cloudCatalogNotice, setCloudCatalogNotice] = useState('');
  const [cloudGroupType, setCloudGroupType] = useState<'LivenessFace' | 'AIGC'>('AIGC');
  const [cloudCredentialFingerprint, setCloudCredentialFingerprint] = useState('');
  const projectRef = useRef<VideoReplicationProject | null>(null);
  const projectSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const autoPrepareSignatureRef = useRef('');
  const queueRunningRef = useRef(false);
  const queueCanceledRef = useRef(false);
  const videoStartRunningRef = useRef(false);
  const imageGenerationIdsRef = useRef(new Set<string>());
  const storyboardGenerationRunningRef = useRef(false);
  const scriptGenerationRunningRef = useRef(false);
  const topAnchorRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const finalResultRef = useRef<HTMLElement>(null);
  const lastAutoScrolledResultRef = useRef('');
  const depthMigrationKeyRef = useRef('');
  const textModelOptions = useMemo(() => Array.from(new Set([
    DEFAULT_REPLICATION_TEXT_MODEL,
    ...parseModelOptions(apiConfig.textModel),
    textModel,
    draftTextModel,
    project?.textModel || '',
  ].filter(Boolean))), [apiConfig.textModel, draftTextModel, project?.textModel, textModel]);
  const imageModelOptions = useMemo(() => Array.from(new Set([
    DEFAULT_REPLICATION_IMAGE_MODEL,
    ...parseModelOptions(apiConfig.imageModel),
    imageModel,
    draftImageModel,
    project?.imageModel || '',
  ].filter(Boolean))), [apiConfig.imageModel, draftImageModel, imageModel, project?.imageModel]);

  const updateStepFeedback = useCallback((step: ReplicationStepKey, state: StepFeedbackState, message: string) => {
    setStepFeedback(current => ({ ...current, [step]: { state, message } }));
  }, []);

  const refreshHistory = useCallback(async () => {
    if (!savePath.trim()) {
      setHistory([]);
      return;
    }
    try {
      const values = await listVideoReplicationProjects(savePath);
      setHistory(values.map(normalizeProject).filter((item): item is VideoReplicationProject => Boolean(item)));
    } catch {
      setHistory([]);
    }
  }, [savePath]);

  const refreshCloudTasks = useCallback(async () => {
    const tasks = history.filter(item => Boolean(item.finalArkTaskId));
    if (!tasks.length || cloudTasksRefreshing) return;
    setCloudTasksRefreshing(true);
    try {
      for (const item of tasks) {
        const taskId = item.finalArkTaskId as string;
        try {
          const parsed = parseArkTaskResponse(await queryArkSeedanceTask(taskId));
          setCloudTaskSnapshots(current => ({
            ...current,
            [taskId]: {
              status: parsed.status || item.finalArkStatus || 'unknown',
              error: parsed.error,
              videoUrl: parsed.videoUrl,
              checkedAt: new Date().toISOString(),
            },
          }));
        } catch (error) {
          setCloudTaskSnapshots(current => ({
            ...current,
            [taskId]: {
              status: item.finalArkStatus || 'query_failed',
              error: `状态查询失败：${errorText(error)}`,
              checkedAt: new Date().toISOString(),
            },
          }));
        }
      }
    } finally {
      setCloudTasksRefreshing(false);
    }
  }, [cloudTasksRefreshing, history]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshHistory(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshHistory]);

  const commitProject = useCallback(async (next: VideoReplicationProject) => {
    const touched = touchProject(next);
    projectRef.current = touched;
    setProject(touched);
    const saveTask = projectSaveChainRef.current
      .catch(() => undefined)
      .then(() => saveVideoReplicationProject(touched.projectRoot, touched));
    projectSaveChainRef.current = saveTask;
    await saveTask;
    setHistory(current => [touched, ...current.filter(item => item.id !== touched.id)].slice(0, 50));
    return touched;
  }, []);

  const commitProjectMutation = useCallback(async (producer: (current: VideoReplicationProject) => VideoReplicationProject) => {
    const current = projectRef.current;
    if (!current) throw new Error('视频复刻项目不存在');
    return commitProject(producer(current));
  }, [commitProject]);

  const patchLocal = useCallback((producer: (current: VideoReplicationProject) => VideoReplicationProject) => {
    const current = projectRef.current;
    if (!current) return;
    const next = producer(current);
    projectRef.current = next;
    setProject(next);
  }, []);

  const persistLocal = useCallback(async () => {
    if (projectRef.current) await commitProject(projectRef.current);
  }, [commitProject]);

  const openCloudPicker = async (requestedType: 'LivenessFace' | 'AIGC' = cloudGroupType) => {
    setCloudGroupType(requestedType);
    setCloudPickerOpen(true);
    setCloudCatalogError('');
    setCloudCatalogNotice('');
    setCloudCatalogBusy(true);
    try {
      const credential = await getArkSeedanceCredentialState();
      if (!credential.assetConfigured) throw new Error('请先在模型配置的视频生成页配置Access Key ID、Secret Access Key和ProjectName');
      setCloudCredentialFingerprint(credential.assetKeyFingerprint);
      const loaded = await listArkSeedanceCloudCatalog(requestedType);
      setCloudCatalog(current => ({
        projectName: loaded.projectName,
        groups: [...(current?.groups.filter(group => group.groupType !== requestedType) || []), ...loaded.groups],
        assets: [...(current?.assets.filter(asset => asset.groupType !== requestedType) || []), ...loaded.assets],
      }));
    } catch (error) {
      setCloudCatalogError(errorText(error));
    } finally {
      setCloudCatalogBusy(false);
    }
  };

  const createCloudPersonGroup = async (name: string) => {
    const normalizedName = name.trim();
    if (!normalizedName || cloudCatalogBusy) return;
    setCloudCatalogBusy(true);
    setCloudCatalogError('');
    setCloudCatalogNotice('正在创建虚拟人分类…');
    try {
      await createArkSeedanceAigcGroup({ name: normalizedName });
      const loaded = await listArkSeedanceCloudCatalog('AIGC');
      setCloudCatalog(current => ({
        projectName: loaded.projectName,
        groups: [...(current?.groups.filter(group => group.groupType !== 'AIGC') || []), ...loaded.groups],
        assets: [...(current?.assets.filter(asset => asset.groupType !== 'AIGC') || []), ...loaded.assets],
      }));
      setCloudCatalogNotice(`虚拟人分类“${normalizedName}”已创建`);
    } catch (error) {
      setCloudCatalogNotice('');
      setCloudCatalogError(errorText(error));
    } finally {
      setCloudCatalogBusy(false);
    }
  };

  const uploadCloudPersonImages = async (groupId: string) => {
    if (cloudCatalogBusy) return;
    const paths = await openImageFilesDialog();
    if (!paths.length) return;
    setCloudCatalogBusy(true);
    setCloudCatalogError('');
    setCloudCatalogNotice(`准备上传${paths.length}张图片…`);
    try {
      for (let index = 0; index < paths.length; index += 1) {
        const path = paths[index];
        const fileName = path.split(/[\\/]/).pop() || `YunDance素材-${Date.now()}-${index + 1}`;
        const name = Array.from(fileName.replace(/\.[^.]+$/, '')).slice(0, 64).join('');
        setCloudCatalogNotice(`正在上传第${index + 1}/${paths.length}张图片到OSS并验证…`);
        const uploaded = await uploadVideoRelayPath(path);
        if (!uploaded.verified || !uploaded.url.startsWith('https://')) {
          throw new Error(`第${index + 1}张图片OSS回读验证失败，未提交云端素材`);
        }
        const uploadedType = uploaded.fileType.trim().toLowerCase().replace(/^\./, '');
        const supportedImageTypes = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'heic', 'heif']);
        if (uploadedType && !uploadedType.startsWith('image/') && !supportedImageTypes.has(uploadedType)) {
          throw new Error(`第${index + 1}个文件不是受支持的图片`);
        }
        setCloudCatalogNotice(`第${index + 1}/${paths.length}张图片正在提交YunDance云端预处理…`);
        await createArkSeedanceAigcAsset({ groupId, url: uploaded.url, name });
      }
      const loaded = await listArkSeedanceCloudCatalog('AIGC');
      setCloudCatalog(current => ({
        projectName: loaded.projectName,
        groups: [...(current?.groups.filter(group => group.groupType !== 'AIGC') || []), ...loaded.groups],
        assets: [...(current?.assets.filter(asset => asset.groupType !== 'AIGC') || []), ...loaded.assets],
      }));
      setCloudCatalogNotice(`${paths.length}张图片已提交，处理中素材可稍后刷新查看状态`);
    } catch (error) {
      setCloudCatalogNotice('');
      setCloudCatalogError(errorText(error));
    } finally {
      setCloudCatalogBusy(false);
    }
  };

  const selectCloudReference = async (asset: ArkSeedanceCloudAsset) => {
    const current = projectRef.current;
    if (!current) {
      setCloudCatalogError('请先导入视频和商品图，创建复刻项目');
      return;
    }
    if (current.finalArkTaskId) {
      setCloudCatalogError('完整视频任务已经提交，不能修改参考素材');
      return;
    }
    if (asset.status !== 'Active' || asset.assetType !== 'Image') {
      setCloudCatalogError('视频复刻当前只允许选择状态为Active的云端图片素材');
      return;
    }
    if (current.cloudReferences.some(item => item.id === asset.id)) return;
    if (current.cloudReferences.length >= 3) {
      setCloudCatalogError('同一个人物最多选择3张图片，请保留正面、全身或侧面等最有价值的参考');
      return;
    }
    const selectedPersonGroup = current.cloudReferences[0]?.groupId;
    if (selectedPersonGroup && selectedPersonGroup !== asset.groupId) {
      setCloudCatalogError('一个复刻项目只能选择同一个人物分类中的素材；请先移除当前人物素材再切换人物');
      return;
    }
    const referenceCount = current.productImagePaths.slice(0, 3).length
      + current.cloudReferences.length
      + current.shots.filter(shot => shot.enabled).slice(0, 6).length;
    if (referenceCount >= 9) {
      setCloudCatalogError('YunDance最多使用9张图片；请减少商品图、云端人物图或启用分镜数量');
      return;
    }
    const reference: VideoReplicationCloudReference = {
      id: asset.id,
      name: asset.name || asset.id,
      groupId: asset.groupId,
      groupType: asset.groupType,
      assetType: asset.assetType,
      previewUrl: asset.previewUrl,
      assetKeyFingerprint: cloudCredentialFingerprint,
      projectName: cloudCatalog?.projectName,
    };
    await commitProject({
      ...current,
      cloudReferences: [...current.cloudReferences, reference],
      scriptGeneratedAt: undefined,
    });
    setNotice(`已加入${asset.groupType === 'LivenessFace' ? '真人授权' : '虚拟人'}素材：${reference.name}`);
  };

  const removeCloudReference = async (assetId: string) => {
    const current = projectRef.current;
    if (!current || current.finalArkTaskId) return;
    await commitProject({
      ...current,
      cloudReferences: current.cloudReferences.filter(item => item.id !== assetId),
      scriptGeneratedAt: undefined,
    });
  };

  const changeAnalysisModel = async (field: 'textModel' | 'imageModel', value: string) => {
    if (!value) return;
    const current = projectRef.current;
    if (!current) {
      if (field === 'textModel') setDraftTextModel(value);
      else setDraftImageModel(value);
      return;
    }
    try {
      await commitProject({ ...current, [field]: value });
      setNotice(field === 'textModel' ? '视频拆解文字模型已更新' : '场景图图片模型已更新');
    } catch (error) {
      setFailure(`模型选择保存失败：${errorText(error)}`);
    }
  };

  const changeReplicationMode = async (value: ReplicationMode) => {
    const current = projectRef.current;
    if (!current) {
      setDraftReplicationMode(value);
      return;
    }
    if (current.finalArkTaskId) {
      setFailure('完整视频任务已经提交，不能切换复刻模式；请重置后创建新项目');
      return;
    }
    if (activeImageGenerationIds.length) {
      setFailure('分镜图正在生成，请完成后再切换复刻模式');
      return;
    }
    setBusy(value === 'structure' ? '正在生成单目空间深度图…' : '正在切换语义复刻模式…');
    setFailure('');
    try {
      const shots = value === 'structure'
        ? await ensureSpatialDepthMaps(current.shots, current.projectRoot, setBusy)
        : current.shots;
      await commitProject({
        ...current,
        replicationMode: value,
        scriptGeneratedAt: undefined,
        finalSeedancePrompt: undefined,
        shots: shots.map(shot => ({
          ...shot,
          sceneImagePath: undefined,
          sceneImageRelayUrl: undefined,
          sceneImageAssetId: undefined,
          sceneImageAssetStatus: undefined,
          sceneImageApproved: false,
          status: shot.selectedFramePath ? 'frame_ready' as const : shot.status,
          error: undefined,
        })),
      });
      setNotice(value === 'structure'
        ? '已切换结构复刻：分镜生成将使用单目空间深度图，场景颜色和材质由语义重新生成'
        : '已切换语义复刻：分镜生成将使用原关键帧作为语义与构图参考');
    } catch (error) {
      setFailure(`复刻模式切换失败：${errorText(error)}`);
    } finally {
      setBusy('');
    }
  };

  const changeSeedanceModel = async (value: string) => {
    if (!value) return;
    const current = projectRef.current;
    if (!current) {
      setDraftSeedanceModel(value);
      return;
    }
    if (current.finalArkTaskId || current.shots.some(shot => shot.arkTaskId)) {
      setFailure('已有YunDance任务，不能中途切换视频模型；请重置后创建新项目');
      return;
    }
    await commitProject({ ...current, seedanceModel: value });
    setNotice(`YunDance已切换为 ${SEEDANCE_MODELS.find(model => model.value === value)?.label || '自定义模型'}`);
  };

  const changeBackgroundAudio = async (enabled: boolean) => {
    const current = projectRef.current;
    if (!current) {
      setDraftBackgroundAudioEnabled(enabled);
      return;
    }
    const terminalTask = ['failed', 'cancelled', 'expired'].includes((current.finalArkStatus || '').toLowerCase());
    if (current.finalArkTaskId && !terminalTask) {
      setFailure('完整视频任务已经提交，不能中途修改声音设置；请重新生成项目');
      return;
    }
    await commitProject({
      ...current,
      backgroundAudioEnabled: enabled,
      finalSeedancePrompt: undefined,
      finalArkTaskId: terminalTask ? undefined : current.finalArkTaskId,
      finalArkStatus: terminalTask ? undefined : current.finalArkStatus,
      finalGenerationAttempt: terminalTask ? (current.finalGenerationAttempt || 1) + 1 : current.finalGenerationAttempt,
      finalVideoPath: undefined,
      finalVideoUrl: undefined,
      error: terminalTask ? undefined : current.error,
    });
    setNotice(enabled ? '背景声音已开启：将生成原创背景旋律与环境声' : '背景声音已关闭：仍保留脚本中的人声、旁白和解说');
  };

  const changeTargetDuration = async (value: number) => {
    if (![5, 10, 15].includes(value)) return;
    const current = projectRef.current;
    if (!current) {
      setDraftTargetDuration(value);
      return;
    }
    if (current.shots.length) {
      setFailure('视频已经拆解；如需修改目标时长，请新建复刻项目后重新解析');
      return;
    }
    await commitProject({ ...current, targetDurationSeconds: value });
  };

  const changeOutputSetting = async (field: 'aspectRatio' | 'videoResolution' | 'imageResolution', value: string) => {
    const current = projectRef.current;
    if (!current) {
      if (field === 'aspectRatio') setDraftAspectRatio(value);
      if (field === 'videoResolution') setDraftVideoResolution(value);
      if (field === 'imageResolution') setDraftImageResolution(value);
      return;
    }
    if (current.finalArkTaskId) {
      setFailure('完整视频任务已经提交，不能中途修改输出规格');
      return;
    }
    const invalidatesStoryboard = field === 'aspectRatio' || field === 'imageResolution';
    const next = {
      ...current,
      [field]: value,
      scriptGeneratedAt: invalidatesStoryboard ? undefined : current.scriptGeneratedAt,
      finalVideoPath: undefined,
      finalVideoUrl: undefined,
      finalArkTaskId: undefined,
      finalArkStatus: undefined,
      stage: invalidatesStoryboard && current.shots.length
        ? 'frame_review' as const
        : current.finalVideoPath
          ? 'video_generating' as const
          : current.stage,
      shots: invalidatesStoryboard ? current.shots.map(shot => ({
        ...shot,
        sceneImagePath: undefined,
        sceneImageRelayUrl: undefined,
        sceneImageAssetId: undefined,
        sceneImageAssetStatus: undefined,
        sceneImageApproved: false,
        arkTaskId: undefined,
        arkStatus: undefined,
        videoUrl: undefined,
        localVideoPath: undefined,
        status: shot.selectedFramePath ? 'frame_ready' as const : shot.status,
      })) : current.shots,
    };
    await commitProject(next);
    setNotice(invalidatesStoryboard && current.shots.length ? '输出规格已更新，旧分镜图已失效，请重新生成' : '输出规格已更新');
  };

  useEffect(() => {
    const paths = new Set<string>();
    productPaths.forEach(path => paths.add(path));
    project?.productImagePaths.forEach(path => paths.add(path));
    project?.shots.forEach(shot => {
      shot.frameCandidates.forEach(frame => {
        paths.add(frame.filePath);
        if (frame.depthMapPath) paths.add(frame.depthMapPath);
      });
      if (shot.sceneImagePath) paths.add(shot.sceneImagePath);
    });
    let active = true;
    void Promise.all(Array.from(paths).filter(path => !previewUrls[path]).map(async path => {
      try { return [path, await toTauriFileUrl(path)] as const; } catch { return null; }
    })).then(items => {
      if (!active) return;
      const additions = Object.fromEntries(items.filter((item): item is readonly [string, string] => Boolean(item)));
      if (Object.keys(additions).length) setPreviewUrls(current => ({ ...current, ...additions }));
    });
    return () => { active = false; };
  }, [productPaths, project, previewUrls]);

  useEffect(() => {
    const current = projectRef.current;
    if (!current || current.replicationMode !== 'structure' || current.finalArkTaskId || busy || activeImageGenerationIds.length) return;
    const requiresDepth = current.shots.some(shot => {
      const frame = shot.frameCandidates.find(item => item.filePath === shot.selectedFramePath)
        || shot.frameCandidates.find(item => item.selected)
        || shot.frameCandidates[0];
      return frame && (!frame.depthMapPath || frame.depthModel !== MONOCULAR_DEPTH_VERSION);
    });
    if (!requiresDepth) return;
    const migrationKey = `${current.id}:${MONOCULAR_DEPTH_VERSION}`;
    if (depthMigrationKeyRef.current === migrationKey) return;
    depthMigrationKeyRef.current = migrationKey;
    setBusy('正在把旧灰度参考图升级为空间深度图…');
    setFailure('');
    void ensureSpatialDepthMaps(current.shots, current.projectRoot, setBusy)
      .then(shots => commitProject({
        ...current,
        scriptGeneratedAt: undefined,
        finalSeedancePrompt: undefined,
        shots: shots.map(shot => ({
          ...shot,
          sceneImagePath: undefined,
          sceneImageRelayUrl: undefined,
          sceneImageAssetId: undefined,
          sceneImageAssetStatus: undefined,
          sceneImageApproved: false,
          status: shot.selectedFramePath ? 'frame_ready' as const : shot.status,
          error: undefined,
        })),
      }))
      .then(() => setNotice('旧灰度参考图已替换为单目空间深度图，请重新生成分镜图'))
      .catch(error => setFailure(`空间深度图升级失败：${errorText(error)}。可切换到语义复刻后重试。`))
      .finally(() => setBusy(''));
  }, [activeImageGenerationIds.length, busy, commitProject, project]);

  useEffect(() => {
    const historyVideoPaths = videoHistoryOpen || cloudTasksOpen ? history.map(item => item.finalVideoPath).filter((value): value is string => Boolean(value)) : [];
    const mediaPaths = [sourcePath, project?.sourceVideoPath, project?.finalVideoPath, ...historyVideoPaths, ...(project?.shots.map(shot => shot.localVideoPath) || [])].filter((value): value is string => Boolean(value));
    let active = true;
    void import('@tauri-apps/api/core').then(async ({ convertFileSrc }) => {
      const results = await Promise.all(mediaPaths.map(async path => {
        try {
          const authorizedPath = await allowMediaPreview(path);
          return { path, url: convertFileSrc(authorizedPath), error: '' };
        } catch (error) {
          return { path, url: '', error: errorText(error) };
        }
      }));
      if (!active) return;
      const nextUrls = Object.fromEntries(results.filter(item => item.url).map(item => [item.path, item.url]));
      const nextErrors = Object.fromEntries(results.filter(item => item.error).map(item => [item.path, item.error]));
      if (Object.keys(nextUrls).length) setVideoUrls(current => ({ ...current, ...nextUrls }));
      setVideoPreviewErrors(nextErrors);
    });
    return () => { active = false; };
  }, [cloudTasksOpen, history, project, sourcePath, videoHistoryOpen]);

  useEffect(() => {
    const resultKey = project?.finalVideoPath || project?.finalVideoUrl || '';
    if (!resultKey || lastAutoScrolledResultRef.current === resultKey) return;
    lastAutoScrolledResultRef.current = resultKey;
    const timer = window.setTimeout(() => finalResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    return () => window.clearTimeout(timer);
  }, [project?.finalVideoPath, project?.finalVideoUrl]);

  const chooseSavePath = async () => {
    const selected = await openFolderDialog();
    if (selected) onSavePathChange(selected);
  };

  const moveCurrentProjectToDraft = (nextSourcePath: string, nextProductPaths: string[]) => {
    const current = projectRef.current;
    if (current) {
      setProductName(current.productName);
      setDraftTargetDuration(current.targetDurationSeconds);
      setDraftAspectRatio(current.aspectRatio);
      setDraftVideoResolution(current.videoResolution);
      setDraftImageResolution(current.imageResolution);
      setDraftTextModel(current.textModel);
      setDraftImageModel(current.imageModel);
      setDraftSeedanceModel(current.seedanceModel);
      setDraftBackgroundAudioEnabled(current.backgroundAudioEnabled !== false);
      setDraftReplicationMode(current.replicationMode);
      setDraftTrimStartSeconds(current.trimStartSeconds || 0);
      setDraftTrimEndSeconds(current.trimEndSeconds || 0);
    }
    queueCanceledRef.current = true;
    projectRef.current = null;
    autoPrepareSignatureRef.current = '';
    setProject(null);
    setSourcePath(nextSourcePath);
    setProductPaths(nextProductPaths);
    setFailure('');
  };

  const changeTrimSetting = (field: 'start' | 'end', rawValue: number) => {
    const value = Number.isFinite(rawValue) ? Math.max(0, Math.min(59.5, Math.round(rawValue * 10) / 10)) : 0;
    const current = projectRef.current;
    if (current?.finalArkTaskId) {
      setFailure('完整视频任务已经提交，不能修改分析裁剪范围；请重置后创建新项目');
      return;
    }
    if (current) moveCurrentProjectToDraft(current.sourceVideoPath, current.productImagePaths);
    if (field === 'start') setDraftTrimStartSeconds(value);
    else setDraftTrimEndSeconds(value);
    setNotice(`已设置裁剪${field === 'start' ? '开头' : '结尾'}${value}秒，将创建新的拆解项目并上传真实裁剪视频`);
  };

  const chooseSourceVideo = async () => {
    const selected = (await openVideoFilesDialog())[0];
    if (!selected) return;
    const current = projectRef.current;
    if (current) moveCurrentProjectToDraft(selected, current.productImagePaths);
    else setSourcePath(selected);
    setNotice('已选择本地视频，将使用本地文件预览并重新准备拆解项目');
  };

  const addProductImages = async () => {
    const selected = await openImageFilesDialog();
    if (!selected.length) return;
    const current = projectRef.current;
    const existing = current?.productImagePaths || productPaths;
    const combined = Array.from(new Set([...existing, ...selected]));
    if (combined.length > 3) setNotice('产品图最多3张，已保留前3张');
    const next = combined.slice(0, 3);
    if (current) moveCurrentProjectToDraft(current.sourceVideoPath, next);
    else setProductPaths(next);
  };

  const removeProductImage = (path: string) => {
    const current = projectRef.current;
    const existing = current?.productImagePaths || productPaths;
    const next = existing.filter(item => item !== path);
    if (current) moveCurrentProjectToDraft(current.sourceVideoPath, next);
    else setProductPaths(next);
    setNotice('产品图已移除；当前项目会按剩余素材重新准备');
  };

  const createNewProject = useCallback(async () => {
    if (projectRef.current) return;
    if (!savePath.trim() || !sourcePath || !productName.trim() || !productPaths.length) {
      const message = '请选择保存目录、原视频，填写产品名称并上传至少一张商品图';
      setFailure(message);
      updateStepFeedback('materials', 'error', message);
      return;
    }
    if (productPaths.length > 3) {
      setFailure('产品图最多3张');
      updateStepFeedback('materials', 'error', '产品图最多3张');
      return;
    }
    setBusy('正在创建项目并自动上传原视频和产品图到OSS…');
    setFailure('');
    updateStepFeedback('materials', 'running', '正在创建项目，并上传原视频和商品图到OSS…');
    try {
      const created = await createVideoReplicationProject({
        outputDir: savePath,
        sourceVideoPath: sourcePath,
        productImagePaths: productPaths,
        trimStartSeconds: draftTrimStartSeconds,
        trimEndSeconds: draftTrimEndSeconds,
      });
      let next = createProject({
        id: created.projectId,
        projectRoot: created.projectRoot,
        outputDir: savePath,
        sourceVideoPath: created.sourceVideoPath,
        relaySourcePath: created.relaySourcePath,
        productImagePaths: created.productImagePaths,
        productName: productName.trim(),
        durationSeconds: created.durationSeconds,
        analysisDurationSeconds: created.analysisDurationSeconds,
        trimStartSeconds: draftTrimStartSeconds,
        trimEndSeconds: draftTrimEndSeconds,
        targetDurationSeconds: draftTargetDuration,
        aspectRatio: draftAspectRatio,
        videoResolution: draftVideoResolution,
        imageResolution: draftImageResolution,
        textModel: draftTextModel || textModel,
        imageModel: draftImageModel || imageModel,
        seedanceModel: draftSeedanceModel,
        backgroundAudioEnabled: draftBackgroundAudioEnabled,
        replicationMode: draftReplicationMode,
      });
      await commitProject(next);
      try {
        const uploadedVideo = await uploadVideoRelayPath(created.relaySourcePath, 'video/mp4');
        const productRelayUrls: string[] = [];
        for (const path of created.productImagePaths) {
          const uploadedProduct = await uploadVideoRelayPath(path);
          productRelayUrls.push(uploadedProduct.url);
        }
        next = { ...next, sourceRelayUrl: uploadedVideo.url, productRelayUrls, error: undefined };
        await commitProject(next);
        setNotice('原视频和产品图已自动上传OSS并通过公网回读，可以开始解析');
        updateStepFeedback('materials', 'success', '');
      } catch (error) {
        next = { ...next, error: `OSS中转失败：${errorText(error)}` };
        await commitProject(next);
        setFailure(next.error || 'OSS中转失败');
        updateStepFeedback('materials', 'error', next.error || 'OSS中转失败');
      }
    } catch (error) {
      setFailure(errorText(error));
      updateStepFeedback('materials', 'error', errorText(error));
    } finally {
      setBusy('');
    }
  }, [commitProject, draftAspectRatio, draftBackgroundAudioEnabled, draftImageModel, draftImageResolution, draftReplicationMode, draftSeedanceModel, draftTargetDuration, draftTextModel, draftTrimEndSeconds, draftTrimStartSeconds, draftVideoResolution, imageModel, productName, productPaths, savePath, sourcePath, textModel, updateStepFeedback]);

  useEffect(() => {
    if (project || busy || !savePath.trim() || !sourcePath || !productName.trim() || !productPaths.length) return;
    const signature = [savePath, sourcePath, productName.trim(), draftTrimStartSeconds, draftTrimEndSeconds, draftReplicationMode, ...productPaths].join('|');
    if (autoPrepareSignatureRef.current === signature) return;
    const timer = window.setTimeout(() => {
      autoPrepareSignatureRef.current = signature;
      void createNewProject();
    }, 700);
    return () => window.clearTimeout(timer);
  }, [busy, createNewProject, draftReplicationMode, draftTrimEndSeconds, draftTrimStartSeconds, productName, productPaths, project, savePath, sourcePath]);

  const retryOssUploads = async () => {
    let current = projectRef.current;
    if (!current) return;
    setBusy('正在重试OSS上传和公网回读验证…');
    setFailure('');
    updateStepFeedback('materials', 'running', '正在重试OSS上传和公网回读验证…');
    try {
      const sourceRelayUrl = current.sourceRelayUrl || (await uploadVideoRelayPath(current.relaySourcePath, 'video/mp4')).url;
      const productRelayUrls: string[] = [];
      for (let index = 0; index < current.productImagePaths.length; index += 1) {
        const existing = current.productRelayUrls[index];
        productRelayUrls.push(existing || (await uploadVideoRelayPath(current.productImagePaths[index])).url);
      }
      current = await commitProject({ ...current, sourceRelayUrl, productRelayUrls, error: undefined });
      setNotice(`OSS上传已恢复：原视频和${current.productRelayUrls.length}张产品图均通过回读验证`);
      updateStepFeedback('materials', 'success', '');
    } catch (error) {
      const message = `OSS中转重试失败：${errorText(error)}`;
      if (current) await commitProject({ ...current, error: message });
      setFailure(message);
      updateStepFeedback('materials', 'error', message);
    } finally {
      setBusy('');
    }
  };

  const analyzeProject = async () => {
    const current = projectRef.current;
    if (!current || !current.sourceRelayUrl) {
      const message = '原视频尚未完成OSS上传和公网回读验证';
      setFailure(message);
      updateStepFeedback('analysis', 'error', message);
      return;
    }
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !current.textModel.trim() || !current.imageModel.trim()) {
      const message = '请先在模型配置中完成文字模型和图片模型配置';
      setFailure(message);
      updateStepFeedback('analysis', 'error', message);
      return;
    }
    if (current.productRelayUrls.length !== current.productImagePaths.length) {
      const message = '产品图尚未全部上传OSS，请等待上传完成或重试';
      setFailure(message);
      updateStepFeedback('analysis', 'error', message);
      return;
    }
    setBusy('Gemini正在理解视频并生成复刻分镜…');
    setFailure('');
    updateStepFeedback('analysis', 'running', `正在使用${current.textModel}理解视频并拆解场景…`);
    let analysisStage = '视频理解';
    try {
      await commitProject({ ...current, stage: 'analyzing', error: undefined });
      const config = normalizeVideoReplicationConfig({
        textModel: current.textModel,
        durationSeconds: current.targetDurationSeconds,
        shotCount: 6,
        granularity: 'shot',
        detailLevel: 'full',
        outputLanguage: 'zh',
        subtitleMode: 'full',
        audioMode: 'full',
      }, current.textModel);
      const prompt = buildVideoReplicationPrompt(config, `这是独立视频复刻工作台。原视频总时长约${current.durationSeconds.toFixed(1)}秒，实际收到的是已真实裁剪的${current.analysisDurationSeconds.toFixed(1)}秒分析视频，对应原片${current.trimStartSeconds.toFixed(1)}秒至${(current.durationSeconds - current.trimEndSeconds).toFixed(1)}秒；返回时间码必须以裁剪后视频0秒为起点。需要智能压缩为${current.targetDurationSeconds}秒的新脚本，目标画幅为${current.aspectRatio}。目标产品名称是“${current.productName}”，最多选择6个真实内容场景，可以少于6个，禁止为了凑数拆分场景。必须逐帧识别并剔除剩余的平台Logo、搜索框、账号关注页、二维码、截图保存提示、下载/分享引导、品牌/商品广告收尾、纯Logo动画、片尾字幕和黑白空白帧；这些界面绝对不能进入scene_segments、keyframe_times_seconds或占用成片时长。即使平台搜索框中出现商品名称、尾页很清晰，也不是商品内容。每个有效keyframe_times_seconds都必须仍能看见真实人物/主体和待替换商品，不能只包含平台UI。请准确定位原商品并使用上传产品图替换。人物性别、主体核心位置、构图、机位、透视、景深层次、主光方向、运镜结构、节奏和转场必须保持不变；脸部、发型和动作可自然微调。背景只保留原片的场景类别、空间层次和光线氛围，必须重新设计可见背景元素，至少改变建筑/木构件、地墙材质颜色、植被布局、远景道具中的三类，禁止像素级临摹。分镜图必须彻底移除且不得重新生成平台Logo、账号ID、搜索栏、二维码、截图/保存/下载/关注/分享提示、字幕、水印、角标、贴纸、边框、按钮、界面文字和无关Logo，同时准确保留目标产品自身的Logo、包装文字和必要标识。所有分镜图提示词必须使用简体中文。声音必须根据原视频逐镜头理解并写成“人声｜背景音乐｜环境声/动作拟音”：人声保留适合新视频的文案语言、逐字内容、语速、情绪与停顿；${current.backgroundAudioEnabled !== false ? '背景声音开启，生成原创的节拍、速度、乐器、强弱、情绪及环境声描述' : '背景声音关闭，不写背景音乐、旋律和环境氛围声，但仍保留人声及必要动作拟音'}。禁止引用具体歌曲、歌词、作品名、标志性旋律，禁止模仿特定真人或受保护角色音色。`);
      const response = await runBackendVideoAnalysis({
        requestId: `replication-analysis-${current.id}-${crypto.randomUUID()}`,
        endpoint: apiConfig.endpoint,
        apiKey: apiConfig.apiKey,
        textModel: current.textModel,
        prompt,
        productImagePaths: current.productImagePaths,
        videoFilePath: current.relaySourcePath,
        videoFileName: current.relaySourcePath.split(/[\\/]/).at(-1),
        videoUrl: current.sourceRelayUrl,
        videoTransport: 'auto',
        maxTokens: 16000,
        temperature: 0.2,
        timeoutMs: 900000,
        responseSchemaMode: 'free_json',
      });
      analysisStage = '拆解结果解析';
      const parsed = analysisToShots(response.text, current.analysisDurationSeconds, current.targetDurationSeconds);
      const shotsOnOriginalTimeline = parsed.shots.map(shot => ({
        ...shot,
        startSeconds: shot.startSeconds + current.trimStartSeconds,
        endSeconds: shot.endSeconds + current.trimStartSeconds,
        candidateFrameTimes: shot.candidateFrameTimes.map(value => value + current.trimStartSeconds),
      }));
      analysisStage = '关键帧提取';
      const frames = await extractVideoReplicationFrames({
        projectRoot: current.projectRoot,
        videoPath: current.sourceVideoPath,
        shots: shotsOnOriginalTimeline.map(shot => ({
          shotId: shot.id,
          startSeconds: shot.startSeconds,
          endSeconds: shot.endSeconds,
          candidateTimesSeconds: shot.candidateFrameTimes,
        })),
      });
      let shots: VideoReplicationShot[] = shotsOnOriginalTimeline.map(shot => {
        const candidates = frames.filter(frame => frame.shotId === shot.id) as ReplicationFrameCandidate[];
        const selected = candidates.find(frame => frame.selected) || candidates[0];
        const bestFrame = selected ? [{ ...selected, selected: true }] : [];
        return { ...shot, frameCandidates: bestFrame, selectedFramePath: selected?.filePath, status: 'frame_ready' as const };
      });
      if (current.replicationMode === 'structure') {
        analysisStage = '空间深度图生成';
        shots = await ensureSpatialDepthMaps(shots, current.projectRoot, setBusy);
      }
      analysisStage = '拆解结果保存';
      await commitProject({ ...current, rawAnalysis: parsed.raw, shots, speakerProfile: parsed.speakerProfile, stage: 'frame_review', error: undefined });
      setNotice(`解析完成：原片裁剪为${current.analysisDurationSeconds.toFixed(1)}秒后智能选择${shots.length}个场景，目标成片${current.targetDurationSeconds}秒`);
      updateStepFeedback('analysis', 'success', `拆解成功：已保留${shots.length}个有效场景`);
    } catch (error) {
      const latest = projectRef.current || current;
      const message = `${analysisStage}失败：${errorText(error)}`;
      await commitProject({ ...latest, stage: 'draft', error: message });
      setFailure(message);
      updateStepFeedback('analysis', 'error', message);
    } finally {
      setBusy('');
    }
  };

  const regenerateScript = async () => {
    if (scriptGenerationRunningRef.current) {
      setNotice('视频脚本正在生成，请勿重复提交');
      return;
    }
    const current = projectRef.current;
    if (current?.finalArkTaskId) {
      const message = '完整视频任务已经提交，不能重新生成脚本；如需调整请重置后创建新项目';
      setFailure(message);
      updateStepFeedback('script', 'error', message);
      return;
    }
    const enabledShots = current?.shots.filter(shot => shot.enabled) || [];
    if (!current?.shots.length || enabledShots.some(shot => !shot.sceneImagePath)) {
      const message = '请先为每个启用镜头生成分镜图';
      setFailure(message);
      updateStepFeedback('script', 'error', message);
      return;
    }
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !current.textModel.trim()) {
      const message = '请先完成文字模型的站点、API Key和模型配置';
      setFailure(message);
      updateStepFeedback('script', 'error', message);
      return;
    }
    scriptGenerationRunningRef.current = true;
    setBusy('正在根据分镜图、目标产品和镜头时间重新生成视频脚本…');
    setFailure('');
    updateStepFeedback('script', 'running', `正在使用${current.textModel}合成完整视频脚本…`);
    try {
      const response = await runBackendTextGeneration({
        requestId: `replication-script-${current.id}-${crypto.randomUUID()}`,
        endpoint: apiConfig.endpoint,
        apiKey: apiConfig.apiKey,
        textModel: current.textModel,
        prompt: buildAdaptedScriptPrompt(current),
        productImages: [],
        referenceImages: [],
        productImagePaths: current.productImagePaths,
        referenceImagePaths: enabledShots.map(shot => shot.sceneImagePath as string),
        maxTokens: 12000,
        temperature: 0.25,
        timeoutMs: 900000,
        retryCount: 2,
        stream: false,
        labelMode,
      });
      const shots = applyRegeneratedScript(response.text, current.shots, current.targetDurationSeconds);
      const scriptedProject = { ...current, shots, scriptGeneratedAt: new Date().toISOString(), finalSeedancePrompt: undefined, error: undefined };
      await commitProject({
        ...scriptedProject,
        finalSeedancePrompt: buildSeedanceProjectPrompt(scriptedProject, false),
      });
      setNotice(`视频脚本已按${enabledShots.length}张分镜图重新生成，总时长${current.targetDurationSeconds}秒`);
      updateStepFeedback('script', 'success', `脚本生成成功：${enabledShots.length}个场景已合成为${current.targetDurationSeconds}秒完整提示词`);
    } catch (error) {
      setFailure(errorText(error));
      updateStepFeedback('script', 'error', `视频脚本生成失败：${errorText(error)}`);
    } finally {
      scriptGenerationRunningRef.current = false;
      setBusy('');
    }
  };

  const updateShot = (shotId: string, patch: Partial<VideoReplicationShot>) => {
    if (projectRef.current?.finalArkTaskId) {
      setFailure('完整视频任务已经提交，不能再修改分镜；如需调整请重置后创建新项目');
      return;
    }
    const affectsFinalPrompt = ['videoPrompt', 'visual', 'camera', 'transcript', 'transition', 'targetDurationSeconds', 'continuityNotes', 'negativePrompt']
      .some(field => Object.prototype.hasOwnProperty.call(patch, field));
    patchLocal(current => ({
      ...current,
      finalSeedancePrompt: affectsFinalPrompt ? undefined : current.finalSeedancePrompt,
      shots: current.shots.map(shot => shot.id === shotId ? { ...shot, ...patch } : shot),
    }));
  };

  const generateSceneImage = async (shotId: string) => {
    if (imageGenerationIdsRef.current.has(shotId)) {
      setNotice('该镜头的分镜图正在生成，请勿重复提交');
      return;
    }
    const current = projectRef.current;
    if (current?.finalArkTaskId) {
      const message = '完整视频任务已经提交，不能重新生成分镜图';
      setFailure(message);
      updateStepFeedback('storyboard', 'error', message);
      return;
    }
    const shot = current?.shots.find(item => item.id === shotId);
    if (!current || !shot?.selectedFramePath) return;
    const selectedFrame = shot.frameCandidates.find(item => item.filePath === shot.selectedFramePath)
      || shot.frameCandidates.find(item => item.selected)
      || shot.frameCandidates[0];
    const referencePath = current.replicationMode === 'structure'
      ? selectedFrame?.depthMapPath
      : shot.selectedFramePath;
    if (!referencePath) {
      const message = '结构复刻缺少空间深度图，请重新切换一次复刻模式以自动生成';
      setFailure(message);
      updateStepFeedback('storyboard', 'error', `镜头${shot.index}：${message}`);
      return;
    }
    const imageEndpoint = apiConfig.imageEndpoint.trim();
    const imageApiKey = apiConfig.imageApiKey.trim();
    if (!imageEndpoint || !imageApiKey || !current.imageModel.trim()) {
      const message = '请先在模型配置中完成图片模型的独立站点、API Key 和模型名';
      setFailure(message);
      updateStepFeedback('storyboard', 'error', message);
      return;
    }
    const generationToken = crypto.randomUUID();
    imageGenerationIdsRef.current.add(shotId);
    setActiveImageGenerationIds(ids => ids.includes(shotId) ? ids : [...ids, shotId]);
    setFailure('');
    updateStepFeedback('storyboard', 'running', `正在使用${current.imageModel}生成镜头${shot.index}分镜图…`);
    try {
      await commitProjectMutation(latest => ({ ...latest, shots: latest.shots.map(item => item.id === shotId ? { ...item, status: 'image_generating', error: undefined } : item) }));
      const selectedProducts = current.productImagePaths.slice(0, 3);
      const result = await runBackendImageBatch({
        batchId: `replication-image-${current.id}-${shotId}-${generationToken}`,
        endpoint: imageEndpoint,
        apiKey: imageApiKey,
        imageModel: current.imageModel,
        generationMode: 'single',
        prompts: [`目标产品名称：${current.productName}。前${selectedProducts.length}张输入图是同一件产品的多视角真实参考；最后一张输入图是${current.replicationMode === 'structure' ? '单目空间深度图（近亮远暗）' : '原视频关键帧'}。\n${buildSceneReplacementPrompt(shot, selectedProducts.length, current.replicationMode)}`],
        outputCount: 1,
        productImages: [],
        referenceImages: [],
        productImagePaths: selectedProducts,
        referenceImagePaths: [referencePath],
        aspectRatio: current.aspectRatio,
        resolution: current.imageResolution,
        imageQuality,
        imageOutputFormat: imageOutputFormat === 'jpeg' ? 'jpeg' : 'png',
        labelMode,
        outputDir: joinPath(current.projectRoot, 'scene-images'),
        prefix: `scene-${shot.index}-${generationToken}`,
        concurrency: 1,
      });
      const image = result.results[0];
      if (!image?.filePath) throw new Error(result.failures[0]?.error || '图片模型没有返回场景图');
      const latest = await commitProjectMutation(projectValue => ({
        ...projectValue,
        scriptGeneratedAt: undefined,
        finalSeedancePrompt: undefined,
        shots: projectValue.shots.map(item => item.id === shotId ? {
          ...item,
          sceneImagePath: image.filePath,
          sceneImageApproved: false,
          sceneImageRelayUrl: undefined,
          sceneImageAssetId: undefined,
          sceneImageAssetStatus: undefined,
          status: 'image_ready',
          error: undefined,
        } : item),
      }));
      setNotice(`镜头${shot.index}场景图已生成，请对照原截图审核`);
      const latestShots = latest.shots.filter(item => item.enabled);
      const readyCount = latestShots.filter(item => item.sceneImagePath).length;
      const remainingActive = Math.max(0, imageGenerationIdsRef.current.size - 1);
      updateStepFeedback(
        'storyboard',
        remainingActive > 0 || readyCount < latestShots.length ? 'running' : 'success',
        `镜头${shot.index}生成成功；启用分镜已完成 ${readyCount}/${latestShots.length}${remainingActive > 0 ? `，另有${remainingActive}张正在生成` : ''}`,
      );
    } catch (error) {
      const message = imageGenerationErrorText(error, current.imageModel);
      if (projectRef.current) await commitProjectMutation(latest => ({ ...latest, shots: latest.shots.map(item => item.id === shotId ? { ...item, status: 'failed', error: message } : item) }));
      setFailure(message);
      updateStepFeedback('storyboard', 'error', `镜头${shot.index}生成失败：${message}`);
    } finally {
      imageGenerationIdsRef.current.delete(shotId);
      setActiveImageGenerationIds(ids => ids.filter(id => id !== shotId));
    }
  };

  const generateAllSceneImages = async () => {
    const ids = projectRef.current?.shots.filter(shot => shot.enabled && !shot.sceneImagePath).map(shot => shot.id) || [];
    await Promise.all(ids.map(async (id, index) => {
      if (index > 0) await sleep(index * 2000);
      await generateSceneImage(id);
    }));
  };

  const generateStoryboard = async () => {
    if (storyboardGenerationRunningRef.current) {
      setNotice('全部分镜图正在生成，请勿重复提交');
      return;
    }
    const current = projectRef.current;
    if (!current || current.shots.some(shot => shot.enabled && !shot.selectedFramePath)) {
      const message = '每个启用场景都必须选择一张包含商品的关键帧';
      setFailure(message);
      updateStepFeedback('storyboard', 'error', message);
      return;
    }
    storyboardGenerationRunningRef.current = true;
    const pendingCount = current.shots.filter(shot => shot.enabled && !shot.sceneImagePath).length;
    updateStepFeedback('storyboard', 'running', `正在并发生成${pendingCount}张分镜图，每个请求间隔2秒启动…`);
    try {
      await commitProject({ ...current, stage: 'image_review' });
      await generateAllSceneImages();
      const latestShots = (projectRef.current?.shots || []).filter(shot => shot.enabled);
      const failures = latestShots.filter(shot => shot.status === 'failed');
      const readyCount = latestShots.filter(shot => shot.sceneImagePath).length;
      updateStepFeedback(
        'storyboard',
        failures.length ? 'error' : 'success',
        failures.length
          ? `分镜图完成 ${readyCount}/${latestShots.length}，失败 ${failures.length} 张：${failures.map(shot => `镜头${shot.index} ${shot.error || '未知原因'}`).join('；')}`
          : `分镜图生成成功：${readyCount}/${latestShots.length}张已完成，请逐张审核`,
      );
    } finally {
      storyboardGenerationRunningRef.current = false;
    }
  };

  const prepareTrustedReferences = useCallback(async (
    input: VideoReplicationProject,
    credential: ArkSeedanceCredentialState,
  ) => {
    if (!credential.assetConfigured) {
      throw new Error('请先在模型配置的视频生成页配置素材Access Key ID、Secret Access Key和ProjectName');
    }
    if (input.temporaryAssetKeyFingerprint && input.temporaryAssetKeyFingerprint !== credential.assetKeyFingerprint) {
      throw new Error('当前项目的临时可信素材属于另一套素材AK账号，请切换回对应配置或重置项目');
    }

    setBusy('正在读取YunDance云端临时素材分类…');
    let current = input;
    let catalog = await listArkSeedanceCloudCatalog('AIGC');
    const savedGroup = current.temporaryAssetGroupId
      ? catalog.groups.find(group => group.id === current.temporaryAssetGroupId)
      : undefined;
    const sharedGroup = savedGroup || catalog.groups.find(group => group.description === TEMP_ASSET_GROUP_MARKER);
    let groupId = sharedGroup?.id;
    if (!groupId) {
      const created = await createArkSeedanceAigcGroup({
        name: TEMP_ASSET_GROUP_NAME,
        description: TEMP_ASSET_GROUP_MARKER,
      });
      groupId = created.id;
    }
    if (
      current.temporaryAssetGroupId !== groupId
      || current.temporaryAssetProjectName !== credential.projectName
      || current.temporaryAssetKeyFingerprint !== credential.assetKeyFingerprint
    ) {
      current = await commitProject({
        ...current,
        temporaryAssetGroupId: groupId,
        temporaryAssetProjectName: credential.projectName,
        temporaryAssetKeyFingerprint: credential.assetKeyFingerprint,
      });
    }

    const groupAssetsById = () => new Map(catalog.assets.filter(asset => asset.groupId === groupId).map(asset => [asset.id, asset]));
    const groupAssetsByName = () => new Map(catalog.assets.filter(asset => asset.groupId === groupId).map(asset => [asset.name, asset]));

    for (let index = 0; index < current.productRelayUrls.slice(0, 3).length; index += 1) {
      const url = current.productRelayUrls[index];
      const name = temporaryAssetName(current.id, 'product', index, url);
      const currentId = current.productAssetIds[index];
      const currentStatus = current.productAssetStatuses[index];
      const found = currentId ? groupAssetsById().get(currentId) : groupAssetsByName().get(name);
      const listed = found?.status === 'Failed' ? undefined : found;
      let assetId: string | undefined = listed?.id || currentId;
      if (assetId && currentStatus === 'Active' && !listed) assetId = undefined;
      if (!assetId) {
        setBusy(`正在将商品图${index + 1}提交到YunDance云端素材…`);
        assetId = (await createArkSeedanceAigcAsset({ groupId, url, name })).id;
      }
      const productAssetIds = [...current.productAssetIds];
      const productAssetStatuses = [...current.productAssetStatuses];
      productAssetIds[index] = assetId;
      productAssetStatuses[index] = listed?.status || 'Processing';
      current = await commitProject({ ...current, productAssetIds, productAssetStatuses });
    }

    const enabledShots = current.shots.filter(shot => shot.enabled).slice(0, 6);
    for (let index = 0; index < enabledShots.length; index += 1) {
      const shot = enabledShots[index];
      if (!shot.sceneImageRelayUrl) throw new Error(`镜头${shot.index}分镜图尚未完成OSS中转`);
      const name = temporaryAssetName(current.id, 'storyboard', index, shot.sceneImageRelayUrl);
      const found = shot.sceneImageAssetId
        ? groupAssetsById().get(shot.sceneImageAssetId)
        : groupAssetsByName().get(name);
      const listed = found?.status === 'Failed' ? undefined : found;
      let assetId = listed?.id || shot.sceneImageAssetId;
      if (assetId && shot.sceneImageAssetStatus === 'Active' && !listed) assetId = undefined;
      if (!assetId) {
        setBusy(`正在将分镜图${index + 1}提交到YunDance云端素材…`);
        assetId = (await createArkSeedanceAigcAsset({ groupId, url: shot.sceneImageRelayUrl, name })).id;
      }
      current = await commitProject({
        ...current,
        shots: current.shots.map(item => item.id === shot.id ? {
          ...item,
          sceneImageAssetId: assetId,
          sceneImageAssetStatus: listed?.status || 'Processing',
        } : item),
      });
    }

    while (!queueCanceledRef.current) {
      catalog = await listArkSeedanceCloudCatalog('AIGC');
      const byId = groupAssetsById();
      const productAssetStatuses = current.productAssetIds.slice(0, 3).map((id, index) => byId.get(id)?.status || current.productAssetStatuses[index] || 'Processing');
      const nextShots = current.shots.map(shot => {
        if (!shot.sceneImageAssetId) return shot;
        return { ...shot, sceneImageAssetStatus: byId.get(shot.sceneImageAssetId)?.status || shot.sceneImageAssetStatus || 'Processing' };
      });
      current = await commitProject({ ...current, productAssetStatuses, shots: nextShots });

      const tracked = [
        ...current.productAssetIds.slice(0, 3).map((id, index) => ({ id, label: `商品图${index + 1}`, status: current.productAssetStatuses[index] })),
        ...current.shots.filter(shot => shot.enabled).slice(0, 6).map(shot => ({ id: shot.sceneImageAssetId || '', label: `镜头${shot.index}分镜图`, status: shot.sceneImageAssetStatus })),
      ];
      const failed = tracked.find(item => item.status === 'Failed');
      if (failed) {
        const detail = byId.get(failed.id);
        const productAssetIds = current.productAssetIds.map(id => id === failed.id ? '' : id);
        const productAssetStatuses = current.productAssetStatuses.map((status, index) => current.productAssetIds[index] === failed.id ? '' : status);
        current = await commitProject({
          ...current,
          productAssetIds,
          productAssetStatuses,
          shots: current.shots.map(shot => shot.sceneImageAssetId === failed.id ? {
            ...shot,
            sceneImageAssetId: undefined,
            sceneImageAssetStatus: undefined,
          } : shot),
        });
        throw new Error(`${failed.label}未通过YunDance云端素材处理：${detail?.errorMessage || detail?.errorCode || '请检查人物合规性或图片质量'}`);
      }
      const readyCount = tracked.filter(item => item.status === 'Active').length;
      if (tracked.length > 0 && readyCount === tracked.length) {
        setNotice(`${tracked.length}张生成参考图已全部进入YunDance云端素材并可使用`);
        return current;
      }
      setBusy(`正在准备YunDance参考素材 ${readyCount}/${tracked.length}，完成后会自动开始生成视频，无需重启软件…`);
      await sleep(8000);
      current = projectRef.current || current;
    }
    return current;
  }, [commitProject]);

  const runVideoQueue = useCallback(async () => {
    if (queueRunningRef.current || projectRef.current?.stage !== 'video_generating') return;
    queueRunningRef.current = true;
    queueCanceledRef.current = false;
    setBusy('YunDance正在生成完整视频…');
    setFailure('');
    updateStepFeedback('video', 'running', '正在准备云端素材并连接YunDance…');
    try {
      const credential = await getArkSeedanceCredentialState();
      if (!credential.configured) throw new Error('请先在模型配置的视频生成页设置ARK API Key');
      let current = projectRef.current;
      if (!current) return;
      const mismatchedCloudAsset = current.cloudReferences.find(item => item.assetKeyFingerprint && item.assetKeyFingerprint !== credential.assetKeyFingerprint);
      if (mismatchedCloudAsset) throw new Error(`云端素材“${mismatchedCloudAsset.name}”属于另一套素材AK账号，请切换回对应配置或重新选择素材`);
      let taskId = current.finalArkTaskId;
      if (!taskId) {
        for (const scene of current.shots.filter(item => item.enabled).slice(0, 6)) {
          if (scene.sceneImageRelayUrl) continue;
          if (!scene.sceneImagePath) throw new Error(`镜头${scene.index}分镜图尚未生成`);
          const upload = await uploadVideoRelayPath(scene.sceneImagePath);
          current = await commitProject({
            ...current,
            shots: current.shots.map(item => item.id === scene.id ? { ...item, sceneImageRelayUrl: upload.url } : item),
          });
        }
        current = await prepareTrustedReferences(current, credential);
        const enabledShots = current.shots.filter(item => item.enabled).slice(0, 6);
        const productReferences = current.productAssetIds.slice(0, 3).map(id => `asset://${id}`);
        const cloudReferences = current.cloudReferences.map(item => `asset://${item.id}`);
        const sceneReferences = enabledShots.map(item => item.sceneImageAssetId ? `asset://${item.sceneImageAssetId}` : '');
        if (productReferences.length !== current.productImagePaths.slice(0, 3).length) throw new Error('仍有商品图未进入YunDance云端素材');
        if (sceneReferences.some(url => !url)) throw new Error('仍有分镜图未进入YunDance云端素材');
        if (productReferences.length + cloudReferences.length + sceneReferences.length > 9) throw new Error('YunDance参考图片超过9张，请减少商品图、云端人物图或启用分镜数量');
        const attempt = Math.max(1, current.finalGenerationAttempt || 1);
        const submitted = await submitArkSeedanceTask({
          requestId: `replication-${current.id}-final-${attempt}`.replace(/[^a-zA-Z0-9_.-]/g, '-'),
          model: current.seedanceModel,
          prompt: buildSeedanceProjectPrompt(current),
          references: [...productReferences, ...cloudReferences, ...sceneReferences].map(url => ({ kind: 'image' as const, url })),
          generateAudio: true,
          ratio: current.aspectRatio,
          duration: current.targetDurationSeconds,
          webSearch: false,
        });
        taskId = submitted.taskId;
        current = await commitProject({ ...current, finalArkTaskId: taskId, finalArkStatus: 'queued', finalGenerationAttempt: attempt, error: undefined });
        updateStepFeedback('video', 'running', `云端任务已提交：${taskId}，正在持续轮询生成状态…`);
      }
      let consecutiveErrors = 0;
      while (!queueCanceledRef.current) {
        await sleep(arkPollingDelay(current.createdAt, consecutiveErrors));
        try {
          const parsed = parseArkTaskResponse(await queryArkSeedanceTask(taskId));
          consecutiveErrors = 0;
          current = projectRef.current || current;
          if (parsed.terminalFailure) {
            const message = videoGenerationErrorText(parsed.error || '完整视频生成失败');
            await commitProject({ ...current, finalArkStatus: parsed.status, error: message });
            updateStepFeedback('video', 'error', `云端生成失败（${parsed.status}）：${message}`);
            throw new Error(message);
          }
          if (parsed.terminalSuccess && parsed.videoUrl) {
            const saved = await downloadGeneratedVideo({
              videoUrl: parsed.videoUrl,
              outputDir: joinPath(current.projectRoot, 'final'),
              taskId,
              filePrefix: `replication-${current.targetDurationSeconds}s-final`,
            });
            await commitProject({ ...current, stage: 'completed', finalArkStatus: parsed.status, finalVideoUrl: parsed.videoUrl, finalVideoPath: saved.filePath, error: undefined });
            setNotice(`${current.targetDurationSeconds}秒完整复刻视频已生成并保存`);
            updateStepFeedback('video', 'success', `视频生成成功并已保存：${saved.filePath}`);
            return;
          }
          current = await commitProject({ ...current, finalArkStatus: parsed.status || 'running', error: undefined });
          updateStepFeedback('video', 'running', `云端任务 ${taskId}：${parsed.status || 'running'}，正在持续轮询…`);
        } catch (error) {
          if (projectRef.current?.finalArkStatus && ['failed', 'cancelled', 'expired'].includes(projectRef.current.finalArkStatus)) throw error;
          consecutiveErrors += 1;
          current = projectRef.current || current;
          current = await commitProject({ ...current, finalArkStatus: 'retrying', error: errorText(error) });
          updateStepFeedback('video', 'running', `云端状态查询暂时失败，正在自动重试（第${consecutiveErrors}次）：${errorText(error)}`);
        }
      }
    } catch (error) {
      const message = videoGenerationErrorText(errorText(error));
      const latest = projectRef.current;
      if (latest && !latest.finalArkTaskId && latest.stage === 'video_generating') {
        await commitProject({ ...latest, stage: 'image_review', error: message });
      }
      setFailure(message);
      updateStepFeedback('video', 'error', `视频生成失败：${message}`);
    } finally {
      queueRunningRef.current = false;
      setBusy('');
    }
  }, [commitProject, prepareTrustedReferences, updateStepFeedback]);

  useEffect(() => {
    if (project?.stage === 'video_generating') void runVideoQueue();
  }, [project?.id, project?.stage, runVideoQueue]);

  useEffect(() => () => { queueCanceledRef.current = true; }, []);

  useEffect(() => {
    if (!historyOpen && !videoHistoryOpen && !cloudTasksOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHistoryOpen(false);
        setVideoHistoryOpen(false);
        setCloudTasksOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cloudTasksOpen, historyOpen, videoHistoryOpen]);

  const startVideoGeneration = async () => {
    if (videoStartRunningRef.current) {
      setNotice('完整视频任务正在准备，请勿重复提交');
      return;
    }
    let current = projectRef.current;
    if (!current || current.shots.some(shot => shot.enabled && !shot.sceneImagePath)) {
      const message = '所有启用镜头都必须先生成分镜图';
      setFailure(message);
      updateStepFeedback('video', 'error', message);
      return;
    }
    if (!current.scriptGeneratedAt) {
      const message = '请先在第4步根据分镜图重新生成视频脚本';
      setFailure(message);
      updateStepFeedback('video', 'error', message);
      return;
    }
    const finalPrompt = buildSeedanceProjectPrompt(current);
    if (!finalPrompt.trim()) {
      const message = '完整YunDance视频提示词不能为空';
      setFailure(message);
      updateStepFeedback('video', 'error', message);
      return;
    }
    const missingMentions = getSeedanceExpectedMentions(current).filter(mention => !finalPrompt.includes(mention));
    if (missingMentions.length) {
      const message = `完整视频提示词缺少参考图片：${missingMentions.join('、')}。请恢复自动提示词或补回对应@图片。`;
      setFailure(message);
      updateStepFeedback('video', 'error', message);
      return;
    }
    videoStartRunningRef.current = true;
    setBusy('正在中转分镜图，并准备上传YunDance云端素材…');
    updateStepFeedback('video', 'running', '正在中转分镜图，并准备上传YunDance云端素材…');
    try {
      for (const shot of current.shots.filter(shot => shot.enabled).slice(0, 6)) {
        if (shot.sceneImageRelayUrl || !shot.sceneImagePath) continue;
        const upload = await uploadVideoRelayPath(shot.sceneImagePath);
        current = await commitProject({ ...current, shots: current.shots.map(item => item.id === shot.id ? { ...item, sceneImageRelayUrl: upload.url } : item) });
      }
      await commitProject({ ...current, stage: 'video_generating', finalGenerationAttempt: current.finalGenerationAttempt || 1, error: undefined });
    } catch (error) {
      const message = `分镜图中转或云端素材准备失败：${errorText(error)}`;
      setFailure(message);
      updateStepFeedback('video', 'error', message);
    } finally {
      videoStartRunningRef.current = false;
      setBusy('');
    }
  };

  const retryFinalVideo = async () => {
    const current = projectRef.current;
    if (!current) return;
    await commitProject({
      ...current,
      stage: 'video_generating',
      finalArkTaskId: undefined,
      finalArkStatus: undefined,
      finalVideoUrl: undefined,
      finalVideoPath: undefined,
      finalGenerationAttempt: (current.finalGenerationAttempt || 1) + 1,
      error: undefined,
    });
    updateStepFeedback('video', 'running', '正在重新提交完整视频任务…');
    void runVideoQueue();
  };

  const loadHistoryProject = (item: VideoReplicationProject) => {
    projectRef.current = item;
    setProject(item);
    setSourcePath(item.sourceVideoPath);
    setProductPaths(item.productImagePaths);
    setProductName(item.productName);
    setDraftReplicationMode(item.replicationMode);
    setHistoryOpen(false);
    setFailure('');
    setStepFeedback(EMPTY_STEP_FEEDBACK);
    setNotice(`已恢复项目：${item.name}`);
  };

  const resetWorkspace = () => {
    queueCanceledRef.current = true;
    projectRef.current = null;
    autoPrepareSignatureRef.current = '';
    setProject(null);
    setSourcePath('');
    setProductPaths([]);
    setProductName('');
    setDraftTargetDuration(15);
    setDraftAspectRatio('9:16');
    setDraftVideoResolution('720p');
    setDraftImageResolution('2K');
    setDraftTextModel(DEFAULT_REPLICATION_TEXT_MODEL);
    setDraftImageModel(DEFAULT_REPLICATION_IMAGE_MODEL);
    setDraftSeedanceModel(SEEDANCE_MODELS[1].value);
    setDraftBackgroundAudioEnabled(true);
    setDraftReplicationMode('semantic');
    setDraftTrimStartSeconds(0);
    setDraftTrimEndSeconds(4);
    setStepFeedback(EMPTY_STEP_FEEDBACK);
    setNotice('');
    setFailure('');
  };

  const referenceCountValid = Boolean(project && project.productImagePaths.slice(0, 3).length + project.cloudReferences.length + project.shots.filter(shot => shot.enabled).slice(0, 6).length <= 9);
  const activeTextModel = project?.textModel || draftTextModel || textModel;
  const activeImageModel = project?.imageModel || draftImageModel || imageModel;
  const activeTargetDuration = project?.targetDurationSeconds || draftTargetDuration;
  const activeAspectRatio = project?.aspectRatio || draftAspectRatio;
  const activeVideoResolution = project?.videoResolution || draftVideoResolution;
  const activeImageResolution = project?.imageResolution || draftImageResolution;
  const activeSeedanceModel = project?.seedanceModel || draftSeedanceModel;
  const activeReplicationMode = project?.replicationMode || draftReplicationMode;
  const activeBackgroundAudioEnabled = project?.backgroundAudioEnabled ?? draftBackgroundAudioEnabled;
  const activeTrimStartSeconds = project?.trimStartSeconds ?? draftTrimStartSeconds;
  const activeTrimEndSeconds = project?.trimEndSeconds ?? draftTrimEndSeconds;
  const activeSourcePath = project?.sourceVideoPath || sourcePath;
  const activeProductPaths = project?.productImagePaths || productPaths;
  const activeProductName = project?.productName || productName;
  const imageGenerationBusy = activeImageGenerationIds.length > 0;
  const modelSelectionDisabled = Boolean(busy) || imageGenerationBusy || project?.stage === 'analyzing' || Boolean(project?.finalArkTaskId);
  const outputSelectionDisabled = Boolean(busy) || imageGenerationBusy || Boolean(project?.finalArkTaskId);
  const backgroundAudioSelectionDisabled = Boolean(busy) || Boolean(project?.finalArkTaskId && !['failed', 'cancelled', 'expired'].includes((project.finalArkStatus || '').toLowerCase()));
  const ossReady = Boolean(project?.sourceRelayUrl && project.productRelayUrls.length === project.productImagePaths.length);
  const allStoryboardImagesReady = Boolean(project?.shots.length && project.shots.filter(shot => shot.enabled).every(shot => shot.sceneImagePath));
  const finalPrompt = project?.scriptGeneratedAt ? buildSeedanceProjectPrompt(project) : '';
  const missingFinalPromptMentions = project?.scriptGeneratedAt
    ? getSeedanceExpectedMentions(project).filter(mention => !finalPrompt.includes(mention))
    : [];
  const finalVideoReady = Boolean(project?.scriptGeneratedAt && allStoryboardImagesReady && referenceCountValid && finalPrompt.trim() && !missingFinalPromptMentions.length);
  const isStoryboardGenerating = imageGenerationBusy;
  const isVideoScriptGenerating = busy.includes('视频脚本');
  const enabledShots = project?.shots.filter(shot => shot.enabled) || [];
  const storyboardReadyCount = enabledShots.filter(shot => shot.sceneImagePath).length;
  const storyboardFailedShots = enabledShots.filter(shot => shot.status === 'failed');
  const derivedStepFeedback: StepFeedbackMap = {
    materials: project
      ? ossReady
        ? { state: 'success', message: '' }
        : { state: 'running', message: '项目已创建，正在等待OSS上传和公网回读验证' }
      : { state: 'idle', message: '选择保存目录、视频，填写产品名称并上传1–3张商品图后自动开始' },
    analysis: project?.stage === 'analyzing'
      ? { state: 'running', message: `正在使用${project.textModel}理解视频并拆解场景` }
      : project?.shots.length
        ? { state: 'success', message: `拆解成功：${project.shots.length}个有效场景` }
        : { state: 'idle', message: 'OSS素材准备完成后可开始拆解' },
    storyboard: storyboardFailedShots.length
      ? { state: 'error', message: `已完成 ${storyboardReadyCount}/${enabledShots.length}，失败 ${storyboardFailedShots.length} 张：${storyboardFailedShots.map(shot => `镜头${shot.index} ${shot.error || '未知原因'}`).join('；')}` }
      : storyboardReadyCount > 0
        ? { state: storyboardReadyCount === enabledShots.length ? 'success' : 'running', message: `分镜图已完成 ${storyboardReadyCount}/${enabledShots.length}${storyboardReadyCount === enabledShots.length ? '，请逐张审核' : ''}` }
        : { state: 'idle', message: '拆解并确认关键帧后可生成商品替换分镜图' },
    script: project?.scriptGeneratedAt
      ? { state: 'success', message: `脚本生成成功：${enabledShots.length}个场景已合成为${project.targetDurationSeconds}秒完整提示词` }
      : { state: 'idle', message: '全部分镜图生成后可合成完整YunDance视频脚本' },
    video: project?.finalVideoPath || project?.finalVideoUrl
      ? { state: 'success', message: project.finalVideoPath ? `视频生成成功并已保存：${project.finalVideoPath}` : '云端视频生成成功，等待本地保存' }
      : project?.finalArkTaskId
        ? ['failed', 'cancelled', 'expired'].includes(project.finalArkStatus || '')
          ? { state: 'error', message: `云端任务失败（${project.finalArkStatus}）：${videoGenerationErrorText(project.error || '供应商未返回详细原因')}` }
          : { state: 'running', message: `云端任务 ${project.finalArkTaskId}：${project.finalArkStatus || 'queued'}，软件会持续轮询` }
        : project?.scriptGeneratedAt && !referenceCountValid
          ? { state: 'error', message: '参考图片超过YunDance最多9张，请减少商品图、人物图或启用分镜数量' }
          : project?.scriptGeneratedAt && missingFinalPromptMentions.length
            ? { state: 'error', message: `完整提示词缺少${missingFinalPromptMentions.join('、')}，请补回或恢复自动提示词` }
            : project?.scriptGeneratedAt && allStoryboardImagesReady
              ? { state: 'success', message: '已可提交；点击生成后会自动中转、上传可信素材，全部Active后提交一个完整视频任务' }
              : { state: 'idle', message: '生成全部分镜图和完整脚本后即可提交一个完整视频任务，无需额外勾选审核' },
  };
  const visibleStepFeedback = (step: ReplicationStepKey) => {
    const feedback = stepFeedback[step].state === 'idle' ? derivedStepFeedback[step] : stepFeedback[step];
    if (step === 'materials' && feedback.state === 'success') return { ...feedback, message: '' };
    if (step === 'analysis' && feedback.state === 'success') return { ...feedback, message: `拆解成功：${project?.shots.length || 0}个有效场景` };
    return feedback;
  };
  const finalPreviewSource = project?.finalVideoPath
    ? videoUrls[project.finalVideoPath] || project.finalVideoUrl
    : project?.finalVideoUrl;

  return (
    <div ref={topAnchorRef} className="mx-auto flex w-full max-w-[1500px] flex-col gap-3">
      <section aria-label="视频复刻生成设置" className="grid gap-2 rounded-panel border-line border-secondary/25 bg-bg-panel/75 p-3 shadow-panel md:grid-cols-2 xl:grid-cols-6">
        <label><span className="text-ui-caption font-bold text-text-main/50">复刻模式</span><select aria-label="视频复刻模式" value={activeReplicationMode} disabled={Boolean(busy) || imageGenerationBusy || Boolean(project?.finalArkTaskId)} onChange={event => void changeReplicationMode(event.target.value as ReplicationMode)} className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45"><option value="semantic">语义复刻</option><option value="structure">结构复刻</option></select></label>
        <label className="min-w-0"><span className="text-ui-caption font-bold text-text-main/50">视频拆解模型</span><select aria-label="视频拆解文字模型" value={activeTextModel} disabled={modelSelectionDisabled || !textModelOptions.length} onChange={event => void changeAnalysisModel('textModel', event.target.value)} className="mt-1 min-h-ui-control w-full min-w-0 rounded-btn border-line border-border-line/20 bg-bg-input px-3 font-mono text-ui-body text-text-main disabled:opacity-45">{!textModelOptions.length && <option value="">未配置文字模型</option>}{textModelOptions.map(model => <option key={model} value={model}>{model}</option>)}</select></label>
        <label className="min-w-0"><span className="text-ui-caption font-bold text-text-main/50">场景图模型</span><select aria-label="商品替换图片模型" value={activeImageModel} disabled={modelSelectionDisabled || !imageModelOptions.length} onChange={event => void changeAnalysisModel('imageModel', event.target.value)} className="mt-1 min-h-ui-control w-full min-w-0 rounded-btn border-line border-border-line/20 bg-bg-input px-3 font-mono text-ui-body text-text-main disabled:opacity-45">{!imageModelOptions.length && <option value="">未配置图片模型</option>}{imageModelOptions.map(model => <option key={model} value={model}>{model}</option>)}</select></label>
        <label className="min-w-0"><span className="text-ui-caption font-bold text-text-main/50">YunDance</span><select aria-label="YunDance视频生成模型" value={activeSeedanceModel} disabled={Boolean(busy) || imageGenerationBusy || Boolean(project?.finalArkTaskId) || Boolean(project?.shots.some(shot => shot.arkTaskId))} onChange={event => void changeSeedanceModel(event.target.value)} className="mt-1 min-h-ui-control w-full min-w-0 rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45">{SEEDANCE_MODELS.map(model => <option key={model.value} value={model.value}>{model.label}</option>)}</select></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">视频时间</span><select aria-label="目标视频时间" value={activeTargetDuration} disabled={Boolean(busy) || Boolean(project?.shots.length)} onChange={event => void changeTargetDuration(Number(event.target.value))} className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45"><option value={5}>5秒</option><option value={10}>10秒</option><option value={15}>15秒</option></select></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">裁剪开头</span><span className="mt-1 flex min-h-ui-control items-center rounded-btn border-line border-border-line/20 bg-bg-input px-3"><input aria-label="自动裁剪视频开头秒数" type="number" min="0" max="59.5" step="0.5" value={activeTrimStartSeconds} disabled={Boolean(busy) || imageGenerationBusy || Boolean(project?.finalArkTaskId)} onChange={event => changeTrimSetting('start', Number(event.target.value))} className="min-w-0 flex-1 bg-transparent text-ui-body font-bold text-text-main outline-none disabled:opacity-45" /><span className="text-ui-caption text-text-main/35">秒</span></span></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">裁剪结尾</span><span className="mt-1 flex min-h-ui-control items-center rounded-btn border-line border-border-line/20 bg-bg-input px-3"><input aria-label="自动裁剪视频结尾秒数" type="number" min="0" max="59.5" step="0.5" value={activeTrimEndSeconds} disabled={Boolean(busy) || imageGenerationBusy || Boolean(project?.finalArkTaskId)} onChange={event => changeTrimSetting('end', Number(event.target.value))} className="min-w-0 flex-1 bg-transparent text-ui-body font-bold text-text-main outline-none disabled:opacity-45" /><span className="text-ui-caption text-text-main/35">秒</span></span></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">视频比例</span><select aria-label="视频与分镜图比例" value={activeAspectRatio} disabled={outputSelectionDisabled} onChange={event => void changeOutputSetting('aspectRatio', event.target.value)} className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45"><option>9:16</option><option>16:9</option><option>1:1</option><option>4:3</option><option>3:4</option></select></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">视频分辨率</span><select aria-label="最终视频分辨率" value={activeVideoResolution} disabled={outputSelectionDisabled} onChange={event => void changeOutputSetting('videoResolution', event.target.value)} className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45"><option>720p</option><option>1080p</option></select></label>
        <label><span className="text-ui-caption font-bold text-text-main/50">图片分辨率</span><select aria-label="分镜图片分辨率" value={activeImageResolution} disabled={outputSelectionDisabled} onChange={event => void changeOutputSetting('imageResolution', event.target.value)} className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body font-bold text-text-main disabled:opacity-45"><option>2K</option><option>4K</option></select></label>
        <label className="min-w-0"><span className="text-ui-caption font-bold text-text-main/50">背景声音</span><span className="mt-1 flex min-h-ui-control items-center justify-between gap-3 rounded-btn border-line border-border-line/20 bg-bg-input px-3"><span className="min-w-0"><span className="block text-ui-body font-bold text-text-main">{activeBackgroundAudioEnabled ? '开启' : '关闭'}</span><span className="block truncate text-[9px] text-text-main/35">人声/旁白始终保留</span></span><input type="checkbox" aria-label="生成原创背景声音" checked={activeBackgroundAudioEnabled} disabled={backgroundAudioSelectionDisabled} onChange={event => void changeBackgroundAudio(event.target.checked)} className="h-4 w-4 shrink-0 accent-secondary disabled:opacity-40" /></span></label>
        <div className="min-w-0"><span className="text-ui-caption font-bold text-text-main/50">保存目录</span><button type="button" onClick={chooseSavePath} className="mt-1 flex min-h-ui-control w-full items-center justify-between gap-2 rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-left text-ui-body text-text-main/65"><span className="truncate">{savePath || '选择保存目录'}</span><span className="shrink-0 text-secondary">选择</span></button></div>
        <div className="flex flex-wrap items-end gap-2"><button type="button" onClick={() => void openCloudPicker('AIGC')} className="min-h-ui-control flex-1 rounded-btn border-line border-primary/30 bg-primary/10 px-2 text-ui-caption font-black text-primary">云端素材</button><button type="button" onClick={() => { setVideoHistoryOpen(false); setCloudTasksOpen(false); setHistoryOpen(true); void refreshHistory(); }} className="min-h-ui-control flex-1 rounded-btn border-line border-secondary/30 bg-secondary/10 px-2 text-ui-caption font-black text-secondary">生成历史</button><button type="button" onClick={() => { setHistoryOpen(false); setCloudTasksOpen(false); setVideoHistoryOpen(true); void refreshHistory(); }} className="min-h-ui-control flex-1 rounded-btn border-line border-green-400/30 bg-green-500/10 px-2 text-ui-caption font-black text-green-200">视频历史</button><button type="button" onClick={() => { setHistoryOpen(false); setVideoHistoryOpen(false); setCloudTasksOpen(true); void refreshHistory(); void refreshCloudTasks(); }} className="min-h-ui-control flex-1 rounded-btn border-line border-yellow-400/30 bg-yellow-500/10 px-2 text-ui-caption font-black text-yellow-100">云端任务</button></div>
      </section>

      {(busy || notice || failure) && <div className={`rounded-btn border-line px-3 py-2 text-ui-body ${failure ? 'border-red-400/30 bg-red-500/10 text-red-200' : busy ? 'border-secondary/30 bg-secondary/10 text-secondary' : 'border-green-400/25 bg-green-500/10 text-green-200'}`}>{failure || busy || notice}</div>}

      <section className="rounded-panel border-line border-border-line/15 bg-bg-panel/65 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-ui-heading font-black text-text-main/80">1. 素材与本地预览</h3><div className="flex gap-2"><button type="button" onClick={() => void chooseSourceVideo()} disabled={Boolean(busy) || imageGenerationBusy} className="min-h-ui-control rounded-btn border-line border-secondary/30 bg-secondary/10 px-4 text-ui-body font-black text-secondary disabled:opacity-40">{activeSourcePath ? '重新选择视频' : '上传视频'}</button><button type="button" onClick={() => void addProductImages()} disabled={Boolean(busy) || imageGenerationBusy || activeProductPaths.length >= 3} className="min-h-ui-control rounded-btn border-line border-primary/30 bg-primary/10 px-4 text-ui-body font-black text-primary disabled:opacity-40">添加商品图</button></div></div>
        <StepStatus feedback={visibleStepFeedback('materials')} />
        <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(340px,0.75fr)]">
          <div className="overflow-hidden rounded-panel border-line border-border-line/15 bg-black/70"><div className="flex min-h-64 items-center justify-center">{activeSourcePath && videoUrls[activeSourcePath] ? <video src={videoUrls[activeSourcePath]} controls className="max-h-[520px] w-full object-contain" /> : <div className="text-ui-body text-text-main/30">请选择最长60秒的本地视频</div>}</div></div>
          <div className="rounded-panel border-line border-primary/20 bg-primary/5 p-3">
            <label><span className="text-ui-caption font-bold text-text-main/55">产品名称</span><input value={activeProductName} onChange={event => project ? patchLocal(current => ({ ...current, productName: event.target.value })) : setProductName(event.target.value)} onBlur={() => project && void persistLocal()} placeholder="例如：米白色针织上衣" className="mt-1 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body text-text-main" /></label>
            <div className="mt-3 grid grid-cols-3 gap-2">{activeProductPaths.map((path, index) => <div key={path} className="min-w-0"><div className="relative aspect-square overflow-hidden rounded-btn border-line border-border-line/15 bg-bg-input">{previewUrls[path] && <img alt={`${activeProductName || '产品'}参考图${index + 1}`} src={previewUrls[path]} className="h-full w-full object-cover" />}<button type="button" aria-label={`删除产品图${index + 1}`} onClick={() => removeProductImage(path)} disabled={Boolean(busy)} className="absolute right-1 top-1 rounded-btn bg-black/70 px-2 py-1 text-ui-caption font-bold text-white disabled:opacity-40">删除</button></div><div className="mt-1 text-center text-ui-caption text-text-main/45">产品图{index + 1}</div></div>)}</div>
            {!activeProductPaths.length && <button type="button" onClick={() => void addProductImages()} disabled={Boolean(busy)} className="mt-3 min-h-28 w-full rounded-btn border-line border-dashed border-primary/25 text-ui-body font-bold text-primary disabled:opacity-40">上传1–3张商品图</button>}
            {project && <div className="mt-3 border-t border-border-line/10 pt-3"><div className="flex items-center justify-between gap-2"><div><div className="text-ui-caption font-black text-text-main/55">视频人物（可选）</div><div className="mt-0.5 text-[10px] text-text-main/35">选择一个虚拟人物分类，可加入该人物的1～3张Active图片保持全片身份一致</div></div><button type="button" onClick={() => void openCloudPicker('AIGC')} disabled={Boolean(busy) || Boolean(project.finalArkTaskId)} className="rounded-btn border-line border-secondary/25 bg-secondary/10 px-3 py-2 text-ui-caption font-black text-secondary disabled:opacity-35">选择人物</button></div>{project.cloudReferences.length > 0 && <div className="mt-2 flex flex-wrap gap-2">{project.cloudReferences.map(item => <div key={item.id} className="flex items-center gap-2 rounded-btn border-line border-secondary/20 bg-secondary/5 px-2 py-1.5">{item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="h-8 w-8 rounded object-cover" /> : <span className="flex h-8 w-8 items-center justify-center rounded bg-bg-input text-secondary">人</span>}<div className="min-w-0"><div className="max-w-32 truncate text-ui-caption font-bold text-text-main/65">{item.name}</div><div className="text-[9px] text-text-main/35">{item.groupType === 'LivenessFace' ? '已授权真人' : '虚拟人'}</div></div><button type="button" onClick={() => void removeCloudReference(item.id)} aria-label={`移除人物素材${item.name}`} className="text-ui-caption text-red-300">×</button></div>)}</div>}</div>}
            <div className="mt-3 text-ui-caption leading-relaxed text-text-main/40">同一产品可上传正面、侧面和细节图；添加、删除或更换素材后会创建新的拆解项目，不覆盖历史记录。</div>
          </div>
        </div>
        <div className="mt-3 rounded-btn border-line border-border-line/10 bg-bg-input/30 px-3 py-2 text-ui-caption text-text-main/45">自动准备条件：保存目录、本地视频、产品名称和1–3张产品图。{project ? (ossReady ? ' OSS中转验证完成。' : ' 正在等待OSS中转验证。') : ' 条件完整后自动创建项目。'}</div>
      </section>

      {project && <>
        <div className="flex flex-wrap items-center gap-2 rounded-panel border-line border-border-line/15 bg-bg-panel/55 px-3 py-2">
          <span className="font-black text-text-main/70">{project.productName}</span>
          <span className="text-ui-caption text-text-main/35">原片{project.durationSeconds.toFixed(1)}秒 · 裁头{project.trimStartSeconds}秒/裁尾{project.trimEndSeconds}秒 → 分析{project.analysisDurationSeconds.toFixed(1)}秒 → 成片{project.targetDurationSeconds}秒 · {project.aspectRatio} · {project.videoResolution} · 分镜{project.imageResolution} · 背景声音{project.backgroundAudioEnabled !== false ? '开启' : '关闭'}</span>
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={resetWorkspace} disabled={imageGenerationBusy} className="rounded-btn border-line border-red-400/20 px-3 py-1.5 text-ui-caption font-bold text-red-200/70 disabled:opacity-35">重置</button>
            <button type="button" onClick={() => void persistLocal()} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/55">保存编辑</button>
            <button type="button" onClick={() => void openFolderInExplorer(project.projectRoot)} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/55">打开目录</button>
          </div>
        </div>

        <section className="space-y-3 rounded-panel border-line border-border-line/15 bg-bg-panel/45 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-ui-heading font-black text-text-main/80">2. 视频拆解与关键帧</h3><p className="mt-1 text-ui-caption text-text-main/40">先真实裁剪开头{project.trimStartSeconds}秒、结尾{project.trimEndSeconds}秒，再从{project.analysisDurationSeconds.toFixed(1)}秒有效视频中智能选择最多6个场景。</p></div><div className="flex gap-2">{!ossReady && <button type="button" onClick={() => void retryOssUploads()} disabled={Boolean(busy) || imageGenerationBusy} className="min-h-ui-control rounded-btn border-line border-yellow-400/25 bg-yellow-500/10 px-4 font-black text-yellow-100 disabled:opacity-40">重试OSS</button>}<button type="button" onClick={() => void analyzeProject()} disabled={Boolean(busy) || imageGenerationBusy || !ossReady} className="min-h-ui-control rounded-btn border-line border-secondary/35 bg-secondary/15 px-4 font-black text-secondary disabled:opacity-40">{project.shots.length ? '重新拆解视频' : '开始拆解视频'}</button><button type="button" onClick={() => void persistLocal()} disabled={!project.shots.length || imageGenerationBusy} className="min-h-ui-control rounded-btn border-line border-border-line/20 px-4 font-bold text-text-main/60 disabled:opacity-35">保存修改</button></div></div>
          <StepStatus feedback={visibleStepFeedback('analysis')} />
          {project.shots.length ? project.shots.map(shot => <ShotFrameEditor key={shot.id} shot={shot} previewUrls={previewUrls} productName={project.productName} onPatch={patch => updateShot(shot.id, patch)} />) : <div className="rounded-btn border-line border-dashed border-border-line/20 py-10 text-center text-ui-body text-text-main/30">解析完成后，最多6个场景会显示在这里</div>}
        </section>

        <section className="space-y-3 rounded-panel border-line border-border-line/15 bg-bg-panel/45 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-ui-heading font-black text-text-main/80">3. 生成商品替换分镜图</h3><p className="mt-1 text-ui-caption text-text-main/40">{project.replicationMode === 'structure' ? '使用商品图与单目空间深度图，保持近中远景结构并重新生成场景颜色和材质。' : '使用商品图与原视频关键帧进行语义复刻。'}批量任务并发执行，提交启动间隔2秒。</p></div><button type="button" onClick={() => void generateStoryboard()} disabled={!project.shots.length || Boolean(busy) || imageGenerationBusy} aria-busy={isStoryboardGenerating} className="min-h-ui-control rounded-btn border-line border-primary/30 bg-primary/10 px-4 font-black text-primary disabled:cursor-wait disabled:opacity-35">{isStoryboardGenerating ? `正在生成 ${activeImageGenerationIds.length} 张…` : '生成全部分镜图'}</button></div>
          <StepStatus feedback={visibleStepFeedback('storyboard')} />
          {project.shots.length ? project.shots.map(shot => <SceneImageReview key={shot.id} shot={shot} mode={project.replicationMode} blocked={Boolean(busy)} previewUrls={previewUrls} aspectRatio={project.aspectRatio} imageResolution={project.imageResolution} onGenerate={() => void generateSceneImage(shot.id)} onPatch={patch => updateShot(shot.id, patch)} />) : <div className="rounded-btn border-line border-dashed border-border-line/20 py-8 text-center text-ui-body text-text-main/30">请先拆解视频并确认关键帧</div>}
        </section>

        <section className="space-y-3 rounded-panel border-line border-border-line/15 bg-bg-panel/45 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-ui-heading font-black text-text-main/80">4. 重新生成视频脚本</h3><button type="button" onClick={() => void regenerateScript()} disabled={!allStoryboardImagesReady || Boolean(busy) || Boolean(project.finalArkTaskId)} aria-busy={isVideoScriptGenerating} className="min-h-ui-control rounded-btn border-line border-primary/30 bg-primary/10 px-4 font-black text-primary disabled:cursor-wait disabled:opacity-35">{isVideoScriptGenerating ? '正在生成视频脚本…' : project.scriptGeneratedAt ? '重新生成视频脚本' : '生成视频脚本'}</button></div>
          <StepStatus feedback={visibleStepFeedback('script')} />
          {project.scriptGeneratedAt
            ? project.shots.filter(shot => shot.enabled).map(shot => <VideoScriptReview key={shot.id} project={project} shot={shot} previewUrls={previewUrls} aspectRatio={project.aspectRatio} onPatch={patch => updateShot(shot.id, patch)} />)
            : <div className="rounded-btn border-line border-dashed border-border-line/20 py-8 text-center text-ui-body text-text-main/30">分镜图准备完成后，点击“生成视频脚本”，这里会显示各时间段说明；完整 @图片 视频提示词统一显示在第5步</div>}
        </section>

        <FinalVideoGenerationSection
          project={project}
          previewUrls={previewUrls}
          busy={Boolean(busy)}
          ready={finalVideoReady}
          feedback={visibleStepFeedback('video')}
          onPromptChange={value => patchLocal(current => ({ ...current, finalSeedancePrompt: value }))}
          onPromptBlur={() => void persistLocal()}
          onResetPrompt={() => void commitProject({ ...project, finalSeedancePrompt: buildSeedanceProjectPrompt(project, false) })}
          onGenerate={() => void startVideoGeneration()}
          onRetry={() => void retryFinalVideo()}
        />

        {(project.finalVideoPath || project.finalVideoUrl) && <section ref={finalResultRef} id="video-replication-result" className="scroll-mt-4 rounded-panel border-line border-green-400/25 bg-bg-panel/65 p-4">
          <h3 className="text-ui-heading font-black text-green-200">视频复刻完成</h3>
          {finalPreviewSource
            ? <video src={finalPreviewSource} controls preload="metadata" playsInline aria-label="视频复刻最终成片预览" className="mx-auto mt-3 max-h-[650px] w-full rounded-panel bg-black object-contain" />
            : <div role="status" className="mt-3 rounded-panel bg-black/55 py-16 text-center text-ui-body text-yellow-100/70">视频已生成，正在读取本地预览…</div>}
          {project.finalVideoPath && videoPreviewErrors[project.finalVideoPath] && <div role="alert" className="mt-2 rounded-btn border-line border-red-400/20 bg-red-500/10 px-3 py-2 text-ui-caption text-red-200">本地视频预览失败：{videoPreviewErrors[project.finalVideoPath]}</div>}
          <div className="mt-2 text-ui-caption text-text-main/40">{project.finalVideoPath ? `本地视频：${project.finalVideoPath}` : '当前使用云端临时地址预览，下载完成后会自动切换本地视频。'}</div>
          <div className="mt-3 flex justify-end"><button type="button" onClick={() => void openFolderInExplorer(finalVideoDirectory(project))} disabled={!project.finalVideoPath} className="min-h-ui-control rounded-btn border-line border-green-400/30 bg-green-500/10 px-5 font-black text-green-200 disabled:opacity-40">打开最终视频目录</button></div>
        </section>}
      </>}
      <div ref={bottomAnchorRef} aria-hidden="true" />
      <nav aria-label="页面快速滚动" className="fixed right-4 top-1/2 z-[80] flex -translate-y-1/2 flex-col gap-1 rounded-panel border-line border-secondary/25 bg-bg-panel/90 p-1.5 shadow-panel backdrop-blur">
        <button type="button" onClick={() => topAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} aria-label="快速回到页面顶部" title="回到顶部" className="flex h-9 w-9 items-center justify-center rounded-btn border-line border-border-line/15 bg-bg-input/70 text-lg font-black text-secondary hover:bg-secondary/15">↑</button>
        <button type="button" onClick={() => (finalResultRef.current || bottomAnchorRef.current)?.scrollIntoView({ behavior: 'smooth', block: 'end' })} aria-label="快速前往页面底部或成片预览" title={project?.finalVideoPath || project?.finalVideoUrl ? '查看成片' : '前往底部'} className="flex h-9 w-9 items-center justify-center rounded-btn border-line border-border-line/15 bg-bg-input/70 text-lg font-black text-secondary hover:bg-secondary/15">↓</button>
      </nav>
      {historyOpen && <HistoryModal history={history} onLoad={loadHistoryProject} onClose={() => setHistoryOpen(false)} />}
      {videoHistoryOpen && <VideoHistoryModal history={history} videoUrls={videoUrls} onLoad={item => { loadHistoryProject(item); setVideoHistoryOpen(false); }} onOpenFolder={item => void openFolderInExplorer(finalVideoDirectory(item))} onClose={() => setVideoHistoryOpen(false)} />}
      {cloudTasksOpen && <CloudTasksModal history={history} snapshots={cloudTaskSnapshots} videoUrls={videoUrls} previewErrors={videoPreviewErrors} refreshing={cloudTasksRefreshing} onRefresh={() => void refreshCloudTasks()} onLoad={item => { loadHistoryProject(item); setCloudTasksOpen(false); }} onOpenFolder={item => void openFolderInExplorer(finalVideoDirectory(item))} onClose={() => setCloudTasksOpen(false)} />}
      {cloudPickerOpen && <ReplicationCloudPicker catalog={cloudCatalog} busy={cloudCatalogBusy} error={cloudCatalogError} notice={cloudCatalogNotice} groupType={cloudGroupType} selectedIds={project?.cloudReferences.map(item => item.id) || []} canSelect={Boolean(project)} onGroupType={value => void openCloudPicker(value)} onRefresh={() => void openCloudPicker(cloudGroupType)} onCreateGroup={name => void createCloudPersonGroup(name)} onUpload={groupId => void uploadCloudPersonImages(groupId)} onSelect={asset => void selectCloudReference(asset)} onClose={() => setCloudPickerOpen(false)} />}
    </div>
  );
}

function StepStatus({ feedback }: { feedback: StepFeedback }) {
  if (!feedback.message) return null;
  const presentation = {
    idle: { label: '等待', icon: '○', className: 'border-border-line/15 bg-bg-input/30 text-text-main/45' },
    running: { label: '进行中', icon: '●', className: 'border-secondary/30 bg-secondary/10 text-secondary' },
    success: { label: '成功', icon: '✓', className: 'border-green-400/25 bg-green-500/10 text-green-200' },
    error: { label: '失败', icon: '!', className: 'border-red-400/30 bg-red-500/10 text-red-200' },
  }[feedback.state];
  return <div role={feedback.state === 'error' ? 'alert' : 'status'} aria-live="polite" className={`mt-3 flex items-start gap-2 rounded-btn border-line px-3 py-2 text-ui-body ${presentation.className}`}><span aria-hidden="true" className={feedback.state === 'running' ? 'animate-pulse' : ''}>{presentation.icon}</span><span className="shrink-0 font-black">{presentation.label}</span><span className="min-w-0 break-words opacity-85">{feedback.message}</span></div>;
}

function HistoryModal({ history, onLoad, onClose }: { history: VideoReplicationProject[]; onLoad: (item: VideoReplicationProject) => void; onClose: () => void }) {
  return <div role="dialog" aria-modal="true" aria-label="视频复刻生成历史" className="fixed inset-0 z-[120] flex items-center justify-center bg-black/70 p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-panel border-line border-secondary/25 bg-bg-panel p-4 shadow-panel"><div className="flex items-center justify-between gap-3"><h3 className="text-ui-heading font-black text-text-main">生成历史</h3><button type="button" onClick={onClose} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/60">关闭</button></div><div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">{history.length ? history.map(item => <button key={item.id} type="button" onClick={() => onLoad(item)} className="w-full rounded-btn border-line border-border-line/15 bg-bg-input/45 p-3 text-left hover:border-secondary/30"><div className="truncate text-ui-body font-bold text-text-main/75">{item.productName || item.name}</div><div className="mt-1 text-ui-caption text-text-main/40">目标{item.targetDurationSeconds || 15}秒 · {item.shots.length}场景 · {item.stage} · {new Date(item.updatedAt).toLocaleString()}</div></button>) : <div className="py-12 text-center text-ui-body text-text-main/30">暂无视频复刻历史</div>}</div></div></div>;
}

function CloudTasksModal({ history, snapshots, videoUrls, previewErrors, refreshing, onRefresh, onLoad, onOpenFolder, onClose }: { history: VideoReplicationProject[]; snapshots: Record<string, CloudTaskSnapshot>; videoUrls: Record<string, string>; previewErrors: Record<string, string>; refreshing: boolean; onRefresh: () => void; onLoad: (item: VideoReplicationProject) => void; onOpenFolder: (item: VideoReplicationProject) => void; onClose: () => void }) {
  const tasks = history.filter(item => Boolean(item.finalArkTaskId));
  const statusPresentation = (status: string) => {
    const normalized = status.toLowerCase();
    if (['succeeded', 'success', 'completed'].includes(normalized)) return { label: '生成成功', className: 'bg-green-500/10 text-green-200' };
    if (['failed', 'cancelled', 'expired'].includes(normalized)) return { label: `生成失败 · ${status}`, className: 'bg-red-500/10 text-red-200' };
    if (normalized === 'query_failed') return { label: '查询失败', className: 'bg-red-500/10 text-red-200' };
    if (normalized === 'retrying') return { label: '查询重试中', className: 'bg-yellow-500/10 text-yellow-100' };
    return { label: `生成中 · ${status || 'queued'}`, className: 'bg-secondary/10 text-secondary' };
  };
  return <div role="dialog" aria-modal="true" aria-label="YunDance云端任务" className="fixed inset-0 z-[124] flex items-center justify-center bg-black/75 p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-panel border-line border-yellow-400/25 bg-bg-panel p-4 shadow-panel"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-ui-heading font-black text-text-main">云端任务</h3><p className="mt-1 text-ui-caption text-text-main/40">显示所有已提交的YunDance Task ID。刷新只查询云端状态，不会创建或重复提交任务。</p></div><div className="flex gap-2"><button type="button" onClick={onRefresh} disabled={refreshing || !tasks.length} className="rounded-btn border-line border-yellow-400/25 bg-yellow-500/10 px-3 py-1.5 text-ui-caption font-black text-yellow-100 disabled:opacity-40">{refreshing ? '正在刷新…' : '刷新云端状态'}</button><button type="button" onClick={onClose} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/60">关闭</button></div></div><div className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto custom-scrollbar">{tasks.length ? tasks.map(item => {
    const taskId = item.finalArkTaskId as string;
    const snapshot = snapshots[taskId];
    const status = snapshot?.status || item.finalArkStatus || 'queued';
    const presentation = statusPresentation(status);
    const taskError = snapshot?.error || (['failed', 'cancelled', 'expired', 'retrying'].includes(status) ? item.error : undefined);
    const visibleTaskError = taskError ? videoGenerationErrorText(taskError) : '';
    const localSource = item.finalVideoPath ? videoUrls[item.finalVideoPath] : undefined;
    const localPreviewError = item.finalVideoPath ? previewErrors[item.finalVideoPath] : undefined;
    const remoteSource = snapshot?.videoUrl || item.finalVideoUrl;
    const previewSource = localSource || remoteSource;
    return <article key={`${item.id}-${taskId}`} className="overflow-hidden rounded-panel border-line border-border-line/15 bg-bg-input/35"><div className="flex flex-wrap items-start justify-between gap-3 p-3"><div className="min-w-0"><h4 className="truncate text-ui-body font-black text-text-main/75">{item.productName || item.name}</h4><p className="mt-1 break-all font-mono text-ui-caption text-text-main/45">Task ID：{taskId}</p></div><span className={`shrink-0 rounded-btn px-2 py-1 text-ui-caption font-black ${presentation.className}`}>{presentation.label}</span></div>{previewSource ? <div className="border-y border-border-line/10 bg-black"><video src={previewSource} controls preload="metadata" playsInline aria-label={`${item.productName || item.name}生成视频预览`} className="mx-auto aspect-video max-h-[520px] w-full object-contain" /></div> : localPreviewError ? <div role="alert" className="border-y border-red-400/15 bg-red-500/10 px-4 py-10 text-center text-ui-body text-red-200">本地视频无法预览：{localPreviewError}</div> : item.finalVideoPath ? <div role="status" className="border-y border-border-line/10 bg-black/65 py-12 text-center text-ui-body text-yellow-100/70">正在授权并读取本地视频预览…</div> : <div className="border-y border-border-line/10 bg-black/45 py-10 text-center text-ui-caption text-text-main/30">任务完成并返回视频后可在这里预览</div>}<div className="p-3"><div className="grid gap-2 text-ui-caption text-text-main/45 sm:grid-cols-2 lg:grid-cols-4"><span>模型：{item.seedanceModel}</span><span>{item.targetDurationSeconds}秒 · {item.aspectRatio}</span><span>提交记录：{new Date(item.updatedAt).toLocaleString()}</span><span>{snapshot ? `云端查询：${new Date(snapshot.checkedAt).toLocaleString()}` : '尚未手动刷新云端状态'}</span></div>{visibleTaskError && <div role="alert" className="mt-2 rounded-btn border-line border-red-400/20 bg-red-500/10 px-3 py-2 text-ui-caption text-red-200">失败原因：{visibleTaskError}</div>}{(remoteSource || item.finalVideoPath) && <div className="mt-2 rounded-btn border-line border-green-400/15 bg-green-500/5 px-3 py-2 text-ui-caption text-green-200">{item.finalVideoPath ? `本地视频：${item.finalVideoPath}` : '当前预览来自云端临时地址，主任务轮询会负责下载保存'}</div>}<details className="mt-2 rounded-btn border-line border-border-line/12 bg-bg-panel/45 px-3 py-2"><summary className="cursor-pointer text-ui-caption font-black text-secondary">查看提交提示词</summary><pre className="mt-2 max-h-48 whitespace-pre-wrap break-words font-sans text-ui-caption leading-5 text-text-main/55">{item.scriptGeneratedAt ? buildSeedanceProjectPrompt(item) : '该任务没有保存完整提示词'}</pre></details><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => onLoad(item)} className="rounded-btn border-line border-secondary/25 px-3 py-1.5 text-ui-caption font-black text-secondary">打开项目</button><button type="button" onClick={() => onOpenFolder(item)} disabled={!item.finalVideoPath} className="rounded-btn border-line border-green-400/25 bg-green-500/10 px-3 py-1.5 text-ui-caption font-black text-green-200 disabled:opacity-35">打开视频目录</button></div></div></article>;
  }) : <div className="rounded-btn border-line border-dashed border-border-line/20 py-16 text-center"><div className="text-ui-body font-black text-text-main/45">暂无云端任务</div><p className="mt-1 text-ui-caption text-text-main/30">第5步成功提交YunDance后，任务会显示在这里。</p></div>}</div></div></div>;
}

function VideoHistoryModal({ history, videoUrls, onLoad, onOpenFolder, onClose }: { history: VideoReplicationProject[]; videoUrls: Record<string, string>; onLoad: (item: VideoReplicationProject) => void; onOpenFolder: (item: VideoReplicationProject) => void; onClose: () => void }) {
  const videos = history.filter(item => Boolean(item.finalVideoPath || item.finalVideoUrl));
  return <div role="dialog" aria-modal="true" aria-label="视频复刻成片历史" className="fixed inset-0 z-[122] flex items-center justify-center bg-black/75 p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="flex max-h-[90vh] w-full max-w-5xl flex-col rounded-panel border-line border-green-400/25 bg-bg-panel p-4 shadow-panel"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-ui-heading font-black text-text-main">视频历史</h3><p className="mt-1 text-ui-caption text-text-main/40">只显示已经取得最终视频的项目，共 {videos.length} 条。</p></div><button type="button" onClick={onClose} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/60">关闭</button></div><div className="mt-3 min-h-0 flex-1 overflow-y-auto custom-scrollbar">{videos.length ? <div className="grid gap-3 md:grid-cols-2">{videos.map(item => {
    const source = item.finalVideoPath ? videoUrls[item.finalVideoPath] : item.finalVideoUrl;
    return <article key={item.id} className="overflow-hidden rounded-panel border-line border-border-line/15 bg-bg-input/35"><div className="flex aspect-video items-center justify-center bg-black">{source ? <video src={source} controls preload="metadata" playsInline className="h-full w-full object-contain" /> : <div className="text-ui-body text-yellow-200/70">正在读取本地视频…</div>}</div><div className="space-y-2 p-3"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><h4 className="truncate text-ui-body font-black text-text-main/75">{item.productName || item.name}</h4><p className="mt-1 text-ui-caption text-text-main/40">{item.targetDurationSeconds}秒 · {item.aspectRatio} · {item.videoResolution} · {item.seedanceModel}</p></div><span className="shrink-0 text-[9px] text-text-main/30">{new Date(item.updatedAt).toLocaleString()}</span></div><details className="rounded-btn border-line border-border-line/12 bg-bg-panel/45 px-3 py-2"><summary className="cursor-pointer text-ui-caption font-black text-secondary">查看生成提示词</summary><pre className="mt-2 max-h-48 whitespace-pre-wrap break-words font-sans text-ui-caption leading-5 text-text-main/55">{item.scriptGeneratedAt ? buildSeedanceProjectPrompt(item) : '该历史项目没有保存完整视频提示词'}</pre></details><div className="flex justify-end gap-2"><button type="button" onClick={() => onLoad(item)} className="rounded-btn border-line border-secondary/25 px-3 py-1.5 text-ui-caption font-black text-secondary">打开项目</button><button type="button" onClick={() => onOpenFolder(item)} disabled={!item.finalVideoPath} className="rounded-btn border-line border-green-400/25 bg-green-500/10 px-3 py-1.5 text-ui-caption font-black text-green-200 disabled:opacity-35">打开目录</button></div></div></article>;
  })}</div> : <div className="rounded-btn border-line border-dashed border-border-line/20 py-16 text-center"><div className="text-ui-body font-black text-text-main/45">暂无已生成视频</div><p className="mt-1 text-ui-caption text-text-main/30">任务成功并保存最终视频后，会自动显示在这里。</p></div>}</div></div></div>;
}

function ReplicationCloudPicker({ catalog, busy, error, notice, groupType, selectedIds, canSelect, onGroupType, onRefresh, onCreateGroup, onUpload, onSelect, onClose }: { catalog: ArkSeedanceCloudCatalog | null; busy: boolean; error: string; notice: string; groupType: 'LivenessFace' | 'AIGC'; selectedIds: string[]; canSelect: boolean; onGroupType: (value: 'LivenessFace' | 'AIGC') => void; onRefresh: () => void; onCreateGroup: (name: string) => void; onUpload: (groupId: string) => void; onSelect: (asset: ArkSeedanceCloudAsset) => void; onClose: () => void }) {
  const [newGroupName, setNewGroupName] = useState('');
  const groups = catalog?.groups.filter(group => group.groupType === groupType && group.description !== TEMP_ASSET_GROUP_MARKER) || [];
  const assets = catalog?.assets.filter(asset => asset.groupType === groupType && asset.assetType === 'Image') || [];
  return <div role="dialog" aria-modal="true" aria-label="视频复刻人物选择" className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 p-4" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="flex max-h-[86vh] w-full max-w-5xl flex-col rounded-panel border-line border-secondary/25 bg-bg-panel p-4 shadow-panel">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="text-ui-heading font-black text-text-main">YunDance云端素材</h3><p className="mt-1 text-ui-caption text-text-main/40">ProjectName：{catalog?.projectName || '等待读取'}。{canSelect ? '一个项目只使用同一人物分类，可选择该人物的多张Active图片。' : '当前可查看和上传素材；导入视频和商品图创建项目后即可选择人物。'}</p></div><div className="flex gap-2"><button type="button" onClick={onRefresh} disabled={busy} className="rounded-btn border-line border-secondary/25 px-3 py-1.5 text-ui-caption font-black text-secondary disabled:opacity-40">刷新</button><button type="button" onClick={onClose} className="rounded-btn border-line border-border-line/20 px-3 py-1.5 text-ui-caption font-bold text-text-main/60">关闭</button></div></div>
      <div className="mt-3 flex gap-2"><button type="button" onClick={() => onGroupType('AIGC')} className={`rounded-btn border-line px-3 py-2 text-ui-caption font-black ${groupType === 'AIGC' ? 'border-primary/40 bg-primary/15 text-primary' : 'border-border-line/15 text-text-main/40'}`}>虚拟人</button><button type="button" onClick={() => onGroupType('LivenessFace')} className={`rounded-btn border-line px-3 py-2 text-ui-caption font-black ${groupType === 'LivenessFace' ? 'border-secondary/40 bg-secondary/15 text-secondary' : 'border-border-line/15 text-text-main/40'}`}>已授权真人</button></div>
      {error && <div role="alert" className="mt-3 rounded-btn bg-red-400/10 px-3 py-2 text-ui-caption text-red-300">{error}</div>}
      {notice && <div role="status" aria-live="polite" className="mt-3 rounded-btn border-line border-green-400/20 bg-green-500/10 px-3 py-2 text-ui-caption text-green-200">{notice}</div>}
      {groupType === 'AIGC' && <form className="mt-3 flex flex-wrap gap-2 rounded-btn border-line border-border-line/15 bg-bg-input/30 p-2" onSubmit={event => { event.preventDefault(); if (!newGroupName.trim()) return; onCreateGroup(newGroupName); setNewGroupName(''); }}><input aria-label="新虚拟人分类名称" value={newGroupName} onChange={event => setNewGroupName(event.target.value)} disabled={busy} placeholder="新建虚拟人分类，例如：女装模特A" className="min-h-ui-control min-w-[220px] flex-1 rounded-btn border-line border-border-line/15 bg-bg-panel px-3 text-ui-body text-text-main outline-none focus:border-primary/40 disabled:opacity-40" /><button type="submit" disabled={busy || !newGroupName.trim()} className="min-h-ui-control rounded-btn border-line border-primary/25 bg-primary/10 px-4 text-ui-caption font-black text-primary disabled:opacity-35">新建分类</button></form>}
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto custom-scrollbar">{busy ? <div className="py-16 text-center text-ui-body text-secondary animate-pulse">正在读取人物分类和素材…</div> : groups.length ? <div className="space-y-3">{groups.map(group => {
        const groupAssets = assets.filter(asset => asset.groupId === group.id);
        return <section key={group.id} className="rounded-btn border-line border-border-line/15 bg-bg-input/25 p-3"><div className="flex items-center justify-between gap-3"><div className="min-w-0"><h4 className="truncate text-ui-body font-black text-text-main/75">{group.name || group.id}</h4><p className="mt-0.5 truncate text-ui-caption text-text-main/35">{group.description || `${groupAssets.length}张人物图片`}</p></div><div className="flex shrink-0 items-center gap-2"><span className="rounded bg-primary/10 px-2 py-1 text-[9px] font-black text-primary">{groupType === 'AIGC' ? '虚拟人物' : '授权真人'}</span>{groupType === 'AIGC' && <button type="button" onClick={() => onUpload(group.id)} disabled={busy} className="rounded-btn border-line border-primary/25 bg-primary/10 px-3 py-1.5 text-ui-caption font-black text-primary disabled:opacity-35">上传图片</button>}</div></div>{groupAssets.length ? <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{groupAssets.map(asset => {
          const selected = selectedIds.includes(asset.id);
          const active = asset.status === 'Active';
          return <article key={asset.id} className="rounded-btn border-line border-border-line/15 bg-bg-panel/55 p-2.5"><div className="flex gap-3">{asset.previewUrl ? <img src={asset.previewUrl} alt={asset.name || asset.id} className="h-20 w-16 shrink-0 rounded-btn object-cover" /> : <div className="flex h-20 w-16 shrink-0 items-center justify-center rounded-btn bg-bg-input text-secondary">人</div>}<div className="min-w-0 flex-1"><div className="truncate text-ui-caption font-black text-text-main/70">{asset.name || asset.id}</div><div className={`mt-2 inline-flex rounded px-1.5 py-0.5 text-[9px] font-black ${active ? 'bg-green-400/10 text-green-300' : asset.status === 'Failed' ? 'bg-red-400/10 text-red-300' : 'bg-yellow-400/10 text-yellow-300'}`}>{active ? '可使用' : asset.status === 'Failed' ? '处理失败' : '处理中'}</div></div></div><button type="button" onClick={() => onSelect(asset)} disabled={!canSelect || !active || selected} className="mt-2 min-h-8 w-full rounded-btn border-line border-secondary/25 bg-secondary/10 text-ui-caption font-black text-secondary disabled:opacity-35">{!canSelect ? '创建项目后可选择' : selected ? '已选择' : active ? '选择这张人物图' : '暂不可使用'}</button></article>;
        })}</div> : <div className="mt-3 rounded-btn border-line border-dashed border-border-line/15 py-6 text-center text-ui-caption text-text-main/30">该人物分类暂无图片</div>}</section>;
      })}</div> : <div className="rounded-btn border-line border-dashed border-border-line/20 py-16 text-center text-ui-body text-text-main/30">{groupType === 'AIGC' ? '当前没有虚拟人分类，请在上方先创建分类，再上传图片' : '当前没有已授权真人分类'}</div>}</div>
    </div>
  </div>;
}

function ShotFrameEditor({ shot, previewUrls, productName, onPatch }: { shot: VideoReplicationShot; previewUrls: Record<string, string>; productName: string; onPatch: (patch: Partial<VideoReplicationShot>) => void }) {
  const frame = shot.frameCandidates.find(item => item.filePath === shot.selectedFramePath)
    || shot.frameCandidates.find(item => item.selected)
    || shot.frameCandidates[0];
  return <article className="rounded-panel border-line border-border-line/15 bg-bg-panel/65 p-3"><div className="flex items-center gap-2"><span className="rounded-btn bg-secondary/12 px-2 py-1 font-mono text-ui-caption text-secondary">镜头{shot.index}</span><input aria-label={`镜头${shot.index}名称`} value={shot.title} onChange={event => onPatch({ title: event.target.value })} className="min-w-0 flex-1 bg-transparent font-black text-text-main outline-none" /><span className="rounded-btn border-line border-primary/20 bg-primary/5 px-2 py-1 text-ui-caption font-bold text-primary">目标：{productName}</span><label className="text-ui-caption text-text-main/45"><input type="checkbox" checked={shot.enabled} onChange={event => onPatch({ enabled: event.target.checked })} /> 启用</label></div><div className="mt-3 grid gap-3 xl:grid-cols-[360px_minmax(0,1fr)]"><div><div className="mb-2 text-ui-caption font-bold text-text-main/45">自动选定关键帧 · 最高质量且必须包含待替换商品</div>{frame ? <div className="overflow-hidden rounded-btn border-line border-secondary/60 ring-2 ring-secondary/20">{previewUrls[frame.filePath] && <img alt={`镜头${shot.index}最终关键帧`} src={previewUrls[frame.filePath]} className="aspect-[9/16] w-full object-cover" />}<div className="bg-bg-input/80 px-2 py-1.5 text-ui-caption text-text-main/45">原片 {frame.timestampSeconds.toFixed(2)}s · 清晰度 {Math.round(frame.sharpness)}</div></div> : <div className="flex aspect-[9/16] items-center justify-center rounded-btn border-line border-dashed border-border-line/20 text-ui-caption text-text-main/30">未提取到有效关键帧</div>}</div><div className="grid gap-2 md:grid-cols-2"><label><span className="text-ui-caption text-text-main/40">原片时间范围</span><div className="mt-1 flex gap-2"><input aria-label={`镜头${shot.index}开始时间`} type="number" step="0.1" value={shot.startSeconds} onChange={event => onPatch({ startSeconds: Number(event.target.value) })} className="min-h-ui-control min-w-0 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-2 text-ui-body text-text-main" /><input aria-label={`镜头${shot.index}结束时间`} type="number" step="0.1" value={shot.endSeconds} onChange={event => onPatch({ endSeconds: Number(event.target.value) })} className="min-h-ui-control min-w-0 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-2 text-ui-body text-text-main" /></div></label><div><span className="text-ui-caption text-text-main/40">成片镜头时长</span><div className="mt-1 flex min-h-ui-control items-center rounded-btn border-line border-secondary/20 bg-secondary/5 px-3 text-ui-body font-black text-secondary">{shot.targetDurationSeconds.toFixed(1)}秒</div></div><label className="md:col-span-2"><span className="text-ui-caption text-text-main/40">商品替换定位与融合规则</span><textarea value={shot.productReplacementSpec || ''} onChange={event => onPatch({ productReplacementSpec: event.target.value })} className="mt-1 min-h-28 w-full rounded-btn border-line border-secondary/20 bg-secondary/5 p-2 text-ui-body text-text-main" /></label><label className="md:col-span-2"><span className="text-ui-caption text-text-main/40">画面与动作</span><textarea value={shot.visual} onChange={event => onPatch({ visual: event.target.value })} className="mt-1 min-h-20 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label><label><span className="text-ui-caption text-text-main/40">运镜</span><textarea value={shot.camera} onChange={event => onPatch({ camera: event.target.value })} className="mt-1 min-h-16 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label><label><span className="text-ui-caption text-text-main/40">语音文字</span><textarea value={shot.transcript} onChange={event => onPatch({ transcript: event.target.value })} className="mt-1 min-h-16 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label></div></div></article>;
}

function SceneImageReview({ shot, mode, blocked, previewUrls, aspectRatio, imageResolution, onGenerate, onPatch }: { shot: VideoReplicationShot; mode: ReplicationMode; blocked: boolean; previewUrls: Record<string, string>; aspectRatio: string; imageResolution: string; onGenerate: () => void; onPatch: (patch: Partial<VideoReplicationShot>) => void }) {
  const previewClass = aspectClass(aspectRatio);
  const isGenerating = shot.status === 'image_generating';
  const selectedFrame = shot.frameCandidates.find(item => item.filePath === shot.selectedFramePath)
    || shot.frameCandidates.find(item => item.selected)
    || shot.frameCandidates[0];
  const referencePath = mode === 'structure' ? selectedFrame?.depthMapPath : shot.selectedFramePath;
  return (
    <article className={`rounded-panel border-line bg-bg-panel/65 p-3 ${isGenerating ? 'border-secondary/45' : 'border-border-line/15'}`} aria-busy={isGenerating}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-black text-text-main/70">镜头{shot.index} · {shot.title} <span className="ml-2 text-ui-caption font-normal text-text-main/35">{aspectRatio} · {imageResolution}</span></div>
        <div className="flex gap-2">
          <button type="button" onClick={onGenerate} disabled={isGenerating || blocked} className="rounded-btn border-line border-primary/25 bg-primary/10 px-3 py-1.5 text-ui-caption font-black text-primary disabled:cursor-wait disabled:opacity-50">{isGenerating ? '正在生成…' : shot.sceneImagePath ? '重新生成' : '生成场景图'}</button>
          <label className={`flex items-center gap-1 rounded-btn border-line px-3 py-1.5 text-ui-caption font-black ${shot.sceneImageApproved ? 'border-green-400/30 bg-green-500/10 text-green-200' : 'border-border-line/15 text-text-main/40'}`}><input type="checkbox" checked={shot.sceneImageApproved} disabled={!shot.sceneImagePath || isGenerating} onChange={event => onPatch({ sceneImageApproved: event.target.checked })} /> 审核通过</label>
        </div>
      </div>
      {isGenerating
        ? <div role="status" aria-live="polite" className="mt-2 rounded-btn border-line border-secondary/25 bg-secondary/10 px-3 py-2 text-ui-caption font-bold text-secondary">进行中：正在请求图片模型，请勿重复提交</div>
        : shot.status === 'failed'
          ? <div role="alert" className="mt-2 rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-ui-caption text-red-200">生成失败：{shot.error || '图片模型未返回详细原因'}</div>
          : shot.sceneImagePath
            ? <div role="status" className="mt-2 rounded-btn border-line border-green-400/20 bg-green-500/10 px-3 py-2 text-ui-caption text-green-200">生成成功：分镜图已保存，等待审核确认</div>
            : <div className="mt-2 rounded-btn border-line border-border-line/10 bg-bg-input/25 px-3 py-2 text-ui-caption text-text-main/35">等待生成</div>}
      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <div><div className="mb-1 text-ui-caption text-text-main/40">{mode === 'structure' ? '空间深度图（近亮远暗）' : '原视频关键帧'}</div><div className={`${previewClass} overflow-hidden rounded-btn bg-black`}>{referencePath && previewUrls[referencePath] && <img alt={`镜头${shot.index}${mode === 'structure' ? '空间深度图' : '原视频关键帧'}`} src={previewUrls[referencePath]} className="h-full w-full object-contain" />}</div></div>
        <div><div className="mb-1 text-ui-caption text-text-main/40">商品替换场景图</div><div className={`${previewClass} overflow-hidden rounded-btn bg-black`}>{isGenerating ? <div className="flex h-full items-center justify-center px-4 text-center text-ui-body font-bold text-secondary animate-pulse">正在生成分镜图，请勿重复提交…</div> : shot.sceneImagePath && previewUrls[shot.sceneImagePath] ? <img alt={`镜头${shot.index}商品替换场景图`} src={previewUrls[shot.sceneImagePath]} className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-ui-caption text-text-main/25">等待生成</div>}</div></div>
      </div>
      <label className="mt-3 block"><span className="text-ui-caption font-bold text-text-main/45">中文分镜图提示词</span><textarea value={shot.replacementPrompt} disabled={isGenerating} onChange={event => onPatch({ replacementPrompt: event.target.value, sceneImageApproved: false })} className="mt-1 min-h-24 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main disabled:opacity-50" /></label>
    </article>
  );
}

function VideoScriptReview({ project, shot, previewUrls, aspectRatio, onPatch }: { project: VideoReplicationProject; shot: VideoReplicationShot; previewUrls: Record<string, string>; aspectRatio: string; onPatch: (patch: Partial<VideoReplicationShot>) => void }) {
  const mentions = getSeedanceImageMentions(project, shot.id);
  return <article className="grid gap-3 rounded-panel border-line border-border-line/15 bg-bg-panel/65 p-3 lg:grid-cols-[220px_minmax(0,1fr)]"><div><div className="mb-1 flex items-center justify-between gap-2 text-ui-caption font-bold text-text-main/45"><span>镜头{shot.index} · {shot.targetDurationSeconds.toFixed(1)}秒</span><span className="rounded-btn border-line border-secondary/25 bg-secondary/10 px-2 py-0.5 font-mono text-secondary">{mentions.storyboardMention}</span></div><div className={`${aspectClass(aspectRatio)} overflow-hidden rounded-btn border-line border-secondary/20 bg-black`}>{shot.sceneImagePath && previewUrls[shot.sceneImagePath] ? <img alt={`${mentions.storyboardMention} 镜头${shot.index}分镜图`} src={previewUrls[shot.sceneImagePath]} className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-ui-caption text-text-main/25">等待分镜图</div>}</div></div><div className="grid gap-2 md:grid-cols-2"><label className="md:col-span-2"><span className="text-ui-caption text-text-main/40">该时间段的视频说明（将合入完整视频提示词）</span><textarea value={shot.videoPrompt} onChange={event => onPatch({ videoPrompt: event.target.value })} className="mt-1 min-h-24 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label><label><span className="text-ui-caption text-text-main/40">画面动作</span><textarea value={shot.visual} onChange={event => onPatch({ visual: event.target.value })} className="mt-1 min-h-16 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label><label><span className="text-ui-caption text-text-main/40">运镜与转场</span><textarea value={[shot.camera, shot.transition].filter(Boolean).join('；')} onChange={event => onPatch({ camera: event.target.value })} className="mt-1 min-h-16 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label><label className="md:col-span-2"><span className="text-ui-caption text-text-main/40">人声、旁白与背景声音方案（将用于实际生成）</span><textarea value={shot.transcript} onChange={event => onPatch({ transcript: event.target.value })} className="mt-1 min-h-16 w-full rounded-btn border-line border-border-line/20 bg-bg-input p-2 text-ui-body text-text-main" /></label></div></article>;
}

function FinalVideoGenerationSection({ project, previewUrls, busy, ready, feedback, onPromptChange, onPromptBlur, onResetPrompt, onGenerate, onRetry }: { project: VideoReplicationProject; previewUrls: Record<string, string>; busy: boolean; ready: boolean; feedback: StepFeedback; onPromptChange: (value: string) => void; onPromptBlur: () => void; onResetPrompt: () => void; onGenerate: () => void; onRetry: () => void }) {
  const enabledShots = project.shots.filter(shot => shot.enabled).slice(0, 6);
  const assets = [
    ...project.productImagePaths.slice(0, 3).map((path, index) => ({ path, preview: previewUrls[path], mention: `@图片${index + 1}`, label: `商品图${index + 1}`, uploaded: project.productAssetStatuses[index] === 'Active', source: project.productAssetStatuses[index] || '等待云端入库' })),
    ...project.cloudReferences.map((item, index) => ({ path: item.id, preview: item.previewUrl, mention: `@图片${project.productImagePaths.slice(0, 3).length + index + 1}`, label: `${item.groupType === 'LivenessFace' ? '真人' : '虚拟人'} · ${item.name}`, uploaded: true, source: 'asset://' })),
    ...enabledShots.map(shot => ({ path: shot.sceneImagePath || '', preview: shot.sceneImagePath ? previewUrls[shot.sceneImagePath] : '', mention: getSeedanceImageMentions(project, shot.id).storyboardMention, label: `镜头${shot.index}分镜图`, uploaded: shot.sceneImageAssetStatus === 'Active', source: shot.sceneImageAssetStatus || '等待云端入库' })),
  ];
  const terminalFailure = Boolean(project.finalArkStatus && ['failed', 'cancelled', 'expired'].includes(project.finalArkStatus));
  return <section className="space-y-3 rounded-panel border-line border-border-line/15 bg-bg-panel/45 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-ui-heading font-black text-text-main/80">5. YunDance生成完整视频</h3><p className="mt-1 text-ui-caption text-text-main/40">点击生成后，商品图和分镜图会自动经OSS进入YunDance云端素材；全部Active后以asset://引用并一次提交带声音视频。当前背景声音：{project.backgroundAudioEnabled !== false ? '开启' : '关闭（保留人声/旁白）'}。</p></div><div className="flex gap-2">{terminalFailure && <button type="button" onClick={onRetry} disabled={busy} className="min-h-ui-control rounded-btn border-line border-red-400/25 bg-red-500/10 px-4 font-black text-red-200 disabled:opacity-35">重新生成完整视频</button>}<button type="button" onClick={onGenerate} disabled={!ready || busy || Boolean(project.finalArkTaskId)} className="min-h-ui-control rounded-btn border-line border-primary/30 bg-primary/10 px-4 font-black text-primary disabled:opacity-35">{project.finalArkTaskId ? `任务${project.finalArkStatus ? ` · ${project.finalArkStatus}` : '已提交'}` : `生成完整${project.targetDurationSeconds}秒视频`}</button></div></div><StepStatus feedback={feedback} /><div><div className="mb-2 text-ui-caption font-black text-text-main/50">YunDance参考图片 · 全部使用云端素材 · 共{assets.length}张</div><div className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-9">{assets.map(asset => <div key={`${asset.mention}-${asset.path}`} className="min-w-0"><div className={`${aspectClass(project.aspectRatio)} relative overflow-hidden rounded-btn border-line border-border-line/15 bg-black`}>{asset.preview ? <img src={asset.preview} alt={`${asset.mention} ${asset.label}`} className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-ui-caption text-text-main/25">等待图片</div>}<span className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-black text-white">{asset.mention}</span></div><div className="mt-1 truncate text-center text-ui-caption text-text-main/45">{asset.label}</div><div className={`text-center text-[9px] ${asset.uploaded ? 'text-green-300' : 'text-yellow-300'}`}>{asset.uploaded ? `${asset.source}已就绪` : asset.source}</div></div>)}</div></div>{project.scriptGeneratedAt ? <label className="block"><span className="flex flex-wrap items-center justify-between gap-2 text-ui-caption font-black text-secondary"><span>完整{project.targetDurationSeconds}秒YunDance视频提示词（可编辑，实际提交 · {project.backgroundAudioEnabled !== false ? '含人声与原创背景声音' : '仅人声/必要拟音'}）</span><button type="button" onClick={onResetPrompt} disabled={busy || Boolean(project.finalArkTaskId)} className="rounded-btn border-line border-secondary/25 px-3 py-1 text-ui-caption font-black text-secondary disabled:opacity-35">恢复自动提示词</button></span><textarea value={buildSeedanceProjectPrompt(project)} onChange={event => onPromptChange(event.target.value)} onBlur={onPromptBlur} disabled={busy || Boolean(project.finalArkTaskId)} aria-label={`完整${project.targetDurationSeconds}秒YunDance视频提示词`} className="mt-1 min-h-80 w-full rounded-btn border-line border-secondary/30 bg-secondary/5 p-3 font-mono text-ui-body leading-6 text-text-main disabled:opacity-55" /></label> : <div className="rounded-btn border-line border-dashed border-border-line/20 py-8 text-center text-ui-body text-text-main/30">完成第4步后，这里会生成一条完整视频提示词</div>}{project.finalArkTaskId && <div className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-2 text-ui-caption text-text-main/45">ARK任务：<span className="font-mono">{project.finalArkTaskId}</span> · 状态：{project.finalArkStatus || 'queued'}。当前会自动持续轮询，无需重启软件；关闭后重新打开也可继续。</div>}{project.error && terminalFailure && <div className="text-ui-caption text-red-200/80">{videoGenerationErrorText(project.error)}</div>}</section>;
}
