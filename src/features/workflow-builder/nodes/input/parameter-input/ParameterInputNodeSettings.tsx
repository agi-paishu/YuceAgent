import { useEffect, useState } from 'react';
import type { ParameterInputSourceMode, WorkflowCanvasNode, WorkflowParameterInputConfig } from '../../../workflow-types';
import { getDefaultParameterInputConfig, normalizeParameterInputConfig } from './parameter-input-utils';

type ParameterInputNodeSettingsProps = {
  node: WorkflowCanvasNode;
  config?: WorkflowParameterInputConfig;
  labels: {
    title: string;
    subtitle: string;
    sourceMode: string;
    textMode: string;
    folderMode: string;
    save: string;
    close: string;
    desktopOnly: string;
  };
  onChange: (config: WorkflowParameterInputConfig) => void;
  onClose: () => void;
};

export default function ParameterInputNodeSettings({
  node,
  config,
  labels,
  onChange,
  onClose,
}: ParameterInputNodeSettingsProps) {
  const [draft, setDraft] = useState(() => normalizeParameterInputConfig(config));

  useEffect(() => {
    setDraft(normalizeParameterInputConfig(config));
  }, [node.id, config]);

  const updateConfig = (next: Partial<WorkflowParameterInputConfig>) => {
    setDraft(current => ({
      ...current,
      ...next,
    }));
  };

  const handleModeChange = (sourceMode: ParameterInputSourceMode) => {
    updateConfig({
      sourceMode,
      ...(sourceMode === 'text' ? { folderScanError: undefined } : {}),
    });
  };

  const handleSave = () => {
    onChange(draft || getDefaultParameterInputConfig());
    onClose();
  };

  return (
    <div className="absolute right-6 top-6 z-20 w-[380px] rounded-ui-lg border-line border-primary/22 bg-bg-panel/90 p-4 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-ui-label font-black text-text-main/86">{labels.title}</div>
          <div className="mt-1 text-ui-micro leading-relaxed text-text-main/42">{labels.subtitle}</div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-ui-control-sm w-8 rounded-ui-md border-line border-border-line/15 bg-bg-input text-ui-caption font-black text-text-main/45 transition-all hover:text-text-main/75"
          aria-label={labels.close}
        >
          ×
        </button>
      </div>

      <div className="mt-4 flex flex-col gap-3">
        <div>
          <div className="mb-2 text-ui-caption font-black text-text-main/58">{labels.sourceMode}</div>
          <div className="grid grid-cols-2 gap-2">
            {([
              ['text', labels.textMode],
              ['folder', labels.folderMode],
            ] as Array<[ParameterInputSourceMode, string]>).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => handleModeChange(value)}
                className={`min-h-ui-control-sm rounded-ui-md border-line px-3 text-ui-caption font-black transition-all ${
                  draft.sourceMode === value
                    ? 'border-primary/35 bg-primary/14 text-primary'
                    : 'border-border-line/12 bg-bg-input/65 text-text-main/45 hover:text-text-main/70'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={handleSave}
          className="min-h-ui-control-md rounded-ui-md border-line border-primary/30 bg-primary/14 px-4 text-ui-caption font-black text-primary transition-all hover:bg-primary/22"
        >
          {labels.save}
        </button>
        <div className="text-ui-micro leading-relaxed text-text-main/32">{labels.desktopOnly}</div>
      </div>
    </div>
  );
}
