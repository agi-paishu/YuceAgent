export type ArkTaskStatus = 'queued' | 'running' | 'retrying' | 'success' | 'failed';
export type ArkSaveStatus = 'pending' | 'saving' | 'saved' | 'failed';

export type ArkGenerationTask = {
  id: string;
  taskId: string;
  keyFingerprint: string;
  prompt: string;
  compiledPrompt: string;
  model: string;
  ratio: string;
  duration: number;
  generateAudio: boolean;
  webSearch: boolean;
  status: ArkTaskStatus;
  createdAtIso: string;
  lastCheckedAt?: string;
  videoUrl?: string;
  error?: string;
  providerTerminal?: boolean;
  outputDir: string;
  localFilePath?: string;
  saveStatus: ArkSaveStatus;
  saveError?: string;
};

export type ArkPromptReference = {
  kind: 'image' | 'video' | 'audio';
  remoteUrl: string;
};

export type CompiledArkPrompt = {
  text: string;
  invalidMentions: string[];
};

export const ARK_TASK_STORAGE_KEY = 'guang.ark-seedance.tasks.v1';

const taskStatuses = new Set<ArkTaskStatus>(['queued', 'running', 'retrying', 'success', 'failed']);

export const readArkTasks = (): ArkGenerationTask[] => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(ARK_TASK_STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.flatMap((value): ArkGenerationTask[] => {
      if (!value || typeof value !== 'object') return [];
      const item = value as Partial<ArkGenerationTask>;
      if (!item.id || !item.taskId || !item.createdAtIso || !item.model || !item.keyFingerprint) return [];
      const status = taskStatuses.has(item.status as ArkTaskStatus) ? item.status as ArkTaskStatus : 'retrying';
      const normalized: ArkGenerationTask = {
        id: item.id,
        taskId: item.taskId,
        keyFingerprint: item.keyFingerprint,
        prompt: typeof item.prompt === 'string' ? item.prompt : '',
        compiledPrompt: typeof item.compiledPrompt === 'string' ? item.compiledPrompt : '',
        model: item.model,
        ratio: typeof item.ratio === 'string' ? item.ratio : 'adaptive',
        duration: Number.isInteger(item.duration) ? item.duration as number : 5,
        generateAudio: item.generateAudio !== false,
        webSearch: item.webSearch === true,
        status,
        createdAtIso: item.createdAtIso,
        lastCheckedAt: item.lastCheckedAt,
        videoUrl: item.videoUrl,
        error: item.error,
        providerTerminal: item.providerTerminal,
        outputDir: typeof item.outputDir === 'string' ? item.outputDir : '',
        localFilePath: typeof item.localFilePath === 'string' ? item.localFilePath : undefined,
        saveStatus: ['pending', 'saving', 'saved', 'failed'].includes(String(item.saveStatus))
          ? item.saveStatus as ArkSaveStatus
          : item.localFilePath ? 'saved' : 'pending',
        saveError: typeof item.saveError === 'string' ? item.saveError : undefined,
      };
      if (!normalized.videoUrl && !normalized.providerTerminal) normalized.status = 'retrying';
      return [normalized];
    }).slice(0, 100);
  } catch {
    return [];
  }
};

export const arkPollingDelay = (createdAtIso: string, consecutiveErrors: number) => {
  if (consecutiveErrors > 0) return Math.min(60_000, 5_000 * 2 ** Math.min(consecutiveErrors - 1, 4));
  const age = Date.now() - new Date(createdAtIso).getTime();
  if (age < 10 * 60_000) return 3_000;
  if (age < 60 * 60_000) return 10_000;
  if (age < 6 * 60 * 60_000) return 30_000;
  return 60_000;
};

const recordValue = (value: unknown): Record<string, unknown> | null => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null
);

const nestedRecord = (value: unknown, key: string) => recordValue(recordValue(value)?.[key]);

export const parseArkTaskResponse = (raw: unknown) => {
  const root = recordValue(raw);
  const status = String(root?.status || '').toLowerCase();
  const content = nestedRecord(raw, 'content');
  const errorValue = root?.error;
  const errorRecord = recordValue(errorValue);
  const error = typeof errorValue === 'string'
    ? errorValue
    : String(errorRecord?.message || root?.message || '');
  return {
    status,
    videoUrl: typeof content?.video_url === 'string' ? content.video_url : '',
    error,
    terminalSuccess: status === 'succeeded',
    terminalFailure: ['failed', 'cancelled', 'expired'].includes(status),
  };
};

const mentionDefinitions = [
  { kind: 'image' as const, labels: ['图片', 'Image'] },
  { kind: 'video' as const, labels: ['视频', 'Video'] },
  { kind: 'audio' as const, labels: ['音频', 'Audio'] },
];

export const compileArkPrompt = (prompt: string, references: ArkPromptReference[]): CompiledArkPrompt => {
  const invalidMentions: string[] = [];
  let text = prompt;
  mentionDefinitions.forEach(definition => {
    const available = references.filter(reference => reference.kind === definition.kind).length;
    definition.labels.forEach(label => {
      const pattern = new RegExp(`@${label}\\s*(\\d+)`, 'gi');
      text = text.replace(pattern, (_match, rawIndex: string) => {
        const index = Number(rawIndex);
        if (!Number.isInteger(index) || index < 1 || index > available) {
          invalidMentions.push(`@${label}${rawIndex}`);
        }
        return `${label}${rawIndex}`;
      });
    });
  });
  return { text: text.trim(), invalidMentions: Array.from(new Set(invalidMentions)) };
};
