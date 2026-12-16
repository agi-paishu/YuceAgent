import { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';

interface AgentMessageContentProps {
  content: string;
}

type MediaKind = 'image' | 'video';

interface MediaItem {
  kind: MediaKind;
  source: string;
  label: string;
}

interface MessageLabels {
  image: string;
  video: string;
  loadFailed: string;
  unsupportedVideo: string;
  inlineUnsupported: string;
  inlineImageHidden: string;
  inlineVideoHidden: string;
  loadRemote: string;
  remoteMediaNotice: string;
}

const MAX_DATA_URL_CHARS = 14 * 1024 * 1024;
const MAX_JSON_NODES = 256;
const MARKDOWN_IMAGE_PATTERN = /!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+["'][^"']*["'])?\s*\)/gi;
const SOURCE_PATTERN = /(?:https?:\/\/[^\s<>"'`)\]]+|blob:[^\s<>"'`)\]]+|data:(?:image|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+)/gi;
const INLINE_MEDIA_PATTERN = /data:(?:image|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=_-]+/gi;

const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp']);
const videoExtensions = new Set(['mp4', 'webm', 'ogg', 'ogv', 'mov', 'm4v']);
const allowedImageDataTypes = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif', 'image/avif', 'image/bmp']);
const allowedVideoDataTypes = new Set(['video/mp4', 'video/webm', 'video/ogg']);

const isNonPublicHostname = (hostname: string) => {
  const normalized = hostname.trim().toLocaleLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !normalized
    || normalized === 'localhost'
    || normalized.endsWith('.localhost')
    || normalized === 'localhost.localdomain'
    || normalized.endsWith('.localdomain')
    || normalized.endsWith('.local')
    || normalized.endsWith('.internal')
    || normalized.endsWith('.lan')
    || normalized === 'home.arpa'
    || normalized.endsWith('.home.arpa')
  ) return true;

  const ipv4 = normalized.split('.').map(part => Number(part));
  if (ipv4.length === 4 && ipv4.every(part => Number.isInteger(part) && part >= 0 && part <= 255)) {
    const [a, b] = ipv4;
    return a === 0
      || a === 10
      || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 198 && (b === 18 || b === 19))
      || a >= 224;
  }

  // Avoid partial IPv6 parsing mistakes (including IPv4-mapped and compressed
  // loopback forms). Public media can use a DNS host instead of a literal.
  if (normalized.includes(':')) return true;
  return false;
};

const extensionFromUrl = (source: string) => {
  try {
    const pathname = new URL(source).pathname;
    return pathname.split('.').pop()?.toLocaleLowerCase() || '';
  } catch {
    return '';
  }
};

const mediaKindFromSource = (source: string, hintedKind?: MediaKind): MediaKind | null => {
  const trimmed = source.trim();
  const dataMatch = /^data:([^;,]+);base64,/i.exec(trimmed);
  if (dataMatch) {
    if (trimmed.length > MAX_DATA_URL_CHARS) return null;
    const mimeType = dataMatch[1].toLocaleLowerCase();
    if (allowedImageDataTypes.has(mimeType)) return 'image';
    if (allowedVideoDataTypes.has(mimeType)) return 'video';
    return null;
  }

  if (trimmed.startsWith('blob:')) return hintedKind || null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  // Model and tool output is untrusted. Automatic previews must not turn the
  // desktop webview into a client-side SSRF primitive for local/private hosts.
  if (parsed.protocol !== 'https:' || isNonPublicHostname(parsed.hostname)) return null;

  const extension = extensionFromUrl(trimmed);
  if (imageExtensions.has(extension)) return 'image';
  if (videoExtensions.has(extension)) return 'video';
  return hintedKind || null;
};

const keyHint = (key: string, owner?: Record<string, unknown>): MediaKind | undefined => {
  const normalized = key.toLocaleLowerCase();
  if (/image|thumbnail|poster|cover|avatar/.test(normalized)) return 'image';
  if (/video|movie|clip/.test(normalized)) return 'video';

  const typeValue = owner && ['mimeType', 'mime_type', 'mediaType', 'media_type', 'type', 'kind']
    .map(candidate => owner[candidate])
    .find(value => typeof value === 'string');
  if (typeof typeValue === 'string') {
    if (/image/i.test(typeValue)) return 'image';
    if (/video/i.test(typeValue)) return 'video';
  }
  return undefined;
};

const appendMedia = (items: MediaItem[], source: string, label: string, hintedKind?: MediaKind) => {
  const normalizedSource = source.trim();
  const kind = mediaKindFromSource(normalizedSource, hintedKind);
  if (!kind || items.some(item => item.source === normalizedSource)) return;
  items.push({ kind, source: normalizedSource, label: label.trim() });
};

