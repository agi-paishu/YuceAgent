import { readActiveSmartSchemeId, readSmartSchemes } from './smart-scheme-store';
import { isFixedTemplateFieldVisible } from '../../data/fixed-templates';
import {
  renderSmartBuiltinPrompt,
  renderSmartDetailComposerPrompt,
  renderSmartDetailParameterGuard,
  renderSmartGenericComposerPrompt,
  renderSmartGenericFixedPrompt,
  renderSmartMainParameterGuard,
  renderSmartMainComposerPrompt,
  renderSmartPosterComposerPrompt,
  renderSmartPosterParameterGuard,
} from './prompt-renderer';
import {
  BACKGROUND_REFERENCE_IMAGE_OPTION,
  buildPresetSmartTemplates,
  getSmartDetailSection,
  parseSmartDetailSections,
  PERSON_REFERENCE_IMAGE_OPTION,
} from './smart-template-presets';
import type { SmartPromptMode, SmartSchemeItem, SmartTemplateType } from './types';

export interface SmartTemplateReferenceImage {
  role: 'personReference' | 'backgroundReference';
  imageSrc?: string;
  imagePath?: string;
  fileName: string;
  usage: string;
}

export interface SmartGenerationRunRequest {
  itemId: string;
  title: string;
  type: SmartTemplateType;
  promptRole: 'final' | 'ai_composer';
  prompt: string;
  imageModel: string;
  textModel: string;
  aspectRatio: string;
  resolution: string;
  parameterGuard?: string;
  detailSectionKey?: string;
  templateReferenceImages: SmartTemplateReferenceImage[];
}

export interface SmartGenerationRunOptions {
  hasReferenceImages?: boolean;
}

export interface SmartGenerationSelectionValidation {
  ok: boolean;
  missingLabel?: string;
}

const getActiveSmartScheme = () => {
  const schemes = readSmartSchemes();
  const activeSchemeId = readActiveSmartSchemeId();
  return schemes.find(scheme => scheme.id === activeSchemeId) || schemes[0] || null;
};

const getSelectedSmartItems = (items: SmartSchemeItem[]) => {
  return items.filter(item => item.enabled);
};

const findSmartItemTemplate = (item: SmartSchemeItem) =>
  buildPresetSmartTemplates()
    .find(preset => preset.source === item.source && preset.templateId === item.templateId)
    ?.fixedTemplate;

const getMissingRequiredFieldLabel = (item: SmartSchemeItem) => {
  const template = findSmartItemTemplate(item);
  if (!template) return '';
  const missingField = template.fields.find(field => {
    if (!field.required || !isFixedTemplateFieldVisible(field, item.values, template.fields)) return false;
    const rawValue = String(item.values[field.key] || '').trim();
    if (!rawValue && !field.default) return true;
    if (rawValue === '自定义') {
      return !String(item.values[`__custom_${field.key}`] || '').trim();
    }
    return false;
  });
  return missingField?.label || '';
};

export function validateActiveSmartGenerationSelection(requireSelection = true): SmartGenerationSelectionValidation {
  const activeScheme = getActiveSmartScheme();
  if (!activeScheme) return { ok: false };
  const selectedItems = getSelectedSmartItems(activeScheme.items);
  if (selectedItems.length === 0) return requireSelection ? { ok: false } : { ok: true };
  for (const item of selectedItems) {
    const missingLabel = getMissingRequiredFieldLabel(item);
    if (missingLabel) return { ok: false, missingLabel: `${item.title}：${missingLabel}` };
  }
  return { ok: true };
}

const resolvePromptMode = (item: SmartSchemeItem): SmartPromptMode => {
  if (item.type === 'white') return 'fixed';
  if (item.type === 'main') return 'ai_composed';
  if (item.type === 'detail') return 'ai_composed';
  if (item.type === 'poster') return 'ai_composed';
  return item.promptMode;
};

const itemUsesPersonReferenceImage = (item: SmartSchemeItem) =>
  item.values.personSetting === PERSON_REFERENCE_IMAGE_OPTION
  && Boolean(item.personReferenceImagePath || item.personReferenceImageSrc);

const itemUsesBackgroundReferenceImage = (item: SmartSchemeItem) =>
  Boolean(item.backgroundReferenceImagePath || item.backgroundReferenceImageSrc)
  && (
    item.values.sceneMood === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.backgroundReference === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.backgroundStyle === BACKGROUND_REFERENCE_IMAGE_OPTION
    || item.values.visualSceneStyle === BACKGROUND_REFERENCE_IMAGE_OPTION
  );

