// Tauri Bridge: Desktop-only file operations
// Falls back gracefully when running in browser

import { isTauri } from '../hooks/usePlatform';
import type { Skill } from '../types/skill';
import { normalizeImageDataUrl } from './image-response';
import { logRuntime } from './runtime-logger';

const tauriFileObjectUrlCache = new Map<string, string>();
const LOCAL_IMAGE_PLACEHOLDER_URL = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"%3E%3Crect width="16" height="16" fill="%23070712"/%3E%3C/svg%3E';

const redactDebugEndpoint = (endpoint: string) => {
  try {
    const url = new URL(endpoint);
    if (url.searchParams.has('key')) url.searchParams.set('key', '***');
    return url.toString();
  } catch {
    return endpoint.replace(/([?&]key=)[^&\s"']+/gi, '$1***');
  }
};

const getPathLeaf = (value?: string) => {
  if (!value) return '';
  const normalized = value.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[/\\]+/).filter(Boolean);
  return parts.at(-1) || normalized;
};

const summarizeDebugPaths = (paths: string[] = [], maxItems = 10) => {
  const items = paths.filter(Boolean);
  return {
    count: items.length,
    items: items.slice(0, maxItems).map(getPathLeaf),
    omitted: Math.max(items.length - maxItems, 0),
  };
};

const summarizeDebugInlineImages = (images: string[] = [], maxItems = 10) => {
  const items = images.filter(Boolean);
  return {
    count: items.length,
    chars: items.slice(0, maxItems).map(image => image.length),
    omitted: Math.max(items.length - maxItems, 0),
  };
};

const guessMimeType = (filePath: string) => {
  const normalized = filePath.toLowerCase();
  if (normalized.endsWith('.png')) return 'image/png';
  if (normalized.endsWith('.jpg') || normalized.endsWith('.jpeg')) return 'image/jpeg';
  if (normalized.endsWith('.webp')) return 'image/webp';
  if (normalized.endsWith('.gif')) return 'image/gif';
  if (normalized.endsWith('.bmp')) return 'image/bmp';
  if (normalized.endsWith('.mp4')) return 'video/mp4';
  if (normalized.endsWith('.mov') || normalized.endsWith('.m4v')) return 'video/quicktime';
  if (normalized.endsWith('.webm')) return 'video/webm';
  if (normalized.endsWith('.mkv')) return 'video/x-matroska';
  if (normalized.endsWith('.avi')) return 'video/x-msvideo';
  return 'application/octet-stream';
};

export interface BackendImageBatchRequest {
  batchId: string;
  endpoint: string;
  apiKey: string;
  imageModel: string;
  generationMode: 'single' | 'concurrent' | 'inline';
  prompts: string[];
  outputCount?: number;
  productImages: string[];
  referenceImages: string[];
  productImagePaths: string[];
  referenceImagePaths: string[];
  aspectRatio: string;
  resolution: string;
  imageQuality: 'low' | 'medium' | 'high';
  imageOutputFormat: 'png' | 'jpeg';
  labelMode: 'label' | 'fixed';
  outputDir?: string;
  prefix?: string;
  concurrency?: number;
  requestIntervalMs?: number;
  styleTasks?: BackendImageStyleTask[];
}

export interface BackendImageStyleTask {
  styleName: string;
  prompts: string[];
  productImagePaths: string[];
  referenceImagePaths: string[];
  productImages?: string[];
  referenceImages?: string[];
}

export interface SaveSmartTemplateReferenceAssetRequest {
  schemeId: string;
  itemId: string;
  kind: 'person' | 'background';
  fileName: string;
  bytes: number[];
}

export interface SaveSmartTemplateReferenceAssetResponse {
  schemeId: string;
  itemId: string;
  kind: 'person' | 'background';
  filePath: string;
  fileName: string;
}

export interface SmartTemplateReferenceAssetCopy {
  fromPath: string;
  toPath: string;
}

export interface BackendImageResult {
  itemId: string;
  styleName?: string | null;
  filePath: string;
  fileName: string;
  folderName: string;
  mimeType: string;
  durationMs: number;
}

export interface BackendImageFailure {
  itemId: string;
  styleName?: string | null;
  error: string;
  failureType?: string;
  attempts: number;
}

export interface BackendImageBatchProgress {
  batchId: string;
  total: number;
  queued: number;
  waiting?: number;
  running: number;
  success: number;
  failed: number;
  canceled: number;
  completed: number;
  latestResult?: BackendImageResult | null;
  latestError?: BackendImageFailure | null;
}

export interface BackendImageBatchCompleted {
  batchId: string;
  outputDir: string;
  total: number;
  success: number;
  failed: number;
  canceled: number;
  results: BackendImageResult[];
  failures: BackendImageFailure[];
}

export interface BackendImageBatchDebug {
  batchId: string;
  line: string;
}

export interface BackendTextGenerationRequest {
  requestId: string;
  endpoint: string;
  apiKey: string;
  textModel: string;
  prompt: string;
  productImages: string[];
  referenceImages: string[];
  productImagePaths: string[];
  referenceImagePaths: string[];
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  presencePenalty?: number;
  frequencyPenalty?: number;
  timeoutMs?: number;
  retryCount?: number;
  stream?: boolean;
  thinkingEnabled?: boolean;
  thinkingBudget?: number;
  seed?: number;
  labelMode: 'label' | 'fixed';
}

export interface BackendTextGenerationResponse {
  requestId: string;
  text: string;
}

export interface BackendTextStreamEvent {
  requestId: string;
  delta: string;
  done: boolean;
  error?: string | null;
}

export interface BackendTextDebugEvent {
  requestId: string;
  line: string;
}

export interface BackendPromptComposeRequest {
  mode: string;
  userInput: string;
  skill?: Skill | null;
  variables: Record<string, string>;
  globalParams?: {
    aspectRatio?: string;
    resolution?: string;
  };
  selectedSection?: string;
  productImageCount?: number;
  referenceImageCount?: number;
}

export interface BackendPromptComposeResponse {
  prompt: string;
  postEnhance?: string | null;
}

export interface StageUploadFileInput {
  name: string;
  bytes?: number[];
  sourcePath?: string;
}

export interface StageUploadRequest {
  requestId: string;
  group: string;
  files: StageUploadFileInput[];
}

export interface ImportGeneratedImageRequest {
  requestId: string;
  group: string;
  sourcePath: string;
}

export interface SavePreviewImageRequest {
  requestId: string;
  outputDir?: string;
  name: string;
  bytes: number[];
}

export interface StagedUploadItem {
  index: number;
  originalName: string;
  filePath: string;
}

export interface StageUploadResponse {
  requestId: string;
  group: string;
  directory: string;
  files: StagedUploadItem[];
}

export interface PrepareBatchImagesRequest {
  requestId: string;
  imagePaths: string[];
  cacheMaxBytes?: number;
}

export interface PreparedBatchImageItem {
  sourcePath: string;
  preparedPath: string;
  sourceBytes: number;
  preparedBytes: number;
  cacheHit: boolean;
  detail: string;
}

export interface PrepareBatchImagesResponse {
  requestId: string;
  items: PreparedBatchImageItem[];
  removedCacheFiles: number;
}

interface UploadPreprocessEventPayload {
  requestId: string;
  group: string;
  filePath: string;
  sourceBytes: number;
  uploadBytes?: number | null;
  status: 'completed' | 'failed';
  detail: string;
  elapsedMs: number;
}

export interface ImageStyleFolder {
  folderName: string;
  folderPath: string;
  imagePaths: string[];
}

export interface BatchFolderImageItem {
  styleName: string;
  fileName: string;
  filePath: string;
  relativePath: string;
}

export interface BatchStyleFolderItem {
  styleName: string;
  folderPath: string;
  productImages: BatchFolderImageItem[];
  referenceImages: BatchFolderImageItem[];
  paramText?: string | null;
  paramFilePath?: string | null;
}

export interface ScanBatchProductFolderResponse {
  rootPath: string;
  styleCount: number;
  imageCount: number;
  images: BatchFolderImageItem[];
  styles?: BatchStyleFolderItem[];
}

export interface MoveFailedStyleFoldersResponse {
  movedCount: number;
  movedSourceFolderPaths: string[];
  movedPaths: string[];
}

export interface DownloadVideoResponse {
  filePath: string;
  fileName: string;
  mimeType: string;
  size: number;
}

export interface NewApiTokenUsageResponse {
  available: number;
  used: number;
  totalGranted: number;
  unlimited: boolean;
  name?: string | null;
  expiresAt?: string | null;
  raw: unknown;
}

export interface NewApiTokenLogQueryResponse {
  success?: boolean;
  message?: string;
  data?: unknown;
  raw?: unknown;
}

export interface VideoAnalyzeRequest {
  requestId: string;
  endpoint: string;
  apiKey: string;
  textModel: string;
  prompt: string;
  productImagePaths?: string[];
  referenceImagePaths?: string[];
  videoFilePath?: string;
  videoFileName?: string;
  videoBytes?: number[];
  videoUrl?: string;
  videoTransport?: 'auto' | 'relay_url' | 'inline';
  mimeType?: string;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  responseSchemaMode?: 'video_analysis' | 'free_json';
}

export interface VideoAnalyzeResponse {
  requestId: string;
  text: string;
  inputSize: number;
  uploadedSize: number;
  compressed: boolean;
  videoPath: string;
}

export interface VideoAnalyzeDebugEvent {
  requestId: string;
  line: string;
}

export interface VideoFrameSegmentRequest {
  id: string;
  startTime: string;
  label?: string;
}

export interface VideoFrameExtractRequest {
  requestId: string;
  videoPath: string;
  segments: VideoFrameSegmentRequest[];
}

export interface VideoFrameItem {
  id: string;
  filePath: string;
  fileName: string;
}

export interface VideoFrameExtractResponse {
  requestId: string;
  frames: VideoFrameItem[];
}

interface StartBatchResponse {
  batchId: string;
  outputDir: string;
}

/**
 * Open native folder picker dialog (Tauri only)
 * Falls back to returning null in browser
 */
export const openFolderDialog = async (): Promise<string | null> => {
  if (!isTauri()) return null;
  
  try {
    logRuntime('storage', 'debug', '打开文件夹选择窗口');
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({ directory: true, multiple: false });
    logRuntime('storage', selected ? 'info' : 'debug', selected ? '已选择文件夹' : '取消选择文件夹', selected || undefined);
    return selected as string | null;
  } catch (e) {
    logRuntime('storage', 'error', '文件夹选择失败', e instanceof Error ? e.message : String(e));
    console.warn('[Tauri Bridge] Dialog plugin not available:', e);
    return null;
  }
};

export const openImageFilesDialog = async (): Promise<string[]> => {
  if (!isTauri()) return [];

  try {
    logRuntime('storage', 'debug', '打开图片文件选择窗口');
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: false,
      multiple: true,
      filters: [{ name: '图片文件', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
    });
    const paths = Array.isArray(selected)
      ? selected.filter((value): value is string => typeof value === 'string')
      : typeof selected === 'string'
        ? [selected]
        : [];
    logRuntime('storage', paths.length > 0 ? 'info' : 'debug', paths.length > 0 ? '已选择图片文件' : '取消选择图片文件', { count: paths.length });
    return paths;
  } catch (e) {
    logRuntime('storage', 'error', '图片文件选择失败', e instanceof Error ? e.message : String(e));
    console.warn('[Tauri Bridge] Dialog plugin not available:', e);
    return [];
  }
};

export const openVideoFilesDialog = async (): Promise<string[]> => {
  if (!isTauri()) return [];

  try {
    logRuntime('storage', 'debug', '打开视频文件选择窗口');
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      directory: false,
      multiple: false,
      filters: [{ name: '视频文件', extensions: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'] }],
    });
    const paths = Array.isArray(selected)
      ? selected.filter((value): value is string => typeof value === 'string')
      : typeof selected === 'string'
        ? [selected]
        : [];
    logRuntime('storage', paths.length > 0 ? 'info' : 'debug', paths.length > 0 ? '已选择视频文件' : '取消选择视频文件', { count: paths.length });
    return paths;
  } catch (e) {
    logRuntime('storage', 'error', '视频文件选择失败', e instanceof Error ? e.message : String(e));
    console.warn('[Tauri Bridge] Dialog plugin not available:', e);
    return [];
  }
};

export const getDefaultSavePath = async (): Promise<string | null> => {
  if (!isTauri()) return null;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const defaultPath = await invoke<string>('get_default_output_dir');
    logRuntime('storage', 'debug', '获取默认保存路径', { defaultPath });
    return defaultPath;
  } catch (error) {
    logRuntime('storage', 'warn', '获取默认保存路径失败', error instanceof Error ? error.message : String(error));
    return null;
  }
};

