// SkillEditorModal: AI-powered skill creation + manual skill editing
// - Create new: AI generates from natural language description
// - Edit existing: Direct JSON editor + section prompt editor

import { useState, useEffect, useMemo } from 'react';
import type { DetailStylePrompt, Skill, SectionPromptOverrideMap } from '../../types/skill';
import type { ApiConfig } from '../../types';
import { normalizeEndpoint } from '../../utils/api';
import { SKILL_SYSTEM_PROMPT, SKILL_CREATE_PREFIX, SKILL_EDIT_PREFIX } from '../../data/skill-prompts';
import { validateSkill, normalizeSkill } from '../../utils/skill-manager';
import { SECTION_NAMES, getResolvedSectionConfig } from '../../data/section-prompts';

/* eslint-disable react-hooks/set-state-in-effect -- Skill editor drafts must reset when the opened skill changes. */

interface SkillEditorModalProps {
  isOpen: boolean;
  editingSkill: Skill | null; // null = create new
  apiConfig: ApiConfig;
  textModel: string;
  onClose: () => void;
  onSave: (skill: Skill) => void;
}

type EditorTab = 'direct' | 'visual' | 'sections' | 'styles' | 'ai';
type EditorState = 'input' | 'generating' | 'preview' | 'error';

const VISUAL_EDITOR_SKILL_IDS = new Set([
  'ecommerce-white-bg',
  'poster-image',
  'scene-image',
  'buyer-showcase',
  '3d-product-render',
  'hit-product-deconstruct',
  'food-photography',
  'cinematic-frame',
]);
const POSTER_TEMPLATE_VARIABLES = [
  { token: '{{productName}}', key: 'productName' },
  { token: '{{brandName}}', key: 'brandName' },
  { token: '{{headline}}', key: 'headline' },
  { token: '{{subheadline}}', key: 'subheadline' },
  { token: '{{focusPoint}}', key: 'focusPoint' },
  { token: '{{priceInfo}}', key: 'priceInfo' },
  { token: '{{ctaText}}', key: 'ctaText' },
  { token: '{{posterType}}', key: 'posterType' },
  { token: '{{posterStyle}}', key: 'posterStyle' },
  { token: '{{layoutType}}', key: 'layoutType' },
  { token: '{{languageMode}}', key: 'languageMode' },
  { token: '{{aspectRatio}}', key: 'aspectRatio' },
  { token: '{{resolution}}', key: 'resolution' },
] as const;
const getDefaultEditorTab = (skill: Skill | null): EditorTab => {
  if (!skill) return 'ai';
  if (VISUAL_EDITOR_SKILL_IDS.has(skill.id)) return 'visual';
  return 'direct';
};

