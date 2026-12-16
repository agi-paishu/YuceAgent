export const HAPPYHORSE_TASK_STORAGE_KEY = 'guang.happyhorse-material.tasks.v1';
export const HAPPYHORSE_MAX_IMAGES = 9;
export const HAPPYHORSE_MAX_FILE_BYTES = 20 * 1024 * 1024;
export const HAPPYHORSE_RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4', '4:5', '5:4', '9:21', '21:9'] as const;

export type HappyHorseRatio = (typeof HAPPYHORSE_RATIOS)[number];
export type HappyHorseMode = 't2v' | 'i2v' | 'r2v';
export type HappyHorseTaskStatus = 'uploading' | 'queued' | 'running' | 'retrying' | 'success' | 'failed';
export type HappyHorseSaveStatus = 'pending' | 'saving' | 'saved' | 'failed';
export type HappyHorseMentionQuery = { start: number; end: number; query: string };

export type HappyHorseTask = {
  id: string;
  taskId?: string;
  apiId: string;
  mode: HappyHorseMode;
  prompt: string;
  modelName: string;
  imageCount: number;
  duration: number;
  resolution: '720P' | '1080P';
  ratio?: HappyHorseRatio;
  watermark: boolean;
  seed?: number;
  status: HappyHorseTaskStatus;
  createdAtIso: string;
  createdAtLabel: string;
  lastCheckedAt?: string;
  providerStatus?: number;
  videoUrl?: string;
  outputDir?: string;
  localFilePath?: string;
  saveStatus?: HappyHorseSaveStatus;
  saveError?: string;
  error?: string;
  providerTerminal?: boolean;
  providerIdentity?: string;
};

export type ParsedHappyHorseQuery =
  | { kind: 'running'; status: -2 | -1 | 0 | 1; message: string }
  | { kind: 'failed'; status: number | null; error: string }
  | { kind: 'success'; status: 4; videoUrl: string; error: string }
  | { kind: 'unknown'; status: number | null; error: string };

const ALLOWED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp']);
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/x-bmp',
  'image/x-ms-bmp',
]);
const TASK_STATUSES = new Set<HappyHorseTaskStatus>(['uploading', 'queued', 'running', 'retrying', 'success', 'failed']);

const asRecord = (value: unknown): Record<string, unknown> | null => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
);

const valueAt = (value: unknown, path: string[]): unknown => {
  let current = value;
  for (const key of path) {
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
};

const firstValue = (value: unknown, paths: string[][]): unknown => {
  for (const path of paths) {
    const candidate = valueAt(value, path);
    if (candidate !== undefined && candidate !== null) return candidate;
  }
  return undefined;
};

const errorText = (value: unknown): string => {
  if (typeof value === 'string') return value.trim();
  const record = asRecord(value);
  if (!record) return '';
  for (const key of ['message', 'errMsg', 'errorMsg', 'reason']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  }
  return '';
};

export const readHappyHorseProviderError = (raw: unknown): string => {
  const paths = [
    ['result', 'result', 'errMsg'],
    ['result', 'result', 'error'],
    ['result', 'result', 'errorMsg'],
    ['result', 'errMsg'],
    ['result', 'error'],
    ['result', 'errorMsg'],
    ['data', 'result', 'errMsg'],
    ['data', 'result', 'error'],
    ['data', 'errMsg'],
    ['data', 'error'],
    ['errMsg'],
    ['error'],
    ['errorMsg'],
    ['message'],
  ];
  for (const path of paths) {
    const candidate = errorText(valueAt(raw, path));
    if (candidate) return candidate;
  }
  return '';
};

const parseStatus = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
};

const isExplicitFailure = (raw: unknown): boolean => {
  const flags = [
    valueAt(raw, ['result', 'result', 'success']),
    valueAt(raw, ['result', 'success']),
    valueAt(raw, ['data', 'result', 'success']),
    valueAt(raw, ['data', 'success']),
    valueAt(raw, ['success']),
  ];
  return flags.some(value => value === false || value === 0 || (typeof value === 'string' && value.toLowerCase() === 'false'));
};