export const getPersistedSavePath = async (): Promise<string | null> => {
  if (!isTauri()) return null;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const savePath = await invoke<string | null>('get_persisted_save_path');
    logRuntime('storage', 'debug', '读取持久保存路径', { savePath });
    return savePath?.trim() || null;
  } catch (error) {
    logRuntime('storage', 'warn', '读取持久保存路径失败', error instanceof Error ? error.message : String(error));
    return null;
  }
};

export const setPersistedSavePath = async (savePath: string): Promise<boolean> => {
  if (!isTauri()) return false;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('set_persisted_save_path', { savePath: savePath.trim() });
    logRuntime('storage', 'debug', '写入持久保存路径', { savePath });
    return true;
  } catch (error) {
    logRuntime('storage', 'warn', '写入持久保存路径失败', error instanceof Error ? error.message : String(error));
    return false;
  }
};

export const listRecentOutputImages = async (
  outputDir?: string,
  limit = 80
): Promise<BackendImageResult[]> => {
  if (!isTauri()) return [];

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    const results = await invoke<BackendImageResult[]>('list_recent_output_images', {
      outputDir: outputDir?.trim() || null,
      limit,
    });
    logRuntime('storage', 'debug', '扫描最近输出图片完成', { count: results.length, outputDir });
    return results;
  } catch (error) {
    logRuntime('storage', 'warn', '扫描最近输出图片失败', error instanceof Error ? error.message : String(error));
    return [];
  }
};