export default function SkillEditorModal({
  isOpen, editingSkill, apiConfig, textModel, onClose, onSave,
}: SkillEditorModalProps) {
  const [tab, setTab] = useState<EditorTab>(getDefaultEditorTab(editingSkill));
  const [description, setDescription] = useState('');
  const [state, setState] = useState<EditorState>('input');
  const [generatedSkill, setGeneratedSkill] = useState<Skill | null>(null);
  const [rawJson, setRawJson] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [showRawEdit, setShowRawEdit] = useState(false);
  const [editableSkill, setEditableSkill] = useState<Skill | null>(editingSkill);
  const [selectedSection, setSelectedSection] = useState(SECTION_NAMES[0] || '');
  const [selectedStyleName, setSelectedStyleName] = useState('');

  const isDetailSectionSkill = (editableSkill ?? editingSkill)?.id === 'detail-page-section';
  const isVisualEditableSkill = VISUAL_EDITOR_SKILL_IDS.has((editableSkill ?? editingSkill)?.id || '');
  const isPosterSkill = (editableSkill ?? editingSkill)?.id === 'poster-image';
  const activeSectionConfig = isDetailSectionSkill && editableSkill
    ? getResolvedSectionConfig(selectedSection, editableSkill.sectionPromptOverrides)
    : undefined;
  const stylePrompts = useMemo(
    () => editableSkill?.detailStylePrompts || [],
    [editableSkill?.detailStylePrompts],
  );
  const activeStylePrompt = isDetailSectionSkill
    ? stylePrompts.find(style => style.name === selectedStyleName) || stylePrompts[0]
    : undefined;

  const syncSkillState = (skill: Skill, preferredStyleName?: string) => {
    const normalized = normalizeSkill(skill);
    setEditableSkill(normalized);
    setRawJson(JSON.stringify(normalized, null, 2));
    if (normalized.id === 'detail-page-section') {
      const nextStyleName = preferredStyleName && normalized.detailStylePrompts?.some(style => style.name === preferredStyleName)
        ? preferredStyleName
        : normalized.detailStylePrompts?.[0]?.name || '';
      setSelectedStyleName(nextStyleName);
    }
  };

  const parseRawJsonToSkill = (): Skill | null => {
    try {
      const parsed = JSON.parse(rawJson) as Skill;
      const normalized = normalizeSkill(parsed);
      const validation = validateSkill(normalized);
      if (!validation.valid) {
        setErrorMsg(`格式错误: ${validation.error}`);
        return null;
      }
      setErrorMsg('');
      setEditableSkill(normalized);
      return normalized;
    } catch {
      setErrorMsg('JSON 格式错误，请检查语法');
      return null;
    }
  };

  const switchTab = (nextTab: EditorTab) => {
    if (tab === 'direct' && nextTab !== 'direct' && editingSkill) {
      const parsed = parseRawJsonToSkill();
      if (!parsed) return;
      syncSkillState(parsed);
    }
    setTab(nextTab);
  };

  // When editingSkill changes, reset and pre-populate
  useEffect(() => {
    if (editingSkill && isOpen) {
      setTab(getDefaultEditorTab(editingSkill));
      const normalizedEditingSkill = normalizeSkill(editingSkill);
      syncSkillState(normalizedEditingSkill, normalizedEditingSkill.detailStylePrompts?.[0]?.name || '');
      setErrorMsg('');
      setSelectedSection(SECTION_NAMES[0] || '');
    } else if (isOpen) {
      setTab('ai');
      setEditableSkill(null);
    }
  }, [editingSkill, isOpen]);

  useEffect(() => {
    if (!isDetailSectionSkill) return;
    if (!stylePrompts.length) {
      setSelectedStyleName('');
      return;
    }
    if (!selectedStyleName || !stylePrompts.some(style => style.name === selectedStyleName)) {
      setSelectedStyleName(stylePrompts[0].name);
    }
  }, [isDetailSectionSkill, selectedStyleName, stylePrompts]);

  if (!isOpen) return null;

  const handleGenerate = async () => {
    if (!description.trim()) return;
    if (!apiConfig.apiKey) {
      setErrorMsg('请先在设置中配置 API Key');
      setState('error');
      return;
    }

    setState('generating');
    setErrorMsg('');

    try {
      const userMessage = editingSkill
        ? `${SKILL_EDIT_PREFIX}${JSON.stringify(editingSkill, null, 2)}\n\n修改要求：${description}`
        : `${SKILL_CREATE_PREFIX}${description}`;

      const res = await fetch(normalizeEndpoint(apiConfig.endpoint), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiConfig.apiKey}`,
        },
        body: JSON.stringify({
          model: textModel,
          messages: [
            { role: 'system', content: SKILL_SYSTEM_PROMPT },
            { role: 'user', content: userMessage },
          ],
          max_tokens: 2000,
          temperature: 0.7,
        }),
      });

      if (!res.ok) {
        setErrorMsg(`API 错误: ${res.status} ${res.statusText}`);
        setState('error');
        return;
      }

      const data = await res.json();
      let content = data.choices?.[0]?.message?.content || '';
      
      // Strip markdown code fences if present
      content = content.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();

      const parsed = normalizeSkill(JSON.parse(content) as Skill);
      const validation = validateSkill(parsed);
      
      if (!validation.valid) {
        setErrorMsg(`生成的技能格式错误: ${validation.error}`);
        setRawJson(content);
        setShowRawEdit(true);
        setState('error');
        return;
      }

      setGeneratedSkill(parsed);
      syncSkillState(parsed);
      setState('preview');
    } catch (e) {
      setErrorMsg(`生成失败: ${e instanceof Error ? e.message : String(e)}`);
      setState('error');
    }
  };

  const handleDirectSave = () => {
    const parsed = parseRawJsonToSkill();
    if (!parsed) {
      return;
    }
    onSave(parsed);
    handleClose();
  };

  const handleSaveFromPreview = () => {
    if (generatedSkill && !showRawEdit) {
      onSave(generatedSkill);
      handleClose();
    } else {
      handleDirectSave();
    }
  };

  const handleClose = () => {
    setDescription('');
    setState('input');
    setGeneratedSkill(null);
    setRawJson('');
    setErrorMsg('');
    setShowRawEdit(false);
    setEditableSkill(null);
    setSelectedSection(SECTION_NAMES[0] || '');
    setSelectedStyleName('');
    onClose();
  };

  const updateSectionOverride = (sectionName: string, field: 'goldenTemplate' | 'enhance', value: string) => {
    if (!editableSkill) return;

    const nextOverrides: SectionPromptOverrideMap = {
      ...(editableSkill.sectionPromptOverrides || {}),
      [sectionName]: {
        ...(editableSkill.sectionPromptOverrides?.[sectionName] || {}),
        [field]: value,
      },
    };

    const nextSkill: Skill = {
      ...editableSkill,
      sectionPromptOverrides: nextOverrides,
    };
    syncSkillState(nextSkill, selectedStyleName);
  };

  const resetSectionOverride = (sectionName: string) => {
    if (!editableSkill?.sectionPromptOverrides?.[sectionName]) return;

    const nextOverrides = { ...(editableSkill.sectionPromptOverrides || {}) };
    delete nextOverrides[sectionName];

    const nextSkill: Skill = {
      ...editableSkill,
      sectionPromptOverrides: Object.keys(nextOverrides).length > 0 ? nextOverrides : undefined,
    };
    syncSkillState(nextSkill, selectedStyleName);
  };

  const updateDetailStylePrompt = (styleName: string, field: keyof DetailStylePrompt, value: string) => {
    if (!editableSkill?.detailStylePrompts) return;

    const nextStylePrompts = editableSkill.detailStylePrompts.map(style =>
      style.name === styleName ? { ...style, [field]: value } : style
    );

    const nextSkill: Skill = {
      ...editableSkill,
      detailStylePrompts: nextStylePrompts,
    };
    syncSkillState(nextSkill, field === 'name' ? value : styleName);
  };

  const addDetailStylePrompt = () => {
    if (!editableSkill) return;

    const baseName = '新风格';
    let nextName = baseName;
    let suffix = 2;
    const existingNames = new Set((editableSkill.detailStylePrompts || []).map(style => style.name));
    while (existingNames.has(nextName)) {
      nextName = `${baseName}${suffix}`;
      suffix += 1;
    }

    const nextStylePrompts = [
      ...(editableSkill.detailStylePrompts || []),
      {
        name: nextName,
        prompt: '请填写该风格对应的统一视觉约束，例如色彩倾向、背景体系、布光方式、质感方向与避免事项。',
      },
    ];

    const nextSkill: Skill = {
      ...editableSkill,
      detailStylePrompts: nextStylePrompts,
    };
    syncSkillState(nextSkill, nextName);
  };

  const removeDetailStylePrompt = (styleName: string) => {
    if (!editableSkill?.detailStylePrompts) return;
    const nextStylePrompts = editableSkill.detailStylePrompts.filter(style => style.name !== styleName);
    if (nextStylePrompts.length === 0) return;

    const nextSkill: Skill = {
      ...editableSkill,
      detailStylePrompts: nextStylePrompts,
    };
    syncSkillState(nextSkill, selectedStyleName === styleName ? nextStylePrompts[0]?.name : selectedStyleName);
  };

  const updateVisualSkill = (updater: (skill: Skill) => Skill) => {
    if (!editableSkill) return;
    syncSkillState(updater(editableSkill), selectedStyleName);
  };

  const updateSkillPromptField = (field: keyof Skill['prompts'], value: string) => {
    updateVisualSkill(skill => ({
      ...skill,
      prompts: {
        ...skill.prompts,
        [field]: value,
      },
    }));
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4" onClick={handleClose}>
      <div className="bg-bg-panel border-line border-border-line/30 rounded-panel w-full max-w-2xl max-h-[85vh] flex flex-col shadow-panel overflow-hidden" onClick={e => e.stopPropagation()}>
        
        {/* Header */}
        <div className="h-12 border-b-line border-border-line/10 flex items-center justify-between px-5 bg-bg-input/60 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-lg">{editingSkill ? '✏️' : '🧬'}</span>
            <span className="text-sm font-bold text-text-main tracking-wider">
              {editingSkill ? `编辑技能: ${editingSkill.name}` : 'AI 创建新技能'}
            </span>
          </div>
          <button onClick={handleClose} className="w-7 h-7 rounded-btn bg-bg-input border-line border-border-line/20 flex items-center justify-center text-text-main/40 hover:text-text-main text-sm transition-colors">✕</button>
        </div>

        {/* Tab Switcher — only show when editing */}
        {editingSkill && (
          <div className="flex border-b-line border-border-line/10 shrink-0">
            {isVisualEditableSkill && (
              <button
                onClick={() => switchTab('visual')}
                className={`flex-1 py-2.5 text-[10px] 2xl:text-xs font-bold uppercase tracking-widest transition-all ${
                  tab === 'visual' ? 'text-primary border-b-2 border-primary bg-primary/5' : 'text-text-main/30 hover:text-text-main/60'
                }`}
              >
                🧱 可视化编辑
              </button>
            )}
            <button
              onClick={() => switchTab('direct')}
              className={`flex-1 py-2.5 text-[10px] 2xl:text-xs font-bold uppercase tracking-widest transition-all ${
                tab === 'direct' ? 'text-secondary border-b-2 border-secondary bg-secondary/5' : 'text-text-main/30 hover:text-text-main/60'
              }`}
            >
              📝 直接编辑
            </button>
            {isDetailSectionSkill && (
              <>
                <button
                  onClick={() => switchTab('sections')}
                  className={`flex-1 py-2.5 text-[10px] 2xl:text-xs font-bold uppercase tracking-widest transition-all ${
                    tab === 'sections' ? 'text-tertiary border-b-2 border-tertiary bg-tertiary/5' : 'text-text-main/30 hover:text-text-main/60'
                  }`}
                >
                  🧩 分区提示词
                </button>
                <button
                  onClick={() => switchTab('styles')}
                  className={`flex-1 py-2.5 text-[10px] 2xl:text-xs font-bold uppercase tracking-widest transition-all ${
                    tab === 'styles' ? 'text-primary border-b-2 border-primary bg-primary/5' : 'text-text-main/30 hover:text-text-main/60'
                  }`}
                >
                  🎨 风格提示词
                </button>
              </>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4 custom-scrollbar">
          {tab === 'visual' && editingSkill && editableSkill && isVisualEditableSkill && (
            <>
              <div className="text-[10px] 2xl:text-xs text-text-main/50 font-mono">
                面向图片类技能的可视化编辑。这里仅编辑技能自身的提示词规则；产品名称、角度、海报文案、场景选择、默认比例、默认张数等仍然以主界面参数为准，不在这里修改。
              </div>

              {isPosterSkill && (
                <div className="rounded-panel border-line border-primary/20 bg-bg-panel/40 p-4 flex flex-col gap-3">
                  <div className="text-[10px] font-bold text-primary tracking-widest uppercase">海报图变量说明</div>
                  <div className="text-[10px] text-text-main/40 leading-relaxed">
                    海报图和详情页分区图不同，这里没有分区模板，但现在已经支持明确的模板变量写法。主界面填写的海报参数会在运行时映射成下列变量，并参与文字模型生成。
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                    {editableSkill.variables.map((variable) => {
                      const token = POSTER_TEMPLATE_VARIABLES.find(item => item.key === variable.key)?.token || `{{${variable.key}}}`;
                      const options = variable.options?.filter(option => !option.startsWith('🤖')).join(' / ');
                      return (
                        <div key={variable.key} className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-3 flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-3">
                            <div className="text-[11px] font-bold text-text-main">{variable.label}</div>
                            <div className="text-[10px] font-mono text-primary">{token}</div>
                          </div>
                          <div className="text-[10px] text-text-main/45 font-mono">key: {variable.key}</div>
                          <div className="text-[10px] text-text-main/40 leading-relaxed">
                            {variable.description || '该参数由主界面填写，并会作为海报图生成的重要输入。'}
                          </div>
                          {options && (
                            <div className="text-[10px] text-text-main/35 leading-relaxed">
                              可选值：{options}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-3 flex flex-col gap-1.5">
                    <div className="text-[10px] font-bold text-text-main/55 tracking-widest uppercase">图片输入说明</div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      上传图片会和海报图提示词一起发送给模型，具体用途由当前提示词、索引图和用户实际需求决定。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      如果存在图片索引图，它只用于识别图片编号和用途，不能出现在最终结果中。
                    </div>
                  </div>

                  <div className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-3 flex flex-col gap-1.5">
                    <div className="text-[10px] font-bold text-text-main/55 tracking-widest uppercase">全局变量</div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-primary">{'{{aspectRatio}}'}</span>：对应主界面的画幅比例。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-primary">{'{{resolution}}'}</span>：对应主界面的分辨率。
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-panel border-line border-tertiary/20 bg-bg-panel/40 p-4 flex flex-col gap-3">
                <div className="text-[10px] font-bold text-tertiary tracking-widest uppercase">提示词配置</div>
                <div className="text-[10px] text-text-main/35 leading-relaxed">
                  这里建议只修改真正属于技能规则的部分：系统提示词决定整体生成策略，增强提示词负责补强风格或质感，负向提示词负责限制错误倾向。
                </div>
                <div className="flex flex-col gap-1.5">
                  <label className="text-[10px] text-text-main/60 font-mono">系统提示词</label>
                  <textarea
                    value={editableSkill.prompts.system}
                    onChange={(e) => updateSkillPromptField('system', e.target.value)}
                    className="w-full h-60 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-tertiary/40 resize-none custom-scrollbar leading-relaxed"
                    spellCheck={false}
                  />
                </div>
                <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] text-text-main/60 font-mono">增强提示词</label>
                    <textarea
                      value={editableSkill.prompts.enhance}
                      onChange={(e) => updateSkillPromptField('enhance', e.target.value)}
                      className="w-full h-28 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-tertiary/40 resize-none custom-scrollbar leading-relaxed"
                      spellCheck={false}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] text-text-main/60 font-mono">负向提示词</label>
                    <textarea
                      value={editableSkill.prompts.negative || ''}
                      onChange={(e) => updateSkillPromptField('negative', e.target.value)}
                      className="w-full h-28 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-tertiary/40 resize-none custom-scrollbar leading-relaxed"
                      spellCheck={false}
                    />
                  </div>
                </div>
              </div>

              {errorMsg && (
                <div className="px-3 py-2 rounded-btn bg-red-500/10 border-line border-red-500/30 text-red-400 text-[11px] font-mono">
                  {errorMsg}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  onClick={() => syncSkillState(editingSkill)}
                  className="flex-1 py-2.5 rounded-btn bg-bg-input text-text-main/60 text-xs font-bold tracking-wider border-line border-border-line/20 hover:text-text-main transition-colors"
                >
                  ↩ 重置技能
                </button>
                <button
                  onClick={() => {
                    if (editableSkill) {
                      onSave(editableSkill);
                      handleClose();
                    }
                  }}
                  className="flex-1 py-2.5 rounded-btn bg-primary/20 text-primary text-xs font-bold tracking-wider border-line border-primary/30 hover:bg-primary/30 transition-colors"
                >
                  💾 保存可视化编辑
                </button>
              </div>
            </>
          )}

          
          {/* ━━━ DIRECT EDIT TAB ━━━ */}
          {tab === 'direct' && editingSkill && (
            <>
              <div className="text-[10px] 2xl:text-xs text-text-main/50 font-mono">
                直接编辑技能的 JSON 配置。修改后点击"保存"即生效。
              </div>

              {/* JSON Editor */}
              <textarea
                value={rawJson}
                onChange={e => setRawJson(e.target.value)}
                className="w-full h-72 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-secondary/50 resize-none custom-scrollbar leading-relaxed"
                spellCheck={false}
              />

              {/* Error */}
              {errorMsg && (
                <div className="px-3 py-2 rounded-btn bg-red-500/10 border-line border-red-500/30 text-red-400 text-[11px] font-mono">
                  {errorMsg}
                </div>
              )}

              {/* Action buttons */}
              <div className="flex gap-2">
                <button
                  onClick={() => syncSkillState(editingSkill)}
                  className="flex-1 py-2.5 rounded-btn bg-bg-input text-text-main/60 text-xs font-bold tracking-wider border-line border-border-line/20 hover:text-text-main transition-colors"
                >
                  ↩ 重置
                </button>
                <button
                  onClick={handleDirectSave}
                  className="flex-1 py-2.5 rounded-btn bg-secondary/20 text-secondary text-xs font-bold tracking-wider border-line border-secondary/30 hover:bg-secondary/30 transition-colors"
                >
                  💾 保存修改
                </button>
              </div>
            </>
          )}

          {/* ━━━ SECTION PROMPTS TAB ━━━ */}
          {tab === 'sections' && editingSkill && editableSkill && isDetailSectionSkill && (
            <>
              <div className="text-[10px] 2xl:text-xs text-text-main/50 font-mono">
                编辑 16 个分区的专属 Golden Template 与 Enhance。共享参数保持不变，修改会保存到当前技能覆盖配置中。这里可以直接使用中文，生成时会按你填写的内容参与该分区提示词。
              </div>

              <div className="grid grid-cols-[220px_1fr] gap-4 min-h-[420px]">
                <div className="rounded-panel border-line border-border-line/15 bg-bg-input/40 p-2 overflow-y-auto custom-scrollbar">
                  <div className="text-[10px] font-bold text-text-main/40 px-2 py-1.5 tracking-widest uppercase">分区列表</div>
                  <div className="flex flex-col gap-1">
                    {SECTION_NAMES.map((section) => {
                      const customized = Boolean(editableSkill.sectionPromptOverrides?.[section]);
                      return (
                        <button
                          key={section}
                          onClick={() => setSelectedSection(section)}
                          className={`w-full text-left px-3 py-2 rounded-btn text-[11px] font-bold transition-all ${
                            selectedSection === section
                              ? 'bg-tertiary/15 text-tertiary border-line border-tertiary/30'
                              : 'bg-bg-panel/40 text-text-main/60 border-line border-border-line/10 hover:text-text-main hover:border-border-line/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>{section}</span>
                            {customized && <span className="text-[9px] text-primary">已覆盖</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="rounded-panel border-line border-tertiary/20 bg-bg-panel/40 p-4 flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold text-text-main">{selectedSection}</div>
                      <div className="text-[10px] text-text-main/40 font-mono">
                        {editableSkill.sectionPromptOverrides?.[selectedSection] ? '当前使用自定义覆盖' : '当前使用系统默认模板'}
                      </div>
                    </div>
                    <button
                      onClick={() => resetSectionOverride(selectedSection)}
                      disabled={!editableSkill.sectionPromptOverrides?.[selectedSection]}
                      className={`px-3 py-2 rounded-btn text-[10px] font-bold tracking-wider transition-all ${
                        editableSkill.sectionPromptOverrides?.[selectedSection]
                          ? 'bg-bg-input text-text-main/70 border-line border-border-line/20 hover:text-primary hover:border-primary/30'
                          : 'bg-bg-input/40 text-text-main/20 border-line border-border-line/10 cursor-not-allowed'
                      }`}
                    >
                      ↩ 恢复默认
                    </button>
                  </div>

                  <div className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-3 flex flex-col gap-1.5">
                    <div className="text-[10px] font-bold text-text-main/55 tracking-widest uppercase">变量说明</div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[PRODUCT_NAME]</span>：对应“产品名称”参数，用于明确当前商品是什么。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[SELLING_POINTS]</span>：对应“核心卖点 / 产品参数”，用于告诉模型本分区重点突出什么。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[ASPECT_RATIO]</span>：对应右侧全局“画幅比例”，控制构图方向。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[RESOLUTION]</span>：对应右侧全局“分辨率”，控制细节级别。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[MATERIAL_DETAIL]</span>：不是用户手填参数，而是由文字模型根据产品图自动补全的材质细节。
                    </div>
                    <div className="text-[10px] text-text-main/40 leading-relaxed">
                      <span className="font-mono text-text-main/60">[SCENE_DETAIL]</span>：不是用户手填参数，而是由文字模型根据分区用途自动补全的场景细节。
                    </div>
                    <div className="text-[10px] text-text-main/35 leading-relaxed">
                      “详情页风格”不会以占位符形式写进这里，但会作为整套分区图的统一风格约束参与生成。
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-tertiary tracking-widest uppercase">分区主模板</label>
                    <textarea
                      value={activeSectionConfig?.goldenTemplate || ''}
                      onChange={(e) => updateSectionOverride(selectedSection, 'goldenTemplate', e.target.value)}
                      className="w-full h-64 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-tertiary/40 resize-none custom-scrollbar leading-relaxed"
                      spellCheck={false}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-[10px] font-bold text-secondary tracking-widest uppercase">分区增强提示词</label>
                    <textarea
                      value={activeSectionConfig?.enhance || ''}
                      onChange={(e) => updateSectionOverride(selectedSection, 'enhance', e.target.value)}
                      className="w-full h-24 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-secondary/40 resize-none custom-scrollbar leading-relaxed"
                      spellCheck={false}
                    />
                  </div>

                  {errorMsg && (
                    <div className="px-3 py-2 rounded-btn bg-red-500/10 border-line border-red-500/30 text-red-400 text-[11px] font-mono">
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex gap-2">
                    <button
                      onClick={() => syncSkillState(editingSkill)}
                      className="flex-1 py-2.5 rounded-btn bg-bg-input text-text-main/60 text-xs font-bold tracking-wider border-line border-border-line/20 hover:text-text-main transition-colors"
                    >
                      ↩ 重置技能
                    </button>
                    <button
                      onClick={() => {
                        if (editableSkill) {
                          onSave(editableSkill);
                          handleClose();
                        }
                      }}
                      className="flex-1 py-2.5 rounded-btn bg-tertiary/20 text-tertiary text-xs font-bold tracking-wider border-line border-tertiary/30 hover:bg-tertiary/30 transition-colors"
                    >
                      💾 保存分区提示词
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* ━━━ STYLE PROMPTS TAB ━━━ */}
          {tab === 'styles' && editingSkill && editableSkill && isDetailSectionSkill && (
            <>
              <div className="text-[10px] 2xl:text-xs text-text-main/50 font-mono">
                管理详情页风格提示词。这里定义的是每个风格背后真正发给模型的统一风格约束，不只是风格名称。保存后，“详情页分区图”里的风格下拉项会同步更新。
              </div>

              <div className="grid grid-cols-[220px_1fr] gap-4 min-h-[420px]">
                <div className="rounded-panel border-line border-border-line/15 bg-bg-input/40 p-2 overflow-y-auto custom-scrollbar">
                  <div className="flex items-center justify-between px-2 py-1.5">
                    <div className="text-[10px] font-bold text-text-main/40 tracking-widest uppercase">风格列表</div>
                    <button
                      onClick={addDetailStylePrompt}
                      className="px-2 py-1 rounded-btn bg-primary/10 text-primary text-[10px] font-bold border-line border-primary/20 hover:bg-primary/20 transition-all"
                    >
                      ＋ 新增
                    </button>
                  </div>
                  <div className="flex flex-col gap-1">
                    {stylePrompts.map((style) => (
                      <button
                        key={style.name}
                        onClick={() => setSelectedStyleName(style.name)}
                        className={`w-full text-left px-3 py-2 rounded-btn text-[11px] font-bold transition-all ${
                          activeStylePrompt?.name === style.name
                            ? 'bg-primary/15 text-primary border-line border-primary/30'
                            : 'bg-bg-panel/40 text-text-main/60 border-line border-border-line/10 hover:text-text-main hover:border-border-line/25'
                        }`}
                      >
                        {style.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-panel border-line border-primary/20 bg-bg-panel/40 p-4 flex flex-col gap-3">
                  {activeStylePrompt ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <div className="text-sm font-bold text-text-main">{activeStylePrompt.name}</div>
                          <div className="text-[10px] text-text-main/40 font-mono">
                            风格名称会自动同步到“详情页风格”下拉选项中
                          </div>
                        </div>
                        <button
                          onClick={() => removeDetailStylePrompt(activeStylePrompt.name)}
                          disabled={stylePrompts.length <= 1}
                          className={`px-3 py-2 rounded-btn text-[10px] font-bold tracking-wider transition-all ${
                            stylePrompts.length > 1
                              ? 'bg-bg-input text-red-400/80 border-line border-red-400/20 hover:text-red-400 hover:border-red-400/35'
                              : 'bg-bg-input/40 text-text-main/20 border-line border-border-line/10 cursor-not-allowed'
                          }`}
                        >
                          🗑 删除风格
                        </button>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-primary tracking-widest uppercase">风格名称</label>
                        <input
                          type="text"
                          value={activeStylePrompt.name}
                          onChange={(e) => updateDetailStylePrompt(activeStylePrompt.name, 'name', e.target.value)}
                          className="w-full bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-primary/40"
                        />
                      </div>

                      <div className="rounded-btn border-line border-border-line/15 bg-bg-input/35 px-3 py-3 flex flex-col gap-1.5">
                        <div className="text-[10px] font-bold text-text-main/55 tracking-widest uppercase">风格提示词说明</div>
                        <div className="text-[10px] text-text-main/40 leading-relaxed">
                          风格提示词不是一句简单标签，而是一段真正参与生成的统一风格约束。
                        </div>
                        <div className="text-[10px] text-text-main/40 leading-relaxed">
                          建议写清楚：色彩倾向、背景体系、布光方式、质感方向、构图气质，以及需要避免的跑偏风格。
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <label className="text-[10px] font-bold text-primary tracking-widest uppercase">风格提示词内容</label>
                        <textarea
                          value={activeStylePrompt.prompt}
                          onChange={(e) => updateDetailStylePrompt(activeStylePrompt.name, 'prompt', e.target.value)}
                          className="w-full h-56 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-primary/40 resize-none custom-scrollbar leading-relaxed"
                          spellCheck={false}
                        />
                      </div>

                      <div className="flex gap-2">
                        <button
                          onClick={() => syncSkillState(editingSkill)}
                          className="flex-1 py-2.5 rounded-btn bg-bg-input text-text-main/60 text-xs font-bold tracking-wider border-line border-border-line/20 hover:text-text-main transition-colors"
                        >
                          ↩ 重置技能
                        </button>
                        <button
                          onClick={() => {
                            if (editableSkill) {
                              onSave(editableSkill);
                              handleClose();
                            }
                          }}
                          className="flex-1 py-2.5 rounded-btn bg-primary/20 text-primary text-xs font-bold tracking-wider border-line border-primary/30 hover:bg-primary/30 transition-colors"
                        >
                          💾 保存风格提示词
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-text-main/35 font-mono">暂无可编辑风格</div>
                  )}
                </div>
              </div>
            </>
          )}

          {/* ━━━ AI TAB ━━━ */}
          {tab === 'ai' && (
            <>
              {/* Description input */}
              <div>
                <label className="text-[10px] 2xl:text-xs text-text-main/60 font-mono tracking-wider block mb-1.5">
                  {editingSkill ? '描述你想修改的内容' : '用自然语言描述你想要的技能'}
                </label>
                <textarea
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                  className="w-full h-28 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-xs outline-none focus:border-primary/50 resize-none custom-scrollbar leading-relaxed"
                  placeholder={editingSkill 
                    ? '例如：把系统提示词改成更注重色彩搭配，增加一个"色调"变量...'
                    : '例如：我想要一个生成 ins 风格美食产品图的技能，要有暖色调、浅景深效果，适合餐饮品牌推广...'
                  }
                  disabled={state === 'generating'}
                />
              </div>

              {/* Generate button */}
              <button
                onClick={handleGenerate}
                disabled={state === 'generating' || !description.trim()}
                className={`w-full py-3 rounded-btn font-bold tracking-wider text-sm transition-all ${
                  state === 'generating'
                    ? 'bg-primary/20 text-primary/60 cursor-wait'
                    : !description.trim()
                      ? 'bg-bg-input text-text-main/30 cursor-not-allowed'
                      : 'bg-primary/20 text-primary border-line border-primary/30 hover:bg-primary/30'
                }`}
              >
                {state === 'generating' ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="w-3.5 h-3.5 border-2 border-primary/30 border-t-primary rounded-full animate-spin"></span>
                    AI 正在生成技能配置...
                  </span>
                ) : editingSkill ? '🤖 AI 修改技能' : '🤖 AI 生成技能'}
              </button>

              {/* Error message */}
              {state === 'error' && (
                <div className="px-3 py-2 rounded-btn bg-red-500/10 border-line border-red-500/30 text-red-400 text-[11px] font-mono">
                  {errorMsg}
                </div>
              )}

              {/* Preview / Raw edit */}
              {(state === 'preview' || showRawEdit) && (
                <div className="flex flex-col gap-3">
                  {/* Preview header */}
                  {generatedSkill && state === 'preview' && (
                    <div className="rounded-btn border-line border-secondary/20 bg-bg-input/60 p-4">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-xl">{generatedSkill.icon}</span>
                        <div>
                          <div className="text-sm font-bold text-text-main">{generatedSkill.name}</div>
                          <div className="text-[9px] text-text-main/40 font-mono">{generatedSkill.author} · {generatedSkill.category}</div>
                        </div>
                      </div>
                      <div className="text-[11px] text-text-main/60 mb-2">{generatedSkill.description}</div>
                      <div className="text-[9px] text-text-main/30 font-mono">
                        变量: {generatedSkill.variables?.length || 0} 个 · 
                        比例: {generatedSkill.config?.defaultRatio || '默认'} · 
                        数量: {generatedSkill.config?.defaultCount || 4}
                      </div>
                    </div>
                  )}

                  {/* Toggle raw JSON */}
                  <button
                    onClick={() => setShowRawEdit(!showRawEdit)}
                    className="self-start text-[10px] text-text-main/40 hover:text-primary font-mono tracking-wider transition-colors"
                  >
                    {showRawEdit ? '▼ 收起 JSON 编辑' : '▶ 查看/编辑 JSON'}
                  </button>

                  {/* Raw JSON editor */}
                  {showRawEdit && (
                    <textarea
                      value={rawJson}
                      onChange={e => setRawJson(e.target.value)}
                      className="w-full h-48 bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2.5 text-text-main text-[11px] font-mono outline-none focus:border-primary/50 resize-none custom-scrollbar leading-relaxed"
                      spellCheck={false}
                    />
                  )}

                  {/* Action buttons */}
                  <div className="flex gap-2">
                    <button
                      onClick={() => { setState('input'); setShowRawEdit(false); }}
                      className="flex-1 py-2.5 rounded-btn bg-bg-input text-text-main/60 text-xs font-bold tracking-wider border-line border-border-line/20 hover:text-text-main transition-colors"
                    >
                      重新生成
                    </button>
                    <button
                      onClick={handleSaveFromPreview}
                      className="flex-1 py-2.5 rounded-btn bg-secondary/20 text-secondary text-xs font-bold tracking-wider border-line border-secondary/30 hover:bg-secondary/30 transition-colors"
                    >
                      ✅ 安装此技能
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
