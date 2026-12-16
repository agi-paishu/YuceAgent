// API utilities: unified proxy mode (all models go through NewAPI relay)
// Gemini models use OpenAI-compatible format with `modalities` parameter

import { extractNormalizedImageUrls } from './image-response';
import { getGptImageSize } from './gpt-image-size';
import { logRuntime } from './runtime-logger';
import { appendImageResolutionSuffix, isGeminiModelName, isGptImageModelName, resolveMappedModelName } from './model-routing';

// ─── Provider Detection ───

/** Check if a model name is a Gemini model (used to add modalities param) */
export const isGeminiModel = (model: string): boolean =>
  isGeminiModelName(model);

export const isGptImageFamilyModel = (model: string): boolean =>
  isGptImageModelName(model);

const RETRYABLE_STATUS_CODES = new Set([408, 429, 500, 502, 503, 504, 520, 521, 522, 524, 529]);
const RETRY_DELAY_MS = 1000;
const MAX_RETRY_ATTEMPTS = 5;

// ─── Image Extraction (multi-format) ───

// ─── Base64 Conversion ───

/** Convert blob URL to base64 data URL */
export const blobUrlToBase64 = async (blobUrl: string): Promise<string> => {
  if (/^data:image\/[^;]+;base64,/i.test(blobUrl.trim())) {
    return blobUrl.trim();
  }

  const res = await fetch(blobUrl);
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
};

// ─── Endpoint Normalization ───

/** Normalize endpoint: ensure it ends with /chat/completions */
export const normalizeEndpoint = (endpoint: string): string => {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  const base = trimmed.endsWith('/chat/completions')
    ? trimmed.replace(/\/chat\/completions$/, '')
    : trimmed;
  if (isChaojizhitiEndpoint(base) && !base.endsWith('/v1')) {
    return `${base}/v1/chat/completions`;
  }
  return `${base}/chat/completions`;
};

const normalizeBaseEndpoint = (endpoint: string): string => {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  return trimmed.endsWith('/chat/completions')
    ? trimmed.replace(/\/chat\/completions$/, '')
    : trimmed;
};

