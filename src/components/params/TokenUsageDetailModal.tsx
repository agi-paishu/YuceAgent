import { useEffect, useMemo, useRef, useState } from 'react';
import { isTauri } from '../../hooks/usePlatform';
import { logRuntime } from '../../utils/runtime-logger';
import { queryNewApiTokenLogsViaBackend } from '../../utils/tauri-bridge';
import { BRAND } from '../../config/brand';

type LogTypeFilter = 'all' | '1' | '2' | '3' | '4' | '5';
type SuccessFilter = 'all' | 'success' | 'failed';
type TimePreset = 'all' | 'today' | '7d' | '30d' | 'custom';

interface TokenLogItem {
  id?: number | null;
  type?: number | null;
  content?: string | null;
  model_name?: string | null;
  token_name?: string | null;
  quota?: number | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  created_at?: number | null;
  user_id?: number | null;
  [key: string]: unknown;
}

interface TokenUsageDetailModalProps {
  isOpen: boolean;
  endpoint: string;
  apiKey: string;
  onClose: () => void;
}

const TYPE_LABELS: Record<Exclude<LogTypeFilter, 'all'>, string> = {
  '1': '充值',
  '2': '消费',
  '3': '管理',
  '4': '错误',
  '5': '系统',
};
const QUOTA_UNIT = 500000;
const LOG_CACHE_TTL_MS = 60 * 1000;
const tokenLogCache = new Map<string, { at: number; rows: TokenLogItem[] }>();
const tokenLogInflight = new Map<string, Promise<TokenLogItem[]>>();

const formatTime = (value?: number | null) => {
  if (!value) return '--';
  const date = new Date(value > 1e12 ? value : value * 1000);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleString('zh-CN', { hour12: false });
};

const toNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const formatFee = (quota: number) => (quota / QUOTA_UNIT).toFixed(4);
const formatTotalFee = (fee: number) => fee.toFixed(4);
const getDateInputValue = (offsetDays = 0) => {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offsetDays);
  return date.toISOString().slice(0, 10);
};

const pickString = (value: unknown) => (typeof value === 'string' ? value : '');
const pickNumber = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

const normalizeTokenLogItem = (item: Record<string, unknown>): TokenLogItem => ({
  ...item,
  id: pickNumber(item.id ?? item.ID ?? item.log_id ?? item.logId),
  type: pickNumber(item.type ?? item.log_type ?? item.logType),
  content: pickString(item.content ?? item.message ?? item.detail ?? item.error),
  model_name: pickString(item.model_name ?? item.modelName ?? item.model),
  token_name: pickString(item.token_name ?? item.tokenName ?? item.name ?? item.token),
  quota: pickNumber(item.quota ?? item.usage ?? item.cost ?? item.tokens),
  prompt_tokens: pickNumber(item.prompt_tokens ?? item.promptTokens ?? item.prompt),
  completion_tokens: pickNumber(item.completion_tokens ?? item.completionTokens ?? item.completion),
  created_at: pickNumber(item.created_at ?? item.createdAt ?? item.created_time ?? item.createdTime ?? item.time),
  user_id: pickNumber(item.user_id ?? item.userId),
});

const normalizeTokenLogResponse = (payload: unknown): TokenLogItem[] => {
  const collectArray = (candidate: unknown): TokenLogItem[] => {
    if (!Array.isArray(candidate)) return [];
    return candidate.filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object' && !Array.isArray(entry)).map(normalizeTokenLogItem);
  };

  if (Array.isArray(payload)) return collectArray(payload);
  if (!payload || typeof payload !== 'object') return [];

  const record = payload as Record<string, unknown>;
  const candidates = [
    record.data,
    (record.data as Record<string, unknown> | undefined)?.items,
    (record.data as Record<string, unknown> | undefined)?.rows,
    (record.data as Record<string, unknown> | undefined)?.logs,
    record.items,
    record.rows,
    record.logs,
  ];
  for (const candidate of candidates) {
    const rows = collectArray(candidate);
    if (rows.length > 0) return rows;
  }
  return [];
};

