// App.tsx — Thin orchestrator: state management + component composition
// All UI is delegated to component modules under src/components/

import { useState, useEffect, useRef, useCallback } from 'react';
import './themes/index.css';
import { callTextViaProxy, callImageViaProxy } from './utils/api';
import { compressImageFileForUpload } from './utils/canvas';
import { buildChaojizhitiEndpoint } from './utils/chaojizhiti-endpoint';
import {
  DEFAULT_RUNTIME_CONFIG,
  DEFAULT_VIDEO_MATERIAL_MODEL,
  FIXED_VIDEO_MATERIAL_ENDPOINT,
  WEB_DEMO_MODE,
} from './config/runtime';
import {
  composeBackendPrompt,
  cleanupStagedUploads,
  getPersistedSavePath,
  importGeneratedImageToUpload,
  listRecentOutputImages,
  moveFailedStyleFolders,
  openFolderDialog,
  openImageFilesDialog,
  prepareBatchImages,
  queryNewApiTokenUsageViaBackend,
  revokeTauriFileUrls,
  runBackendImageBatch,
  runBackendTextGeneration,
  savePreviewImage,
  scanBatchProductFolder,
  setPersistedSavePath,
  cancelBackendTextGeneration,
  checkLocalFilesExist,
  stopBackendImageBatch,
  stopBackendImageItem,
  readLocalImageAsDataUrl,
  toTauriFileUrl,
  toTauriFileUrlFast
} from './utils/tauri-bridge';
import type { BackendImageBatchCompleted, BackendImageFailure, BackendImageResult } from './utils/tauri-bridge';
import { isTauri } from './hooks/usePlatform';
import { queryNewApiTokenUsage } from './utils/api';
import { fileToNumberArrayCooperative } from './utils/file-bytes';
import { logRuntime } from './utils/runtime-logger';

import type { BatchProductStyle, ImageItem, ApiConfig, UploadMode, LabelMode, ThemeId, ImageOutputFormat, ImageQuality, GenerationMode, GeneratedPreviewItem, PreviewTaskItem, ReferenceImageRole } from './types';

type AppendImageInput = File | { file: File; referenceRole?: ReferenceImageRole };
type QueuedSmartGenerationRequest = {
  request: SmartGenerationRunRequest;
  index: number;
  total: number;
};
type BatchPreprocessQueueJob = {
  path: string;
  requestId: string;
  resolve: (path: string) => void;
  reject: (error: Error) => void;
};

import Sidebar, { type TaskStats } from './components/sidebar/Sidebar';
import UploadPanel from './components/upload/UploadPanel';
import PreviewPanel from './components/preview/PreviewPanel';
import type { GenerationLogSession } from './components/preview/PreviewPanel';
import FullscreenLightbox from './components/preview/FullscreenLightbox';
import RightPanel from './components/params/RightPanel';
import SettingsModal, { type ModelSettingsTab } from './components/settings/SettingsModal';
import ChatPanel from './components/chat/ChatPanel';
import RetouchPanel from './components/retouch/RetouchPanel';
import VideoWorkspace from './components/video/VideoWorkspace';
import AuthExitNotice from './components/auth/AuthExitNotice';
import ReferenceWorkbenchPage from './features/reference-workbench/ReferenceWorkbenchPage';
import {
  isVideoTabInDevelopment,
  VIDEO_DEVELOPMENT_MESSAGE,
  type VideoWorkspaceTab,
} from './components/video/types';
import type { ReferenceExportPayload } from './features/reference-workbench/types';
import ImageMarkupModal, { type MarkupGeneratedImage } from './components/retouch/ImageMarkupModal';
import ScheduleModal, { type ScheduleConfig } from './components/schedule/ScheduleModal';
import TokenUsageDetailModal from './components/params/TokenUsageDetailModal';
import PromptArea from './components/prompt/PromptArea';
import SkillPanel from './components/skills/SkillPanel';
import type { CustomPrompt } from './components/skills/SkillPanel';
import type { ClothingTryOnPromptDraft } from './components/skills/quick-template-prompts';
import {
  customTemplateUsesBackgroundReferenceImage,
  customTemplateUsesPersonReferenceImage,
  type CustomTemplateDefinition,
} from './components/skills/custom-template-model';
import SkillEditorModal from './components/skills/SkillEditorModal';
import { getAllSkills, buildSkillPrompt, saveSkill, normalizeSkill } from './utils/skill-manager';
import { getSectionPrompt, getResolvedSectionEnhance } from './data/section-prompts';
import type { Skill } from './types/skill';
import { getGptImageSize, getSupportedAspectRatios } from './utils/gpt-image-size';
import { getFixedTemplate, isFixedTemplateFieldVisible, type FixedTemplateDefinition } from './data/fixed-templates';
import {
  resolveActiveSmartGenerationRequests,
  validateActiveSmartGenerationSelection,
  type SmartGenerationRunRequest,
  type SmartTemplateReferenceImage,
} from './features/smart-generation/smart-generation-runner';
import {
  BATCH_REQUEST_INTERVAL_MS,
  MAX_BATCH_PRODUCT_IMAGES_PER_STYLE,
  MAX_REFERENCE_IMAGES_PER_REQUEST,
  buildBatchPreflightLogLines,
  buildBatchProductStyles,
  buildBatchStylePromptInput,
  buildBatchStyleTaskDetail,
  buildCompletionLogLine,
  buildStyleCompletionLogLines,
  clampBatchThreadCount,
  mapWithConcurrency,
} from './features/batch-generation/batch-utils';
import { createBatchPromptBuilder } from './features/batch-generation/batch-prompt-builder';
import {
  appendGenerationLogLine,
  appendUniqueImages,
  appendUniquePaths,
  buildLogSummaryLine,
  buildReferenceIndexLabel,
  buildRetryLogLine,
  compactPreviewItems,
  createRequestId,
  extractFailureCode,
  formatDurationSeconds,
  getPathDirLeaf,
  getPathLeaf,
  isLocalPathInsideDir,
  normalizeGeneratedImageSourcePath,
  prependImageIndexDirective,
  shouldBuildImageIndexGrid,
  summarizeDebugInlineImages,
  summarizeDebugPaths,
  stringifyGenerationError,
  upsertGenerationLogSession,
} from './features/image-generation/image-generation-utils';
import {
  buildRetryImageBatchRequest,
  buildRetrySnapshot,
  createImageGenerationPromptSnapshot,
  createPromptSnapshotHash,
  createPreviewTasks,
  createRetryPreviewTask,
  type ImageGenerationPromptSnapshot,
  type ImageGenerationPromptSnapshotSource,
  type PreviewTaskRetrySnapshot,
} from './features/image-generation/preview-task-utils';
import {
  buildImageIndexGridForItems,
  buildImageIndexGridForPaths,
  dataUrlToFile,
  prepareImageForModel,
  stageUploadedImageFile,
  stageUploadedImageFiles,
  stageUploadedImagePaths,
} from './features/image-generation/upload-staging';
import { useImageGenerationJobs } from './features/image-generation/use-image-generation-jobs';
import { useI18n } from './i18n';

const API_CONFIG_STORAGE_KEY = 'guanghe_api_config';
const SELECTED_MODELS_STORAGE_KEY = 'guanghe_selected_models';
const IMAGE_QUALITY_STORAGE_KEY = 'guanghe_image_quality';
const IMAGE_OUTPUT_FORMAT_STORAGE_KEY = 'guanghe_image_output_format';
const GENERATION_MODE_STORAGE_KEY = 'guanghe_generation_mode';
const GENERATED_IMAGES_HISTORY_STORAGE_KEY = 'guanghe_generated_images_history';
const GENERATED_IMAGE_PATHS_STORAGE_KEY = 'guanghe_generated_image_paths';
const GENERATED_LOGS_HISTORY_STORAGE_KEY = 'guanghe_generation_logs_history';
const SCHEDULE_CONFIG_STORAGE_KEY = 'guanghe_schedule_config';
const MAX_PERSISTED_GENERATED_IMAGES = 100;
const MAX_PERSISTED_GENERATION_LOGS = 1000;
const SMART_TEMPLATE_SUBMISSION_INTERVAL_MS = 2000;
const BATCH_TASK_START_INTERVAL_MS = 2000;
const BATCH_PREPROCESS_CONCURRENCY = 3;
const BATCH_PREPROCESS_CACHE_MAX_BYTES = 20 * 1024 * 1024 * 1024;
const UPLOAD_READY_WAIT_TIMEOUT_MS = 180 * 1000;
const LEFT_WORKSPACE_SPLIT_STORAGE_KEY = 'guanghe_left_workspace_split';

const loadLeftWorkspaceSplit = () => {
  try {
    const raw = Number(localStorage.getItem(LEFT_WORKSPACE_SPLIT_STORAGE_KEY));
    if (Number.isFinite(raw)) return Math.min(72, Math.max(38, raw));
  } catch {
    // Ignore broken localStorage values and use the default split.
  }
  return 56;
};

const getSmartGenerationRunLabel = (request?: SmartGenerationRunRequest | null) => {
  if (!request) return '智能模板';
  if (request.itemId === 'quick-clothing-try-on') return '服装换装模板';
  if (request.itemId.startsWith('fixed:')) return '固定模板';
  if (request.itemId.startsWith('free-preset:')) return '预设提示词';
  switch (request.type) {
    case 'main':
      return '智能主图';
    case 'detail':
      return '智能详情页';
    case 'poster':
      return '智能海报';
    case 'white':
      return '智能白底图';
    case 'custom':
      return '智能自定义';
    default:
      return '智能模板';
  }
};

const mergeCustomPromptWithUserPrompt = (presetPrompt: string, userPrompt: string) => {
  const preset = presetPrompt.trim();
  const supplement = userPrompt.trim();
  if (!supplement) return preset;
  return `${preset}\n\n【用户补充要求】\n${supplement}`;
};

const buildCustomPromptGenerationRequest = (
  prompt: CustomPrompt,
  userPrompt: string,
  imageModel: string,
  textModel: string,
  aspectRatio: string,
  resolution: string,
): SmartGenerationRunRequest => ({
  itemId: `free-preset:${prompt.id}`,
  title: prompt.name,
  type: 'custom',
  promptRole: 'final',
  prompt: mergeCustomPromptWithUserPrompt(prompt.content, userPrompt),
  imageModel,
  textModel,
  aspectRatio,
  resolution,
  templateReferenceImages: [],
});

const DEFAULT_API_CONFIG: ApiConfig = DEFAULT_RUNTIME_CONFIG;
const STAGED_UPLOAD_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
const STAGED_UPLOAD_MAX_AGE_SECS = 3 * 60 * 60;

const DEFAULT_SCHEDULE_CONFIG: ScheduleConfig = {
  enabled: false,
  delayMinutes: 60,
  nextRunAtMs: Date.now() + 60 * 60 * 1000,
  runCount: 0,
};

const loadScheduleConfig = (): ScheduleConfig => {
  try {
    const raw = localStorage.getItem(SCHEDULE_CONFIG_STORAGE_KEY);
    if (!raw) return DEFAULT_SCHEDULE_CONFIG;
    const parsed = JSON.parse(raw) as Partial<ScheduleConfig>;
    const legacyInterval = Number((parsed as Partial<ScheduleConfig> & { intervalMinutes?: number }).intervalMinutes);
    const delayMinutes = Math.min(1440, Math.max(1, Math.floor(Number(parsed.delayMinutes) || legacyInterval || 60)));
    return {
      enabled: Boolean(parsed.enabled),
      delayMinutes,
      nextRunAtMs: Number(parsed.nextRunAtMs) > Date.now() ? Number(parsed.nextRunAtMs) : Date.now() + delayMinutes * 60 * 1000,
      lastRunAtMs: Number(parsed.lastRunAtMs) || undefined,
      runCount: Math.max(0, Math.floor(Number(parsed.runCount) || 0)),
    };
  } catch {
    return DEFAULT_SCHEDULE_CONFIG;
  }
};

