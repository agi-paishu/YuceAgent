import { useState } from 'react';
import { isFixedTemplateFieldVisible, type FixedTemplateDefinition } from '../../data/fixed-templates';

type TranslateFn = (key: string, values?: Record<string, string | number | boolean | null | undefined>) => string;

export interface FixedTemplateParamPreset {
  id: string;
  name: string;
  values: Record<string, string>;
  updatedAt: number;
}

interface FixedTemplatePresetModalProps {
  template: FixedTemplateDefinition;
  presets: FixedTemplateParamPreset[];
  defaultPresetId?: string;
  currentValues: Record<string, string>;
  onClose: () => void;
  onSavePresets: (presets: FixedTemplateParamPreset[], defaultPresetId?: string) => void;
  onApplyValues: (values: Record<string, string>) => void;
  t: TranslateFn;
}

const createPresetId = () => `ftp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
const CUSTOM_SELECT_VALUE = '自定义';

function getInitialPresetId(presets: FixedTemplateParamPreset[], defaultPresetId?: string) {
  if (defaultPresetId && presets.some(preset => preset.id === defaultPresetId)) return defaultPresetId;
  return presets[0]?.id || '';
}

function buildCurrentValues(template: FixedTemplateDefinition, values: Record<string, string>) {
  const result: Record<string, string> = {};
  for (const field of template.fields) {
    if (field.type === 'select') {
      const rawValue = values[field.key] || field.default || '';
      const options = field.options || [];
      const isKnownOption = !rawValue || options.includes(rawValue);
      result[field.key] = isKnownOption ? rawValue : CUSTOM_SELECT_VALUE;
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

function normalizeDraftValues(template: FixedTemplateDefinition, values: Record<string, string>) {
  return buildCurrentValues(template, values);
}

export function FixedTemplatePresetModal({
  template,
  presets,
  defaultPresetId,
  currentValues,
  onClose,
  onSavePresets,
  onApplyValues,
  t,
}: FixedTemplatePresetModalProps) {
  const initialPresetId = getInitialPresetId(presets, defaultPresetId);
  const initialPreset = presets.find(preset => preset.id === initialPresetId);
  const [selectedPresetId, setSelectedPresetId] = useState(initialPresetId);
  const [draftName, setDraftName] = useState(initialPreset?.name || t('skills.fixedPresetCurrentDraft'));
  const [draftValues, setDraftValues] = useState<Record<string, string>>(
    initialPreset ? normalizeDraftValues(template, initialPreset.values) : buildCurrentValues(template, currentValues)
  );

  const selectedPreset = presets.find(preset => preset.id === selectedPresetId);

  const updateDraftValue = (key: string, value: string) => {
    setDraftValues(prev => ({ ...prev, [key]: value }));
  };

  const handleSelectPreset = (id: string) => {
    const preset = presets.find(item => item.id === id);
    setSelectedPresetId(id);
    if (preset) {
      setDraftName(preset.name);
      setDraftValues(normalizeDraftValues(template, preset.values));
    }
  };

  const savePreset = () => {
    const name = draftName.trim() || t('skills.fixedPresetUnnamed');
    const now = Date.now();
    if (selectedPreset) {
      const nextPresets = presets.map(preset =>
        preset.id === selectedPreset.id
          ? { ...preset, name, values: draftValues, updatedAt: now }
          : preset
      );
      onSavePresets(nextPresets, defaultPresetId);
      return selectedPreset.id;
    }

    const newPreset: FixedTemplateParamPreset = {
      id: createPresetId(),
      name,
      values: draftValues,
      updatedAt: now,
    };
    const nextPresets = [...presets, newPreset];
    onSavePresets(nextPresets, defaultPresetId || newPreset.id);
    setSelectedPresetId(newPreset.id);
    return newPreset.id;
  };

  const saveAsPreset = () => {
    const newPreset: FixedTemplateParamPreset = {
      id: createPresetId(),
      name: draftName.trim() || t('skills.fixedPresetNewName'),
      values: draftValues,
      updatedAt: Date.now(),
    };
    const nextPresets = [...presets, newPreset];
    onSavePresets(nextPresets, defaultPresetId || newPreset.id);
    setSelectedPresetId(newPreset.id);
    setDraftName(newPreset.name);
  };

  const setAsDefault = () => {
    const presetId = selectedPresetId || savePreset();
    onSavePresets(
      selectedPreset
        ? presets
        : [...presets, { id: presetId, name: draftName.trim() || t('skills.fixedPresetUnnamed'), values: draftValues, updatedAt: Date.now() }],
      presetId
    );
    setSelectedPresetId(presetId);
  };

  const deletePreset = () => {
    if (!selectedPreset) return;
    const nextPresets = presets.filter(preset => preset.id !== selectedPreset.id);
    const nextDefaultId = defaultPresetId === selectedPreset.id ? nextPresets[0]?.id : defaultPresetId;
    onSavePresets(nextPresets, nextDefaultId);
    const nextSelected = nextPresets.find(preset => preset.id === nextDefaultId) || nextPresets[0];
    setSelectedPresetId(nextSelected?.id || '');
    setDraftName(nextSelected?.name || t('skills.fixedPresetCurrentDraft'));
    setDraftValues(nextSelected ? normalizeDraftValues(template, nextSelected.values) : buildCurrentValues(template, currentValues));
  };

  const applyValues = () => {
    onApplyValues(draftValues);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[999] flex items-center justify-center px-4" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div
        className="relative w-[760px] max-w-[96vw] max-h-[86vh] rounded-panel border-line border-secondary/30 bg-bg-panel shadow-2xl flex flex-col overflow-hidden"
        onClick={(event) => event.stopPropagation()}
        style={{ backdropFilter: 'var(--panel-blur)' }}
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-border-line/15">
          <div className="min-w-0">
            <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main truncate">
              {t('skills.fixedPresetTitle', { name: template.name })}
            </div>
            <div className="mt-1 text-ui-caption text-text-main/45 leading-relaxed">
              {t('skills.fixedPresetSubtitle')}
            </div>
          </div>
          <button onClick={onClose} className="text-text-main/35 hover:text-text-main/70 text-xl transition-colors">
            x
          </button>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar p-5 flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_1fr] gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption 2xl:text-ui-label text-text-main/62 font-bold">
                {t('skills.fixedPresetSelect')}
              </span>
              <select
                value={selectedPresetId}
                onChange={(event) => handleSelectPreset(event.target.value)}
                className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
              >
                <option value="">{t('skills.fixedPresetUseCurrent')}</option>
                {presets.map(preset => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}{preset.id === defaultPresetId ? ` · ${t('skills.fixedPresetDefault')}` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption 2xl:text-ui-label text-text-main/62 font-bold">
                {t('skills.fixedPresetName')}
              </span>
              <input
                value={draftName}
                onChange={(event) => setDraftName(event.target.value)}
                className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
                placeholder={t('skills.fixedPresetNamePlaceholder')}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {template.fields.filter(field => isFixedTemplateFieldVisible(field, draftValues, template.fields)).map(field => {
              const isEnabled = draftValues[`__enabled_${field.key}`] === '1';
              const isSmart = draftValues[`__smart_${field.key}`] === '1';
              const isCustomSelect = field.type === 'select' && draftValues[field.key] === CUSTOM_SELECT_VALUE;
              return (
                <div key={field.key} className={`flex flex-col gap-1.5 ${field.enableToggle && !isEnabled ? 'opacity-60' : ''}`}>
                  <label className="text-ui-caption 2xl:text-ui-label text-text-main/65 font-bold flex items-center gap-2 flex-wrap">
                    <span className="mr-auto">
                      {field.label}
                      {field.required && <span className="text-red-400 text-ui-micro ml-1">*</span>}
                    </span>
                    {field.enableToggle && (
                      <>
                        <span className="flex items-center gap-1 text-ui-micro text-text-main/45">
                          <input
                            type="checkbox"
                            checked={isEnabled}
                            onChange={(event) => {
                              updateDraftValue(`__enabled_${field.key}`, event.target.checked ? '1' : '');
                              if (!event.target.checked) updateDraftValue(`__smart_${field.key}`, '');
                            }}
                            className="w-3 h-3 rounded accent-secondary cursor-pointer"
                          />
                          {t('skills.enable')}
                        </span>
                        <span className="flex items-center gap-1 text-ui-micro text-secondary/75">
                          <input
                            type="checkbox"
                            checked={isSmart}
                            onChange={(event) => {
                              updateDraftValue(`__smart_${field.key}`, event.target.checked ? '1' : '');
                              if (event.target.checked) updateDraftValue(`__enabled_${field.key}`, '1');
                            }}
                            className="w-3 h-3 rounded accent-secondary cursor-pointer"
                          />
                          {t('skills.smartExtract')}
                        </span>
                      </>
                    )}
                  </label>
                  {field.type === 'select' ? (
                    <div className="flex flex-col gap-2">
                      <select
                        value={draftValues[field.key] || field.default || ''}
                        onChange={(event) => updateDraftValue(field.key, event.target.value)}
                        className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
                        disabled={field.enableToggle && (!isEnabled || isSmart)}
                      >
                        {(field.options || []).map(option => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                      </select>
                      {isCustomSelect && (
                        <input
                          type="text"
                          value={draftValues[`__custom_${field.key}`] || ''}
                          onChange={(event) => updateDraftValue(`__custom_${field.key}`, event.target.value)}
                          className="min-h-ui-control-md bg-bg-input border-line border-secondary/30 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
                          placeholder={t('skills.fixedPresetCustomPlaceholder')}
                        />
                      )}
                    </div>
                  ) : field.type === 'textarea' ? (
                    <textarea
                      value={draftValues[field.key] || ''}
                      onChange={(event) => updateDraftValue(field.key, event.target.value)}
                      className="bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors resize-none h-24"
                      placeholder={isSmart ? t('skills.smartPlaceholder') : field.placeholder}
                      disabled={field.enableToggle && (!isEnabled || isSmart)}
                    />
                  ) : (
                    <input
                      type="text"
                      value={draftValues[field.key] || ''}
                      onChange={(event) => updateDraftValue(field.key, event.target.value)}
                      className="min-h-ui-control-md bg-bg-input border-line border-border-line/20 rounded-ui-md px-3.5 py-2.5 text-text-main text-ui-caption 2xl:text-ui-label outline-none focus:border-secondary/50 transition-colors"
                      placeholder={isSmart ? t('skills.smartPlaceholder') : field.placeholder}
                      disabled={field.enableToggle && (!isEnabled || isSmart)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-5 py-4 border-t border-border-line/15 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={savePreset}
              className="min-h-ui-control-sm px-4 rounded-ui-md bg-primary/15 text-primary border-line border-primary/25 text-ui-caption font-bold hover:bg-primary/20 transition-all"
            >
              {selectedPreset ? t('skills.fixedPresetSave') : t('skills.fixedPresetCreate')}
            </button>
            <button
              onClick={saveAsPreset}
              className="min-h-ui-control-sm px-4 rounded-ui-md bg-bg-input text-text-main/58 border-line border-border-line/15 text-ui-caption font-bold hover:text-text-main/80 transition-all"
            >
              {t('skills.fixedPresetSaveAs')}
            </button>
            <button
              onClick={setAsDefault}
              className="min-h-ui-control-sm px-4 rounded-ui-md bg-secondary/10 text-secondary border-line border-secondary/20 text-ui-caption font-bold hover:bg-secondary/20 transition-all"
            >
              {t('skills.fixedPresetSetDefault')}
            </button>
            <button
              onClick={deletePreset}
              disabled={!selectedPreset}
              className="min-h-ui-control-sm px-4 rounded-ui-md bg-red-500/10 text-red-300/75 border-line border-red-400/15 text-ui-caption font-bold hover:bg-red-500/18 disabled:opacity-35 disabled:cursor-not-allowed transition-all"
            >
              {t('common.actions.delete')}
            </button>
          </div>

          <button
            onClick={applyValues}
            className="min-h-ui-control-md px-5 rounded-ui-md bg-gradient-to-r from-primary to-secondary text-white text-ui-label font-black shadow-btn hover:opacity-90 transition-all"
          >
            {t('skills.fixedPresetApply')}
          </button>
        </div>
      </div>
    </div>
  );
}
