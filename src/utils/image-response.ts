export type ImageCandidateSource =
  | 'data.b64_json'
  | 'data.url'
  | 'message.content.text'
  | 'message.content.image_url'
  | 'message.images'
  | 'gemini.inlineData'
  | 'gemini.inline_data'
  | 'gemini.markdown'
  | 'gemini.text';

export interface NormalizedImage {
  sourceType: ImageCandidateSource;
  mimeType: string;
  dataUrl: string;
  payload: string;
  warnings: string[];
}

interface ImageCandidate {
  sourceType: ImageCandidateSource;
  value: string;
  mimeType?: string;
}

type JsonRecord = Record<string, unknown>;

const DATA_URL_REGEX = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=\s]+)$/i;
const MARKDOWN_DATA_URL_REGEX = /!\[.*?\]\((data:image\/[^;]+;base64,[A-Za-z0-9+/\n=\s]+)\)/gi;
const HTML_PREFIX_REGEX = /^\s*<!doctype|^\s*<html/i;

const asRecord = (value: unknown): JsonRecord | null => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : null
);

const asString = (value: unknown): string => (typeof value === 'string' ? value : '');

const normalizeBase64Payload = (payload: string) => payload.replace(/\s/g, '');

const inferMimeType = (payload: string, fallback = 'image/png'): string => {
  const normalized = normalizeBase64Payload(payload);
  if (normalized.startsWith('iVBORw0KGgo')) return 'image/png';
  if (normalized.startsWith('/9j/')) return 'image/jpeg';
  if (normalized.startsWith('UklGR')) return 'image/webp';
  if (normalized.startsWith('R0lGOD')) return 'image/gif';
  return fallback;
};

const decodeBase64ByteLength = (payload: string): number | null => {
  try {
    return atob(normalizeBase64Payload(payload)).length;
  } catch {
    return null;
  }
};

export const normalizeImageDataUrl = (raw: string, fallbackMimeType = 'image/png'): string | null => {
  const normalized = normalizeImagePayload(raw, fallbackMimeType);
  return normalized?.dataUrl || null;
};

const normalizeImagePayload = (
  raw: string,
  fallbackMimeType = 'image/png',
  sourceType: ImageCandidateSource = 'data.b64_json'
): NormalizedImage | null => {
  const trimmed = raw.trim();
  if (!trimmed || HTML_PREFIX_REGEX.test(trimmed)) return null;

  const warnings: string[] = [];
  let mimeType = fallbackMimeType;
  let payload = '';

  const dataUrlMatch = trimmed.match(DATA_URL_REGEX);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase();
    payload = normalizeBase64Payload(dataUrlMatch[2]);
  } else {
    payload = normalizeBase64Payload(trimmed);
    mimeType = inferMimeType(payload, fallbackMimeType);
    warnings.push('normalized_from_raw_base64');
  }

  const byteLength = decodeBase64ByteLength(payload);
  if (!byteLength) return null;
  if (byteLength < 1024) warnings.push('very_small_image_payload');

  return {
    sourceType,
    mimeType,
    payload,
    dataUrl: `data:${mimeType};base64,${payload}`,
    warnings,
  };
};

const collectOpenAiCandidates = (data: unknown): ImageCandidate[] => {
  const candidates: ImageCandidate[] = [];
  const source = asRecord(data);
  if (!source) return candidates;

  if (Array.isArray(source.data)) {
    for (const item of source.data) {
      const record = asRecord(item);
      if (!record) continue;
      const b64Json = asString(record.b64_json);
      const url = asString(record.url);
      if (b64Json) {
        candidates.push({ sourceType: 'data.b64_json', value: b64Json });
      }
      if (url) {
        candidates.push({ sourceType: 'data.url', value: url });
      }
    }
  }

  const firstChoice = Array.isArray(source.choices) ? asRecord(source.choices[0]) : null;
  const choice = asRecord(firstChoice?.message);
  if (!choice) return candidates;

  const content = choice.content;
  if (typeof content === 'string') {
    candidates.push({ sourceType: 'message.content.text', value: content });
  }

  if (Array.isArray(content)) {
    for (const part of content) {
      const partRecord = asRecord(part);
      if (!partRecord) continue;
      const imageUrl = asRecord(partRecord.image_url);
      if (partRecord.type === 'image_url') {
        const url = asString(imageUrl?.url);
        if (url) candidates.push({ sourceType: 'message.content.image_url', value: url });
      }
      if (partRecord.type === 'text') {
        const text = asString(partRecord.text);
        if (text) candidates.push({ sourceType: 'message.content.text', value: text });
      }
    }
  }

  if (Array.isArray(choice.images)) {
    for (const img of choice.images) {
      const imageRecord = asRecord(img);
      const value = asString(asRecord(imageRecord?.image_url)?.url) || asString(imageRecord?.url) || asString(img);
      if (value) candidates.push({ sourceType: 'message.images', value });
    }
  }

  return candidates;
};

const collectGeminiCandidates = (data: unknown): ImageCandidate[] => {
  const candidates: ImageCandidate[] = [];
  const source = asRecord(data);
  const rawCandidates = Array.isArray(source?.candidates) ? source.candidates : [];

  for (const candidate of rawCandidates) {
    const candidateRecord = asRecord(candidate);
    const content = asRecord(candidateRecord?.content);
    const parts = Array.isArray(content?.parts) ? content.parts : [];
    for (const part of parts) {
      const partRecord = asRecord(part);
      const inlineData = asRecord(partRecord?.inlineData);
      const inlineDataMimeType = asString(inlineData?.mimeType);
      const inlineDataPayload = asString(inlineData?.data);
      if (inlineDataPayload && inlineDataMimeType.startsWith('image/')) {
        candidates.push({
          sourceType: 'gemini.inlineData',
          value: inlineDataPayload,
          mimeType: inlineDataMimeType,
        });
        continue;
      }

      const inlineDataSnake = asRecord(partRecord?.inline_data);
      const inlineDataSnakeMimeType = asString(inlineDataSnake?.mime_type);
      const inlineDataSnakePayload = asString(inlineDataSnake?.data);
      if (inlineDataSnakePayload && inlineDataSnakeMimeType.startsWith('image/')) {
        candidates.push({
          sourceType: 'gemini.inline_data',
          value: inlineDataSnakePayload,
          mimeType: inlineDataSnakeMimeType,
        });
        continue;
      }

      const text = asString(partRecord?.text);
      if (text) {
        let markdownMatched = false;
        for (const match of text.matchAll(MARKDOWN_DATA_URL_REGEX)) {
          markdownMatched = true;
          candidates.push({ sourceType: 'gemini.markdown', value: match[1] });
        }
        if (!markdownMatched) {
          candidates.push({ sourceType: 'gemini.text', value: text });
        }
      }
    }
  }

  return candidates;
};

export const extractNormalizedImages = (data: unknown): NormalizedImage[] => {
  const normalized: NormalizedImage[] = [];
  const seen = new Set<string>();
  const allCandidates = [...collectOpenAiCandidates(data), ...collectGeminiCandidates(data)];

  for (const candidate of allCandidates) {
    const normalizedImage = normalizeImagePayload(
      candidate.value,
      candidate.mimeType || 'image/png',
      candidate.sourceType
    );

    if (!normalizedImage) continue;
    if (seen.has(normalizedImage.payload)) continue;
    seen.add(normalizedImage.payload);
    normalized.push(normalizedImage);
  }

  return normalized;
};

export const extractNormalizedImageUrls = (data: unknown): string[] =>
  extractNormalizedImages(data).map(image => image.dataUrl);
