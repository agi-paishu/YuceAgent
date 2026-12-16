import type { WorkflowImageInputConfig, WorkflowSaveFileConfig } from '../../../workflow-types';

export type SaveFileSummaryLabels = {
  emptySummary: string;
  imageModeSummary: string;
  folderModeSummary: string;
};

export const normalizeSaveFileConfig = (config?: Partial<WorkflowSaveFileConfig>): WorkflowSaveFileConfig => ({
  outputDir: config?.outputDir?.trim() || undefined,
});

export const createSaveFileSummary = (
  config: WorkflowSaveFileConfig,
  productInput: WorkflowImageInputConfig | undefined,
  labels: SaveFileSummaryLabels,
) => {
  if (!config.outputDir) return labels.emptySummary;
  const template = productInput?.sourceMode === 'folder'
    ? labels.folderModeSummary
    : labels.imageModeSummary;
  return template.replace('{path}', config.outputDir);
};
