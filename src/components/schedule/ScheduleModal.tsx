import { Component, useEffect, useMemo, useState, type ErrorInfo, type ReactNode } from 'react';
import { useI18n } from '../../i18n';

export interface ScheduleConfig {
  enabled: boolean;
  delayMinutes: number;
  nextRunAtMs: number;
  lastRunAtMs?: number;
  runCount: number;
}

interface ScheduleModalProps {
  isOpen: boolean;
  config: ScheduleConfig;
  onClose: () => void;
  onSave: (config: ScheduleConfig) => void;
}

const clampDelayMinutes = (value: number) => Math.min(1440, Math.max(1, Math.floor(value || 1)));

const formatDateTime = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '未启用';
  return new Date(value).toLocaleString();
};

const normalizeScheduleConfig = (config: ScheduleConfig): ScheduleConfig => {
  const delayMinutes = clampDelayMinutes(Number(config.delayMinutes));
  const nextRunAtMs = Number.isFinite(config.nextRunAtMs)
    ? config.nextRunAtMs
    : Date.now() + delayMinutes * 60 * 1000;
  return {
    enabled: Boolean(config.enabled),
    delayMinutes,
    nextRunAtMs,
    lastRunAtMs: Number.isFinite(config.lastRunAtMs) ? config.lastRunAtMs : undefined,
    runCount: Math.max(0, Math.floor(Number(config.runCount) || 0)),
  };
};

class ScheduleModalErrorBoundary extends Component<{
  children: ReactNode;
  onClose: () => void;
  labels: {
    title: string;
    body: string;
    close: string;
  };
}, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Schedule modal render failed', error, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-bg-base/55 backdrop-blur-sm p-4">
        <div className="w-[420px] max-w-full rounded-panel border-line border-red-400/35 bg-bg-panel shadow-panel p-5">
          <h2 className="text-base font-black text-red-200 tracking-widest">{this.props.labels.title}</h2>
          <p className="mt-2 text-xs leading-5 text-text-main/60">
            {this.props.labels.body}
          </p>
          <div className="mt-5 flex justify-end">
            <button
              onClick={this.props.onClose}
              className="px-4 py-2 rounded-btn border-line border-border-line/20 text-text-main/70 bg-bg-input hover:text-text-main text-xs font-bold"
            >
              {this.props.labels.close}
            </button>
          </div>
        </div>
      </div>
    );
  }
}

export default function ScheduleModal({ isOpen, config, onClose, onSave }: ScheduleModalProps) {
  const { t } = useI18n();
  if (!isOpen) return null;
  const safeConfig = normalizeScheduleConfig(config);

  return (
    <ScheduleModalErrorBoundary
      onClose={onClose}
      labels={{
        title: t('sidebar.schedule.renderErrorTitle'),
        body: t('sidebar.schedule.renderErrorBody'),
        close: t('common.actions.close'),
      }}
    >
      <ScheduleModalContent
        key={`${safeConfig.enabled}-${safeConfig.delayMinutes}-${safeConfig.nextRunAtMs}`}
        config={safeConfig}
        onClose={onClose}
        onSave={onSave}
      />
    </ScheduleModalErrorBoundary>
  );
}

function ScheduleModalContent({ config, onClose, onSave }: Omit<ScheduleModalProps, 'isOpen'>) {
  const [enabled, setEnabled] = useState(config.enabled);
  const [delayMinutes, setDelayMinutes] = useState(config.delayMinutes);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const nextRunPreviewMs = useMemo(
    () => (enabled ? nowMs + clampDelayMinutes(delayMinutes) * 60 * 1000 : undefined),
    [delayMinutes, enabled, nowMs],
  );

  const handleSave = () => {
    const delay = clampDelayMinutes(delayMinutes);
    onSave({
      ...config,
      enabled,
      delayMinutes: delay,
      nextRunAtMs: Date.now() + delay * 60 * 1000,
    });
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-bg-base/55 backdrop-blur-sm p-4">
      <div className="w-[420px] max-w-full rounded-panel border-line border-primary/35 bg-bg-panel shadow-panel p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base font-black text-text-main tracking-widest">定时任务</h2>
            <p className="text-[11px] text-text-main/45 mt-1">仅批量处理模式生效，启动后按当前配置倒计时执行一次。</p>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-btn bg-bg-input border-line border-border-line/20 text-text-main/50 hover:text-primary">×</button>
        </div>

        <div className="space-y-4">
          <label className="flex items-center justify-between rounded-btn bg-bg-input/60 border-line border-border-line/15 p-3">
            <span className="text-sm font-bold text-text-main/80">启用定时任务</span>
            <input
              type="checkbox"
              checked={enabled}
              onChange={(event) => setEnabled(event.target.checked)}
              className="w-4 h-4 accent-primary"
            />
          </label>

          <div className="rounded-btn bg-bg-input/60 border-line border-border-line/15 p-3">
            <label className="block text-xs font-bold text-text-main/60 mb-2">多久后执行（分钟）</label>
            <input
              type="number"
              min={1}
              max={1440}
              value={delayMinutes}
              onChange={(event) => setDelayMinutes(Number(event.target.value))}
              className="w-full rounded-btn bg-bg-panel border-line border-primary/25 px-3 py-2 text-sm text-text-main outline-none focus:border-primary"
            />
          </div>

          <div className="text-[11px] text-text-main/55">
            <div className="rounded-btn bg-bg-input/40 border-line border-border-line/10 p-2">
              <div className="text-text-main/35 mb-1">下次执行</div>
              <div>{formatDateTime(nextRunPreviewMs)}</div>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 mt-5">
          <button onClick={onClose} className="px-4 py-2 rounded-btn border-line border-border-line/20 text-text-main/55 bg-bg-input hover:text-text-main text-xs font-bold">
            取消
          </button>
          <button onClick={handleSave} className="px-4 py-2 rounded-btn border-line border-primary/35 text-primary bg-primary/10 hover:bg-primary/15 text-xs font-bold">
            保存定时
          </button>
        </div>
      </div>
    </div>
  );
}
