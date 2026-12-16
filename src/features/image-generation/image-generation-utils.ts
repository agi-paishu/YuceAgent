import type { Dispatch, SetStateAction } from 'react';
import type { GeneratedPreviewItem, GenerationMode, ImageItem, ReferenceImageRole } from '../../types';
import type { GenerationLogSession } from '../../components/preview/PreviewPanel';

export const createRequestId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const normalizeGeneratedImageSourcePath = (value: string) => {
  const trimmed = value.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    try {
      const pathname = decodeURIComponent(new URL(trimmed).pathname);
      return pathname.replace(/^\/([A-Za-z]:\/)/, '$1');
    } catch {
      return decodeURIComponent(trimmed.replace(/^file:\/\/(?:localhost)?/, '')).replace(/^\/([A-Za-z]:\/)/, '$1');
    }
  }
  if (trimmed.startsWith('asset://') || trimmed.startsWith('http://asset.localhost') || trimmed.startsWith('https://asset.localhost')) {
    try {
      const pathname = decodeURIComponent(new URL(trimmed).pathname);
      return pathname.replace(/^\/([A-Za-z]:\/)/, '$1');
    } catch {
      return trimmed;
    }
  }
  return trimmed;
};

const IMAGE_INDEX_PROMPT_DIRECTIVE = '【图片索引图说明】：图片中包含“图片索引图”，它只用于识别图片编号和用途，不能出现在最终结果中。';

const getReferenceRoleLabel = (role?: ReferenceImageRole) => {
  if (role === 'personReference') return '人物参考图';
  if (role === 'backgroundReference') return '背景参考图';
  return '参考图';
};

export const buildReferenceIndexLabel = (image: Pick<ImageItem, 'referenceRole'>, index: number) =>
  `${getReferenceRoleLabel(image.referenceRole)}${index + 1}`;

export const hasExplicitImageIndexReference = (promptText = '') =>
  /@(?:产品图|参考图|图片|人物参考图|背景参考图)\s*\d+/u.test(promptText);

export const shouldBuildImageIndexGrid = (
  productCount: number,
  referenceCount: number,
  promptText = ''
) => {
  const normalizedProductCount = Math.max(0, productCount);
  const normalizedReferenceCount = Math.max(0, referenceCount);
  if (normalizedProductCount <= 0 && normalizedReferenceCount <= 0) return false;
  if (normalizedProductCount > 0 && normalizedReferenceCount > 0) return true;
  return hasExplicitImageIndexReference(promptText);
};

export const buildImageIndexPromptDirective = (referenceLabels: string[] = []) => {
  void referenceLabels;
  return IMAGE_INDEX_PROMPT_DIRECTIVE;
};

export const prependImageIndexDirective = (prompt: string, referenceLabels: string[] = []) =>
  `${buildImageIndexPromptDirective(referenceLabels)}\n\n${prompt}`;

export const appendUniqueImages = (
  previous: GeneratedPreviewItem[],
  next: GeneratedPreviewItem[],
  maxItems = 100
) => {
  const incoming = next.filter(image => Boolean(image.previewUrl));
  const incomingKeys = new Set(incoming.map(image => image.fullFilePath || image.fullUrl || image.previewUrl));
  const merged = [...incoming];
  for (const image of next) {
    const key = image.fullFilePath || image.fullUrl || image.previewUrl;
    incomingKeys.add(key);
  }
  for (const image of previous) {
    const key = image.fullFilePath || image.fullUrl || image.previewUrl;
    if (!incomingKeys.has(key)) merged.push(image);
  }
  return merged.slice(0, maxItems);
};

export const appendUniquePaths = (previous: string[], next: string[], maxItems = 100) => {
  const incoming = next.filter(Boolean);
  const seen = new Set(incoming);
  const merged = [...incoming];
  for (const filePath of previous) {
    if (filePath && !seen.has(filePath)) {
      seen.add(filePath);
      merged.push(filePath);
    }
  }
  return merged.slice(0, maxItems);
};

export const stringifyGenerationError = (error: unknown, fallback = '未知错误') => {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error === 'string') return error.trim() || fallback;
  if (error == null) return fallback;
  try {
    return JSON.stringify(error) || fallback;
  } catch {
    return String(error) || fallback;
  }
};

