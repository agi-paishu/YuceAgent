export type FixedTemplateFieldType = 'text' | 'textarea' | 'select';
export type FixedTemplatePurpose = 'main' | 'ad' | 'poster' | 'detail' | 'set' | 'other';
export type FixedTemplateProductCategory = 'general' | 'apparel' | 'shoes';
export type FixedTemplateThumbnailTone = 'light' | 'blue' | 'warm' | 'green' | 'purple' | 'dark';
export type FixedTemplateThumbnailLayout = 'product' | 'poster' | 'detail' | 'grid';

export interface FixedTemplateField {
  key: string;
  label: string;
  type: FixedTemplateFieldType;
  required?: boolean;
  placeholder?: string;
  options?: string[];
  default?: string;
  enableToggle?: boolean;
  visibleWhen?: {
    field: string;
    equals?: string | string[];
    notEquals?: string | string[];
  };
}

export interface FixedTemplateThumbnail {
  title: string;
  subtitle: string;
  tone: FixedTemplateThumbnailTone;
  layout: FixedTemplateThumbnailLayout;
  imageSrc?: string;
  previewImageSrc?: string;
}

export interface FixedTemplateDefinition {
  id: string;
  mode: string;
  name: string;
  icon: string;
  category: string;
  purpose?: FixedTemplatePurpose;
  productCategory?: FixedTemplateProductCategory | FixedTemplateProductCategory[];
  thumbnail?: FixedTemplateThumbnail;
  description: string;
  supportsSmartExtract?: boolean;
  fields: FixedTemplateField[];
}

const toArray = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value : value ? [value] : [];

export function isFixedTemplateFieldVisible(
  field: FixedTemplateField,
  values: Record<string, string>,
  fields: FixedTemplateField[] = [],
) {
  const condition = field.visibleWhen;
  if (!condition) return true;
  const controller = fields.find(item => item.key === condition.field);
  const currentValue = values[condition.field] || controller?.default || '';
  const equals = toArray(condition.equals);
  const notEquals = toArray(condition.notEquals);
  if (equals.length > 0 && !equals.includes(currentValue)) return false;
  if (notEquals.length > 0 && notEquals.includes(currentValue)) return false;
  return true;
}
