import {
  createCustomTemplateVisualParamsDraft,
  type CustomTemplateVisualParams,
} from '../custom-template-model';

export type TranslateFn = (key: string, values?: Record<string, string | number | boolean | null | undefined>) => string;
export type VisualParamKey = keyof CustomTemplateVisualParams;
export type VisualOption = { value: string; labelKey: string };
export type VisualFieldConfig = {
  key: VisualParamKey;
  options: readonly VisualOption[];
};

const VISUAL_PARAM_KEYS: VisualParamKey[] = [
  'personPresence',
  'gender',
  'nationality',
  'hairColor',
  'skinTone',
  'ageRange',
  'expression',
  'pose',
  'shotType',
  'productImageUsage',
  'productName',
  'backgroundMode',
  'backgroundDescription',
  'backgroundReferenceMode',
  'backgroundImageAction',
  'backgroundReferenceDetails',
  'backgroundReferenceForbiddenDetails',
  'composition',
  'textPolicy',
  'textTypes',
  'textStyle',
  'personReferenceMode',
  'personReferenceDetails',
  'personReferenceForbiddenDetails',
];

const visualOption = (value: string): VisualOption => ({
  value,
  labelKey: `skills.customTemplate.visual.options.${value}`,
});

const visualOptions = (values: string[]) => [...values, 'custom'].map(visualOption);

const PRODUCT_IMAGE_USAGE_VALUES = ['productWhiteBg', 'productSceneBg'] as const;
const COMPOSITION_VALUES = ['mainImage', 'detailPage', 'posterImage'] as const;
export const TEXT_TYPE_OPTIONS = [
  'productDescription',
  'productParameters',
  'posterText',
  'brandText',
  'sellingPoints',
  'detailText',
  'pricePromotion',
  'custom',
] as const;
const TEXT_STYLE_VALUES = [
  'normalTypography',
  'bigTextPoster',
  'artText',
  'threeDText',
  'magazineCoverText',
  'minimalSmallText',
  'handwrittenText',
  'neonText',
] as const;

export const VISUAL_OPTIONS = {
  personPresence: ['yes', 'no', 'personReference'].map(visualOption),
  gender: visualOptions(['smart', 'male', 'female']),
  nationality: visualOptions(['smart', 'chinese', 'korean', 'japanese', 'western', 'southeastAsian', 'mixed']),
  hairColor: visualOptions(['smart', 'blackHair', 'brownHair', 'blondeHair', 'silverHair', 'colorfulHair']),
  skinTone: visualOptions(['smart', 'fairSkin', 'naturalSkin', 'wheatSkin', 'deepSkin']),
  ageRange: visualOptions(['smart', 'youngAdult', 'matureAdult', 'senior']),
  expression: visualOptions(['smart', 'calm', 'confident', 'smiling', 'premium']),
  pose: visualOptions(['smart', 'standing', 'sitting', 'walking', 'leaning', 'productUse']),
  shotType: visualOptions(['smart', 'fullBody', 'halfBody', 'closeUp', 'hands', 'feet', 'detailCloseUp', 'collage']),
  productImageUsage: PRODUCT_IMAGE_USAGE_VALUES.map(visualOption),
  backgroundMode: ['describeBackground', 'imageBackground'].map(visualOption),
  backgroundReferenceMode: ['fullBackgroundReference', 'detailBackgroundReference'].map(visualOption),
  backgroundImageAction: ['useImageAsBackground', 'analyzeImageBackground'].map(visualOption),
  composition: COMPOSITION_VALUES.map(visualOption),
  textPolicy: ['noText', 'withText'].map(visualOption),
  textStyle: visualOptions([...TEXT_STYLE_VALUES]),
  personReferenceMode: ['fullPersonReference', 'detailPersonReference'].map(visualOption),
} as const;

export const PERSON_REFERENCE_DETAIL_OPTIONS = [
  'pose',
  'bodyProportion',
  'faceShape',
  'facialFeatures',
  'expression',
  'hairstyle',
  'hairColor',
  'makeup',
  'skinTone',
  'clothing',
  'clothingColor',
  'fabricTexture',
  'gesture',
  'cameraAngle',
] as const;

export const BACKGROUND_REFERENCE_DETAIL_OPTIONS = [
  'spaceLayout',
  'architecturalStyle',
  'colorPalette',
  'lighting',
  'depthPerspective',
  'environmentMood',
  'foregroundBackground',
  'props',
  'naturalElements',
] as const;

