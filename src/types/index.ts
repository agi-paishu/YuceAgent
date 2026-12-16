// Shared application types.

export interface ImageItem {
  id: string;
  url: string;
  file: File;
  tempFilePath?: string;
  relativePath?: string;
  referenceRole?: ReferenceImageRole;
  processingStatus?: 'processing' | 'ready' | 'failed';
  processingError?: string;
}

export type ReferenceImageRole = 'generalReference' | 'personReference' | 'backgroundReference';

export interface BatchProductStyle {
  id: string;
  styleName: string;
  folderPath: string;
  imageCount: number;
  imagePaths: string[];
  referenceImageCount?: number;
  referenceImagePaths?: string[];
  parameterText?: string;
  parameterFilePath?: string;
  hasParameterFile?: boolean;
  hasReferenceFolder?: boolean;
}

/** API config: text, image and video providers own independent connections. */
export interface ApiConfig {
  endpoint: string;
  apiKey: string;
  textModel: string;
  imageEndpoint: string;
  imageApiKey: string;
  imageModel: string;
  videoEndpoint: string;
  videoApiKey: string;
  videoModel: string;
  videoMaterialEndpoint: string;
  videoMaterialApiKey: string;
  videoMaterialModel: string;
  agentModel: string;
}

export type GenerateType = 100 | 200 | 300;
export type UploadMode = 'single' | 'batch';
export type LabelMode = 'label' | 'fixed';
export type ThemeId = 'cyberpunk' | 'apple-glass' | 'neo-brutalism' | 'retro-terminal' | 'polar-aurora' | 'event-horizon' | 'deep-abyss' | 'cyber-pulse' | 'mech-dawn' | 'biosphere' | 'quantum-void' | 'molten-core' | 'android-white' | 'electrolyte-pulse';
export type ImageQuality = 'low' | 'medium' | 'high';
export type ImageOutputFormat = 'png' | 'jpeg';
export type GenerationMode = 'single' | 'concurrent' | 'inline';

export interface GeneratedPreviewItem {
  previewUrl: string;
  fullUrl?: string;
  fullFilePath?: string;
}

export interface PreviewTaskItem {
  id: string;
  batchId: string;
  itemId: string;
  label: string;
  status: 'running' | 'canceled' | 'failed';
  phaseLabel?: string;
  failureCode?: string;
  canRetry?: boolean;
}

export interface TaskStats {
  total: number;
  completed: number;
  pending: number;
  queued: number;
  waiting?: number;
  failed: number;
}

/** Per-section configuration for detail page image generation */
export interface SectionConfig {
  /** Section English name — used in prompt */
  nameEn: string;
  /** Section-specific enhance suffix */
  enhance: string;
  /** Section-specific negative prompt */
  negative: string;
  /** Applicable product categories (for UI smart-ordering) */
  categories: ('tech' | 'fashion' | 'food' | 'beauty' | 'home' | 'all')[];
  /** Golden template — 200+ word near-complete prompt with [PLACEHOLDERS] */
  goldenTemplate: string;
}