export const openFolderInExplorer = async (folderPath: string): Promise<boolean> => {
  if (!isTauri()) return false;
  const normalized = folderPath.trim();
  if (!normalized) return false;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    logRuntime('storage', 'info', '打开保存目录', { folderPath: normalized });
    await invoke('open_folder_in_explorer', { path: normalized });
    return true;
  } catch (error) {
    logRuntime('storage', 'error', '打开保存目录失败', error instanceof Error ? error.message : String(error));
    return false;
  }
};

export const queryNewApiTokenUsageViaBackend = async (
  endpoint: string,
  apiKey: string,
): Promise<NewApiTokenUsageResponse | null> => {
  if (!isTauri()) return null;
  const normalizedEndpoint = endpoint.trim();
  const normalizedKey = apiKey.trim();
  if (!normalizedEndpoint || !normalizedKey) return null;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    logRuntime('api', 'debug', '通过后端查询 NewAPI 余额', {
      endpoint: normalizedEndpoint,
      keyTail: normalizedKey.slice(-6),
    }, undefined, { console: false });
    const result = await invoke<NewApiTokenUsageResponse>('query_new_api_token_usage', {
      endpoint: normalizedEndpoint,
      apiKey: normalizedKey,
    });
    return result;
  } catch (error) {
    logRuntime('api', 'error', '通过后端查询 NewAPI 余额失败', error instanceof Error ? error.message : String(error), undefined, { console: false });
    throw error;
  }
};

export const queryNewApiTokenLogsViaBackend = async (
  endpoint: string,
  apiKey: string,
): Promise<NewApiTokenLogQueryResponse | null> => {
  if (!isTauri()) return null;
  const normalizedEndpoint = endpoint.trim();
  const normalizedKey = apiKey.trim();
  if (!normalizedEndpoint || !normalizedKey) return null;

  try {
    const { invoke } = await import('@tauri-apps/api/core');
    logRuntime('api', 'debug', '通过后端查询 NewAPI 详细日志', {
      endpoint: normalizedEndpoint,
      keyTail: normalizedKey.slice(-6),
    });
    const result = await invoke<NewApiTokenLogQueryResponse>('query_new_api_token_logs', {
      endpoint: normalizedEndpoint,
      apiKey: normalizedKey,
    });
    return result;
  } catch (error) {
    logRuntime('api', 'error', '通过后端查询 NewAPI 详细日志失败', error instanceof Error ? error.message : String(error));
    throw error;
  }
};

export const saveTextWithDialog = async (
  content: string,
  defaultPath: string,
  filters?: { name: string; extensions: string[] }[]
): Promise<string | null> => {
  if (!isTauri()) return null;

  logRuntime('storage', 'debug', '准备保存文本文件', { defaultPath, bytes: new Blob([content]).size });
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const selected = await save({
    defaultPath,
    filters,
  });
  if (!selected) {
    logRuntime('storage', 'debug', '取消保存文本文件', { defaultPath });
    return null;
  }
  const bytes = new TextEncoder().encode(content);
  await writeFile(selected, bytes);
  logRuntime('storage', 'info', '文本文件保存成功', { path: selected, bytes: bytes.length });
  return selected;
};