export const VISUAL_LABEL_KEYS: Record<VisualParamKey, string> = {
  personPresence: 'skills.customTemplate.visual.labels.personPresence',
  gender: 'skills.customTemplate.visual.labels.gender',
  nationality: 'skills.customTemplate.visual.labels.nationality',
  hairColor: 'skills.customTemplate.visual.labels.hairColor',
  skinTone: 'skills.customTemplate.visual.labels.skinTone',
  ageRange: 'skills.customTemplate.visual.labels.ageRange',
  expression: 'skills.customTemplate.visual.labels.expression',
  pose: 'skills.customTemplate.visual.labels.pose',
  shotType: 'skills.customTemplate.visual.labels.shotType',
  productImageUsage: 'skills.customTemplate.visual.labels.productImageUsage',
  productName: 'skills.customTemplate.visual.labels.productName',
  backgroundMode: 'skills.customTemplate.visual.labels.backgroundMode',
  backgroundDescription: 'skills.customTemplate.visual.labels.backgroundDescription',
  backgroundReferenceMode: 'skills.customTemplate.visual.labels.backgroundReferenceMode',
  backgroundImageAction: 'skills.customTemplate.visual.labels.backgroundImageAction',
  backgroundReferenceDetails: 'skills.customTemplate.visual.labels.backgroundReferenceDetails',
  backgroundReferenceForbiddenDetails: 'skills.customTemplate.visual.labels.backgroundReferenceForbiddenDetails',
  composition: 'skills.customTemplate.visual.labels.composition',
  textPolicy: 'skills.customTemplate.visual.labels.textPolicy',
  textTypes: 'skills.customTemplate.visual.labels.textTypes',
  textStyle: 'skills.customTemplate.visual.labels.textStyle',
  personReferenceMode: 'skills.customTemplate.visual.labels.personReferenceMode',
  personReferenceDetails: 'skills.customTemplate.visual.labels.personReferenceDetails',
  personReferenceForbiddenDetails: 'skills.customTemplate.visual.labels.personReferenceForbiddenDetails',
};

export const PERSON_VISUAL_FIELDS: VisualFieldConfig[] = [
  { key: 'gender', options: VISUAL_OPTIONS.gender },
  { key: 'nationality', options: VISUAL_OPTIONS.nationality },
  { key: 'hairColor', options: VISUAL_OPTIONS.hairColor },
  { key: 'skinTone', options: VISUAL_OPTIONS.skinTone },
  { key: 'ageRange', options: VISUAL_OPTIONS.ageRange },
  { key: 'expression', options: VISUAL_OPTIONS.expression },
  { key: 'pose', options: VISUAL_OPTIONS.pose },
  { key: 'shotType', options: VISUAL_OPTIONS.shotType },
];

export const PRODUCT_VISUAL_FIELDS: VisualFieldConfig[] = [
  { key: 'productImageUsage', options: VISUAL_OPTIONS.productImageUsage },
];

const VISUAL_OUTPUT_FIELDS = [
  { key: 'personPresence', personScoped: false },
  { key: 'gender', personScoped: true },
  { key: 'nationality', personScoped: true },
  { key: 'hairColor', personScoped: true },
  { key: 'skinTone', personScoped: true },
  { key: 'ageRange', personScoped: true },
  { key: 'expression', personScoped: true },
  { key: 'pose', personScoped: true },
  { key: 'shotType', personScoped: true },
  { key: 'productImageUsage', personScoped: false },
  { key: 'productName', personScoped: false },
  { key: 'backgroundMode', personScoped: false },
  { key: 'backgroundDescription', personScoped: false },
  { key: 'backgroundReferenceMode', personScoped: false },
  { key: 'backgroundImageAction', personScoped: false },
  { key: 'backgroundReferenceDetails', personScoped: false },
  { key: 'backgroundReferenceForbiddenDetails', personScoped: false },
  { key: 'composition', personScoped: false },
  { key: 'textPolicy', personScoped: false },
  { key: 'textTypes', personScoped: false },
  { key: 'personReferenceMode', personScoped: false },
  { key: 'personReferenceDetails', personScoped: false },
  { key: 'personReferenceForbiddenDetails', personScoped: false },
] satisfies Array<{ key: VisualParamKey; personScoped: boolean }>;

export function normalizeCompositionValue(value: string) {
  if (COMPOSITION_VALUES.includes(value as typeof COMPOSITION_VALUES[number])) return value;
  if (value === 'detailLayout') return 'detailPage';
  if (value === 'posterLayout' || value === 'magazineGrid') return 'posterImage';
  return 'mainImage';
}

