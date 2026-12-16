import { useEffect, useMemo, useState } from 'react';
import {
  clearRuntimeLogs,
  exportRuntimeLogsText,
  subscribeRuntimeLogs,
  type RuntimeLogEntry,
  type RuntimeLogLevel,
  type RuntimeLogModule,
} from '../../utils/runtime-logger';
import { isTauri } from '../../hooks/usePlatform';

interface RuntimeLogModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface RuntimeLogViewerProps {
  standalone?: boolean;
  onClose?: () => void;
}

const MODULE_OPTIONS: Array<'all' | RuntimeLogModule> = ['all', 'api', 'image', 'video', 'storage', 'chat', 'system'];
const LEVEL_OPTIONS: Array<'all' | RuntimeLogLevel> = ['all', 'debug', 'info', 'warn', 'error'];

const moduleLabel: Record<'all' | RuntimeLogModule, string> = {
  all: '全部模块',
  api: 'API',
  image: '图片',
  video: '视频',
  storage: '存储',
  chat: '对话',
  system: '系统',
};

const levelClass: Record<RuntimeLogLevel, string> = {
  debug: 'text-text-main/45',
  info: 'text-primary',
  warn: 'text-yellow-300',
  error: 'text-red-300',
};

const saveLogText = async (text: string) => {
  const fileName = `runtime-logs-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
  if (isTauri()) {
    const { saveTextWithDialog } = await import('../../utils/tauri-bridge');
    await saveTextWithDialog(text, fileName, [{ name: '日志文件', extensions: ['txt'] }]);
    return;
  }
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

export function RuntimeLogViewer({ standalone = false, onClose }: RuntimeLogViewerProps) {
  const [logs, setLogs] = useState<RuntimeLogEntry[]>([]);
  const [moduleFilter, setModuleFilter] = useState<'all' | RuntimeLogModule>('all');
  const [levelFilter, setLevelFilter] = useState<'all' | RuntimeLogLevel>('all');
  const [keyword, setKeyword] = useState('');

  useEffect(() => subscribeRuntimeLogs(setLogs), []);

  const filteredLogs = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return logs.filter(log => {
      if (moduleFilter !== 'all' && log.module !== moduleFilter) return false;
      if (levelFilter !== 'all' && log.level !== levelFilter) return false;
      if (!kw) return true;
      return `${log.message}\n${log.detail || ''}\n${log.requestId || ''}`.toLowerCase().includes(kw);
    });
  }, [logs, moduleFilter, levelFilter, keyword]);

  return (
    <div className={standalone ? 'h-screen w-screen bg-bg-base text-text-main p-4 overflow-hidden' : 'fixed inset-0 z-[80] bg-black/70 backdrop-blur-xl flex items-center justify-center p-5'}>
      <div className={standalone ? 'w-full h-full rounded-panel border-line border-primary/25 bg-bg-panel shadow-panel overflow-hidden flex flex-col' : 'w-[min(1120px,96vw)] h-[min(760px,92vh)] rounded-panel border-line border-primary/25 bg-bg-panel shadow-panel overflow-hidden flex flex-col'}>
        <div className="shrink-0 px-5 py-4 border-b-line border-primary/20 flex items-center justify-between gap-4">
          <div>
            <div className="text-lg font-black text-text-main tracking-wider">详细运行日志</div>
            <div className="text-xs text-text-main/45 mt-1">记录 API 调用、图片/视频任务、上传、保存与后端事件</div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="w-9 h-9 rounded-btn border-line border-border-line/20 bg-bg-input text-text-main/50 hover:text-primary hover:border-primary/40 transition-all"
            >
              X
            </button>
          )}
        </div>

        <div className="shrink-0 px-5 py-3 border-b-line border-border-line/10 flex flex-wrap items-center gap-2">
          <select value={moduleFilter} onChange={event => setModuleFilter(event.target.value as 'all' | RuntimeLogModule)} className="h-9 rounded-btn bg-bg-input border-line border-border-line/20 px-3 text-xs text-text-main outline-none">
            {MODULE_OPTIONS.map(item => <option key={item} value={item}>{moduleLabel[item]}</option>)}
          </select>
          <select value={levelFilter} onChange={event => setLevelFilter(event.target.value as 'all' | RuntimeLogLevel)} className="h-9 rounded-btn bg-bg-input border-line border-border-line/20 px-3 text-xs text-text-main outline-none">
            {LEVEL_OPTIONS.map(item => <option key={item} value={item}>{item === 'all' ? '全部级别' : item.toUpperCase()}</option>)}
          </select>
          <input
            value={keyword}
            onChange={event => setKeyword(event.target.value)}
            placeholder="搜索 requestId / 错误码 / 文件名"
            className="h-9 min-w-[220px] flex-1 rounded-btn bg-bg-input border-line border-border-line/20 px-3 text-xs text-text-main outline-none focus:border-primary/40"
          />
          <button onClick={() => navigator.clipboard?.writeText(exportRuntimeLogsText())} className="h-9 px-3 rounded-btn border-line border-primary/25 bg-primary/8 text-xs font-bold text-primary hover:bg-primary/15">复制</button>
          <button onClick={() => void saveLogText(exportRuntimeLogsText())} className="h-9 px-3 rounded-btn border-line border-secondary/25 bg-secondary/8 text-xs font-bold text-secondary hover:bg-secondary/15">导出</button>
          <button onClick={clearRuntimeLogs} className="h-9 px-3 rounded-btn border-line border-red-400/25 bg-red-500/8 text-xs font-bold text-red-300 hover:bg-red-500/15">清空</button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar bg-black/25 p-4 font-mono text-[11px] leading-5">
          {filteredLogs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-text-main/35">暂无详细日志</div>
          ) : (
            <div className="space-y-2">
              {filteredLogs.map(log => (
                <div key={log.id} className="rounded-btn border-line border-border-line/10 bg-bg-input/40 px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-text-main/35">{log.time}</span>
                    <span className={levelClass[log.level]}>{log.level.toUpperCase()}</span>
                    <span className="text-secondary">[{log.module}]</span>
                    {log.requestId && <span className="text-text-main/45">[{log.requestId}]</span>}
                    <span className="text-text-main/85 break-all">{log.message}</span>
                  </div>
                  {log.detail && <pre className="mt-1 whitespace-pre-wrap break-all text-text-main/50">{log.detail}</pre>}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="shrink-0 px-5 py-2 border-t-line border-border-line/10 text-[10px] text-text-main/35">
          当前显示 {filteredLogs.length} / {logs.length} 条，最多保留最近 3000 条。
        </div>
      </div>
    </div>
  );
}

export default function RuntimeLogModal({ isOpen, onClose }: RuntimeLogModalProps) {
  if (!isOpen) return null;
  return <RuntimeLogViewer onClose={onClose} />;
}
