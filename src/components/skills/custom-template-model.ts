export const DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID = 'default';

export interface CustomTemplateCategory {
  id: string;
  name: string;
  builtin?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CustomTemplateVisualParams {
  personPresence: string;
  gender: string;
  nationality: string;
  hairColor: string;
  skinTone: string;
  ageRange: string;
  expression: string;
  pose: string;
  shotType: string;
  productImageUsage: string;
  productName: string;
  backgroundMode: string;
  backgroundDescription: string;
  backgroundReferenceMode: string;
  backgroundImageAction: string;
  backgroundReferenceDetails: string;
  backgroundReferenceForbiddenDetails: string;
  composition: string;
  textPolicy: string;
  textTypes: string;
  textStyle: string;
  personReferenceMode: string;
  personReferenceDetails: string;
  personReferenceForbiddenDetails: string;
}

export interface CustomTemplateDefinition {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  categoryName?: string;
  purpose?: string;
  productCategory?: string | string[];
  fieldsText: string;
  visualParams?: CustomTemplateVisualParams;
  visualCustomValues?: Record<string, string>;
  personReferenceImageSrc?: string;
  backgroundReferenceImageSrc?: string;
  productionPromptOverride?: string;
  promptTemplate: string;
  negativePrompt: string;
  thumbnailSrc?: string;
  previewImageSrc?: string;
  source: 'user' | 'imported';
  createdAt: string;
  updatedAt: string;
}

const nowIso = () => new Date().toISOString();

export const createCustomTemplateVisualParamsDraft = (): CustomTemplateVisualParams => ({
  personPresence: 'yes',
  gender: 'smart',
  nationality: 'smart',
  hairColor: 'smart',
  skinTone: 'smart',
  ageRange: 'smart',
  expression: 'smart',
  pose: 'smart',
  shotType: 'smart',
  productImageUsage: 'productWhiteBg',
  productName: '',
  backgroundMode: 'describeBackground',
  backgroundDescription: '',
  backgroundReferenceMode: 'fullBackgroundReference',
  backgroundImageAction: 'useImageAsBackground',
  backgroundReferenceDetails: '',
  backgroundReferenceForbiddenDetails: '',
  composition: 'mainImage',
  textPolicy: 'noText',
  textTypes: '',
  textStyle: 'normalTypography',
  personReferenceMode: 'fullPersonReference',
  personReferenceDetails: '',
  personReferenceForbiddenDetails: '',
});

export const createCustomTemplateDraft = (): CustomTemplateDefinition => {
  const timestamp = Date.now();
  const createdAt = nowIso();
  return {
    id: `custom_${timestamp}`,
    name: '',
    description: '',
    categoryId: DEFAULT_CUSTOM_TEMPLATE_CATEGORY_ID,
    fieldsText: '',
    visualParams: createCustomTemplateVisualParamsDraft(),
    visualCustomValues: {},
    personReferenceImageSrc: undefined,
    backgroundReferenceImageSrc: undefined,
    productionPromptOverride: '',
    promptTemplate: '',
    negativePrompt: '',
    source: 'user',
    createdAt,
    updatedAt: createdAt,
  };
};

export const getCustomTemplateVisualParams = (template: CustomTemplateDefinition): CustomTemplateVisualParams => ({
  ...createCustomTemplateVisualParamsDraft(),
  ...(template.visualParams || {}),
});

export const customTemplateUsesPersonReferenceImage = (template: CustomTemplateDefinition) =>
  getCustomTemplateVisualParams(template).personPresence === 'personReference'
  && Boolean(template.personReferenceImageSrc);

export const customTemplateUsesBackgroundReferenceImage = (template: CustomTemplateDefinition) =>
  getCustomTemplateVisualParams(template).backgroundMode === 'imageBackground'
  && Boolean(template.backgroundReferenceImageSrc);