export const saveBinaryWithDialog = async (
  content: Uint8Array,
  defaultPath: string,
  filters?: { name: string; extensions: string[] }[]
): Promise<string | null> => {
  if (!isTauri()) return null;

  logRuntime('storage', 'debug', '准备保存二进制文件', { defaultPath, bytes: content.length });
  const [{ save }, { writeFile }] = await Promise.all([
    import('@tauri-apps/plugin-dialog'),
    import('@tauri-apps/plugin-fs'),
  ]);
  const selected = await save({
    defaultPath,
    filters,
  });
  if (!selected) {
    logRuntime('storage', 'debug', '取消保存二进制文件', { defaultPath });
    return null;
  }
  await writeFile(selected, content);
  logRuntime('storage', 'info', '二进制文件保存成功', { path: selected, bytes: content.length });
  return selected;
};

const dataUrlToBytes = (dataUrl: string): Uint8Array => {
  const normalized = normalizeImageDataUrl(dataUrl);
  if (!normalized) {
    throw new Error('图片数据无法规范化为标准 data URL');
  }
  const raw = normalized.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
  return Uint8Array.from(atob(raw), c => c.charCodeAt(0));
};

export const saveImageDataUrlWithDialog = async (
  dataUrl: string,
  defaultFileName: string,
  defaultDir?: string
): Promise<string | null> => {
  if (!isTauri()) return null;

  let defaultPath = defaultFileName;
  if (defaultDir?.trim()) {
    try {
      const { join } = await import('@tauri-apps/api/path');
      defaultPath = await join(defaultDir.trim(), defaultFileName);
    } catch {
      defaultPath = `${defaultDir.replace(/[\\/]+$/, '')}/${defaultFileName}`;
    }
  }

  return saveBinaryWithDialog(
    dataUrlToBytes(dataUrl),
    defaultPath,
    [{ name: 'PNG 图片', extensions: ['png'] }],
  );
};

/**
 * Read all image files from a directory (Tauri only)
 * Returns array of file paths
 */
export const readImageDir = async (dirPath: string): Promise<string[]> => {
  if (!isTauri()) return [];
  
  try {
    const { readDir } = await import('@tauri-apps/plugin-fs');
    const { join } = await import('@tauri-apps/api/path');
    const entries = await readDir(dirPath);
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'];

    const imageEntries = entries
      .filter((entry: { name?: string }) => {
        const name = entry.name?.toLowerCase() || '';
        return imageExtensions.some(ext => name.endsWith(ext));
      });
    const paths = await Promise.all(
      imageEntries.map((entry: { name?: string }) => join(dirPath, entry.name || ''))
    );
    return paths.sort();
  } catch (e) {
    console.warn('[Tauri Bridge] FS plugin not available:', e);
    return [];
  }
};

const isTextPath = (path: string) => path.toLowerCase().endsWith('.txt');

const readTextFilesRecursive = async (dirPath: string): Promise<string[]> => {
  const { readDir } = await import('@tauri-apps/plugin-fs');
  const { join } = await import('@tauri-apps/api/path');
  const entries = await readDir(dirPath);
  const textPaths: string[] = [];

  for (const entry of entries) {
    const childPath = await join(dirPath, entry.name);
    if (entry.isDirectory) {
      textPaths.push(...await readTextFilesRecursive(childPath));
      continue;
    }
    if (entry.isFile && isTextPath(entry.name)) {
      textPaths.push(childPath);
    }
  }

  return textPaths.sort();
};

export const readTextFilesFromFolder = async (rootPath: string): Promise<string[]> => {
  if (!isTauri()) return [];

  try {
    return await readTextFilesRecursive(rootPath);
  } catch (e) {
    console.warn('[Tauri Bridge] Failed to read .txt files:', e);
    return [];
  }
};

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif'];

const isImagePath = (path: string) => {
  const normalized = path.toLowerCase();
  return IMAGE_EXTENSIONS.some(ext => normalized.endsWith(ext));
};

const readImagesRecursive = async (dirPath: string): Promise<string[]> => {
  const { readDir } = await import('@tauri-apps/plugin-fs');
  const { join } = await import('@tauri-apps/api/path');
  const entries = await readDir(dirPath);
  const imagePaths: string[] = [];

  for (const entry of entries) {
    const childPath = await join(dirPath, entry.name);
    if (entry.isDirectory) {
      imagePaths.push(...await readImagesRecursive(childPath));
      continue;
    }
    if (entry.isFile && isImagePath(entry.name)) {
      imagePaths.push(childPath);
    }
  }

  return imagePaths.sort();
};

export const readImageStyleFolders = async (rootPath: string): Promise<ImageStyleFolder[]> => {
  if (!isTauri()) return [];

  const { readDir } = await import('@tauri-apps/plugin-fs');
  const { join } = await import('@tauri-apps/api/path');
  const entries = await readDir(rootPath);
  const folders: ImageStyleFolder[] = [];

  for (const entry of entries.filter(item => item.isDirectory)) {
    const folderPath = await join(rootPath, entry.name);
    const imagePaths = await readImagesRecursive(folderPath);
    if (imagePaths.length > 0) {
      folders.push({
        folderName: entry.name,
        folderPath,
        imagePaths,
      });
    }
  }

  return folders.sort((a, b) => a.folderName.localeCompare(b.folderName, 'zh-CN'));
};

export const scanBatchProductFolder = async (rootPath: string): Promise<ScanBatchProductFolderResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端批量文件夹读取');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('storage', 'info', '开始扫描批量产品文件夹', { rootPath });
  const result = await invoke<ScanBatchProductFolderResponse>('scan_batch_product_folder', { rootPath });
  logRuntime('storage', 'info', '批量产品文件夹扫描完成', { rootPath, styleCount: result.styleCount });
  return result;
};