const isChaojizhitiEndpoint = (endpoint: string): boolean => {
  const base = normalizeBaseEndpoint(endpoint);
  try {
    const url = new URL(/^https?:\/\//i.test(base) ? base : `https://${base}`);
    const host = url.hostname.toLowerCase();
    return host === 'chaojizhiti.com' || host.endsWith('.chaojizhiti.com');
  } catch {
    return /\.?chaojizhiti\.com(?:\/|$)/i.test(base);
  }
};

const normalizeUsageBaseEndpoint = (endpoint: string): string => {
  const trimmed = normalizeBaseEndpoint(endpoint);
  return trimmed
    .replace(/\/v1beta\/models\/.*$/i, '')
    .replace(/\/v1$/i, '')
    .replace(/\/v1\/images\/(generations|edits)$/i, '')
    .replace(/\/images\/(generations|edits)$/i, '')
    .replace(/\/api\/usage\/token$/i, '');
};

const buildNewApiUsageUrls = (endpoint: string): string[] => {
  const base = normalizeUsageBaseEndpoint(endpoint);
  if (!base) return [];

  const candidates = new Set<string>();
  candidates.add(`${base}/api/usage/token`);

  return Array.from(candidates);
};

const buildImagesEndpointCandidates = (endpoint: string, path: 'generations' | 'edits'): string[] => {
  const base = normalizeBaseEndpoint(endpoint);
  if (!base) return [];

  const candidates = new Set<string>();
  if (isChaojizhitiEndpoint(base)) {
    candidates.add(`${base.replace(/\/v1$/i, '')}/v1/images/${path}`);
    return Array.from(candidates);
  }
  if (/\/v1(?:beta)?$/i.test(base)) {
    candidates.add(`${base}/images/${path}`);
  } else {
    candidates.add(`${base}/images/${path}`);
    candidates.add(`${base}/v1/images/${path}`);
  }

  return Array.from(candidates);
};

// ─── Unified API Calls (all go through NewAPI proxy) ───

interface ProxyCallOptions {
  endpoint: string;
  apiKey: string;
  model: string;
  prompt: string;
  /** Request trace id for end-to-end logging */
  requestId?: string;
  /** Abort signal for cancellation */
  signal?: AbortSignal;
  /** Pre-converted base64 data URLs for product images */
  productImages?: string[];
  /** Pre-converted base64 data URLs for reference images */
  referenceImages?: string[];
  /** Max tokens for response */
  maxTokens?: number;
  /** Text model sampling temperature */
  temperature?: number;
  /** Text model nucleus sampling */
  topP?: number;
  /** OpenAI-compatible presence penalty */
  presencePenalty?: number;
  /** OpenAI-compatible frequency penalty */
  frequencyPenalty?: number;
  /** Request timeout in milliseconds */
  timeoutMs?: number;
  /** Retry attempts for retryable errors */
  retryCount?: number;
  /** Enable streaming text response when provider supports SSE */
  stream?: boolean;
  /** Enable provider reasoning/thinking mode when supported */
  thinkingEnabled?: boolean;
  /** Provider reasoning/thinking token budget when supported */
  thinkingBudget?: number;
  /** Deterministic seed when provider supports it */
  seed?: number;
  /** Streaming token callback */
  onToken?: (delta: string) => void;
  /** Compatibility field. Image role labels are no longer added; indexing is handled by image-index grids. */
  labelMode?: string;
  /** GPT Image family quality selector */
  imageQuality?: 'low' | 'medium' | 'high';
  /** GPT Image family moderation selector */
  imageModeration?: 'low' | 'auto';
  /** GPT Image family output format */
  imageOutputFormat?: 'png' | 'jpeg';
  /** Requested output count for inline generation */
  outputCount?: number;
}

const stripDataUrl = (dataUrl: string): { mimeType: string; data: string } => {
  const match = dataUrl.match(/^data:([^;]+);base64,(.*)$/s);
  if (!match) return { mimeType: 'image/jpeg', data: dataUrl };
  return { mimeType: match[1], data: match[2].replace(/\s/g, '') };
};

const dataUrlToBlob = (dataUrl: string): Blob => {
  const { mimeType, data } = stripDataUrl(dataUrl);
  const binary = atob(data);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return new Blob([bytes], { type: mimeType });
};

const normalizeGeminiNativeEndpoint = (endpoint: string, model: string, apiKey: string): string => {
  const trimmed = endpoint.trim().replace(/\/+$/, '');
  if (trimmed.includes(':generateContent')) {
    return trimmed.includes('?') ? trimmed : `${trimmed}?key=${encodeURIComponent(apiKey)}`;
  }

  const base = trimmed.endsWith('/v1beta') ? trimmed : `${trimmed}/v1beta`;
  const resolvedModel = resolveMappedModelName(model);
  const modelPath = resolvedModel.startsWith('models/') ? resolvedModel : `models/${resolvedModel}`;
  return `${base}/${modelPath}:generateContent?key=${encodeURIComponent(apiKey)}`;
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const parseRetryAfterMs = (retryAfter: string | null): number | null => {
  if (!retryAfter) return null;

  const seconds = Number(retryAfter);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }

  const dateMs = Date.parse(retryAfter);
  if (Number.isNaN(dateMs)) return null;

  return Math.max(0, dateMs - Date.now());
};

const isRetryableNetworkError = (error: unknown): boolean => {
  if (!(error instanceof Error)) return false;

  if (typeof DOMException !== 'undefined' && error instanceof DOMException && error.name === 'AbortError') {
    return false;
  }

  return true;
};

const redactRequestUrl = (input: RequestInfo | URL): string => {
  const raw = String(input);
  try {
    const url = new URL(raw);
    if (url.searchParams.has('key')) url.searchParams.set('key', '***');
    return url.toString();
  } catch {
    return raw.replace(/([?&]key=)[^&]+/i, '$1***');
  }
};

const readResponsePreview = async (res: Response, maxLength = 4000): Promise<string> => {
  try {
    const text = await res.clone().text();
    return text.length > maxLength ? `${text.slice(0, maxLength)}... [truncated ${text.length - maxLength} chars]` : text;
  } catch (error) {
    return `读取响应内容失败: ${error instanceof Error ? error.message : String(error)}`;
  }
};

const fetchWithRetry = async (
  input: RequestInfo | URL,
  init: RequestInit,
  label: string,
  maxAttempts: number = MAX_RETRY_ATTEMPTS
): Promise<Response> => {
  const attempts = Math.max(1, Math.min(maxAttempts, MAX_RETRY_ATTEMPTS));
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      logRuntime('api', 'debug', `${label} 请求开始`, {
        attempt,
        attempts,
        url: redactRequestUrl(input),
        method: init.method || 'GET',
      });
      const res = await fetch(input, init);
      const shouldReturn = !RETRYABLE_STATUS_CODES.has(res.status) || attempt === attempts;

      if (shouldReturn) {
        const bodyPreview = res.ok ? undefined : await readResponsePreview(res);
        logRuntime('api', res.ok ? 'info' : 'error', `${label} 请求完成`, {
          status: res.status,
          statusText: res.statusText,
          attempt,
          attempts,
          url: redactRequestUrl(input),
          responseBody: bodyPreview,
        });
        return res;
      }

      const delayMs = parseRetryAfterMs(res.headers.get('retry-after')) ?? RETRY_DELAY_MS;
      const bodyPreview = await readResponsePreview(res);
      logRuntime('api', 'warn', `${label} 状态码重试`, {
        status: res.status,
        attempt,
        attempts,
        delayMs,
        url: redactRequestUrl(input),
        responseBody: bodyPreview,
      });
      console.warn(
        `⚠️ [${label}] Retryable status ${res.status}, retrying in ${delayMs}ms (${attempt}/${attempts})`
      );
      await sleep(delayMs);
    } catch (error) {
      if (!isRetryableNetworkError(error) || attempt === attempts) {
        logRuntime('api', 'error', `${label} 网络请求失败`, error instanceof Error ? error.message : String(error));
        throw error;
      }

      logRuntime('api', 'warn', `${label} 网络错误重试`, {
        attempt,
        attempts,
        delayMs: RETRY_DELAY_MS,
        error: error instanceof Error ? error.message : String(error),
      });
      console.warn(
        `⚠️ [${label}] Network error, retrying in ${RETRY_DELAY_MS}ms (${attempt}/${attempts})`,
        error
      );
      await sleep(RETRY_DELAY_MS);
    }
  }

  throw new Error(`[${label}] Unexpected retry loop exit`);
};

