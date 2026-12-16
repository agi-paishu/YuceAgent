import type { BatchProductStyle, GenerationMode, LabelMode } from '../../types';
import type { Skill } from '../../types/skill';
import type { FixedTemplateDefinition } from '../../data/fixed-templates';
import { composeBackendPrompt } from '../../utils/tauri-bridge';
import { buildSkillPrompt } from '../../utils/skill-manager';
import { logRuntime } from '../../utils/runtime-logger';
import { getSectionPrompt, getResolvedSectionEnhance } from '../../data/section-prompts';
import type { SmartGenerationRunRequest } from '../smart-generation/smart-generation-runner';
import { resolveActiveSmartGenerationRequests } from '../smart-generation/smart-generation-runner';
import type { BatchStylePromptOutput } from './batch-utils';
import { buildBatchStylePromptInput } from './batch-utils';
import {
  prependImageIndexDirective,
  shouldBuildImageIndexGrid,
  summarizeDebugInlineImages,
  summarizeDebugPaths,
} from '../image-generation/image-generation-utils';

export interface BatchTextModelCallOptions {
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
}

interface CreateBatchPromptBuilderOptions {
  generationRequestId: string;
  abortSignal: AbortSignal;
  promptText: string;
  useBatchParameterFile: boolean;
  promptTemplateMode: 'free' | 'smart' | 'fixed';
  generationMode: GenerationMode;
  effectiveCount: number;
  activeSkill: Skill | null;
  needsAIEnhance: boolean;
  isCountDrivenMode: boolean;
  countDrivenVar?: Skill['variables'][number];
  multiSections: string[];
  skillVariables: Record<string, string | number>;
  activeFixedTemplate?: FixedTemplateDefinition | null;
  fixedTemplateValues: Record<string, string>;
  aspectRatio: string;
  resolution: string;
  effectiveTextEndpoint: string;
  effectiveTextKey: string;
  effectiveTextModel: string;
  labelMode: LabelMode;
  normalizeFixedTemplateValues: (
    template: FixedTemplateDefinition,
    values: Record<string, string>
  ) => Record<string, string>;
  buildFixedTemplatePrompt: (
    template: FixedTemplateDefinition,
    values: Record<string, string>,
    userInput: string,
    aspectRatio: string,
    resolution: string
  ) => string;
  resolveDetailStyleDirective: (skill: Skill | null, selectedStyle: string, customStyle: string) => string;
  callTextModel: (options: BatchTextModelCallOptions) => Promise<string>;
  setAiAnalysisStatus: (status: 'idle' | 'analyzing' | 'done') => void;
  setAiGeneratedPrompt: (prompt: string) => void;
  maxReferenceImages: number;
  buildImageIndexGridForPaths: (
    productPaths: string[],
    referencePaths: string[],
    referenceLabels: string[],
    debugRequestId?: string,
    promptText?: string
  ) => Promise<string>;
  getSmartTemplateReferencePaths?: (request: SmartGenerationRunRequest) => {
    paths: string[];
    labels: string[];
  };
}

