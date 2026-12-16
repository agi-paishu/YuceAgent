// SkillPanel: Skill selector buttons + variable form + free-mode custom prompts
// Management buttons (AI create, import, export) are in PreviewPanel top bar

import { useState } from 'react';
import type { Skill } from '../../types/skill';
import type { ApiConfig, LabelMode, UploadMode } from '../../types';
import { FIXED_TEMPLATES } from '../../data/fixed-templates';
import type { FixedTemplateDefinition, FixedTemplateProductCategory, FixedTemplatePurpose } from '../../data/fixed-templates';
import { useI18n } from '../../i18n';
import { CustomTemplateLibrary } from './CustomTemplateLibrary';
import type { CustomTemplateDefinition } from './custom-template-model';
import { FixedThumbnailPreview } from './FixedThumbnailPreview';
import { FixedTemplatePresetModal, type FixedTemplateParamPreset } from './FixedTemplatePresetModal';
import { QuickTemplateLibrary } from './QuickTemplateLibrary';
import type { ClothingTryOnPromptDraft } from './quick-template-prompts';
import { SmartGenerationPanel } from '../../features/smart-generation/SmartGenerationPanel';

type TranslateFn = (key: string, values?: Record<string, string | number | boolean | null | undefined>) => string;
const CUSTOM_SELECT_VALUE = '✏️ 自定义输入';
const FIXED_PRESET_STORAGE_KEY = 'guanghe_fixed_template_param_presets';
type FixedPurposeFilter = FixedTemplatePurpose | 'all';
type FixedProductCategoryFilter = FixedTemplateProductCategory | 'all';
type FixedTemplatePresetStore = Record<string, { presets: FixedTemplateParamPreset[]; defaultPresetId?: string }>;

const FIXED_PURPOSE_OPTIONS: Array<{ id: FixedPurposeFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'skills.fixedLibraryPurposeAll' },
  { id: 'main', labelKey: 'skills.fixedLibraryPurposeMain' },
  { id: 'poster', labelKey: 'skills.fixedLibraryPurposePoster' },
  { id: 'detail', labelKey: 'skills.fixedLibraryPurposeDetail' },
  { id: 'set', labelKey: 'skills.fixedLibraryPurposeSet' },
  { id: 'other', labelKey: 'skills.fixedLibraryPurposeOther' },
];

const FIXED_PRODUCT_OPTIONS: Array<{ id: FixedProductCategoryFilter; labelKey: string }> = [
  { id: 'all', labelKey: 'skills.fixedLibraryProductAll' },
  { id: 'general', labelKey: 'skills.fixedLibraryProductGeneral' },
  { id: 'apparel', labelKey: 'skills.fixedLibraryProductApparel' },
  { id: 'shoes', labelKey: 'skills.fixedLibraryProductShoes' },
];

function templateMatchesFixedFilters(
  template: FixedTemplateDefinition,
  purpose: FixedPurposeFilter,
  productCategory: FixedProductCategoryFilter,
) {
  const templatePurpose = template.purpose ?? 'other';
  const templateProductCategory = template.productCategory ?? 'general';
  const templateProductCategories = Array.isArray(templateProductCategory)
    ? templateProductCategory
    : [templateProductCategory];
  const purposeMatched = purpose === 'all'
    || templatePurpose === purpose
    || (purpose === 'poster' && templatePurpose === 'ad');
  return purposeMatched
    && (productCategory === 'all' || templateProductCategories.includes(productCategory));
}