export const prepareBatchImages = async (
  request: PrepareBatchImagesRequest
): Promise<PrepareBatchImagesResponse> => {
  if (!isTauri()) {
    return {
      requestId: request.requestId,
      items: request.imagePaths.map(path => ({
        sourcePath: path,
        preparedPath: path,
        sourceBytes: 0,
        preparedBytes: 0,
        cacheHit: true,
        detail: 'browser-fallback',
      })),
      removedCacheFiles: 0,
    };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('storage', 'debug', '批量图片预处理开始', {
    requestId: request.requestId,
    count: request.imagePaths.length,
  }, request.requestId);
  const result = await invoke<PrepareBatchImagesResponse>('prepare_batch_images', { request });
  logRuntime('storage', 'debug', '批量图片预处理完成', {
    requestId: request.requestId,
    count: result.items.length,
    cacheHits: result.items.filter(item => item.cacheHit).length,
    removedCacheFiles: result.removedCacheFiles,
  }, request.requestId);
  return result;
};

export const moveFailedStyleFolders = async (sourceFolderPaths: string[]): Promise<MoveFailedStyleFoldersResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端移动失败款式');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('storage', 'info', '开始移动失败款式文件夹', { count: sourceFolderPaths.length });
  const result = await invoke<MoveFailedStyleFoldersResponse>('move_failed_style_folders', { sourceFolderPaths });
  logRuntime('storage', 'info', '失败款式文件夹移动完成', { movedCount: result.movedCount });
  return result;
};

export const downloadDouyinVideo = async (url: string): Promise<DownloadVideoResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端视频链接下载');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('video', 'info', '开始下载抖音视频', { url });
  try {
    const result = await invoke<DownloadVideoResponse>('download_douyin_video', { url });
    logRuntime('video', 'info', '抖音视频下载完成', { fileName: result.fileName, size: result.size, filePath: result.filePath });
    return result;
  } catch (error) {
    logRuntime('video', 'error', '抖音视频下载失败', error instanceof Error ? error.message : String(error));
    throw error;
  }
};

export const runBackendVideoAnalysis = async (request: VideoAnalyzeRequest): Promise<VideoAnalyzeResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端视频拆解任务');
  }
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);
  logRuntime('video', 'info', '提交后端视频拆解任务', {
    requestId: request.requestId,
    model: request.textModel,
    videoFileName: request.videoFileName,
    hasPath: Boolean(request.videoFilePath),
    bytes: request.videoBytes?.length || 0,
    productImages: request.productImagePaths?.length || 0,
    referenceImages: request.referenceImagePaths?.length || 0,
  }, request.requestId);
  const unlistenDebug = await listen<VideoAnalyzeDebugEvent>('video-analysis://debug', (event) => {
    if (event.payload.requestId !== request.requestId) return;
    logRuntime('video', 'debug', '后端视频拆解调试日志', event.payload.line, request.requestId);
  });
  try {
    const result = await invoke<VideoAnalyzeResponse>('run_video_analysis', { request });
    logRuntime('video', 'info', '后端视频拆解完成', {
      inputSize: result.inputSize,
      uploadedSize: result.uploadedSize,
      compressed: result.compressed,
      videoPath: result.videoPath,
    }, request.requestId);
    return result;
  } catch (error) {
    logRuntime('video', 'error', '后端视频拆解失败', error instanceof Error ? error.message : String(error), request.requestId);
    throw error;
  } finally {
    unlistenDebug();
  }
};

export const cancelBackendVideoAnalysis = async (requestId: string): Promise<void> => {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('video', 'warn', '取消后端视频拆解任务', { requestId }, requestId);
  await invoke('cancel_video_analysis', { requestId });
};

export const extractVideoSegmentFrames = async (request: VideoFrameExtractRequest): Promise<VideoFrameExtractResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端视频片段抽帧');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('video', 'info', '开始提取视频片段关键帧', { segments: request.segments.length, videoPath: request.videoPath }, request.requestId);
  try {
    const result = await invoke<VideoFrameExtractResponse>('extract_video_segment_frames', { request });
    logRuntime('video', 'info', '视频片段关键帧提取完成', { frames: result.frames.length }, request.requestId);
    return result;
  } catch (error) {
    logRuntime('video', 'error', '视频片段关键帧提取失败', error instanceof Error ? error.message : String(error), request.requestId);
    throw error;
  }
};

/**
 * Save base64 image to local file (Tauri only)
 */
export const saveImageToFile = async (base64Data: string, filePath: string): Promise<boolean> => {
  if (!isTauri()) return false;
  
  try {
    logRuntime('storage', 'debug', '保存图片文件开始', { filePath });
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const bytes = dataUrlToBytes(base64Data);
    await writeFile(filePath, bytes);
    logRuntime('storage', 'info', '保存图片文件成功', { filePath, bytes: bytes.length });
    return true;
  } catch (e) {
    logRuntime('storage', 'error', '保存图片文件失败', { filePath, error: e instanceof Error ? e.message : String(e) });
    console.warn('[Tauri Bridge] Failed to save image:', e);
    return false;
  }
};

/**
 * Batch export all generated images to a folder (Tauri only)
 * Returns number of successfully saved files
 */
export const batchExportImages = async (
  images: string[],
  targetDir: string,
  prefix: string = 'guanghe'
): Promise<number> => {
  if (!isTauri()) return 0;
  
  let saved = 0;
  for (let i = 0; i < images.length; i++) {
    const ext = images[i].includes('image/png') ? 'png' : 'jpg';
    const fileName = `${prefix}_${String(i + 1).padStart(2, '0')}.${ext}`;
    const success = await saveImageToFile(images[i], `${targetDir}/${fileName}`);
    if (success) saved++;
  }
  return saved;
};

/**
 * Open save dialog and batch export (Tauri only)
 * Returns count of saved files, or -1 if cancelled
 */
export const exportWithDialog = async (
  images: string[],
  prefix: string = 'guanghe'
): Promise<number> => {
  const dir = await openFolderDialog();
  if (!dir) return -1;
  return batchExportImages(images, dir, prefix);
};

