// Skill Manager: handles skill storage, import, and variable interpolation

import type { DetailStylePrompt, Skill, SkillVariable } from '../types/skill';
import { BUILTIN_SKILLS, DEFAULT_DETAIL_STYLE_PROMPTS } from '../data/builtin-skills';

const STORAGE_KEY = 'guanghe_installed_skills';
const POSTER_TEMPLATE_VARIABLES = [
  { key: 'productName', token: '{{productName}}', label: '产品名称' },
  { key: 'brandName', token: '{{brandName}}', label: '品牌名称' },
  { key: 'headline', token: '{{headline}}', label: '主标题' },
  { key: 'subheadline', token: '{{subheadline}}', label: '副标题' },
  { key: 'focusPoint', token: '{{focusPoint}}', label: '核心卖点' },
  { key: 'priceInfo', token: '{{priceInfo}}', label: '价格 / 优惠信息' },
  { key: 'ctaText', token: '{{ctaText}}', label: '行动按钮文案' },
  { key: 'posterType', token: '{{posterType}}', label: '海报类型' },
  { key: 'posterStyle', token: '{{posterStyle}}', label: '海报风格' },
  { key: 'layoutType', token: '{{layoutType}}', label: '版式结构' },
  { key: 'languageMode', token: '{{languageMode}}', label: '文字语言' },
] as const;

/** Get all skills (builtin + user-installed) */
export const getAllSkills = (): Skill[] => {
  const userSkills = getUserSkills();
  const userSkillMap = new Map(userSkills.map(skill => [skill.id, skill]));
  const mergedBuiltins = BUILTIN_SKILLS.map(skill => {
    const override = userSkillMap.get(skill.id);
    return override
      ? {
          ...skill,
          ...override,
          builtin: true,
        }
      : skill;
  });
  const userOnlySkills = userSkills.filter(skill => !BUILTIN_SKILLS.some(builtin => builtin.id === skill.id));
  return [...mergedBuiltins, ...userOnlySkills];
};

/** Get user-installed skills from localStorage */
export const getUserSkills = (): Skill[] => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
};

/** Save user skills to localStorage */
const saveUserSkills = (skills: Skill[]) => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(skills));
};

/** Normalize legacy/partial skill shapes to current schema */
const normalizeDetailStylePrompts = (stylePrompts?: DetailStylePrompt[]): DetailStylePrompt[] => {
  const source = Array.isArray(stylePrompts) && stylePrompts.length > 0
    ? stylePrompts
    : DEFAULT_DETAIL_STYLE_PROMPTS;

  return source
    .filter(style => style && typeof style.name === 'string' && typeof style.prompt === 'string')
    .map(style => ({
      name: style.name.trim(),
      prompt: style.prompt.trim(),
    }))
    .filter(style => style.name && style.prompt);
};

const syncDetailStyleVariable = (variables: SkillVariable[], stylePrompts: DetailStylePrompt[]): SkillVariable[] =>
  variables.map(variable => variable.key === 'detailStyle'
    ? {
        ...variable,
        options: ['🤖 智能风格', ...stylePrompts.map(style => style.name)],
      }
    : variable);

export const normalizeSkill = (skill: Skill): Skill => {
  const isBuiltinSkill = BUILTIN_SKILLS.some(builtin => builtin.id === skill.id);
  const baseSkill: Skill = {
    ...skill,
    builtin: isBuiltinSkill ? true : Boolean(skill.builtin),
    prompts: {
      system: skill.prompts?.system || '',
      enhance: skill.prompts?.enhance || '',
      negative: skill.prompts?.negative,
    },
    sectionPromptOverrides: skill.sectionPromptOverrides,
  };

  if (baseSkill.id !== 'detail-page-section') {
    return baseSkill;
  }

  const detailStylePrompts = normalizeDetailStylePrompts(skill.detailStylePrompts);
  return {
    ...baseSkill,
    detailStylePrompts,
    variables: syncDetailStyleVariable(baseSkill.variables, detailStylePrompts),
  };
};