const formatScheduleCountdown = (targetMs: number, nowMs = Date.now()): string => {
  const totalSeconds = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedMinutes = String(minutes).padStart(2, '0');
  const paddedSeconds = String(seconds).padStart(2, '0');
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${paddedMinutes}:${paddedSeconds}`;
  }
  return `${paddedMinutes}:${paddedSeconds}`;
};

const scheduleRevokeObjectUrl = (url?: string) => {
  if (!url?.startsWith('blob:')) return;
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
};

const dataUrlToTemplateReferenceFile = (dataUrl: string, filename: string): File | null => {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/);
  if (!match) return null;
  const mimeType = match[1] || 'image/png';
  const isBase64 = Boolean(match[2]);
  const data = match[3] || '';
  const binary = isBase64 ? atob(data) : decodeURIComponent(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], filename, { type: mimeType });
};

const uniqueSmartTemplateReferenceImages = (requests: Array<SmartGenerationRunRequest | null | undefined>) => {
  const seen = new Set<string>();
  const images: SmartTemplateReferenceImage[] = [];
  requests.forEach(request => {
    request?.templateReferenceImages.forEach(image => {
      const sourceKey = image.imagePath || image.imageSrc || '';
      const key = `${image.role}:${image.fileName}:${sourceKey.length}:${sourceKey.slice(-120)}`;
      if (seen.has(key)) return;
      seen.add(key);
      images.push(image);
    });
  });
  return images;
};

const prepareSmartTemplateReferenceImages = async (
  images: SmartTemplateReferenceImage[],
  requestId: string,
): Promise<ImageItem[]> => {
  const prepared: ImageItem[] = [];
  for (const image of images) {
    if (image.imagePath && isTauri()) {
      const dataUrl = await readLocalImageAsDataUrl(image.imagePath);
      const rawFile = dataUrlToTemplateReferenceFile(dataUrl, image.fileName);
      if (!rawFile) continue;
      prepared.push({
        id: `${requestId}-${image.role}-${prepared.length + 1}`,
        url: await toTauriFileUrl(image.imagePath),
        file: rawFile,
        relativePath: image.fileName,
        referenceRole: image.role,
        tempFilePath: image.imagePath,
        processingStatus: 'ready',
      });
      continue;
    }
    if (!image.imageSrc) continue;
    const rawFile = dataUrlToTemplateReferenceFile(image.imageSrc, image.fileName);
    if (!rawFile) continue;
    const file = await compressImageFileForUpload(rawFile);
    let tempFilePath: string | undefined;
    if (isTauri()) {
      const staged = await stageUploadedImageFile(`${requestId}-${image.role}`, 'smart-template-reference', file);
      tempFilePath = staged.filePath;
    }
    prepared.push({
      id: `${requestId}-${image.role}-${prepared.length + 1}`,
      url: image.imageSrc,
      file,
      relativePath: file.name,
      referenceRole: image.role,
      tempFilePath,
      processingStatus: 'ready',
    });
  }
  return prepared;
};

const getSmartTemplateReferenceLabel = (role: SmartTemplateReferenceImage['role'], index: number) => {
  if (role === 'personReference') return '人物参考图';
  if (role === 'backgroundReference') return '背景参考图';
  return `参考图${index + 1}`;
};

const parseModelList = (models: string) =>
  models.split(',').map(model => model.trim()).filter(Boolean);

const firstModel = (models: string, fallback: string) =>
  parseModelList(models)[0] || fallback;

const resolveDetailStyleDirective = (
  skill: Skill | null,
  selectedStyle: string,
  customStyle: string,
): string => {
  const effectiveStyle = selectedStyle === '✏️ 自定义输入' ? customStyle.trim() : selectedStyle.trim();
  if (!effectiveStyle || effectiveStyle.startsWith('🤖')) {
    return '';
  }

  const matchedStyle = skill?.detailStylePrompts?.find(style => style.name === effectiveStyle);
  if (matchedStyle) {
    return `DETAIL PAGE STYLE RULE: 当前整套详情页系列必须统一采用“${matchedStyle.name}”。风格要求：${matchedStyle.prompt}`;
  }

  return `DETAIL PAGE STYLE RULE: 当前整套详情页系列必须统一采用以下自定义风格要求：${effectiveStyle}`;
};

const loadApiConfig = (): ApiConfig => {
  try {
    const raw = localStorage.getItem(API_CONFIG_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_API_CONFIG,
        endpoint: buildChaojizhitiEndpoint(DEFAULT_API_CONFIG.endpoint),
        imageEndpoint: buildChaojizhitiEndpoint(DEFAULT_API_CONFIG.imageEndpoint || DEFAULT_API_CONFIG.endpoint),
      };
    }

    const saved = JSON.parse(raw) as Partial<ApiConfig>;
    const merged = {
      ...DEFAULT_API_CONFIG,
      ...Object.fromEntries(
        Object.entries(saved).filter(([, value]) => typeof value === 'string')
      ),
    };
    return {
      ...merged,
      endpoint: buildChaojizhitiEndpoint(merged.endpoint),
      imageEndpoint: buildChaojizhitiEndpoint(
        typeof saved.imageEndpoint === 'string' && saved.imageEndpoint.trim()
          ? saved.imageEndpoint
          : merged.endpoint
      ),
      imageApiKey: typeof saved.imageApiKey === 'string'
        ? saved.imageApiKey
        : merged.apiKey,
      videoMaterialEndpoint: FIXED_VIDEO_MATERIAL_ENDPOINT,
      videoMaterialModel: merged.videoMaterialModel.trim() || DEFAULT_VIDEO_MATERIAL_MODEL,
    };
  } catch {
    return {
      ...DEFAULT_API_CONFIG,
      endpoint: buildChaojizhitiEndpoint(DEFAULT_API_CONFIG.endpoint),
      imageEndpoint: buildChaojizhitiEndpoint(DEFAULT_API_CONFIG.imageEndpoint || DEFAULT_API_CONFIG.endpoint),
    };
  }
};

const loadSelectedModels = (config: ApiConfig) => {
  const fallbackImageModel = firstModel(config.imageModel, DEFAULT_API_CONFIG.imageModel);
  const fallbackTextModel = firstModel(config.textModel, DEFAULT_API_CONFIG.textModel);
  const fallbackVideoModel = firstModel(config.videoModel, DEFAULT_API_CONFIG.videoModel);

  try {
    const raw = localStorage.getItem(SELECTED_MODELS_STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) : {};
    return {
      imageModel: typeof saved.imageModel === 'string' ? saved.imageModel : fallbackImageModel,
      textModel: typeof saved.textModel === 'string' ? saved.textModel : fallbackTextModel,
      videoModel: typeof saved.videoModel === 'string' ? saved.videoModel : fallbackVideoModel,
    };
  } catch {
    return { imageModel: fallbackImageModel, textModel: fallbackTextModel, videoModel: fallbackVideoModel };
  }
};

const looksLikeUrl = (value: string) => /^https?:\/\//i.test(value.trim()) || value.includes('/');

const loadGeneratedImagesHistory = (): GeneratedPreviewItem[] => {
  if (isTauri()) return [];
  try {
    const raw = localStorage.getItem(GENERATED_IMAGES_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is GeneratedPreviewItem =>
          item &&
          typeof item.previewUrl === 'string' &&
          (
            !item.previewUrl.includes('asset.localhost') ||
            typeof item.fullFilePath === 'string'
          ) &&
          (!('fullUrl' in item) || typeof item.fullUrl === 'string')
        )
      : [];
  } catch {
    return [];
  }
};

const loadGeneratedImagePathHistory = (): string[] => {
  if (!isTauri()) return [];
  try {
    const raw = localStorage.getItem(GENERATED_IMAGE_PATHS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
};

const loadGenerationLogsHistory = (): GenerationLogSession[] => {
  try {
    const raw = localStorage.getItem(GENERATED_LOGS_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is GenerationLogSession =>
        item &&
        typeof item.id === 'string' &&
        typeof item.startedAtMs === 'number' &&
        typeof item.promptPreview === 'string' &&
        typeof item.model === 'string' &&
        typeof item.aspectRatio === 'string' &&
        typeof item.resolution === 'string' &&
        (item.lines === undefined || Array.isArray(item.lines))
      )
      .map(item => ({
        ...item,
        lines: Array.isArray(item.lines)
          ? item.lines.map((line, index) => {
              if (typeof line === 'string') {
                return {
                  timestampMs: item.startedAtMs + index,
                  text: line,
                };
              }
              if (line && typeof line === 'object' && typeof line.text === 'string') {
                return {
                  timestampMs: typeof line.timestampMs === 'number' ? line.timestampMs : item.startedAtMs + index,
                  text: line.text,
                };
              }
              return {
                timestampMs: item.startedAtMs + index,
                text: String(line),
              };
            })
          : [],
      }));
  } catch {
    return [];
  }
};

const escapePromptJsonString = (value: string) => JSON.stringify(value).slice(1, -1);

const isFixedFieldEnabled = (values: Record<string, string>, key: string) =>
  values[`__enabled_${key}`] === '1';

const isFixedFieldSmart = (values: Record<string, string>, key: string) =>
  values[`__smart_${key}`] === '1';

const getFixedSmartInstruction = (label: string) =>
  `请在电商广告场景中，根据产品图、产品名称和用户补充要求自行理解并补全「${label}」；将它作为画面中的对应广告创意要素使用，表达要准确、简洁、符合商品真实特征，不要虚构夸张功效，不需要文字模型预处理。`;

const normalizeFixedTemplateValues = (
  template: FixedTemplateDefinition,
  values: Record<string, string>
) => {
  const templateFieldKeys = new Set(template.fields.map(field => field.key));
  const templateMetaKeys = new Set(
    template.fields.flatMap(field => [`__enabled_${field.key}`, `__smart_${field.key}`])
  );
  const scopedOptionalKeys = ['focusPoint', 'headline', 'subheadline', 'promoInfo', 'ctaText'];
  const next = { ...values };
  for (const key of scopedOptionalKeys) {
    if (!templateFieldKeys.has(key)) {
      next[key] = '';
      next[`__enabled_${key}`] = '';
      next[`__smart_${key}`] = '';
    }
  }
  for (const key of Object.keys(next)) {
    if ((key.startsWith('__enabled_') || key.startsWith('__smart_')) && !templateMetaKeys.has(key)) {
      next[key] = '';
    }
  }
  for (const field of template.fields) {
    if (field.enableToggle && !isFixedFieldEnabled(values, field.key)) {
      next[field.key] = '';
    } else if (field.enableToggle && isFixedFieldSmart(values, field.key)) {
      next[field.key] = getFixedSmartInstruction(field.label);
    }
  }
  return next;
};

const buildFixedTemplatePrompt = (
  template: FixedTemplateDefinition,
  values: Record<string, string>,
  userInput: string,
  aspectRatio: string,
  resolution: string
) => {
  const effectiveValues = normalizeFixedTemplateValues(template, values);
  const normalizedName = escapePromptJsonString(effectiveValues.productName?.trim() || '');
  const normalizedBrand = escapePromptJsonString(effectiveValues.brandName?.trim() || '无');
  const normalizedHeadline = escapePromptJsonString(effectiveValues.headline?.trim() || '无');
  const normalizedSubheadline = escapePromptJsonString(effectiveValues.subheadline?.trim() || '无');
  const normalizedFocusPoint = escapePromptJsonString(effectiveValues.focusPoint?.trim() || '无');
  const normalizedPromoInfo = escapePromptJsonString(effectiveValues.promoInfo?.trim() || '无');
  const normalizedCtaText = escapePromptJsonString(effectiveValues.ctaText?.trim() || '无');
  const normalizedExtraRequirement = escapePromptJsonString(effectiveValues.extraRequirement?.trim() || '无');
  const normalizedUserInput = escapePromptJsonString(userInput.trim() || '无');
  const normalizedAspectRatio = escapePromptJsonString(aspectRatio);
  const normalizedResolution = escapePromptJsonString(resolution);
  const templateFieldValues = template.fields
    .filter(field => isFixedTemplateFieldVisible(field, effectiveValues, template.fields))
    .map(field => {
      const rawValue = effectiveValues[field.key]?.trim() || field.default || '';
      const value = rawValue === '自定义'
        ? effectiveValues[`__custom_${field.key}`]?.trim() || rawValue
        : rawValue;
      return {
        key: field.key,
        label: field.label,
        value: value || '无',
      };
    });
  const normalizedTemplateFields = JSON.stringify(templateFieldValues, null, 4);
  return `{
  "任务": "${escapePromptJsonString(template.name)}",
  "模式": "固定生成",
  "模板": "${escapePromptJsonString(template.id)}",
  "产品": {
    "名称": "${normalizedName}",
    "品牌": "${normalizedBrand}",
    "核心卖点": "${normalizedFocusPoint}",
    "主标题": "${normalizedHeadline}",
    "副标题": "${normalizedSubheadline}",
    "促销信息": "${normalizedPromoInfo}",
    "行动按钮": "${normalizedCtaText}"
  },
  "模板字段": ${normalizedTemplateFields},
  "输入": {
    "参考图": "如有上传则必须严格参考",
    "提取内容": "仅产品本体",
    "忽略内容": "人物、背景、道具、场景、文字信息",
    "用户补充要求": "${normalizedUserInput}",
    "模板补充要求": "${normalizedExtraRequirement}",
    "优先级": "用户补充要求最高，其次参考图真实外观，其次本模板规则"
  },
  "输出": {
    "类型": "${escapePromptJsonString(template.name)}",
    "数量": 1,
    "主体数量": 1,
    "主体类型": "单个完整产品",
    "比例": "${normalizedAspectRatio}",
    "分辨率": "${normalizedResolution}"
  },
  "专家策略": {
    "一致性": "严格保持上传产品图中的产品外观、结构、颜色、材质、比例、标签位置和关键识别点",
    "商业性": "画面必须服务电商转化，主体清晰、卖点明确、构图稳定、质感高级",
    "生产稳定性": "避免开放式幻想，不添加与商品无关的元素，不改变产品真实身份"
  },
  "背景": {
    "要求": "根据模板目标选择白底、品牌色背景、棚拍背景或高级商业广告背景，但不能喧宾夺主"
  },
  "广告版式": {
    "要求": "如果提供主标题、副标题、促销信息或行动按钮，必须形成清晰可读的广告文字层级，不能乱码或堆字",
    "完成度": "成图应像真实电商广告设计稿，不是简单产品放置"
  },
  "光照": {
    "类型": "专业商业摄影灯光",
    "要求": "主体边缘清晰，材质层次明显，反射克制真实，避免脏光和过曝"
  },
  "构图": {
    "主体": "产品必须是画面第一视觉中心",
    "完整性": "产品完整展示，不缺失关键部分，不生成重复主体",
    "版式": "根据模板目标安排广告留白、卖点区或套图统一节奏"
  },
  "强约束": {
    "主体唯一": true,
    "产品不变形": true,
    "颜色不偏离参考图": true,
    "禁止水印": true,
    "禁止乱码文字": true,
    "禁止低质感": true
  },
  "禁止项": [
    "产品变形",
    "多个无关主体",
    "错乱文字",
    "水印",
    "低清晰度",
    "AI瑕疵",
    "不相关道具",
    "背景抢主体",
    "比例错误",
    "颜色明显偏离参考图"
  ],
  "执行要求": "直接生成可商用电商图片。不要解释，不要输出JSON，不要添加说明文字，只输出最终画面。"
}`;
};

const persistWebGeneratedImages = (images: GeneratedPreviewItem[]) => {
  const candidates = [100, 80, 60, 40, 20, 10, 5, 0];
  for (const limit of candidates) {
    try {
      const payload = JSON.stringify(images.slice(0, limit));
      localStorage.setItem(GENERATED_IMAGES_HISTORY_STORAGE_KEY, payload);
      return;
    } catch (error) {
      if (limit === 0) {
        console.warn('⚠️ 预览图历史写入 localStorage 失败，已放弃持久化:', error);
      }
    }
  }
};

const persistDesktopImagePaths = (paths: string[]) => {
  try {
    localStorage.setItem(
      GENERATED_IMAGE_PATHS_STORAGE_KEY,
      JSON.stringify(paths.slice(0, MAX_PERSISTED_GENERATED_IMAGES))
    );
  } catch (error) {
    console.warn('⚠️ 桌面端预览路径历史写入失败:', error);
  }
};

const buildDesktopPreviewItem = async (
  filePath: string
): Promise<GeneratedPreviewItem | null> => {
  const fullUrl = await toTauriFileUrl(filePath).catch((error) => {
    console.warn('⚠️ 桌面端预览构建失败:', filePath, error);
    return '';
  });
  return fullUrl
    ? {
        previewUrl: fullUrl,
        fullUrl,
        fullFilePath: filePath,
      }
    : null;
};

export default function App() {
  const { t } = useI18n();

  // ── Core State ──
  const [activeTab, setActiveTab] = useState('image');
  const [activeVideoTab, setActiveVideoTab] = useState<VideoWorkspaceTab>('analyze');
  const [aspectRatio, setAspectRatio] = useState('1:1');
  const [resolution, setResolution] = useState('2K');
  const [imageCount, setImageCount] = useState(1);
  const [generationMode, setGenerationMode] = useState<GenerationMode>(() => {
    const raw = localStorage.getItem(GENERATION_MODE_STORAGE_KEY);
    return raw === 'single' || raw === 'concurrent' ? raw : 'single';
  });
  const [theme, setTheme] = useState<ThemeId>('electrolyte-pulse');
  const [imageQuality] = useState<ImageQuality>(() => {
    const raw = localStorage.getItem(IMAGE_QUALITY_STORAGE_KEY);
    return raw === 'low' || raw === 'medium' || raw === 'high' ? raw : 'low';
  });
  const [imageOutputFormat] = useState<ImageOutputFormat>(() => {
    const raw = localStorage.getItem(IMAGE_OUTPUT_FORMAT_STORAGE_KEY);
    return raw === 'jpeg' ? 'jpeg' : 'png';
  });

  // ── Upload State ──
  const [productImages, setProductImages] = useState<ImageItem[]>([]);
  const [referenceImages, setReferenceImages] = useState<ImageItem[]>([]);
  const productImagesRef = useRef<ImageItem[]>([]);
  const referenceImagesRef = useRef<ImageItem[]>([]);
  const [batchProductStyles, setBatchProductStyles] = useState<BatchProductStyle[]>([]);
  const [uploadMode, setUploadMode] = useState<UploadMode>('single');
  const [labelMode] = useState<LabelMode>('fixed');
  const [isScheduleOpen, setIsScheduleOpen] = useState(false);
  const [scheduleConfig, setScheduleConfig] = useState<ScheduleConfig>(() => loadScheduleConfig());
  const [scheduleNowMs, setScheduleNowMs] = useState(Date.now());
  const [completedProductStyles, setCompletedProductStyles] = useState<string[]>([]);
  const [failedProductStyles, setFailedProductStyles] = useState<string[]>([]);
  const [batchProductStyleFilter, setBatchProductStyleFilter] = useState<'all' | 'success' | 'failed'>('all');
  const [useBatchParameterFile, setUseBatchParameterFile] = useState(false);
  const [useBatchReferenceFolder, setUseBatchReferenceFolder] = useState(false);
  const [taskStats, setTaskStats] = useState<TaskStats>({ total: 0, completed: 0, pending: 0, queued: 0, failed: 0 });
  const [threadCount, setThreadCount] = useState(1);

  // ── Generation State ──
  const [generatedImages, setGeneratedImages] = useState<GeneratedPreviewItem[]>(() => loadGeneratedImagesHistory());
  const [previewTasks, setPreviewTasks] = useState<PreviewTaskItem[]>([]);
  const [generationLogs, setGenerationLogs] = useState<GenerationLogSession[]>(() => loadGenerationLogsHistory());
  const [isGenerating, setIsGenerating] = useState(false);
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const [promptText, setPromptText] = useState('');
  const [aiAnalysisStatus, setAiAnalysisStatus] = useState<'idle' | 'analyzing' | 'done'>('idle');
  const [, setAiGeneratedPrompt] = useState('');
  const [markupImage, setMarkupImage] = useState<ImageItem | null>(null);
  const [markupSource, setMarkupSource] = useState<'upload' | 'preview'>('upload');
  const [markupGeneratedImages, setMarkupGeneratedImages] = useState<MarkupGeneratedImage[]>([]);
  const [isMarkupGenerating, setIsMarkupGenerating] = useState(false);
  const [generateCooldownActive, setGenerateCooldownActive] = useState(false);
  const generateSubmitLockedRef = useRef(false);
  const markupBatchIdRef = useRef<string | null>(null);
  const previewTaskRetryRequestsRef = useRef<Map<string, PreviewTaskRetrySnapshot>>(new Map());
  const retryFailedStyleNamesRef = useRef<Set<string> | null>(null);
  const batchChildBatchIdsRef = useRef<Map<string, Set<string>>>(new Map());
  const batchPreprocessQueueRef = useRef<BatchPreprocessQueueJob[]>([]);
  const batchPreprocessActiveCountRef = useRef(0);
  const batchPreprocessStoppedRef = useRef(false);
  const batchPreprocessResultRef = useRef<Map<string, string>>(new Map());
  const batchPreprocessPromiseRef = useRef<Map<string, Promise<string>>>(new Map());
  const queuedSmartGenerationRequestRef = useRef<QueuedSmartGenerationRequest | null>(null);
  const smartGenerationQueueTimersRef = useRef<number[]>([]);
  const {
    activeImageBatchProgressRef,
    activeImageGenerationCountRef,
    activeImageJobsRef,
    beginImageGenerationJob,
    cancelActiveTextRequestsForBatch,
    finishImageGenerationJob,
    removeActiveImageBatchProgress,
    refreshAggregatedImageTaskStats,
  } = useImageGenerationJobs({
    setIsGenerating,
    setTaskStats,
    cancelTextGeneration: cancelBackendTextGeneration,
  });

  useEffect(() => {
    productImagesRef.current = productImages;
  }, [productImages]);

  useEffect(() => {
    referenceImagesRef.current = referenceImages;
  }, [referenceImages]);

  const waitForUploadImagesReady = useCallback(async (
    requestId: string,
    includeProducts: boolean,
  ) => {
    const startedAt = Date.now();
    let lastLoggedPendingCount = -1;
    let lastLoggedAt = 0;
    while (Date.now() - startedAt < UPLOAD_READY_WAIT_TIMEOUT_MS) {
      const currentImages = [
        ...(includeProducts ? productImagesRef.current : []),
        ...referenceImagesRef.current,
      ];
      const failedCount = currentImages.filter(image => image.processingStatus === 'failed').length;
      if (failedCount > 0) {
        throw new Error(`图片处理失败 | 数量: ${failedCount} | 请删除失败图片后重新上传`);
      }
      const pendingCount = currentImages.filter(image => image.processingStatus === 'processing').length;
      if (pendingCount === 0) {
        return;
      }
      const now = Date.now();
      if (pendingCount !== lastLoggedPendingCount || now - lastLoggedAt > 3000) {
        appendGenerationLogLine(
          setGenerationLogs,
          requestId,
          `图片预处理中 | 剩余: ${pendingCount}`,
          { status: 'running' }
        );
        lastLoggedPendingCount = pendingCount;
        lastLoggedAt = now;
      }
      await new Promise(resolve => window.setTimeout(resolve, 600));
    }
    throw new Error('图片预处理等待超时，请稍后重试');
  }, []);

  const updateUploadPreviewFromPreparedSidecar = useCallback((
    filePath: string,
    setter: React.Dispatch<React.SetStateAction<ImageItem[]>>,
    imageId: string,
  ) => {
    if (!filePath || !isTauri()) return;
    const preparedPath = `${filePath}.prepared.jpg`;
    void (async () => {
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const exists = await checkLocalFilesExist([preparedPath]).then(result => Boolean(result[preparedPath])).catch(() => false);
        if (exists) {
          const preparedUrl = await toTauriFileUrl(preparedPath).catch(() => '');
          if (preparedUrl) {
            setter(previous => previous.map(item => (
              item.id === imageId ? { ...item, url: preparedUrl } : item
            )));
          }
          return;
        }
        await new Promise(resolve => window.setTimeout(resolve, 250));
      }
    })();
  }, []);

  const drainBatchPreprocessQueue = useCallback(() => {
    if (batchPreprocessStoppedRef.current) return;
    while (
      batchPreprocessActiveCountRef.current < BATCH_PREPROCESS_CONCURRENCY &&
      batchPreprocessQueueRef.current.length > 0
    ) {
      const job = batchPreprocessQueueRef.current.shift();
      if (!job) break;
      batchPreprocessActiveCountRef.current += 1;
      void (async () => {
        try {
          if (batchPreprocessStoppedRef.current) {
            throw new Error('批量预处理已停止');
          }
          const response = await prepareBatchImages({
            requestId: job.requestId,
            imagePaths: [job.path],
            cacheMaxBytes: BATCH_PREPROCESS_CACHE_MAX_BYTES,
          });
          const preparedPath = response.items[0]?.preparedPath || job.path;
          batchPreprocessResultRef.current.set(job.path, preparedPath);
          job.resolve(preparedPath);
        } catch (error) {
          job.reject(error instanceof Error ? error : new Error(String(error)));
        } finally {
          batchPreprocessActiveCountRef.current = Math.max(0, batchPreprocessActiveCountRef.current - 1);
          drainBatchPreprocessQueue();
        }
      })();
    }
  }, []);

  const stopBatchPreprocessing = useCallback(() => {
    batchPreprocessStoppedRef.current = true;
    const queued = batchPreprocessQueueRef.current.splice(0);
    queued.forEach(job => job.reject(new Error('批量预处理已停止')));
  }, []);

  const resetBatchPreprocessing = useCallback(() => {
    stopBatchPreprocessing();
    batchPreprocessStoppedRef.current = false;
    batchPreprocessQueueRef.current = [];
    batchPreprocessResultRef.current.clear();
    batchPreprocessPromiseRef.current.clear();
  }, [stopBatchPreprocessing]);

  const ensureBatchImagePreprocessed = useCallback((path: string, requestId: string) => {
    if (!path) return Promise.resolve(path);
    const cached = batchPreprocessResultRef.current.get(path);
    if (cached) return Promise.resolve(cached);
    const existing = batchPreprocessPromiseRef.current.get(path);
    if (existing) return existing;
    const promise = new Promise<string>((resolve, reject) => {
      batchPreprocessQueueRef.current.push({ path, requestId, resolve, reject });
      drainBatchPreprocessQueue();
    }).finally(() => {
      batchPreprocessPromiseRef.current.delete(path);
    });
    batchPreprocessPromiseRef.current.set(path, promise);
    return promise;
  }, [drainBatchPreprocessQueue]);

  const warmBatchImagePreprocessQueue = useCallback((paths: string[], requestId: string) => {
    batchPreprocessStoppedRef.current = false;
    const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
    uniquePaths.forEach(path => {
      void ensureBatchImagePreprocessed(path, requestId).catch(() => undefined);
    });
  }, [ensureBatchImagePreprocessed]);

  const ensureBatchImagesPreprocessed = useCallback(async (paths: string[], requestId: string) => {
    const resolved = await Promise.all(paths.map(path => ensureBatchImagePreprocessed(path, requestId)));
    return resolved.filter(Boolean);
  }, [ensureBatchImagePreprocessed]);

  // (T2/T3 options removed — skills handle all generation modes now)

  // ── Skill State ──
  const [installedSkills, setInstalledSkills] = useState<Skill[]>(() => getAllSkills().map(normalizeSkill));
  const [activeSkillId, setActiveSkillId] = useState<string | null>(null);
  const [skillVariables, setSkillVariables] = useState<Record<string, string | number>>({});
  const [isSkillEditorOpen, setIsSkillEditorOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);

  // ── Free-mode Custom Prompts (localStorage) ──
  const [customPrompts, setCustomPrompts] = useState<CustomPrompt[]>(() => {
    try {
      const raw = localStorage.getItem('guanghe_custom_prompts');
      return raw ? JSON.parse(raw) : [];
    } catch { return []; }
  });
  const saveCustomPrompts = (prompts: CustomPrompt[]) => {
    setCustomPrompts(prompts);
    localStorage.setItem('guanghe_custom_prompts', JSON.stringify(prompts));
  };
  const [promptTemplateMode, setPromptTemplateMode] = useState<'free' | 'smart' | 'fixed'>('free');
  const [fixedTemplateId, setFixedTemplateId] = useState<string | null>(null);
  const [fixedTemplateValues, setFixedTemplateValues] = useState<Record<string, string>>({});
  const [enabledFixedTemplateIds, setEnabledFixedTemplateIds] = useState<string[]>([]);
  const [fixedTemplateValuesById, setFixedTemplateValuesById] = useState<Record<string, Record<string, string>>>({});
  const [activeQuickTemplateDraft, setActiveQuickTemplateDraft] = useState<ClothingTryOnPromptDraft | null>(null);
  const [enabledCustomPromptTasks, setEnabledCustomPromptTasks] = useState<CustomPrompt[]>([]);

  useEffect(() => {
    setEnabledCustomPromptTasks(previous => {
      const availableIds = new Set(customPrompts.map(prompt => prompt.id));
      return previous.filter(prompt => availableIds.has(prompt.id));
    });
  }, [customPrompts]);

  const calculatePlannedBatchTaskTotal = useCallback(() => {
    if (uploadMode !== 'batch' || batchProductStyles.length === 0) return 0;
    const activeSkillForPlan = activeSkillId ? installedSkills.find(skill => skill.id === activeSkillId) : null;
    const countDrivenVar = activeSkillForPlan?.variables.find(variable => variable.type === 'multiselect' && variable.countDriven);
    const countDrivenSelections = countDrivenVar
      ? String(skillVariables[countDrivenVar.key] || '').split(',').filter(Boolean)
      : [];
    const outputCount = Math.max(1, countDrivenSelections.length || imageCount);
    return batchProductStyles.length * outputCount;
  }, [activeSkillId, batchProductStyles, imageCount, installedSkills, skillVariables, uploadMode]);

  // ── Save Path ──
  const [savePath, setSavePath] = useState(() => isTauri() ? '' : (localStorage.getItem('guanghe_save_path') || ''));
  const [savePathLoaded, setSavePathLoaded] = useState(() => !isTauri());
  const savePathRef = useRef(savePath);
  useEffect(() => { savePathRef.current = savePath; }, [savePath]);
  useEffect(() => {
    if (isTauri() && !savePathLoaded) return;
    localStorage.setItem('guanghe_save_path', savePath);
  }, [savePath, savePathLoaded]);
  useEffect(() => {
    if (savePath.trim()) {
      localStorage.setItem('guanghe_save_path_initialized', '1');
      setSavePathLoaded(true);
    }
  }, [savePath]);
  useEffect(() => {
    if (!isTauri() || !savePathLoaded) return;
    const normalized = savePath.trim();
    if (!normalized) return;
    const timer = window.setTimeout(() => {
      void setPersistedSavePath(normalized);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [savePath, savePathLoaded]);
  useEffect(() => {
    if (!isTauri()) return;
    if (savePathRef.current.trim()) {
      setSavePathLoaded(true);
      localStorage.setItem('guanghe_save_path_initialized', '1');
    }

    let cancelled = false;
    void (async () => {
      const persistedPath = await getPersistedSavePath();
      const storedPath = localStorage.getItem('guanghe_save_path');
      const resolvedPath = (persistedPath || storedPath || '').trim();
      if (cancelled) return;
      if (resolvedPath && !savePathRef.current.trim()) {
        setSavePath(resolvedPath);
        localStorage.setItem('guanghe_save_path', resolvedPath);
        localStorage.setItem('guanghe_save_path_initialized', '1');
      }
      setSavePathLoaded(true);
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // ── Model State (unified endpoint + key, independent model names) ──
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<ModelSettingsTab>('image');
  const openModelSettings = useCallback((tab: ModelSettingsTab = 'image') => {
    setSettingsInitialTab(tab);
    setIsSettingsOpen(true);
  }, []);
  const [isTokenUsageDetailOpen, setIsTokenUsageDetailOpen] = useState(false);
  const [apiConfig, setApiConfig] = useState<ApiConfig>(() => loadApiConfig());
  const [selectedImageModel, setSelectedImageModel] = useState(() => loadSelectedModels(apiConfig).imageModel);
  const [selectedTextModel, setSelectedTextModel] = useState(() => loadSelectedModels(apiConfig).textModel);
  const [selectedVideoModel, setSelectedVideoModel] = useState(() => loadSelectedModels(apiConfig).videoModel);
  const persistedPreviewPathsRef = useRef<string[]>(loadGeneratedImagePathHistory());
  const generatedHistoryRestoreSeqRef = useRef(0);
  const uploadStageRequestCounterRef = useRef(0);
  const [balanceAvailableText, setBalanceAvailableText] = useState('--');
  const [balanceTotalText, setBalanceTotalText] = useState('--');
  const [balanceUnlimited, setBalanceUnlimited] = useState(false);
  const [leftWorkspaceSplit, setLeftWorkspaceSplit] = useState(loadLeftWorkspaceSplit);
  const balanceRefreshSeqRef = useRef(0);
  const balanceAbortRef = useRef<AbortController | null>(null);
  const leftWorkspaceRef = useRef<HTMLDivElement | null>(null);

  const filterDesktopPreviewPathsForCurrentSavePath = useCallback((paths: string[]) => {
    const activeSavePath = savePathRef.current.trim();
    const uniquePaths = paths.filter(Boolean);
    return activeSavePath
      ? uniquePaths.filter(filePath => isLocalPathInsideDir(filePath, activeSavePath))
      : uniquePaths;
  }, []);

  const filterDesktopPreviewItemsForCurrentSavePath = useCallback((items: GeneratedPreviewItem[]) => {
    const activeSavePath = savePathRef.current.trim();
    return activeSavePath
      ? items.filter(item => Boolean(item.fullFilePath) && isLocalPathInsideDir(item.fullFilePath || '', activeSavePath))
      : items;
  }, []);

  const appendDesktopGeneratedPreviews = useCallback((items: GeneratedPreviewItem[], filePaths?: string[]) => {
    const filteredItems = filterDesktopPreviewItemsForCurrentSavePath(items);
    const filteredPaths = filterDesktopPreviewPathsForCurrentSavePath(
      filePaths || filteredItems.map(item => item.fullFilePath || '')
    );
    const currentHistory = filterDesktopPreviewPathsForCurrentSavePath(persistedPreviewPathsRef.current);
    persistedPreviewPathsRef.current = appendUniquePaths(currentHistory, filteredPaths);
    persistDesktopImagePaths(persistedPreviewPathsRef.current);
    if (filteredItems.length === 0) return;
    setGeneratedImages(previous => appendUniqueImages(
      filterDesktopPreviewItemsForCurrentSavePath(previous),
      filteredItems
    ));
  }, [
    filterDesktopPreviewItemsForCurrentSavePath,
    filterDesktopPreviewPathsForCurrentSavePath,
  ]);

  // ── Effects ──

  useEffect(() => {
    localStorage.setItem(SCHEDULE_CONFIG_STORAGE_KEY, JSON.stringify(scheduleConfig));
  }, [scheduleConfig]);

  useEffect(() => {
    if (!scheduleConfig.enabled) return;
    setScheduleNowMs(Date.now());
    const timer = window.setInterval(() => {
      setScheduleNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [scheduleConfig.enabled, scheduleConfig.nextRunAtMs]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
  }, [theme]);

  useEffect(() => {
    localStorage.setItem(API_CONFIG_STORAGE_KEY, JSON.stringify(apiConfig));
  }, [apiConfig]);

  useEffect(() => {
    localStorage.setItem(SELECTED_MODELS_STORAGE_KEY, JSON.stringify({
      imageModel: selectedImageModel,
      textModel: selectedTextModel,
      videoModel: selectedVideoModel,
    }));
  }, [selectedImageModel, selectedTextModel, selectedVideoModel]);

  useEffect(() => {
    localStorage.setItem(IMAGE_QUALITY_STORAGE_KEY, imageQuality);
  }, [imageQuality]);

  useEffect(() => {
    localStorage.setItem(IMAGE_OUTPUT_FORMAT_STORAGE_KEY, imageOutputFormat);
  }, [imageOutputFormat]);

  useEffect(() => {
    localStorage.setItem(LEFT_WORKSPACE_SPLIT_STORAGE_KEY, String(leftWorkspaceSplit));
  }, [leftWorkspaceSplit]);

  const handleLeftWorkspaceResizeStart = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    const container = leftWorkspaceRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const updateSplit = (clientY: number) => {
      const percent = ((clientY - rect.top) / rect.height) * 100;
      setLeftWorkspaceSplit(Math.min(72, Math.max(38, percent)));
    };
    const handleMove = (moveEvent: PointerEvent) => updateSplit(moveEvent.clientY);
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
    };
    document.body.style.cursor = 'row-resize';
    document.body.style.userSelect = 'none';
    updateSplit(event.clientY);
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp, { once: true });
  }, []);

  const refreshBalance = useCallback(async () => {
    const endpoint = apiConfig.endpoint.trim();
    const apiKey = apiConfig.apiKey.trim();
    balanceAbortRef.current?.abort();
    if (!endpoint || !apiKey) {
      setBalanceAvailableText('--');
      setBalanceTotalText('--');
      setBalanceUnlimited(false);
      return;
    }
    if (looksLikeUrl(apiKey)) {
      setBalanceAvailableText('--');
      setBalanceTotalText('--');
      setBalanceUnlimited(false);
      logRuntime('api', 'error', '余额刷新配置异常：API Key 看起来像 URL', {
        endpoint,
        keyTail: apiKey.slice(-12),
      });
      return;
    }

    const controller = new AbortController();
    balanceAbortRef.current = controller;
    const requestSeq = ++balanceRefreshSeqRef.current;
    logRuntime('api', 'debug', '余额刷新开始', {
      endpoint,
      keyTail: apiKey.slice(-6),
      requestSeq,
    }, undefined, { console: false });
    try {
      const usage = isTauri()
        ? await queryNewApiTokenUsageViaBackend(endpoint, apiKey)
        : await queryNewApiTokenUsage(endpoint, apiKey, controller.signal);
      if (requestSeq !== balanceRefreshSeqRef.current) return;
      if (!usage) {
        setBalanceAvailableText('--');
        setBalanceTotalText('--');
        setBalanceUnlimited(false);
        logRuntime('api', 'warn', '余额刷新返回空结果', {
          requestSeq,
          endpoint,
        }, undefined, { console: false });
        return;
      }
      if (usage.unlimited) {
        setBalanceAvailableText('无限');
        setBalanceTotalText('无限');
        setBalanceUnlimited(true);
        return;
      }
      const quotaPoints = Number.isFinite(usage.available) ? usage.available : 0;
      const totalPoints = Number.isFinite(usage.totalGranted) ? usage.totalGranted : 0;
      const quotaText = (quotaPoints / 500000).toFixed(1);
      const totalText = (totalPoints / 500000).toFixed(1);
      setBalanceAvailableText(quotaText);
      setBalanceTotalText(totalText);
      setBalanceUnlimited(false);
    } catch {
      if (requestSeq !== balanceRefreshSeqRef.current) return;
      setBalanceAvailableText('--');
      setBalanceTotalText('--');
      setBalanceUnlimited(false);
      logRuntime('api', 'error', '余额刷新失败', {
        requestSeq,
        endpoint,
      }, undefined, { console: false });
    }
  }, [apiConfig.endpoint, apiConfig.apiKey]);

  useEffect(() => {
    void refreshBalance();
    const timer = window.setInterval(() => {
      void refreshBalance();
    }, 60000);
    return () => {
      balanceAbortRef.current?.abort();
      window.clearInterval(timer);
    };
  }, [refreshBalance]);

  useEffect(() => {
    localStorage.setItem(GENERATION_MODE_STORAGE_KEY, generationMode);
  }, [generationMode]);

  useEffect(() => {
    if (isTauri()) return;
    persistWebGeneratedImages(generatedImages.slice(-MAX_PERSISTED_GENERATED_IMAGES));
  }, [generatedImages]);

  useEffect(() => {
    try {
      localStorage.setItem(
        GENERATED_LOGS_HISTORY_STORAGE_KEY,
        JSON.stringify(generationLogs.slice(-MAX_PERSISTED_GENERATION_LOGS))
      );
    } catch (error) {
      console.warn('⚠️ 生成日志写入 localStorage 失败，已跳过持久化:', error);
    }
  }, [generationLogs]);

  useEffect(() => {
    if (!isTauri()) return;
    if (!savePathLoaded) return;
    localStorage.removeItem(GENERATED_IMAGES_HISTORY_STORAGE_KEY);
    const restoreSeq = generatedHistoryRestoreSeqRef.current + 1;
    generatedHistoryRestoreSeqRef.current = restoreSeq;
    const activeSavePath = savePath.trim();
    const persistedPaths = activeSavePath
      ? loadGeneratedImagePathHistory().filter(filePath => isLocalPathInsideDir(filePath, activeSavePath))
      : loadGeneratedImagePathHistory();
    persistedPreviewPathsRef.current = persistedPaths;
    persistDesktopImagePaths(persistedPaths);
    setGeneratedImages([]);

    let active = true;
    void (async () => {
      const recentImages = activeSavePath
        ? await listRecentOutputImages(activeSavePath, MAX_PERSISTED_GENERATED_IMAGES)
        : [];
      const recentPaths = recentImages.map(result => result.filePath).filter(Boolean);
      const mergedPaths = appendUniquePaths(persistedPaths, recentPaths);
      if (!active || generatedHistoryRestoreSeqRef.current !== restoreSeq) return;
      persistedPreviewPathsRef.current = mergedPaths;
      persistDesktopImagePaths(mergedPaths);

      if (mergedPaths.length === 0) {
        setGeneratedImages([]);
        return;
      }
      const items = await Promise.all(
        mergedPaths.map((filePath) => buildDesktopPreviewItem(filePath))
      );
      if (active && generatedHistoryRestoreSeqRef.current === restoreSeq) {
        const nextItems = compactPreviewItems(items);
        const nextPaths = nextItems.map(item => item.fullFilePath || '').filter(Boolean);
        setGeneratedImages(nextItems);
        persistedPreviewPathsRef.current = nextPaths;
        persistDesktopImagePaths(nextPaths);
      }
    })()
      .catch(error => {
        if (!active) return;
        console.warn('⚠️ 桌面端预览历史恢复失败:', error);
      });

    return () => {
      active = false;
    };
  }, [savePath, savePathLoaded]);

  useEffect(() => {
    const imageModels = parseModelList(apiConfig.imageModel);
    const textModels = parseModelList(apiConfig.textModel);
    const videoModels = parseModelList(apiConfig.videoModel);

    if (imageModels.length > 0 && !imageModels.includes(selectedImageModel)) {
      setSelectedImageModel(imageModels[0]);
    }
    if (textModels.length > 0 && !textModels.includes(selectedTextModel)) {
      setSelectedTextModel(textModels[0]);
    }
    if (videoModels.length > 0 && !videoModels.includes(selectedVideoModel)) {
      setSelectedVideoModel(videoModels[0]);
    }
  }, [apiConfig.imageModel, apiConfig.textModel, apiConfig.videoModel, selectedImageModel, selectedTextModel, selectedVideoModel]);

  useEffect(() => {
    const supportedRatios = getSupportedAspectRatios(selectedImageModel);
    if (supportedRatios.length > 0 && !supportedRatios.includes(aspectRatio)) {
      setAspectRatio(supportedRatios[0]);
    }
  }, [selectedImageModel, aspectRatio]);

  useEffect(() => {
    if (generationMode === 'inline') {
      setGenerationMode('single');
    }
  }, [generationMode]);

  useEffect(() => () => {
    smartGenerationQueueTimersRef.current.forEach(timerId => window.clearTimeout(timerId));
    smartGenerationQueueTimersRef.current = [];
    queuedSmartGenerationRequestRef.current = null;
  }, []);

  useEffect(() => {
    if (isGenerating) return;
    const total = calculatePlannedBatchTaskTotal();
    setTaskStats({
      total,
      completed: 0,
      pending: total,
      queued: 0,
      waiting: 0,
      failed: 0,
    });
  }, [calculatePlannedBatchTaskTotal, generationMode, isGenerating]);

  useEffect(() => {
    if (promptTemplateMode === 'fixed') {
      setPromptTemplateMode('smart');
      setActiveSkillId(null);
      setEnabledFixedTemplateIds([]);
      setActiveQuickTemplateDraft(null);
    } else if (promptTemplateMode === 'smart') {
      setFixedTemplateId(null);
      setFixedTemplateValues({});
    } else {
      setActiveSkillId(null);
      setSkillVariables({});
      setFixedTemplateId(null);
      setFixedTemplateValues({});
    }
  }, [promptTemplateMode]);

  const appendImages = async (
    inputs: AppendImageInput[],
    maxCount: number,
    setter: React.Dispatch<React.SetStateAction<ImageItem[]>>,
    group: 'product' | 'reference'
  ) => {
    const imageInputs = inputs
      .map(input => 'file' in input ? input : { file: input })
      .filter(input => input.file.type.startsWith('image/'));
    if (imageInputs.length === 0) return;
    const slots = maxCount - (group === 'product' ? productImages.length : referenceImages.length);
    const acceptedInputs = imageInputs.slice(0, Math.max(0, slots));
    if (acceptedInputs.length === 0) return;

    const immediateItems: ImageItem[] = acceptedInputs.map(({ file, referenceRole }) => ({
      id: Math.random().toString(36).substring(7),
      url: URL.createObjectURL(file),
      file,
      relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
      referenceRole: group === 'reference' ? referenceRole : undefined,
      processingStatus: 'processing',
    }));
    setter(prev => [...prev, ...immediateItems]);

    immediateItems.forEach((item) => {
      void (async () => {
        let preparedFile = item.file;
        let preparedUrl = item.url;
        let tempFilePath: string | undefined;

        try {
          if (!isTauri()) {
            preparedFile = await compressImageFileForUpload(item.file);
            preparedUrl = URL.createObjectURL(preparedFile);
          } else {
            const requestId = `upload-${group}-${Date.now().toString(36)}-${uploadStageRequestCounterRef.current++}`;
            const staged = await stageUploadedImageFile(requestId, group, item.file);
            tempFilePath = staged.filePath;
            console.log(`🧭 [${requestId}] 上传图片已处理完成:`, staged.directory, '| 文件:', tempFilePath);
          }

          setter(prev => {
            let replaced = false;
            const next = prev.map(current => {
              if (current.id !== item.id) return current;
              replaced = true;
              if (current.url !== preparedUrl) scheduleRevokeObjectUrl(current.url);
              return {
                ...current,
                file: preparedFile,
                url: preparedUrl,
                tempFilePath,
                processingStatus: 'ready' as const,
                processingError: undefined,
              };
            });
            if (!replaced) {
              if (preparedUrl !== item.url) scheduleRevokeObjectUrl(preparedUrl);
              if (tempFilePath) revokeTauriFileUrls([tempFilePath]);
            }
            return next;
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : '图片处理失败';
          setter(prev => prev.map(current => (
            current.id === item.id
              ? { ...current, processingStatus: 'failed' as const, processingError: message }
              : current
          )));
        }
      })();
    });
  };

  const appendImagePaths = async (
    filePaths: string[],
    maxCount: number,
    setter: React.Dispatch<React.SetStateAction<ImageItem[]>>,
    group: 'product' | 'reference'
  ) => {
    const validPaths = filePaths.filter(Boolean);
    if (validPaths.length === 0) return;
    const slots = maxCount - (group === 'product' ? productImages.length : referenceImages.length);
    const acceptedPaths = validPaths.slice(0, Math.max(0, slots));
    if (acceptedPaths.length === 0) return;

    const immediateItems: ImageItem[] = await Promise.all(acceptedPaths.map(async (filePath) => {
      const fileName = getPathLeaf(filePath) || 'upload.png';
      return {
        id: Math.random().toString(36).substring(7),
        url: await toTauriFileUrlFast(filePath),
        file: new File([], fileName, { type: 'image/*' }),
        tempFilePath: filePath,
        relativePath: fileName,
        processingStatus: 'ready' as const,
      };
    }));
    setter(prev => [...prev, ...immediateItems]);

    immediateItems.forEach((item, index) => {
      void (async () => {
        const sourcePath = acceptedPaths[index];
        try {
          const requestId = `upload-${group}-${Date.now().toString(36)}-${uploadStageRequestCounterRef.current++}`;
          const staged = await stageUploadedImagePaths(requestId, group, [sourcePath]);
          const tempFilePath = staged.files[0]?.filePath;
          if (!tempFilePath) throw new Error('图片上传处理失败');
          console.log(`🧭 [${requestId}] 上传图片已处理完成:`, staged.directory, '| 文件:', tempFilePath);

          setter(prev => prev.map(current => (
            current.id === item.id
              ? {
                  ...current,
                  tempFilePath,
                  processingStatus: 'ready' as const,
                  processingError: undefined,
                }
              : current
          )));
          updateUploadPreviewFromPreparedSidecar(tempFilePath, setter, item.id);
        } catch (error) {
          const message = error instanceof Error ? error.message : '图片后台暂存失败，将继续使用原始路径';
          setter(prev => prev.map(current => (
            current.id === item.id
              ? { ...current, processingStatus: 'ready' as const, processingError: message }
              : current
          )));
        }
      })();
    });
  };

  // ── Upload Handlers ──
  const handleProductPathUpload = async () => {
    if (uploadMode === 'batch' && isTauri()) {
      await handleSelectBatchProductFolder();
      return;
    }
    const paths = await openImageFilesDialog();
    await appendImagePaths(paths, 5, setProductImages, 'product');
  };

  const handleRefPathUpload = async () => {
    const paths = await openImageFilesDialog();
    await appendImagePaths(paths, 5, setReferenceImages, 'reference');
  };

  const handleProductUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    if (uploadMode === 'batch' && isTauri()) {
      await handleSelectBatchProductFolder();
    } else {
      await appendImages(Array.from(e.target.files), 5, setProductImages, 'product');
    }
    e.target.value = '';
  };

  const handleRefUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    await appendImages(Array.from(e.target.files), 5, setReferenceImages, 'reference');
    e.target.value = '';
  };

  const handleReferenceWorkbenchExport = async (payload: ReferenceExportPayload) => {
    const requestId = createRequestId('reference-workbench-export');
    if (!isTauri()) {
      setGeneratedImages(previous => appendUniqueImages(previous, [{
        previewUrl: payload.dataUrl,
        fullUrl: payload.dataUrl,
      }]));
      setActiveTab('image');
      return '';
    }

    const saved = await savePreviewImage({
      requestId,
      outputDir: savePath.trim() || undefined,
      name: payload.file.name || 'reference-workbench.png',
      bytes: await fileToNumberArrayCooperative(payload.file),
    });
    const previewItem = await buildDesktopPreviewItem(saved.filePath);
    if (!previewItem) {
      throw new Error('图片已保存，但预览大盘无法读取该文件。');
    }

    appendDesktopGeneratedPreviews([previewItem], [saved.filePath]);
    setActiveTab('image');
    return saved.filePath;
  };

  const handleApplyCustomTemplateAssets = (template: CustomTemplateDefinition) => {
    const inputs: AppendImageInput[] = [];
    if (customTemplateUsesPersonReferenceImage(template) && template.personReferenceImageSrc) {
      const file = dataUrlToTemplateReferenceFile(template.personReferenceImageSrc, `${template.id || 'custom-template'}-person-reference.png`);
      if (file) {
        inputs.push({
          file,
          referenceRole: 'personReference',
        });
      }
    }
    if (customTemplateUsesBackgroundReferenceImage(template) && template.backgroundReferenceImageSrc) {
      const file = dataUrlToTemplateReferenceFile(template.backgroundReferenceImageSrc, `${template.id || 'custom-template'}-background-reference.png`);
      if (file) {
        inputs.push({
          file,
          referenceRole: 'backgroundReference',
        });
      }
    }
    if (inputs.length === 0) return;
    void appendImages(inputs, MAX_REFERENCE_IMAGES_PER_REQUEST, setReferenceImages, 'reference');
  };

  useEffect(() => {
    if (!isTauri()) return;
    const cleanup = () => {
      const uploadActivePaths = [...productImages, ...referenceImages]
        .map(image => image.tempFilePath)
        .filter((value): value is string => Boolean(value));
      const retryActivePaths = Array.from(previewTaskRetryRequestsRef.current.values())
        .flatMap(snapshot => [
          ...snapshot.request.productImagePaths,
          ...snapshot.request.referenceImagePaths,
          ...snapshot.baseReferenceImagePaths,
          ...(snapshot.request.styleTasks || []).flatMap(styleTask => [
            ...styleTask.productImagePaths,
            ...styleTask.referenceImagePaths,
          ]),
        ])
        .filter((value): value is string => Boolean(value));
      const activePaths = Array.from(new Set([...uploadActivePaths, ...retryActivePaths]));
      void cleanupStagedUploads(activePaths, STAGED_UPLOAD_MAX_AGE_SECS).catch(error => {
        console.warn('[Temp Cleanup] 临时上传目录清理失败:', error);
      });
    };
    const timer = window.setInterval(cleanup, STAGED_UPLOAD_CLEANUP_INTERVAL_MS);
    cleanup();
    return () => window.clearInterval(timer);
  }, [productImages, referenceImages]);

  const handleSelectBatchProductFolder = async () => {
    if (!isTauri()) {
      alert('批量文件夹读取仅支持桌面端。');
      return;
    }
    const folderPath = await openFolderDialog();
    if (!folderPath) return;
    try {
      const scanned = await scanBatchProductFolder(folderPath);
      const nextStyles = buildBatchProductStyles(scanned.rootPath || folderPath, scanned.images, scanned.styles);
      if (nextStyles.length === 0) {
        alert('选择的父文件夹下没有检测到包含图片的款式子文件夹。');
        return;
      }
      resetBatchPreprocessing();
      setProductImages(previous => {
        revokeTauriFileUrls(
          previous.map(image => image.tempFilePath).filter((value): value is string => Boolean(value))
        );
        return [];
      });
      setBatchProductStyles(nextStyles);
      setCompletedProductStyles([]);
      setFailedProductStyles([]);
      setBatchProductStyleFilter('all');
      setTaskStats({
        total: nextStyles.length * imageCount,
        completed: 0,
        pending: nextStyles.length * imageCount,
        queued: 0,
        waiting: 0,
        failed: 0,
      });
      appendGenerationLogLine(
        setGenerationLogs,
        `batch-folder-${Date.now()}`,
        `批量文件夹已读取 | 款式数: ${nextStyles.length} | 产品图: ${scanned.imageCount} | 参数文件: ${nextStyles.filter(style => style.hasParameterFile).length} | 参考文件夹: ${nextStyles.filter(style => style.hasReferenceFolder).length}`
      );
      const preprocessPaths = Array.from(new Set(nextStyles.flatMap(style => [
        ...style.imagePaths,
        ...(style.referenceImagePaths || []),
      ]).filter(Boolean)));
      warmBatchImagePreprocessQueue(preprocessPaths, `batch-preprocess-${Date.now()}`);
      appendGenerationLogLine(
        setGenerationLogs,
        `batch-preprocess-${Date.now()}`,
        `批量图片后台预处理已启动 | 线程: ${BATCH_PREPROCESS_CONCURRENCY} | 图片数: ${preprocessPaths.length} | 缓存上限: 20GB | 临时上传清理: 3小时`
      );
    } catch (error) {
      alert(error instanceof Error ? error.message : '批量文件夹读取失败');
    }
  };

  const removeProductImage = (id: string) => {
    setProductImages(prev => {
      const removed = prev.find(img => img.id === id);
      if (removed) scheduleRevokeObjectUrl(removed.url);
      if (removed?.tempFilePath) revokeTauriFileUrls([removed.tempFilePath]);
      return prev.filter(img => img.id !== id);
    });
  };

  const removeBatchProductStyle = (styleName: string) => {
    setBatchProductStyles(previous => previous.filter(style => style.styleName !== styleName));
    setCompletedProductStyles(previous => previous.filter(name => name !== styleName));
    setFailedProductStyles(previous => previous.filter(name => name !== styleName));
  };

  const handleMoveFailedProductStyles = async () => {
    if (!isTauri()) {
      alert('移动失败款式仅支持桌面端。');
      return;
    }
    const failedNames = new Set(failedProductStyles);
    const failedStyles = batchProductStyles.filter(style => failedNames.has(style.styleName));
    const folderPaths = failedStyles.map(style => style.folderPath).filter(Boolean);
    if (folderPaths.length === 0) {
      alert('当前没有需要移动的失败款式。');
      return;
    }
    try {
      const result = await moveFailedStyleFolders(folderPaths);
      const movedSourcePaths = new Set(result.movedSourceFolderPaths);
      const movedNames = new Set(
        failedStyles
          .filter(style => movedSourcePaths.has(style.folderPath))
          .map(style => style.styleName)
      );
      setBatchProductStyles(previous => previous.filter(style => !movedNames.has(style.styleName)));
      setFailedProductStyles(previous => previous.filter(name => !movedNames.has(name)));
      setCompletedProductStyles(previous => previous.filter(name => !movedNames.has(name)));
      appendGenerationLogLine(
        setGenerationLogs,
        `move-failed-${Date.now()}`,
        `移动失败款式完成 | 已移动 ${result.movedCount} 个到 11失败的款式`
      );
      alert(`已移动 ${result.movedCount} 个失败款式到 11失败的款式。`);
    } catch (error) {
      alert(error instanceof Error ? error.message : '移动失败款式失败');
    }
  };

  const handleRetryFailedProductStyles = () => {
    if (uploadMode !== 'batch') {
      alert('重试失败款式仅支持批量模式。');
      return;
    }
    if (isGenerating) {
      alert('当前仍有任务在生成中，请等待完成后再重试失败款式。');
      return;
    }
    const failedNames = new Set(failedProductStyles);
    const retryStyles = batchProductStyles.filter(style => failedNames.has(style.styleName));
    if (retryStyles.length === 0) {
      alert('当前没有需要重试的失败款式。');
      return;
    }
    retryFailedStyleNamesRef.current = failedNames;
    setBatchProductStyleFilter('failed');
    appendGenerationLogLine(
      setGenerationLogs,
      `retry-failed-${Date.now()}`,
      `重试失败款式开始 | 款式数: ${retryStyles.length} | 并发: ${clampBatchThreadCount(threadCount)}`
    );
    void handleGenerate();
  };

  const removeRefImage = (id: string) => {
    setReferenceImages(prev => {
      const removed = prev.find(img => img.id === id);
      if (removed) scheduleRevokeObjectUrl(removed.url);
      if (removed?.tempFilePath) revokeTauriFileUrls([removed.tempFilePath]);
      return prev.filter(img => img.id !== id);
    });
  };

  const handleMarkupSave = async (
    dataUrl: string,
    selectedResult?: MarkupGeneratedImage,
    dirty = true
  ) => {
    if (!markupImage) return;
    const sourceImage = markupImage;
    if (sourceImage.processingStatus === 'processing' || sourceImage.processingStatus === 'failed') return;
    if (markupSource === 'preview' && selectedResult?.filePath && !dirty) {
      setMarkupImage(null);
      setMarkupSource('upload');
      setMarkupGeneratedImages([]);
      return;
    }
    const rawFile = await dataUrlToFile(dataUrl, `retouch-${Date.now()}.png`);
    const file = await compressImageFileForUpload(rawFile);
    let tempFilePath: string | undefined;
    let previewUrl = URL.createObjectURL(file);
    const group = productImages.some(image => image.id === sourceImage.id) ? 'product' : 'reference';

    if (markupSource === 'preview' && isTauri()) {
      try {
        const requestId = createRequestId('preview-retouch');
        const saved = await savePreviewImage({
          requestId,
          outputDir: savePath.trim() || undefined,
          name: file.name,
          bytes: await fileToNumberArrayCooperative(file),
        });
        scheduleRevokeObjectUrl(previewUrl);
        const previewItem = await buildDesktopPreviewItem(saved.filePath);
        if (previewItem) {
          appendDesktopGeneratedPreviews([previewItem], [saved.filePath]);
        }
      } catch (error) {
        scheduleRevokeObjectUrl(previewUrl);
        alert(error instanceof Error ? error.message : '预览图精修保存失败');
        return;
      }
      setMarkupImage(null);
      setMarkupSource('upload');
      setMarkupGeneratedImages([]);
      return;
    }

    if (isTauri()) {
      try {
        const requestId = `markup-${group}-${Date.now().toString(36)}-${uploadStageRequestCounterRef.current++}`;
        const staged = await stageUploadedImageFile(requestId, group, file);
        tempFilePath = staged.filePath;
        if (tempFilePath) {
          scheduleRevokeObjectUrl(previewUrl);
          previewUrl = await toTauriFileUrl(tempFilePath);
        }
      } catch (error) {
        scheduleRevokeObjectUrl(previewUrl);
        alert(error instanceof Error ? error.message : '图片精修保存失败');
        return;
      }
    }

    const editedImage: ImageItem = {
      ...sourceImage,
      file,
      url: previewUrl,
      tempFilePath,
      processingStatus: 'ready',
      processingError: undefined,
      relativePath: sourceImage.relativePath || file.name,
    };
    const replaceImage = (image: ImageItem) => {
      if (image.id !== sourceImage.id) return image;
      scheduleRevokeObjectUrl(image.url);
      if (image.tempFilePath) revokeTauriFileUrls([image.tempFilePath]);
      return editedImage;
    };

    setProductImages(previous => previous.map(replaceImage));
    setReferenceImages(previous => previous.map(replaceImage));
    setMarkupImage(null);
    setMarkupSource('upload');
    setMarkupGeneratedImages([]);
  };

  const handleMarkupGenerate = async (payload: {
    prompt: string;
    markedImageDataUrl: string;
    referenceFiles: File[];
    imageModel: string;
    aspectRatio: string;
    resolution: string;
  }) => {
    if (!markupImage || isMarkupGenerating) return;
    const endpoint = apiConfig.imageEndpoint.trim();
    const apiKey = apiConfig.imageApiKey.trim();
    const imageModel = payload.imageModel.trim();
    const requestId = createRequestId('markup-gen');
    upsertGenerationLogSession(setGenerationLogs, {
      id: requestId,
      startedAtMs: Date.now(),
      promptPreview: (payload.prompt || '图片精修').slice(0, 120),
      model: imageModel || '未配置',
      aspectRatio: payload.aspectRatio,
      resolution: payload.resolution,
      status: 'running',
      folderName: getPathLeaf(savePath.trim()) || '默认批次目录',
      fileName: '',
      fetched: 'pending',
      saved: 'pending',
      failureCode: '',
      retried: 0,
      lines: [
        {
          timestampMs: Date.now(),
          text: '精修生成任务已创建',
        },
      ],
    });
    if (!endpoint || !apiKey || !imageModel) {
      appendGenerationLogLine(
        setGenerationLogs,
        requestId,
        '精修生成失败 | 原因: model_error',
        {
          status: 'failed',
          fetched: 'failed',
          saved: 'failed',
          failureCode: 'model_error',
        }
      );
      openModelSettings('image');
      return;
    }

    markupBatchIdRef.current = requestId;
    setIsMarkupGenerating(true);
    logRuntime('image', 'info', '图片精修弹窗提交图生图生成', {
      requestId,
      model: imageModel,
      aspectRatio: payload.aspectRatio,
      resolution: payload.resolution,
      referenceCount: payload.referenceFiles.length,
    });

    try {
      const markedFile = await compressImageFileForUpload(await dataUrlToFile(payload.markedImageDataUrl, `markup-source-${Date.now()}.png`));
      const referenceFiles = await Promise.all(payload.referenceFiles.slice(0, MAX_REFERENCE_IMAGES_PER_REQUEST).map(file => compressImageFileForUpload(file)));
      const allFiles = [markedFile, ...referenceFiles];
      let productImagePaths: string[] = [];
      let referenceImagePaths: string[] = [];
      let productImagesForWeb: string[] = [];
      let referenceImagesForWeb: string[] = [];

      if (isTauri()) {
        const staged = await stageUploadedImageFiles(requestId, 'markup-generate', allFiles);
        productImagePaths = staged.files[0]?.filePath ? [staged.files[0].filePath] : [];
        referenceImagePaths = staged.files.slice(1).map(file => file.filePath).filter(Boolean);
      } else {
        const dataUrls = await Promise.all(allFiles.map(file => new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(reader.error || new Error('图片读取失败'));
          reader.readAsDataURL(file);
        })));
        productImagesForWeb = dataUrls.slice(0, 1).map(url => url.split(',')[1] || url);
        referenceImagesForWeb = dataUrls.slice(1).map(url => url.split(',')[1] || url);
      }

      const effectivePrompt = [
        payload.prompt.trim() || '根据涂抹标记对图片进行自然精修，保持主体真实清晰。',
        '重要规则：用户涂抹区域是需要修改、增强或替换的区域；未涂抹区域必须尽量保持不变；生成结果不得保留画笔涂抹痕迹、色块、标记线。',
      ].join('\n');

      const completedPayload = await runBackendImageBatch({
        batchId: requestId,
        endpoint,
        apiKey,
        imageModel,
        generationMode: 'single',
        prompts: [effectivePrompt],
        productImages: productImagesForWeb,
        referenceImages: referenceImagesForWeb,
        productImagePaths,
        referenceImagePaths,
        aspectRatio: payload.aspectRatio,
        resolution: payload.resolution,
        imageQuality,
        imageOutputFormat,
        labelMode: 'fixed',
        outputDir: savePath.trim() || undefined,
        prefix: 'GH-retouch',
        concurrency: 1,
        requestIntervalMs: 0,
      });

      const previewItems = compactPreviewItems(await Promise.all(
        completedPayload.results.map(result => buildDesktopPreviewItem(result.filePath))
      ));
      appendDesktopGeneratedPreviews(previewItems, completedPayload.results.map(result => result.filePath));
      const nextGenerated = completedPayload.results.map((result, index) => ({
        id: `${requestId}-${index}`,
        url: previewItems[index]?.fullUrl || previewItems[index]?.previewUrl || '',
        filePath: result.filePath,
        fileName: result.fileName,
      })).filter(item => item.url);
      setMarkupGeneratedImages(previous => [...nextGenerated, ...previous].slice(0, 20));
      if (completedPayload.failed > 0 && completedPayload.success === 0) {
        throw new Error(completedPayload.failures[0]?.error || '图片精修生成失败');
      }
    } catch (error) {
      const errorMessage = stringifyGenerationError(error, '图片精修生成失败');
      const failureCode = extractFailureCode(errorMessage);
      logRuntime('image', 'error', '图片精修生成失败', { failureCode }, requestId);
      appendGenerationLogLine(
        setGenerationLogs,
        requestId,
        `精修生成失败 | 原因: ${failureCode}`,
        {
          status: 'failed',
          fetched: 'failed',
          saved: 'failed',
          failureCode,
        }
      );
    } finally {
      setIsMarkupGenerating(false);
      markupBatchIdRef.current = null;
    }
  };

  const stopMarkupGenerate = () => {
    if (markupBatchIdRef.current) {
      void stopBackendImageBatch(markupBatchIdRef.current);
    }
    setIsMarkupGenerating(false);
  };

  const logFullPromptDebug = (
    module: 'api' | 'image',
    message: string,
    requestId: string,
    prompt: string,
    extra: Record<string, unknown> = {}
  ) => {
    const payload = {
      requestId,
      promptChars: prompt.length,
      prompt,
      ...extra,
    };
    logRuntime(module, 'debug', message, payload, requestId, { persist: false });
    console.log(`🧾 [${requestId}] ${message}\n${prompt}`);
  };

  const callTextModel = async (options: {
    batchId?: string;
    requestId: string;
    endpoint: string;
    apiKey: string;
    model: string;
    prompt: string;
    productImages: string[];
    referenceImages: string[];
    productImagePaths: string[];
    referenceImagePaths: string[];
    labelMode: LabelMode;
    maxTokens?: number;
    signal: AbortSignal;
  }) => {
    if (isTauri()) {
      const job = options.batchId ? activeImageJobsRef.current.get(options.batchId) : null;
      job?.textRequestIds.add(options.requestId);
      const abortHandler = () => {
        void cancelBackendTextGeneration(options.requestId).catch(error => {
          console.warn('⚠️ 取消后端文字任务失败:', options.requestId, error);
        });
      };
      options.signal.addEventListener('abort', abortHandler, { once: true });
      if (options.signal.aborted) {
        abortHandler();
      }
      logRuntime('api', 'debug', '后端文字任务输入快照', {
        requestId: options.requestId,
        batchId: options.batchId || '',
        model: options.model,
        promptChars: options.prompt.length,
        productImagePaths: summarizeDebugPaths(options.productImagePaths),
        referenceImagePaths: summarizeDebugPaths(options.referenceImagePaths),
        productImages: summarizeDebugInlineImages(options.productImages),
        referenceImages: summarizeDebugInlineImages(options.referenceImages),
        labelMode: options.labelMode,
        maxTokens: options.maxTokens || null,
      }, options.requestId);
      console.log(`🧭 [${options.requestId}] 开始后端文字任务`);
      try {
        const response = await runBackendTextGeneration({
          requestId: options.requestId,
          endpoint: options.endpoint,
          apiKey: options.apiKey,
          textModel: options.model,
          prompt: options.prompt,
          productImages: options.productImages,
          referenceImages: options.referenceImages,
          productImagePaths: options.productImagePaths,
          referenceImagePaths: options.referenceImagePaths,
          labelMode: options.labelMode,
          maxTokens: options.maxTokens,
        });
        console.log(`✅ [${options.requestId}] 后端文字任务完成，返回 ${response.text.length} 字符`);
        logFullPromptDebug('api', '文字模型完整输出', options.requestId, response.text, {
          batchId: options.batchId || '',
          model: options.model,
        });
        return response.text;
      } finally {
        options.signal.removeEventListener('abort', abortHandler);
        job?.textRequestIds.delete(options.requestId);
      }
    }

    return callTextViaProxy({
      endpoint: options.endpoint,
      apiKey: options.apiKey,
      model: options.model,
      prompt: options.prompt,
      requestId: options.requestId,
      signal: options.signal,
      productImages: options.productImages,
      referenceImages: options.referenceImages,
      labelMode: options.labelMode,
      maxTokens: options.maxTokens,
    }).then(text => {
      logFullPromptDebug('api', '文字模型完整输出', options.requestId, text, {
        batchId: options.batchId || '',
        model: options.model,
      });
      return text;
    });
  };

  const addPreviewTasks = (tasks: PreviewTaskItem[], retrySnapshots?: PreviewTaskRetrySnapshot[]) => {
    retrySnapshots?.forEach((snapshot, index) => {
      const task = tasks[index];
      if (task) {
        previewTaskRetryRequestsRef.current.set(task.id, snapshot);
      }
    });
    setPreviewTasks(previous => [
      ...tasks,
      ...previous,
    ].slice(0, MAX_PERSISTED_GENERATED_IMAGES));
  };

  const updatePreviewTaskPhaseFromDebugLine = (
    batchId: string,
    line: string,
    fallbackTaskId?: string
  ) => {
    const isCompressing = /waiting-prepared-sidecar/i.test(line);
    const isCompressionDone = /prepared-sidecar-ready|prepared-sidecar-wait-ended|prepared-sidecar-wait-timeout|model-input-prepared|request-start|provider-awaiting-response/i.test(line);
    if (!isCompressing && !isCompressionDone) return;

    const requestIdMatch = line.match(/\[([^\]]+-img-(\d+))\]/i);
    const itemId = fallbackTaskId || (requestIdMatch?.[2] ? String(Number(requestIdMatch[2])).padStart(6, '0') : '');
    const phaseLabel = isCompressing ? '图片压缩中' : '图片生成中';
    setPreviewTasks(previous => previous.map(task => {
      if (task.status !== 'running' || task.batchId !== batchId) return task;
      if (itemId && task.itemId !== itemId) return task;
      return task.phaseLabel === phaseLabel ? task : { ...task, phaseLabel };
    }));
  };

  const deletePreviewTask = (task: PreviewTaskItem) => {
    previewTaskRetryRequestsRef.current.delete(task.id);
    setPreviewTasks(previous => previous.filter(item => item.id !== task.id));
  };

  const stopPreviewTask = (task: PreviewTaskItem) => {
    setPreviewTasks(previous =>
      previous.map(item =>
        item.id === task.id
          ? { ...item, status: 'canceled' as const, failureCode: '' }
          : item
      )
    );
    cancelActiveTextRequestsForBatch(task.batchId);
    if (isTauri()) {
      void stopBackendImageItem(task.batchId, task.itemId).catch(error => {
        console.warn('⚠️ 停止单张图片任务失败:', task, error);
      });
    }
  };

  const stopActiveBatchGeneration = () => {
    stopBatchPreprocessing();
    const batchEntries = Array.from(batchChildBatchIdsRef.current.entries());
    const activeBatchIds = batchEntries.map(([batchId]) => batchId);
    if (activeBatchIds.length === 0) return;

    activeBatchIds.forEach(batchId => {
      const job = activeImageJobsRef.current.get(batchId);
      if (job) {
        job.stopRequested = true;
        job.abortController.abort();
      }
      cancelActiveTextRequestsForBatch(batchId);
      const childBatchIds = batchChildBatchIdsRef.current.get(batchId) || new Set<string>();
      childBatchIds.forEach(childBatchId => {
        void stopBackendImageBatch(childBatchId).catch(error => {
          console.warn('⚠️ 停止批量子任务失败:', childBatchId, error);
        });
      });
    });

    setPreviewTasks(previous =>
      previous.map(task =>
        activeBatchIds.some(batchId => task.batchId === batchId || task.batchId.startsWith(`${batchId}-style-`))
          ? { ...task, status: 'canceled' as const, failureCode: '', canRetry: false }
          : task
      )
    );

    activeBatchIds.forEach(batchId => {
      appendGenerationLogLine(setGenerationLogs, batchId, '批量生成已请求停止', { status: 'canceled' });
    });
  };

  const retryPreviewTask = async (task: PreviewTaskItem) => {
    const retrySnapshot = previewTaskRetryRequestsRef.current.get(task.id);
    if (!retrySnapshot || task.status === 'running') return;

    const retryBatchId = createRequestId('retry-img');
    const retryItemId = '000001';
    const retryTask = createRetryPreviewTask(task, retryBatchId, retryItemId);
    const primaryStyleTask = retrySnapshot.request.styleTasks?.[0];
    const retryProductImagePaths = (primaryStyleTask?.productImagePaths?.length
      ? primaryStyleTask.productImagePaths
      : retrySnapshot.request.productImagePaths
    ).filter(Boolean);
    const retryCurrentReferenceImagePaths = (primaryStyleTask?.referenceImagePaths?.length
      ? primaryStyleTask.referenceImagePaths
      : retrySnapshot.request.referenceImagePaths
    ).filter(Boolean);
    const retryCurrentReferenceImages = (primaryStyleTask?.referenceImages?.length
      ? primaryStyleTask.referenceImages
      : retrySnapshot.request.referenceImages
    ).filter(Boolean);
    const shouldRebuildIndexForRetry = shouldBuildImageIndexGrid(
      retryProductImagePaths.length,
      retrySnapshot.baseReferenceImagePaths.length,
      retrySnapshot.finalPromptSnapshot || ''
    );
    let retryReferenceImagePaths = [...retrySnapshot.baseReferenceImagePaths];
    let retryReferenceImages = shouldRebuildIndexForRetry
      ? []
      : retrySnapshot.shouldRebuildImageIndex
        ? []
        : [...retryCurrentReferenceImages];
    const retrySourcePaths = [
      ...retryProductImagePaths,
      ...retrySnapshot.baseReferenceImagePaths,
    ].filter(Boolean);
    const retryRequestPaths = [
      ...retryProductImagePaths,
      ...retryCurrentReferenceImagePaths,
    ].filter(Boolean);
    const existence = await checkLocalFilesExist([...retrySourcePaths, ...retryRequestPaths]);
    const missingSourcePaths = retrySourcePaths.filter(path => existence[path] === false);
    if (missingSourcePaths.length > 0) {
      const errorMessage = `重新生成失败：原始图片不存在，请重新上传或重新选择批量父目录。缺失: ${missingSourcePaths.map(getPathLeaf).join('、')}`;
      setPreviewTasks(previous =>
        previous.map(item => item.id === task.id ? {
          ...item,
          status: 'failed' as const,
          failureCode: '原始图片缺失',
          canRetry: false,
        } : item)
      );
      appendGenerationLogLine(setGenerationLogs, retryBatchId, errorMessage, {
        fetched: 'failed',
        saved: 'failed',
        failureCode: '原始图片缺失',
        status: 'failed',
      });
      return;
    }
    if (shouldRebuildIndexForRetry) {
      const indexGridDataUrl = await buildImageIndexGridForPaths(
        retryProductImagePaths,
        retrySnapshot.baseReferenceImagePaths,
        MAX_BATCH_PRODUCT_IMAGES_PER_STYLE,
        MAX_REFERENCE_IMAGES_PER_REQUEST,
        retrySnapshot.baseReferenceImageLabels,
        retryBatchId,
        retrySnapshot.finalPromptSnapshot || '',
      );
      if (indexGridDataUrl) {
        retryReferenceImages = [indexGridDataUrl];
        logRuntime('image', 'debug', '重新生成索引图已以内存输入重建', {
          productImagePaths: summarizeDebugPaths(retryProductImagePaths),
          referenceImagePaths: summarizeDebugPaths(retryReferenceImagePaths),
          referenceImages: summarizeDebugInlineImages(retryReferenceImages),
          indexDataUrlChars: indexGridDataUrl.length,
        }, retryBatchId);
      }
    } else {
      const missingRequestPaths = retryRequestPaths.filter(path => existence[path] === false);
      if (missingRequestPaths.length > 0) {
        const errorMessage = `重新生成失败：任务引用图片不存在，请重新上传后再生成。缺失: ${missingRequestPaths.map(getPathLeaf).join('、')}`;
        setPreviewTasks(previous =>
          previous.map(item => item.id === task.id ? {
            ...item,
            status: 'failed' as const,
            failureCode: '引用图片缺失',
            canRetry: false,
          } : item)
        );
        appendGenerationLogLine(setGenerationLogs, retryBatchId, errorMessage, {
          fetched: 'failed',
          saved: 'failed',
          failureCode: '引用图片缺失',
          status: 'failed',
        });
        return;
      }
    }
    const nextRequest = buildRetryImageBatchRequest(
      retrySnapshot,
      retryBatchId,
      retryReferenceImagePaths,
      retryReferenceImages
    );

    previewTaskRetryRequestsRef.current.delete(task.id);
    previewTaskRetryRequestsRef.current.set(retryTask.id, buildRetrySnapshot(retrySnapshot, nextRequest));
    setPreviewTasks(previous => previous.map(item => item.id === task.id ? retryTask : item));

    beginImageGenerationJob(retryBatchId, new AbortController());
    appendGenerationLogLine(setGenerationLogs, retryBatchId, '重新生成任务已创建', { status: 'running' });
    if (retrySnapshot.finalPromptSnapshot) {
      appendGenerationLogLine(setGenerationLogs, retryBatchId, '重新生成使用已缓存最终提示词，不重新调用文字模型');
    }

    try {
      const completedPayload = await runBackendImageBatch(nextRequest, {
        onProgress: (payload) => {
          activeImageBatchProgressRef.current.set(retryBatchId, payload);
          refreshAggregatedImageTaskStats();
          const latestResult = payload.latestResult;
          const latestError = payload.latestError;
          if (latestResult) {
            previewTaskRetryRequestsRef.current.delete(retryTask.id);
            setPreviewTasks(previous => previous.filter(item => item.id !== retryTask.id));
            void (async () => {
              revokeTauriFileUrls([latestResult.filePath]);
              const previewItem = await buildDesktopPreviewItem(latestResult.filePath);
              if (previewItem) {
                appendDesktopGeneratedPreviews([previewItem], [latestResult.filePath]);
              }
              if (retrySnapshot.styleName) {
                setFailedProductStyles(previous => previous.filter(name => name !== retrySnapshot.styleName));
                setCompletedProductStyles(previous => (
                  previous.includes(retrySnapshot.styleName as string)
                    ? previous
                    : [...previous, retrySnapshot.styleName as string]
                ));
              }
              const fileName = latestResult.fileName || getPathLeaf(latestResult.filePath);
              const folderName = latestResult.folderName || getPathDirLeaf(latestResult.filePath) || getPathLeaf(nextRequest.outputDir || '') || '默认批次目录';
              appendGenerationLogLine(setGenerationLogs, retryBatchId, `重新生成成功 | 图片: ${fileName}`, {
                folderName,
                fileName,
                fetched: 'success',
                saved: 'success',
                failureCode: '',
                status: 'success',
              });
            })();
          }
          if (latestError) {
            const failureCode = extractFailureCode(latestError.error);
            setPreviewTasks(previous => previous.map(item =>
              item.id === retryTask.id
                ? { ...item, status: latestError.failureType === 'canceled' ? 'canceled' : 'failed', failureCode, canRetry: latestError.failureType !== 'canceled' }
                : item
            ));
            appendGenerationLogLine(setGenerationLogs, retryBatchId, `重新生成失败 | 原因: ${failureCode}`, {
              fetched: 'failed',
              saved: 'failed',
              failureCode,
              status: 'failed',
            });
          }
        },
        onDebugLog: (payload) => {
          updatePreviewTaskPhaseFromDebugLine(retryBatchId, payload.line, retryItemId);
        },
      });
      if (completedPayload.failed > 0 && completedPayload.success === 0) {
        const failureCode = extractFailureCode(completedPayload.failures[0]?.error || '生成失败');
        setPreviewTasks(previous => previous.map(item =>
          item.id === retryTask.id ? { ...item, status: 'failed', failureCode, canRetry: true } : item
        ));
      }
    } catch (error) {
      const failureCode = extractFailureCode(error instanceof Error ? error.message : String(error));
      setPreviewTasks(previous => previous.map(item =>
        item.id === retryTask.id ? { ...item, status: 'failed', failureCode, canRetry: true } : item
      ));
      appendGenerationLogLine(setGenerationLogs, retryBatchId, `重新生成失败 | 原因: ${failureCode}`, {
        fetched: 'failed',
        saved: 'failed',
        failureCode,
        status: 'failed',
      });
    } finally {
      finishImageGenerationJob(retryBatchId);
    }
  };

  // ── Generate Handler ──
  const handleGenerate = async () => {
    const queuedSmartGeneration = queuedSmartGenerationRequestRef.current;
    queuedSmartGenerationRequestRef.current = null;
    const isQueuedSmartGeneration = Boolean(queuedSmartGeneration);

    if (!isQueuedSmartGeneration && (generateSubmitLockedRef.current || generateCooldownActive)) {
      logRuntime('image', 'warn', '生成请求被重复提交拦截', {
        cooldownMs: SMART_TEMPLATE_SUBMISSION_INTERVAL_MS,
        activeImageJobs: activeImageGenerationCountRef.current,
        submitLocked: generateSubmitLockedRef.current,
      });
      return;
    }
    if (!isQueuedSmartGeneration) {
      let missingRequiredParam = '';
      if (!activeSkillId) {
        const smartValidation = validateActiveSmartGenerationSelection(false);
        missingRequiredParam = smartValidation.ok
          ? ''
          : smartValidation.missingLabel || '';
      }
      if (missingRequiredParam) {
        alert('请设置必要参数');
        logRuntime('image', 'warn', '生成被必要参数拦截', {
          mode: promptTemplateMode,
          missing: missingRequiredParam,
        });
        return;
      }
    }
    generateSubmitLockedRef.current = true;
    if (!isQueuedSmartGeneration) {
      setGenerateCooldownActive(true);
      window.setTimeout(() => setGenerateCooldownActive(false), SMART_TEMPLATE_SUBMISSION_INTERVAL_MS);
    }
    const generationRequestId = createRequestId('gen');
    const generationStartedAt = performance.now();
    const smartGenerationOptions = { hasReferenceImages: referenceImages.length > 0 };
    const defaultImageModel = selectedImageModel.trim() || firstModel(apiConfig.imageModel, DEFAULT_API_CONFIG.imageModel);
    const defaultTextModel = selectedTextModel.trim() || firstModel(apiConfig.textModel, DEFAULT_API_CONFIG.textModel);
    const enabledTemplateRunRequests = !isQueuedSmartGeneration && uploadMode !== 'batch' && !activeSkillId
      ? [
          ...enabledCustomPromptTasks
            .filter(prompt => prompt.content.trim())
            .map(prompt => buildCustomPromptGenerationRequest(
              prompt,
              promptText,
              defaultImageModel,
              defaultTextModel,
              aspectRatio,
              resolution
            )),
          ...resolveActiveSmartGenerationRequests(promptText, smartGenerationOptions),
        ]
      : [];
    const batchSmartGenerationRequests = !isQueuedSmartGeneration && uploadMode === 'batch' && promptTemplateMode === 'smart' && !activeSkillId
      ? resolveActiveSmartGenerationRequests(promptText, smartGenerationOptions)
      : [];
    const batchSmartGenerationRequest = batchSmartGenerationRequests[0] || null;
    const followupTemplateRequests = enabledTemplateRunRequests.slice(1);
    const followupTemplateTotal = enabledTemplateRunRequests.length;
    const followupTemplateStartIndex = 2;
    if (!isQueuedSmartGeneration && followupTemplateRequests.length > 0) {
      followupTemplateRequests.forEach((request, index) => {
        const timerId = window.setTimeout(() => {
          smartGenerationQueueTimersRef.current = smartGenerationQueueTimersRef.current
            .filter(item => item !== timerId);
          queuedSmartGenerationRequestRef.current = {
            request,
            index: followupTemplateStartIndex + index,
            total: followupTemplateTotal,
          };
          void handleGenerate();
        }, SMART_TEMPLATE_SUBMISSION_INTERVAL_MS * (index + 1));
        smartGenerationQueueTimersRef.current.push(timerId);
      });
    }
    const runSmartGenerationRequest = queuedSmartGeneration?.request
      || enabledTemplateRunRequests[0]
      || null;
    const runSmartGenerationQueueIndex = queuedSmartGeneration?.index
      || (runSmartGenerationRequest && enabledTemplateRunRequests.length > 0 ? 1 : 0);
    const runSmartGenerationQueueTotal = queuedSmartGeneration?.total
      || (runSmartGenerationRequest ? enabledTemplateRunRequests.length : 0);
    const shouldCreateSmartComposerPreviewTasks =
      runSmartGenerationRequest?.promptRole === 'ai_composer' && uploadMode !== 'batch';
    const runSmartComposerPrompt = runSmartGenerationRequest?.promptRole === 'ai_composer'
      ? runSmartGenerationRequest.prompt
      : '';
    const runSmartGenerationLabel = getSmartGenerationRunLabel(runSmartGenerationRequest);
    const runPromptText = runSmartGenerationRequest?.promptRole === 'final'
      ? runSmartGenerationRequest.prompt
      : promptText;
    const runPromptTemplateMode = runSmartGenerationRequest?.itemId === 'quick-clothing-try-on'
      || runSmartGenerationRequest?.itemId.startsWith('fixed:')
      || runSmartGenerationRequest?.itemId.startsWith('free-preset:')
      ? 'free'
      : runSmartGenerationRequest
        ? 'smart'
      : promptTemplateMode;
    const runFixedTemplateId = fixedTemplateId;
    const runFixedTemplateValues = { ...fixedTemplateValues };
    const runAspectRatio = runSmartGenerationRequest?.aspectRatio || batchSmartGenerationRequest?.aspectRatio || aspectRatio;
    const runResolution = runSmartGenerationRequest?.resolution || batchSmartGenerationRequest?.resolution || resolution;
    const runImageCount = imageCount;
    const runGenerationMode = generationMode;
    const runImageQuality = imageQuality;
    const runImageOutputFormat = imageOutputFormat;
    const runLabelMode = labelMode;
    const runSavePath = savePath;
    const runUploadMode = uploadMode;
    const runSelectedImageModel = runSmartGenerationRequest?.imageModel?.trim() || batchSmartGenerationRequest?.imageModel?.trim() || selectedImageModel.trim() || firstModel(apiConfig.imageModel, DEFAULT_API_CONFIG.imageModel);
    const runSelectedTextModel = runSmartGenerationRequest?.textModel?.trim() || batchSmartGenerationRequest?.textModel?.trim() || selectedTextModel.trim() || firstModel(apiConfig.textModel, DEFAULT_API_CONFIG.textModel);
    const retryFailedStyleNames = retryFailedStyleNamesRef.current;
    const isRetryingFailedBatch = uploadMode === 'batch' && Boolean(retryFailedStyleNames?.size);
    let runProductImages = [...productImages];
    let runReferenceImages = [...referenceImages];
    const runBatchProductStyles = isRetryingFailedBatch && retryFailedStyleNames
      ? batchProductStyles.filter(style => retryFailedStyleNames.has(style.styleName))
      : [...batchProductStyles];
    const runActiveSkillId = activeSkillId;
    const runSkillVariables = { ...skillVariables };
    const modelLabelMode: LabelMode = 'fixed';
    upsertGenerationLogSession(setGenerationLogs, {
      id: generationRequestId,
      startedAtMs: Date.now(),
      promptPreview: (runSmartComposerPrompt || runPromptText || 'A stunning commercial product photography').slice(0, 120),
      model: runSelectedImageModel,
      aspectRatio: runAspectRatio,
      resolution: runResolution,
      status: 'running',
      folderName: getPathLeaf(runSavePath.trim()) || '默认批次目录',
      fileName: '',
      fetched: 'pending',
      saved: 'pending',
      failureCode: '',
      retried: 0,
      lines: [
        {
          timestampMs: Date.now(),
          text: isRetryingFailedBatch
            ? `重试失败款式任务已创建 | 款式数: ${runBatchProductStyles.length}`
            : '任务已创建',
        },
      ],
    });
    logRuntime('image', 'info', '生成按钮已触发', {
      uploadMode: runUploadMode,
      promptChars: (runSmartComposerPrompt || runPromptText).length,
      imageModel: runSelectedImageModel,
      textModel: runSelectedTextModel,
      productImages: runUploadMode === 'batch'
        ? runBatchProductStyles.reduce((sum, style) => sum + style.imageCount, 0)
        : runProductImages.length,
      referenceImages: runReferenceImages.length,
      aspectRatio: runAspectRatio,
      resolution: runResolution,
      count: runImageCount,
      generationMode: runGenerationMode,
    }, generationRequestId);
    const pendingUploadCount = [
      ...(runUploadMode === 'batch' ? [] : runProductImages),
      ...runReferenceImages,
    ].filter(image => image.processingStatus === 'processing').length;
    const failedUploadCount = [
      ...(runUploadMode === 'batch' ? [] : runProductImages),
      ...runReferenceImages,
    ].filter(image => image.processingStatus === 'failed').length;
    if (failedUploadCount > 0) {
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        `图片处理失败 | 数量: ${failedUploadCount} | 请删除失败图片后重新上传`,
        { status: 'failed' }
      );
      logRuntime(
        'image',
        'error',
        '生成被图片失败状态拦截',
        { failedUploadCount },
        generationRequestId
      );
      generateSubmitLockedRef.current = false;
      return;
    }
    if (pendingUploadCount > 0) {
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        `图片预处理中 | 剩余: ${pendingUploadCount}`,
        { status: 'running' }
      );
      logRuntime(
        'image',
        'info',
        '生成等待图片预处理完成',
        { pendingUploadCount, failedUploadCount },
        generationRequestId
      );
      try {
        await waitForUploadImagesReady(generationRequestId, runUploadMode !== 'batch');
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error || '图片预处理等待失败');
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          message,
          { status: 'failed' }
        );
        logRuntime('image', 'error', '生成等待图片预处理失败', { error: message }, generationRequestId);
        generateSubmitLockedRef.current = false;
        return;
      }
      runProductImages = [...productImagesRef.current];
      runReferenceImages = [...referenceImagesRef.current];
    }
    if (runUploadMode === 'batch' && !isRetryingFailedBatch) {
      setCompletedProductStyles([]);
      setFailedProductStyles([]);
    }
    const abortController = new AbortController();
    beginImageGenerationJob(generationRequestId, abortController);
    batchPreprocessStoppedRef.current = false;
    setAiAnalysisStatus('idle');
    setAiGeneratedPrompt('');
    generateSubmitLockedRef.current = false;
    let smartComposerPreviewTasksCreated = false;
    if (shouldCreateSmartComposerPreviewTasks) {
      const smartPreviewCount = runGenerationMode === 'inline' ? 1 : Math.max(runImageCount, 1);
      addPreviewTasks(
        createPreviewTasks(generationRequestId, smartPreviewCount, runSmartGenerationLabel)
          .map(task => ({ ...task, phaseLabel: '提示词生成中', canRetry: true }))
      );
      smartComposerPreviewTasksCreated = true;
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        `${runSmartGenerationLabel}已进入生成队列 | 正在生成提示词`
      );
    }
    const batchSmartTemplateReferenceInputMap = new Map<string, { paths: string[]; labels: string[] }>();

    try {
      const smartTemplateReferences = uniqueSmartTemplateReferenceImages(runUploadMode === 'batch'
        ? [runSmartGenerationRequest]
        : [runSmartGenerationRequest]);
      if (smartTemplateReferences.length > 0 && runUploadMode !== 'batch') {
        const preparedTemplateReferences = await prepareSmartTemplateReferenceImages(
          smartTemplateReferences,
          `${generationRequestId}-smart-template-reference`
        );
        runReferenceImages = [...preparedTemplateReferences, ...runReferenceImages];
        logRuntime('image', 'debug', '智能模板私有参考图已加入生成输入', {
          requestId: generationRequestId,
          count: preparedTemplateReferences.length,
          roles: preparedTemplateReferences.map(image => image.referenceRole || 'generalReference'),
          files: summarizeDebugPaths(preparedTemplateReferences.map(image => image.tempFilePath || image.relativePath || '')),
        }, generationRequestId);
      }
      if (runUploadMode === 'batch' && batchSmartGenerationRequests.length > 0) {
        for (const request of batchSmartGenerationRequests) {
          if (!request.templateReferenceImages.length) continue;
          const preparedTemplateReferences = await prepareSmartTemplateReferenceImages(
            request.templateReferenceImages,
            `${generationRequestId}-smart-template-reference-${request.itemId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
          );
          const paths = preparedTemplateReferences
            .map(image => image.tempFilePath || '')
            .filter(Boolean);
          const labels = request.templateReferenceImages
            .slice(0, paths.length)
            .map((image, index) => getSmartTemplateReferenceLabel(image.role, index));
          batchSmartTemplateReferenceInputMap.set(request.itemId, { paths, labels });
          logRuntime('image', 'debug', '批量智能模板私有参考图已暂存', {
            requestId: generationRequestId,
            itemId: request.itemId,
            title: request.title,
            count: paths.length,
            files: summarizeDebugPaths(paths),
          }, generationRequestId);
        }
      }
      let finalPrompt = runPromptText || 'A stunning commercial product photography';
      let promptSnapshotSource: ImageGenerationPromptSnapshotSource = 'direct';
      let promptInputSnapshot = runPromptText;
      let generatedPromptSnapshot = finalPrompt;

      // Resolve effective API config: skill overrides > unified global settings
      const activeSkill = runActiveSkillId ? installedSkills.find(s => s.id === runActiveSkillId) : null;
      const activeFixedTemplate = getFixedTemplate(runFixedTemplateId);
      const isFixedTemplateMode = runPromptTemplateMode === 'fixed' && Boolean(activeFixedTemplate);
      const isDetailSectionSkill = activeSkill?.id === 'detail-page-section';
      const effectiveTextEndpoint = buildChaojizhitiEndpoint(activeSkill?.config?.endpoint || apiConfig.endpoint);
      const effectiveTextKey = activeSkill?.config?.apiKey || apiConfig.apiKey;
      const effectiveTextModel = activeSkill?.config?.textModel || runSelectedTextModel;
      const effectiveImageEndpoint = buildChaojizhitiEndpoint(activeSkill?.config?.endpoint || apiConfig.imageEndpoint);
      const effectiveImageKey = activeSkill?.config?.apiKey || apiConfig.imageApiKey;
      const effectiveImageModel = activeSkill?.config?.imageModel || activeSkill?.config?.model || runSelectedImageModel;
      if (!effectiveImageEndpoint.trim()) {
        throw new Error('模型配置缺少站点名，请先在模型配置中填写站点名。');
      }
      if (!effectiveImageKey.trim()) {
        throw new Error('模型配置缺少 API Key，请先在模型配置中填写 API Key。');
      }
      if (!effectiveImageModel.trim()) {
        throw new Error('模型配置缺少图片模型，请先在模型配置中选择图片模型。');
      }
      console.group(`%c🚀 [GENERATE ${generationRequestId}] handleGenerate started`, 'color:#4caf50;font-weight:bold;font-size:14px');
      console.log('🧭 Request ID:', generationRequestId);
      console.log('📋 Prompt:', finalPrompt.slice(0, 200));
      console.log('📋 Active skill:', activeSkill?.name || 'NONE');
      console.log('📋 Text model:', effectiveTextModel, '| Endpoint configured:', Boolean(effectiveTextEndpoint));
      console.log('📋 Image model:', effectiveImageModel, '| Endpoint configured:', Boolean(effectiveImageEndpoint));
      console.log('📋 Text API Key configured:', Boolean(effectiveTextKey));
      console.log('📋 Image API Key configured:', Boolean(effectiveImageKey));
      const runBatchProductImageCount = runBatchProductStyles.reduce((sum, style) => sum + style.imageCount, 0);
      const runProductInputLogCount = runUploadMode === 'batch' ? runBatchProductImageCount : runProductImages.length;
      console.log('📋 Product images:', runProductInputLogCount, '| Reference images:', runReferenceImages.length);
      console.log('📋 Upload mode:', runUploadMode);
      console.log('📋 Aspect ratio:', runAspectRatio, '| Resolution:', runResolution, '| Count:', runImageCount, '| Mode:', runGenerationMode, '| Quality:', runImageQuality, '| Format:', runImageOutputFormat);
      if (isFixedTemplateMode) {
        console.log('📋 Fixed template:', activeFixedTemplate?.name, '| Values:', runFixedTemplateValues);
      }
      if (effectiveImageModel.toLowerCase().startsWith('gpt')) {
        console.log('📋 GPT Fixed Size:', getGptImageSize(runAspectRatio, runResolution) || '❌ UNSUPPORTED');
      }
      console.log('📋 Label mode:', modelLabelMode, '| UI default:', runLabelMode);
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        buildLogSummaryLine(effectiveImageModel, runGenerationMode, runAspectRatio, runResolution, runSavePath)
      );
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        `输入快照 | 产品图: ${runProductInputLogCount} | 参考图: ${runReferenceImages.length}`
      );
      if (runSmartGenerationRequest) {
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          runSmartGenerationRequest.promptRole === 'ai_composer'
            ? `智能模板 | ${runSmartGenerationRequest.title} | AI 分析生成提示词 | ${runSmartComposerPrompt.length} 字`
            : `智能模板 | ${runSmartGenerationRequest.title} | 固定内置提示词 | ${runPromptText.length} 字`
        );
        if (runSmartGenerationQueueTotal > 1) {
          appendGenerationLogLine(
            setGenerationLogs,
            generationRequestId,
            `智能方案队列 | ${runSmartGenerationQueueIndex}/${runSmartGenerationQueueTotal} | 提交间隔: ${SMART_TEMPLATE_SUBMISSION_INTERVAL_MS / 1000}秒`
          );
        }
      }
      if (runUploadMode === 'batch') {
        const visibleStyleNames = runBatchProductStyles.map(style => style.styleName).slice(0, 8);
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `批量款式 | 款式数: ${runBatchProductStyles.length} | ${visibleStyleNames.join('、')}${runBatchProductStyles.length > visibleStyleNames.length ? '...' : ''}`
        );
      }
      if (isFixedTemplateMode) {
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `固定模板 | ${activeFixedTemplate?.name} | 产品名称: ${runFixedTemplateValues.productName?.trim() || '未填写'}`
        );
      }

      const needsAIEnhance = Boolean(activeSkill && effectiveTextKey);

      // Detect countDriven early to optimize Phase 1
      const countDrivenVar = activeSkill?.variables.find(v => v.type === 'multiselect' && v.countDriven);
      const multiSections = countDrivenVar
        ? String(runSkillVariables[countDrivenVar.key] || '').split(',').filter(Boolean)
        : [];
      const isCountDrivenMode = multiSections.length > 0;
      const shouldBuildBatchPromptsPerStyle = runUploadMode === 'batch';

      if (isDetailSectionSkill && runUploadMode !== 'batch' && runProductImages.length === 0) {
        throw new Error('详情页分区图必须上传至少 1 张产品图，不能只靠参考图或纯文字生成。');
      }
      if (isDetailSectionSkill && runUploadMode === 'batch' && runBatchProductStyles.length === 0) {
        throw new Error('详情页分区图批量模式必须选择包含图片的产品图父文件夹。');
      }
      if (runPromptTemplateMode === 'fixed' && !activeFixedTemplate) {
        throw new Error('请选择固定生成模板。');
      }
      if (isFixedTemplateMode && activeFixedTemplate) {
        const missingField = activeFixedTemplate.fields.find(field =>
          field.required && !String(runFixedTemplateValues[field.key] || '').trim()
        );
        if (missingField) {
          throw new Error(`固定生成 ${activeFixedTemplate.name} 时，必须填写${missingField.label}。`);
        }
      }
      if (isDetailSectionSkill && multiSections.length === 0) {
        throw new Error('详情页分区图至少需要选择 1 个分区类型后才能生成。');
      }

      // Web needs base64 data URLs; desktop passes staged file paths to Rust to avoid duplicating large images in JS memory.
      const productBase64List: string[] = [];
      const batchAnalysisProductPaths = runBatchProductStyles
        .flatMap(style => style.imagePaths)
        .slice(0, 3);
      const productTempPathList = runUploadMode === 'batch'
        ? batchAnalysisProductPaths
        : runProductImages
            .map(img => img.tempFilePath)
            .filter((value): value is string => Boolean(value));
      if (!isTauri()) {
        for (const img of runProductImages) {
          productBase64List.push(await prepareImageForModel(img));
        }
      }
      const referenceBase64List: string[] = [];
      let referenceTempPathList = runReferenceImages
        .map(img => img.tempFilePath)
        .filter((value): value is string => Boolean(value));
      const referenceIndexLabels = runReferenceImages
        .slice(0, MAX_REFERENCE_IMAGES_PER_REQUEST)
        .map((image, index) => buildReferenceIndexLabel(image, index));
      const baseReferenceTempPathList = referenceTempPathList.slice(0, MAX_REFERENCE_IMAGES_PER_REQUEST);
      if (!isTauri()) {
        for (const img of runReferenceImages) {
          referenceBase64List.push(await prepareImageForModel(img));
        }
      }
      const MAX_PRODUCT_IMAGES = MAX_BATCH_PRODUCT_IMAGES_PER_STYLE;
      const MAX_REFERENCE_IMAGES = MAX_REFERENCE_IMAGES_PER_REQUEST;
      let hasImageIndexGrid = false;
      const imageIndexPromptText = [
        runPromptText,
        runSmartComposerPrompt,
      ].filter(Boolean).join('\n\n');
      if (
        runUploadMode !== 'batch'
        && shouldBuildImageIndexGrid(runProductImages.length, runReferenceImages.length, imageIndexPromptText)
      ) {
        const indexGridDataUrl = await buildImageIndexGridForItems(
          runProductImages,
          runReferenceImages,
          MAX_PRODUCT_IMAGES,
          MAX_REFERENCE_IMAGES,
          buildReferenceIndexLabel,
          generationRequestId,
          imageIndexPromptText,
        );
        if (indexGridDataUrl) {
          hasImageIndexGrid = true;
          referenceTempPathList = referenceTempPathList.slice(0, MAX_REFERENCE_IMAGES);
          referenceBase64List.splice(
            0,
            referenceBase64List.length,
            ...referenceBase64List.slice(0, MAX_REFERENCE_IMAGES),
            indexGridDataUrl
          );
          logRuntime('image', 'debug', '单次索引图已以内存输入加入共享输入集合', {
            productImagePaths: summarizeDebugPaths(productTempPathList.slice(0, MAX_PRODUCT_IMAGES)),
            referenceImagePaths: summarizeDebugPaths(referenceTempPathList),
            referenceImages: summarizeDebugInlineImages(referenceBase64List),
            indexDataUrlChars: indexGridDataUrl.length,
          }, generationRequestId);
        }
      }
      const productInputCount = productTempPathList.length + productBase64List.length;
      const referenceInputCount = referenceTempPathList.length + referenceBase64List.length;
      const semanticReferenceInputCount = Math.min(runReferenceImages.length, MAX_REFERENCE_IMAGES);
      const maxReferenceImagesForModel = MAX_REFERENCE_IMAGES + (hasImageIndexGrid ? 1 : 0);
      logRuntime('image', 'debug', '前端生成输入快照', {
        uploadMode: runUploadMode,
        hasImageIndexGrid,
        productInputCount,
        referenceInputCount,
        semanticReferenceInputCount,
        maxProductImagesForModel: MAX_PRODUCT_IMAGES,
        maxReferenceImagesForModel,
        productImagePaths: summarizeDebugPaths(productTempPathList),
        referenceImagePaths: summarizeDebugPaths(referenceTempPathList),
        productImages: summarizeDebugInlineImages(productBase64List),
        referenceImages: summarizeDebugInlineImages(referenceBase64List),
      }, generationRequestId);
      if (productInputCount > MAX_PRODUCT_IMAGES) console.log(`[Token优化] 产品图截断: ${productInputCount} → ${MAX_PRODUCT_IMAGES}`);
      if (referenceInputCount > maxReferenceImagesForModel) console.log(`[Token优化] 参考图截断: ${referenceInputCount} → ${maxReferenceImagesForModel}`);

      // ── Phase 1: AI Prompt Enhancement (unified — all models go through proxy) ──
      if (runSmartGenerationRequest?.promptRole === 'ai_composer') {
        if (!effectiveTextEndpoint.trim()) {
          throw new Error(`${runSmartGenerationLabel}需要文字模型站点名，请先在模型配置中填写站点名。`);
        }
        if (!effectiveTextKey.trim()) {
          throw new Error(`${runSmartGenerationLabel}需要文字模型 API Key，请先在模型配置中填写 API Key。`);
        }
        if (!effectiveTextModel.trim()) {
          throw new Error(`${runSmartGenerationLabel}需要选择文字模型。`);
        }

        setAiAnalysisStatus('analyzing');
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `${runSmartGenerationLabel}分析 | 文字模型: ${effectiveTextModel}`
        );

        const textRequestId = `${generationRequestId}-smart-${runSmartGenerationRequest.type}`;
        let aiPrompt = '';
        try {
          aiPrompt = await callTextModel({
            batchId: generationRequestId,
            endpoint: effectiveTextEndpoint,
            apiKey: effectiveTextKey,
            model: effectiveTextModel,
            prompt: runSmartComposerPrompt,
            requestId: textRequestId,
            signal: abortController.signal,
            productImages: isTauri() ? [] : productBase64List.slice(0, MAX_PRODUCT_IMAGES),
            referenceImages: referenceBase64List.slice(0, maxReferenceImagesForModel),
            productImagePaths: isTauri() ? productTempPathList.slice(0, MAX_PRODUCT_IMAGES) : [],
            referenceImagePaths: isTauri() ? referenceTempPathList.slice(0, maxReferenceImagesForModel) : [],
            labelMode: modelLabelMode,
            maxTokens: 8000,
          });
        } catch (error) {
          const textErrorMessage = stringifyGenerationError(error, `${runSmartGenerationLabel}提示词生成失败`);
          appendGenerationLogLine(
            setGenerationLogs,
            generationRequestId,
            `${runSmartGenerationLabel}提示词生成失败 | 原因: ${extractFailureCode(textErrorMessage)}`,
            {
              fetched: 'failed',
              saved: 'failed',
              failureCode: extractFailureCode(textErrorMessage),
            }
          );
          throw error;
        }
        const composedPrompt = aiPrompt.trim();
        if (!composedPrompt) {
          throw new Error(`${runSmartGenerationLabel}没有生成有效提示词。`);
        }
        const finalSmartPrompt = [
          composedPrompt,
          runSmartGenerationRequest.parameterGuard || '',
        ].filter(Boolean).join('\n\n').trim();
        promptSnapshotSource = 'smart-composer';
        promptInputSnapshot = runSmartComposerPrompt;
        generatedPromptSnapshot = finalSmartPrompt;
        finalPrompt = finalSmartPrompt;
        setAiGeneratedPrompt(finalSmartPrompt);
        setAiAnalysisStatus('done');
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `${runSmartGenerationLabel}提示词已生成并暂存 | ${finalSmartPrompt.length} 字`
        );
        setPreviewTasks(previous =>
          previous.map(task =>
            task.batchId === generationRequestId && task.status === 'running'
              ? { ...task, phaseLabel: '图片生成中' }
              : task
          )
        );
      } else if (isFixedTemplateMode && activeFixedTemplate && runUploadMode !== 'batch') {
        const effectiveFixedTemplateValues = normalizeFixedTemplateValues(
          activeFixedTemplate,
          runFixedTemplateValues
        );
        const fixedPromptFallback = buildFixedTemplatePrompt(
          activeFixedTemplate,
          effectiveFixedTemplateValues,
          runPromptText,
          runAspectRatio,
          runResolution
        );
        let fixedPrompt = fixedPromptFallback;

        if (isTauri()) {
          try {
            const composed = await composeBackendPrompt({
              mode: activeFixedTemplate.mode,
              userInput: runPromptText,
              variables: Object.fromEntries(
                Object.entries(effectiveFixedTemplateValues).map(([key, value]) => [key, String(value)])
              ),
              globalParams: {
                aspectRatio: runAspectRatio,
                resolution: runResolution,
              },
            });
            fixedPrompt = composed.prompt || fixedPromptFallback;
          } catch (error) {
            console.warn('[Desktop Compose] 后端固定模板 prompt 组装失败，回退前端逻辑:', error);
          }
        }

        finalPrompt = fixedPrompt;
        promptSnapshotSource = 'fixed-template';
        promptInputSnapshot = runPromptText;
        generatedPromptSnapshot = fixedPrompt;
        setAiGeneratedPrompt(fixedPrompt);
        setAiAnalysisStatus('done');
      } else if (needsAIEnhance && !shouldBuildBatchPromptsPerStyle) {
        if (isCountDrivenMode) {
          setAiAnalysisStatus('done');
          console.log(`[countDriven] 跳过 Phase 1，${multiSections.length} 个分区将独立调用 AI`);
        } else {
          setAiAnalysisStatus('analyzing');

          const analysisRequestFallback = activeSkill
            ? buildSkillPrompt(activeSkill, runPromptText, runSkillVariables, { aspectRatio: runAspectRatio, resolution: runResolution })
            : `You are a professional e-commerce image designer.
User's core requirement: "${runPromptText}"

Generate a detailed English image generation prompt based on the user's requirement.
Important: the user's description is the highest priority, you only supplement professional details.
Output the prompt directly, no other explanations.`;
          let analysisRequest = analysisRequestFallback;
          let postEnhancePrompt = activeSkill?.prompts.enhance?.trim() || '';

          if (isTauri()) {
            try {
              const composed = await composeBackendPrompt({
                mode: activeSkill ? 'skill-analysis' : 'default-analysis',
                userInput: runPromptText,
                skill: activeSkill ?? null,
                variables: Object.fromEntries(
                  Object.entries(runSkillVariables).map(([key, value]) => [key, String(value)])
                ),
                globalParams: {
                  aspectRatio: runAspectRatio,
                  resolution: runResolution,
                },
              });
              analysisRequest = composed.prompt || analysisRequestFallback;
              postEnhancePrompt = composed.postEnhance?.trim() || postEnhancePrompt;
            } catch (error) {
              console.warn('[Desktop Compose] 后端 prompt 组装失败，回退前端逻辑:', error);
            }
          }

          try {
            // Unified text call — works for all models (OpenAI, Gemini, Claude, etc.)
            const textRequestId = `${generationRequestId}-text-main`;
            console.log(`🧭 [${textRequestId}] 开始 Phase 1 文字提示词生成`);
            const aiPrompt = await callTextModel({
              batchId: generationRequestId,
              endpoint: effectiveTextEndpoint,
              apiKey: effectiveTextKey,
              model: effectiveTextModel,
              prompt: analysisRequest,
              requestId: textRequestId,
              signal: abortController.signal,
              productImages: isTauri() ? [] : productBase64List.slice(0, MAX_PRODUCT_IMAGES),
              referenceImages: referenceBase64List.slice(0, maxReferenceImagesForModel),
              productImagePaths: isTauri() ? productTempPathList.slice(0, MAX_PRODUCT_IMAGES) : [],
              referenceImagePaths: isTauri() ? referenceTempPathList.slice(0, maxReferenceImagesForModel) : [],
              labelMode: modelLabelMode,
            });
            if (aiPrompt) {
              finalPrompt = aiPrompt;
              promptSnapshotSource = 'skill-text-enhance';
              promptInputSnapshot = analysisRequest;
              generatedPromptSnapshot = aiPrompt;
              setAiGeneratedPrompt(aiPrompt);
            }
          } catch (e) {
            console.warn('[Smart Mode] 文字模型调用失败，回退原始 Prompt:', e);
          }
          setAiAnalysisStatus('done');

          // Append skill enhance prompt if available
          if (postEnhancePrompt) {
            finalPrompt = `${finalPrompt}\n\n${postEnhancePrompt}`;
            generatedPromptSnapshot = finalPrompt;
          }
        }
      } else if (activeSkill) {
        // Skill selected but no text model: use enhance prompt directly
        const varContext = activeSkill.variables
          .filter(v => runSkillVariables[v.key] !== undefined && runSkillVariables[v.key] !== '')
          .map(v => `${v.label}: ${runSkillVariables[v.key]}`)
          .join(', ');
        finalPrompt = `${runPromptText}. ${activeSkill.prompts.enhance}${varContext ? `. ${varContext}` : ''}`;
        promptSnapshotSource = 'skill-direct';
        promptInputSnapshot = runPromptText;
        generatedPromptSnapshot = finalPrompt;
      }

      const enrichedPrompt = finalPrompt;
      const effectiveCount = isCountDrivenMode ? multiSections.length : runImageCount;
      let sectionPrompts: string[] | null = null;

      if (isCountDrivenMode && countDrivenVar && !shouldBuildBatchPromptsPerStyle) {
        if (!activeSkill || !effectiveTextKey) {
          throw new Error('详情页分区图必须先使用文字模型生成分区提示词，请先配置可用的文字模型和 API Key。');
        }

        setAiAnalysisStatus('analyzing');
        sectionPrompts = await Promise.all(multiSections.map(async (section) => {
          const textRequestId = `${generationRequestId}-text-section-${section}`;
          const sectionVars = { ...runSkillVariables, [countDrivenVar.key]: section };
          const productName = String(runSkillVariables['productName'] || '');
          const sellingPoints = String(runSkillVariables['focusPoint'] || '');
          const detailStyle = String(runSkillVariables['detailStyle'] || '');
          const customDetailStyle = String(runSkillVariables['__custom_detailStyle'] || '');
          const detailStyleDirective = resolveDetailStyleDirective(activeSkill, detailStyle, customDetailStyle);
          const goldenTemplate = getSectionPrompt(
            section,
            productName,
            runAspectRatio,
            runResolution,
            sellingPoints,
            activeSkill.sectionPromptOverrides
          );
          const sectionEnhance = getResolvedSectionEnhance(section, activeSkill.sectionPromptOverrides);
          const inputGuardrail = [
            productInputCount > 0
              ? 'PRODUCT IMAGE RULE: Treat uploaded product photos as the single source of truth for product identity. Preserve exact shape, materials, colors, logo placement, structure, and proportions. Do not redesign the product.'
              : '',
            semanticReferenceInputCount > 0
              ? 'REFERENCE IMAGE RULE: Use uploaded reference images only for style direction such as composition, lighting, color tone, layout rhythm, and atmosphere. Do not copy any reference product, packaging, logo, or unique design.'
              : hasImageIndexGrid
                ? 'IMAGE INDEX RULE: The extra uploaded reference-path image is only a system image index for numbering and grouping product photos. Do not treat it as a visual style reference.'
                : 'NO REFERENCE IMAGE RULE: Since no reference images are provided, default to clean, conversion-focused e-commerce detail page photography. Prioritize clarity, product readability, feature communication, and text-overlay space over artistic experimentation.',
            detailStyleDirective
              ? detailStyleDirective
              : 'DETAIL PAGE STYLE RULE: Auto-select one coherent detail-page style for the whole series based on the product category, uploaded product images, selling points, and any reference images. Once chosen, keep it consistent across all selected sections.',
            'SERIES CONSISTENCY RULE: Treat all selected sections in this run as one coherent detail-page image series. Keep a unified visual language across sections, including color tendency, lighting family, material rendering tone, cleanliness level, and commercial mood. Scene and angle may change, but the style system must remain consistent.',
            'DETAIL PAGE RULE: Generate an image suitable for an e-commerce detail page section, not a movie poster, fashion campaign, or abstract concept art. The product must stay clearly identifiable and the composition must support later text overlay.',
          ].filter(Boolean).join('\n\n');
          const sectionRequestFallback = buildSkillPrompt(activeSkill, runPromptText, sectionVars, { aspectRatio: runAspectRatio, resolution: runResolution })
            + `\n\n=== INPUT GUARDRAILS ===\n${inputGuardrail}`
            + (goldenTemplate
              ? `\n\n=== GOLDEN TEMPLATE (complete this, do NOT rewrite) ===\n${goldenTemplate}\n\nComplete the above template by filling [MATERIAL_DETAIL] and [SCENE_DETAIL] based on your analysis of the product photos and product name. Keep ALL camera/lighting/composition parameters exactly as written. Output 200-300 words.`
              : `\n\nCurrent section type: "${section}". Generate a professional English image prompt specifically for this section.`);
          let sectionRequest = sectionRequestFallback;
          let sectionPostEnhance = sectionEnhance;

          if (isTauri()) {
            try {
              const composed = await composeBackendPrompt({
                mode: 'detail-section-analysis',
                userInput: runPromptText,
                skill: activeSkill,
                variables: Object.fromEntries(
                  Object.entries(sectionVars).map(([key, value]) => [key, String(value)])
                ),
                globalParams: {
                  aspectRatio: runAspectRatio,
                  resolution: runResolution,
                },
                selectedSection: section,
                productImageCount: productInputCount,
                referenceImageCount: semanticReferenceInputCount,
              });
              sectionRequest = composed.prompt || sectionRequestFallback;
              sectionPostEnhance = composed.postEnhance?.trim() || sectionEnhance;
            } catch (error) {
              console.warn('[Desktop Compose] 后端分区 prompt 组装失败，回退前端逻辑:', error);
            }
          }

          console.log(`🧭 [${textRequestId}] 开始分区提示词生成，分区:`, section);
          const aiPrompt = await callTextModel({
            batchId: generationRequestId,
            endpoint: effectiveTextEndpoint,
            apiKey: effectiveTextKey,
            model: effectiveTextModel,
            prompt: sectionRequest,
            requestId: textRequestId,
            signal: abortController.signal,
            productImages: isTauri() ? [] : productBase64List.slice(0, MAX_PRODUCT_IMAGES),
            referenceImages: referenceBase64List.slice(0, maxReferenceImagesForModel),
            productImagePaths: isTauri() ? productTempPathList.slice(0, MAX_PRODUCT_IMAGES) : [],
            referenceImagePaths: isTauri() ? referenceTempPathList.slice(0, maxReferenceImagesForModel) : [],
            labelMode: modelLabelMode,
          });

          if (!aiPrompt.trim()) {
            throw new Error(`[分区 ${section}] 文字模型没有返回有效提示词，已中断生成。`);
          }

          // Use per-section enhance instead of generic skill enhance
          return sectionPostEnhance
            ? `${aiPrompt}\n\n${sectionPostEnhance}`
            : aiPrompt;
        }));
        setAiGeneratedPrompt(sectionPrompts[0] || '');
        setAiAnalysisStatus('done');
      }

      // ── Phase 2: Image Generation (unified — all models go through proxy) ──
      const basePromptsForImages = Array.from({ length: effectiveCount }).map((_, idx) => {
        if (multiSections.length > 0 && countDrivenVar) {
          return sectionPrompts?.[idx] || '';
        }
        return enrichedPrompt;
      });
      const promptSnapshotsForImages: ImageGenerationPromptSnapshot[] = basePromptsForImages.map((basePrompt, index) => {
        const itemId = String(index + 1).padStart(6, '0');
        const finalImagePrompt = hasImageIndexGrid
          ? prependImageIndexDirective(basePrompt, referenceIndexLabels)
          : basePrompt;
        return createImageGenerationPromptSnapshot({
          id: `${generationRequestId}-${itemId}-prompt`,
          batchId: generationRequestId,
          itemId,
          source: multiSections.length > 0 && countDrivenVar ? 'detail-section' : promptSnapshotSource,
          promptInputSnapshot: multiSections.length > 0 && countDrivenVar
            ? `${runPromptText}\n\n分区: ${multiSections[index] || index + 1}`
            : promptInputSnapshot,
          generatedPromptSnapshot: multiSections.length > 0 && countDrivenVar
            ? basePrompt
            : generatedPromptSnapshot,
          finalPromptSnapshot: finalImagePrompt,
          productImagePaths: productTempPathList.slice(0, MAX_PRODUCT_IMAGES),
          referenceImagePaths: referenceTempPathList.slice(0, maxReferenceImagesForModel),
          productImages: productBase64List.slice(0, MAX_PRODUCT_IMAGES),
          referenceImages: referenceBase64List.slice(0, maxReferenceImagesForModel),
          hasImageIndexGrid,
          settingsSnapshot: {
            generationMode: runGenerationMode === 'inline' ? 'inline' : 'single',
            aspectRatio: runAspectRatio,
            resolution: runResolution,
            imageQuality: runImageQuality,
            imageOutputFormat: runImageOutputFormat,
            labelMode: modelLabelMode,
            outputCount: runGenerationMode === 'inline' ? effectiveCount : undefined,
          },
        });
      });
      const promptsForImages = promptSnapshotsForImages.map(snapshot => snapshot.finalPromptSnapshot);

      if (runUploadMode !== 'batch') {
        logRuntime('image', 'debug', '提示词阶段完成', {
          requestId: generationRequestId,
          promptSnapshots: promptSnapshotsForImages.map(snapshot => ({
            id: snapshot.id,
            itemId: snapshot.itemId,
            source: snapshot.source,
            promptInputChars: snapshot.promptInputSnapshot.length,
            generatedPromptChars: snapshot.generatedPromptSnapshot.length,
            finalPromptChars: snapshot.finalPromptSnapshot.length,
            finalPromptHash: createPromptSnapshotHash(snapshot.finalPromptSnapshot),
            hasImageIndexGrid: snapshot.hasImageIndexGrid,
            productImagePaths: summarizeDebugPaths(snapshot.productImagePaths),
            referenceImagePaths: summarizeDebugPaths(snapshot.referenceImagePaths),
          })),
        }, generationRequestId);
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `提示词阶段完成 | 已暂存: ${promptSnapshotsForImages.length} 条`
        );
      }

      if (runGenerationMode === 'inline' && !effectiveImageModel.toLowerCase().startsWith('gpt')) {
        throw new Error('内联生成仅支持 GPT 图片模型。');
      }

      if (shouldBuildBatchPromptsPerStyle && isCountDrivenMode && countDrivenVar && runGenerationMode === 'inline') {
        throw new Error('批量详情页分区图包含多条分区提示词，不能使用内联生成。');
      }

      if (runGenerationMode === 'inline') {
        const uniquePrompts = new Set(promptsForImages.map(item => item.trim()));
        if (uniquePrompts.size > 1) {
          throw new Error('内联生成仅支持同一提示词的一组图片，当前任务包含多条不同提示词。');
        }
      }

      if (promptsForImages.some(prompt => !prompt.trim())) {
        throw new Error('存在空的图片提示词，已中断生成。');
      }

      if (isTauri()) {
        const normalizedSavePath = runSavePath.trim();
        const commonReferenceImagePaths = baseReferenceTempPathList.slice(0, MAX_REFERENCE_IMAGES);
        const commonReferenceImageLabels = referenceIndexLabels.slice(0, MAX_REFERENCE_IMAGES);
        const buildBatchPromptsForStyle = createBatchPromptBuilder({
          generationRequestId,
          abortSignal: abortController.signal,
          promptText: runPromptText,
          useBatchParameterFile,
          promptTemplateMode: runPromptTemplateMode,
          generationMode: runGenerationMode,
          effectiveCount,
          activeSkill: activeSkill ?? null,
          needsAIEnhance,
          isCountDrivenMode,
          countDrivenVar,
          multiSections,
          skillVariables: runSkillVariables,
          activeFixedTemplate: isFixedTemplateMode ? activeFixedTemplate : null,
          fixedTemplateValues: runFixedTemplateValues,
          aspectRatio: runAspectRatio,
          resolution: runResolution,
          effectiveTextEndpoint,
          effectiveTextKey,
          effectiveTextModel,
          labelMode: modelLabelMode,
          normalizeFixedTemplateValues,
          buildFixedTemplatePrompt,
          resolveDetailStyleDirective,
          callTextModel,
          setAiAnalysisStatus,
          setAiGeneratedPrompt,
          maxReferenceImages: MAX_REFERENCE_IMAGES,
          buildImageIndexGridForPaths: (productPaths, referencePaths, referenceLabels, debugRequestId, promptTextForIndex) => buildImageIndexGridForPaths(
            productPaths,
            referencePaths,
            MAX_PRODUCT_IMAGES,
            MAX_REFERENCE_IMAGES,
            referenceLabels,
            debugRequestId,
            promptTextForIndex,
          ),
          getSmartTemplateReferencePaths: request =>
            batchSmartTemplateReferenceInputMap.get(request.itemId) || { paths: [], labels: [] },
        });
        if (runUploadMode === 'batch') {
          batchChildBatchIdsRef.current.set(generationRequestId, new Set<string>());
          const batchThreadCount = clampBatchThreadCount(threadCount);
          const validStyleEntries = runBatchProductStyles
            .map((style, styleIndex) => ({
              style,
              styleIndex,
              productImagePaths: style.imagePaths.filter(Boolean).slice(0, MAX_PRODUCT_IMAGES),
              styleReferencePaths: useBatchReferenceFolder
                ? (style.referenceImagePaths || []).filter(Boolean).slice(0, MAX_REFERENCE_IMAGES)
                : [],
            }))
            .filter(entry => entry.productImagePaths.length > 0);

          if (validStyleEntries.length === 0) {
            throw new Error('批量模式需要选择包含图片的产品图文件夹，子文件夹会作为款式任务。');
          }

          const isBatchSmartTemplateMode = runPromptTemplateMode === 'smart' && !activeSkill;
          type BatchStyleQueueEntry = typeof validStyleEntries[number] & {
            smartRequestId?: string;
            smartRequestTitle?: string;
            smartTaskIndex?: number;
            smartTaskCount?: number;
            smartRequest?: SmartGenerationRunRequest;
          };
          const batchTaskEntries: BatchStyleQueueEntry[] = isBatchSmartTemplateMode
            ? validStyleEntries.flatMap(entry => {
                const referenceCandidates = entry.styleReferencePaths.length > 0
                  ? entry.styleReferencePaths
                  : commonReferenceImagePaths;
                const stylePromptInput = buildBatchStylePromptInput(runPromptText, entry.style, useBatchParameterFile);
                const smartRequests = resolveActiveSmartGenerationRequests(stylePromptInput, {
                  hasReferenceImages: referenceCandidates.length > 0,
                });
                if (smartRequests.length === 0) {
                  return [{
                    ...entry,
                    smartTaskIndex: 1,
                    smartTaskCount: 1,
                  }];
                }
                return smartRequests.map((request, requestIndex) => ({
                  ...entry,
                  smartRequestId: request.itemId,
                  smartRequestTitle: request.title,
                  smartTaskIndex: requestIndex + 1,
                  smartTaskCount: smartRequests.length,
                  smartRequest: request,
                }));
              })
            : validStyleEntries;

          appendGenerationLogLine(
            setGenerationLogs,
            generationRequestId,
            isBatchSmartTemplateMode
              ? `批量流水线开始 | 任务并发: ${batchThreadCount} | 款式数: ${validStyleEntries.length} | 任务数: ${batchTaskEntries.length} | 任务间隔: ${BATCH_TASK_START_INTERVAL_MS / 1000}秒`
              : `批量流水线开始 | 并发: ${batchThreadCount} | 款式数: ${validStyleEntries.length}`
          );
          appendGenerationLogLine(
            setGenerationLogs,
            generationRequestId,
            isBatchSmartTemplateMode
              ? `图片模型生成开始 | 图片模型: 按模板配置 | 任务数: ${batchTaskEntries.length}`
              : `图片模型生成开始 | 图片模型: ${effectiveImageModel} | 任务数: ${batchTaskEntries.length}`
          );

          const batchResults: BackendImageResult[] = [];
          const batchFailures: BackendImageFailure[] = [];
          const batchCompletions: Promise<BackendImageBatchCompleted | null>[] = [];
          const batchStyleDetails: Awaited<ReturnType<typeof buildBatchStyleTaskDetail>>[] = [];
          let batchSuccess = 0;
          let batchFailed = 0;
          let batchCanceled = 0;

          const estimateStylePreviewCount = (style: BatchProductStyle, hasReferenceImages: boolean) => {
            if (runPromptTemplateMode === 'smart' && !activeSkill) {
              const stylePromptInput = buildBatchStylePromptInput(runPromptText, style, useBatchParameterFile);
              const requestCount = resolveActiveSmartGenerationRequests(stylePromptInput, { hasReferenceImages }).length;
              return Math.max(requestCount, 1);
            }
            if (runGenerationMode === 'inline') return 1;
            if (isCountDrivenMode && countDrivenVar) {
              return Math.max(multiSections.length, 1);
            }
            return Math.max(effectiveCount, 1);
          };

          const createBatchPreviewPlaceholders = (
            backendBatchId: string,
            styleName: string,
            previewCount: number
          ) => {
            const tasks = Array.from({ length: Math.max(previewCount, 1) }).map((_, index) => {
              const itemId = String(index + 1).padStart(6, '0');
              return {
                id: `${backendBatchId}-${itemId}`,
                batchId: backendBatchId,
                itemId,
                label: previewCount > 1 ? `${styleName} ${index + 1}` : styleName,
                status: 'running' as const,
                phaseLabel: '提示词生成中',
                canRetry: true,
              };
            });
            addPreviewTasks(tasks);
            return tasks;
          };

          const isBatchGenerationStopped = () =>
            Boolean(activeImageJobsRef.current.get(generationRequestId)?.stopRequested);

          const runStylePipeline = async (entry: BatchStyleQueueEntry) => {
            if (isBatchGenerationStopped()) return;

            const { style, styleIndex, styleReferencePaths } = entry;
            const styleName = style.styleName || `款式 ${styleIndex + 1}`;
            const taskIdSuffix = entry.smartRequestId
              ? `-task-${entry.smartRequestId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
              : '';
            const backendBatchId = `${generationRequestId}-style-${styleIndex + 1}${taskIdSuffix}`;
            const referenceCandidates = styleReferencePaths.length > 0
              ? styleReferencePaths
              : commonReferenceImagePaths;
            const previewCount = entry.smartRequestId || isBatchSmartTemplateMode
              ? 1
              : estimateStylePreviewCount(style, referenceCandidates.length > 0);
            const previewLabel = entry.smartRequestTitle
              ? `${styleName} | ${entry.smartRequestTitle}`
              : styleName;

            if (isBatchGenerationStopped()) {
              return;
            }

            batchChildBatchIdsRef.current.get(generationRequestId)?.add(backendBatchId);
            createBatchPreviewPlaceholders(backendBatchId, previewLabel, previewCount);
            setPreviewTasks(previous =>
              previous.map(task =>
                task.batchId === backendBatchId && task.status === 'running'
                  ? { ...task, phaseLabel: '图片预处理中' }
                  : task
              )
            );

            appendGenerationLogLine(
              setGenerationLogs,
              generationRequestId,
              entry.smartRequestTitle
                ? `任务开始 | 款式: ${styleName} | 模板: ${entry.smartRequestTitle} | ${entry.smartTaskIndex || 1}/${entry.smartTaskCount || 1}`
                : `款式开始 | ${styleName}`
            );
            const preprocessRequestId = `${backendBatchId}-preprocess`;
            const preparedProductImagePaths = await ensureBatchImagesPreprocessed(
              entry.productImagePaths,
              preprocessRequestId
            );
            const preparedStyleReferencePaths = await ensureBatchImagesPreprocessed(
              styleReferencePaths,
              preprocessRequestId
            );
            const preparedStyle: BatchProductStyle = {
              ...style,
              imagePaths: preparedProductImagePaths,
              referenceImagePaths: preparedStyleReferencePaths,
            };
            if (isBatchGenerationStopped()) {
              return;
            }
            setPreviewTasks(previous =>
              previous.map(task =>
                task.batchId === backendBatchId && task.status === 'running'
                  ? { ...task, phaseLabel: '提示词生成中' }
                  : task
              )
            );
            appendGenerationLogLine(
              setGenerationLogs,
              generationRequestId,
              `款式: ${styleName} | 图片预处理完成 | 产品图: ${preparedProductImagePaths.length} | 参考图: ${preparedStyleReferencePaths.length}`
            );
            logRuntime('image', 'debug', '批量款式任务开始', {
              parentBatchId: generationRequestId,
              backendBatchId,
              styleName,
              smartRequestId: entry.smartRequestId || '',
              smartRequestTitle: entry.smartRequestTitle || '',
              styleIndex: styleIndex + 1,
              productImagePaths: summarizeDebugPaths(preparedProductImagePaths),
              styleReferencePaths: summarizeDebugPaths(preparedStyleReferencePaths),
              commonReferenceImagePaths: summarizeDebugPaths(commonReferenceImagePaths),
              referenceSource: preparedStyleReferencePaths.length > 0
                ? 'style-reference-folder'
                : commonReferenceImagePaths.length > 0
                  ? 'fixed-common-reference'
                  : 'none',
              previewCount,
            }, backendBatchId);
            let styleDetail: Awaited<ReturnType<typeof buildBatchStyleTaskDetail>>;
            try {
              styleDetail = await buildBatchStyleTaskDetail(preparedStyle, styleIndex, {
                maxProductImages: MAX_PRODUCT_IMAGES,
                maxReferenceImages: MAX_REFERENCE_IMAGES,
                useBatchReferenceFolder,
                commonReferenceImagePaths,
                commonReferenceImageLabels,
                hasUploadedCommonReferences: runReferenceImages.length > 0,
                basePrompt: runPromptText,
                useBatchParameterFile,
                generationRequestId,
                smartRequestId: entry.smartRequestId,
                buildPromptsForStyle: buildBatchPromptsForStyle,
              });
            } catch (error) {
              const errorMessage = stringifyGenerationError(error, '批量款式提示词生成失败');
              const failureCode = extractFailureCode(errorMessage);
              batchFailed += previewCount;
              batchFailures.push({
                itemId: '000001',
                styleName,
                error: errorMessage,
                failureType: 'error',
                attempts: 1,
              });
              setFailedProductStyles(previous => Array.from(new Set([...previous, styleName])));
              setPreviewTasks(previous =>
                previous.map(task =>
                  task.batchId === backendBatchId
                    ? {
                        ...task,
                        status: 'failed' as const,
                        failureCode,
                        canRetry: false,
                      }
                    : task
                )
              );
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `款式: ${styleName} | 提示词生成失败 | 原因: ${failureCode}`,
                {
                  fetched: 'failed',
                  saved: 'failed',
                  failureCode,
                }
              );
              return;
            }
            batchStyleDetails.push(styleDetail);
            setPreviewTasks(previous =>
              previous.map(task =>
                task.batchId === backendBatchId && task.status === 'running'
                  ? { ...task, phaseLabel: '图片生成中' }
                  : task
              )
            );
            buildBatchPreflightLogLines([styleDetail], 1)
              .forEach(line => appendGenerationLogLine(setGenerationLogs, generationRequestId, line));
            const imageBatchGenerationMode = isBatchSmartTemplateMode ? 'single' : runGenerationMode;
            const imageBatchOutputCount = imageBatchGenerationMode === 'inline' ? effectiveCount : undefined;
            const taskImageModel = isBatchSmartTemplateMode
              ? entry.smartRequest?.imageModel?.trim() || effectiveImageModel
              : effectiveImageModel;
            const taskAspectRatio = isBatchSmartTemplateMode
              ? entry.smartRequest?.aspectRatio || runAspectRatio
              : runAspectRatio;
            const taskResolution = isBatchSmartTemplateMode
              ? entry.smartRequest?.resolution || runResolution
              : runResolution;
            logRuntime('image', 'debug', '批量款式即将提交图片模型', {
              parentBatchId: generationRequestId,
              backendBatchId,
              styleName,
              imageModel: taskImageModel,
              aspectRatio: taskAspectRatio,
              resolution: taskResolution,
              promptCount: styleDetail.prompts.length,
              promptChars: styleDetail.prompts.map(prompt => prompt.length),
              productImagePaths: summarizeDebugPaths(styleDetail.productImagePaths),
              referenceImagePaths: summarizeDebugPaths(styleDetail.referenceImagePaths),
            }, backendBatchId);

            const stylePromptTasks = imageBatchGenerationMode === 'inline'
              ? [styleDetail.promptTasks[0]]
              : styleDetail.promptTasks;
            const stylePrompts = stylePromptTasks.map(task => task.prompt);
            if (stylePrompts.some(prompt => !prompt?.trim())) {
              throw new Error(`款式 ${styleName} 存在空的图片提示词。`);
            }
            stylePrompts.forEach((prompt, promptIndex) => {
              logFullPromptDebug('image', '最终提交图片模型提示词', backendBatchId, prompt, {
                parentBatchId: generationRequestId,
                styleName,
                promptIndex: promptIndex + 1,
                promptCount: stylePrompts.length,
                source: 'batch-style',
              });
            });

            stylePromptTasks.forEach((promptTask, promptIndex) => {
              const prompt = promptTask.prompt;
              const itemId = String(promptIndex + 1).padStart(6, '0');
              previewTaskRetryRequestsRef.current.set(`${backendBatchId}-${itemId}`, {
                request: {
                  batchId: backendBatchId,
                  endpoint: effectiveImageEndpoint,
                  apiKey: effectiveImageKey,
                  imageModel: taskImageModel,
                  generationMode: imageBatchGenerationMode === 'inline' ? 'inline' : 'single',
                  prompts: [prompt],
                  outputCount: imageBatchOutputCount,
                  productImages: [],
                  referenceImages: promptTask.referenceImages || [],
                  productImagePaths: [],
                  referenceImagePaths: [],
                  aspectRatio: taskAspectRatio,
                  resolution: taskResolution,
                  imageQuality: runImageQuality,
                  imageOutputFormat: runImageOutputFormat,
                  labelMode: modelLabelMode,
                  outputDir: normalizedSavePath || undefined,
                  prefix: 'guanghe',
                  concurrency: 1,
                  requestIntervalMs: 0,
                  styleTasks: [{
                    styleName: styleDetail.styleName,
                    prompts: [prompt],
                    productImagePaths: styleDetail.productImagePaths,
                    referenceImages: promptTask.referenceImages || [],
                    referenceImagePaths: promptTask.referenceImagePaths,
                  }],
                },
                baseReferenceImagePaths: promptTask.sourceReferenceImagePaths || promptTask.referenceImagePaths,
                baseReferenceImageLabels: promptTask.sourceReferenceImageLabels || promptTask.referenceImageLabels,
                shouldRebuildImageIndex: Boolean(promptTask.hasImageIndexGrid),
                maxReferenceImagesForModel: MAX_REFERENCE_IMAGES + (promptTask.hasImageIndexGrid ? 1 : 0),
                styleName: styleDetail.styleName,
                promptInputSnapshot: styleDetail.promptInput,
                finalPromptSnapshot: prompt,
              });
            });

            let slotReleased = false;
            let releaseSlot!: () => void;
            const slotReleasePromise = new Promise<void>(resolve => {
              releaseSlot = () => {
                if (slotReleased) return;
                slotReleased = true;
                resolve();
              };
            });

            const completionPromise = runBackendImageBatch({
              batchId: backendBatchId,
              endpoint: effectiveImageEndpoint,
              apiKey: effectiveImageKey,
              imageModel: taskImageModel,
              generationMode: imageBatchGenerationMode,
              prompts: stylePrompts,
              outputCount: imageBatchOutputCount,
              productImages: [],
              referenceImages: [],
              productImagePaths: [],
              referenceImagePaths: [],
              aspectRatio: taskAspectRatio,
              resolution: taskResolution,
              imageQuality: runImageQuality,
              imageOutputFormat: runImageOutputFormat,
              labelMode: modelLabelMode,
              outputDir: normalizedSavePath || undefined,
              prefix: 'guanghe',
              concurrency: 1,
              requestIntervalMs: 0,
              styleTasks: stylePromptTasks.map(promptTask => ({
                styleName: styleDetail.styleName,
                prompts: [promptTask.prompt],
                productImagePaths: styleDetail.productImagePaths,
                referenceImages: promptTask.referenceImages || [],
                referenceImagePaths: promptTask.referenceImagePaths,
              })),
            }, {
              onProgress: (payload) => {
                activeImageBatchProgressRef.current.set(backendBatchId, payload);
                refreshAggregatedImageTaskStats();
                const latestResult = payload.latestResult;
                const latestError = payload.latestError;
                if (latestResult) {
                  logRuntime('image', 'info', '后端图片任务保存成功', {
                    itemId: latestResult.itemId,
                    styleName: latestResult.styleName || '',
                    fileName: latestResult.fileName || getPathLeaf(latestResult.filePath),
                    filePath: latestResult.filePath,
                  }, generationRequestId);
                  previewTaskRetryRequestsRef.current.delete(`${backendBatchId}-${latestResult.itemId}`);
                  setPreviewTasks(previous =>
                    previous.filter(task => !(task.batchId === backendBatchId && task.itemId === latestResult.itemId))
                  );
                  void (async () => {
                    revokeTauriFileUrls([latestResult.filePath]);
                    const previewItem = await buildDesktopPreviewItem(latestResult.filePath);
                    if (previewItem) {
                      appendDesktopGeneratedPreviews([previewItem], [latestResult.filePath]);
                    }
                    const fileName = latestResult.fileName || getPathLeaf(latestResult.filePath);
                    const folderName = latestResult.styleName || latestResult.folderName || getPathDirLeaf(latestResult.filePath) || getPathLeaf(normalizedSavePath) || '默认批次目录';
                    appendGenerationLogLine(setGenerationLogs, generationRequestId, `款式: ${folderName} | 获取成功 | 图片: ${fileName}`);
                    appendGenerationLogLine(
                      setGenerationLogs,
                      generationRequestId,
                      `款式: ${folderName} | 保存成功 | 图片: ${fileName}`,
                      {
                        folderName,
                        fileName,
                        fetched: 'success',
                        saved: 'success',
                        failureCode: '',
                      }
                    );
                  })();
                }
                if (latestError) {
                  logRuntime('image', 'error', '后端图片任务失败', {
                    itemId: latestError.itemId,
                    styleName: latestError.styleName || '',
                    failureType: latestError.failureType || 'error',
                    failureCode: extractFailureCode(latestError.error),
                  }, generationRequestId);
                  setPreviewTasks(previous =>
                    previous.map(task =>
                      task.batchId === backendBatchId && task.itemId === latestError.itemId
                        ? {
                            ...task,
                            status: latestError.failureType === 'canceled' ? 'canceled' as const : 'failed' as const,
                            failureCode: latestError.failureType === 'canceled' ? '' : extractFailureCode(latestError.error),
                            canRetry: latestError.failureType !== 'canceled',
                          }
                        : task
                    )
                  );
                  const failedStyleName = latestError.styleName?.trim() || styleName;
                  appendGenerationLogLine(
                    setGenerationLogs,
                    generationRequestId,
                    `款式: ${failedStyleName} | 获取失败 | 类型: ${latestError.failureType || 'error'} | 原因: ${extractFailureCode(latestError.error)}`,
                    {
                      fetched: 'failed',
                      saved: 'failed',
                      failureCode: extractFailureCode(latestError.error),
                    }
                  );
                }
              },
              onDebugLog: (payload) => {
                console.log(`🪵 [${backendBatchId}] ${payload.line}`);
                updatePreviewTaskPhaseFromDebugLine(backendBatchId, payload.line);
                const parkedMatch = payload.line.match(/provider-parked\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
                if (parkedMatch) {
                  appendGenerationLogLine(
                    setGenerationLogs,
                    generationRequestId,
                    `${parkedMatch[2] ? `款式: ${parkedMatch[2]} | ` : `款式: ${styleName} | `}进入等待区 | 已释放线程`
                  );
                  releaseSlot();
                  return;
                }
                const unparkedOkMatch = payload.line.match(/provider-unparked-ok\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
                if (unparkedOkMatch) {
                  appendGenerationLogLine(
                    setGenerationLogs,
                    generationRequestId,
                    `${unparkedOkMatch[2] ? `款式: ${unparkedOkMatch[2]} | ` : `款式: ${styleName} | `}等待区完成 | 获取成功`
                  );
                  return;
                }
                const parkingTimeoutMatch = payload.line.match(/provider-parking-timeout\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
                if (parkingTimeoutMatch) {
                  appendGenerationLogLine(
                    setGenerationLogs,
                    generationRequestId,
                    `${parkingTimeoutMatch[2] ? `款式: ${parkingTimeoutMatch[2]} | ` : `款式: ${styleName} | `}等待区超时 | 原因: timeout`
                  );
                  return;
                }
                const failedMarkedMatch = payload.line.match(/failed-style-marked\s+style=([^\s]+)/i);
                if (failedMarkedMatch) {
                  appendGenerationLogLine(
                    setGenerationLogs,
                    generationRequestId,
                    `款式: ${failedMarkedMatch[1]} | 生成失败 | 已标记`
                  );
                  return;
                }
                const retryMatch = payload.line.match(/outerAttempt=(\d+)\/(\d+)/i);
                const isAttemptFailed = /outer-attempt-failed/i.test(payload.line);
                if (retryMatch) {
                  const currentAttempt = Number(retryMatch[1]);
                  const totalAttempts = Number(retryMatch[2]);
                  if (isAttemptFailed && currentAttempt < totalAttempts) {
                    appendGenerationLogLine(
                      setGenerationLogs,
                      generationRequestId,
                      buildRetryLogLine(currentAttempt, totalAttempts, payload.line),
                      {
                        retried: Math.max(currentAttempt, 1),
                        failureCode: extractFailureCode(payload.line),
                      }
                    );
                  } else if (currentAttempt > 1) {
                    setGenerationLogs(previous =>
                      previous.map(session =>
                        session.id === generationRequestId
                          ? { ...session, retried: Math.max(session.retried || 0, currentAttempt - 1) }
                          : session
                      )
                    );
                  }
                }
                if (/request-failed|outer-attempt-failed/i.test(payload.line)) {
                  setGenerationLogs(previous =>
                    previous.map(session =>
                      session.id === generationRequestId
                        ? {
                            ...session,
                            failureCode: session.failureCode || extractFailureCode(payload.line),
                          }
                        : session
                    )
                  );
                }
              },
            }).then(completedPayload => {
              batchSuccess += completedPayload.success;
              batchFailed += completedPayload.failed;
              batchCanceled += completedPayload.canceled;
              batchResults.push(...completedPayload.results);
              batchFailures.push(...completedPayload.failures);
              setFailedProductStyles(previous => {
                const merged = new Set(previous);
                completedPayload.failures.forEach(failure => {
                  if (failure.styleName?.trim()) merged.add(failure.styleName.trim());
                });
                return Array.from(merged);
              });
              if (!isBatchSmartTemplateMode && completedPayload.failed === 0 && completedPayload.canceled === 0) {
                setFailedProductStyles(previous => previous.filter(name => name !== styleDetail.styleName));
                setCompletedProductStyles(previous => Array.from(new Set([...previous, styleDetail.styleName])));
              }
              buildStyleCompletionLogLines(completedPayload.results, completedPayload.failures)
                .forEach(line => appendGenerationLogLine(setGenerationLogs, generationRequestId, line));
              return completedPayload;
            }).catch(error => {
              const errorMessage = stringifyGenerationError(error, '后端批量图片生成失败');
              const itemId = '000001';
              const failure: BackendImageFailure = {
                itemId,
                styleName: styleDetail.styleName,
                error: errorMessage,
                failureType: activeImageJobsRef.current.get(generationRequestId)?.stopRequested ? 'canceled' : 'error',
                attempts: 1,
              };
              batchFailed += failure.failureType === 'canceled' ? 0 : 1;
              batchCanceled += failure.failureType === 'canceled' ? 1 : 0;
              batchFailures.push(failure);
              setPreviewTasks(previous =>
                previous.map(task =>
                  task.batchId === backendBatchId
                    ? {
                        ...task,
                        status: failure.failureType === 'canceled' ? 'canceled' as const : 'failed' as const,
                        failureCode: failure.failureType === 'canceled' ? '' : extractFailureCode(errorMessage),
                        canRetry: failure.failureType !== 'canceled',
                      }
                    : task
                )
              );
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `款式: ${styleDetail.styleName} | 获取失败 | 原因: ${extractFailureCode(errorMessage)}`,
                {
                  fetched: 'failed',
                  saved: 'failed',
                  failureCode: extractFailureCode(errorMessage),
                }
              );
              return null;
            }).finally(() => {
              releaseSlot();
              removeActiveImageBatchProgress(backendBatchId);
              batchChildBatchIdsRef.current.get(generationRequestId)?.delete(backendBatchId);
            });

            batchCompletions.push(completionPromise);
            await slotReleasePromise;
            if (slotReleased) {
              appendGenerationLogLine(setGenerationLogs, generationRequestId, `款式释放线程 | ${styleName}`);
            }
          };

          let batchTaskStartChain = Promise.resolve();
          const waitForBatchTaskStartSlot = async (queueIndex: number) => {
            const intervalMs = isBatchSmartTemplateMode
              ? BATCH_TASK_START_INTERVAL_MS
              : BATCH_REQUEST_INTERVAL_MS;
            if (queueIndex === 0) return;
            const previousStartSlot = batchTaskStartChain;
            batchTaskStartChain = previousStartSlot.then(() =>
              new Promise<void>(resolve => window.setTimeout(resolve, intervalMs))
            );
            await batchTaskStartChain;
          };

          await mapWithConcurrency(batchTaskEntries, batchThreadCount, async (entry, queueIndex) => {
            await waitForBatchTaskStartSlot(queueIndex);
            if (isBatchGenerationStopped()) return;
            await runStylePipeline(entry);
          });
          await Promise.allSettled(batchCompletions);

          if (activeImageJobsRef.current.get(generationRequestId)?.stopRequested) {
            appendGenerationLogLine(setGenerationLogs, generationRequestId, '生成已停止', { status: 'canceled' });
            return;
          }

          setFailedProductStyles(previous => {
            const merged = new Set(previous);
            batchFailures.forEach(failure => {
              if (failure.styleName?.trim()) merged.add(failure.styleName.trim());
            });
            return Array.from(merged);
          });
          setCompletedProductStyles(previous => {
            const merged = new Set(previous);
            const expectedByStyle = new Map<string, number>();
            if (isBatchSmartTemplateMode) {
              batchTaskEntries.forEach(entry => {
                const styleName = entry.style.styleName || `款式 ${entry.styleIndex + 1}`;
                expectedByStyle.set(styleName, (expectedByStyle.get(styleName) || 0) + 1);
              });
            } else {
              batchStyleDetails.forEach(task => {
                const expectedCount = Math.max(task.prompts.length, 1) * (runGenerationMode === 'inline' ? effectiveCount : 1);
                expectedByStyle.set(task.styleName, (expectedByStyle.get(task.styleName) || 0) + expectedCount);
              });
            }
            const successByStyle = new Map<string, number>();
            batchResults.forEach(result => {
              if (!result.styleName) return;
              successByStyle.set(result.styleName, (successByStyle.get(result.styleName) || 0) + 1);
            });
            expectedByStyle.forEach((expectedCount, styleName) => {
              if ((successByStyle.get(styleName) || 0) >= expectedCount) {
                merged.add(styleName);
              }
            });
            return Array.from(merged);
          });
          setPreviewTasks(previous =>
            previous.filter(task =>
              !task.batchId.startsWith(`${generationRequestId}-style-`) || task.status !== 'running'
            )
          );
          appendGenerationLogLine(
            setGenerationLogs,
            generationRequestId,
            buildCompletionLogLine(batchSuccess, batchFailed, batchCanceled),
            { status: batchFailed > 0 ? 'failed' : 'success' }
          );

          if (batchFailed > 0 && batchSuccess === 0) {
            throw new Error(batchFailures[0]?.error || '后端批量图片生成失败');
          }
          if (batchFailed > 0) {
            throw new Error(`图片生成部分失败：失败 ${batchFailed} 张。首个错误：${extractFailureCode(batchFailures[0]?.error || '未知错误')}`);
          }
          console.log(`✅ [${generationRequestId}] 批量流水线完成，成功 ${batchSuccess}，失败 ${batchFailed}`);
          return;
        }
        const isFolderBatchMode: boolean = false;
        const batchStyleTasks: undefined = undefined;
        const batchPrompts = runGenerationMode === 'inline' ? [promptsForImages[0]] : promptsForImages;
        batchPrompts.forEach((prompt, promptIndex) => {
          const promptSnapshot = promptSnapshotsForImages[promptIndex] || promptSnapshotsForImages[0];
          logFullPromptDebug('image', '最终提交图片模型提示词', generationRequestId, prompt, {
            promptIndex: promptIndex + 1,
            promptCount: batchPrompts.length,
            source: 'single-or-multi',
            promptSnapshotId: promptSnapshot?.id || '',
            finalPromptHash: promptSnapshot ? createPromptSnapshotHash(promptSnapshot.finalPromptSnapshot) : '',
          });
        });
        const firstPromptSnapshot = promptSnapshotsForImages[0];
        const imageProductImagePaths = firstPromptSnapshot?.productImagePaths || productTempPathList.slice(0, MAX_PRODUCT_IMAGES);
        const imageReferenceImagePaths = firstPromptSnapshot?.referenceImagePaths || referenceTempPathList.slice(0, maxReferenceImagesForModel);
        const imageProductImages = firstPromptSnapshot?.productImages || productBase64List.slice(0, MAX_PRODUCT_IMAGES);
        const imageReferenceImages = firstPromptSnapshot?.referenceImages || referenceBase64List.slice(0, maxReferenceImagesForModel);
        const baseReferenceImagePathsForRetry = baseReferenceTempPathList.slice(0, MAX_REFERENCE_IMAGES);
        const baseReferenceImageLabelsForRetry = referenceIndexLabels.slice(0, MAX_REFERENCE_IMAGES);
        const retrySnapshots = batchPrompts.map((prompt, promptIndex): PreviewTaskRetrySnapshot => {
          const promptSnapshot = promptSnapshotsForImages[promptIndex] || firstPromptSnapshot;
          return {
          request: {
            batchId: generationRequestId,
            endpoint: effectiveImageEndpoint,
            apiKey: effectiveImageKey,
            imageModel: effectiveImageModel,
            generationMode: runGenerationMode === 'inline' ? 'inline' : 'single',
            prompts: [prompt],
            outputCount: runGenerationMode === 'inline' ? effectiveCount : undefined,
            productImages: [],
            referenceImages: promptSnapshot?.referenceImages || imageReferenceImages,
            productImagePaths: promptSnapshot?.productImagePaths || imageProductImagePaths,
            referenceImagePaths: promptSnapshot?.referenceImagePaths || imageReferenceImagePaths,
            aspectRatio: runAspectRatio,
            resolution: runResolution,
            imageQuality: runImageQuality,
            imageOutputFormat: runImageOutputFormat,
            labelMode: modelLabelMode,
            outputDir: normalizedSavePath,
            prefix: 'guanghe',
            concurrency: 1,
            requestIntervalMs: 0,
          },
          baseReferenceImagePaths: baseReferenceImagePathsForRetry,
          baseReferenceImageLabels: baseReferenceImageLabelsForRetry,
          shouldRebuildImageIndex: hasImageIndexGrid,
          maxReferenceImagesForModel,
          promptInputSnapshot: promptSnapshot?.promptInputSnapshot || promptInputSnapshot,
          finalPromptSnapshot: promptSnapshot?.finalPromptSnapshot || prompt,
        };
        });
        if (smartComposerPreviewTasksCreated) {
          retrySnapshots.forEach((snapshot, index) => {
            const itemId = String(index + 1).padStart(6, '0');
            previewTaskRetryRequestsRef.current.set(`${generationRequestId}-${itemId}`, snapshot);
          });
        } else {
          addPreviewTasks(
            createPreviewTasks(generationRequestId, batchPrompts.length).map(task => ({ ...task, phaseLabel: '图片生成中', canRetry: true })),
            retrySnapshots
          );
        }
        setPreviewTasks(previous =>
          previous.map(task =>
            task.batchId === generationRequestId && task.status === 'running'
              ? { ...task, phaseLabel: '图片生成中' }
              : task
          )
        );
        const fixedBatchThreadCount = clampBatchThreadCount(threadCount);
        const batchConcurrency = isFolderBatchMode
          ? fixedBatchThreadCount
          : runGenerationMode === 'single'
          ? 1
          : runGenerationMode === 'inline'
            ? 1
            : fixedBatchThreadCount;
        const requestIntervalMs = (runGenerationMode === 'concurrent' || isFolderBatchMode) ? BATCH_REQUEST_INTERVAL_MS : 0;
        console.log(`🧭 [${generationRequestId}] 提交后端图片批次`, {
          generationMode: runGenerationMode,
          batchPrompts: batchPrompts.length,
          styleTasks: 0,
          outputCount: runGenerationMode === 'inline' ? effectiveCount : 1,
          concurrency: batchConcurrency,
          requestIntervalMs,
          outputDir: normalizedSavePath || '(默认批次目录)',
        });
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `图片模型生成开始 | 图片模型: ${effectiveImageModel} | 任务数: ${batchPrompts.length}`
        );
        const completedPayload = await runBackendImageBatch({
          batchId: generationRequestId,
          endpoint: effectiveImageEndpoint,
          apiKey: effectiveImageKey,
          imageModel: effectiveImageModel,
          generationMode: runGenerationMode,
          prompts: batchPrompts,
          outputCount: runGenerationMode === 'inline' ? effectiveCount : undefined,
          productImages: isTauri() ? [] : imageProductImages,
          referenceImages: imageReferenceImages,
          productImagePaths: isTauri() ? imageProductImagePaths : [],
          referenceImagePaths: isTauri() ? imageReferenceImagePaths : [],
          aspectRatio: runAspectRatio,
          resolution: runResolution,
          imageQuality: runImageQuality,
          imageOutputFormat: runImageOutputFormat,
          labelMode: modelLabelMode,
          outputDir: normalizedSavePath || undefined,
          prefix: 'guanghe',
          concurrency: batchConcurrency,
          requestIntervalMs,
          styleTasks: batchStyleTasks,
        }, {
          onProgress: (payload) => {
            activeImageBatchProgressRef.current.set(generationRequestId, payload);
            refreshAggregatedImageTaskStats();
            const latestResult = payload.latestResult;
            const latestError = payload.latestError;
            if (latestResult) {
              logRuntime('image', 'info', '后端图片任务保存成功', {
                itemId: latestResult.itemId,
                styleName: latestResult.styleName || '',
                fileName: latestResult.fileName || getPathLeaf(latestResult.filePath),
                filePath: latestResult.filePath,
              }, generationRequestId);
              previewTaskRetryRequestsRef.current.delete(`${generationRequestId}-${latestResult.itemId}`);
              setPreviewTasks(previous =>
                previous.filter(task => !(task.batchId === generationRequestId && task.itemId === latestResult.itemId))
              );
              void (async () => {
                revokeTauriFileUrls([latestResult.filePath]);
                const previewItem = await buildDesktopPreviewItem(latestResult.filePath);
                if (previewItem) {
                  appendDesktopGeneratedPreviews([previewItem], [latestResult.filePath]);
                }
                const fileName = latestResult.fileName || getPathLeaf(latestResult.filePath);
                const folderName = latestResult.styleName || latestResult.folderName || getPathDirLeaf(latestResult.filePath) || getPathLeaf(normalizedSavePath) || '默认批次目录';
                appendGenerationLogLine(setGenerationLogs, generationRequestId, `款式: ${folderName} | 获取成功 | 图片: ${fileName}`);
                appendGenerationLogLine(
                  setGenerationLogs,
                  generationRequestId,
                  `款式: ${folderName} | 保存成功 | 图片: ${fileName}`,
                  {
                    folderName,
                    fileName,
                    fetched: 'success',
                    saved: 'success',
                    failureCode: '',
                  }
                );
              })();
            }
            if (latestError) {
              logRuntime('image', 'error', '后端图片任务失败', {
                itemId: latestError.itemId,
                styleName: latestError.styleName || '',
                failureType: latestError.failureType || 'error',
                failureCode: extractFailureCode(latestError.error),
              }, generationRequestId);
              setPreviewTasks(previous =>
                previous.map(task =>
                  task.batchId === generationRequestId && task.itemId === latestError.itemId
                    ? {
                        ...task,
                        status: latestError.failureType === 'canceled' ? 'canceled' as const : 'failed' as const,
                        failureCode: latestError.failureType === 'canceled' ? '' : extractFailureCode(latestError.error),
                        canRetry: latestError.failureType !== 'canceled',
                      }
                    : task
                )
              );
              const styleName = latestError.styleName?.trim() || '默认款式';
              console.warn(`⚠️ [${generationRequestId}] 后端图片任务失败:`, latestError);
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `款式: ${styleName} | 获取失败 | 类型: ${latestError.failureType || 'error'} | 原因: ${extractFailureCode(latestError.error)}`,
                {
                  fetched: 'failed',
                  saved: 'failed',
                  failureCode: extractFailureCode(latestError.error),
                }
              );
            }
          },
          onDebugLog: (payload) => {
            console.log(`🪵 [${generationRequestId}] ${payload.line}`);
            updatePreviewTaskPhaseFromDebugLine(generationRequestId, payload.line);
            const parkedMatch = payload.line.match(/provider-parked\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
            if (parkedMatch) {
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `${parkedMatch[2] ? `款式: ${parkedMatch[2]} | ` : ''}进入等待区 | 已释放线程`
              );
              return;
            }
            const unparkedOkMatch = payload.line.match(/provider-unparked-ok\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
            if (unparkedOkMatch) {
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `${unparkedOkMatch[2] ? `款式: ${unparkedOkMatch[2]} | ` : ''}等待区完成 | 获取成功`
              );
              return;
            }
            const parkingTimeoutMatch = payload.line.match(/provider-parking-timeout\s+item=([^\s]+)(?:\s+style=([^\s]+))?/i);
            if (parkingTimeoutMatch) {
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `${parkingTimeoutMatch[2] ? `款式: ${parkingTimeoutMatch[2]} | ` : ''}等待区超时 | 原因: timeout`
              );
              return;
            }
            const failedMarkedMatch = payload.line.match(/failed-style-marked\s+style=([^\s]+)/i);
            if (failedMarkedMatch) {
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `款式: ${failedMarkedMatch[1]} | 生成失败 | 已标记`
              );
              return;
            }
            const retryMatch = payload.line.match(/outerAttempt=(\d+)\/(\d+)/i);
            const isAttemptFailed = /outer-attempt-failed/i.test(payload.line);
            if (retryMatch) {
              const currentAttempt = Number(retryMatch[1]);
              const totalAttempts = Number(retryMatch[2]);
              if (isAttemptFailed && currentAttempt < totalAttempts) {
                appendGenerationLogLine(
                  setGenerationLogs,
                  generationRequestId,
                  buildRetryLogLine(currentAttempt, totalAttempts, payload.line),
                  {
                    retried: Math.max(currentAttempt, 1),
                    failureCode: extractFailureCode(payload.line),
                  }
                );
              } else if (currentAttempt > 1) {
                setGenerationLogs(previous =>
                  previous.map(session =>
                    session.id === generationRequestId
                      ? { ...session, retried: Math.max(session.retried || 0, currentAttempt - 1) }
                      : session
                  )
                );
              }
            }
            if (/request-failed|outer-attempt-failed/i.test(payload.line)) {
              setGenerationLogs(previous =>
                previous.map(session =>
                  session.id === generationRequestId
                    ? {
                        ...session,
                        failureCode: session.failureCode || extractFailureCode(payload.line),
                      }
                    : session
                )
              );
            }
          },
        });

        if (activeImageJobsRef.current.get(generationRequestId)?.stopRequested) {
          console.warn(`🛑 [GENERATE ${generationRequestId}] 后端批次已停止`);
          appendGenerationLogLine(setGenerationLogs, generationRequestId, '生成已停止', { status: 'canceled' });
          return;
        }

        const finalPreviews = await Promise.all(
          completedPayload.results.map((result) => {
            revokeTauriFileUrls([result.filePath]);
            return buildDesktopPreviewItem(result.filePath);
          })
        );
        appendDesktopGeneratedPreviews(
          compactPreviewItems(finalPreviews),
          completedPayload.results.map(result => result.filePath)
        );

        if (completedPayload.success > 0) {
          console.log(`✅ [${generationRequestId}] 后端图片批次完成，已保存到:`, completedPayload.outputDir);
        } else {
          console.warn(`⚠️ [${generationRequestId}] 后端图片批次完成，但没有图片保存成功`, completedPayload);
        }
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          buildCompletionLogLine(completedPayload.success, completedPayload.failed, completedPayload.canceled),
          { status: completedPayload.failed > 0 ? 'failed' : 'success' }
        );
        setPreviewTasks(previous => previous.filter(task => task.batchId !== generationRequestId || task.status !== 'running'));

        if (completedPayload.failed > 0 && completedPayload.success === 0) {
          throw new Error(completedPayload.failures[0]?.error || '后端批量图片生成失败');
        }
        if (completedPayload.failed > 0) {
          throw new Error(`图片生成部分失败：失败 ${completedPayload.failed} 张。首个错误：${extractFailureCode(completedPayload.failures[0]?.error || '未知错误')}`);
        }
      } else {
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `图片模型生成开始 | 图片模型: ${effectiveImageModel} | 任务数: ${effectiveCount}`
        );
        const runSingleImageTask = async (perItemPrompt: string, idx: number) => {
          const imageRequestId = `${generationRequestId}-img-${idx + 1}`;
          console.log(`🧭 [${imageRequestId}] 开始图片生成任务 ${idx + 1}/${effectiveCount}`);
          const images = await callImageViaProxy({
            endpoint: effectiveImageEndpoint,
            apiKey: effectiveImageKey,
            model: effectiveImageModel,
            prompt: perItemPrompt,
            requestId: imageRequestId,
            signal: abortController.signal,
            productImages: productBase64List.slice(0, MAX_PRODUCT_IMAGES),
            referenceImages: referenceBase64List.slice(0, maxReferenceImagesForModel),
            aspectRatio: runAspectRatio,
            resolution: runResolution,
            imageQuality: runImageQuality,
            imageOutputFormat: runImageOutputFormat,
            labelMode: modelLabelMode,
            outputCount: runGenerationMode === 'inline' ? effectiveCount : 1,
          });
          if (images.length > 0) {
            console.log(`✅ [${imageRequestId}] 图片生成成功，返回 ${images.length} 张`);
            const previewItems = images.map(image => ({ previewUrl: image, fullUrl: image }));
            setGeneratedImages(prev => appendUniqueImages(prev, previewItems));
            images.forEach((_, imageIdx) => {
              appendGenerationLogLine(
                setGenerationLogs,
                generationRequestId,
                `获取成功 | 图片: 预览图 ${String(idx + imageIdx + 1).padStart(2, '0')}`,
                {
                  fileName: `预览图 ${String(idx + imageIdx + 1).padStart(2, '0')}`,
                  fetched: 'success',
                  saved: 'pending',
                  failureCode: '',
                }
              );
            });
            return images;
          }
          throw new Error(`[队列 ${idx}] 图片模型未返回有效图片内容。`);
        };

        if (runGenerationMode === 'inline') {
          await runSingleImageTask(promptsForImages[0], 0);
        } else if (runGenerationMode === 'single') {
          for (let idx = 0; idx < promptsForImages.length; idx++) {
            await runSingleImageTask(promptsForImages[idx], idx);
          }
        } else {
          const maxConcurrency = clampBatchThreadCount(threadCount);
          const pending = promptsForImages.map((perItemPrompt, idx) => ({ perItemPrompt, idx }));
          let cursor = 0;
          const workers = Array.from({ length: Math.min(maxConcurrency, pending.length) }).map(async () => {
            while (cursor < pending.length) {
              const currentIndex = cursor++;
              const task = pending[currentIndex];
              if (!task) break;
              if (currentIndex > 0) {
                await new Promise(resolve => setTimeout(resolve, BATCH_REQUEST_INTERVAL_MS));
              }
              await runSingleImageTask(task.perItemPrompt, task.idx);
            }
          });
          await Promise.all(workers);
        }
      }

      console.log(`✅ [GENERATE ${generationRequestId}] All image generation promises completed in ${Math.round(performance.now() - generationStartedAt)}ms`);
      logRuntime('image', 'info', '生成流程完成', {
        durationSeconds: Number((performance.now() - generationStartedAt) / 1000).toFixed(1),
      }, generationRequestId);
        appendGenerationLogLine(
          setGenerationLogs,
          generationRequestId,
          `总耗时: ${formatDurationSeconds(performance.now() - generationStartedAt)}`,
          { status: 'success' }
        );
    } catch (err) {
      const errorMessage = stringifyGenerationError(err, '图片生成失败');
      if (
        abortController.signal.aborted ||
        (err instanceof DOMException && err.name === 'AbortError') ||
        (err instanceof Error && (err.name === 'AbortError' || errorMessage.includes('request canceled')))
      ) {
        console.warn(`🛑 [GENERATE ${generationRequestId}] 已停止生成`);
        appendGenerationLogLine(setGenerationLogs, generationRequestId, '生成已中止', { status: 'canceled' });
        return;
      }
      console.error(`❌ [GENERATE ${generationRequestId}] Core Engine Offline:`, err);
      if (errorMessage.includes('模型配置缺少')) {
        openModelSettings('image');
      }
      logRuntime('image', 'error', '生成流程失败', {
        failureCode: extractFailureCode(errorMessage),
        error: errorMessage,
      }, generationRequestId);
      setAiAnalysisStatus('idle');
      setPreviewTasks(previous =>
        previous.map(task =>
          task.batchId === generationRequestId && task.status === 'running'
            ? {
                ...task,
                status: 'failed' as const,
                failureCode: extractFailureCode(errorMessage),
                canRetry: false,
              }
            : task
        )
      );
      appendGenerationLogLine(
        setGenerationLogs,
        generationRequestId,
        `获取失败 | 原因: ${extractFailureCode(errorMessage)}`,
        {
          status: 'failed',
          fetched: 'failed',
          saved: 'failed',
          failureCode: extractFailureCode(errorMessage),
        }
      );
    } finally {
      console.groupEnd();
      retryFailedStyleNamesRef.current = null;
      batchChildBatchIdsRef.current.delete(generationRequestId);
      generateSubmitLockedRef.current = false;
      finishImageGenerationJob(generationRequestId);
    }
  };

  const handlePreviewFullscreen = async (image: GeneratedPreviewItem) => {
    if (image.fullUrl) {
      setFullscreenImage(image.fullUrl);
      return;
    }

    if (isTauri() && image.fullFilePath) {
      const fullUrl = await toTauriFileUrl(image.fullFilePath).catch(() => '');
      if (fullUrl) {
        setGeneratedImages(previous =>
          previous.map(item =>
            item.fullFilePath === image.fullFilePath
              ? { ...item, fullUrl }
              : item
          )
        );
        setFullscreenImage(fullUrl);
        return;
      }
    }

    setFullscreenImage(image.previewUrl);
  };

  const handlePreviewImageError = useCallback((image: GeneratedPreviewItem) => {
    if (!isTauri() || !image.fullFilePath) return;
    const filePath = image.fullFilePath;
    revokeTauriFileUrls([filePath]);
    void toTauriFileUrl(filePath)
      .then((nextUrl) => {
        if (!nextUrl) return;
        setGeneratedImages(previous =>
          previous.map(item =>
            item.fullFilePath === filePath
              ? { ...item, previewUrl: nextUrl, fullUrl: nextUrl }
              : item
          )
        );
      })
      .catch(error => {
        console.warn('⚠️ 预览图加载失败，自动重建 URL 未成功:', filePath, error);
      });
  }, []);

  const importGeneratedImageAsUpload = async (
    sourcePath: string,
    target: 'product' | 'reference'
  ) => {
    if (!isTauri()) {
      alert('当前功能仅支持桌面端本地生成图');
      return;
    }
    const normalizedSourcePath = normalizeGeneratedImageSourcePath(sourcePath);
    if (!normalizedSourcePath) {
      alert('当前预览图没有本地文件路径，无法加入上传区');
      return;
    }
    if (target === 'product' && uploadMode === 'batch') {
      alert('批量处理模式下产品图来自款式文件夹，不能从预览图直接加入产品图');
      return;
    }
    const currentCount = target === 'product' ? productImages.length : referenceImages.length;
    if (currentCount >= 5) {
      alert(target === 'product' ? '产品图最多上传 5 张' : '参考图最多上传 5 张');
      return;
    }

    const requestId = createRequestId(`import-${target}`);
    const fileName = normalizedSourcePath.split(/[\\/]/).pop() || 'generated-image.png';
    const initialPreviewUrl = await toTauriFileUrlFast(normalizedSourcePath);
    const importedImageId = `${requestId}-${Math.random().toString(36).slice(2)}`;
    const importedImage: ImageItem = {
      id: importedImageId,
      url: initialPreviewUrl,
      file: new File([], fileName, { type: 'image/png' }),
      tempFilePath: normalizedSourcePath,
      relativePath: fileName,
      processingStatus: 'ready',
    };
    if (target === 'product') {
      setProductImages(previous => previous.length >= 5 ? previous : [...previous, importedImage]);
    } else {
      setReferenceImages(previous => previous.length >= 5 ? previous : [...previous, importedImage]);
    }

    void (async () => {
      try {
        const verifiedUrl = await toTauriFileUrl(normalizedSourcePath);
        const setter = target === 'product' ? setProductImages : setReferenceImages;
        setter(previous => previous.map(item => (
          item.id === importedImageId ? { ...item, url: verifiedUrl } : item
        )));
      } catch {
        // Keep the fast preview URL; the original path remains usable for generation.
      }
    })();

    void (async () => {
      try {
      const staged = await importGeneratedImageToUpload({
        requestId,
        group: target,
        sourcePath: normalizedSourcePath,
      });
      const stagedFile = staged.files[0];
      if (!stagedFile?.filePath) throw new Error('生成图导入失败');
      const stagedFileName = stagedFile.originalName || fileName;
      const setter = target === 'product' ? setProductImages : setReferenceImages;
      const nextFile = new File([], stagedFileName, { type: 'image/png' });
      setter(previous => previous.map(item => (
        item.id === importedImageId
          ? {
              ...item,
              file: nextFile,
              tempFilePath: stagedFile.filePath,
              relativePath: stagedFileName,
              processingStatus: 'ready' as const,
              processingError: undefined,
            }
          : item
      )));
      updateUploadPreviewFromPreparedSidecar(stagedFile.filePath, setter, importedImageId);
    } catch (error) {
      const setter = target === 'product' ? setProductImages : setReferenceImages;
      const message = error instanceof Error ? error.message : String(error || '生成图后台导入失败，将继续使用原始路径');
      setter(previous => previous.map(item => (
        item.id === importedImageId
          ? { ...item, processingStatus: 'ready' as const, processingError: message }
          : item
      )));
    }
    })();
  };

  const handlePreviewRetouch = async (image: GeneratedPreviewItem) => {
    const sourceUrl = image.fullUrl
      || (image.fullFilePath ? await toTauriFileUrl(image.fullFilePath).catch(() => '') : '')
      || image.previewUrl;
    if (!sourceUrl) {
      alert('当前预览图无法打开精修');
      return;
    }
    const fileName = image.fullFilePath?.split(/[\\/]/).pop() || 'preview-image.png';
    setMarkupSource('preview');
    setMarkupGeneratedImages([]);
    setMarkupImage({
      id: `preview-${Date.now()}`,
      url: sourceUrl,
      file: new File([], fileName, { type: 'image/png' }),
      tempFilePath: image.fullFilePath,
      relativePath: fileName,
      processingStatus: 'ready',
    });
  };

  const handleGenerateRef = useRef(handleGenerate);
  handleGenerateRef.current = handleGenerate;

  const updateScheduleAfterRun = useCallback(() => {
    setScheduleConfig(previous => ({
      ...previous,
      enabled: false,
      lastRunAtMs: Date.now(),
      nextRunAtMs: Date.now() + previous.delayMinutes * 60 * 1000,
      runCount: previous.runCount + 1,
    }));
  }, []);

  const handleScheduledRun = useCallback(async (source: 'timer' | 'manual') => {
    if (uploadMode !== 'batch') {
      appendGenerationLogLine(
        setGenerationLogs,
        `schedule-${Date.now()}`,
        '定时任务跳过 | 原因: 当前不是批量处理模式',
        { status: 'failed' }
      );
      setScheduleConfig(previous => ({
        ...previous,
        enabled: false,
      }));
      return;
    }
    if (isGenerating) {
      setScheduleConfig(previous => ({
        ...previous,
        enabled: false,
      }));
      return;
    }
    appendGenerationLogLine(
      setGenerationLogs,
      `schedule-${Date.now()}`,
      source === 'timer' ? '定时任务触发 | 开始批量生成' : '定时任务手动执行 | 开始批量生成'
    );
    await handleGenerateRef.current();
    updateScheduleAfterRun();
  }, [isGenerating, updateScheduleAfterRun, uploadMode]);

  const handleScheduledRunRef = useRef(handleScheduledRun);
  useEffect(() => {
    handleScheduledRunRef.current = handleScheduledRun;
  }, [handleScheduledRun]);

  useEffect(() => {
    if (!scheduleConfig.enabled) return;
    const delayMs = Math.max(scheduleConfig.nextRunAtMs - Date.now(), 1000);
    const timer = window.setTimeout(() => {
      void handleScheduledRunRef.current('timer');
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [scheduleConfig.enabled, scheduleConfig.nextRunAtMs, uploadMode, isGenerating]);

  // ── Render ──
  const scheduleCountdownLabel = scheduleConfig.enabled
    ? formatScheduleCountdown(scheduleConfig.nextRunAtMs, scheduleNowMs)
    : '';
  const insertPromptToken = (token: string) => {
    const normalizedToken = token.startsWith('@') ? token : `@${token}`;
    setPromptText(previous => {
      if (previous.endsWith('@')) {
        return `${previous.slice(0, -1)}${normalizedToken} `;
      }
      const separator = previous && !/\s$/.test(previous) ? ' ' : '';
      return `${previous}${separator}${normalizedToken} `;
    });
  };
  const availableVideoTab = isVideoTabInDevelopment(activeVideoTab) ? 'analyze' : activeVideoTab;
  const handleVideoTabChange = (tab: VideoWorkspaceTab) => {
    if (isVideoTabInDevelopment(tab)) {
      window.alert(VIDEO_DEVELOPMENT_MESSAGE);
      return;
    }
    setActiveVideoTab(tab);
  };

  return (
    <div className="h-screen w-screen bg-bg-base font-sans text-text-main flex gap-5 2xl:gap-8 px-5 pb-5 pt-8 2xl:px-8 2xl:pb-8 overflow-hidden transition-colors duration-500" data-theme={theme}>

      <Sidebar
        activeTab={activeTab}
        uploadMode={uploadMode}
        taskStats={taskStats}
        threadCount={threadCount}
        scheduleEnabled={scheduleConfig.enabled}
        scheduleCountdownLabel={scheduleCountdownLabel}
        activeVideoTab={availableVideoTab}
        onTabChange={setActiveTab}
        onVideoTabChange={handleVideoTabChange}
        onSettingsOpen={() => openModelSettings('image')}
        onUploadModeChange={setUploadMode}
        onScheduleOpen={() => setIsScheduleOpen(true)}
        onThreadCountChange={(count) => setThreadCount(clampBatchThreadCount(count))}
      />

      {/* Dynamic Center Work Area */}
      <div className="flex-1 flex gap-5 2xl:gap-8 min-w-0 min-h-0">
        {activeTab === 'image' ? (
          <>
            {/* Inner Left: Upload + Prompt */}
            <div ref={leftWorkspaceRef} className="w-[280px] 2xl:w-[320px] shrink-0 flex flex-col min-h-0">
              <div className="min-h-0" style={{ flexBasis: `${leftWorkspaceSplit}%` }}>
                <UploadPanel
                  productImages={productImages}
                  referenceImages={referenceImages}
                  batchProductStyles={batchProductStyles}
                  uploadMode={uploadMode}
                  onProductUpload={handleProductUpload}
                  onRefUpload={handleRefUpload}
                  onProductPathUpload={isTauri() ? handleProductPathUpload : undefined}
                  onRefPathUpload={isTauri() ? handleRefPathUpload : undefined}
                  onProductFilesDrop={(files) => {
                    if (uploadMode !== 'batch') void appendImages(files, 5, setProductImages, 'product');
                  }}
                  onRefFilesDrop={(files) => { void appendImages(files, 5, setReferenceImages, 'reference'); }}
                onRemoveProduct={removeProductImage}
                onRemoveProductStyle={removeBatchProductStyle}
                onRemoveRef={removeRefImage}
                onInsertPromptToken={insertPromptToken}
                onGeneratedImageDropToProduct={(sourcePath) => { void importGeneratedImageAsUpload(sourcePath, 'product'); }}
                onGeneratedImageDropToReference={(sourcePath) => { void importGeneratedImageAsUpload(sourcePath, 'reference'); }}
                onEditImage={(image) => {
                  setMarkupSource('upload');
                  setMarkupGeneratedImages([]);
                  setMarkupImage(image);
                }}
                onSelectProductFolder={handleSelectBatchProductFolder}
                  completedProductStyleNames={completedProductStyles}
                  failedProductStyleNames={failedProductStyles}
                  productStyleFilter={batchProductStyleFilter}
                  onProductStyleFilterChange={setBatchProductStyleFilter}
                  onRetryFailedProductStyles={handleRetryFailedProductStyles}
                  onMoveFailedProductStyles={handleMoveFailedProductStyles}
                  useBatchParameterFile={useBatchParameterFile}
                  useBatchReferenceFolder={useBatchReferenceFolder}
                  onUseBatchParameterFileChange={setUseBatchParameterFile}
                  onUseBatchReferenceFolderChange={setUseBatchReferenceFolder}
                />
              </div>

              <div
                role="separator"
                aria-label={t('app.resizeUploadPrompt')}
                onPointerDown={handleLeftWorkspaceResizeStart}
                className="group shrink-0 py-2 cursor-row-resize"
              >
                <div className="h-1 rounded-full bg-border-line/20 group-hover:bg-secondary/50 transition-colors"></div>
              </div>

              {/* Skills handle all generation modes — no T2/T3 panel needed */}

              {/* Mode-adaptive Prompt + Generate Button */}
              <div className="min-h-0 flex flex-col" style={{ flexBasis: `${100 - leftWorkspaceSplit}%` }}>
                <PromptArea
                  promptText={promptText}
                  isGenerating={isGenerating}
                  isGenerateDisabled={generateCooldownActive && !(uploadMode === 'batch' && isGenerating)}
                  isStopMode={uploadMode === 'batch' && isGenerating}
                  activeSkillId={activeSkillId}
                  aiAnalysisStatus={aiAnalysisStatus}
                  onPromptChange={setPromptText}
                  onGenerate={uploadMode === 'batch' && isGenerating ? stopActiveBatchGeneration : handleGenerate}
                />
              </div>
            </div>

            {/* Inner Right: Preview */}
            <PreviewPanel
              generatedImages={generatedImages}
              previewTasks={previewTasks}
              generationLogs={generationLogs}
              isGenerating={isGenerating}
              savePath={savePath}
              onFullscreen={handlePreviewFullscreen}
              onRetouchImage={(image) => { void handlePreviewRetouch(image); }}
              onAddToProduct={(image) => { void importGeneratedImageAsUpload(image.fullFilePath || '', 'product'); }}
              onAddToReference={(image) => { void importGeneratedImageAsUpload(image.fullFilePath || '', 'reference'); }}
              onPreviewImageError={handlePreviewImageError}
              onStopPreviewTask={stopPreviewTask}
              onRetryPreviewTask={(task) => { void retryPreviewTask(task); }}
              onDeletePreviewTask={deletePreviewTask}
              onClearGeneratedImages={() => {
                revokeTauriFileUrls(
                  generatedImages.flatMap(item => [item.fullFilePath]).filter((value): value is string => Boolean(value))
                );
                setGeneratedImages([]);
                previewTaskRetryRequestsRef.current.clear();
                setPreviewTasks([]);
                persistedPreviewPathsRef.current = [];
                localStorage.removeItem(GENERATED_IMAGES_HISTORY_STORAGE_KEY);
                localStorage.removeItem(GENERATED_IMAGE_PATHS_STORAGE_KEY);
              }}
            >
              {/* Skill selector */}
              <SkillPanel
                skills={installedSkills}
                activeSkillId={activeSkillId}
                promptTemplateMode={promptTemplateMode}
                fixedTemplateId={fixedTemplateId}
                fixedTemplateValues={fixedTemplateValues}
                enabledFixedTemplateIds={enabledFixedTemplateIds}
                fixedTemplateValuesById={fixedTemplateValuesById}
                variableValues={skillVariables}
                uploadMode={uploadMode}
                apiConfig={apiConfig}
                textModel={selectedTextModel}
                imageModel={selectedImageModel}
                labelMode={labelMode}
                currentPromptText={promptText}
                activeQuickTemplateDraft={activeQuickTemplateDraft}
                onSelectSkill={(id) => {
                  if (id) {
                    setPromptTemplateMode('smart');
                    setFixedTemplateId(null);
                    setFixedTemplateValues({});
                  }
                  setActiveSkillId(id);
                  setSkillVariables({});
                }}
                onSelectFixedTemplate={(id) => {
                  if (id) {
                    setPromptTemplateMode('fixed');
                    setActiveSkillId(null);
                    setSkillVariables({});
                    setFixedTemplateValues(fixedTemplateValuesById[id] || {});
                  }
                  setFixedTemplateId(id);
                }}
                onToggleFixedTemplate={(id) => {
                  setPromptTemplateMode('fixed');
                  setActiveSkillId(null);
                  setSkillVariables({});
                  setFixedTemplateId(id);
                  setFixedTemplateValues(fixedTemplateValuesById[id] || fixedTemplateValues);
                  setEnabledFixedTemplateIds(previous =>
                    previous.includes(id)
                      ? previous.filter(item => item !== id)
                      : [...previous, id]
                  );
                }}
                onApplyFixedTemplateValues={(id, values) => {
                  setFixedTemplateValuesById(previous => ({ ...previous, [id]: values }));
                  setEnabledFixedTemplateIds(previous => previous.includes(id) ? previous : [...previous, id]);
                }}
                onFixedTemplateValueChange={(key, value) => {
                  setFixedTemplateValues(prev => {
                    const next = { ...prev, [key]: value };
                    if (fixedTemplateId) {
                      setFixedTemplateValuesById(previous => ({ ...previous, [fixedTemplateId]: next }));
                    }
                    return next;
                  });
                }}
                onVariableChange={(k, v) => setSkillVariables(prev => ({ ...prev, [k]: v }))}
                onEditSkill={(skill) => { setEditingSkill(normalizeSkill(skill)); setIsSkillEditorOpen(true); }}
                customPrompts={customPrompts}
                onApplyCustomPrompt={(content) => {
                  setActiveQuickTemplateDraft(null);
                  setPromptText(content);
                }}
                enabledCustomPromptTasks={enabledCustomPromptTasks}
                onAddCustomPromptTask={(prompt) => {
                  setEnabledCustomPromptTasks(previous =>
                    previous.some(item => item.id === prompt.id) ? previous : [...previous, prompt]
                  );
                }}
                onRemoveCustomPromptTask={(id) => {
                  setEnabledCustomPromptTasks(previous => previous.filter(prompt => prompt.id !== id));
                }}
                onApplyQuickTemplate={(draft) => setActiveQuickTemplateDraft(draft)}
                onClearQuickTemplate={() => setActiveQuickTemplateDraft(null)}
                onApplyCustomTemplateAssets={handleApplyCustomTemplateAssets}
                onTemplateModeChange={(mode) => {
                  setPromptTemplateMode(mode);
                  if (mode === 'fixed') {
                    setActiveSkillId(null);
                    setSkillVariables({});
                  } else if (mode === 'smart') {
                    setFixedTemplateId(null);
                    setFixedTemplateValues({});
                  } else {
                    setActiveSkillId(null);
                    setSkillVariables({});
                    setFixedTemplateId(null);
                    setFixedTemplateValues({});
                  }
                }}
                onSaveCustomPrompts={saveCustomPrompts}
              />
            </PreviewPanel>
          </>
        ) : activeTab === 'chat' ? (
          <ChatPanel
            apiConfig={apiConfig}
            textModels={parseModelList(apiConfig.textModel)}
            defaultTextModel={selectedTextModel}
            imageModels={parseModelList(apiConfig.imageModel)}
            defaultImageModel={selectedImageModel}
            videoModels={parseModelList(apiConfig.videoModel)}
            defaultVideoModel={selectedVideoModel}
            labelMode={labelMode}
          />
        ) : activeTab === 'retouch' ? (
          <RetouchPanel
            apiConfig={apiConfig}
            imageModel={selectedImageModel}
            imageModels={parseModelList(apiConfig.imageModel)}
            aspectRatio={aspectRatio}
            resolution={resolution}
            imageQuality={imageQuality}
            imageOutputFormat={imageOutputFormat}
            labelMode={labelMode}
            savePath={savePath}
          />
        ) : activeTab === 'referenceWorkbench' ? (
          <ReferenceWorkbenchPage
            apiConfig={apiConfig}
            textModel={selectedTextModel}
            labelMode={labelMode}
            onExportImage={handleReferenceWorkbenchExport}
          />
        ) : activeTab !== 'video' ? (
          <div className="flex-1 rounded-panel border-line border-secondary/30 bg-bg-panel/60 backdrop-blur-3xl flex flex-col items-center justify-center relative overflow-hidden shadow-[inset_0_0_100px_rgba(var(--color-border)/0.5)] min-h-0 transition-colors">
            <div className="z-10 text-center relative pointer-events-none">
              <div className="w-20 h-20 2xl:w-24 2xl:h-24 rounded-[var(--radius-panel)] bg-bg-input/80 border-line border-secondary/50 flex items-center justify-center mx-auto mb-6 2xl:mb-8 shadow-panel transition-colors">
                <svg className="w-8 h-8 2xl:w-10 2xl:h-10 text-secondary" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M14.752 11.168l-3.197-2.132A1 1 0 0010 9.87v4.263a1 1 0 001.555.832l3.197-2.132a1 1 0 000-1.664z"></path><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z"></path></svg>
              </div>
              <h3 className="text-2xl 2xl:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-secondary to-text-main/80 tracking-widest transition-colors font-sans">{t('app.videoReady')}</h3>
            </div>
          </div>
        ) : null}
        <div className={activeTab === 'video' ? 'contents' : 'hidden'}>
          <VideoWorkspace
            apiConfig={apiConfig}
            textModel={selectedTextModel}
            imageModel={selectedImageModel}
            videoModel={selectedVideoModel}
            resolution={resolution}
            imageQuality={imageQuality}
            imageOutputFormat={imageOutputFormat}
            labelMode={labelMode}
            savePath={savePath}
            onSavePathChange={setSavePath}
            activeTab={availableVideoTab}
            onTabChange={handleVideoTabChange}
            onOpenModelSettings={() => openModelSettings('video')}
          />
        </div>
      </div>

        {activeTab !== 'referenceWorkbench' && !(activeTab === 'video' && (availableVideoTab === 'material' || availableVideoTab === 'ark')) && (
        <RightPanel
          apiConfig={apiConfig}
          selectedImageModel={selectedImageModel}
          selectedTextModel={selectedTextModel}
          selectedVideoModel={selectedVideoModel}
          theme={theme}
          imageCount={imageCount}
          generationMode={generationMode}
          aspectRatio={aspectRatio}
          savePath={savePath}
          onImageModelChange={setSelectedImageModel}
          onTextModelChange={setSelectedTextModel}
          onVideoModelChange={setSelectedVideoModel}
          onThemeChange={setTheme}
          onImageCountChange={setImageCount}
          onGenerationModeChange={setGenerationMode}
          onAspectRatioChange={setAspectRatio}
          onSavePathChange={setSavePath}
          resolution={resolution}
          onResolutionChange={setResolution}
          balanceAvailableText={balanceAvailableText}
          balanceTotalText={balanceTotalText}
          balanceUnlimited={balanceUnlimited}
          onBalanceDetailOpen={() => setIsTokenUsageDetailOpen(true)}
        />
      )}

      {/* Overlays */}
      <FullscreenLightbox imageUrl={fullscreenImage} onClose={() => setFullscreenImage(null)} />
      <ImageMarkupModal
        image={markupImage}
        isOpen={Boolean(markupImage)}
        isGenerating={isMarkupGenerating}
        generatedImages={markupGeneratedImages}
        imageModels={parseModelList(apiConfig.imageModel)}
        defaultImageModel={selectedImageModel}
        defaultAspectRatio={aspectRatio}
        defaultResolution={resolution}
        onGenerate={handleMarkupGenerate}
        onStopGenerate={stopMarkupGenerate}
        onClose={() => {
          if (isMarkupGenerating) stopMarkupGenerate();
          setMarkupImage(null);
          setMarkupSource('upload');
          setMarkupGeneratedImages([]);
        }}
        onSave={(dataUrl, selectedResult, dirty) => { void handleMarkupSave(dataUrl, selectedResult, dirty); }}
      />
      {isSettingsOpen && <SettingsModal
        isOpen={isSettingsOpen}
        apiConfig={apiConfig}
        isWebDemo={WEB_DEMO_MODE}
        initialTab={settingsInitialTab}
        onClose={() => setIsSettingsOpen(false)}
        onConfigChange={setApiConfig}
      />}
      <TokenUsageDetailModal
        isOpen={isTokenUsageDetailOpen}
        endpoint={apiConfig.endpoint}
        apiKey={apiConfig.apiKey}
        onClose={() => setIsTokenUsageDetailOpen(false)}
      />
      <ScheduleModal
        isOpen={isScheduleOpen}
        config={scheduleConfig}
        onClose={() => setIsScheduleOpen(false)}
        onSave={(config) => {
          setScheduleConfig(config);
          setIsScheduleOpen(false);
          appendGenerationLogLine(
            setGenerationLogs,
            `schedule-${Date.now()}`,
            config.enabled
              ? `定时任务已启用 | ${config.delayMinutes}分钟后执行一次`
              : '定时任务已关闭'
          );
        }}
      />
      <SkillEditorModal
        isOpen={isSkillEditorOpen}
        editingSkill={editingSkill}
        apiConfig={apiConfig}
        textModel={selectedTextModel}
        onClose={() => { setIsSkillEditorOpen(false); setEditingSkill(null); }}
          onSave={(skill) => {
          const result = saveSkill(skill);
          if (result.success) {
          setInstalledSkills(getAllSkills().map(normalizeSkill));
            setActiveSkillId(skill.id);
            setSkillVariables({});
          } else {
            alert(`保存失败：${result.error}`);
          }
        }}
      />
      <AuthExitNotice />
    </div>
  );
}
