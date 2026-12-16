// Sidebar: Left panel with engine tabs, upload mode, feature buttons + theme selector

import type { UploadMode, TaskStats } from '../../types';
import type { VideoWorkspaceTab } from '../video/types';
import { useI18n } from '../../i18n';
export type { TaskStats };

interface SidebarProps {
  activeTab: string;
  uploadMode: UploadMode;
  taskStats: TaskStats;
  threadCount: number;
  scheduleEnabled?: boolean;
  scheduleCountdownLabel?: string;
  activeVideoTab?: VideoWorkspaceTab;
  onTabChange: (tab: string) => void;
  onVideoTabChange?: (tab: VideoWorkspaceTab) => void;
  onSettingsOpen: () => void;
  onUploadModeChange: (mode: UploadMode) => void;
  onScheduleOpen?: () => void;
  onThreadCountChange?: (count: number) => void;
}

export default function Sidebar({
  activeTab, uploadMode, taskStats = { total: 0, completed: 0, pending: 0, queued: 0, failed: 0 },
  threadCount = 1, scheduleEnabled = false, scheduleCountdownLabel = '', activeVideoTab = 'analyze',
  onTabChange, onVideoTabChange, onSettingsOpen, onUploadModeChange, onScheduleOpen,
  onThreadCountChange
}: SidebarProps) {
  const { t } = useI18n();
  const isImageEngineActive = activeTab === 'image' || activeTab === 'chat' || activeTab === 'retouch' || activeTab === 'referenceWorkbench';

  return (
    <div className="w-[220px] 2xl:w-[260px] shrink-0 border-line border-primary/20 rounded-panel bg-bg-panel/80 flex flex-col shadow-panel relative min-h-0 transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
      {/* Header */}
      <div className="p-3 2xl:p-4 border-b-line border-primary/30 shrink-0 transition-colors">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-black text-lg 2xl:text-xl text-text-main/90 tracking-widest transition-colors">{t('common.app.name')}</h1>
          <div className="flex items-center gap-1.5">
            <button
              onClick={onSettingsOpen}
              title={t('sidebar.settingsTitle')}
              className="w-8 h-8 2xl:w-9 2xl:h-9 rounded-btn bg-bg-input border-line border-border-line/20 flex items-center justify-center text-text-main/40 hover:text-primary hover:border-primary/50 transition-all shadow-btn group"
            >
              <svg className="w-4 h-4 group-hover:animate-[spin_2s_linear_infinite]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* Engine Tab Switcher */}
      <div className="grid grid-cols-2 gap-1 m-3 mb-2 p-1 rounded-ui-lg border-line border-border-line/15 bg-bg-input/70 shrink-0 transition-colors shadow-inner">
        {['image', 'video'].map(tab => {
          const isTabActive = tab === 'image' ? isImageEngineActive : activeTab === 'video';
          const activeClass = tab === 'image'
            ? 'bg-primary/16 text-primary border-primary/35 shadow-btn'
            : 'bg-secondary/16 text-secondary border-secondary/35 shadow-btn';
          return (
            <button
              key={tab}
              onClick={() => onTabChange(tab)}
              className={`min-w-0 rounded-ui-md border-line px-2.5 py-3 2xl:py-3.5 text-[15px] 2xl:text-base leading-none font-black uppercase tracking-wide transition-all whitespace-nowrap ${
                isTabActive
                  ? activeClass
                  : 'border-transparent bg-transparent text-text-main/52 hover:bg-text-main/6 hover:text-text-main/80'
              }`}
            >
              <span className="block truncate">
                {tab === 'image' ? `🖼 ${t('sidebar.tabs.image')}` : `🎬 ${t('sidebar.tabs.video')}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Engine info area */}
      <div className="flex-1 overflow-y-auto pr-1.5 custom-scrollbar flex flex-col gap-3 p-3 2xl:p-3.5">
        {isImageEngineActive && (
          <div className="flex flex-col gap-3">
            {/* Engine status card */}
            <button
              onClick={() => onTabChange('image')}
              className={`flex flex-col items-start p-3.5 rounded-ui-md border-line shadow-panel transition-all relative overflow-hidden text-left group ${
                activeTab === 'image'
                  ? 'border-primary/40 bg-primary/10'
                  : 'border-primary/25 bg-primary/5 hover:bg-primary/10 hover:border-primary/45'
              }`}
            >
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-primary"></div>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-primary animate-pulse"></span>
                <span className="text-sm 2xl:text-base font-bold text-primary tracking-wide group-hover:text-primary">{t('sidebar.imageEngine')}</span>
              </div>
            </button>

            {/* Feature buttons */}
            <button
              onClick={() => onTabChange('chat')}
              className={`flex items-center gap-3 p-3.5 rounded-ui-md border-line transition-all group text-left ${
                activeTab === 'chat'
                  ? 'border-primary/40 bg-primary/10'
                  : 'border-primary/20 bg-bg-input/50 hover:bg-primary/10 hover:border-primary/40'
              }`}
            >
              <span className="w-9 h-9 rounded-ui-sm bg-primary/10 border-line border-primary/20 flex items-center justify-center text-base group-hover:scale-105 transition-transform shrink-0">{'\u{1F916}'}</span>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="truncate text-sm 2xl:text-base font-bold text-text-main/85 group-hover:text-primary transition-colors">{t('sidebar.chat.title')}</span>
                <span className="truncate text-[11px] 2xl:text-xs text-text-main/45 leading-snug">{t('sidebar.chat.desc')}</span>
              </div>
            </button>

            <button
              onClick={() => onTabChange('retouch')}
              className={`flex items-center gap-3 p-3.5 rounded-ui-md border-line transition-all group text-left ${
                activeTab === 'retouch'
                  ? 'border-tertiary/40 bg-tertiary/10'
                  : 'border-tertiary/20 bg-bg-input/50 hover:bg-tertiary/10 hover:border-tertiary/40'
              }`}
            >
              <span className="w-9 h-9 rounded-ui-sm bg-tertiary/10 border-line border-tertiary/20 flex items-center justify-center text-base group-hover:scale-105 transition-transform shrink-0">{'\u2728'}</span>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="truncate text-sm 2xl:text-base font-bold text-text-main/85 group-hover:text-tertiary transition-colors">{t('sidebar.retouch.title')}</span>
                <span className="truncate text-[11px] 2xl:text-xs text-text-main/45 leading-snug">{t('sidebar.retouch.desc')}</span>
              </div>
            </button>

            <button
              onClick={() => onTabChange('referenceWorkbench')}
              className={`flex items-center gap-3 p-3.5 rounded-ui-md border-line transition-all group text-left ${
                activeTab === 'referenceWorkbench'
                  ? 'border-secondary/45 bg-secondary/12'
                  : 'border-secondary/20 bg-bg-input/50 hover:bg-secondary/10 hover:border-secondary/40'
              }`}
            >
              <span className="w-9 h-9 rounded-ui-sm bg-secondary/10 border-line border-secondary/20 flex items-center justify-center text-[11px] font-black text-secondary group-hover:scale-105 transition-transform shrink-0">3D</span>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="truncate text-sm 2xl:text-base font-bold text-text-main/85 group-hover:text-secondary transition-colors">{t('sidebar.referenceWorkbench.title')}</span>
                <span className="truncate text-[11px] 2xl:text-xs text-text-main/45 leading-snug">{t('sidebar.referenceWorkbench.desc')}</span>
              </div>
            </button>

            {/* Upload mode toggle: single / batch */}
            {activeTab === 'image' && (
            <div className="flex flex-col gap-2.5 pt-0.5">
              <div className="text-xs font-mono text-primary/75 uppercase tracking-wider border-b-line border-primary/20 pb-1.5">{t('sidebar.processingMode')}</div>
              <div className="grid grid-cols-1 gap-2">
                {[
                  { id: 'single', icon: '\u{1F4C4}', title: t('sidebar.uploadMode.singleTitle'), desc: t('sidebar.uploadMode.singleDesc') },
                  { id: 'batch', icon: '\u{1F4DA}', title: t('sidebar.uploadMode.batchTitle'), desc: t('sidebar.uploadMode.batchDesc') },
                ].map(opt => (
                  <button
                    key={opt.id}
                    onClick={() => onUploadModeChange(opt.id as UploadMode)}
                    className={`min-h-[64px] flex items-center gap-3 rounded-ui-md border-line px-3 py-3 text-left transition-all ${
                      uploadMode === opt.id
                        ? 'border-primary/45 bg-primary/15 text-primary shadow-btn'
                        : 'border-border-line/15 bg-bg-input/55 text-text-main/60 hover:border-primary/35 hover:bg-primary/8 hover:text-text-main/85'
                    }`}
                  >
                    <span className={`w-9 h-9 rounded-ui-sm border-line flex items-center justify-center text-base shrink-0 ${
                      uploadMode === opt.id
                        ? 'border-primary/25 bg-primary/15'
                        : 'border-border-line/15 bg-bg-input'
                    }`}>
                      {opt.icon}
                    </span>
                    <span className="min-w-0 flex flex-col flex-1">
                      <span className="truncate text-sm 2xl:text-base font-black tracking-wide">{opt.title}</span>
                      <span className={`text-[11px] 2xl:text-xs leading-snug ${
                        uploadMode === opt.id ? 'text-primary/75' : 'text-text-main/45'
                      } truncate`}>
                        {opt.desc}
                      </span>
                    </span>
                  </button>
                ))}
              </div>

              {/* Scheduled Task Button - only active in batch mode */}
              <button
                disabled={uploadMode !== 'batch'}
                onClick={() => onScheduleOpen?.()}
                className={`min-h-[68px] flex items-center gap-3 p-3.5 rounded-ui-md border-line transition-all text-left ${
                  uploadMode === 'batch'
                    ? 'border-primary/30 bg-bg-input/50 hover:bg-primary/10 hover:border-primary/50 cursor-pointer group'
                    : 'border-border-line/10 bg-bg-input/30 opacity-40 cursor-not-allowed'
                }`}
              >
                <span className={`w-9 h-9 rounded-ui-sm flex items-center justify-center text-base transition-transform shrink-0 ${
                  uploadMode === 'batch' ? 'bg-primary/10 border-line border-primary/20 group-hover:scale-110' : 'bg-bg-input border-line border-border-line/10'
                }`}>{'\u23F0'}</span>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className={`text-sm 2xl:text-base font-black tracking-wide transition-colors ${
                    uploadMode === 'batch' ? 'text-text-main/80 group-hover:text-primary' : 'text-text-main/30'
                  } truncate`}>{t('sidebar.schedule.title')}</span>
                  <span className="truncate text-[11px] text-text-main/45 leading-snug">
                    {uploadMode === 'batch'
                      ? (scheduleEnabled ? t('sidebar.schedule.enabled') : t('sidebar.schedule.setup'))
                      : t('sidebar.schedule.batchOnly')}
                  </span>
                </div>
              </button>
              {uploadMode === 'batch' && scheduleEnabled && (
                <div className="rounded-ui-md bg-primary/8 border-line border-primary/25 px-3 py-2.5 text-left">
                  <div className="text-[11px] text-text-main/45 font-mono tracking-wide">{t('sidebar.schedule.countdown')}</div>
                  <div className="mt-1 text-base 2xl:text-lg font-black text-primary font-mono tabular-nums">
                    {scheduleCountdownLabel || '00:00'}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Task Statistics + Thread Control - only in batch mode */}
            {activeTab === 'image' && uploadMode === 'batch' && (
              <div className="flex flex-col gap-2 pt-0.5">
                <div className="text-xs font-mono text-primary/75 uppercase tracking-wider border-b-line border-primary/20 pb-1.5">{t('sidebar.stats.title')}</div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: t('sidebar.stats.total'), value: taskStats.total, color: 'text-primary' },
                    { label: t('sidebar.stats.completed'), value: taskStats.completed, color: 'text-green-400' },
                    { label: t('sidebar.stats.pending'), value: taskStats.pending, color: 'text-yellow-400' },
                    { label: t('sidebar.stats.queued'), value: taskStats.queued, color: 'text-secondary' },
                  ].map(s => (
                    <div key={s.label} className="flex flex-col items-center p-2.5 rounded-ui-md bg-bg-input/50 border-line border-border-line/10">
                      <span className={`text-base 2xl:text-lg font-bold ${s.color}`}>{s.value}</span>
                      <span className="max-w-full truncate text-[10px] 2xl:text-[11px] text-text-main/45 font-mono">{s.label}</span>
                    </div>
                  ))}
                </div>
                {/* Failed - full width */}
                <div className="flex items-center justify-between p-3 rounded-ui-md bg-red-500/5 border-line border-red-500/20">
                  <span className="text-xs text-text-main/55 font-mono">{t('sidebar.stats.failed')}</span>
                  <span className="text-base 2xl:text-lg font-bold text-red-400">{taskStats.failed}</span>
                </div>

                {/* Thread count selector */}
                <div className="flex items-center gap-2 pt-1">
                  <span className="text-xs text-text-main/55 font-mono shrink-0">{t('sidebar.stats.thread')}</span>
                  <select
                    value={String(threadCount)}
                    onChange={(e) => onThreadCountChange?.(Number(e.target.value))}
                    className="flex-1 py-2 px-2.5 text-xs rounded-ui-sm border-line bg-bg-input font-mono transition-all border-primary/30 text-text-main/80 hover:border-primary/50"
                  >
                    {[1,2,3,4,5,6,7,8,9,10].map(n => (
                      <option key={n} value={String(n)}>{t('sidebar.stats.threadUnit', { count: n })}</option>
                    ))}
                  </select>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'video' && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col items-start p-3.5 rounded-ui-md border-line border-secondary/35 bg-secondary/10 shadow-panel relative overflow-hidden text-left">
              <div className="absolute left-0 top-0 bottom-0 w-1 bg-secondary"></div>
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-secondary animate-pulse"></span>
                <span className="text-sm 2xl:text-base font-bold text-secondary tracking-wide">{t('sidebar.videoEngine')}</span>
              </div>
            </div>

            <button
              type="button"
              disabled
              aria-disabled="true"
              title="暂未开放"
              className="flex cursor-not-allowed items-center justify-between gap-3 rounded-ui-md border-line border-border-line/10 bg-bg-input/25 p-3.5 text-left opacity-50 grayscale"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ui-sm border-line border-border-line/10 bg-bg-input text-base text-text-main/35">🔥</span>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="truncate text-sm 2xl:text-base font-bold text-text-main/40">{t('sidebar.viralVideo.title')}</span>
                  <span className="text-[11px] 2xl:text-xs text-text-main/30 truncate leading-snug">{t('sidebar.viralVideo.desc')}</span>
                </div>
              </div>
              <span className="text-xs text-text-main/25">▶</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onTabChange('video');
                onVideoTabChange?.('replication');
              }}
              className={`flex items-center gap-3 p-3.5 rounded-ui-md border-line transition-all text-left group ${
                activeVideoTab === 'replication'
                  ? 'border-secondary/45 bg-secondary/15 shadow-btn'
                  : 'border-secondary/20 bg-bg-input/50 hover:bg-secondary/10 hover:border-secondary/40'
              }`}
            >
              <span className="w-9 h-9 rounded-ui-sm bg-secondary/10 border-line border-secondary/20 flex items-center justify-center text-base text-secondary group-hover:scale-105 transition-transform shrink-0">↻</span>
              <div className="min-w-0 flex-1">
                <span className="truncate text-sm 2xl:text-base font-bold text-text-main/85 group-hover:text-secondary transition-colors">{t('sidebar.viralVideo.replication')}</span>
              </div>
            </button>

            {[
              { label: t('sidebar.viralVideo.creative'), desc: t('sidebar.viralVideo.creativeDesc'), icon: '✨' },
            ].map(item => (
              <button
                key={item.label}
                type="button"
                disabled
                className="flex items-center gap-3 p-3.5 rounded-ui-md border-line border-border-line/10 bg-bg-input/30 opacity-55 cursor-not-allowed text-left"
              >
                <span className="w-9 h-9 rounded-ui-sm bg-bg-input border-line border-border-line/15 flex items-center justify-center text-base shrink-0">{item.icon}</span>
                <div className="flex flex-col min-w-0 flex-1">
                  <span className="truncate text-sm 2xl:text-base font-bold text-text-main/55">{item.label}</span>
                  <span className="text-[11px] 2xl:text-xs text-text-main/40 truncate leading-snug">{item.desc}</span>
                </div>
              </button>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}
