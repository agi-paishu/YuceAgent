import { whiteBgMainTemplate } from './white-bg-main';
import { threeDWhiteBgTemplate } from './three-d-white-bg';
import { detailSellingPointTemplate } from './detail-selling-point';
import { detailCloseUpTemplate } from './detail-close-up';
import { detailUseSceneTemplate } from './detail-use-scene';
import { universalDetailPageLongTemplate } from './universal-detail-page-long';
import { brandPosterTemplate } from './brand-poster';
import { editorialBrandPosterTemplate } from './editorial-brand-poster';
import { popArtBeautyCoverTemplate } from './pop-art-beauty-cover';
import { apparelCollageMainTemplate } from './apparel-collage-main';
import { blackGoldFashionCoverTemplate } from './black-gold-fashion-cover';
import { travelMountainPortraitMainTemplate } from './travel-mountain-portrait-main';
import { sellingPointHeroTemplate } from './selling-point-hero';
import { sportFashionDynamicMainTemplate } from './sport-fashion-dynamic-main';
import { genZSummerCollagePosterTemplate } from './gen-z-summer-collage-poster';
import { genZProductVerticalPosterTemplate } from './gen-z-product-vertical-poster';
import { brandConceptKvPosterTemplate } from './brand-concept-kv-poster';
import { fashionEditorialSeatedDetailTemplate } from './fashion-editorial-seated-detail';
import { luxuryCommercialProductMainTemplate } from './luxury-commercial-product-main';
import { summerFreshProductFashionMainTemplate } from './summer-fresh-product-fashion-main';
import type { FixedTemplateDefinition } from './types';

export type {
  FixedTemplateDefinition,
  FixedTemplateField,
  FixedTemplateProductCategory,
  FixedTemplatePurpose,
  FixedTemplateThumbnail,
} from './types';
export { isFixedTemplateFieldVisible } from './types';

const IMAGE_TEXT_LANGUAGE_FIELD = {
  key: 'imageTextLanguage',
  label: '图片文字语言',
  type: 'select' as const,
  default: '中文',
  options: ['中文', '英文', '中英双语', '日文', '韩文', '自定义'],
};

const withImageTextLanguage = (template: FixedTemplateDefinition): FixedTemplateDefinition => ({
  ...template,
  fields: template.fields.some(field => field.key === IMAGE_TEXT_LANGUAGE_FIELD.key)
    ? template.fields
    : [...template.fields, IMAGE_TEXT_LANGUAGE_FIELD],
});

export const FIXED_TEMPLATES: FixedTemplateDefinition[] = [
  whiteBgMainTemplate,
  threeDWhiteBgTemplate,
  detailSellingPointTemplate,
  detailCloseUpTemplate,
  detailUseSceneTemplate,
  universalDetailPageLongTemplate,
  fashionEditorialSeatedDetailTemplate,
  luxuryCommercialProductMainTemplate,
  summerFreshProductFashionMainTemplate,
  brandPosterTemplate,
  editorialBrandPosterTemplate,
  popArtBeautyCoverTemplate,
  apparelCollageMainTemplate,
  travelMountainPortraitMainTemplate,
  sportFashionDynamicMainTemplate,
  genZSummerCollagePosterTemplate,
  genZProductVerticalPosterTemplate,
  brandConceptKvPosterTemplate,
  blackGoldFashionCoverTemplate,
  sellingPointHeroTemplate,
].map(withImageTextLanguage);

export type FixedTemplateId = typeof FIXED_TEMPLATES[number]['id'];

export const getFixedTemplate = (id: string | null | undefined) =>
  FIXED_TEMPLATES.find(template => template.id === id) || null;
