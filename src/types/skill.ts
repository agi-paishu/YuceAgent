// Skill type definitions

/** A single variable that the user fills in before generation */
export interface SkillVariable {
  key: string;
  label: string;
  description?: string;
  type: 'text' | 'select' | 'number' | 'textarea' | 'multiselect';
  required?: boolean;
  placeholder?: string;
  default?: string | number;
  options?: string[]; // for select / multiselect type
  /** If true, the number of selected options in multiselect determines image count */
  countDriven?: boolean;
}

export interface SectionPromptOverride {
  goldenTemplate?: string;
  enhance?: string;
}

export type SectionPromptOverrideMap = Record<string, SectionPromptOverride>;

export interface DetailStylePrompt {
  name: string;
  prompt: string;
}

/** Complete skill definition (stored as .skill.json) */
export interface Skill {
  id: string;
  name: string;
  version: string;
  author: string;
  icon: string;
  category: string;
  description: string;
  builtin?: boolean; // true = cannot be deleted

  /** Generation parameters. All fields optional - if present, overrides global Settings */
  config: {
    defaultRatio?: string;
    defaultCount?: number;
    model?: string;      // 覆盖全局图片模型（如 "dall-e-3"）
    imageModel?: string; // 覆盖全局图片模型（兼容新配置字段）
    textModel?: string;  // 覆盖全局文字模型（如 "gpt-4o"）
    endpoint?: string;   // 覆盖全局 API 地址
    apiKey?: string;     // 覆盖全局 API Key
  };

  /** Prompt configuration */
  prompts: {
    /** System prompt sent to text model for prompt enhancement */
    system: string;
    /** Template appended to user's prompt, supports {{variable}} interpolation */
    enhance: string;
    /** Negative prompts / things to avoid */
    negative?: string;
  };

  /** User-configurable variables */
  variables: SkillVariable[];

  /** Optional per-section prompt overrides for detail-page-section skill */
  sectionPromptOverrides?: SectionPromptOverrideMap;

  /** Optional detail page style prompt definitions for detail-page-section skill */
  detailStylePrompts?: DetailStylePrompt[];
}

/** Runtime state: selected skill + filled variable values */
export interface SkillState {
  activeSkillId: string | null;
  variableValues: Record<string, string | number>;
}