/** Validate a skill JSON structure */
export const validateSkill = (data: unknown): { valid: boolean; error?: string } => {
  if (!data || typeof data !== 'object') return { valid: false, error: '无效的 JSON 格式' };
  
  const s = data as Record<string, unknown>;
  if (!s.id || typeof s.id !== 'string') return { valid: false, error: '缺少 id 字段' };
  if (!s.name || typeof s.name !== 'string') return { valid: false, error: '缺少 name 字段' };
  if (!s.prompts || typeof s.prompts !== 'object') return { valid: false, error: '缺少 prompts 配置' };
  
  const prompts = s.prompts as Record<string, unknown>;
  if (!prompts.system || typeof prompts.system !== 'string') return { valid: false, error: '缺少 prompts.system 字段' };
  if (prompts.enhance !== undefined && typeof prompts.enhance !== 'string') return { valid: false, error: 'prompts.enhance 必须是字符串' };

  if (s.sectionPromptOverrides !== undefined) {
    if (typeof s.sectionPromptOverrides !== 'object' || s.sectionPromptOverrides === null) {
      return { valid: false, error: 'sectionPromptOverrides 必须是对象' };
    }
  }

  if (s.detailStylePrompts !== undefined) {
    if (!Array.isArray(s.detailStylePrompts)) {
      return { valid: false, error: 'detailStylePrompts 必须是数组' };
    }
    for (const item of s.detailStylePrompts) {
      if (!item || typeof item !== 'object') {
        return { valid: false, error: 'detailStylePrompts 中存在无效项' };
      }
      const style = item as Record<string, unknown>;
      if (!style.name || typeof style.name !== 'string') {
        return { valid: false, error: 'detailStylePrompts.name 必须是字符串' };
      }
      if (!style.prompt || typeof style.prompt !== 'string') {
        return { valid: false, error: 'detailStylePrompts.prompt 必须是字符串' };
      }
    }
  }
  
  return { valid: true };
};

/** Install a skill from parsed JSON */
export const installSkill = (skill: Skill): { success: boolean; error?: string } => {
  const normalizedSkill = normalizeSkill(skill);
  const validation = validateSkill(normalizedSkill);
  if (!validation.valid) return { success: false, error: validation.error };

  const existing = getAllSkills();
  if (existing.find(s => s.id === normalizedSkill.id)) {
    return { success: false, error: `技能 "${normalizedSkill.name}" 已存在 (id: ${normalizedSkill.id})` };
  }

  const userSkills = getUserSkills();
  userSkills.push({ ...normalizedSkill, builtin: false });
  saveUserSkills(userSkills);
  return { success: true };
};

/** Save or update a skill, allowing builtin skill overrides and user skill edits */
export const saveSkill = (skill: Skill): { success: boolean; error?: string } => {
  const normalizedSkill = normalizeSkill(skill);
  const validation = validateSkill(normalizedSkill);
  if (!validation.valid) return { success: false, error: validation.error };

  const userSkills = getUserSkills();
  const nextSkills = userSkills.filter(existing => existing.id !== normalizedSkill.id);
  nextSkills.push({ ...normalizedSkill, builtin: false });
  saveUserSkills(nextSkills);
  return { success: true };
};

/** Uninstall a user-installed skill */
export const uninstallSkill = (skillId: string): boolean => {
  const userSkills = getUserSkills();
  const filtered = userSkills.filter(s => s.id !== skillId);
  if (filtered.length === userSkills.length) return false;
  saveUserSkills(filtered);
  return true;
};

/** Interpolate {{variables}} in a prompt template */
export const interpolatePrompt = (
  template: string,
  variables: Record<string, string | number>
): string => {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    return variables[key] !== undefined ? String(variables[key]) : `{{${key}}}`;
  });
};