export const runBackendImageBatch = async (
  request: BackendImageBatchRequest,
  options?: {
    onProgress?: (payload: BackendImageBatchProgress) => void;
    onDebugLog?: (payload: BackendImageBatchDebug) => void;
  }
): Promise<BackendImageBatchCompleted> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端后端批量图片任务');
  }
  logRuntime('image', 'info', '提交后端图片批次', {
    batchId: request.batchId,
    endpoint: redactDebugEndpoint(request.endpoint),
    keyTail: request.apiKey.trim().slice(-6),
    model: request.imageModel,
    generationMode: request.generationMode,
    promptCount: request.prompts.length,
    styleTasks: request.styleTasks?.length || 0,
    productImagePaths: summarizeDebugPaths(request.productImagePaths),
    referenceImagePaths: summarizeDebugPaths(request.referenceImagePaths),
    productImages: summarizeDebugInlineImages(request.productImages),
    referenceImages: summarizeDebugInlineImages(request.referenceImages),
    styleTaskInputs: request.styleTasks?.map(style => ({
      styleName: style.styleName,
      prompts: style.prompts.length,
      promptChars: style.prompts.map(prompt => prompt.length),
      productImagePaths: summarizeDebugPaths(style.productImagePaths),
      referenceImagePaths: summarizeDebugPaths(style.referenceImagePaths),
      productImages: summarizeDebugInlineImages(style.productImages || []),
      referenceImages: summarizeDebugInlineImages(style.referenceImages || []),
    })) || [],
    concurrency: request.concurrency,
    aspectRatio: request.aspectRatio,
    resolution: request.resolution,
    outputDir: request.outputDir,
  }, request.batchId);
  console.groupCollapsed(`%c[TAURI IMAGE BATCH] ${request.batchId}`, 'color:#ff9800;font-weight:bold');
  console.log('request summary', {
    batchId: request.batchId,
    endpoint: redactDebugEndpoint(request.endpoint),
    keyTail: request.apiKey.trim().slice(-6),
    model: request.imageModel,
    mode: request.generationMode,
    promptCount: request.prompts.length,
    firstPromptPreview: request.prompts[0]?.slice(0, 500) || '',
    productImagePaths: summarizeDebugPaths(request.productImagePaths),
    referenceImagePaths: summarizeDebugPaths(request.referenceImagePaths),
    productImages: summarizeDebugInlineImages(request.productImages),
    referenceImages: summarizeDebugInlineImages(request.referenceImages),
    styleTasks: request.styleTasks?.map(style => ({
      styleName: style.styleName,
      prompts: style.prompts.length,
      productImagePaths: summarizeDebugPaths(style.productImagePaths),
      referenceImagePaths: summarizeDebugPaths(style.referenceImagePaths),
      productImages: summarizeDebugInlineImages(style.productImages || []),
      referenceImages: summarizeDebugInlineImages(style.referenceImages || []),
      firstPromptPreview: style.prompts[0]?.slice(0, 300) || '',
    })),
    aspectRatio: request.aspectRatio,
    resolution: request.resolution,
    imageQuality: request.imageQuality,
    imageOutputFormat: request.imageOutputFormat,
    concurrency: request.concurrency,
    requestIntervalMs: request.requestIntervalMs,
  });
  console.groupEnd();

  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);

  const BATCH_PROMISE_TIMEOUT_MS = 40 * 60 * 1000;

  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutId: number | undefined;
    let unlistenProgress: (() => void) | undefined;
    let unlistenDebug: (() => void) | undefined;
    let unlistenCompleted: (() => void) | undefined;

    const cleanup = () => {
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
        timeoutId = undefined;
      }
      unlistenProgress?.();
      unlistenDebug?.();
      unlistenCompleted?.();
      unlistenProgress = undefined;
      unlistenDebug = undefined;
      unlistenCompleted = undefined;
    };

    const settleResolve = (value: BackendImageBatchCompleted) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    const settleReject = (error: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    void (async () => {
      try {
        unlistenProgress = await listen<BackendImageBatchProgress>('image-batch://progress', (event) => {
          if (event.payload.batchId !== request.batchId) return;
          logRuntime('image', 'debug', '后端图片批次进度', {
            total: event.payload.total,
            running: event.payload.running,
            waiting: event.payload.waiting || 0,
            success: event.payload.success,
            failed: event.payload.failed,
            completed: event.payload.completed,
          }, request.batchId);
          options?.onProgress?.(event.payload);
        });

        unlistenDebug = await listen<BackendImageBatchDebug>('image-batch://debug', (event) => {
          if (event.payload.batchId !== request.batchId) return;
          logRuntime('image', 'debug', '后端图片调试日志', event.payload.line, request.batchId);
          console.debug(`[TAURI IMAGE DEBUG] [${request.batchId}] ${event.payload.line}`);
          options?.onDebugLog?.(event.payload);
        });

        unlistenCompleted = await listen<BackendImageBatchCompleted>('image-batch://completed', (event) => {
          if (event.payload.batchId !== request.batchId) return;
          logRuntime('image', 'info', '后端图片批次完成', {
            total: event.payload.total,
            success: event.payload.success,
            failed: event.payload.failed,
            canceled: event.payload.canceled,
            outputDir: event.payload.outputDir,
            failures: event.payload.failures,
            results: event.payload.results,
          }, request.batchId);
          console.info(`[TAURI IMAGE BATCH DONE] ${request.batchId}`, event.payload);
          settleResolve(event.payload);
        });

        timeoutId = window.setTimeout(() => {
          settleReject(new Error(`后端图片批次超时未结束：${request.batchId}`));
        }, BATCH_PROMISE_TIMEOUT_MS);

        try {
          await invoke<StartBatchResponse>('start_image_batch', { request });
        } catch (error) {
          logRuntime('image', 'error', '后端图片批次启动失败', error instanceof Error ? error.message : String(error), request.batchId);
          settleReject(error);
        }
      } catch (error) {
        settleReject(error);
      }
    })();
  });
};

export const stopBackendImageBatch = async (batchId: string): Promise<void> => {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('image', 'warn', '请求停止后端图片批次', { batchId }, batchId);
  await invoke('stop_image_batch', { batchId });
};

export const stopBackendImageItem = async (batchId: string, itemId: string): Promise<void> => {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('image', 'warn', '请求停止单张图片任务', { batchId, itemId }, batchId);
  await invoke('stop_image_item', { batchId, itemId });
};