const extractLogQueryError = (payload: unknown): string | null => {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as Record<string, unknown>;
  const failed = record.success === false || record.code === false;
  if (!failed) return null;
  const message = typeof record.message === 'string' ? record.message : '';
  return message || '当前 key 没有可用日志或查询被拒绝';
};

const looksLikeFailure = (item: TokenLogItem) => {
  if (item.type === 4) return true;
  const content = `${item.content || ''}`.toLowerCase();
  return content.includes('error') || content.includes('fail') || content.includes('失败') || content.includes('错误');
};

const downloadBinaryFile = async (fileName: string, bytes: Uint8Array) => {
  if (isTauri()) {
    const { saveBinaryWithDialog } = await import('../../utils/tauri-bridge');
    await saveBinaryWithDialog(bytes, fileName, [{ name: 'Excel 文件', extensions: ['xlsx'] }]);
    return;
  }
  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const loadTokenLogsOnce = async (
  endpoint: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<TokenLogItem[]> => {
  const normalizedEndpoint = endpoint.trim().replace(/\/+$/, '');
  const normalizedKey = apiKey.trim();
  const cacheKey = `${normalizedEndpoint}|${normalizedKey.slice(-12)}`;
  const cached = tokenLogCache.get(cacheKey);
  if (cached && Date.now() - cached.at < LOG_CACHE_TTL_MS) {
    logRuntime('api', 'debug', '复用 NewAPI 详细日志缓存', {
      endpoint: normalizedEndpoint,
      keyTail: normalizedKey.slice(-6),
      count: cached.rows.length,
    });
    return cached.rows;
  }

  const existing = tokenLogInflight.get(cacheKey);
  if (existing) {
    logRuntime('api', 'debug', '复用 NewAPI 详细日志进行中的请求', {
      endpoint: normalizedEndpoint,
      keyTail: normalizedKey.slice(-6),
    });
    return existing;
  }

  const request = (async () => {
    const raw = isTauri()
      ? await queryNewApiTokenLogsViaBackend(endpoint, apiKey)
      : await (async () => {
          const requestUrl = new URL(`${normalizedEndpoint}/api/log/token`);
          requestUrl.searchParams.set('key', normalizedKey);
          const response = await fetch(requestUrl.toString(), {
            method: 'GET',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${normalizedKey.replace(/^Bearer\s+/i, '')}`,
            },
            signal,
          });
          const text = await response.text();
          if (!response.ok) {
            throw new Error(`日志接口 ${response.status}: ${text.slice(0, 200)}`);
          }
          return JSON.parse(text);
        })();
    const queryError = extractLogQueryError(raw);
    if (queryError) {
      throw new Error(queryError);
    }
    const rows = normalizeTokenLogResponse(raw);
    tokenLogCache.set(cacheKey, { at: Date.now(), rows });
    return rows;
  })();

  tokenLogInflight.set(cacheKey, request);
  try {
    return await request;
  } finally {
    tokenLogInflight.delete(cacheKey);
  }
};

export default function TokenUsageDetailModal({
  isOpen,
  endpoint,
  apiKey,
  onClose,
}: TokenUsageDetailModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rows, setRows] = useState<TokenLogItem[]>([]);
  const [timePreset, setTimePreset] = useState<TimePreset>('all');
  const [timeMenuOpen, setTimeMenuOpen] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [modelName, setModelName] = useState('');
  const [logType, setLogType] = useState<LogTypeFilter>('all');
  const [successFilter, setSuccessFilter] = useState<SuccessFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const startDateInputRef = useRef<HTMLInputElement | null>(null);
  const endDateInputRef = useRef<HTMLInputElement | null>(null);

  const applyTimePreset = (preset: TimePreset) => {
    setTimePreset(preset);
    const today = getDateInputValue(0);
    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
      return;
    }
    if (preset === '7d') {
      setStartDate(getDateInputValue(-6));
      setEndDate(today);
      return;
    }
    if (preset === '30d') {
      setStartDate(getDateInputValue(-29));
      setEndDate(today);
      return;
    }
    if (preset === 'all') {
      setStartDate('');
      setEndDate('');
    }
  };

  const timeLabel = useMemo(() => {
    if (timePreset === 'today') return '今天';
    if (timePreset === '7d') return '近 7 天';
    if (timePreset === '30d') return '近 30 天';
    if (timePreset === 'custom') return startDate || endDate ? `${startDate || '开始'} ~ ${endDate || '结束'}` : '自定义';
    return '全部时间';
  }, [timePreset, startDate, endDate]);

  const openNativeDatePicker = (inputRef: { current: HTMLInputElement | null }) => {
    const input = inputRef.current;
    if (!input) return;
    const picker = input as HTMLInputElement & { showPicker?: () => void };
    if (typeof picker.showPicker === 'function') {
      picker.showPicker();
      return;
    }
    input.focus();
    input.click();
  };

  useEffect(() => {
    if (!isOpen) return;
    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        if (!endpoint.trim() || !apiKey.trim()) {
          throw new Error('端点或 API Key 为空');
        }
        const items = await loadTokenLogsOnce(endpoint, apiKey, controller.signal);
        setRows(items);
        setPage(1);
        logRuntime('api', 'info', '余额详细日志加载成功', {
          count: items.length,
          endpoint: endpoint.trim(),
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        logRuntime('api', 'error', '余额详细日志加载失败', message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [isOpen, endpoint, apiKey]);

  const filteredRows = useMemo(() => {
    const startTs = startDate ? new Date(`${startDate}T00:00:00`).getTime() : null;
    const endTs = endDate ? new Date(`${endDate}T23:59:59`).getTime() : null;
    return rows.filter(item => {
      const createdAt = item.created_at ? (item.created_at > 1e12 ? item.created_at : item.created_at * 1000) : 0;
      if (startTs && createdAt < startTs) return false;
      if (endTs && createdAt > endTs) return false;
      if (modelName.trim() && !`${item.model_name || ''}`.toLowerCase().includes(modelName.trim().toLowerCase())) return false;
      if (logType !== 'all' && Number(item.type || 0) !== Number(logType)) return false;
      if (successFilter === 'success' && looksLikeFailure(item)) return false;
      if (successFilter === 'failed' && !looksLikeFailure(item)) return false;
      return true;
    });
  }, [rows, startDate, endDate, modelName, logType, successFilter]);

  const totalFee = useMemo(
    () => filteredRows.reduce((sum, item) => sum + toNumber(item.quota) / QUOTA_UNIT, 0),
    [filteredRows],
  );
  const totalPromptTokens = useMemo(
    () => filteredRows.reduce((sum, item) => sum + toNumber(item.prompt_tokens), 0),
    [filteredRows],
  );
  const totalCompletionTokens = useMemo(
    () => filteredRows.reduce((sum, item) => sum + toNumber(item.completion_tokens), 0),
    [filteredRows],
  );
  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  useEffect(() => {
    setPage(1);
  }, [startDate, endDate, modelName, logType, successFilter, pageSize]);

  const exportExcel = async () => {
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = BRAND.appName;
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('token_logs');
    sheet.columns = [
      { header: '时间', key: 'time', width: 22 },
      { header: '类型', key: 'type', width: 10 },
      { header: '模型', key: 'model', width: 24 },
      { header: '费用', key: 'fee', width: 12 },
      { header: '输入', key: 'prompt', width: 12 },
      { header: '输出', key: 'completion', width: 12 },
    ];

    filteredRows.forEach(item => {
      sheet.addRow({
        time: formatTime(item.created_at),
        type: TYPE_LABELS[String(item.type || '4') as Exclude<LogTypeFilter, 'all'>] || `类型 ${item.type || '--'}`,
        model: item.model_name || '--',
        fee: formatFee(toNumber(item.quota)),
        prompt: item.prompt_tokens ?? '--',
        completion: item.completion_tokens ?? '--',
      });
    });

    sheet.getRow(1).font = { bold: true };
    sheet.eachRow(row => {
      row.alignment = { wrapText: true, vertical: 'top' };
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const stamp = new Date().toLocaleString('zh-CN', { hour12: false }).replace(/[/:]/g, '').replace(/\s+/g, '-');
    await downloadBinaryFile(`余额用量日志-${stamp}.xlsx`, new Uint8Array(buffer));
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-xl flex items-center justify-center p-4">
      <div className="w-[min(1200px,96vw)] max-h-[92vh] rounded-panel border-line border-secondary/20 bg-bg-base/95 shadow-panel overflow-hidden flex flex-col">
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-line border-secondary/10">
          <div>
            <div className="text-sm font-black text-secondary tracking-widest">余额 / 用量详细日志</div>
            <div className="mt-1 text-[10px] text-text-main/45">当前 key：仅查询当前配置的 API Key 日志，可按时间、模型、类型和成功状态筛选</div>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={exportExcel} className="rounded-btn border-line border-secondary/20 bg-secondary/10 px-3 py-2 text-[11px] font-bold text-secondary hover:bg-secondary/20">导出 Excel</button>
            <button onClick={onClose} className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-[11px] font-bold text-text-main/70 hover:bg-white/10">关闭</button>
          </div>
        </div>

        <div className="p-4 border-b border-line border-secondary/10 grid grid-cols-2 xl:grid-cols-5 gap-2">
          <div className="relative">
            <button
              type="button"
              onClick={() => setTimeMenuOpen(v => !v)}
              className="w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/40 text-left flex items-center justify-between gap-2"
            >
              <span>{timeLabel}</span>
              <span className="text-[10px] text-text-main/40">查询时间</span>
            </button>
            {timeMenuOpen ? (
              <div className="absolute z-10 mt-2 w-[360px] rounded-panel border-line border-secondary/20 bg-bg-base shadow-panel p-3">
                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  {[
                    ['all', '全部时间'],
                    ['today', '今天'],
                    ['7d', '近 7 天'],
                    ['30d', '近 30 天'],
                  ].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => {
                        applyTimePreset(value as TimePreset);
                        setTimeMenuOpen(false);
                      }}
                      className={`rounded-btn border-line border-border-line/20 px-3 py-2 text-left ${timePreset === value ? 'bg-secondary/20 text-secondary' : 'bg-bg-input text-text-main/70 hover:bg-white/10'}`}
                    >
                      {label}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setTimePreset('custom');
                    }}
                    className={`rounded-btn border-line border-border-line/20 px-3 py-2 text-left col-span-2 ${timePreset === 'custom' ? 'bg-secondary/20 text-secondary' : 'bg-bg-input text-text-main/70 hover:bg-white/10'}`}
                  >
                    自定义时间
                  </button>
                </div>
                {timePreset === 'custom' ? (
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => openNativeDatePicker(startDateInputRef)}
                      className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-left text-xs outline-none focus:border-secondary/40 text-text-main/70 hover:bg-white/10"
                    >
                      {startDate ? `开始日期：${startDate.replace(/-/g, '/')}` : '选择开始日期'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openNativeDatePicker(endDateInputRef)}
                      className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-left text-xs outline-none focus:border-secondary/40 text-text-main/70 hover:bg-white/10"
                    >
                      {endDate ? `结束日期：${endDate.replace(/-/g, '/')}` : '选择结束日期'}
                    </button>
                    <input
                      ref={startDateInputRef}
                      type="date"
                      value={startDate}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        setTimePreset('custom');
                      }}
                      className="sr-only"
                    />
                    <input
                      ref={endDateInputRef}
                      type="date"
                      value={endDate}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setTimePreset('custom');
                      }}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => setTimeMenuOpen(false)}
                      className="col-span-2 rounded-btn border-line border-secondary/20 bg-secondary/10 px-3 py-2 text-[11px] font-bold text-secondary hover:bg-secondary/20"
                    >
                      完成
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          <input value={modelName} onChange={(e) => setModelName(e.target.value)} placeholder="模型名" className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/40" />
          <select value={logType} onChange={(e) => setLogType(e.target.value as LogTypeFilter)} className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/40">
            <option value="all">全部类型</option>
            <option value="1">充值</option>
            <option value="2">消费</option>
            <option value="3">管理</option>
            <option value="4">错误</option>
            <option value="5">系统</option>
          </select>
          <select value={successFilter} onChange={(e) => setSuccessFilter(e.target.value as SuccessFilter)} className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/40">
            <option value="all">全部结果</option>
            <option value="success">成功</option>
            <option value="failed">失败</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setStartDate('');
              setEndDate('');
              setTimePreset('all');
            }}
            className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/40 text-text-main/70 hover:bg-white/10"
          >
            清空时间
          </button>
        </div>

        <div className="px-4 py-2 flex items-center justify-between gap-3 text-[11px] text-text-main/50 border-b border-line border-secondary/10">
          <div className="flex flex-wrap gap-3">
            <span>记录: {filteredRows.length}</span>
            <span>总费用: {formatTotalFee(totalFee)}</span>
            <span>输入: {totalPromptTokens.toFixed(0)}</span>
            <span>输出: {totalCompletionTokens.toFixed(0)}</span>
          </div>
          <div className="flex items-center gap-2">
            <label className="text-[10px] text-text-main/40">每页</label>
            <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} className="rounded-btn border-line border-border-line/20 bg-bg-input px-2 py-1 text-[11px] outline-none">
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-text-main/45">正在加载当前 key 的日志…</div>
          ) : error ? (
            <div className="p-6 text-sm text-red-300">加载失败：{error}</div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-bg-base/95 backdrop-blur border-b border-line border-secondary/10 text-[10px] uppercase tracking-wider text-text-main/45">
                <tr>
                  <th className="px-3 py-2">时间</th>
                  <th className="px-3 py-2">类型</th>
                  <th className="px-3 py-2">模型</th>
                  <th className="px-3 py-2">费用</th>
                  <th className="px-3 py-2">输入</th>
                  <th className="px-3 py-2">输出</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-sm text-text-main/40">没有符合条件的日志</td>
                  </tr>
                ) : pageRows.map((item, index) => {
                  const failed = looksLikeFailure(item);
                  return (
                    <tr key={`${item.id ?? 'row'}-${index}`} className={`border-b border-line/40 ${failed ? 'bg-red-500/5' : ''}`}>
                      <td className="px-3 py-2 text-[11px] text-text-main/55 whitespace-nowrap">{formatTime(item.created_at)}</td>
                      <td className={`px-3 py-2 text-[11px] font-bold ${item.type === 4 || failed ? 'text-red-300' : 'text-secondary'}`}>{item.type ? (TYPE_LABELS[String(item.type) as Exclude<LogTypeFilter, 'all'>] || `类型 ${item.type}`) : '--'}</td>
                      <td className="px-3 py-2 text-[11px] text-text-main/70 max-w-40 truncate">{item.model_name || '--'}</td>
                      <td className="px-3 py-2 text-[11px] text-text-main/70">{formatFee(toNumber(item.quota))}</td>
                      <td className="px-3 py-2 text-[11px] text-text-main/70">{item.prompt_tokens ?? '--'}</td>
                      <td className="px-3 py-2 text-[11px] text-text-main/70">{item.completion_tokens ?? '--'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-4 py-3 border-t border-line border-secondary/10 flex items-center justify-between gap-3 text-[11px] text-text-main/45">
          <div>第 {currentPage} / {totalPages} 页</div>
          <div className="flex items-center gap-2">
            <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={currentPage <= 1} className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-1.5 disabled:opacity-40">上一页</button>
            <button onClick={() => setPage(p => Math.min(totalPages, p + 1))} disabled={currentPage >= totalPages} className="rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-1.5 disabled:opacity-40">下一页</button>
          </div>
        </div>
      </div>
    </div>
  );
}
