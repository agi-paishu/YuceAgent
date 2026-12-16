import { useEffect, useState } from 'react';
import type { ImageInputSourceMode, WorkflowCanvasNode, WorkflowImageInputConfig } from '../../../workflow-types';
import {
  clampImageInputLimit,
  getDefaultImageInputConfig,
  normalizeImageInputConfig,
} from './image-input-utils';

type ImageInputNodeSettingsProps = {
  node: WorkflowCanvasNode;
  config?: WorkflowImageInputConfig;
  labels: {
    title: string;
    subtitle: string;
    sourceMode: string;
    imageMode: string;
    folderMode: string;
    maxImagesPerStyle: string;
    save: string;
    close: string;
    desktopOnly: string;
  };
  onChange: (config: WorkflowImageInputConfig) => void;
  onClose: () => void;
};

export default function ImageInputNodeSettings({
  node,
  config,
  labels,
  onChange,
  onClose,
}: ImageInputNodeSettingsProps) {
  const [draft, setDraft] = useState(() => normalizeImageInputConfig(config));

  useEffect(() => {
    setDraft(normalizeImageInputConfig(config));
  }, [node.id, config]);

  const updateConfig = (next: Partial<WorkflowImageInputConfig>) => {
    setDraft(current => ({
      ...current,
      ...next,
    }));
  };

  const handleModeChange = (sourceMode: ImageInputSourceMode) => {
    updateConfig({
      sourceMode,
      ...(sourceMode === 'image'
        ? { folderScanError: undefined }
        : {}),
    });
  };

  const handleLimitChange = (value: number) => {
    const maxImagesPerStyle = clampImageInputLimit(value);
    updateConfig({
      maxImagesPerStyle,
      imagePaths: (draft.imagePaths || []).slice(0, maxImagesPerStyle),
    });
  };

  const handleSave = () => {
    onChange(draft || getDefaultImageInputConfig());
    onClose();
  };

  return (
    <div className="absolute right-6 top-6 z-20 w-[360px] rounded-ui-lg border-line border-primary/22 bg-bg-panel/90 p-4 shadow-2xl" style={{ backdropFilter: 'var(--panel-blur)' }}>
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
              ['image', labels.imageMode],
              ['folder', labels.folderMode],
            ] as Array<[ImageInputSourceMode, string]>).map(([value, label]) => (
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

        <label className="flex flex-col gap-2">
          <span className="text-ui-caption font-black text-text-main/58">{labels.maxImagesPerStyle}</span>
          <input
            type="number"
            min={1}
            max={5}
            value={draft.maxImagesPerStyle}
            onChange={event => handleLimitChange(Number(event.target.value))}
            className="min-h-ui-control-md rounded-ui-md border-line border-border-line/14 bg-bg-input px-3.5 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-primary/38"
          />
        </label>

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