export const runBackendTextGeneration = async (
  request: BackendTextGenerationRequest,
  options?: {
    onToken?: (delta: string) => void;
  }
): Promise<BackendTextGenerationResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端后端文字任务');
  }
  logRuntime('api', 'info', '提交后端文字生成任务', {
    requestId: request.requestId,
    endpoint: redactDebugEndpoint(request.endpoint),
    keyTail: request.apiKey.trim().slice(-6),
    model: request.textModel,
    promptChars: request.prompt.length,
    promptPreview: request.prompt.slice(0, 500),
    productImages: request.productImages.length + request.productImagePaths.length,
    referenceImages: request.referenceImages.length + request.referenceImagePaths.length,
    productImagePaths: summarizeDebugPaths(request.productImagePaths),
    referenceImagePaths: summarizeDebugPaths(request.referenceImagePaths),
    inlineProductImages: summarizeDebugInlineImages(request.productImages),
    inlineReferenceImages: summarizeDebugInlineImages(request.referenceImages),
    stream: request.stream,
  }, request.requestId);
  const [{ invoke }, { listen }] = await Promise.all([
    import('@tauri-apps/api/core'),
    import('@tauri-apps/api/event'),
  ]);

  let unlistenDebug: (() => void) | undefined;
  try {
    unlistenDebug = await listen<BackendTextDebugEvent>('text-generation://debug', (event) => {
      if (event.payload.requestId !== request.requestId) return;
      logRuntime('api', 'debug', '后端文字调试日志', event.payload.line, request.requestId);
      console.debug(`[TAURI TEXT DEBUG] [${request.requestId}] ${event.payload.line}`);
    });
  } catch {
    // Debug event permissions must not break text generation.
  }

  if (!request.stream || !options?.onToken) {
    try {
      const result = await invoke<BackendTextGenerationResponse>('run_text_generation', { request });
      logRuntime('api', 'info', '后端文字生成完成', { chars: result.text.length, textPreview: result.text.slice(0, 500) }, request.requestId);
      return result;
    } catch (error) {
      logRuntime('api', 'error', '后端文字生成失败', error instanceof Error ? error.message : String(error), request.requestId);
      throw error;
    } finally {
      unlistenDebug?.();
    }
  }

  const unlisten = await listen<BackendTextStreamEvent>('text-generation://stream', (event) => {
    if (event.payload.requestId !== request.requestId) return;
    if (event.payload.delta) options.onToken?.(event.payload.delta);
  });
  try {
    const result = await invoke<BackendTextGenerationResponse>('run_text_generation', { request });
    logRuntime('api', 'info', '后端流式文字生成完成', { chars: result.text.length, textPreview: result.text.slice(0, 500) }, request.requestId);
    return result;
  } finally {
    unlisten();
    unlistenDebug?.();
  }
};

export const composeBackendPrompt = async (
  request: BackendPromptComposeRequest
): Promise<BackendPromptComposeResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端后端 prompt 组装');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('api', 'debug', '后端组装提示词开始', { mode: request.mode, productImageCount: request.productImageCount, referenceImageCount: request.referenceImageCount });
  const result = await invoke<BackendPromptComposeResponse>('compose_prompt_runtime', { request });
  logRuntime('api', 'debug', '后端组装提示词完成', { promptChars: result.prompt.length });
  return result;
};

export const cancelBackendTextGeneration = async (requestId: string): Promise<void> => {
  if (!isTauri()) return;
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('api', 'warn', '取消后端文字生成任务', { requestId }, requestId);
  await invoke('cancel_text_generation', { requestId });
};

export const stageBackendUploadedImages = async (
  request: StageUploadRequest
): Promise<StageUploadResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端上传暂存任务');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await ensureUploadPreprocessListener();
  logRuntime('storage', 'info', '开始暂存上传图片', {
    requestId: request.requestId,
    group: request.group,
    files: request.files.length,
    bytes: request.files.reduce((sum, file) => sum + (file.bytes?.length || 0), 0),
    sourcePathFiles: request.files.filter(file => Boolean(file.sourcePath)).length,
  }, request.requestId);
  const result = await invoke<StageUploadResponse>('stage_uploaded_images', { request });
  logRuntime('storage', 'info', '上传图片暂存完成', {
    group: result.group,
    directory: result.directory,
    files: result.files.length,
  }, request.requestId);
  return result;
};

let uploadPreprocessListenerStarted = false;

const ensureUploadPreprocessListener = async () => {
  if (uploadPreprocessListenerStarted || !isTauri()) return;
  uploadPreprocessListenerStarted = true;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<UploadPreprocessEventPayload>('upload-preprocess://completed', event => {
      const payload = event.payload;
      logRuntime(
        'storage',
        payload.status === 'completed' ? 'info' : 'warn',
        payload.status === 'completed' ? '上传图片后台预压缩完成' : '上传图片后台预压缩失败',
        {
          group: payload.group,
          filePath: payload.filePath,
          sourceBytes: payload.sourceBytes,
          uploadBytes: payload.uploadBytes,
          elapsedMs: payload.elapsedMs,
          detail: payload.detail,
        },
        payload.requestId
      );
    });
  } catch (error) {
    logRuntime('storage', 'warn', '上传图片后台预压缩监听启动失败', error instanceof Error ? error.message : String(error));
  }
};

export const importGeneratedImageToUpload = async (
  request: ImportGeneratedImageRequest
): Promise<StageUploadResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端生成图导入');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  await ensureUploadPreprocessListener();
  logRuntime('storage', 'info', '生成图导入上传区', {
    requestId: request.requestId,
    group: request.group,
    sourcePath: request.sourcePath,
  }, request.requestId);
  const result = await invoke<StageUploadResponse>('import_generated_image_to_upload', { request });
  logRuntime('storage', 'info', '生成图导入上传区完成', {
    group: result.group,
    directory: result.directory,
    files: result.files.length,
  }, request.requestId);
  return result;
};