export function getDefaultTextTypesForComposition(composition: string) {
  if (composition === 'detailPage') return 'productDescription,productParameters,sellingPoints,detailText';
  if (composition === 'posterImage') return 'posterText,brandText,sellingPoints';
  return 'productDescription';
}

export function normalizeTextPolicyValue(value: string) {
  return value === 'withText' || value === 'smartText' || value === 'productLabel' || value === 'titleText' || value === 'custom'
    ? 'withText'
    : 'noText';
}

function normalizeLegacyTextTypes(value: string, legacyTextPolicy = '') {
  const normalizedTypes = parseReferenceDetails(value).filter(type => TEXT_TYPE_OPTIONS.includes(type as typeof TEXT_TYPE_OPTIONS[number]));
  if (normalizedTypes.length > 0) return normalizedTypes.join(',');
  if (legacyTextPolicy === 'productLabel') return 'productDescription';
  if (legacyTextPolicy === 'smartText' || legacyTextPolicy === 'titleText') return 'posterText';
  if (legacyTextPolicy === 'custom') return 'custom';
  return '';
}

export function normalizeVisualParams(input?: Partial<CustomTemplateVisualParams> | null): CustomTemplateVisualParams {
  const defaults = createCustomTemplateVisualParamsDraft();
  const normalized = { ...defaults };
  const source = input && typeof input === 'object' ? input : null;
  VISUAL_PARAM_KEYS.forEach(key => {
    const value = source?.[key];
    if (typeof value === 'string') {
      if (key === 'personPresence') {
        normalized[key] = value === 'smart' ? 'yes' : value;
        return;
      }
      if (key === 'productImageUsage') {
        normalized[key] = value === 'productSceneBg' || value === 'sceneReference' ? 'productSceneBg' : 'productWhiteBg';
        return;
      }
      if (key === 'composition') {
        normalized[key] = normalizeCompositionValue(value);
        return;
      }
      if (key === 'textPolicy') {
        normalized[key] = normalizeTextPolicyValue(value);
        return;
      }
      if (key === 'textTypes') {
        normalized[key] = normalizeLegacyTextTypes(value, typeof source?.textPolicy === 'string' ? source.textPolicy : '');
        return;
      }
      normalized[key] = value;
    }
  });
  return normalized;
}

export function normalizeVisualCustomValues(input?: Record<string, unknown> | null) {
  const source = input && typeof input === 'object' ? input : {};
  const result = Object.entries(source).reduce<Record<string, string>>((nextResult, [key, value]) => {
    if (typeof value === 'string') {
      nextResult[key] = value;
    }
    return nextResult;
  }, {});
  return VISUAL_PARAM_KEYS.reduce<Record<string, string>>((nextResult, key) => {
    if (typeof nextResult[key] !== 'string') {
      nextResult[key] = '';
    }
    return nextResult;
  }, result);
}

export function getVisualOptionLabel(t: TranslateFn, value: string) {
  return t(`skills.customTemplate.visual.options.${value}`);
}

export function parseReferenceDetails(value: string) {
  return value
    .split(',')
    .map(item => item.trim())
    .filter(Boolean);
}

export const getTextTypeContentKey = (textType: string) => `textTypeContent.${textType}`;
export const getTextTypeStyleKey = (textType: string) => `textTypeStyle.${textType}`;
export const getTextTypeCustomStyleKey = (textType: string) => `textTypeCustomStyle.${textType}`;

function formatReferenceDetails(value: string, t: TranslateFn, detailRoot: string, allowedOptions?: readonly string[]) {
  const allowed = allowedOptions ? new Set<string>(allowedOptions) : null;
  const details = parseReferenceDetails(value).filter(detail => !allowed || allowed.has(detail));
  if (details.length === 0) return getVisualOptionLabel(t, 'smart');
  return details
    .map(detail => t(`${detailRoot}.${detail}`))
    .join('、');
}

function formatTextTypes(
  value: string,
  t: TranslateFn,
  customValues: Record<string, string>,
  fallbackTextStyle = 'normalTypography',
) {
  const types = parseReferenceDetails(value).filter(type => TEXT_TYPE_OPTIONS.includes(type as typeof TEXT_TYPE_OPTIONS[number]));
  if (types.length === 0) return '';
  return types
    .map(type => {
      const textTypeLabel = t(`skills.customTemplate.visual.textTypes.${type}`);
      const content = customValues[getTextTypeContentKey(type)]?.trim() || t('skills.customTemplate.visual.textTypeAutoContent');
      const styleValue = customValues[getTextTypeStyleKey(type)]?.trim() || fallbackTextStyle;
      const styleLabel = styleValue === 'custom'
        ? customValues[getTextTypeCustomStyleKey(type)]?.trim() || getVisualOptionLabel(t, 'custom')
        : getVisualOptionLabel(t, styleValue);
      return `${textTypeLabel}（${t('skills.customTemplate.visual.textContentLabel')}：${content}；${t('skills.customTemplate.visual.textStyleLabel')}：${styleLabel}）`;
    })
    .join('、');
}