const taskResultsFrom = (raw: unknown): unknown => firstValue(raw, [
  ['result', 'result', 'taskResults'],
  ['result', 'taskResults'],
  ['data', 'result', 'taskResults'],
  ['data', 'taskResults'],
  ['taskResults'],
]);

const parseJsonString = (value: string): unknown => {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
};

const findResultUrl = (value: unknown, watermarkRequested: boolean): string => {
  const initial = typeof value === 'string' ? parseJsonString(value) : value;
  if (typeof initial === 'string') return initial.trim();
  const queue: Array<{ value: unknown; depth: number }> = [{ value: initial, depth: 0 }];
  const preferredKeys = watermarkRequested
    ? ['watermarkUrl', 'watermark_url', 'url', 'videoUrl', 'video_url']
    : ['url', 'videoUrl', 'video_url', 'watermarkUrl', 'watermark_url'];

  while (queue.length) {
    const current = queue.shift();
    if (!current || current.depth > 5) continue;
    if (Array.isArray(current.value)) {
      current.value.forEach(item => queue.push({ value: item, depth: current.depth + 1 }));
      continue;
    }
    const record = asRecord(current.value);
    if (!record) continue;
    for (const key of preferredKeys) {
      const candidate = record[key];
      if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    }
    Object.values(record).forEach(item => {
      if (item !== null && typeof item === 'object') queue.push({ value: item, depth: current.depth + 1 });
    });
  }
  return '';
};

const findResultError = (value: unknown): string => {
  const initial = typeof value === 'string' ? parseJsonString(value) : value;
  const queue: Array<{ value: unknown; depth: number }> = [{ value: initial, depth: 0 }];
  while (queue.length) {
    const current = queue.shift();
    if (!current || current.depth > 5) continue;
    if (Array.isArray(current.value)) {
      current.value.forEach(item => queue.push({ value: item, depth: current.depth + 1 }));
      continue;
    }
    const record = asRecord(current.value);
    if (!record) continue;
    for (const key of ['errorReason', 'failReason', 'errMsg', 'errorMsg', 'error', 'message']) {
      const candidate = errorText(record[key]);
      if (candidate) return candidate;
    }
    Object.values(record).forEach(item => {
      if (item !== null && typeof item === 'object') queue.push({ value: item, depth: current.depth + 1 });
    });
  }
  return '';
};

export const parseHappyHorseQuery = (raw: unknown, watermarkRequested: boolean): ParsedHappyHorseQuery => {
  const status = parseStatus(firstValue(raw, [
    ['result', 'result', 'taskStatus'],
    ['result', 'taskStatus'],
    ['data', 'result', 'taskStatus'],
    ['data', 'taskStatus'],
    ['taskStatus'],
  ]));
  const providerError = readHappyHorseProviderError(raw);

  if (status === 4) {
    return {
      kind: 'success',
      status: 4,
      videoUrl: findResultUrl(taskResultsFrom(raw), watermarkRequested),
      error: providerError,
    };
  }
  if (status === 2) {
    const resultError = findResultError(taskResultsFrom(raw));
    return { kind: 'failed', status, error: resultError || providerError || '服务端返回生成失败，但没有提供失败原因' };
  }
  if (isExplicitFailure(raw)) {
    return { kind: 'failed', status, error: providerError || '服务端返回 success=false，请检查连接配置或任务参数' };
  }
  if (status === -2 || status === -1 || status === 0 || status === 1) {
    return { kind: 'running', status, message: providerError };
  }
  return {
    kind: 'unknown',
    status,
    error: providerError || (status === null ? '查询响应中没有 result.result.taskStatus，将继续重试' : `暂不识别服务端状态 ${status}，将继续重试`),
  };
};

