import { useState } from 'react';
import type { ClothingTryOnPromptDraft } from './quick-template-prompts';

const createClothingTryOnDraft = (): ClothingTryOnPromptDraft => ({
  productName: '',
  backgroundMode: 'keep',
  poseMode: 'keep',
  customContent: '',
});

function SegmentedField<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Array<{ value: Value; label: string; description: string }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  return (
    <div className="rounded-ui-md border-line border-border-line/12 bg-bg-input/38 p-3">
      <div className="mb-2 text-ui-caption font-black text-text-main/62">{label}</div>
      <div className="grid grid-cols-1 gap-2">
        {options.map(option => {
          const isActive = option.value === value;
          return (
            <button
              key={option.value}
              type="button"
              onClick={() => onChange(option.value)}
              className={`rounded-ui-md border-line px-3 py-2.5 text-left transition-all ${
                isActive
                  ? 'border-primary/35 bg-primary/12 text-primary'
                  : 'border-border-line/12 bg-bg-panel/60 text-text-main/58 hover:border-border-line/24 hover:text-text-main/74'
              }`}
            >
              <span className="block text-ui-caption font-black">{option.label}</span>
              <span className="mt-1 block text-ui-micro leading-relaxed text-text-main/36">
                {option.description}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function QuickTemplateLibrary({
  activeDraft,
  onApplyTemplate,
  onClearTemplate,
}: {
  activeDraft?: ClothingTryOnPromptDraft | null;
  onApplyTemplate?: (draft: ClothingTryOnPromptDraft) => void;
  onClearTemplate?: () => void;
}) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [draft, setDraft] = useState<ClothingTryOnPromptDraft>(() => activeDraft || createClothingTryOnDraft());
  const [savedNotice, setSavedNotice] = useState('');
  const appliedDraft = activeDraft || null;
  const backgroundLabel = (appliedDraft || draft).backgroundMode === 'auto' ? '自动背景' : '保留背景';
  const poseLabel = (appliedDraft || draft).poseMode === 'auto' ? '自动变化' : '保留姿势';

  const updateDraft = <Key extends keyof ClothingTryOnPromptDraft>(key: Key, value: ClothingTryOnPromptDraft[Key]) => {
    setDraft(previous => ({ ...previous, [key]: value }));
    setSavedNotice('');
  };

  const resetDraft = () => {
    setDraft(createClothingTryOnDraft());
    setSavedNotice('');
  };

  const applyDraft = () => {
    onApplyTemplate?.(draft);
    setSavedNotice('服装换装模板已启用，生成时会自动合成内置提示词。');
    setIsSettingsOpen(false);
  };

  const toggleEnabled = () => {
    if (appliedDraft) {
      onClearTemplate?.();
      setSavedNotice('服装换装模板已关闭。');
      return;
    }
    onApplyTemplate?.(draft);
    setSavedNotice('服装换装模板已启用，生成时会自动合成内置提示词。');
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main/78">
            快捷模板
          </div>
        </div>
      </div>

      {savedNotice && (
        <div className="rounded-ui-md border-line border-primary/20 bg-primary/10 px-3 py-2 text-ui-caption font-bold text-primary">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div
          className={`rounded-ui-md border-line p-3 text-left transition-all ${
            appliedDraft
              ? 'border-secondary/55 bg-secondary/16 shadow-[0_0_0_2px_rgba(var(--color-secondary)/0.18)]'
              : 'border-border-line/10 bg-bg-input/65 hover:border-secondary/25 hover:bg-bg-input'
          }`}
        >
          <div className="block w-full text-left">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(true)}
                className="min-w-0 text-left text-ui-label 2xl:text-ui-body font-black text-text-main/82 hover:text-text-main"
              >
                服装换装模板
              </button>
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  toggleEnabled();
                }}
                className={`shrink-0 rounded-full border-line px-2.5 py-1 text-ui-micro font-black transition-all ${
                  appliedDraft
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/22'
                    : 'border-border-line/15 bg-bg-base text-text-main/35 hover:text-text-main/55'
                }`}
              >
                {appliedDraft ? '已启用' : '已关闭'}
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <span className="truncate rounded-ui-sm bg-bg-panel/55 px-3 py-2 text-center text-ui-caption font-bold text-text-main/50">
              {appliedDraft?.productName?.trim() || draft.productName.trim() || '自动识别产品'}
            </span>
            <span className="truncate rounded-ui-sm bg-bg-panel/55 px-3 py-2 text-center text-ui-caption font-bold text-text-main/50">
              {backgroundLabel} · {poseLabel}
            </span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="min-h-ui-control-sm rounded-ui-md border-line border-primary/25 bg-primary/12 text-ui-caption font-black text-primary transition-all hover:bg-primary/20"
            >
              设置
            </button>
            <button
              type="button"
              onClick={toggleEnabled}
              className={`min-h-ui-control-sm rounded-ui-md border-line px-3 text-ui-caption font-black transition-all ${
                appliedDraft
                  ? 'border-emerald-400/22 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/16'
                  : 'border-border-line/15 bg-bg-panel/70 text-text-main/45 hover:text-text-main/70'
              }`}
            >
              {appliedDraft ? '已启用' : '已关闭'}
            </button>
          </div>
        </div>
      </div>

      {isSettingsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/58 px-4 py-6"
          onClick={() => setIsSettingsOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="服装换装模板设置"
        >
          <div
            className="max-h-[86vh] w-full max-w-2xl overflow-y-auto rounded-panel border-line border-primary/20 bg-bg-panel p-5 shadow-2xl custom-scrollbar"
            style={{ backdropFilter: 'var(--panel-blur)' }}
            onClick={event => event.stopPropagation()}
          >
            <div className="mb-4 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-ui-title-sm font-black text-text-main">
                  服装换装模板设置
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="min-h-ui-control-sm w-9 rounded-ui-md border-line border-border-line/15 bg-bg-input text-ui-body font-black text-text-main/48 transition-all hover:text-text-main/78"
                aria-label="关闭设置"
              >
                ×
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="md:col-span-2 flex flex-col gap-2">
                <span className="text-ui-caption font-black text-text-main/62">产品名称</span>
                <input
                  type="text"
                  value={draft.productName}
                  onChange={event => updateDraft('productName', event.target.value)}
                  className="min-h-ui-control-md rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 py-2.5 text-ui-label text-text-main outline-none transition-colors focus:border-primary/45"
                  placeholder="例如：早春新中式双面羊绒大衣"
                  autoFocus
                />
              </label>

              <SegmentedField
                label="背景设置"
                value={draft.backgroundMode}
                onChange={value => updateDraft('backgroundMode', value)}
                options={[
                  { value: 'keep', label: '保留背景', description: '保留原人物图背景。' },
                  { value: 'auto', label: '自动背景', description: '由模型按服装风格自动生成背景。' },
                ]}
              />
              <SegmentedField
                label="姿势设置"
                value={draft.poseMode}
                onChange={value => updateDraft('poseMode', value)}
                options={[
                  { value: 'keep', label: '保留姿势', description: '保留原人物动作和站姿。' },
                  { value: 'auto', label: '自动变化', description: '由模型按服装展示自动调整姿势。' },
                ]}
              />

              <label className="md:col-span-2 flex flex-col gap-2">
                <span className="text-ui-caption font-black text-text-main/62">自定义内容</span>
                <textarea
                  value={draft.customContent}
                  onChange={event => updateDraft('customContent', event.target.value)}
                  className="h-32 resize-none rounded-ui-md border-line border-border-line/20 bg-bg-input px-3.5 py-3 text-ui-label leading-relaxed text-text-main outline-none transition-colors focus:border-primary/45 custom-scrollbar"
                  placeholder="补充换装细节、人物要求、服装展示重点或禁止事项。"
                />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={resetDraft}
                className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-input px-4 text-ui-caption font-bold text-text-main/52 transition-all hover:text-text-main/78"
              >
                清空
              </button>
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-input px-4 text-ui-caption font-bold text-text-main/52 transition-all hover:text-text-main/78"
              >
                取消
              </button>
              <button
                type="button"
                onClick={applyDraft}
                className="min-h-ui-control-sm rounded-ui-md border-line border-primary/30 bg-primary/16 px-5 text-ui-caption font-black text-primary transition-all hover:bg-primary/24"
              >
                应用模板
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