export const savePreviewImage = async (
  request: SavePreviewImageRequest
): Promise<BackendImageResult> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端保存预览图');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  logRuntime('storage', 'info', '保存精修预览图', {
    requestId: request.requestId,
    outputDir: request.outputDir || '(默认保存目录)',
    bytes: request.bytes.length,
  }, request.requestId);
  return invoke<BackendImageResult>('save_preview_image', { request });
};

export const cleanupStagedUploads = async (
  activeFilePaths: string[],
  maxAgeSecs = 600
): Promise<number> => {
  if (!isTauri()) return 0;
  const { invoke } = await import('@tauri-apps/api/core');
  const removed = await invoke<number>('cleanup_staged_uploads', { activeFilePaths, maxAgeSecs });
  if (removed > 0) {
    logRuntime('storage', 'info', '临时上传目录清理完成', { removed, maxAgeSecs });
  }
  return removed;
};

export const saveSmartTemplateReferenceAsset = async (
  request: SaveSmartTemplateReferenceAssetRequest
): Promise<SaveSmartTemplateReferenceAssetResponse> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持智能模板参考图持久保存');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const result = await invoke<SaveSmartTemplateReferenceAssetResponse>(
    'save_smart_template_reference_asset',
    { request }
  );
  logRuntime('storage', 'info', '智能模板参考图已保存', {
    schemeId: result.schemeId,
    itemId: result.itemId,
    kind: result.kind,
    fileName: result.fileName,
  });
  return result;
};

export const deleteSmartTemplateReferenceAssets = async (
  request: { schemeId: string; itemId?: string; kind?: 'person' | 'background' }
): Promise<number> => {
  if (!isTauri()) return 0;
  const { invoke } = await import('@tauri-apps/api/core');
  const removed = await invoke<number>('delete_smart_template_reference_assets', { request });
  if (removed > 0) {
    logRuntime('storage', 'info', '智能模板参考图已删除', { ...request, removed });
  }
  return removed;
};

export const copySmartTemplateReferenceSchemeAssets = async (
  request: { fromSchemeId: string; toSchemeId: string }
): Promise<SmartTemplateReferenceAssetCopy[]> => {
  if (!isTauri()) return [];
  const { invoke } = await import('@tauri-apps/api/core');
  const result = await invoke<{ copied: SmartTemplateReferenceAssetCopy[] }>(
    'copy_smart_template_reference_scheme_assets',
    { request }
  );
  if (result.copied.length > 0) {
    logRuntime('storage', 'info', '智能模板参考图已复制到新方案', {
      fromSchemeId: request.fromSchemeId,
      toSchemeId: request.toSchemeId,
      copied: result.copied.length,
    });
  }
  return result.copied;
};

export const cleanupSmartTemplateReferenceAssets = async (
  activeFilePaths: string[]
): Promise<number> => {
  if (!isTauri()) return 0;
  const { invoke } = await import('@tauri-apps/api/core');
  const removed = await invoke<number>('cleanup_smart_template_reference_assets', {
    request: { activeFilePaths },
  });
  if (removed > 0) {
    logRuntime('storage', 'info', '智能模板孤儿参考图清理完成', { removed });
  }
  return removed;
};

export const checkLocalFilesExist = async (
  paths: string[]
): Promise<Record<string, boolean>> => {
  const uniquePaths = Array.from(new Set(paths.filter(Boolean)));
  if (uniquePaths.length === 0) return {};
  if (!isTauri()) {
    return Object.fromEntries(uniquePaths.map(path => [path, true]));
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const result = await invoke<Array<{ path: string; exists: boolean }>>(
    'check_local_files_exist',
    { request: { paths: uniquePaths } }
  );
  return Object.fromEntries(result.map(item => [item.path, item.exists]));
};

export const toTauriFileUrl = async (filePath: string): Promise<string> => {
  if (!isTauri()) return filePath;
  const cached = tauriFileObjectUrlCache.get(filePath);
  if (cached) return cached;

  try {
    const { readFile } = await import('@tauri-apps/plugin-fs');
    const bytes = await readFile(filePath);
    const blob = new Blob([bytes], { type: guessMimeType(filePath) });
    const objectUrl = URL.createObjectURL(blob);
    tauriFileObjectUrlCache.set(filePath, objectUrl);
    return objectUrl;
  } catch (error) {
    console.warn('[Tauri Bridge] Failed to read local preview file:', filePath, error);
    throw error;
  }
};

export const toTauriFileUrlFast = async (filePath: string): Promise<string> => {
  if (!isTauri()) return filePath;
  const cached = tauriFileObjectUrlCache.get(filePath);
  if (cached) return cached;
  return LOCAL_IMAGE_PLACEHOLDER_URL;
};

export const readLocalImageAsDataUrl = async (filePath: string): Promise<string> => {
  if (!isTauri()) {
    throw new Error('当前环境不支持桌面端本地图片读取');
  }

  const { readFile } = await import('@tauri-apps/plugin-fs');
  const bytes = await readFile(filePath);
  const blob = new Blob([bytes], { type: guessMimeType(filePath) });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('读取本地图片 data URL 失败'));
      }
    };
    reader.onerror = () => reject(reader.error || new Error('读取本地图片失败'));
    reader.readAsDataURL(blob);
  });
};

export const revokeTauriFileUrls = (filePaths?: string[]) => {
  if (!isTauri()) return;
  if (!filePaths) {
    for (const objectUrl of tauriFileObjectUrlCache.values()) {
      if (objectUrl.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
    }
    tauriFileObjectUrlCache.clear();
    return;
  }

  for (const filePath of filePaths) {
    const objectUrl = tauriFileObjectUrlCache.get(filePath);
    if (!objectUrl) continue;
    if (objectUrl.startsWith('blob:')) URL.revokeObjectURL(objectUrl);
    tauriFileObjectUrlCache.delete(filePath);
  }
};