export const extractFailureCode = (message: string) => {
  const normalized = message.trim();
  if (!normalized || /^unknown$/i.test(normalized)) return '获取失败';
  const withoutReqwestBooleanDiagnostics = normalized.replace(
    /\b(?:timeout|connect|request|body|decode|status)\s*:\s*(?:true|false|none|null)\b/gi,
    ''
  );

  const explicitStatusMatch =
    normalized.match(/["']?status[_\s-]*code["']?\s*[:=]\s*["']?([45]\d{2})["']?/i) ||
    normalized.match(/["']?statusCode["']?\s*[:=]\s*["']?([45]\d{2})["']?/i) ||
    normalized.match(/["']?status["']?\s*[:=]\s*["']?([45]\d{2})["']?/i);
  if (explicitStatusMatch) return explicitStatusMatch[1];

  const arrowStatusMatch = normalized.match(/->\s*([45]\d{2})\s*:/);
  if (arrowStatusMatch) return arrowStatusMatch[1];

  const httpStatusMatch = normalized.match(/\b(?:HTTP|status)\s+([45]\d{2})\b/i);
  if (httpStatusMatch) return httpStatusMatch[1];

  const prefixedErrorCodeMatch = normalized.match(/^([A-Z][A-Z0-9_]{2,}):/);
  if (prefixedErrorCodeMatch) return prefixedErrorCodeMatch[1];

  const codeMatch =
    normalized.match(/(?:^|[\s,{])["']?(?:error_?code|errorCode|code)["']?\s*[:=]\s*["']?([A-Za-z0-9_.-]+)["']?/i);
  if (codeMatch && !/^(?:true|false|none|null)$/i.test(codeMatch[1])) return codeMatch[1];

  const statusMatch = normalized.match(/\b([45]\d{2})\b/);
  if (statusMatch) return statusMatch[1];

  if (/request canceled/i.test(normalized)) return 'canceled';
  if (/timeout|timed\s*out|超时/i.test(withoutReqwestBooleanDiagnostics)) return '请求超时';
  if (/max[_\s-]*tokens?|finishReason\s*=\s*MAX_TOKENS|candidateFinishReason\s*=\s*MAX_TOKENS|length/i.test(withoutReqwestBooleanDiagnostics)) return '输出截断';
  if (/no valid images extracted from model response|no\s+valid\s+images|no\s+image|missing\s+image|没有返回图片|未返回图片|分镜表图片生成失败/i.test(withoutReqwestBooleanDiagnostics)) return '模型未返回图片';
  if (/invalid\s+json|returned invalid json|response_json_invalid|parse|解析失败|JSON\s*无效/i.test(withoutReqwestBooleanDiagnostics)) return '响应解析失败';
  if (/forbidden\s+path|not\s+allowed\s+on\s+the\s+scope|permission|权限|scope/i.test(withoutReqwestBooleanDiagnostics)) return '路径权限';
  if (/api\s*key|apikey|unauthorized|invalid\s+key|invalid\s+(?:access\s+)?token|access\s+token|bearer\s+token|token\s+(?:missing|not\s+provided|expired|invalid)|认证|鉴权|未授权/i.test(withoutReqwestBooleanDiagnostics)) return '认证失败';
  if (/quota|credit|balance|billing|insufficient|余额|额度|欠费/i.test(withoutReqwestBooleanDiagnostics)) return '额度不足';
  if (/safety|blocked|policy|content[_\s-]*filter|审核|安全拦截|违规/i.test(withoutReqwestBooleanDiagnostics)) return '安全拦截';
  if (/model\s+not\s+found|invalid\s+model|unsupported\s+model|模型不存在|模型不可用|模型配置缺少/i.test(withoutReqwestBooleanDiagnostics)) return '模型不可用';
  if (/save|write|保存|写入/i.test(withoutReqwestBooleanDiagnostics)) return '保存失败';
  if (/request failed|network|connection|fetch|failed to fetch|网络|连接/i.test(withoutReqwestBooleanDiagnostics)) return '网络错误';
  if (/empty|blank|no\s+data|响应为空/i.test(withoutReqwestBooleanDiagnostics)) return '响应为空';
  if (/获取失败/i.test(withoutReqwestBooleanDiagnostics)) return '获取失败';
  if (/生成失败|图片生成失败/i.test(withoutReqwestBooleanDiagnostics)) return '生成失败';
  return '获取失败';
};

const extractLogStyleName = (message: string) => {
  const match = message.match(/\bstyle=([^\s]+)/i);
  return match?.[1] || '';
};

export const buildRetryLogLine = (attempt: number, total: number, message: string) =>
  `${extractLogStyleName(message) ? `款式: ${extractLogStyleName(message)} | ` : ''}重试 | 第 ${attempt} 次 | 剩余: ${Math.max(total - attempt, 0)} | 原因: ${extractFailureCode(message)}`;

export const getPathLeaf = (value?: string) => {
  if (!value) return '';
  const normalized = value.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[/\\]+/).filter(Boolean);
  return parts.at(-1) || normalized;
};

export const getPathDirLeaf = (value?: string) => {
  if (!value) return '';
  const normalized = value.replace(/[\\/]+$/, '');
  const parts = normalized.split(/[/\\]+/).filter(Boolean);
  return parts.length > 1 ? parts[parts.length - 2] : '';
};

export const summarizeDebugPaths = (paths: string[] = [], maxItems = 10) => {
  const items = paths.filter(Boolean);
  return {
    count: items.length,
    items: items.slice(0, maxItems).map(getPathLeaf),
    omitted: Math.max(items.length - maxItems, 0),
  };
};

export const summarizeDebugInlineImages = (images: string[] = [], maxItems = 10) => {
  const items = images.filter(Boolean);
  return {
    count: items.length,
    chars: items.slice(0, maxItems).map(image => image.length),
    omitted: Math.max(items.length - maxItems, 0),
  };
};

const normalizeLocalPathForCompare = (value: string) =>
  value.trim().replace(/\\/g, '/').replace(/\/+$/, '');

export const isLocalPathInsideDir = (filePath: string, dirPath: string) => {
  const file = normalizeLocalPathForCompare(filePath);
  const dir = normalizeLocalPathForCompare(dirPath);
  return Boolean(file && dir && (file === dir || file.startsWith(`${dir}/`)));
};

export const buildLogSummaryLine = (
  imageModel: string,
  generationMode: GenerationMode,
  aspectRatio: string,
  resolution: string,
  savePath: string,
) => {
  const targetFolder = savePath.trim() ? getPathLeaf(savePath.trim()) : '默认批次目录';
  const modeLabel = generationMode === 'single' ? '单次' : generationMode === 'concurrent' ? '并发' : '内联';
  return `模型: ${imageModel} | 模式: ${modeLabel} | 比例: ${aspectRatio} | 分辨率: ${resolution} | 文件夹: ${targetFolder}`;
};

export const formatDurationSeconds = (durationMs: number) => `${(durationMs / 1000).toFixed(1)}秒`;

export const upsertGenerationLogSession = (
  setLogs: Dispatch<SetStateAction<GenerationLogSession[]>>,
  session: GenerationLogSession,
  maxItems = 1000
) => {
  setLogs(previous => [
    ...previous.filter(item => item.id !== session.id),
    session,
  ].slice(-maxItems));
};

export const pushGenerationLogLine = (
  previous: GenerationLogSession[],
  sessionId: string,
  line: string,
  patch?: Partial<GenerationLogSession>,
  maxItems = 1000
) => {
  if (line.includes('图片索引图')) {
    return previous
      .map(session => session.id === sessionId ? { ...session, ...patch } : session)
      .slice(-maxItems);
  }

  return previous
    .map(session => session.id === sessionId
      ? {
          ...session,
          ...patch,
          lines: [
            ...(session.lines || []),
            {
              timestampMs: Date.now(),
              text: line,
            },
          ],
        }
      : session)
    .slice(-maxItems);
};

export const appendGenerationLogLine = (
  setLogs: Dispatch<SetStateAction<GenerationLogSession[]>>,
  sessionId: string,
  line: string,
  patch?: Partial<GenerationLogSession>,
  maxItems = 1000
) => {
  setLogs(previous => pushGenerationLogLine(previous, sessionId, line, patch, maxItems));
};

export const compactPreviewItems = (items: Array<GeneratedPreviewItem | null>) => {
  const next: GeneratedPreviewItem[] = [];
  for (const item of items) {
    if (item) next.push(item);
  }
  return next;
};