const getTemplateReferenceImages = (item: SmartSchemeItem): SmartTemplateReferenceImage[] => {
  const images: SmartTemplateReferenceImage[] = [];
  if (itemUsesPersonReferenceImage(item)) {
    images.push({
      role: 'personReference',
      imageSrc: item.personReferenceImageSrc,
      imagePath: item.personReferenceImagePath,
      fileName: item.personReferenceImageName || `${item.id}-person-reference.jpg`,
      usage: item.personReferenceUsage || '',
    });
  }
  if (itemUsesBackgroundReferenceImage(item)) {
    images.push({
      role: 'backgroundReference',
      imageSrc: item.backgroundReferenceImageSrc,
      imagePath: item.backgroundReferenceImagePath,
      fileName: item.backgroundReferenceImageName || `${item.id}-background-reference.jpg`,
      usage: item.backgroundReferenceUsage || '',
    });
  }
  return images;
};

const renderRequestPrompt = (
  item: SmartSchemeItem,
  userPrompt: string,
  options: SmartGenerationRunOptions = {},
  detailSectionKey?: string,
) => {
  const promptMode = resolvePromptMode(item);
  const hasReferenceImages = Boolean(options.hasReferenceImages) || getTemplateReferenceImages(item).length > 0;
  if (promptMode === 'fixed') {
    return item.type === 'white'
      ? renderSmartBuiltinPrompt({ ...item, promptMode: 'fixed' }, userPrompt)
      : renderSmartGenericFixedPrompt({ ...item, promptMode: 'fixed' }, userPrompt);
  }

  if (item.type === 'detail') {
    return renderSmartDetailComposerPrompt(
      { ...item, promptMode: 'ai_composed' },
      userPrompt,
      detailSectionKey || parseSmartDetailSections(item.values.detailSections)[0],
      hasReferenceImages,
    );
  }

  if (item.type === 'poster') {
    return renderSmartPosterComposerPrompt(
      { ...item, promptMode: 'ai_composed' },
      userPrompt,
      hasReferenceImages,
    );
  }

  return item.type === 'main'
    ? renderSmartMainComposerPrompt(
        { ...item, promptMode: 'ai_composed' },
        userPrompt,
        hasReferenceImages,
      )
    : renderSmartGenericComposerPrompt({ ...item, promptMode: 'ai_composed' }, userPrompt);
};

const buildRequestForItem = (
  item: SmartSchemeItem,
  userPrompt: string,
  options: SmartGenerationRunOptions,
  detailSectionKey?: string,
): SmartGenerationRunRequest | null => {
  const promptMode = resolvePromptMode(item);
  const prompt = renderRequestPrompt(item, userPrompt, options, detailSectionKey);
  if (!prompt) return null;
  const detailSection = detailSectionKey ? getSmartDetailSection(detailSectionKey) : undefined;

  return {
    itemId: detailSectionKey ? `${item.id}:${detailSectionKey}` : item.id,
    title: detailSection ? `${item.title}｜${detailSection.shortLabel}` : item.title,
    type: item.type,
    promptRole: promptMode === 'fixed' ? 'final' : 'ai_composer',
    prompt,
    imageModel: item.imageModel,
    textModel: item.textModel,
    aspectRatio: item.aspectRatio,
    resolution: item.resolution,
    detailSectionKey,
    templateReferenceImages: getTemplateReferenceImages(item),
    parameterGuard: item.type === 'main'
      ? renderSmartMainParameterGuard(item, userPrompt, Boolean(options.hasReferenceImages) || getTemplateReferenceImages(item).length > 0)
      : item.type === 'detail' && detailSectionKey
        ? renderSmartDetailParameterGuard(item, userPrompt, detailSectionKey, Boolean(options.hasReferenceImages) || getTemplateReferenceImages(item).length > 0)
        : item.type === 'poster'
          ? renderSmartPosterParameterGuard(item, userPrompt, Boolean(options.hasReferenceImages) || getTemplateReferenceImages(item).length > 0)
          : undefined,
  };
};

export function resolveActiveSmartGenerationRequests(
  userPrompt: string,
  options: SmartGenerationRunOptions = {},
): SmartGenerationRunRequest[] {
  const activeScheme = getActiveSmartScheme();
  if (!activeScheme) return [];

  return getSelectedSmartItems(activeScheme.items)
    .flatMap((item): Array<SmartGenerationRunRequest | null> => {
      if (item.type === 'detail') {
        return parseSmartDetailSections(item.values.detailSections)
          .map(sectionKey => buildRequestForItem(item, userPrompt, options, sectionKey));
      }
      return [buildRequestForItem(item, userPrompt, options)];
    })
    .filter((request): request is SmartGenerationRunRequest => Boolean(request));
}

export function resolveActiveSmartGenerationRequest(
  userPrompt: string,
  options: SmartGenerationRunOptions = {},
): SmartGenerationRunRequest | null {
  return resolveActiveSmartGenerationRequests(userPrompt, options)[0] || null;
}