const resolveVariableValue = (
  variable: SkillVariable,
  variables: Record<string, string | number>
): string | number | undefined => {
  let value = variables[variable.key];
  if (value === undefined || value === '') return undefined;

  if (value === '✏️ 自定义输入') {
    value = variables[`__custom_${variable.key}`];
    if (value === undefined || value === '') return undefined;
  }

  return value;
};

const buildResolvedVariableMap = (
  skillVariables: SkillVariable[],
  variables: Record<string, string | number>
): Record<string, string | number> =>
  skillVariables.reduce<Record<string, string | number>>((acc, variable) => {
    const value = resolveVariableValue(variable, variables);
    if (value !== undefined) {
      acc[variable.key] = value;
    }
    return acc;
  }, {});

const interpolatePromptWithFallback = (
  template: string,
  variables: Record<string, string | number>,
  fallback = ''
): string => template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
  const value = variables[key];
  return value !== undefined && value !== '' ? String(value) : fallback;
});

const buildPosterVariableContext = (
  variables: Record<string, string | number>,
  globalParams?: { aspectRatio?: string; resolution?: string }
): string => {
  const posterVariables = POSTER_TEMPLATE_VARIABLES.map(item => {
    const value = variables[item.key];
    return `${item.token} (${item.label}): ${value !== undefined && value !== '' ? value : '未填写'}`;
  });

  posterVariables.push(`{{aspectRatio}} (画面比例): ${globalParams?.aspectRatio || '未设置'}`);
  posterVariables.push(`{{resolution}} (分辨率): ${globalParams?.resolution || '未设置'}`);

  return [
    '[海报模板变量映射]',
    ...posterVariables,
    '',
    '[图片输入说明]',
    '- 上传图片会和当前海报提示词一起发送给模型；具体用途由当前提示词、索引图和用户要求决定。',
    '- 如果存在图片索引图，它只用于识别图片编号和用途，不能出现在最终结果中。',
  ].join('\n');
};

/** Build the final system prompt from a skill + user input + variables + global params */
export const buildSkillPrompt = (
  skill: Skill,
  userInput: string,
  variables: Record<string, string | number>,
  globalParams?: { aspectRatio?: string; resolution?: string }
): string => {
  const resolvedVariables = buildResolvedVariableMap(skill.variables, variables);
  const interpolationVariables = {
    ...resolvedVariables,
    aspectRatio: globalParams?.aspectRatio || '',
    resolution: globalParams?.resolution || '',
  };

  // Build variable context string, resolving custom input values
  // Filter out "🤖 智能选择" defaults — let the system prompt's "Smart Select" logic handle them
  const varContext = skill.variables
    .map(v => {
      const value = resolveVariableValue(v, variables);
      if (value === undefined) return null;
      // Skip smart-select defaults — the system prompt handles auto-selection
      if (typeof value === 'string' && value.startsWith('🤖')) return null;
      return `${v.label}: ${value}`;
    })
    .filter(Boolean)
    .join('\n');

  // Build global parameters context (aspect ratio + resolution)
  const globalContext = globalParams
    ? [
        globalParams.aspectRatio ? `Output Aspect Ratio: ${globalParams.aspectRatio}` : '',
        globalParams.resolution ? `Output Resolution: ${globalParams.resolution}` : '',
      ].filter(Boolean).join('\n')
    : '';

  // Build user input context — skip if empty
  const userContext = userInput.trim()
    ? `\nUser's Core Requirement: "${userInput}"`
    : '';

  const systemPrompt = interpolatePromptWithFallback(skill.prompts.system, interpolationVariables);
  const posterContext = skill.id === 'poster-image'
    ? `\n${buildPosterVariableContext(interpolationVariables, globalParams)}\n`
    : '';

  return `${systemPrompt}

${globalContext ? `\n[Global Output Settings]\n${globalContext}\n` : ''}${varContext ? `\n[User Configured Parameters]\n${varContext}\n` : ''}${posterContext}${userContext}

Output a precise English image generation prompt based on all the above. Output the prompt directly, no other explanations.`;
};