const mediaFromJson = (value: unknown, items: MediaItem[]) => {
  let visited = 0;
  const walk = (
    current: unknown,
    key = '',
    owner?: Record<string, unknown>,
    depth = 0,
    inheritedHint?: MediaKind,
  ) => {
    if (depth > 8 || visited >= MAX_JSON_NODES) return;
    visited += 1;
    const currentHint = keyHint(key, owner) || inheritedHint;

    if (typeof current === 'string') {
      const label = /^(?:url|src|source|path|output)$/i.test(key) ? '' : key;
      appendMedia(items, current, label, currentHint);
      return;
    }
    if (Array.isArray(current)) {
      current.forEach(item => walk(item, key, undefined, depth + 1, currentHint));
      return;
    }
    if (!current || typeof current !== 'object') return;

    const object = current as Record<string, unknown>;
    const mime = ['mimeType', 'mime_type'].map(candidate => object[candidate]).find(item => typeof item === 'string');
    const base64 = ['b64_json', 'base64', 'dataBase64', 'data_base64']
      .map(candidate => object[candidate])
      .find(item => typeof item === 'string');
    if (typeof mime === 'string' && typeof base64 === 'string' && !base64.startsWith('data:')) {
      const normalizedMime = mime.toLocaleLowerCase();
      const supportedMime = allowedImageDataTypes.has(normalizedMime) || allowedVideoDataTypes.has(normalizedMime);
      if (supportedMime && base64.length <= MAX_DATA_URL_CHARS) {
        appendMedia(items, `data:${normalizedMime};base64,${base64}`, key, normalizedMime.startsWith('video/') ? 'video' : 'image');
      }
    }
    Object.entries(object).forEach(([childKey, child]) => walk(child, childKey, object, depth + 1, currentHint));
  };
  walk(value);
};

const parseMessage = (content: string, labels: MessageLabels) => {
  const media: MediaItem[] = [];
  let visibleText = content;

  visibleText = visibleText.replace(MARKDOWN_IMAGE_PATTERN, (_match, alt: string, source: string) => {
    appendMedia(media, source, alt, 'image');
    return alt.trim() ? `[${alt.trim()}]` : '';
  });

  for (const match of content.matchAll(SOURCE_PATTERN)) {
    appendMedia(media, match[0], '', undefined);
  }

  try {
    mediaFromJson(JSON.parse(content.trim()), media);
  } catch {
    // Most messages are plain text; JSON extraction is an optional enhancement.
  }

  visibleText = visibleText.replace(INLINE_MEDIA_PATTERN, source => {
    const kind = mediaKindFromSource(source);
    if (!kind) return labels.inlineUnsupported;
    return kind === 'image' ? labels.inlineImageHidden : labels.inlineVideoHidden;
  });
  visibleText = visibleText.replace(
    /("(?:b64_json|base64|dataBase64|data_base64)"\s*:\s*")[a-z0-9+/=_-]{256,}("?)/gi,
    `$1${labels.inlineUnsupported}$2`,
  );

  return { visibleText: visibleText.trim(), media };
};

const mediaKey = (item: MediaItem, index: number) => {
  let hash = 2166136261;
  const sample = item.source.length > 1024
    ? `${item.source.slice(0, 512)}${item.source.slice(-512)}`
    : item.source;
  for (let cursor = 0; cursor < sample.length; cursor += 1) {
    hash = Math.imul(hash ^ sample.charCodeAt(cursor), 16777619);
  }
  return `${item.kind}-${index}-${item.source.length}-${hash >>> 0}`;
};

function MediaPreview({ item, labels }: { item: MediaItem; labels: MessageLabels }) {
  const [failed, setFailed] = useState(false);
  const isRemote = /^https:/i.test(item.source);
  const [remoteAllowed, setRemoteAllowed] = useState(!isRemote);
  const label = item.label || (item.kind === 'image' ? labels.image : labels.video);
  if (failed) {
    return <div className="rounded-btn border-line border-red-300/20 bg-red-500/5 p-3 text-xs text-red-100/70">{labels.loadFailed}：{label}</div>;
  }
  if (!remoteAllowed) {
    return (
      <div className="rounded-btn border-line border-amber-300/20 bg-amber-300/5 p-3">
        <div className="text-xs font-bold text-amber-100/80">{label}</div>
        <div className="mt-1 text-[10px] leading-relaxed text-text-main/45">{labels.remoteMediaNotice}</div>
        <button
          type="button"
          onClick={() => setRemoteAllowed(true)}
          className="agent-secondary-button mt-3"
        >
          {labels.loadRemote}
        </button>
      </div>
    );
  }

  return (
    <figure className="overflow-hidden rounded-btn border-line border-border-line/20 bg-bg-base/50">
      {item.kind === 'image' ? (
        <img
          src={item.source}
          alt={label}
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="max-h-[32rem] w-full object-contain"
        />
      ) : (
        <video
          src={item.source}
          controls
          playsInline
          preload="metadata"
          onError={() => setFailed(true)}
          className="max-h-[32rem] w-full bg-black object-contain"
        >
          {labels.unsupportedVideo}
        </video>
      )}
      <figcaption className="border-t-line border-border-line/15 px-3 py-2 text-[10px] text-text-main/45">{label}</figcaption>
    </figure>
  );
}

export default function AgentMessageContent({ content }: AgentMessageContentProps) {
  const { t } = useI18n();
  const labels = useMemo<MessageLabels>(() => ({
    image: t('agentChat.media.generatedImage'),
    video: t('agentChat.media.generatedVideo'),
    loadFailed: t('agentChat.media.loadFailed'),
    unsupportedVideo: t('agentChat.media.unsupportedVideo'),
    inlineUnsupported: t('agentChat.media.inlineUnsupported'),
    inlineImageHidden: t('agentChat.media.inlineImageHidden'),
    inlineVideoHidden: t('agentChat.media.inlineVideoHidden'),
    loadRemote: t('agentChat.media.loadRemote'),
    remoteMediaNotice: t('agentChat.media.remoteMediaNotice'),
  }), [t]);
  const parsed = useMemo(() => parseMessage(content, labels), [content, labels]);

  return (
    <div className="space-y-3">
      {parsed.visibleText && <div className="whitespace-pre-wrap break-words">{parsed.visibleText}</div>}
      {parsed.media.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {parsed.media.map((item, index) => <MediaPreview key={mediaKey(item, index)} item={item} labels={labels} />)}
        </div>
      )}
    </div>
  );
}