export const resolveHappyHorseMode = (imageCount: number): { mode: HappyHorseMode; apiId: string; label: string } => {
  if (imageCount === 0) return { mode: 't2v', apiId: '200206', label: '文生视频' };
  if (imageCount === 1) return { mode: 'i2v', apiId: '200207', label: '图生视频' };
  return { mode: 'r2v', apiId: '200208', label: '参考图生视频' };
};

export const happyHorseRatiosForMode = (mode: HappyHorseMode): readonly HappyHorseRatio[] => (
  mode === 'i2v' ? [] : HAPPYHORSE_RATIOS
);

const happyHorseImageReferencePattern = () => /@图片\s*(\d+)|\[Image\s+(\d+)\]/gi;

export const collectHappyHorseImageReferences = (prompt: string): number[] => {
  const indexes = new Set<number>();
  for (const match of prompt.matchAll(happyHorseImageReferencePattern())) {
    indexes.add(Number(match[1] || match[2]));
  }
  return [...indexes].sort((left, right) => left - right);
};

export const compileHappyHorsePromptMentions = (prompt: string, imageCount: number) => {
  const referencedIndexes = collectHappyHorseImageReferences(prompt);
  const invalidIndexes = referencedIndexes.filter(index => !Number.isInteger(index) || index < 1 || index > imageCount);
  const compiledPrompt = prompt.replace(
    happyHorseImageReferencePattern(),
    (source, mentionIndex: string | undefined, officialIndex: string | undefined) => {
      const index = Number(mentionIndex || officialIndex);
      return invalidIndexes.includes(index) ? source : `[Image ${index}]`;
    },
  );
  return { prompt: compiledPrompt, referencedIndexes, invalidIndexes };
};

export const remapHappyHorsePromptAfterImageRemoval = (prompt: string, removedImageIndex: number) => {
  const referencedIndexes = collectHappyHorseImageReferences(prompt);
  if (referencedIndexes.includes(removedImageIndex)) {
    return { prompt, referencesRemovedImage: true };
  }
  const remappedPrompt = prompt.replace(
    happyHorseImageReferencePattern(),
    (source, mentionIndex: string | undefined, officialIndex: string | undefined) => {
      const index = Number(mentionIndex || officialIndex);
      if (index <= removedImageIndex) return source;
      const nextIndex = index - 1;
      return mentionIndex !== undefined ? `@图片${nextIndex}` : `[Image ${nextIndex}]`;
    },
  );
  return { prompt: remappedPrompt, referencesRemovedImage: false };
};

export const detectHappyHorseMentionQuery = (value: string, cursor: number): HappyHorseMentionQuery | null => {
  const safeCursor = Math.max(0, Math.min(cursor, value.length));
  const beforeCursor = value.slice(0, safeCursor);
  const match = beforeCursor.match(/@([^@\s]*)$/);
  if (!match || match.index === undefined) return null;
  return { start: match.index, end: safeCursor, query: match[1] };
};

export const readHappyHorseSavePathError = (savePath: string): string => (
  savePath.trim() ? '' : '请先在“任务与结果”中选择视频保存路径，选择后才能生成视频'
);

