import type { WorkflowImageSmartAnalysisConfig } from '../../../workflow-types';

export type ImageSmartAnalysisSummaryLabels = {
  emptySummary: string;
  filledSummary: string;
};

export const parseWorkflowTextModels = (models?: string) => (
  (models || '')
    .split(',')
    .map(model => model.trim())
    .filter(Boolean)
);

export const getDefaultImageSmartAnalysisConfig = (models?: string): WorkflowImageSmartAnalysisConfig => ({
  textModel: parseWorkflowTextModels(models)[0] || '',
  instruction: '',
});

export const normalizeImageSmartAnalysisConfig = (
  config?: Partial<WorkflowImageSmartAnalysisConfig>,
  models?: string,
): WorkflowImageSmartAnalysisConfig => {
  const defaultConfig = getDefaultImageSmartAnalysisConfig(models);
  return {
    textModel: config?.textModel || defaultConfig.textModel,
    instruction: config?.instruction || '',
  };
};

export const createImageSmartAnalysisSummary = (
  config: WorkflowImageSmartAnalysisConfig,
  labels: ImageSmartAnalysisSummaryLabels,
) => {
  const instructionChars = (config.instruction || '').trim().length;
  if (!instructionChars) return labels.emptySummary;
  return labels.filledSummary
    .replace('{count}', String(instructionChars))
    .replace('{model}', config.textModel || '-');
};

export const buildImageSmartAnalysisPrompt = (config: WorkflowImageSmartAnalysisConfig, inputText: string) => (
  [
    config.instruction.trim(),
    inputText.trim() ? `\n【上游输入内容】\n${inputText.trim()}` : '',
  ].filter(Boolean).join('\n')
);
