import type { WorkflowParameterInputConfig } from '../../../workflow-types';

export const getDefaultParameterInputConfig = (): WorkflowParameterInputConfig => ({
  sourceMode: 'text',
  textValue: '',
  txtFilePaths: [],
});

export const normalizeParameterInputConfig = (
  config?: WorkflowParameterInputConfig,
): WorkflowParameterInputConfig => ({
  ...getDefaultParameterInputConfig(),
  ...config,
  textValue: config?.textValue || '',
  txtFilePaths: config?.txtFilePaths || [],
  txtFileCount: config?.txtFileCount ?? config?.txtFilePaths?.length ?? 0,
});

export const createParameterInputSummary = (
  config: WorkflowParameterInputConfig,
  labels: {
    textSummary: string;
    textFilledSummary: string;
    folderSummary: string;
    folderSelectedSummary: string;
  },
) => {
  if (config.sourceMode === 'folder') {
    if (config.folderPath) {
      return labels.folderSelectedSummary.replace('{count}', String(config.txtFileCount || 0));
    }
    return labels.folderSummary;
  }
  const charCount = (config.textValue || '').trim().length;
  if (charCount > 0) {
    return labels.textFilledSummary.replace('{count}', String(charCount));
  }
  return labels.textSummary;
};