export const createHappyHorseProviderIdentity = async (endpoint: string, apiKey: string): Promise<string> => {
  if (!globalThis.crypto?.subtle) return '';
  const normalizedEndpoint = endpoint.trim().replace(/\/+$/, '').replace(/\/submitTask$/i, '');
  const bytes = new TextEncoder().encode(`${normalizedEndpoint}\u0000${apiKey.trim()}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('');
};

export const buildHappyHorseRequest = (input: {
  prompt: string;
  modelName: string;
  duration: number;
  resolution: '720P' | '1080P';
  ratio: HappyHorseRatio;
  watermark: boolean;
  seed?: number;
  imageUrls: string[];
}): { apiId: string; mode: HappyHorseMode; params: Record<string, unknown> } => {
  const detected = resolveHappyHorseMode(input.imageUrls.length);
  const common: Record<string, unknown> = {
    prompt: input.prompt,
    model_name: input.modelName,
    duration: input.duration,
    resolution: input.resolution,
    watermark: input.watermark,
  };
  if (input.seed !== undefined) common.seed = input.seed;
  if (detected.mode === 'i2v') {
    return { apiId: detected.apiId, mode: detected.mode, params: { ...common, image_urls: input.imageUrls[0] } };
  }
  if (detected.mode === 'r2v') {
    return { apiId: detected.apiId, mode: detected.mode, params: { ...common, multi_model_url: input.imageUrls, ratio: input.ratio } };
  }
  return { apiId: detected.apiId, mode: detected.mode, params: { ...common, ratio: input.ratio } };
};

export const validateHappyHorseImageFile = (file: File): string => {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  if (!ALLOWED_EXTENSIONS.has(extension) || (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase()))) {
    return `${file.name}：仅支持 JPG、JPEG、PNG、WEBP、BMP 图片`;
  }
  if (file.size <= 0) return `${file.name}：文件为空，请重新选择有效图片`;
  if (file.size > HAPPYHORSE_MAX_FILE_BYTES) return `${file.name}：文件超过 20MB，请压缩后重试`;
  return '';
};

export const readImageDimensions = (file: File): Promise<{ width: number; height: number }> => new Promise((resolve, reject) => {
  const objectUrl = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(objectUrl);
    resolve({ width: image.naturalWidth, height: image.naturalHeight });
  };
  image.onerror = () => {
    URL.revokeObjectURL(objectUrl);
    reject(new Error(`${file.name} 无法读取尺寸，请确认图片没有损坏`));
  };
  image.src = objectUrl;
});

export const happyHorsePollingDelay = (createdAtIso: string, consecutiveErrors: number): number => {
  const createdAt = Date.parse(createdAtIso);
  const elapsed = Number.isFinite(createdAt) ? Math.max(0, Date.now() - createdAt) : 0;
  const ageDelay = elapsed < 60_000 ? 3_000 : elapsed < 10 * 60_000 ? 10_000 : elapsed < 60 * 60_000 ? 30_000 : 60_000;
  const errorDelays = [3_000, 10_000, 30_000, 60_000];
  const errorDelay = errorDelays[Math.min(Math.max(0, consecutiveErrors), errorDelays.length - 1)] ?? 60_000;
  return Math.max(ageDelay, errorDelay);
};

export const readHappyHorseTasks = (): HappyHorseTask[] => {
  if (typeof window === 'undefined') return [];
  try {
    const parsed = JSON.parse(window.localStorage.getItem(HAPPYHORSE_TASK_STORAGE_KEY) || '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap(item => {
      const task = asRecord(item);
      if (!task || typeof task.id !== 'string' || typeof task.prompt !== 'string' || typeof task.createdAtIso !== 'string') return [];
      if (!TASK_STATUSES.has(task.status as HappyHorseTaskStatus)) return [];
      const normalized = { ...task } as HappyHorseTask;
      if (normalized.saveStatus === 'saving' && normalized.videoUrl && !normalized.localFilePath) {
        normalized.saveStatus = 'pending';
        normalized.saveError = '应用重启后将继续保存视频';
      }
      if (normalized.taskId && !normalized.providerTerminal && !normalized.videoUrl) {
        normalized.status = 'retrying';
        normalized.error = '已恢复服务端任务，将继续查询生成状态';
      } else if (!normalized.taskId && ['uploading', 'queued', 'running', 'retrying'].includes(normalized.status)) {
        normalized.status = 'failed';
        normalized.error = '上次提交在取得任务 ID 前中断，无法自动恢复，请重新生成';
        normalized.providerTerminal = true;
      }
      return [normalized];
    }).slice(0, 100);
  } catch {
    return [];
  }
};
