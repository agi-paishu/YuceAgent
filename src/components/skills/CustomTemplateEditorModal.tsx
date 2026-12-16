import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { DragEvent, ReactNode } from 'react';
import type { ApiConfig, LabelMode } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { callTextViaProxy } from '../../utils/api';
import { runBackendTextGeneration } from '../../utils/tauri-bridge';
import {
  DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
  createCustomTemplateDraft,
  type CustomTemplateCategory,
  type CustomTemplateDefinition,
  type CustomTemplateVisualParams,
} from './custom-template-model';
import { buildCustomTemplatePrompt } from './custom-template-prompt';
import { createTemplateSampleImages, fileToDataUrl } from './template-editor/custom-template-sample-image';
import {
  BACKGROUND_REFERENCE_DETAIL_OPTIONS,
  PERSON_REFERENCE_DETAIL_OPTIONS,
  PERSON_VISUAL_FIELDS,
  PRODUCT_VISUAL_FIELDS,
  TEXT_TYPE_OPTIONS,
  VISUAL_LABEL_KEYS,
  VISUAL_OPTIONS,
  buildVisualParamsText,
  getDefaultTextTypesForComposition,
  getTextTypeContentKey,
  getTextTypeCustomStyleKey,
  getTextTypeStyleKey,
  normalizeCompositionValue,
  normalizeTextPolicyValue,
  normalizeVisualCustomValues,
  normalizeVisualParams,
  parseReferenceDetails,
  type TranslateFn,
  type VisualFieldConfig,
  type VisualOption,
  type VisualParamKey,
} from './template-editor/custom-template-visual-config';

type EditorTab = typeof EDITOR_TABS[number];
type ReferenceImageKey = 'personReferenceImageSrc' | 'backgroundReferenceImageSrc';

interface CustomTemplateEditorModalProps {
  template: CustomTemplateDefinition | null;
  categories: CustomTemplateCategory[];
  defaultCategoryId?: string;
  apiConfig: ApiConfig;
  textModel: string;
  labelMode: LabelMode;
  t: TranslateFn;
  onClose: () => void;
  onSave: (template: CustomTemplateDefinition) => void;
}

const EDITOR_TABS = ['basic', 'fields', 'prompt', 'promptPreview', 'sample'] as const;

const BACKGROUND_ANALYSIS_PROMPT = [
  '你是电商 AI 生图模板的背景复刻描述器。任务是把用户上传图片中的背景，改写成一段可直接用于 AI 生图的中文背景复刻说明。',
  '只分析背景与环境，不分析前景人物身份、脸、服装、姿势或商品细节；如果人物或商品遮挡背景，只描述它们占据的空间位置和遮挡关系。',
  '必须完整拆解并写入：1. 前景：地面、桌面、近处物体、纹理、边缘裁切、投影和可见遮挡；2. 中景：主体背后的主要场景结构、道具、背景人物或物品、空间通道、比例关系；3. 远景：天空、墙面、建筑、自然景物、地平线、消失点、远处轮廓；4. 空间构造：镜头高度、拍摄角度、透视方向、画面左右上下布局、留白和主体可放置区域；5. 光影：光源方向、时间氛围、明暗过渡、阴影软硬、高光位置、空气感或天气感；6. 色彩：主色、辅色、点缀色、冷暖关系、饱和度和整体质感。',
  '描述要足够具体，能让另一个图片模型尽可能复刻背景。不要只说“海滩、室内、街景”等泛词，必须写清楚背景里的全部可见物品、层次、构图、距离、透视、光线关系和画面质感。',
  '输出 800-1200 个中文字符，一段完整长段落即可，可以用逗号和分号组织信息。不要压缩成一句概述，不要提前结束，不要只返回色彩总结。',
  '只返回最终背景说明正文。禁止输出 XML 或 HTML 标签，禁止输出 background_prompt 相关标签，禁止标题、解释、检查项、字数统计、Draft、Markdown、JSON、项目符号、引号或英文过程文本。',
].join('\n');

const BACKGROUND_ANALYSIS_MAX_TOKENS = 5000;
const BACKGROUND_ANALYSIS_CONTINUATION_MAX_TOKENS = 3500;
const BACKGROUND_ANALYSIS_MIN_COMPLETE_CHARS = 700;
const BACKGROUND_ANALYSIS_MAX_CONTINUATIONS = 2;
const BACKGROUND_PROMPT_TAG_PATTERN = /<background_prompt>([\s\S]*?)<\/background_prompt>/i;
const BACKGROUND_PROMPT_TAGS_PATTERN = /<\/?\s*background[_-]?prompt\s*>/gi;
const BACKGROUND_ANALYSIS_JSON_KEYS = [
  'background_prompt',
  'backgroundPrompt',
  'background_description',
  'backgroundDescription',
  'description',
  'text',
];

const normalizeBackgroundAnalysisText = (value: string): string => value
  .replace(BACKGROUND_PROMPT_TAGS_PATTERN, '')
  .replace(/\s+/g, ' ')
  .trim();

const countBackgroundAnalysisChars = (value: string): number => (
  value.match(/[\u3400-\u9FFF\uF900-\uFAFF]/g) || []
).length;

const looksIncompleteBackgroundAnalysis = (value: string): boolean => {
  const text = value.trim();
  if (!text) return false;
  const charCount = countBackgroundAnalysisChars(text);
  const endsLikeCompleteSentence = /[。！？.!?]$/.test(text);
  const endsLikeCutoff = /[，、；：:,.的地得和与及或在为对把将从以而但并且以及]$/.test(text);
  return charCount < BACKGROUND_ANALYSIS_MIN_COMPLETE_CHARS || !endsLikeCompleteSentence || endsLikeCutoff;
};

const buildBackgroundAnalysisContinuationPrompt = (partialText: string): string => [
  '继续补完整下面这段背景复刻说明。必须基于同一张背景参考图，补充缺失的背景构造细节。',
  '不要重复已写内容，不要改写开头，只返回可以直接接在原文后面的续写正文。',
  '续写必须补齐仍缺失的前景、中景、远景、物品、空间构造、镜头透视、光影、色彩和可放置区域，直到整段说明可以完整复刻背景。',
  '只返回续写正文。禁止输出标题、解释、Markdown、JSON、XML、项目符号或任何过程文本。',
  `已写内容：${partialText}`,
].join('\n');