function readFixedTemplatePresetStore(): FixedTemplatePresetStore {
  try {
    const raw = window.localStorage.getItem(FIXED_PRESET_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as FixedTemplatePresetStore;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeFixedTemplatePresetStore(store: FixedTemplatePresetStore) {
  try {
    window.localStorage.setItem(FIXED_PRESET_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage failures; the current UI state can still be used for this session.
  }
}

function collectFixedTemplateCurrentValues(
  template: FixedTemplateDefinition,
  values: Record<string, string>,
) {
  const result: Record<string, string> = {};
  for (const field of template.fields) {
    if (field.type === 'select') {
      const rawValue = values[field.key] || field.default || '';
      const options = field.options || [];
      const isKnownOption = !rawValue || options.includes(rawValue);
      result[field.key] = isKnownOption ? rawValue : '自定义';
      result[`__custom_${field.key}`] = values[`__custom_${field.key}`] || (isKnownOption ? '' : rawValue);
    } else {
      result[field.key] = values[field.key] || field.default || '';
    }
    if (field.enableToggle) {
      result[`__enabled_${field.key}`] = values[`__enabled_${field.key}`] || '';
      result[`__smart_${field.key}`] = values[`__smart_${field.key}`] || '';
    }
  }
  return result;
}

/** A saved custom prompt for free mode */
export interface CustomPrompt {
  id: string;
  name: string;
  content: string;
}

interface SkillPanelProps {
  skills: Skill[];
  activeSkillId: string | null;
  promptTemplateMode: 'free' | 'smart' | 'fixed';
  fixedTemplateId: string | null;
  fixedTemplateValues: Record<string, string>;
  enabledFixedTemplateIds?: string[];
  fixedTemplateValuesById?: Record<string, Record<string, string>>;
  variableValues: Record<string, string | number>;
  uploadMode: UploadMode;
  apiConfig: ApiConfig;
  textModel: string;
  imageModel: string;
  labelMode: LabelMode;
  currentPromptText?: string;
  activeQuickTemplateDraft?: ClothingTryOnPromptDraft | null;
  onSelectSkill: (id: string | null) => void;
  onSelectFixedTemplate: (id: string | null) => void;
  onToggleFixedTemplate?: (id: string) => void;
  onApplyFixedTemplateValues?: (id: string, values: Record<string, string>) => void;
  onFixedTemplateValueChange: (key: string, value: string) => void;
  onVariableChange: (key: string, value: string | number) => void;
  onEditSkill: (skill: Skill) => void;
  // Free-mode custom prompts
  customPrompts: CustomPrompt[];
  onApplyCustomPrompt: (content: string) => void;
  enabledCustomPromptTasks?: CustomPrompt[];
  onAddCustomPromptTask?: (prompt: CustomPrompt) => void;
  onRemoveCustomPromptTask?: (id: string) => void;
  onApplyQuickTemplate?: (draft: ClothingTryOnPromptDraft) => void;
  onClearQuickTemplate?: () => void;
  onApplyCustomTemplateAssets?: (template: CustomTemplateDefinition) => void;
  onTemplateModeChange: (mode: 'free' | 'smart' | 'fixed') => void;
  onSaveCustomPrompts: (prompts: CustomPrompt[]) => void;
}

// Helper: render select with custom input support
function renderSelect(
  v: { key: string; default?: string | number; options?: string[] },
  variableValues: Record<string, string | number>,
  onVariableChange: (key: string, value: string | number) => void,
  t: TranslateFn,
) {
  const currentVal = String(variableValues[v.key] ?? v.default ?? '');
  const isCustomMode = currentVal === CUSTOM_SELECT_VALUE;
  const customKey = `__custom_${v.key}`;

  if (isCustomMode) {
    return (
      <div className="flex gap-2">
        <input
          type="text"
          value={variableValues[customKey] ?? ''}
          onChange={(e) => onVariableChange(customKey, e.target.value)}
          className="min-h-ui-control-md flex-1 bg-bg-input border-line border-secondary/30 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
          placeholder={t('skills.customInputPlaceholder')}
          autoFocus
        />
        <button
          onClick={() => { onVariableChange(v.key, String(v.default ?? '')); onVariableChange(customKey, ''); }}
          className="min-h-ui-control-md px-3 rounded-ui-md bg-bg-input border-line border-border-line/20 text-text-main/45 text-ui-caption hover:text-primary hover:border-primary/30 transition-all"
          title={t('skills.backToSelect')}
        >
          ↩
        </button>
      </div>
    );
  }

  return (
    <select
      value={currentVal}
      onChange={(e) => onVariableChange(v.key, e.target.value)}
      className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors appearance-none cursor-pointer"
    >
      {v.options?.map(opt => (
        <option key={opt} value={opt}>{opt}</option>
      ))}
      <option value={CUSTOM_SELECT_VALUE}>{t('skills.customInputOption')}</option>
    </select>
  );
}

// ── Custom Prompt Manager Modal ──
function CustomPromptModal({
  prompts,
  onSave,
  onClose,
  t,
}: {
  prompts: CustomPrompt[];
  onSave: (prompts: CustomPrompt[]) => void;
  onClose: () => void;
  t: TranslateFn;
}) {
  const [localPrompts, setLocalPrompts] = useState<CustomPrompt[]>([...prompts]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editContent, setEditContent] = useState('');

  const handleAdd = () => {
    const newPrompt: CustomPrompt = {
      id: `cp_${Date.now()}`,
      name: t('skills.customPrompt.newName'),
      content: '',
    };
    setLocalPrompts(prev => [...prev, newPrompt]);
    setEditingId(newPrompt.id);
    setEditName(newPrompt.name);
    setEditContent(newPrompt.content);
  };

  const handleStartEdit = (p: CustomPrompt) => {
    setEditingId(p.id);
    setEditName(p.name);
    setEditContent(p.content);
  };

  const handleSaveEdit = () => {
    if (!editingId) return;
    setLocalPrompts(prev =>
      prev.map(p => p.id === editingId ? { ...p, name: editName.trim() || t('skills.customPrompt.untitled'), content: editContent } : p)
    );
    setEditingId(null);
    setEditName('');
    setEditContent('');
  };

  const handleDelete = (id: string) => {
    setLocalPrompts(prev => prev.filter(p => p.id !== id));
    if (editingId === id) {
      setEditingId(null);
      setEditName('');
      setEditContent('');
    }
  };

  const handleConfirm = () => {
    // Auto-save any in-progress edit
    let final = localPrompts;
    if (editingId) {
      final = localPrompts.map(p =>
        p.id === editingId ? { ...p, name: editName.trim() || t('skills.customPrompt.untitled'), content: editContent } : p
      );
    }
    onSave(final);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[999] flex items-center justify-center" onClick={onClose}>
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      {/* Modal */}
      <div
        className="relative w-[560px] max-h-[80vh] rounded-panel border-line border-primary/30 bg-bg-panel shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        style={{ backdropFilter: 'var(--panel-blur)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border-line/15">
          <div className="flex items-center gap-2.5">
            <span className="text-lg">📝</span>
            <span className="text-sm font-bold text-text-main tracking-wider">{t('skills.customPrompt.title')}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleAdd}
              className="px-3 py-1.5 rounded-btn bg-primary/15 text-primary text-[11px] font-bold border-line border-primary/25 hover:bg-primary/25 transition-all"
            >
              ＋ {t('skills.customPrompt.add')}
            </button>
            <button onClick={onClose} className="text-text-main/30 hover:text-text-main/60 text-lg transition-colors">✕</button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-3">
          {localPrompts.length === 0 && (
            <div className="text-center py-12 text-text-main/25 text-xs font-mono">
              {t('skills.customPrompt.empty')}
            </div>
          )}

          {localPrompts.map(p => (
            <div
              key={p.id}
              className={`rounded-btn border-line p-3 transition-all ${
                editingId === p.id
                  ? 'border-primary/40 bg-primary/5'
                  : 'border-border-line/15 bg-bg-input/50 hover:border-border-line/30'
              }`}
            >
              {editingId === p.id ? (
                // Editing mode
                <div className="flex flex-col gap-2.5">
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2 text-text-main text-xs outline-none focus:border-primary/50 transition-colors"
                    placeholder={t('skills.customPrompt.namePlaceholder')}
                    autoFocus
                  />
                  <textarea
                    value={editContent}
                    onChange={(e) => setEditContent(e.target.value)}
                    className="bg-bg-input border-line border-border-line/20 rounded-btn px-3 py-2 text-text-main text-[11px] outline-none focus:border-primary/50 transition-colors resize-none h-28 custom-scrollbar leading-relaxed"
                    placeholder={t('skills.customPrompt.contentPlaceholder')}
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      onClick={() => { setEditingId(null); setEditName(''); setEditContent(''); }}
                      className="px-3 py-1.5 rounded-btn text-[10px] text-text-main/40 hover:text-text-main/60 transition-colors"
                    >
                      {t('common.actions.cancel')}
                    </button>
                    <button
                      onClick={handleSaveEdit}
                      className="px-4 py-1.5 rounded-btn bg-primary/15 text-primary text-[10px] font-bold border-line border-primary/25 hover:bg-primary/25 transition-all"
                    >
                      ✓ {t('common.actions.save')}
                    </button>
                  </div>
                </div>
              ) : (
                // Display mode
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-bold text-text-main truncate">{p.name}</div>
                    <div className="text-[10px] text-text-main/40 mt-1 line-clamp-2 leading-relaxed">
                      {p.content || <span className="italic text-text-main/20">{t('skills.customPrompt.emptyContent')}</span>}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={() => handleStartEdit(p)}
                      className="px-2 py-1 rounded-btn text-[9px] text-primary/50 hover:text-primary hover:bg-primary/10 transition-all"
                    >
                      ✏️
                    </button>
                    <button
                      onClick={() => handleDelete(p.id)}
                      className="px-2 py-1 rounded-btn text-[9px] text-red-400/50 hover:text-red-400 hover:bg-red-400/10 transition-all"
                    >
                      🗑
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-border-line/15 flex items-center justify-between">
          <span className="text-[9px] text-text-main/25 font-mono">{t('skills.customPrompt.total', { count: localPrompts.length })}</span>
          <button
            onClick={handleConfirm}
            className="px-5 py-2 rounded-btn bg-gradient-to-r from-primary to-secondary text-white text-xs font-bold tracking-wider hover:opacity-90 transition-all shadow-btn"
          >
            {t('skills.customPrompt.confirmSave')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function SkillPanel({
  skills, activeSkillId, promptTemplateMode, fixedTemplateId, fixedTemplateValues, enabledFixedTemplateIds = [], fixedTemplateValuesById = {}, variableValues,
  apiConfig, textModel, imageModel, labelMode, currentPromptText, activeQuickTemplateDraft,
  onSelectSkill, onSelectFixedTemplate, onToggleFixedTemplate, onApplyFixedTemplateValues, onFixedTemplateValueChange, onVariableChange, onEditSkill,
  customPrompts, onApplyCustomPrompt, enabledCustomPromptTasks = [], onAddCustomPromptTask, onRemoveCustomPromptTask, onApplyQuickTemplate, onClearQuickTemplate, onApplyCustomTemplateAssets, onTemplateModeChange, onSaveCustomPrompts,
}: SkillPanelProps) {
  const { t } = useI18n();
  const activeSkill = skills.find(s => s.id === activeSkillId);
  const [showPromptManager, setShowPromptManager] = useState(false);
  const [fixedPurposeFilter, setFixedPurposeFilter] = useState<FixedPurposeFilter>('all');
  const [fixedProductFilter, setFixedProductFilter] = useState<FixedProductCategoryFilter>('all');
  const [fixedPresetStore, setFixedPresetStore] = useState<FixedTemplatePresetStore>(readFixedTemplatePresetStore);
  const [editingFixedPresetTemplate, setEditingFixedPresetTemplate] = useState<FixedTemplateDefinition | null>(null);
  const [openFixedPresetMenuId, setOpenFixedPresetMenuId] = useState<string | null>(null);
  const [previewFixedTemplate, setPreviewFixedTemplate] = useState<FixedTemplateDefinition | null>(null);
  const [templateLibraryTab, setTemplateLibraryTab] = useState<'official' | 'custom' | 'quick'>('official');
  const [smartEnabledTemplateLabels, setSmartEnabledTemplateLabels] = useState<string[]>([]);
  const [presetTaskMenuOpen, setPresetTaskMenuOpen] = useState(false);
  const isFixedMode = promptTemplateMode === 'fixed';
  const isFreeMode = promptTemplateMode === 'free';
  const enabledTemplateLabels = [
    ...enabledCustomPromptTasks.map(prompt => prompt.name),
    ...smartEnabledTemplateLabels,
  ];
  const filteredFixedTemplates = FIXED_TEMPLATES.filter(template =>
    templateMatchesFixedFilters(template, fixedPurposeFilter, fixedProductFilter)
  );
  const applyFixedTemplateValues = (values: Record<string, string>) => {
    Object.entries(values).forEach(([key, value]) => onFixedTemplateValueChange(key, value));
  };
  const applyFixedTemplatePreset = (template: FixedTemplateDefinition, preset: FixedTemplateParamPreset) => {
    onTemplateModeChange('fixed');
    onSelectFixedTemplate(template.id);
    applyFixedTemplateValues(preset.values);
    setOpenFixedPresetMenuId(null);
  };
  const saveFixedTemplatePresets = (
    templateId: string,
    presets: FixedTemplateParamPreset[],
    defaultPresetId?: string,
  ) => {
    const nextStore: FixedTemplatePresetStore = {
      ...fixedPresetStore,
      [templateId]: { presets, defaultPresetId },
    };
    setFixedPresetStore(nextStore);
    writeFixedTemplatePresetStore(nextStore);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Skill selector bar */}
      <div className="flex items-center gap-3 flex-wrap">
        {/* "No skill" option = Free mode */}
        <button
          onClick={() => {
            onTemplateModeChange('free');
            onSelectFixedTemplate(null);
            onSelectSkill(null);
          }}
          className={`min-h-ui-control-md px-5 2xl:px-6 rounded-ui-md text-ui-label 2xl:text-ui-body font-black tracking-normal transition-all shrink-0 ${
            isFreeMode
              ? 'bg-primary/20 text-primary border-line border-primary/30'
              : 'bg-bg-input text-text-main/45 border-line border-border-line/10 hover:text-text-main/75'
          }`}
        >
          {t('skills.freeMode')}
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => { if (isFreeMode) setPresetTaskMenuOpen(previous => !previous); }}
            className={`min-h-ui-control-md border-line rounded-ui-md px-4 text-ui-caption 2xl:text-ui-label font-bold outline-none transition-colors min-w-[180px] max-w-[260px] text-left ${
              isFreeMode
                ? 'bg-bg-input border-primary/20 text-text-main/62 hover:text-text-main focus:border-primary/40'
                : 'bg-bg-input/60 border-border-line/10 text-text-main/25 cursor-not-allowed'
            }`}
            disabled={!isFreeMode}
            title={isFreeMode ? t('skills.applyPresetTitle') : t('skills.freeModeOnly')}
          >
            {t('skills.presetPlaceholder')}
          </button>
          {presetTaskMenuOpen && isFreeMode && (
            <div className="absolute left-0 top-[calc(100%+8px)] z-40 w-[360px] max-w-[82vw] rounded-ui-md border-line border-primary/24 bg-bg-panel p-2 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
              {customPrompts.length === 0 ? (
                <div className="min-h-ui-control-sm flex items-center justify-center rounded-ui-sm bg-bg-input/45 px-3 text-ui-caption font-bold text-text-main/35">
                  {t('skills.emptyPreset')}
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto custom-scrollbar">
                  {customPrompts.map(prompt => {
                    const alreadyAdded = enabledCustomPromptTasks.some(item => item.id === prompt.id);
                    return (
                      <div key={prompt.id} className="mb-1.5 rounded-ui-sm border-line border-border-line/10 bg-bg-input/52 p-2 last:mb-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate text-ui-caption font-black text-text-main/78">{prompt.name}</div>
                            <div className="mt-1 line-clamp-2 text-ui-micro leading-relaxed text-text-main/36">
                              {prompt.content || t('skills.customPrompt.emptyContent')}
                            </div>
                          </div>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              onApplyCustomPrompt(prompt.content);
                              setPresetTaskMenuOpen(false);
                            }}
                            className="min-h-ui-control-sm rounded-ui-md border-line border-primary/20 bg-primary/10 px-3 text-ui-caption font-black text-primary hover:bg-primary/18"
                          >
                            应用
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddCustomPromptTask?.(prompt)}
                            disabled={alreadyAdded}
                            className={`min-h-ui-control-sm rounded-ui-md border-line px-3 text-ui-caption font-black transition-all ${
                              alreadyAdded
                                ? 'border-emerald-400/22 bg-emerald-500/10 text-emerald-300'
                                : 'border-secondary/20 bg-secondary/10 text-secondary hover:bg-secondary/18'
                            }`}
                          >
                            {alreadyAdded ? '已加入' : '加入任务'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        <button
          onClick={() => { if (isFreeMode) setShowPromptManager(true); }}
          className={`min-h-ui-control-md min-w-[44px] px-3 rounded-ui-md border-line transition-all text-ui-label 2xl:text-ui-body shrink-0 ${
            isFreeMode
              ? 'bg-bg-input text-text-main/40 border-border-line/10 hover:text-primary hover:border-primary/30'
              : 'bg-bg-input/60 text-text-main/20 border-border-line/10 cursor-not-allowed'
          }`}
          title={isFreeMode ? t('skills.managePrompts') : t('skills.freeModeOnly')}
          disabled={!isFreeMode}
        >
          ⚙️
        </button>

        <div className="flex items-center rounded-ui-md border-line border-border-line/10 overflow-hidden bg-bg-input shrink-0">
          <button
            onClick={() => {
              onTemplateModeChange('smart');
              onSelectFixedTemplate(null);
              onSelectSkill(null);
            }}
            className={`min-h-ui-control-md px-4 2xl:px-5 text-ui-caption 2xl:text-ui-label font-bold tracking-normal transition-all ${
              promptTemplateMode === 'smart'
                ? 'bg-primary/15 text-primary'
                : 'text-text-main/45 hover:text-text-main/70 hover:bg-white/5'
            }`}
            title={t('skills.smartModeTitle')}
          >
            {t('skills.smartMode')}
          </button>
        </div>

      </div>

      {enabledTemplateLabels.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-ui-md border-line border-emerald-400/16 bg-emerald-500/[0.05] px-3 py-2">
          <span className="text-ui-micro font-black text-emerald-200">已启用模板</span>
          {enabledTemplateLabels.map((label, index) => (
            <span key={`${label}-${index}`} className="max-w-[220px] truncate rounded-full border-line border-emerald-300/18 bg-emerald-500/10 px-2.5 py-1 text-ui-micro font-bold text-emerald-100/82">
              {label}
            </span>
          ))}
        </div>
      )}

      {isFreeMode && enabledCustomPromptTasks.length > 0 && (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {enabledCustomPromptTasks.map(prompt => (
            <div key={prompt.id} className="rounded-ui-md border-line border-emerald-400/18 bg-emerald-500/[0.055] p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-ui-caption font-black text-text-main/82">{prompt.name}</div>
                  <div className="mt-1 line-clamp-2 text-ui-micro leading-relaxed text-text-main/38">
                    {prompt.content || t('skills.customPrompt.emptyContent')}
                  </div>
                </div>
                <span className="shrink-0 rounded-full border-line border-emerald-400/28 bg-emerald-500/12 px-2.5 py-1 text-ui-micro font-black text-emerald-300">
                  已启动
                </span>
              </div>
              <button
                type="button"
                onClick={() => onRemoveCustomPromptTask?.(prompt.id)}
                className="mt-3 min-h-ui-control-sm w-full rounded-ui-md border-line border-border-line/14 bg-bg-panel/62 px-3 text-ui-caption font-bold text-text-main/46 transition-all hover:text-text-main/70"
              >
                移除任务
              </button>
            </div>
          ))}
        </div>
      )}

      {promptTemplateMode === 'smart' && (
        <SmartGenerationPanel
          apiConfig={apiConfig}
          defaultTextModel={textModel}
          defaultImageModel={imageModel}
          currentPromptText={currentPromptText || ''}
          onEnabledTemplateLabelsChange={setSmartEnabledTemplateLabels}
        />
      )}

      {isFixedMode && (
        <div className="rounded-panel border-line border-secondary/15 bg-bg-panel/50 p-4 2xl:p-5 shadow-panel transition-all" style={{ backdropFilter: 'var(--panel-blur)' }}>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="min-w-0">
              <div className="text-ui-body 2xl:text-ui-title-sm font-black tracking-normal text-text-main/78">
                {t('skills.fixedLibraryTitle')}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
            <div className="flex w-fit items-center overflow-hidden rounded-ui-md border-line border-border-line/10 bg-bg-input">
              <button
                onClick={() => setTemplateLibraryTab('official')}
                className={`min-h-ui-control-md px-5 text-ui-caption 2xl:text-ui-label font-black transition-all ${
                  templateLibraryTab === 'official'
                    ? 'bg-secondary/16 text-secondary'
                    : 'text-text-main/45 hover:bg-white/5 hover:text-text-main/72'
                }`}
              >
                {t('skills.templateLibrary.official')}
              </button>
              <button
                onClick={() => setTemplateLibraryTab('custom')}
                className={`min-h-ui-control-md border-l border-border-line/10 px-5 text-ui-caption 2xl:text-ui-label font-black transition-all ${
                  templateLibraryTab === 'custom'
                    ? 'bg-primary/16 text-primary'
                    : 'text-text-main/45 hover:bg-white/5 hover:text-text-main/72'
                }`}
              >
                {t('skills.templateLibrary.custom')}
              </button>
              <button
                onClick={() => setTemplateLibraryTab('quick')}
                className={`min-h-ui-control-md border-l border-border-line/10 px-5 text-ui-caption 2xl:text-ui-label font-black transition-all ${
                  templateLibraryTab === 'quick'
                    ? 'bg-primary/16 text-primary'
                    : 'text-text-main/45 hover:bg-white/5 hover:text-text-main/72'
                }`}
              >
                快捷模板
              </button>
            </div>

            <div className={templateLibraryTab === 'official' ? 'flex flex-col gap-4' : 'hidden'}>
            <div className="flex items-center gap-2 flex-wrap">
              {FIXED_PURPOSE_OPTIONS.map(option => (
                <button
                  key={option.id}
                  onClick={() => setFixedPurposeFilter(option.id)}
                  className={`min-h-ui-control-sm px-4 2xl:px-5 rounded-ui-md text-ui-caption 2xl:text-ui-label font-bold tracking-normal transition-all shrink-0 ${
                    fixedPurposeFilter === option.id
                      ? 'bg-secondary/20 text-secondary border-line border-secondary/30'
                      : 'bg-bg-input text-text-main/45 border-line border-border-line/10 hover:text-text-main/70'
                  }`}
                >
                  {t(option.labelKey)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {FIXED_PRODUCT_OPTIONS.map(option => (
                <button
                  key={option.id}
                  onClick={() => setFixedProductFilter(option.id)}
                  className={`min-h-ui-control-sm px-3.5 2xl:px-4 rounded-ui-md text-ui-caption font-bold tracking-normal transition-all shrink-0 ${
                    fixedProductFilter === option.id
                      ? 'bg-primary/15 text-primary border-line border-primary/30'
                      : 'bg-bg-input/75 text-text-main/42 border-line border-border-line/10 hover:text-text-main/65'
                  }`}
                >
                  {t(option.labelKey)}
                </button>
              ))}
            </div>

            {filteredFixedTemplates.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredFixedTemplates.map(template => {
                  const templateEnabled = enabledFixedTemplateIds.includes(template.id);
                  return (
                  <div
                    key={template.id}
                    onClick={() => {
                      onTemplateModeChange('fixed');
                      onSelectFixedTemplate(template.id);
                    }}
                    className={`group relative rounded-ui-lg border-line p-2.5 text-left transition-all ${
                      templateEnabled
                        ? 'bg-secondary/22 border-secondary/80 shadow-[0_0_0_2px_rgba(var(--color-secondary)/0.22),0_0_26px_rgba(var(--color-secondary)/0.18)]'
                        : 'bg-bg-input/65 border-border-line/10 hover:border-secondary/25 hover:bg-bg-input cursor-pointer'
                    }`}
                    title={template.description}
                  >
                    <button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        onToggleFixedTemplate?.(template.id);
                      }}
                      className={`absolute right-3 top-3 z-10 rounded-full border-line px-2.5 py-1 text-ui-micro font-black transition-all ${
                        templateEnabled
                          ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/22'
                          : 'border-border-line/15 bg-bg-base/85 text-text-main/38 hover:text-text-main/60'
                      }`}
                    >
                      {templateEnabled ? '已启用' : '已关闭'}
                    </button>
                    <div className="w-full text-left">
                      <div className={`relative ${fixedTemplateId === template.id ? 'rounded-ui-md ring-2 ring-secondary/70 ring-offset-2 ring-offset-bg-panel' : ''}`}>
                        <FixedThumbnailPreview template={template} />
                        <button
                          onClick={(event) => {
                            event.stopPropagation();
                            setPreviewFixedTemplate(template);
                          }}
                          className="absolute right-2 bottom-2 min-h-ui-control-sm px-3 rounded-ui-md bg-bg-panel/88 text-text-main/72 border-line border-border-line/25 text-ui-caption font-bold shadow-panel hover:text-secondary hover:border-secondary/35 transition-all"
                          title={t('skills.fixedTemplateView')}
                        >
                          {t('skills.fixedTemplateView')}
                        </button>
                      </div>
                      <div className="mt-3 min-w-0">
                        <div className={`text-center text-ui-label 2xl:text-ui-body font-black tracking-normal truncate ${
                          templateEnabled ? 'text-secondary drop-shadow-[0_0_10px_rgba(var(--color-secondary)/0.45)]' : 'text-text-main/78 group-hover:text-text-main'
                        }`}>
                          {template.name}
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          onToggleFixedTemplate?.(template.id);
                        }}
                        className={`min-h-ui-control-sm rounded-ui-md text-ui-caption font-bold transition-all ${
                          templateEnabled
                            ? 'bg-secondary/20 text-secondary border-line border-secondary/30'
                            : 'bg-bg-input text-text-main/48 border-line border-border-line/10 hover:text-text-main/75'
                        }`}
                      >
                        {templateEnabled ? '已启用' : '已关闭'}
                      </button>
                      <button
                        onClick={(event) => {
                          event.stopPropagation();
                          onTemplateModeChange('fixed');
                          onSelectFixedTemplate(template.id);
                          setEditingFixedPresetTemplate(template);
                        }}
                        className="min-h-ui-control-sm rounded-ui-md bg-primary/12 text-primary border-line border-primary/20 text-ui-caption font-bold hover:bg-primary/20 transition-all"
                      >
                        {t('skills.fixedTemplateSettings')}
                      </button>
                    </div>
                    {openFixedPresetMenuId === template.id && (
                      <div className="absolute left-2.5 right-2.5 top-[calc(100%-10px)] z-20 rounded-ui-md border-line border-secondary/25 bg-bg-panel shadow-2xl p-2 flex flex-col gap-1.5">
                        {(fixedPresetStore[template.id]?.presets || []).length > 0 ? (
                          fixedPresetStore[template.id]?.presets.map(preset => (
                            <button
                              key={preset.id}
                              onClick={() => applyFixedTemplatePreset(template, preset)}
                              className="min-h-ui-control-sm w-full rounded-ui-sm px-3 text-left text-ui-caption font-bold text-text-main/72 bg-bg-input/70 hover:bg-secondary/15 hover:text-secondary transition-all flex items-center gap-2"
                            >
                              <span className="truncate flex-1">{preset.name}</span>
                              {preset.id === fixedPresetStore[template.id]?.defaultPresetId && (
                                <span className="shrink-0 text-ui-micro text-secondary">{t('skills.fixedPresetDefault')}</span>
                              )}
                            </button>
                          ))
                        ) : (
                          <div className="min-h-ui-control-sm flex items-center justify-center rounded-ui-sm bg-bg-input/50 px-3 text-ui-caption text-text-main/38 font-bold">
                            {t('skills.fixedPresetNoSaved')}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            ) : (
              <div className="min-h-[120px] rounded-ui-md border-line border-dashed border-border-line/20 bg-bg-input/40 flex items-center justify-center text-ui-label text-text-main/35 font-bold">
                {t('skills.fixedLibraryEmpty')}
              </div>
            )}

            </div>

            {templateLibraryTab === 'custom' && (
              <CustomTemplateLibrary
                t={t}
                apiConfig={apiConfig}
                textModel={textModel}
                labelMode={labelMode}
                currentPromptText={currentPromptText}
                onApplyTemplate={(template, prompt) => {
                  onTemplateModeChange('free');
                  onSelectFixedTemplate(null);
                  onSelectSkill(null);
                  onApplyCustomTemplateAssets?.(template);
                  onApplyCustomPrompt(prompt);
                }}
              />
            )}

            {templateLibraryTab === 'quick' && (
              <QuickTemplateLibrary
                activeDraft={activeQuickTemplateDraft}
                onApplyTemplate={(draft) => {
                  onApplyQuickTemplate?.(draft);
                }}
                onClearTemplate={onClearQuickTemplate}
              />
            )}

          </div>
        </div>
      )}

      {/* Active skill info + variable form */}
      {promptTemplateMode === 'smart' && activeSkill && (
        <div className="rounded-panel border-line border-secondary/20 bg-bg-panel/60 p-5 2xl:p-6 shadow-panel transition-all" style={{ backdropFilter: 'var(--panel-blur)' }}>
          {/* Skill header */}
          <div className="flex items-center justify-between mb-3.5">
            <div className="flex items-center gap-3">
              <span className="text-2xl 2xl:text-3xl">{activeSkill.icon}</span>
              <div>
                <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main">{activeSkill.name}</div>
                <div className="text-ui-caption text-text-main/45 font-sans">{activeSkill.author} · v{activeSkill.version}</div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onEditSkill(activeSkill)}
                className="min-h-ui-control-sm text-ui-caption px-4 rounded-ui-sm bg-primary/10 text-primary/65 border-line border-primary/20 hover:bg-primary/20 hover:text-primary transition-all font-bold"
                title={t('skills.aiEdit')}
              >
                ✏️ {t('common.actions.edit')}
              </button>
              <span className="min-h-ui-control-sm flex items-center text-ui-caption px-4 rounded-ui-sm bg-secondary/10 text-secondary border-line border-secondary/20 font-bold">{activeSkill.category}</span>
            </div>
          </div>
          <div className="text-ui-caption 2xl:text-ui-body text-text-main/58 mb-4 leading-relaxed">{activeSkill.description}</div>

          {/* Variable form */}
          {activeSkill.variables.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="text-ui-label 2xl:text-ui-body font-black text-tertiary tracking-normal">{t('skills.skillParams')}</div>
              {activeSkill.variables.map(v => {
                // Parse multiselect values from comma-separated string
                const multiValues = v.type === 'multiselect'
                  ? (String(variableValues[v.key] || '')).split(',').filter(Boolean)
                  : [];

                const toggleMulti = (opt: string) => {
                  const current = new Set(multiValues);
                  if (current.has(opt)) current.delete(opt);
                  else current.add(opt);
                  onVariableChange(v.key, Array.from(current).join(','));
                };

                return (
                  <div key={v.key} className="flex flex-col gap-1.5">
                    <label className="text-ui-caption 2xl:text-ui-label text-text-main/65 font-bold flex items-center gap-1">
                      {v.label}
                      {v.required && <span className="text-red-400 text-ui-micro">*</span>}
                      {v.type === 'multiselect' && multiValues.length > 0 && (
                        <span className="ml-auto text-secondary font-bold">
                          {t('skills.selectedCount', { count: multiValues.length })}
                        </span>
                      )}
                      {v.type === 'multiselect' && (
                        <button
                          className="text-ui-micro text-primary/65 hover:text-primary ml-1 transition-colors"
                          onClick={() => {
                            if (multiValues.length === (v.options?.length || 0)) {
                              onVariableChange(v.key, '');
                            } else {
                              onVariableChange(v.key, (v.options || []).join(','));
                            }
                          }}
                        >
                          {multiValues.length === (v.options?.length || 0) ? t('common.actions.clearAll') : t('common.actions.selectAll')}
                        </button>
                      )}
                    </label>

                    {v.description && (
                      <div className="text-ui-caption text-text-main/42 leading-relaxed">
                        {v.description}
                      </div>
                    )}

                    {v.type === 'multiselect' ? (
                      <div className="grid grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-2">
                        {v.options?.map(opt => {
                          const isChecked = multiValues.includes(opt);
                          return (
                            <button
                              key={opt}
                              onClick={() => toggleMulti(opt)}
                              className={`min-h-ui-control-sm px-3 py-2 rounded-ui-md text-ui-caption font-bold tracking-normal transition-all text-left ${
                                isChecked
                                  ? 'bg-secondary/20 text-secondary border-line border-secondary/30'
                                  : 'bg-bg-input text-text-main/40 border-line border-border-line/10 hover:text-text-main/60'
                              }`}
                            >
                              <span className="mr-1.5">{isChecked ? '☑' : '☐'}</span>
                              {opt}
                            </button>
                          );
                        })}
                      </div>
                    ) : v.type === 'select' ? (
                      renderSelect(v, variableValues, onVariableChange, t)
                    ) : v.type === 'textarea' ? (
                      <div className="flex flex-col gap-1.5">
                        <textarea
                          value={variableValues[v.key] ?? v.default ?? ''}
                          onChange={(e) => onVariableChange(v.key, e.target.value)}
                          className="bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors resize-none h-20"
                          placeholder={v.placeholder}
                        />
                      </div>
                    ) : (
                      <input
                        type={v.type === 'number' ? 'number' : 'text'}
                        value={variableValues[v.key] ?? v.default ?? ''}
                        onChange={(e) => onVariableChange(v.key, v.type === 'number' ? Number(e.target.value) : e.target.value)}
                        className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
                        placeholder={v.placeholder}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {editingFixedPresetTemplate && (
        <FixedTemplatePresetModal
          template={editingFixedPresetTemplate}
          presets={fixedPresetStore[editingFixedPresetTemplate.id]?.presets || []}
          defaultPresetId={fixedPresetStore[editingFixedPresetTemplate.id]?.defaultPresetId}
          currentValues={collectFixedTemplateCurrentValues(
            editingFixedPresetTemplate,
            fixedTemplateValuesById[editingFixedPresetTemplate.id] || fixedTemplateValues
          )}
          onClose={() => setEditingFixedPresetTemplate(null)}
          onSavePresets={(presets, defaultPresetId) => saveFixedTemplatePresets(editingFixedPresetTemplate.id, presets, defaultPresetId)}
          onApplyValues={(values) => {
            onTemplateModeChange('fixed');
            onSelectFixedTemplate(editingFixedPresetTemplate.id);
            onApplyFixedTemplateValues?.(editingFixedPresetTemplate.id, values);
            applyFixedTemplateValues(values);
          }}
          t={t}
        />
      )}

      {previewFixedTemplate && (
        <div className="fixed inset-0 z-[998] flex items-center justify-center px-5" onClick={() => setPreviewFixedTemplate(null)}>
          <div className="absolute inset-0 bg-black/68 backdrop-blur-sm" />
          <div
            className="relative w-[760px] max-w-[92vw] rounded-panel border-line border-secondary/30 bg-bg-panel p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
            style={{ backdropFilter: 'var(--panel-blur)' }}
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <div className="min-w-0 text-ui-body 2xl:text-ui-title-sm font-black text-text-main truncate">
                {previewFixedTemplate.name}
              </div>
              <button
                onClick={() => setPreviewFixedTemplate(null)}
                className="min-h-ui-control-sm w-9 rounded-ui-md bg-bg-input text-text-main/45 border-line border-border-line/15 hover:text-text-main/75 transition-all"
              >
                x
              </button>
            </div>
            <div className="mx-auto max-w-[640px]">
              <FixedThumbnailPreview template={previewFixedTemplate} variant="preview" />
            </div>
          </div>
        </div>
      )}

      {/* Custom prompt manager modal */}
      {showPromptManager && (
        <CustomPromptModal
          prompts={customPrompts}
          onSave={onSaveCustomPrompts}
          onClose={() => setShowPromptManager(false)}
          t={t}
        />
      )}
    </div>
  );
}
