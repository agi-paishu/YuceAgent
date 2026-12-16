export type RuntimeLogLevel = 'debug' | 'info' | 'warn' | 'error';
export type RuntimeLogModule = 'system' | 'api' | 'image' | 'video' | 'chat' | 'storage';

export interface RuntimeLogEntry {
  id: string;
  time: string;
  timestamp: number;
  level: RuntimeLogLevel;
  module: RuntimeLogModule;
  message: string;
  detail?: string;
  requestId?: string;
}

export interface RuntimeLogOptions {
  console?: boolean;
  persist?: boolean;
}

const MAX_RUNTIME_LOGS = 3000;
const RUNTIME_LOG_STORAGE_KEY = 'guanghe_runtime_logs';
const RUNTIME_LOG_ENTRY_EVENT = 'runtime-log://entry';
const RUNTIME_LOG_CLEAR_EVENT = 'runtime-log://clear';

const isTauriRuntime = () => typeof window !== 'undefined' && ('__TAURI__' in window || '__TAURI_INTERNALS__' in window);

const loadPersistedLogs = (): RuntimeLogEntry[] => {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RUNTIME_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(-MAX_RUNTIME_LOGS) : [];
  } catch {
    return [];
  }
};

let runtimeLogs: RuntimeLogEntry[] = loadPersistedLogs();
const listeners = new Set<(logs: RuntimeLogEntry[]) => void>();
let eventSyncStarted = false;

