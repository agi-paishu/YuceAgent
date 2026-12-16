import type { WorkflowVideoInputConfig } from '../../../workflow-types';

export const normalizeVideoInputConfig = (
  config?: WorkflowVideoInputConfig,
): WorkflowVideoInputConfig => ({
  sourceMode: config?.sourceMode || 'douyin',
  douyinUrl: config?.douyinUrl || '',
  videoFilePath: config?.videoFilePath || '',
  parsedVideoPath: config?.parsedVideoPath || '',
  parsedVideoFileName: config?.parsedVideoFileName || '',
});

const getPathLeaf = (value?: string) => {
  if (!value) return '';
  const normalized = value.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[/\\]+/).filter(Boolean);
  return parts.at(-1) || normalized;
};

export const createVideoInputSummary = (
  config: WorkflowVideoInputConfig,
  labels: {
    douyinSummary: string;
    fileSummary: string;
    emptySummary: string;
  },
) => {
  if (config.sourceMode === 'file') {
    return config.videoFilePath
      ? labels.fileSummary.replace('{file}', getPathLeaf(config.videoFilePath))
      : labels.emptySummary;
  }
  if (config.parsedVideoPath) {
    return labels.fileSummary.replace('{file}', config.parsedVideoFileName || getPathLeaf(config.parsedVideoPath));
  }
  return (config.douyinUrl || '').trim()
    ? labels.douyinSummary
    : labels.emptySummary;
};
