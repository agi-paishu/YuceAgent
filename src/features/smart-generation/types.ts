import type { FixedTemplateDefinition } from '../../data/fixed-templates';
import type { CustomTemplateDefinition } from '../../components/skills/custom-template-model';

export type SmartTemplateType = 'main' | 'white' | 'poster' | 'detail' | 'custom';
export type SmartTemplateSource = 'preset' | 'custom';
export type SmartPromptMode = 'ai_composed' | 'fixed';

export interface SmartTemplatePreset {
  id: string;
  type: SmartTemplateType;
  source: SmartTemplateSource;
  templateId: string;
  name: string;
  description: string;
  icon: string;
  defaultPromptMode: SmartPromptMode;
  defaultAspectRatio: string;
  defaultResolution: string;
  builtinPrompt?: string;
  fixedTemplate?: FixedTemplateDefinition;
  customTemplate?: CustomTemplateDefinition;
}

export interface SmartSchemeItem {
  id: string;
  type: SmartTemplateType;
  source: SmartTemplateSource;
  templateId: string;
  title: string;
  enabled: boolean;
  promptMode: SmartPromptMode;
  textModel: string;
  imageModel: string;
  aspectRatio: string;
  resolution: string;
  count: number;
  builtinPrompt?: string;
  values: Record<string, string>;
  personReferenceImagePath?: string;
  personReferenceImageSrc?: string;
  personReferenceImageName?: string;
  personReferenceUsage?: string;
  backgroundReferenceImagePath?: string;
  backgroundReferenceImageSrc?: string;
  backgroundReferenceImageName?: string;
  backgroundReferenceUsage?: string;
}

export interface SmartGenerationScheme {
  id: string;
  name: string;
  items: SmartSchemeItem[];
  updatedAt: string;
}