const formatTime = () =>
  new Date().toLocaleString('zh-CN', {
    hour12: false,
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

const SENSITIVE_KEY_PATTERN = /(api[_-]?key|apikey|authorization|bearer|token|secret|password|signing)/i;
const BYTE_ARRAY_KEY_PATTERN = /(bytes|buffer|arraybuffer|uint8array)/i;

const redactSensitiveString = (value: string) =>
  value
    .replace(/([?&]key=)[^&\s"']+/gi, '$1***')
    .replace(/(authorization["']?\s*[:=]\s*["']?\s*bearer\s+)[^"',\s]+/gi, '$1***')
    .replace(/(bearer\s+)[A-Za-z0-9._-]{12,}/gi, '$1***')
    .replace(/sk-[A-Za-z0-9_-]{12,}/g, 'sk-***');

const looksLikeLargeBase64 = (value: string) => {
  if (value.length < 1000) return false;
  const sample = value.slice(0, 1000).replace(/\s/g, '');
  return sample.length > 800 && /^[A-Za-z0-9+/=]+$/.test(sample);
};

const sanitizeRuntimeDetail = (value: unknown, key = '', depth = 0): unknown => {
  if (value === undefined || value === null || value === '') return value;
  if (SENSITIVE_KEY_PATTERN.test(key)) return '***';
  if (typeof value === 'string') {
    const redacted = redactSensitiveString(value);
    if (/^data:image\//i.test(redacted)) {
      return `[redacted data-url chars=${redacted.length}]`;
    }
    if (looksLikeLargeBase64(redacted)) {
      return `[redacted base64-like string chars=${redacted.length} prefix=${redacted.slice(0, 16)}]`;
    }
    return redacted;
  }
  if (typeof value !== 'object') return value;
  if (depth > 8) return '[redacted nested object]';
  if (Array.isArray(value)) {
    if (BYTE_ARRAY_KEY_PATTERN.test(key) && value.every(item => typeof item === 'number')) {
      return `[redacted byte-array length=${value.length}]`;
    }
    const visible = value.slice(0, 50).map(item => sanitizeRuntimeDetail(item, key, depth + 1));
    return value.length > visible.length
      ? [...visible, `[omitted ${value.length - visible.length} items]`]
      : visible;
  }
  const output: Record<string, unknown> = {};
  for (const [entryKey, entryValue] of Object.entries(value as Record<string, unknown>).slice(0, 80)) {
    output[entryKey] = sanitizeRuntimeDetail(entryValue, entryKey, depth + 1);
  }
  const keyCount = Object.keys(value as Record<string, unknown>).length;
  if (keyCount > 80) {
    output.__omittedKeys = keyCount - 80;
  }
  return output;
};

const stringifyDetail = (detail?: unknown) => {
  if (detail === undefined || detail === null || detail === '') return undefined;
  const sanitized = sanitizeRuntimeDetail(detail);
  if (typeof sanitized === 'string') return sanitized;
  try {
    return JSON.stringify(sanitized, null, 2);
  } catch {
    return redactSensitiveString(String(detail));
  }
};

const notify = () => {
  const snapshot = runtimeLogs;
  listeners.forEach(listener => listener(snapshot));
};

const persistLogs = () => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RUNTIME_LOG_STORAGE_KEY, JSON.stringify(runtimeLogs.slice(-MAX_RUNTIME_LOGS)));
  } catch {
    window.localStorage.setItem(RUNTIME_LOG_STORAGE_KEY, JSON.stringify(runtimeLogs.slice(-500)));
  }
};

const appendRuntimeLog = (entry: RuntimeLogEntry) => {
  if (runtimeLogs.some(log => log.id === entry.id)) return;
  runtimeLogs = [...runtimeLogs, entry].slice(-MAX_RUNTIME_LOGS);
  persistLogs();
  notify();
};

const emitRuntimeEvent = async (event: string, payload?: unknown) => {
  if (!isTauriRuntime()) return;
  try {
    const { emit } = await import('@tauri-apps/api/event');
    await emit(event, payload);
  } catch {
    // Runtime logging must never break the main workflow.
  }
};

const startEventSync = async () => {
  if (eventSyncStarted || !isTauriRuntime()) return;
  eventSyncStarted = true;
  try {
    const { listen } = await import('@tauri-apps/api/event');
    await listen<RuntimeLogEntry>(RUNTIME_LOG_ENTRY_EVENT, event => {
      appendRuntimeLog(event.payload);
    });
    await listen(RUNTIME_LOG_CLEAR_EVENT, () => {
      runtimeLogs = [];
      persistLogs();
      notify();
    });
  } catch {
    // Keep browser/WebView fallback working even if event permissions fail.
  }
};

export const logRuntime = (
  module: RuntimeLogModule,
  level: RuntimeLogLevel,
  message: string,
  detail?: unknown,
  requestId?: string,
  options: RuntimeLogOptions = {}
) => {
  const shouldPersist = options.persist !== false;
  const shouldWriteConsole = options.console !== false;
  const safeDetail = sanitizeRuntimeDetail(detail);
  const entry: RuntimeLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    time: formatTime(),
    timestamp: Date.now(),
    level,
    module,
    message,
    detail: stringifyDetail(detail),
    requestId,
  };
  if (shouldPersist) {
    appendRuntimeLog(entry);
    void emitRuntimeEvent(RUNTIME_LOG_ENTRY_EVENT, entry);
  }

  if (!shouldWriteConsole) return;
  const consoleMessage = `[${module.toUpperCase()}] ${message}`;
  if (level === 'error') console.error(consoleMessage, safeDetail ?? '');
  else if (level === 'warn') console.warn(consoleMessage, safeDetail ?? '');
  else console.log(consoleMessage, safeDetail ?? '');
};

export const getRuntimeLogs = () => runtimeLogs;

export const clearRuntimeLogs = () => {
  runtimeLogs = [];
  persistLogs();
  notify();
  void emitRuntimeEvent(RUNTIME_LOG_CLEAR_EVENT);
};

export const subscribeRuntimeLogs = (listener: (logs: RuntimeLogEntry[]) => void) => {
  void startEventSync();
  listeners.add(listener);
  listener(runtimeLogs);
  return () => {
    listeners.delete(listener);
  };
};

export const exportRuntimeLogsText = () =>
  runtimeLogs
    .map(log => {
      const head = `[${log.time}] [${log.level.toUpperCase()}] [${log.module}]${log.requestId ? ` [${log.requestId}]` : ''} ${log.message}`;
      return log.detail ? `${head}\n${log.detail}` : head;
    })
    .join('\n\n');