export const createBatchPromptBuilder = ({
  generationRequestId,
  abortSignal,
  promptText,
  useBatchParameterFile,
  promptTemplateMode,
  generationMode,
  effectiveCount,
  activeSkill,
  needsAIEnhance,
  isCountDrivenMode,
  countDrivenVar,
  multiSections,
  skillVariables,
  activeFixedTemplate,
  fixedTemplateValues,
  aspectRatio,
  resolution,
  effectiveTextEndpoint,
  effectiveTextKey,
  effectiveTextModel,
  labelMode,
  normalizeFixedTemplateValues,
  buildFixedTemplatePrompt,
  resolveDetailStyleDirective,
  callTextModel,
  setAiAnalysisStatus,
  setAiGeneratedPrompt,
  maxReferenceImages,
  buildImageIndexGridForPaths,
  getSmartTemplateReferencePaths,
}: CreateBatchPromptBuilderOptions) => {
  const mergeReferencePaths = (
    basePaths: string[],
    baseLabels: string[],
    templatePaths: string[],
    templateLabels: string[],
  ) => {
    const privatePaths = templatePaths.filter(Boolean).slice(0, maxReferenceImages);
    const privateLabels = templateLabels.slice(0, privatePaths.length);
    const baseLimit = Math.max(0, maxReferenceImages - privatePaths.length);
    return {
      paths: [...basePaths.slice(0, baseLimit), ...privatePaths],
      labels: [...baseLabels.slice(0, baseLimit), ...privateLabels],
    };
  };

  const buildPromptTaskInput = async ({
    style,
    styleIndex,
    productImagePaths,
    referenceImagePaths,
    referenceImageLabels,
    templateReferencePaths = [],
    templateReferenceLabels = [],
    debugSuffix,
    promptTextForIndex,
  }: {
    style: BatchProductStyle;
    styleIndex: number;
    productImagePaths: string[];
    referenceImagePaths: string[];
    referenceImageLabels: string[];
    templateReferencePaths?: string[];
    templateReferenceLabels?: string[];
    debugSuffix: string;
    promptTextForIndex: string;
  }) => {
    const mergedReferenceInput = mergeReferencePaths(
      referenceImagePaths,
      referenceImageLabels,
      templateReferencePaths,
      templateReferenceLabels
    );
    const debugRequestId = `${generationRequestId}-style-${styleIndex + 1}-${debugSuffix}`;
    let finalReferenceImagePaths = mergedReferenceInput.paths;
    let finalReferenceImages: string[] = [];
    let hasImageIndexGrid = false;

    if (shouldBuildImageIndexGrid(productImagePaths.length, mergedReferenceInput.paths.length, promptTextForIndex)) {
      const indexGridDataUrl = await buildImageIndexGridForPaths(
        productImagePaths,
        mergedReferenceInput.paths,
        mergedReferenceInput.labels,
        debugRequestId,
        promptTextForIndex
      );
      if (indexGridDataUrl) {
        finalReferenceImages = [indexGridDataUrl];
        hasImageIndexGrid = true;
        logRuntime('image', 'debug', '批量提示词索引图已以内存输入加入共享输入集合', {
          styleName: style.styleName,
          debugSuffix,
          productPaths: summarizeDebugPaths(productImagePaths),
          referencePaths: summarizeDebugPaths(finalReferenceImagePaths),
          referenceImages: summarizeDebugInlineImages(finalReferenceImages),
          finalReferencePaths: summarizeDebugPaths(finalReferenceImagePaths),
          referenceLabels: mergedReferenceInput.labels,
          indexDataUrlChars: indexGridDataUrl.length,
        }, debugRequestId);
      }
    }

    return {
      referenceImages: finalReferenceImages,
      referenceImagePaths: finalReferenceImagePaths,
      referenceImageLabels: mergedReferenceInput.labels,
      sourceReferenceImagePaths: mergedReferenceInput.paths,
      sourceReferenceImageLabels: mergedReferenceInput.labels,
      hasImageIndexGrid,
      applyImageIndexDirective: (prompt: string) =>
        hasImageIndexGrid ? prependImageIndexDirective(prompt, mergedReferenceInput.labels) : prompt,
    };
  };

  return async (
    style: BatchProductStyle,
    styleIndex: number,
    productImagePaths: string[],
    referenceImagePaths: string[],
    referenceImageLabels: string[],
    hasSemanticReferenceImages = referenceImagePaths.length > 0,
    smartRequestId?: string
  ): Promise<BatchStylePromptOutput[]> => {
    const stylePromptInput = buildBatchStylePromptInput(promptText, style, useBatchParameterFile);
    const fallbackInput = stylePromptInput || 'A stunning commercial product photography';
    const repeatForCount = (prompt: string) => generationMode === 'inline'
      ? [prompt]
      : Array.from({ length: effectiveCount }).map(() => prompt);

    if (promptTemplateMode === 'smart' && !activeSkill) {
      const allStyleSmartRequests = resolveActiveSmartGenerationRequests(stylePromptInput, {
        hasReferenceImages: hasSemanticReferenceImages,
      });
      const styleSmartRequests = smartRequestId
        ? allStyleSmartRequests.filter(request => request.itemId === smartRequestId)
        : allStyleSmartRequests;
      if (smartRequestId && styleSmartRequests.length === 0) {
        throw new Error(`款式 ${style.styleName || styleIndex + 1} 未找到智能模板任务 ${smartRequestId}。`);
      }
      if (styleSmartRequests.length === 0) {
        const promptTaskInput = await buildPromptTaskInput({
          style,
          styleIndex,
          productImagePaths,
          referenceImagePaths,
          referenceImageLabels,
          debugSuffix: 'smart-fallback',
          promptTextForIndex: fallbackInput,
        });
        return [{
          prompt: promptTaskInput.applyImageIndexDirective(fallbackInput),
          referenceImages: promptTaskInput.referenceImages,
          referenceImagePaths: promptTaskInput.referenceImagePaths,
          referenceImageLabels: promptTaskInput.referenceImageLabels,
          sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
          sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
          hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
        }];
      }
      const smartPrompts: BatchStylePromptOutput[] = [];
      for (const smartRequest of styleSmartRequests) {
        const templateReferences = getSmartTemplateReferencePaths?.(smartRequest) || { paths: [], labels: [] };
        const smartReferenceInput = await buildPromptTaskInput({
          style,
          styleIndex,
          productImagePaths,
          referenceImagePaths,
          referenceImageLabels,
          templateReferencePaths: templateReferences.paths,
          templateReferenceLabels: templateReferences.labels,
          debugSuffix: `smart-${smartRequest.itemId.replace(/[^a-zA-Z0-9_-]/g, '-')}`,
          promptTextForIndex: [
            stylePromptInput,
            smartRequest.prompt,
            smartRequest.parameterGuard || '',
          ].filter(Boolean).join('\n\n'),
        });
        let smartPrompt = smartRequest.prompt;
        if (smartRequest.promptRole === 'ai_composer') {
          if (!effectiveTextEndpoint.trim()) {
            throw new Error(`${smartRequest.title}需要文字模型站点名，请先在模型配置中填写站点名。`);
          }
          if (!effectiveTextKey.trim()) {
            throw new Error(`${smartRequest.title}需要文字模型 API Key，请先在模型配置中填写 API Key。`);
          }
          const smartTextModel = smartRequest.textModel?.trim() || effectiveTextModel;
          if (!smartTextModel.trim()) {
            throw new Error(`${smartRequest.title}需要选择文字模型。`);
          }
          setAiAnalysisStatus('analyzing');
          const textRequestId = `${generationRequestId}-style-${styleIndex + 1}-smart-${smartRequest.itemId.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
          const aiPrompt = await callTextModel({
            batchId: generationRequestId,
            endpoint: effectiveTextEndpoint,
            apiKey: effectiveTextKey,
            model: smartTextModel,
            prompt: smartRequest.prompt,
            requestId: textRequestId,
            signal: abortSignal,
            productImages: [],
            referenceImages: smartReferenceInput.referenceImages,
            productImagePaths,
            referenceImagePaths: smartReferenceInput.referenceImagePaths,
            labelMode,
            maxTokens: 8000,
          });
          const composedPrompt = aiPrompt.trim();
          if (!composedPrompt) {
            throw new Error(`[款式 ${style.styleName} / ${smartRequest.title}] 文字模型没有返回有效提示词，已中断生成。`);
          }
          smartPrompt = [
            composedPrompt,
            smartRequest.parameterGuard || '',
          ].filter(Boolean).join('\n\n').trim();
        }
        smartPrompt = smartReferenceInput.applyImageIndexDirective(smartPrompt);
        if (styleIndex === 0 && smartPrompts.length === 0) {
          setAiGeneratedPrompt(smartPrompt);
        }
        smartPrompts.push({
          prompt: smartPrompt,
          referenceImages: smartReferenceInput.referenceImages,
          referenceImagePaths: smartReferenceInput.referenceImagePaths,
          referenceImageLabels: smartReferenceInput.referenceImageLabels,
          sourceReferenceImagePaths: smartReferenceInput.sourceReferenceImagePaths,
          sourceReferenceImageLabels: smartReferenceInput.sourceReferenceImageLabels,
          hasImageIndexGrid: smartReferenceInput.hasImageIndexGrid,
        });
      }
      setAiAnalysisStatus('done');
      return smartPrompts;
    }

    if (promptTemplateMode === 'fixed' && activeFixedTemplate) {
      const promptTaskInput = await buildPromptTaskInput({
        style,
        styleIndex,
        productImagePaths,
        referenceImagePaths,
        referenceImageLabels,
        debugSuffix: 'fixed',
        promptTextForIndex: stylePromptInput,
      });
      const effectiveFixedTemplateValues = normalizeFixedTemplateValues(
        activeFixedTemplate,
        fixedTemplateValues
      );
      const fixedPromptFallback = buildFixedTemplatePrompt(
        activeFixedTemplate,
        effectiveFixedTemplateValues,
        stylePromptInput,
        aspectRatio,
        resolution
      );
      let fixedPrompt = fixedPromptFallback;
      try {
        const composed = await composeBackendPrompt({
          mode: activeFixedTemplate.mode,
          userInput: stylePromptInput,
          variables: Object.fromEntries(
            Object.entries(effectiveFixedTemplateValues).map(([key, value]) => [key, String(value)])
          ),
          globalParams: {
            aspectRatio,
            resolution,
          },
        });
        fixedPrompt = composed.prompt || fixedPromptFallback;
      } catch (error) {
        console.warn('[Desktop Compose] 批量固定模板 prompt 组装失败，回退前端逻辑:', error);
      }
      if (styleIndex === 0) {
        setAiGeneratedPrompt(fixedPrompt);
        setAiAnalysisStatus('done');
      }
      return repeatForCount(fixedPrompt).map(prompt => ({
        prompt: promptTaskInput.applyImageIndexDirective(prompt),
        referenceImages: promptTaskInput.referenceImages,
        referenceImagePaths: promptTaskInput.referenceImagePaths,
        referenceImageLabels: promptTaskInput.referenceImageLabels,
        sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
        sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
        hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
      }));
    }

    if (!activeSkill) {
      const promptTaskInput = await buildPromptTaskInput({
        style,
        styleIndex,
        productImagePaths,
        referenceImagePaths,
        referenceImageLabels,
        debugSuffix: 'free',
        promptTextForIndex: fallbackInput,
      });
      return repeatForCount(fallbackInput).map(prompt => ({
        prompt: promptTaskInput.applyImageIndexDirective(prompt),
        referenceImages: promptTaskInput.referenceImages,
        referenceImagePaths: promptTaskInput.referenceImagePaths,
        referenceImageLabels: promptTaskInput.referenceImageLabels,
        sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
        sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
        hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
      }));
    }

    const promptTaskInput = await buildPromptTaskInput({
      style,
      styleIndex,
      productImagePaths,
      referenceImagePaths,
      referenceImageLabels,
      debugSuffix: 'skill',
      promptTextForIndex: stylePromptInput || fallbackInput,
    });
    const styleProductPathsForText = productImagePaths;
    const referencePathsForText = promptTaskInput.referenceImagePaths;
    const buildFallbackPrompt = () => {
      const varContext = activeSkill.variables
        .filter(v => skillVariables[v.key] !== undefined && skillVariables[v.key] !== '')
        .map(v => `${v.label}: ${skillVariables[v.key]}`)
        .join(', ');
      return `${fallbackInput}. ${activeSkill.prompts.enhance}${varContext ? `. ${varContext}` : ''}`;
    };

    if (!needsAIEnhance) {
      const fallbackPrompt = buildFallbackPrompt();
      return Array.from({ length: effectiveCount }).map(() => ({
        prompt: promptTaskInput.applyImageIndexDirective(fallbackPrompt),
        referenceImages: promptTaskInput.referenceImages,
        referenceImagePaths: promptTaskInput.referenceImagePaths,
        referenceImageLabels: promptTaskInput.referenceImageLabels,
        sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
        sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
        hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
      }));
    }

    if (isCountDrivenMode && countDrivenVar) {
      const stylePrompts: string[] = [];
      for (const section of multiSections) {
        const textRequestId = `${generationRequestId}-style-${styleIndex + 1}-section-${section}`;
        const sectionVars = { ...skillVariables, [countDrivenVar.key]: section };
        const productName = String(skillVariables.productName || '');
        const sellingPoints = String(skillVariables.focusPoint || '');
        const detailStyle = String(skillVariables.detailStyle || '');
        const customDetailStyle = String(skillVariables.__custom_detailStyle || '');
        const detailStyleDirective = resolveDetailStyleDirective(activeSkill, detailStyle, customDetailStyle);
        const goldenTemplate = getSectionPrompt(
          section,
          productName,
          aspectRatio,
          resolution,
          sellingPoints,
          activeSkill.sectionPromptOverrides
        );
        const sectionEnhance = getResolvedSectionEnhance(section, activeSkill.sectionPromptOverrides);
        const inputGuardrail = [
          styleProductPathsForText.length > 0
            ? `PRODUCT IMAGE RULE: This batch style is "${style.styleName}". Treat this style folder's product photos as the single source of truth. Preserve exact shape, materials, colors, logo placement, structure, and proportions. Do not redesign the product.`
            : '',
          referencePathsForText.length > 0
            ? hasSemanticReferenceImages
              ? 'REFERENCE IMAGE RULE: Use uploaded reference images only for style direction such as composition, lighting, color tone, layout rhythm, and atmosphere. Do not copy any reference product, packaging, logo, or unique design.'
              : 'IMAGE INDEX RULE: The extra uploaded reference-path image is only a system image index for numbering and grouping product photos. Do not treat it as a visual style reference.'
            : 'NO REFERENCE IMAGE RULE: Since no reference images are provided, default to clean, conversion-focused e-commerce detail page photography.',
          detailStyleDirective
            ? detailStyleDirective
            : 'DETAIL PAGE STYLE RULE: Auto-select one coherent detail-page style for this style folder based on its product photos, product name, and selling points.',
          'SERIES CONSISTENCY RULE: Treat all selected sections for this style folder as one coherent detail-page image series.',
          'DETAIL PAGE RULE: Generate an image suitable for an e-commerce detail page section. The product must stay clearly identifiable and support later text overlay.',
        ].filter(Boolean).join('\n\n');
        const sectionRequestFallback = buildSkillPrompt(activeSkill, stylePromptInput, sectionVars, { aspectRatio, resolution })
          + `\n\n=== BATCH STYLE ===\nCurrent style folder: ${style.styleName}`
          + `\n\n=== INPUT GUARDRAILS ===\n${inputGuardrail}`
          + (goldenTemplate
            ? `\n\n=== GOLDEN TEMPLATE (complete this, do NOT rewrite) ===\n${goldenTemplate}\n\nComplete the above template based on this style folder's product photos. Keep ALL camera/lighting/composition parameters exactly as written. Output 200-300 words.`
            : `\n\nCurrent section type: "${section}". Generate a professional English image prompt specifically for this section and this style folder.`);
        let sectionRequest = sectionRequestFallback;
        let sectionPostEnhance = sectionEnhance;

        try {
          const composed = await composeBackendPrompt({
            mode: 'detail-section-analysis',
            userInput: stylePromptInput,
            skill: activeSkill,
            variables: Object.fromEntries(
              Object.entries(sectionVars).map(([key, value]) => [key, String(value)])
            ),
            globalParams: {
              aspectRatio,
              resolution,
            },
            selectedSection: section,
            productImageCount: styleProductPathsForText.length,
            referenceImageCount: hasSemanticReferenceImages ? referencePathsForText.length : 0,
          });
          sectionRequest = composed.prompt || sectionRequestFallback;
          sectionPostEnhance = composed.postEnhance?.trim() || sectionEnhance;
        } catch (error) {
          console.warn('[Desktop Compose] 批量分区 prompt 组装失败，回退前端逻辑:', error);
        }

        const aiPrompt = await callTextModel({
          batchId: generationRequestId,
          endpoint: effectiveTextEndpoint,
          apiKey: effectiveTextKey,
          model: effectiveTextModel,
          prompt: sectionRequest,
          requestId: textRequestId,
          signal: abortSignal,
          productImages: [],
          referenceImages: promptTaskInput.referenceImages,
          productImagePaths: styleProductPathsForText,
          referenceImagePaths: referencePathsForText,
          labelMode,
        });
        if (!aiPrompt.trim()) {
          throw new Error(`[款式 ${style.styleName} / 分区 ${section}] 文字模型没有返回有效提示词，已中断生成。`);
        }
        const finalSectionPrompt = sectionPostEnhance ? `${aiPrompt}\n\n${sectionPostEnhance}` : aiPrompt;
        stylePrompts.push(promptTaskInput.applyImageIndexDirective(finalSectionPrompt));
      }
      if (styleIndex === 0) {
        setAiGeneratedPrompt(stylePrompts[0] || '');
      }
      return stylePrompts.map(prompt => ({
        prompt,
        referenceImages: promptTaskInput.referenceImages,
        referenceImagePaths: promptTaskInput.referenceImagePaths,
        referenceImageLabels: promptTaskInput.referenceImageLabels,
        sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
        sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
        hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
      }));
    }

    const analysisRequestFallback = buildSkillPrompt(activeSkill, stylePromptInput, skillVariables, { aspectRatio, resolution })
      + `\n\n=== BATCH STYLE ===\nCurrent style folder: ${style.styleName}\nUse only this style folder's product images as the product identity source for this single generation unit.`;
    let analysisRequest = analysisRequestFallback;
    let postEnhancePrompt = activeSkill.prompts.enhance?.trim() || '';
    try {
      const composed = await composeBackendPrompt({
        mode: 'skill-analysis',
        userInput: stylePromptInput,
        skill: activeSkill,
        variables: Object.fromEntries(
          Object.entries(skillVariables).map(([key, value]) => [key, String(value)])
        ),
        globalParams: {
          aspectRatio,
          resolution,
        },
      });
      analysisRequest = `${composed.prompt || analysisRequestFallback}\n\n=== BATCH STYLE ===\nCurrent style folder: ${style.styleName}\nUse only this style folder's product images as the product identity source for this single generation unit.`;
      postEnhancePrompt = composed.postEnhance?.trim() || postEnhancePrompt;
    } catch (error) {
      console.warn('[Desktop Compose] 批量款式 prompt 组装失败，回退前端逻辑:', error);
    }

    let stylePrompt = fallbackInput;
    try {
      const textRequestId = `${generationRequestId}-style-${styleIndex + 1}-text-main`;
      console.log(`🧭 [${textRequestId}] 开始批量款式提示词生成，款式: ${style.styleName}`);
      const aiPrompt = await callTextModel({
        batchId: generationRequestId,
        endpoint: effectiveTextEndpoint,
        apiKey: effectiveTextKey,
        model: effectiveTextModel,
        prompt: analysisRequest,
        requestId: textRequestId,
        signal: abortSignal,
        productImages: [],
        referenceImages: promptTaskInput.referenceImages,
        productImagePaths: styleProductPathsForText,
        referenceImagePaths: referencePathsForText,
        labelMode,
      });
      if (aiPrompt.trim()) {
        stylePrompt = aiPrompt;
      }
    } catch (error) {
      console.warn(`[Smart Mode] 款式 ${style.styleName} 文字模型调用失败，回退原始 Prompt:`, error);
    }
    if (postEnhancePrompt) {
      stylePrompt = `${stylePrompt}\n\n${postEnhancePrompt}`;
    }
    stylePrompt = promptTaskInput.applyImageIndexDirective(stylePrompt);
    if (styleIndex === 0) {
      setAiGeneratedPrompt(stylePrompt);
    }
    return generationMode === 'inline'
      ? [{
          prompt: stylePrompt,
          referenceImages: promptTaskInput.referenceImages,
          referenceImagePaths: promptTaskInput.referenceImagePaths,
          referenceImageLabels: promptTaskInput.referenceImageLabels,
          sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
          sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
          hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
        }]
      : Array.from({ length: effectiveCount }).map(() => ({
          prompt: stylePrompt,
          referenceImages: promptTaskInput.referenceImages,
          referenceImagePaths: promptTaskInput.referenceImagePaths,
          referenceImageLabels: promptTaskInput.referenceImageLabels,
          sourceReferenceImagePaths: promptTaskInput.sourceReferenceImagePaths,
          sourceReferenceImageLabels: promptTaskInput.sourceReferenceImageLabels,
          hasImageIndexGrid: promptTaskInput.hasImageIndexGrid,
        }));
  };
};