export function buildVisualParamsText(
  params: CustomTemplateVisualParams,
  customValues: Record<string, string>,
  personReferenceImageSrc: string | undefined,
  backgroundReferenceImageSrc: string | undefined,
  t: TranslateFn,
) {
  const normalizedParams = normalizeVisualParams(params);
  const normalizedCustomValues = normalizeVisualCustomValues(customValues);
  return VISUAL_OUTPUT_FIELDS
    .map(({ key, personScoped }) => {
      if (personScoped && (normalizedParams.personPresence === 'no' || normalizedParams.personPresence === 'personReference')) {
        return '';
      }
      if (key === 'personReferenceMode' && normalizedParams.personPresence !== 'personReference') return '';
      if (key === 'personReferenceDetails' || key === 'personReferenceForbiddenDetails') {
        if (normalizedParams.personPresence !== 'personReference') return '';
        if (normalizedParams.personReferenceMode !== 'detailPersonReference') return '';
      }
      if (key === 'backgroundReferenceMode' && normalizedParams.backgroundMode !== 'imageBackground') return '';
      if (key === 'backgroundImageAction') {
        if (normalizedParams.backgroundMode !== 'imageBackground') return '';
        if (normalizedParams.backgroundReferenceMode !== 'fullBackgroundReference') return '';
      }
      if (key === 'backgroundReferenceDetails' || key === 'backgroundReferenceForbiddenDetails') {
        if (normalizedParams.backgroundMode !== 'imageBackground') return '';
        if (normalizedParams.backgroundReferenceMode !== 'detailBackgroundReference') return '';
      }
      if (key === 'textTypes' && normalizedParams.textPolicy !== 'withText') return '';
      if (key === 'backgroundDescription') {
        const isDescribedBackground = normalizedParams.backgroundMode === 'describeBackground';
        const isAnalyzedBackground = normalizedParams.backgroundMode === 'imageBackground'
          && normalizedParams.backgroundReferenceMode === 'fullBackgroundReference'
          && normalizedParams.backgroundImageAction === 'analyzeImageBackground';
        if (!isDescribedBackground && !isAnalyzedBackground) return '';
      }
      const value = normalizedParams[key]?.trim();
      if (!value) return '';
      const displayValue = key === 'textTypes'
          ? formatTextTypes(value, t, normalizedCustomValues, normalizedParams.textStyle)
        : key === 'personReferenceDetails' || key === 'personReferenceForbiddenDetails'
          ? formatReferenceDetails(value, t, 'skills.customTemplate.visual.personReferenceDetails')
        : key === 'backgroundReferenceDetails' || key === 'backgroundReferenceForbiddenDetails'
            ? formatReferenceDetails(value, t, 'skills.customTemplate.visual.backgroundReferenceDetails', BACKGROUND_REFERENCE_DETAIL_OPTIONS)
            : key === 'backgroundDescription' || key === 'productName'
              ? value
              : value === 'custom'
                ? normalizedCustomValues[key].trim() || getVisualOptionLabel(t, value)
                : getVisualOptionLabel(t, value);
      return `${t(VISUAL_LABEL_KEYS[key])}: ${displayValue}`;
    })
    .filter(Boolean)
    .flatMap((line) => {
      const injectedLines = [line];
      if (line.startsWith(`${t(VISUAL_LABEL_KEYS.personPresence)}:`) && normalizedParams.personPresence === 'personReference') {
        injectedLines.push(`${t('skills.customTemplate.visual.labels.personReferenceImage')}: ${personReferenceImageSrc ? t('skills.customTemplate.visual.personReference.imageUploaded') : t('skills.customTemplate.visual.personReference.imageMissing')}`);
      }
      if (line.startsWith(`${t(VISUAL_LABEL_KEYS.backgroundMode)}:`) && normalizedParams.backgroundMode === 'imageBackground') {
        injectedLines.push(`${t('skills.customTemplate.visual.labels.backgroundReferenceImage')}: ${backgroundReferenceImageSrc ? t('skills.customTemplate.visual.backgroundReference.imageUploaded') : t('skills.customTemplate.visual.backgroundReference.imageMissing')}`);
      }
      return injectedLines;
    })
    .join('\n');
}