const geminiImagePart = (dataUrl: string) => {
  const { mimeType, data } = stripDataUrl(dataUrl);
  return {
    inline_data: {
      mime_type: mimeType,
      data,
    },
  };
};

const cleanExtractedText = (value: unknown): string => {
  return typeof value === 'string' ? value.trim() : '';
};

type ApiJsonRecord = Record<string, unknown>;

const asRecord = (value: unknown): ApiJsonRecord | null => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as ApiJsonRecord : null
);

const extractTextFromContentValue = (value: unknown): string => {
  const directText = cleanExtractedText(value);
  if (directText) return directText;

  if (Array.isArray(value)) {
    return value
      .map(extractTextFromContentValue)
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  const record = asRecord(value);
  if (!record) return '';

  for (const key of ['text', 'content', 'output_text', 'value']) {
    const text = extractTextFromContentValue(record[key]);
    if (text) return text;
  }

  return extractTextFromContentValue(record.parts);
};

const extractTextFromWrappedValue = (data: unknown): string => {
  const record = asRecord(data);
  for (const key of ['output_text', 'text', 'content']) {
    const text = extractTextFromContentValue(record?.[key]);
    if (text) return text;
  }

  if (Array.isArray(record?.output)) {
    const text = record.output
      .map((item: unknown) => {
        const itemRecord = asRecord(item);
        return extractTextFromContentValue(itemRecord?.content) || extractTextFromContentValue(itemRecord?.text);
      })
      .filter(Boolean)
      .join('\n')
      .trim();
    if (text) return text;
  }

  for (const key of ['data', 'result', 'response']) {
    if (record?.[key]) {
      const text = extractTextFromResponse(record[key]);
      if (text) return text;
    }
  }

  return '';
};

const extractTextFromResponse = (data: unknown): string => {
  const record = asRecord(data);
  if (Array.isArray(record?.candidates)) {
    const text = record.candidates
      .map((candidate: unknown) => {
        const candidateRecord = asRecord(candidate);
        const contentRecord = asRecord(candidateRecord?.content);
        return (
          extractTextFromContentValue(contentRecord?.parts)
          || extractTextFromContentValue(candidateRecord?.content)
          || extractTextFromContentValue(candidateRecord?.text)
          || extractTextFromContentValue(candidateRecord?.output)
        );
      })
      .filter(Boolean)
      .join('\n')
      .trim();
    if (text) return text;
  }

  if (Array.isArray(record?.choices)) {
    const text = record.choices
      .map((choice: unknown) => {
        const choiceRecord = asRecord(choice);
        const messageRecord = asRecord(choiceRecord?.message);
        const deltaRecord = asRecord(choiceRecord?.delta);
        return (
          extractTextFromContentValue(messageRecord?.content)
          || extractTextFromContentValue(choiceRecord?.message)
          || extractTextFromContentValue(choiceRecord?.text)
          || extractTextFromContentValue(deltaRecord?.content)
          || extractTextFromContentValue(choiceRecord?.delta)
        );
      })
      .filter(Boolean)
      .join('\n')
      .trim();
    if (text) return text;
  }

  return extractTextFromWrappedValue(data);
};

const summarizeTextResponse = (data: unknown): string => {
  const record = asRecord(data);
  const keys = record
    ? Object.keys(record).slice(0, 12).join(',')
    : Array.isArray(data) ? 'array' : typeof data;
  const choices = Array.isArray(record?.choices) ? record.choices.length : 0;
  const candidates = Array.isArray(record?.candidates) ? record.candidates.length : 0;
  const output = Array.isArray(record?.output) ? record.output.length : 0;
  const firstCandidate = Array.isArray(record?.candidates) ? asRecord(record.candidates[0]) : null;
  const firstChoice = Array.isArray(record?.choices) ? asRecord(record.choices[0]) : null;
  const candidateReason = firstCandidate?.finishReason || firstCandidate?.finish_reason || '';
  const choiceReason = firstChoice?.finish_reason || '';
  return [
    `keys=[${keys}] choices=${choices} candidates=${candidates} output=${output}`,
    candidateReason ? `candidateFinishReason=${candidateReason}` : '',
    choiceReason ? `choiceFinishReason=${choiceReason}` : '',
  ].filter(Boolean).join(' ');
};

const extractGeminiText = extractTextFromResponse;

export interface NewApiTokenUsage {
  available: number;
  used: number;
  totalGranted: number;
  unlimited: boolean;
  name?: string;
  expiresAt?: string | null;
  raw: unknown;
}

export const queryNewApiTokenUsage = async (
  endpoint: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<NewApiTokenUsage> => {
  let lastError = '';
  for (const requestUrl of buildNewApiUsageUrls(endpoint)) {
    try {
      const maskedEndpoint = requestUrl.replace(/([?&]key=)[^&\s"']+/gi, '$1***');
      const bearerToken = apiKey.trim().replace(/^Bearer\s+/i, '');
      logRuntime('api', 'debug', 'NewAPI 余额查询开始', {
        endpoint: maskedEndpoint,
        apiKeyTail: bearerToken.slice(-6),
      }, undefined, { console: false });
      const res = await fetch(requestUrl, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${bearerToken}`,
          'Accept': 'application/json',
        },
        signal,
      });
      const text = await res.text();
      const preview = text.slice(0, 400);
      logRuntime('api', res.ok ? 'info' : 'warn', 'NewAPI 余额接口返回', {
        endpoint: maskedEndpoint,
        status: res.status,
        ok: res.ok,
        preview,
      }, undefined, { console: false });
      if (!res.ok) {
        lastError = `余额接口 ${res.status}: ${text.slice(0, 200)}`;
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (parseError) {
        logRuntime('api', 'error', 'NewAPI 余额接口解析失败', {
          endpoint: maskedEndpoint,
          status: res.status,
          preview,
          error: parseError instanceof Error ? parseError.message : String(parseError),
        }, undefined, { console: false });
        lastError = `余额接口解析失败: ${parseError instanceof Error ? parseError.message : String(parseError)}`;
        continue;
      }
      const parsedRecord = asRecord(parsed);
      const data = asRecord(parsedRecord?.data) ?? parsedRecord ?? {};
      const available = Number(
        data.available
        ?? data.balance
        ?? data.remaining
        ?? data.remain_quota
        ?? data.quota
        ?? data.total_available
        ?? data.totalAvailable
        ?? data.total_available_usd
        ?? data.available_quota
        ?? 0
      );
      const used = Number(data.used ?? data.consumed ?? data.used_quota ?? data.total_used ?? 0);
      const totalGranted = Number(data.total_granted ?? data.totalGranted ?? data.granted ?? data.total_quota ?? available + used);
      const unlimited = Boolean(data.unlimited ?? data.unlimited_quota ?? data.is_unlimited);
      const rawSummary = {
        keys: Object.keys(data ?? {}).slice(0, 20),
        available,
        used,
        totalGranted,
        unlimited,
        expiresAt: typeof data.expires_at === 'string' ? data.expires_at : typeof data.expiresAt === 'string' ? data.expiresAt : null,
      };
      logRuntime('api', 'info', 'NewAPI 余额查询成功', {
        endpoint: maskedEndpoint,
        ...rawSummary,
      }, undefined, { console: false });

      return {
        available: Number.isFinite(available) ? available : 0,
        used: Number.isFinite(used) ? used : 0,
        totalGranted: Number.isFinite(totalGranted) ? totalGranted : 0,
        unlimited,
        name: typeof data.name === 'string' ? data.name : undefined,
        expiresAt: typeof data.expires_at === 'string' ? data.expires_at : typeof data.expiresAt === 'string' ? data.expiresAt : null,
        raw: parsed,
      };
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      logRuntime('api', 'error', 'NewAPI 余额查询异常', {
        endpoint: requestUrl.replace(/([?&]key=)[^&\s"']+/gi, '$1***'),
        error: error instanceof Error ? error.message : String(error),
      }, undefined, { console: false });
      lastError = error instanceof Error ? error.message : String(error);
    }
  }

  throw new Error(lastError || '余额接口不可用');
};

async function callGeminiNative(options: ProxyCallOptions & {
  wantImage?: boolean;
  aspectRatio?: string;
  resolution?: string;
}): Promise<unknown> {
  const {
    endpoint, apiKey, model, prompt,
    requestId = 'no-request-id',
    signal,
    productImages = [], referenceImages = [],
    maxTokens = 1000,
    temperature = 0.7,
    topP,
    timeoutMs = 180000,
    retryCount = MAX_RETRY_ATTEMPTS,
    thinkingEnabled = false,
    thinkingBudget,
    labelMode = 'fixed',
    wantImage = false,
    aspectRatio,
    resolution,
  } = options;

  const outputInstruction = wantImage
    ? `请输出图片。${aspectRatio ? `目标比例：${aspectRatio}。` : ''}${resolution ? `目标清晰度：${resolution}。` : ''}`
    : '请只输出文本提示词，不要输出解释。';

  const parts: ApiJsonRecord[] = [
    { text: [prompt, outputInstruction].filter(Boolean).join('\n\n') },
  ];

  if (productImages.length > 0) {
    for (const img of productImages.slice(0, wantImage ? 5 : 3)) {
      parts.push(geminiImagePart(img));
    }
  }

  if (referenceImages.length > 0) {
    for (const img of referenceImages.slice(0, wantImage ? 6 : 3)) {
      parts.push(geminiImagePart(img));
    }
  }

  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: wantImage ? ['TEXT', 'IMAGE'] : ['TEXT'],
      temperature,
      maxOutputTokens: maxTokens,
      ...(topP !== undefined ? { topP } : {}),
      ...(thinkingEnabled ? { thinkingConfig: { thinkingBudget: thinkingBudget || 1024 } } : {}),
      ...(wantImage ? {
        imageConfig: {
          imageSize: resolution || '2K',
          aspectRatio: aspectRatio || '1:1',
        },
      } : {}),
    },
    safetySettings: [
      { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
      { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' },
    ],
  };

  const providerModel = wantImage ? appendImageResolutionSuffix(model, resolution || '2K') : model;
  const requestUrl = normalizeGeminiNativeEndpoint(endpoint, providerModel, apiKey);
  const startedAt = performance.now();
  console.log(`🧭 [${requestId}] Gemini native request URL:`, requestUrl);
  console.log(`🧭 [${requestId}] Gemini native request summary:`, {
    wantImage,
    model: providerModel,
    aspectRatio: aspectRatio || '1:1',
    resolution: resolution || '2K',
    productImages: productImages.length,
    referenceImages: referenceImages.length,
    labelMode,
    temperature,
    topP,
  });

  const timeoutController = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutController.abort(), Math.max(10000, timeoutMs));
  const abortFromCaller = () => timeoutController.abort();
  signal?.addEventListener('abort', abortFromCaller, { once: true });
  const res = await fetchWithRetry(requestUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: timeoutController.signal,
    body: JSON.stringify(body),
  }, `Gemini native ${wantImage ? 'image' : 'text'} [${requestId}]`, retryCount);
  window.clearTimeout(timeoutId);
  signal?.removeEventListener('abort', abortFromCaller);

  if (!res.ok) {
    const errText = await res.text();
    logRuntime('api', 'error', `Gemini native API 返回错误体 [${requestId}]`, {
      status: res.status,
      responseBody: errText,
    }, requestId);
    throw new Error(`Gemini native API error ${res.status}: ${errText}`);
  }

  console.log(`⏱️ [${requestId}] Gemini native completed in ${Math.round(performance.now() - startedAt)}ms`);
  const data = await res.json();
  logRuntime('api', 'debug', `Gemini native 响应解析完成 [${requestId}]`, {
    keys: data && typeof data === 'object' ? Object.keys(data) : [],
    elapsedMs: Math.round(performance.now() - startedAt),
  }, requestId);
  return data;
}

export function resolveGptImageSize(ratio: string, res: string): string {
  return getGptImageSize(ratio, res) || '2048x2048';
}

async function callGptImageFamily(options: ProxyCallOptions & {
  aspectRatio?: string;
  resolution?: string;
}): Promise<unknown> {
  const {
    endpoint, apiKey, model, prompt,
    requestId = 'no-request-id',
    signal,
    productImages = [], referenceImages = [],
    aspectRatio = '1:1',
    resolution = '2K',
    imageQuality = 'low',
    imageModeration = 'low',
    imageOutputFormat = 'png',
    labelMode = 'fixed',
    outputCount = 1,
  } = options;

  const hasInputImages = productImages.length > 0 || referenceImages.length > 0;
  const requestUrls = buildImagesEndpointCandidates(endpoint, hasInputImages ? 'edits' : 'generations');
  const providerModel = appendImageResolutionSuffix(model, resolution);
  const body: Record<string, unknown> = {
    model: providerModel,
    prompt,
    size: resolveGptImageSize(aspectRatio, resolution),
    quality: imageQuality,
    moderation: imageModeration,
    output_format: imageOutputFormat,
    background: 'auto',
    n: Math.max(1, outputCount),
  };

  if (hasInputImages) {
    body.image = [...productImages, ...referenceImages];
  }

  const startedAt = performance.now();
  console.log(`🧭 [${requestId}] GPT Image request URL candidates:`, requestUrls);
  console.log(`🧭 [${requestId}] GPT Image request summary:`, {
    mode: hasInputImages ? 'edits' : 'generations',
    size: body.size,
    quality: imageQuality,
    moderation: imageModeration,
    outputFormat: imageOutputFormat,
    productImages: productImages.length,
    referenceImages: referenceImages.length,
    labelMode,
  });

  let lastError = '';

  for (const requestUrl of requestUrls) {
    try {
      const requestInit: RequestInit = hasInputImages
        ? (() => {
            const form = new FormData();
            form.append('model', String(body.model));
            form.append('prompt', String(body.prompt));
            form.append('size', String(body.size));
            form.append('quality', String(body.quality));
            form.append('moderation', String(body.moderation));
            form.append('output_format', String(body.output_format));
      form.append('background', String(body.background));
      form.append('n', String(body.n));

            const inputImages = [...productImages, ...referenceImages];
            inputImages.forEach((image, index) => {
              const blob = dataUrlToBlob(image);
              const ext = blob.type.includes('png') ? 'png' : blob.type.includes('webp') ? 'webp' : 'jpg';
              form.append('image[]', blob, `input_${index + 1}.${ext}`);
            });

            return {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${apiKey}`,
              },
              signal,
              body: form,
            };
          })()
        : {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${apiKey}`,
            },
            signal,
            body: JSON.stringify(body),
          };

      const res = await fetchWithRetry(
        requestUrl,
        requestInit,
        `GPT Image ${hasInputImages ? 'edits' : 'generations'} [${requestId}]`
      );

      const responseText = await res.text();

      if (!res.ok) {
        lastError = `GPT Image API error ${res.status}: ${responseText}`;
        logRuntime('api', 'error', `GPT Image 候选接口失败 [${requestId}]`, {
          url: redactRequestUrl(requestUrl),
          status: res.status,
          responseBody: responseText,
        }, requestId);
        console.warn(`⚠️ [${requestId}] GPT Image candidate failed:`, requestUrl, lastError);
        continue;
      }

      const trimmedText = responseText.trim();
      if (trimmedText.startsWith('<!doctype') || trimmedText.startsWith('<html')) {
        lastError = `GPT 图片接口 ${requestUrl} 返回了 HTML 页面，不是 JSON。`;
        logRuntime('api', 'warn', `GPT Image 候选接口返回 HTML [${requestId}]`, {
          url: redactRequestUrl(requestUrl),
          responseBody: trimmedText.slice(0, 1000),
        }, requestId);
        console.warn(`⚠️ [${requestId}] GPT Image candidate returned HTML:`, requestUrl);
        continue;
      }

      try {
        const data = JSON.parse(trimmedText);
        logRuntime('api', 'debug', `GPT Image 响应解析完成 [${requestId}]`, {
          url: redactRequestUrl(requestUrl),
          keys: data && typeof data === 'object' ? Object.keys(data) : [],
          responseChars: trimmedText.length,
          elapsedMs: Math.round(performance.now() - startedAt),
        }, requestId);
        console.log(`⏱️ [${requestId}] GPT Image completed in ${Math.round(performance.now() - startedAt)}ms via`, requestUrl);
        return data;
      } catch {
        lastError = `GPT 图片接口 ${requestUrl} 返回的不是有效 JSON。响应前200字：${trimmedText.slice(0, 200)}`;
        logRuntime('api', 'error', `GPT Image 响应 JSON 解析失败 [${requestId}]`, {
          url: redactRequestUrl(requestUrl),
          responseBody: trimmedText.slice(0, 2000),
        }, requestId);
        console.warn(`⚠️ [${requestId}] GPT Image candidate returned non-JSON:`, requestUrl);
      }
    } catch (error) {
      lastError = error instanceof Error ? error.message : `请求 ${requestUrl} 失败`;
      logRuntime('api', 'error', `GPT Image 候选接口异常 [${requestId}]`, {
        url: redactRequestUrl(requestUrl),
        error: lastError,
      }, requestId);
      console.warn(`⚠️ [${requestId}] GPT Image candidate exception:`, requestUrl, error);
    }
  }

  throw new Error(lastError || 'GPT 图片接口请求失败');
}

/**
 * Call text model via NewAPI proxy (works for both OpenAI and Gemini models)
 * All models use OpenAI-compatible /chat/completions endpoint
 */
export async function callTextViaProxy(options: ProxyCallOptions): Promise<string> {
  const {
    endpoint, apiKey, model, prompt,
    requestId = 'no-request-id',
    signal,
    productImages = [], referenceImages = [],
    maxTokens = 1000,
    temperature = 0.7,
    topP,
    presencePenalty,
    frequencyPenalty,
    timeoutMs = 180000,
    retryCount = MAX_RETRY_ATTEMPTS,
    stream = false,
    thinkingEnabled = false,
    thinkingBudget,
    seed,
    onToken,
    labelMode = 'fixed',
  } = options;

  // Auto-detect: Gemini models use native API, others use OpenAI-compatible
  const useGeminiNative = isGeminiModel(model);

  console.group(`%c[TEXT API] callTextViaProxy [${requestId}]`, 'color:#4fc3f7;font-weight:bold');
  console.log('📌 Model:', model);
  console.log('📌 Mode:', useGeminiNative ? 'GEMINI NATIVE' : 'OPENAI COMPATIBLE');
  console.log('📌 Endpoint configured:', Boolean(endpoint));
  console.log('📌 API Key configured:', Boolean(apiKey));
  console.log('📌 Product images:', productImages.length, '| Reference images:', referenceImages.length);
  console.log('📌 Image input mode:', 'index-grid/raw', '| Max tokens:', maxTokens, '| Temperature:', temperature, '| Stream:', stream, '| Legacy labelMode:', labelMode);
  console.log('📌 Prompt (前200字):', prompt.slice(0, 200));

  if (useGeminiNative) {
    console.log('🔀 → Routing to Gemini native API');
    try {
      const data = await callGeminiNative({
        endpoint, apiKey, model, prompt, requestId, signal,
        productImages, referenceImages, maxTokens, temperature, topP, retryCount,
        timeoutMs, stream, thinkingEnabled, thinkingBudget, labelMode,
        wantImage: false,
      });
      const text = extractGeminiText(data);
      if (!text.trim()) {
        throw new Error(`文字模型返回成功，但响应中没有可用文本内容：${summarizeTextResponse(data)}`);
      }
      console.log('✅ Gemini native response text (前200字):', text.slice(0, 200));
      console.groupEnd();
      return text;
    } catch (err) {
      console.error('❌ Gemini native call failed:', err);
      console.groupEnd();
      throw err;
    }
  }

  // Build multimodal content array
  const content: ApiJsonRecord[] = [{ type: 'text', text: prompt }];

  for (const img of productImages.slice(0, 3)) {
    content.push({ type: 'image_url', image_url: { url: img.slice(0, 50) + '...' } });
  }
  for (const img of referenceImages.slice(0, 3)) {
    content.push({ type: 'image_url', image_url: { url: img.slice(0, 50) + '...' } });
  }

  const requestUrl = normalizeEndpoint(endpoint);
  const requestBody = {
    model,
    messages: [{ role: 'user', content }],
    max_tokens: maxTokens,
    temperature,
    ...(topP !== undefined ? { top_p: topP } : {}),
    ...(presencePenalty !== undefined ? { presence_penalty: presencePenalty } : {}),
    ...(frequencyPenalty !== undefined ? { frequency_penalty: frequencyPenalty } : {}),
    ...(seed !== undefined ? { seed } : {}),
    ...(thinkingEnabled ? { reasoning_effort: 'medium', ...(thinkingBudget ? { thinking_budget: thinkingBudget } : {}) } : {}),
    ...(stream ? { stream: true } : {}),
  };

  console.log('🌐 Request URL:', requestUrl);
  console.log('📦 Request body (structure):', JSON.stringify({
    model: requestBody.model,
    max_tokens: requestBody.max_tokens,
    temperature: requestBody.temperature,
    top_p: requestBody.top_p,
    stream: requestBody.stream,
    messages_content_parts: content.length,
  }));

  // Rebuild content with full images for actual request
  const realContent: ApiJsonRecord[] = [{ type: 'text', text: prompt }];
  for (const img of productImages.slice(0, 3)) {
    realContent.push({ type: 'image_url', image_url: { url: img } });
  }
  for (const img of referenceImages.slice(0, 3)) {
    realContent.push({ type: 'image_url', image_url: { url: img } });
  }

  try {
    const timeoutController = new AbortController();
    const timeoutId = window.setTimeout(() => timeoutController.abort(), Math.max(10000, timeoutMs));
    const abortFromCaller = () => timeoutController.abort();
    signal?.addEventListener('abort', abortFromCaller, { once: true });

    const realBody = {
      model,
      messages: [{ role: 'user', content: realContent }],
      max_tokens: maxTokens,
      temperature,
      ...(topP !== undefined ? { top_p: topP } : {}),
      ...(presencePenalty !== undefined ? { presence_penalty: presencePenalty } : {}),
      ...(frequencyPenalty !== undefined ? { frequency_penalty: frequencyPenalty } : {}),
      ...(seed !== undefined ? { seed } : {}),
      ...(thinkingEnabled ? { reasoning_effort: 'medium', ...(thinkingBudget ? { thinking_budget: thinkingBudget } : {}) } : {}),
      ...(stream ? { stream: true } : {}),
    };

    const res = await fetchWithRetry(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      signal: timeoutController.signal,
      body: JSON.stringify(realBody),
    }, `Text API [${requestId}]`, retryCount);
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortFromCaller);

    console.log('📡 Response status:', res.status, res.statusText);

    if (!res.ok) {
      const errText = await res.text();
      console.error('❌ Text API error:', res.status, errText);
      console.groupEnd();
      throw new Error(`Text API error ${res.status}: ${errText}`);
    }

    if (stream && onToken && res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith(':')) continue;
          const payload = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed;
          if (payload === '[DONE]') {
            console.groupEnd();
            return fullText;
          }
          try {
            const chunk = JSON.parse(payload);
            const delta = chunk.choices?.[0]?.delta?.content || chunk.choices?.[0]?.message?.content || '';
            if (delta) {
              fullText += delta;
              onToken(delta);
            }
          } catch {
            // Ignore non-JSON SSE keepalive lines.
          }
        }
      }
      console.groupEnd();
      return fullText;
    }

    const data = await res.json();
    console.log('📥 Response data keys:', Object.keys(data));
    console.log('📥 Response data:', JSON.stringify(data).slice(0, 500));

    const result = extractTextFromResponse(data);
    if (result) {
      console.log('✅ Extracted text (前200字):', result.slice(0, 200));
      console.groupEnd();
      return result;
    }
    const responseSummary = summarizeTextResponse(data);
    console.warn('⚠️ No text content found in response:', responseSummary);
    console.groupEnd();
    throw new Error(`文字模型返回成功，但响应中没有可用文本内容：${responseSummary}`);
  } catch (err) {
    console.error('❌ Text API call failed:', err);
    console.groupEnd();
    throw err;
  }
}

/**
 * Call image generation model via NewAPI proxy
 * For Gemini models: adds `modalities: ['text', 'image']` to trigger image output
 * For OpenAI models: uses standard format (model handles image generation natively)
 */
export async function callImageViaProxy(options: ProxyCallOptions & {
  aspectRatio?: string;
  resolution?: string;
  labelMode?: string;
}): Promise<string[]> {
  const {
    endpoint, apiKey, model, prompt,
    requestId = 'no-request-id',
    signal,
    productImages = [], referenceImages = [],
    aspectRatio = '1:1', resolution = '2K',
    imageQuality = 'low',
    imageOutputFormat = 'png',
    labelMode = 'fixed',
    outputCount = 1,
  } = options;

  // Auto-detect: Gemini models use native API, others use OpenAI-compatible
  const useGeminiNative = isGeminiModel(model);
  const useGptImageFamily = isGptImageFamilyModel(model) && !useGeminiNative;

  console.group(`%c[IMAGE API] callImageViaProxy [${requestId}]`, 'color:#ff9800;font-weight:bold');
  console.log('📌 Model:', model);
  console.log('📌 Mode:', useGeminiNative ? 'GEMINI NATIVE' : useGptImageFamily ? 'GPT IMAGE API' : 'OPENAI COMPATIBLE');
  console.log('📌 Endpoint configured:', Boolean(endpoint));
  console.log('📌 API Key configured:', Boolean(apiKey));
  console.log('📌 Aspect ratio:', aspectRatio, '| Resolution:', resolution, '| Quality:', imageQuality);
  if (useGptImageFamily) {
    console.log('📌 Output format:', imageOutputFormat);
  }
  console.log('📌 Product images:', productImages.length, '| Reference images:', referenceImages.length);
  console.log('📌 Image input mode:', 'index-grid/raw', '| Legacy labelMode:', labelMode);
  console.log('📌 Prompt (前200字):', prompt.slice(0, 200));

  if (useGeminiNative) {
    console.log('🔀 → Routing to Gemini native API');
    const nativePrompt = prompt;
    try {
      const data = await callGeminiNative({
        endpoint, apiKey, model, requestId, signal,
        prompt: nativePrompt,
        productImages, referenceImages,
        aspectRatio, resolution, labelMode,
        wantImage: true,
      });
      const dataRecord = asRecord(data);
      console.log('📥 Gemini native response keys:', Object.keys(dataRecord ?? {}));
      console.log('📥 Gemini native response (前500字):', JSON.stringify(data).slice(0, 500));
      const images = extractNormalizedImageUrls(data);
      console.log('✅ Extracted', images.length, 'images from Gemini native response');
      console.groupEnd();
      return images;
    } catch (err) {
      console.error('❌ Gemini native image call failed:', err);
      console.groupEnd();
      throw err;
    }
  }

  if (useGptImageFamily) {
    try {
      const data = await callGptImageFamily({
        endpoint, apiKey, model, prompt, requestId, signal,
        productImages, referenceImages,
        aspectRatio, resolution, imageQuality: 'low', imageModeration: 'low', imageOutputFormat, labelMode, outputCount,
      });
      const dataRecord = asRecord(data);
      console.log('📥 GPT Image response keys:', Object.keys(dataRecord ?? {}));
      console.log('📥 GPT Image response (前500字):', JSON.stringify(data).slice(0, 500));
      const images = extractNormalizedImageUrls(data);
      console.log('✅ Extracted', images.length, 'images from GPT Image response');
      console.groupEnd();
      return images;
    } catch (err) {
      console.error('❌ GPT Image call failed:', err);
      console.groupEnd();
      throw err;
    }
  }

  // Build multimodal content
  const content: ApiJsonRecord[] = [];

  if (productImages.length > 0) {
    for (const img of productImages.slice(0, 5)) {
      content.push({ type: 'image_url', image_url: { url: img } });
    }
  }

  if (referenceImages.length > 0) {
    for (const img of referenceImages.slice(0, 6)) {
      content.push({ type: 'image_url', image_url: { url: img } });
    }
  }

  content.push({ type: 'text', text: prompt });

  const size = resolveImageSize(aspectRatio, resolution);
  const providerModel = appendImageResolutionSuffix(model, resolution);

  const body: ApiJsonRecord = {
    model: providerModel,
    messages: [{ role: 'user', content }],
    max_tokens: 2000,
    size,
    imageSize: resolution,
    aspect_ratio: aspectRatio,
  };

  if (isGeminiModel(model)) {
    body.modalities = ['text', 'image'];
  }

  const requestUrl = normalizeEndpoint(endpoint);
  console.log('🌐 Request URL:', requestUrl);
  console.log('📦 Request body:', JSON.stringify({
    model: body.model,
    max_tokens: body.max_tokens,
    size: body.size,
    imageSize: body.imageSize,
    aspect_ratio: body.aspect_ratio,
    modalities: body.modalities,
    content_parts: content.length,
    content_types: content.map((c) => c.type),
  }));

  try {
    const res = await fetchWithRetry(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      signal,
      body: JSON.stringify(body),
    }, `Image API [${requestId}]`);

    console.log('📡 Response status:', res.status, res.statusText);
    console.log('📡 Response headers:', Object.fromEntries(res.headers.entries()));

    if (!res.ok) {
      const errText = await res.text();
      console.error('❌ Image API error:', res.status, errText);
      console.groupEnd();
      throw new Error(`Image API error ${res.status}: ${errText}`);
    }

    const data = await res.json();
    const responseRecord = asRecord(data);
    const choices = Array.isArray(responseRecord?.choices) ? responseRecord.choices : [];
    const firstChoice = asRecord(choices[0]);
    const firstMessage = asRecord(firstChoice?.message);
    const messageContent = firstMessage?.content;
    console.log('📥 Response data keys:', Object.keys(responseRecord ?? {}));
    console.log('📥 Response choices:', choices.length, '| First choice keys:', firstChoice ? Object.keys(firstChoice) : 'N/A');
    console.log('📥 Response message content type:', typeof messageContent);
    if (typeof messageContent === 'string') {
      console.log('📥 Content (前300字):', messageContent.slice(0, 300));
    } else if (Array.isArray(messageContent)) {
      console.log('📥 Content array parts:', messageContent.map((part: unknown) => {
        const partRecord = asRecord(part);
        return {
          type: partRecord?.type,
          hasImageUrl: Boolean(partRecord?.image_url),
          textPreview: typeof partRecord?.text === 'string' ? partRecord.text.slice(0, 100) : undefined,
        };
      }));
    }
    console.log('📥 Full response (前1000字):', JSON.stringify(data).slice(0, 1000));

    const images = extractNormalizedImageUrls(data);
    console.log('✅ Extracted images count:', images.length);
    if (images.length > 0) {
      console.log('✅ First image preview:', images[0].slice(0, 80) + '...');
    } else {
      console.warn('⚠️ No images extracted! Response may have unexpected format.');
    }
    console.groupEnd();
    return images;
  } catch (err) {
    console.error('❌ Image API call failed:', err);
    console.groupEnd();
    throw err;
  }
}

// ─── Helpers ───

/** Convert aspect ratio + resolution to pixel size string (e.g. "1024x1024") */
export function resolveImageSize(ratio: string, res: string): string {
  const baseMap: Record<string, number> = { '1K': 1024, '2K': 2048, '4K': 4096 };
  const base = baseMap[res] || 2048;
  const [w, h] = ratio.split(':').map(Number);
  if (!w || !h) return `${base}x${base}`;
  const max = Math.max(w, h);
  return `${Math.round((w / max) * base)}x${Math.round((h / max) * base)}`;
}