const mergeBackgroundAnalysisParts = (parts: string[]): string => {
  const merged: string[] = [];
  for (const part of parts.map(normalizeBackgroundAnalysisText).filter(Boolean)) {
    if (merged.some(previous => previous.includes(part))) continue;
    merged.push(part);
  }
  return normalizeBackgroundAnalysisText(merged.join(''));
};

const sanitizeBackgroundAnalysisText = (value: string): string => {
  const raw = value.trim();
  if (!raw) return '';

  const tagged = raw.match(BACKGROUND_PROMPT_TAG_PATTERN)?.[1]?.trim();
  if (tagged) return normalizeBackgroundAnalysisText(tagged);

  if (/^\s*\{[\s\S]*\}\s*$/.test(raw)) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const key of BACKGROUND_ANALYSIS_JSON_KEYS) {
        const text = parsed[key];
        if (typeof text === 'string' && text.trim()) return normalizeBackgroundAnalysisText(text);
      }
    } catch {
      // Fall through to plain-text cleanup.
    }
  }

  return raw
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/```/g, '')
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => !/^(?:\*\*)?\(?\s*(?:word\s*count|constraints?\s*check|draft|analysis|reasoning|final|字数|约束|检查|草稿|推理|说明|标题)\b/i.test(line))
    .map(line => line
      .replace(/^[-*•\d.、\s]+/, '')
      .replace(/^\*?\s*(?:draft|final|analysis|背景描述|输出)\s*\*?\s*[:：]?\s*/i, '')
      .replace(/^["'“”]+|["'“”]+$/g, '')
      .trim()
    )
    .filter(Boolean)
    .join(' ')
    .replace(BACKGROUND_PROMPT_TAGS_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim();
};

const nowIso = () => new Date().toISOString();

export function CustomTemplateEditorModal({
  template,
  categories,
  defaultCategoryId,
  apiConfig,
  textModel,
  labelMode,
  t,
  onClose,
  onSave,
}: CustomTemplateEditorModalProps) {
  const [activeTab, setActiveTab] = useState<EditorTab>('basic');
  const [draft, setDraft] = useState<CustomTemplateDefinition>(() => {
    const mergedDraft = {
      ...createCustomTemplateDraft(),
      ...(template || {}),
    };
    return {
      ...mergedDraft,
      description: '',
      categoryId: template?.categoryId || defaultCategoryId || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
      visualParams: normalizeVisualParams(template?.visualParams),
      visualCustomValues: normalizeVisualCustomValues(template?.visualCustomValues),
      productionPromptOverride: typeof template?.productionPromptOverride === 'string'
        ? template.productionPromptOverride
        : '',
    };
  });
  const visualParams = normalizeVisualParams(draft.visualParams);
  const visualCustomValues = normalizeVisualCustomValues(draft.visualCustomValues);
  const [isAnalyzingBackground, setIsAnalyzingBackground] = useState(false);
  const [backgroundAnalyzeError, setBackgroundAnalyzeError] = useState('');
  const [sampleImageError, setSampleImageError] = useState('');
  const [isSampleImageDragging, setIsSampleImageDragging] = useState(false);
  const [draggingReferenceImageKey, setDraggingReferenceImageKey] = useState<ReferenceImageKey | null>(null);
  const hasSampleImage = Boolean(draft.thumbnailSrc || draft.previewImageSrc);
  const samplePreviewSrc = draft.previewImageSrc || draft.thumbnailSrc;
  const promptPreviewPersonReferenceImageSrc = visualParams.personPresence === 'personReference'
    ? draft.personReferenceImageSrc
    : undefined;
  const promptPreviewBackgroundReferenceImageSrc = visualParams.backgroundMode === 'imageBackground'
    ? draft.backgroundReferenceImageSrc
    : undefined;
  const generatedPromptPreview = buildCustomTemplatePrompt({
    ...draft,
    fieldsText: buildVisualParamsText(
      visualParams,
      visualCustomValues,
      promptPreviewPersonReferenceImageSrc,
      promptPreviewBackgroundReferenceImageSrc,
      t,
    ),
    visualParams,
    visualCustomValues,
    personReferenceImageSrc: promptPreviewPersonReferenceImageSrc,
    backgroundReferenceImageSrc: promptPreviewBackgroundReferenceImageSrc,
    productionPromptOverride: '',
  }, t);
  const promptPreviewEdited = Boolean(draft.productionPromptOverride?.trim());
  const promptPreviewText = promptPreviewEdited ? draft.productionPromptOverride || '' : generatedPromptPreview;

  const setField = <Key extends keyof CustomTemplateDefinition>(key: Key, value: CustomTemplateDefinition[Key]) => {
    setDraft(prev => ({ ...prev, [key]: value }));
  };

  const updateVisualParam = (key: VisualParamKey, value: string) => {
    setDraft(prev => {
      const currentParams = normalizeVisualParams(prev.visualParams);
      const nextParams: CustomTemplateVisualParams = {
        ...currentParams,
        [key]: value,
      };
      if (key === 'composition') {
        nextParams.composition = normalizeCompositionValue(value);
        if (nextParams.textPolicy === 'withText' && parseReferenceDetails(nextParams.textTypes).length === 0) {
          nextParams.textTypes = getDefaultTextTypesForComposition(nextParams.composition);
        }
      }
      if (key === 'textPolicy') {
        nextParams.textPolicy = normalizeTextPolicyValue(value);
        if (nextParams.textPolicy === 'noText') {
          nextParams.textTypes = '';
          nextParams.textStyle = 'normalTypography';
        } else if (parseReferenceDetails(nextParams.textTypes).length === 0) {
          nextParams.textTypes = getDefaultTextTypesForComposition(nextParams.composition);
        }
      }
      return {
        ...prev,
        visualParams: nextParams,
      };
    });
  };

  const updateVisualCustomValue = (key: string, value: string) => {
    setDraft(prev => ({
      ...prev,
      visualCustomValues: {
        ...normalizeVisualCustomValues(prev.visualCustomValues),
        [key]: value,
      },
    }));
  };

  const handleImageUpload = async (key: ReferenceImageKey, file?: File) => {
    if (!file || !file.type.startsWith('image/')) return;
    const dataUrl = await fileToDataUrl(file);
    setField(key, dataUrl);
    if (key === 'backgroundReferenceImageSrc') {
      setBackgroundAnalyzeError('');
    }
  };

  const handleReferenceImageDrop = (event: DragEvent<HTMLDivElement>, key: ReferenceImageKey) => {
    event.preventDefault();
    event.stopPropagation();
    setDraggingReferenceImageKey(null);
    void handleImageUpload(key, event.dataTransfer.files?.[0]);
  };

  const handleSampleImageUpload = async (file?: File) => {
    if (!file) return;
    setSampleImageError('');
    try {
      const { thumbnailSrc, previewImageSrc } = await createTemplateSampleImages(file);
      setDraft(prev => ({
        ...prev,
        thumbnailSrc,
        previewImageSrc,
      }));
    } catch (error) {
      console.error('Failed to process custom template sample image', error);
      setSampleImageError(t('skills.customTemplate.sampleImageFailed'));
    }
  };

  const handleSampleImageDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setIsSampleImageDragging(false);
    void handleSampleImageUpload(event.dataTransfer.files?.[0]);
  };

  const clearSampleImage = () => {
    setSampleImageError('');
    setIsSampleImageDragging(false);
    setDraft(prev => ({ ...prev, thumbnailSrc: undefined, previewImageSrc: undefined }));
  };

  const handleAnalyzeBackgroundImage = async () => {
    const backgroundImage = draft.backgroundReferenceImageSrc;
    if (!backgroundImage) {
      setBackgroundAnalyzeError(t('skills.customTemplate.visual.backgroundReference.analyzeMissingImage'));
      return;
    }
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !textModel.trim()) {
      setBackgroundAnalyzeError(t('skills.customTemplate.visual.backgroundReference.analyzeMissingConfig'));
      return;
    }

    setIsAnalyzingBackground(true);
    setBackgroundAnalyzeError('');
    const requestId = `custom-template-bg-${Date.now().toString(36)}`;
    try {
      const response = isTauri()
        ? await runBackendTextGeneration({
            requestId,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            textModel,
            prompt: BACKGROUND_ANALYSIS_PROMPT,
            productImages: [],
            referenceImages: [backgroundImage],
            productImagePaths: [],
            referenceImagePaths: [],
            maxTokens: BACKGROUND_ANALYSIS_MAX_TOKENS,
            temperature: 0.25,
            timeoutMs: 120000,
            retryCount: 2,
            labelMode: 'fixed',
          })
        : {
            requestId,
            text: await callTextViaProxy({
              endpoint: apiConfig.endpoint,
              apiKey: apiConfig.apiKey,
              model: textModel,
              prompt: BACKGROUND_ANALYSIS_PROMPT,
              productImages: [],
              referenceImages: [backgroundImage],
              maxTokens: BACKGROUND_ANALYSIS_MAX_TOKENS,
              temperature: 0.25,
              timeoutMs: 120000,
              retryCount: 2,
              labelMode,
            }),
          };
      const backgroundParts = [sanitizeBackgroundAnalysisText(response.text)];
      for (let attempt = 0; attempt < BACKGROUND_ANALYSIS_MAX_CONTINUATIONS; attempt += 1) {
        const mergedText = mergeBackgroundAnalysisParts(backgroundParts);
        if (!looksIncompleteBackgroundAnalysis(mergedText)) break;
        const continuationPrompt = buildBackgroundAnalysisContinuationPrompt(mergedText);
        let continuationText = '';
        try {
          const continuationResponse = isTauri()
            ? await runBackendTextGeneration({
                requestId: `${requestId}-cont-${attempt + 1}`,
                endpoint: apiConfig.endpoint,
                apiKey: apiConfig.apiKey,
                textModel,
                prompt: continuationPrompt,
                productImages: [],
                referenceImages: [backgroundImage],
                productImagePaths: [],
                referenceImagePaths: [],
                maxTokens: BACKGROUND_ANALYSIS_CONTINUATION_MAX_TOKENS,
                temperature: 0.25,
                timeoutMs: 120000,
                retryCount: 2,
                labelMode: 'fixed',
              })
            : {
                requestId: `${requestId}-cont-${attempt + 1}`,
                text: await callTextViaProxy({
                  endpoint: apiConfig.endpoint,
                  apiKey: apiConfig.apiKey,
                  model: textModel,
                  prompt: continuationPrompt,
                  productImages: [],
                  referenceImages: [backgroundImage],
                  maxTokens: BACKGROUND_ANALYSIS_CONTINUATION_MAX_TOKENS,
                  temperature: 0.25,
                  timeoutMs: 120000,
                  retryCount: 2,
                  labelMode,
                }),
              };
          continuationText = sanitizeBackgroundAnalysisText(continuationResponse.text);
        } catch (continuationError) {
          if (mergedText) break;
          throw continuationError;
        }
        if (!continuationText) break;
        backgroundParts.push(continuationText);
      }
      const backgroundDescription = mergeBackgroundAnalysisParts(backgroundParts);
      if (!backgroundDescription) {
        setBackgroundAnalyzeError(t('skills.customTemplate.visual.backgroundReference.analyzeFailed'));
        return;
      }
      setDraft(prev => ({
        ...prev,
        visualParams: {
          ...normalizeVisualParams(prev.visualParams),
          backgroundMode: 'imageBackground',
          backgroundReferenceMode: 'fullBackgroundReference',
          backgroundImageAction: 'analyzeImageBackground',
          backgroundDescription,
        },
      }));
    } catch (error) {
      console.warn('[CustomTemplate] Background image analysis failed:', error);
      setBackgroundAnalyzeError(t('skills.customTemplate.visual.backgroundReference.analyzeFailed'));
    } finally {
      setIsAnalyzingBackground(false);
    }
  };

  const handleSave = () => {
    const fallbackName = t('skills.customTemplate.untitled');
    const selectedCategory = categories.find(category => category.id === draft.categoryId) || categories[0];
    const nextVisualParams = normalizeVisualParams(draft.visualParams);
    const nextVisualCustomValues = normalizeVisualCustomValues(draft.visualCustomValues);
    const personReferenceImageSrc = nextVisualParams.personPresence === 'personReference'
      ? draft.personReferenceImageSrc
      : undefined;
    const backgroundReferenceImageSrc = nextVisualParams.backgroundMode === 'imageBackground'
      ? draft.backgroundReferenceImageSrc
      : undefined;
    onSave({
      ...draft,
      name: draft.name.trim() || fallbackName,
      description: '',
      categoryId: selectedCategory?.id || DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
      categoryName: selectedCategory?.name,
      fieldsText: buildVisualParamsText(nextVisualParams, nextVisualCustomValues, personReferenceImageSrc, backgroundReferenceImageSrc, t),
      visualParams: nextVisualParams,
      visualCustomValues: nextVisualCustomValues,
      personReferenceImageSrc,
      backgroundReferenceImageSrc,
      productionPromptOverride: draft.productionPromptOverride?.trim() ? draft.productionPromptOverride.trim() : '',
      updatedAt: nowIso(),
      source: draft.source === 'imported' ? 'imported' : 'user',
    });
  };

  const renderCustomValueInput = (key: VisualParamKey) => {
    const needsCustomInput = key === 'textTypes'
      ? parseReferenceDetails(visualParams.textTypes).includes('custom')
      : visualParams[key] === 'custom';
    if (!needsCustomInput) return null;
    return (
      <input
        value={visualCustomValues[key] || ''}
        onChange={(event) => updateVisualCustomValue(key, event.target.value)}
        className="min-h-ui-control-md rounded-ui-md border-line border-primary/25 bg-bg-panel/75 px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/55"
        placeholder={t('skills.customTemplate.visual.customValuePlaceholder', { label: t(VISUAL_LABEL_KEYS[key]) })}
      />
    );
  };

  const toggleTextType = (textType: string) => {
    const selectedTextTypes = parseReferenceDetails(visualParams.textTypes);
    const nextTextTypes = selectedTextTypes.includes(textType)
      ? selectedTextTypes.filter(item => item !== textType)
      : [...selectedTextTypes, textType];
    updateVisualParam('textTypes', nextTextTypes.join(','));
  };

  const getTextTypeStyleValue = (textType: string) =>
    visualCustomValues[getTextTypeStyleKey(textType)] || visualParams.textStyle || 'normalTypography';

  const updateTextTypeContent = (textType: string, value: string) => {
    updateVisualCustomValue(getTextTypeContentKey(textType), value);
  };

  const updateTextTypeStyle = (textType: string, value: string) => {
    updateVisualCustomValue(getTextTypeStyleKey(textType), value);
  };

  const updateReferenceDetails = (
    referenceKey: VisualParamKey,
    forbiddenKey: VisualParamKey,
    referenceDetails: string[],
    forbiddenDetails: string[],
  ) => {
    setDraft(prev => ({
      ...prev,
      visualParams: {
        ...normalizeVisualParams(prev.visualParams),
        [referenceKey]: referenceDetails.join(','),
        [forbiddenKey]: forbiddenDetails.join(','),
      },
    }));
  };

  const toggleReferenceDetail = (
    detail: string,
    target: 'reference' | 'forbidden',
    referenceKey: VisualParamKey,
    forbiddenKey: VisualParamKey,
  ) => {
    const referenceDetails = parseReferenceDetails(visualParams[referenceKey]);
    const forbiddenDetails = parseReferenceDetails(visualParams[forbiddenKey]);
    if (target === 'reference') {
      const nextReferenceDetails = referenceDetails.includes(detail)
        ? referenceDetails.filter(item => item !== detail)
        : [...referenceDetails, detail];
      updateReferenceDetails(
        referenceKey,
        forbiddenKey,
        nextReferenceDetails,
        forbiddenDetails.filter(item => item !== detail),
      );
      return;
    }
    const nextForbiddenDetails = forbiddenDetails.includes(detail)
      ? forbiddenDetails.filter(item => item !== detail)
      : [...forbiddenDetails, detail];
    updateReferenceDetails(
      referenceKey,
      forbiddenKey,
      referenceDetails.filter(item => item !== detail),
      nextForbiddenDetails,
    );
  };

  const renderReferenceImageUpload = (key: ReferenceImageKey, root: 'personReference' | 'backgroundReference') => {
    const isDragging = draggingReferenceImageKey === key;
    return (
      <div className={`rounded-ui-md border-line p-4 transition-all ${
        isDragging ? 'border-primary/55 bg-primary/10 shadow-panel' : 'border-border-line/15 bg-bg-panel/50'
      }`}>
        <div className="mb-2 text-ui-caption font-black text-text-main/62">
          {t(`skills.customTemplate.visual.${root}.uploadTitle`)}
        </div>
        <div
          onDragEnter={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDraggingReferenceImageKey(key);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'copy';
            setDraggingReferenceImageKey(key);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setDraggingReferenceImageKey(null);
          }}
          onDrop={(event) => handleReferenceImageDrop(event, key)}
          className={`mb-3 flex aspect-[3/4] items-center justify-center overflow-hidden rounded-ui-md border-line border-dashed bg-bg-input/65 transition-all ${
            isDragging ? 'border-primary/70 ring-2 ring-primary/20' : 'border-border-line/15'
          }`}
        >
          {draft[key] ? (
            <img src={draft[key]} alt="" className="h-full w-full object-cover" draggable={false} />
          ) : (
            <span className="px-4 text-center text-ui-caption leading-relaxed text-text-main/35">
              {isDragging ? t(`skills.customTemplate.visual.${root}.uploadHint`) : t(`skills.customTemplate.visual.${root}.noImage`)}
            </span>
          )}
        </div>
        <div className="text-ui-caption leading-relaxed text-text-main/42">
          {t(`skills.customTemplate.visual.${root}.uploadHint`)}
        </div>
        <div className="mt-3 flex flex-col gap-2">
          <input
            type="file"
            accept="image/*"
            onChange={(event) => {
              void handleImageUpload(key, event.target.files?.[0]);
              event.currentTarget.value = '';
            }}
            className="block w-full text-ui-caption text-text-main/45 file:mr-3 file:min-h-ui-control-sm file:rounded-ui-md file:border-0 file:bg-primary/15 file:px-3 file:text-ui-caption file:font-bold file:text-primary"
          />
          {draft[key] && (
            <button
              onClick={() => setField(key, undefined)}
              className="min-h-ui-control-sm rounded-ui-md border-line border-red-400/18 bg-red-400/8 px-3 text-ui-caption font-bold text-red-300/75 transition-all hover:bg-red-400/14 hover:text-red-300"
            >
              {t(`skills.customTemplate.visual.${root}.removeImage`)}
            </button>
          )}
        </div>
      </div>
    );
  };

  const renderReferenceDetailGroups = (
    options: readonly string[],
    referenceKey: VisualParamKey,
    forbiddenKey: VisualParamKey,
    root: 'personReference' | 'backgroundReference',
    detailRoot: 'personReferenceDetails' | 'backgroundReferenceDetails',
  ) => {
    const referenceDetails = new Set(parseReferenceDetails(visualParams[referenceKey]));
    const forbiddenDetails = new Set(parseReferenceDetails(visualParams[forbiddenKey]));
    const renderGroup = (target: 'reference' | 'forbidden', selectedDetails: Set<string>, oppositeDetails: Set<string>) => (
      <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/50 p-4">
        <div className="text-ui-caption font-black text-text-main/62">
          {t(`skills.customTemplate.visual.${root}.${target}ScopeTitle`)}
        </div>
        <div className="mt-1 text-ui-caption leading-relaxed text-text-main/42">
          {t(`skills.customTemplate.visual.${root}.${target}ScopeHint`)}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {options.map(detail => {
            const selected = selectedDetails.has(detail);
            const selectedInOpposite = oppositeDetails.has(detail);
            return (
              <button
                key={detail}
                onClick={() => toggleReferenceDetail(detail, target, referenceKey, forbiddenKey)}
                className={`min-h-ui-control-sm rounded-ui-md border-line px-3 text-ui-caption font-bold transition-all ${
                  selected
                    ? target === 'forbidden'
                      ? 'border-red-400/35 bg-red-400/12 text-red-200'
                      : 'border-secondary/35 bg-secondary/16 text-secondary'
                    : selectedInOpposite
                      ? 'border-border-line/12 bg-bg-input/35 text-text-main/32 hover:border-primary/20 hover:text-text-main/58'
                      : 'border-border-line/14 bg-bg-input/70 text-text-main/48 hover:border-secondary/25 hover:text-text-main/75'
                }`}
              >
                {t(`skills.customTemplate.visual.${detailRoot}.${detail}`)}
              </button>
            );
          })}
        </div>
      </div>
    );
    return (
      <div className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
        {renderGroup('reference', referenceDetails, forbiddenDetails)}
        {renderGroup('forbidden', forbiddenDetails, referenceDetails)}
      </div>
    );
  };

  const renderPersonReferencePanel = () => (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      {renderReferenceImageUpload('personReferenceImageSrc', 'personReference')}
      <div className="flex min-w-0 flex-col gap-4">
        {renderSegmentedField('personReferenceMode', VISUAL_OPTIONS.personReferenceMode)}
        {visualParams.personReferenceMode === 'detailPersonReference'
          && renderReferenceDetailGroups(PERSON_REFERENCE_DETAIL_OPTIONS, 'personReferenceDetails', 'personReferenceForbiddenDetails', 'personReference', 'personReferenceDetails')}
      </div>
    </div>
  );

  const renderBackgroundDescriptionTextarea = () => (
    <label className="flex flex-col gap-1.5">
      <span className="text-ui-caption font-bold text-text-main/62">
        {t(VISUAL_LABEL_KEYS.backgroundDescription)}
      </span>
      <textarea
        value={visualParams.backgroundDescription}
        onChange={(event) => updateVisualParam('backgroundDescription', event.target.value)}
        className="min-h-[220px] resize-y rounded-ui-md border-line border-border-line/20 bg-bg-input px-4 py-3 text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45"
        placeholder={t('skills.customTemplate.visual.backgroundDescriptionPlaceholder')}
      />
    </label>
  );

  const renderBackgroundImageActionPanel = () => (
    <div className="flex flex-col gap-4">
      {renderSegmentedField('backgroundImageAction', VISUAL_OPTIONS.backgroundImageAction)}
      {visualParams.backgroundImageAction === 'useImageAsBackground' ? (
        <div className="rounded-ui-md border-line border-secondary/16 bg-secondary/8 px-4 py-3 text-ui-caption leading-relaxed text-text-main/52">
          {t('skills.customTemplate.visual.backgroundReference.useImageAsBackgroundHint')}
        </div>
      ) : (
        <div className="rounded-ui-md border-line border-primary/16 bg-bg-panel/55 p-4">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-ui-caption leading-relaxed text-text-main/45">
              {t('skills.customTemplate.visual.backgroundReference.analyzeImageBackgroundHint')}
            </div>
            <button
              onClick={() => { void handleAnalyzeBackgroundImage(); }}
              disabled={isAnalyzingBackground || !draft.backgroundReferenceImageSrc}
              className="min-h-ui-control-sm shrink-0 rounded-ui-md border-line border-primary/30 bg-primary/16 px-4 text-ui-caption font-black text-primary transition-all hover:bg-primary/24 disabled:cursor-not-allowed disabled:opacity-45"
            >
              {isAnalyzingBackground
                ? t('skills.customTemplate.visual.backgroundReference.analyzing')
                : t('skills.customTemplate.visual.backgroundReference.analyzeButton')}
            </button>
          </div>
          {renderBackgroundDescriptionTextarea()}
          {backgroundAnalyzeError && (
            <div className="mt-3 rounded-ui-md border-line border-red-400/20 bg-red-400/8 px-3 py-2 text-ui-caption leading-relaxed text-red-200/85">
              {backgroundAnalyzeError}
            </div>
          )}
        </div>
      )}
    </div>
  );

  const renderBackgroundReferencePanel = () => (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-[280px_minmax(0,1fr)]">
      {renderReferenceImageUpload('backgroundReferenceImageSrc', 'backgroundReference')}
      <div className="flex min-w-0 flex-col gap-4">
        {renderSegmentedField('backgroundReferenceMode', VISUAL_OPTIONS.backgroundReferenceMode)}
        {visualParams.backgroundReferenceMode === 'fullBackgroundReference'
          ? renderBackgroundImageActionPanel()
          : renderReferenceDetailGroups(BACKGROUND_REFERENCE_DETAIL_OPTIONS, 'backgroundReferenceDetails', 'backgroundReferenceForbiddenDetails', 'backgroundReference', 'backgroundReferenceDetails')}
      </div>
    </div>
  );

  const renderTextTypeSelector = () => {
    const selectedTextTypeValues = parseReferenceDetails(visualParams.textTypes);
    const selectedTextTypes = new Set(selectedTextTypeValues);
    return (
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <div className="text-ui-caption font-black text-text-main/62">{t(VISUAL_LABEL_KEYS.textTypes)}</div>
          <div className="flex flex-wrap gap-2">
            {TEXT_TYPE_OPTIONS.map(textType => {
              const selected = selectedTextTypes.has(textType);
              return (
                <button
                  key={textType}
                  onClick={() => toggleTextType(textType)}
                  className={`min-h-ui-control-sm rounded-ui-md border-line px-3 text-ui-caption font-bold transition-all ${
                    selected
                      ? 'border-secondary/35 bg-secondary/16 text-secondary'
                      : 'border-border-line/14 bg-bg-input/70 text-text-main/48 hover:border-secondary/25 hover:text-text-main/75'
                  }`}
                >
                  {t(`skills.customTemplate.visual.textTypes.${textType}`)}
                </button>
              );
            })}
          </div>
        </div>
        {selectedTextTypeValues.length === 0 ? (
          <div className="rounded-ui-md border-line border-border-line/12 bg-bg-input/55 px-4 py-3 text-ui-caption leading-relaxed text-text-main/42">
            {t('skills.customTemplate.visual.textTypeEmptyHint')}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
            {selectedTextTypeValues.map(textType => {
              const textTypeLabel = t(`skills.customTemplate.visual.textTypes.${textType}`);
              const styleValue = getTextTypeStyleValue(textType);
              return (
                <div key={textType} className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/58 p-4">
                  <div className="text-ui-label font-black text-text-main/72">{textTypeLabel}</div>
                  <label className="mt-3 flex flex-col gap-1.5">
                    <span className="text-ui-caption font-bold text-text-main/55">
                      {t('skills.customTemplate.visual.textContentLabel')}
                    </span>
                    <textarea
                      value={visualCustomValues[getTextTypeContentKey(textType)] || ''}
                      onChange={(event) => updateTextTypeContent(textType, event.target.value)}
                      className="min-h-[82px] resize-y rounded-ui-md border-line border-border-line/16 bg-bg-input px-3.5 py-2.5 text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45"
                      placeholder={t('skills.customTemplate.visual.textTypeContentPlaceholder', { type: textTypeLabel })}
                    />
                  </label>
                  <label className="mt-3 flex flex-col gap-1.5">
                    <span className="text-ui-caption font-bold text-text-main/55">
                      {t(VISUAL_LABEL_KEYS.textStyle)}
                    </span>
                    <select
                      value={styleValue}
                      onChange={(event) => updateTextTypeStyle(textType, event.target.value)}
                      className="min-h-ui-control-md rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
                    >
                      {VISUAL_OPTIONS.textStyle.map(option => (
                        <option key={option.value} value={option.value}>
                          {t(option.labelKey)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {styleValue === 'custom' && (
                    <input
                      value={visualCustomValues[getTextTypeCustomStyleKey(textType)] || ''}
                      onChange={(event) => updateVisualCustomValue(getTextTypeCustomStyleKey(textType), event.target.value)}
                      className="mt-3 min-h-ui-control-md w-full rounded-ui-md border-line border-primary/25 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/55"
                      placeholder={t('skills.customTemplate.visual.customTextStylePlaceholder')}
                    />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderSegmentedField = (key: VisualParamKey, options: readonly VisualOption[]) => (
    <div className="flex flex-col gap-2">
      <div className="text-ui-caption font-black text-text-main/62">{t(VISUAL_LABEL_KEYS[key])}</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {options.map(option => {
          const selected = visualParams[key] === option.value;
          return (
            <button
              key={option.value}
              onClick={() => updateVisualParam(key, option.value)}
              className={`min-h-ui-control-md rounded-ui-md border-line px-3 text-ui-caption 2xl:text-ui-label font-black transition-all ${
                selected
                  ? 'border-primary/40 bg-primary/18 text-primary shadow-[0_0_0_1px_rgba(34,211,238,0.18)]'
                  : 'border-border-line/15 bg-bg-input/70 text-text-main/50 hover:border-primary/25 hover:text-text-main/76'
              }`}
            >
              {t(option.labelKey)}
            </button>
          );
        })}
      </div>
      {renderCustomValueInput(key)}
    </div>
  );

  const renderSelectField = ({ key, options }: VisualFieldConfig) => (
    <label key={key} className="flex min-w-0 flex-col gap-1.5">
      <span className="text-ui-caption font-bold text-text-main/62">{t(VISUAL_LABEL_KEYS[key])}</span>
      <select
        value={visualParams[key]}
        onChange={(event) => updateVisualParam(key, event.target.value)}
        className="min-h-ui-control-md rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
      >
        {options.map(option => (
          <option key={option.value} value={option.value}>
            {t(option.labelKey)}
          </option>
        ))}
      </select>
      {renderCustomValueInput(key)}
    </label>
  );

  const renderTextField = (key: VisualParamKey, placeholderKey: string) => (
    <label key={key} className="flex min-w-0 flex-col gap-1.5">
      <span className="text-ui-caption font-bold text-text-main/62">{t(VISUAL_LABEL_KEYS[key])}</span>
      <input
        value={visualParams[key]}
        onChange={(event) => updateVisualParam(key, event.target.value)}
        className="min-h-ui-control-md rounded-ui-md border-line border-border-line/16 bg-bg-panel/65 px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
        placeholder={t(placeholderKey)}
      />
    </label>
  );

  const renderVisualSection = (titleKey: string, children: ReactNode) => (
    <section className="rounded-ui-md border-line border-border-line/12 bg-bg-input/42 p-4 2xl:p-5">
      <div className="mb-4 text-ui-label 2xl:text-ui-body font-black text-text-main/76">{t(titleKey)}</div>
      {children}
    </section>
  );

  const modal = (
    <div className="fixed inset-0 z-[2000] flex p-1 2xl:p-2" onClick={onClose}>
      <div className="absolute inset-0 bg-black/64 backdrop-blur-sm" />
      <div
        className="relative flex h-full w-full flex-col overflow-hidden rounded-ui-md border-line border-primary/25 bg-bg-panel shadow-2xl"
        onClick={(event) => event.stopPropagation()}
        style={{ backdropFilter: 'var(--panel-blur)' }}
      >
        <div className="flex items-center justify-between gap-4 border-b border-border-line/15 px-6 py-4">
          <div className="min-w-0">
            <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main">
              {template ? t('skills.customTemplate.editorEditTitle') : t('skills.customTemplate.editorCreateTitle')}
            </div>
            <div className="mt-1 text-ui-caption text-text-main/42">
              {t('skills.customTemplate.editorSubtitle')}
            </div>
          </div>
          <button
            onClick={onClose}
            className="min-h-ui-control-sm w-9 rounded-ui-md border-line border-border-line/15 bg-bg-input text-text-main/45 transition-all hover:text-text-main/75"
          >
            x
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="w-[220px] shrink-0 border-r border-border-line/12 bg-bg-input/32 p-4">
            <div className="flex flex-col gap-2">
              {EDITOR_TABS.map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`min-h-ui-control-md rounded-ui-md px-4 text-left text-ui-caption 2xl:text-ui-label font-bold transition-all ${
                    activeTab === tab
                      ? 'border-line border-primary/25 bg-primary/16 text-primary'
                      : 'border-line border-transparent text-text-main/48 hover:border-border-line/15 hover:bg-bg-panel/60 hover:text-text-main/72'
                  }`}
                >
                  {t(`skills.customTemplate.tabs.${tab}`)}
                </button>
              ))}
            </div>
          </div>

          <div className="min-w-0 flex-1 overflow-y-auto custom-scrollbar p-6 2xl:p-8">
            {activeTab === 'basic' && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-bold text-text-main/62">{t('skills.customTemplate.name')}</span>
                  <input
                    value={draft.name}
                    onChange={(event) => setField('name', event.target.value)}
                    className="min-h-ui-control-md rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
                    placeholder={t('skills.customTemplate.namePlaceholder')}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-bold text-text-main/62">{t('skills.customTemplate.category')}</span>
                  <select
                    value={draft.categoryId}
                    onChange={(event) => setField('categoryId', event.target.value)}
                    className="min-h-ui-control-md rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
                  >
                    {categories.map(category => (
                      <option key={category.id} value={category.id}>{category.name}</option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {activeTab === 'fields' && (
              <div className="flex flex-col gap-4">
                <div className="rounded-ui-md border-line border-primary/15 bg-primary/8 px-4 py-3 text-ui-caption leading-relaxed text-text-main/55">
                  {t('skills.customTemplate.visual.hint')}
                </div>

                {renderVisualSection(
                  'skills.customTemplate.visual.sections.person',
                  <div className="flex flex-col gap-4">
                    {renderSegmentedField('personPresence', VISUAL_OPTIONS.personPresence)}
                    {visualParams.personPresence === 'no' ? (
                      <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/55 px-4 py-3 text-ui-caption leading-relaxed text-text-main/42">
                        {t('skills.customTemplate.visual.noPersonHint')}
                      </div>
                    ) : visualParams.personPresence === 'personReference' ? (
                      renderPersonReferencePanel()
                    ) : (
                      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
                        {PERSON_VISUAL_FIELDS.map(renderSelectField)}
                      </div>
                    )}
                  </div>,
                )}

                {renderVisualSection(
                  'skills.customTemplate.visual.sections.product',
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {PRODUCT_VISUAL_FIELDS.map(renderSelectField)}
                    {renderTextField('productName', 'skills.customTemplate.visual.productNamePlaceholder')}
                  </div>,
                )}

                {renderVisualSection(
                  'skills.customTemplate.visual.sections.scene',
                  <div className="flex flex-col gap-4">
                    {renderSegmentedField('backgroundMode', VISUAL_OPTIONS.backgroundMode)}
                    {visualParams.backgroundMode === 'imageBackground' ? (
                      renderBackgroundReferencePanel()
                    ) : (
                      renderBackgroundDescriptionTextarea()
                    )}
                  </div>,
                )}

                {renderVisualSection(
                  'skills.customTemplate.visual.sections.composition',
                  <div className="flex flex-col gap-4">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {renderSelectField({ key: 'composition', options: VISUAL_OPTIONS.composition })}
                      {renderSegmentedField('textPolicy', VISUAL_OPTIONS.textPolicy)}
                    </div>
                    {visualParams.textPolicy === 'withText' && (
                      <div className="rounded-ui-md border-line border-secondary/14 bg-secondary/6 p-4">
                        {renderTextTypeSelector()}
                      </div>
                    )}
                  </div>,
                )}

              </div>
            )}

            {activeTab === 'prompt' && (
              <div className="grid grid-cols-1 gap-4">
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-bold text-text-main/62">{t('skills.customTemplate.promptTemplate')}</span>
                  <textarea
                    value={draft.promptTemplate}
                    onChange={(event) => setField('promptTemplate', event.target.value)}
                    className="min-h-[300px] resize-none rounded-ui-md border-line border-border-line/20 bg-bg-input px-4 py-3 text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45"
                    placeholder={t('skills.customTemplate.promptPlaceholder')}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-bold text-text-main/62">{t('skills.customTemplate.negativePrompt')}</span>
                  <textarea
                    value={draft.negativePrompt}
                    onChange={(event) => setField('negativePrompt', event.target.value)}
                    className="h-24 resize-none rounded-ui-md border-line border-border-line/20 bg-bg-input px-4 py-3 text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45"
                    placeholder={t('skills.customTemplate.negativePlaceholder')}
                  />
                </label>
              </div>
            )}

            {activeTab === 'promptPreview' && (
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3 rounded-ui-md border-line border-primary/15 bg-primary/8 px-4 py-3">
                  <div className="min-w-0">
                    <div className="text-ui-label font-black text-text-main/72">
                      {t('skills.customTemplate.promptPreviewTitle')}
                    </div>
                    <div className="mt-1 max-w-3xl text-ui-caption leading-relaxed text-text-main/45">
                      {t('skills.customTemplate.promptPreviewHint')}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-1 text-[11px] font-black ${
                      promptPreviewEdited
                        ? 'border-secondary/25 bg-secondary/12 text-secondary'
                        : 'border-border-line/15 bg-bg-panel/55 text-text-main/42'
                    }`}>
                      {promptPreviewEdited
                        ? t('skills.customTemplate.promptPreviewEditedBadge')
                        : t('skills.customTemplate.promptPreviewAutoBadge')}
                    </span>
                    <button
                      onClick={() => setField('productionPromptOverride', '')}
                      disabled={!promptPreviewEdited}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-input px-3 text-ui-caption font-bold text-text-main/48 transition-all hover:border-primary/25 hover:text-text-main/75 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {t('skills.customTemplate.promptPreviewReset')}
                    </button>
                  </div>
                </div>
                <textarea
                  value={promptPreviewText}
                  onChange={(event) => setField('productionPromptOverride', event.target.value)}
                  className="min-h-[520px] resize-y rounded-ui-md border-line border-border-line/20 bg-bg-input px-4 py-3 font-mono text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45"
                  spellCheck={false}
                />
              </div>
            )}

            {activeTab === 'sample' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-ui-label font-black text-text-main/72">
                      {t('skills.customTemplate.sampleImage')}
                    </div>
                    <div className="mt-1 max-w-3xl text-ui-caption leading-relaxed text-text-main/42">
                      {t('skills.customTemplate.sampleImageHint')}
                    </div>
                  </div>
                  {hasSampleImage && (
                    <button
                      onClick={clearSampleImage}
                      className="min-h-ui-control-sm rounded-ui-md border-line border-red-400/18 bg-red-400/8 px-3 text-ui-caption font-bold text-red-300/75 transition-all hover:bg-red-400/14 hover:text-red-300"
                    >
                      {t('skills.customTemplate.removeSampleImage')}
                    </button>
                  )}
                </div>

                <div className="grid gap-4 lg:grid-cols-[minmax(220px,0.9fr)_minmax(320px,1.1fr)]">
                  <label
                    onDragOver={(event) => {
                      event.preventDefault();
                      setIsSampleImageDragging(true);
                    }}
                    onDragLeave={(event) => {
                      const relatedTarget = event.relatedTarget;
                      if (relatedTarget instanceof Node && event.currentTarget.contains(relatedTarget)) return;
                      setIsSampleImageDragging(false);
                    }}
                    onDrop={handleSampleImageDrop}
                    className={[
                      'group relative flex min-h-[360px] cursor-pointer overflow-hidden rounded-ui-md border-line bg-bg-input/55 transition-all focus-within:border-primary/55 focus-within:ring-2 focus-within:ring-primary/20',
                      isSampleImageDragging
                        ? 'border-primary/55 bg-primary/10'
                        : 'border-border-line/15 hover:border-primary/32 hover:bg-bg-input/75',
                    ].join(' ')}
                  >
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(event) => {
                        void handleSampleImageUpload(event.target.files?.[0]);
                        event.currentTarget.value = '';
                      }}
                      aria-label={t('skills.customTemplate.sampleImageUploadTitle')}
                      className="absolute inset-0 z-20 h-full w-full cursor-pointer opacity-0"
                    />
                    {samplePreviewSrc ? (
                      <img
                        src={samplePreviewSrc}
                        alt=""
                        className="absolute inset-0 h-full w-full object-cover"
                        draggable={false}
                      />
                    ) : (
                      <div className="flex flex-1 items-center justify-center p-6">
                        <div className="max-w-[260px] rounded-ui-md border-line border-dashed border-border-line/18 bg-bg-panel/45 px-5 py-6 text-center">
                          <div className="text-ui-label font-black text-text-main/70">
                            {isSampleImageDragging
                              ? t('skills.customTemplate.sampleImageDropActive')
                              : t('skills.customTemplate.sampleImageUploadTitle')}
                          </div>
                          <div className="mt-2 text-ui-caption leading-relaxed text-text-main/42">
                            {t('skills.customTemplate.sampleImageUploadSubtitle')}
                          </div>
                        </div>
                      </div>
                    )}
                    {samplePreviewSrc && (
                      <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 rounded-ui-md border-line border-white/12 bg-bg-panel/82 px-4 py-3 shadow-lg backdrop-blur-md transition-transform group-hover:-translate-y-0.5">
                        <div className="text-ui-label font-black text-text-main/78">
                          {isSampleImageDragging
                            ? t('skills.customTemplate.sampleImageDropActive')
                            : t('skills.customTemplate.sampleImageReplace')}
                        </div>
                        <div className="mt-1 text-ui-caption leading-relaxed text-text-main/45">
                          {t('skills.customTemplate.sampleImageUploadSubtitle')}
                        </div>
                      </div>
                    )}
                  </label>

                  <div className="rounded-ui-md border-line border-border-line/15 bg-bg-input/55 p-4">
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-ui-label font-black text-text-main/72">
                        {t('skills.customTemplate.sampleImageAutoResult')}
                      </div>
                      <div className="rounded-full border border-border-line/15 bg-bg-panel/60 px-2.5 py-1 text-[11px] font-black text-text-main/40">
                        3:4
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {(['thumbnailSrc', 'previewImageSrc'] as const).map(key => (
                        <div key={key} className="min-w-0">
                          <div className="mb-2 text-ui-caption font-bold text-text-main/62">
                            {key === 'thumbnailSrc' ? t('skills.customTemplate.thumbnail') : t('skills.customTemplate.previewImage')}
                          </div>
                          <div className="mb-2 flex aspect-[3/4] items-center justify-center overflow-hidden rounded-ui-md border-line border-border-line/15 bg-bg-panel/65">
                            {draft[key] ? (
                              <img src={draft[key]} alt="" className="h-full w-full object-cover" draggable={false} />
                            ) : (
                              <span className="px-4 text-center text-ui-caption text-text-main/35">
                                {t('skills.customTemplate.noImage')}
                              </span>
                            )}
                          </div>
                          <div className="text-ui-caption leading-relaxed text-text-main/38">
                            {key === 'thumbnailSrc' ? t('skills.customTemplate.thumbnailGeneratedHint') : t('skills.customTemplate.previewImageGeneratedHint')}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {sampleImageError && (
                  <div className="rounded-ui-sm border-line border-red-400/20 bg-red-400/8 px-3 py-2 text-ui-caption leading-relaxed text-red-200/85">
                    {sampleImageError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border-line/15 px-6 py-4">
          <div className="text-ui-caption text-text-main/38">
            {t('skills.customTemplate.editorFooter')}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="min-h-ui-control-md rounded-ui-md border-line border-border-line/15 bg-bg-input px-5 text-ui-label font-bold text-text-main/52 transition-all hover:text-text-main/78"
            >
              {t('common.actions.cancel')}
            </button>
            <button
              onClick={handleSave}
              className="min-h-ui-control-md rounded-ui-md border-line border-primary/35 bg-primary/18 px-6 text-ui-label font-black text-primary transition-all hover:bg-primary/25"
            >
              {t('skills.customTemplate.saveTemplate')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modal, document.body);
}
