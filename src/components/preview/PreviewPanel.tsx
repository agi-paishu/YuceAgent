// PreviewPanel: Image generation result display + skill selection area
// Contains: skill panel, loading state, empty state, image grid, log panel

import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GeneratedPreviewItem, PreviewTaskItem } from '../../types';
import { useI18n } from '../../i18n';

const MAX_VISIBLE_LOG_LINES = 1000;

const toGeneratedImageFileUri = (filePath: string) => {
  const normalized = filePath.replace(/\\/g, '/');
  const absolutePath = normalized.startsWith('/') || /^[A-Za-z]:\//.test(normalized)
    ? normalized
    : `/${normalized}`;
  const uriPath = encodeURI(absolutePath).replace(/#/g, '%23').replace(/\?/g, '%3F');
  return /^[A-Za-z]:\//.test(normalized) ? `file:///${uriPath}` : `file://${uriPath}`;
};

export interface GenerationLogSession {
  id: string;
  startedAtMs: number;
  promptPreview: string;
  model: string;
  aspectRatio: string;
  resolution: string;
  status: 'running' | 'success' | 'failed' | 'canceled';
  folderName?: string;
  fileName?: string;
  fetched?: 'pending' | 'success' | 'failed';
  saved?: 'pending' | 'success' | 'failed';
  failureCode?: string;
  retried?: number;
  lines?: Array<{
    timestampMs: number;
    text: string;
  }>;
}

interface PreviewPanelProps {
  generatedImages: GeneratedPreviewItem[];
  previewTasks?: PreviewTaskItem[];
  generationLogs: GenerationLogSession[];
  isGenerating: boolean;
  savePath?: string;
  children?: ReactNode;
  onFullscreen: (image: GeneratedPreviewItem) => void;
  onClearGeneratedImages?: () => void;
  onRetouchImage?: (image: GeneratedPreviewItem) => void;
  onAddToProduct?: (image: GeneratedPreviewItem) => void;
  onAddToReference?: (image: GeneratedPreviewItem) => void;
  onPreviewImageError?: (image: GeneratedPreviewItem) => void;
  onStopPreviewTask?: (task: PreviewTaskItem) => void;
  onRetryPreviewTask?: (task: PreviewTaskItem) => void;
  onDeletePreviewTask?: (task: PreviewTaskItem) => void;
}

export default function PreviewPanel({
  generatedImages, previewTasks = [], generationLogs, isGenerating, children, onFullscreen,
  onClearGeneratedImages,
  onRetouchImage,
  onAddToProduct,
  onAddToReference,
  onPreviewImageError,
  onStopPreviewTask,
  onRetryPreviewTask,
  onDeletePreviewTask,
}: PreviewPanelProps) {
  const { t } = useI18n();
  const panelBodyRef = useRef<HTMLDivElement>(null);
  const imageScrollRef = useRef<HTMLDivElement>(null);
  const logScrollRef = useRef<HTMLDivElement>(null);
  const [activeView, setActiveView] = useState<'images' | 'logs'>('images');
  const [imageScrollTop, setImageScrollTop] = useState(0);
  const [imageViewportHeight, setImageViewportHeight] = useState(0);
  const [imageViewportWidth, setImageViewportWidth] = useState(0);
  const [splitRatio, setSplitRatio] = useState(0.5);
  const [isResizing, setIsResizing] = useState(false);

  const previewCards = useMemo(() => [
    ...previewTasks.map(task => ({ kind: 'task' as const, task })),
    ...generatedImages.map(image => ({ kind: 'image' as const, image })),
  ], [generatedImages, previewTasks]);

  useEffect(() => {
    if (!isResizing) return;

    const handleMouseMove = (event: MouseEvent) => {
      const container = panelBodyRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      if (rect.height <= 0) return;
      const nextRatio = (event.clientY - rect.top) / rect.height;
      const clampedRatio = Math.min(0.75, Math.max(0.3, nextRatio));
      setSplitRatio(clampedRatio);
    };

    const handleMouseUp = () => {
      setIsResizing(false);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isResizing]);

  useEffect(() => {
    if (activeView !== 'images') return;
    const container = imageScrollRef.current;
    if (!container) return;

    const updateMetrics = () => {
      setImageViewportHeight(container.clientHeight);
      setImageViewportWidth(container.clientWidth);
    };

    updateMetrics();
    const observer = new ResizeObserver(updateMetrics);
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeView, generatedImages.length, previewTasks.length]);

  const virtualizedImages = useMemo(() => {
    const width = imageViewportWidth || 1;
    const gap = width >= 1280 ? 18 : 14;
    const minPreviewWidth = width >= 1280 ? 184 : 176;
    const safeColumns = Math.max(Math.floor((width + gap) / (minPreviewWidth + gap)), 1);
    const itemWidth = Math.max((width - gap * (safeColumns - 1)) / safeColumns, 144);
    const contentWidth = itemWidth * safeColumns + gap * (safeColumns - 1);
    const leftOffset = Math.max((width - contentWidth) / 2, 0);
    const itemHeight = itemWidth * (4 / 3);
    const rowHeight = itemHeight + gap;
    const totalRows = Math.ceil(previewCards.length / safeColumns);
    const overscanRows = 2;
    const startRow = Math.max(Math.floor(imageScrollTop / rowHeight) - overscanRows, 0);
    const endRow = Math.min(
      totalRows,
      Math.ceil((imageScrollTop + Math.max(imageViewportHeight, rowHeight)) / rowHeight) + overscanRows
    );
    const startIndex = startRow * safeColumns;
    const endIndex = Math.min(previewCards.length, endRow * safeColumns);
    const items = previewCards.slice(startIndex, endIndex).map((card, offset) => {
      const index = startIndex + offset;
      const row = Math.floor(index / safeColumns);
      const column = index % safeColumns;
      return {
        index,
        card,
        style: {
          position: 'absolute' as const,
          top: `${row * rowHeight}px`,
          left: `${leftOffset + column * (itemWidth + gap)}px`,
          width: `${itemWidth}px`,
          height: `${itemHeight}px`,
        },
      };
    });

    return {
      gap,
      totalHeight: Math.max(totalRows * rowHeight - gap, itemHeight),
      items,
    };
  }, [previewCards, imageScrollTop, imageViewportHeight, imageViewportWidth]);

  const streamLogs = useMemo(() => generationLogs
    .flatMap(session => (session.lines || []).map((line, index) => ({
      key: `${session.id}-${line.timestampMs}-${index}`,
      timestampMs: line.timestampMs,
      text: line.text,
      status: session.status,
      startedAtMs: session.startedAtMs,
    })))
    .sort((a, b) => {
      if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
      return a.startedAtMs - b.startedAtMs;
    })
    .slice(-MAX_VISIBLE_LOG_LINES), [generationLogs]);

  useEffect(() => {
    if (activeView !== 'logs') return;
    const container = logScrollRef.current;
    if (!container) return;
    container.scrollTop = container.scrollHeight;
  }, [activeView, streamLogs.length]);

  return (
    <div className="flex-1 rounded-panel border-line border-border-line/20 bg-bg-panel/40 flex flex-col relative overflow-hidden shadow-panel min-w-0 min-h-0 transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
      
      {/* Top bar */}
      <div className="min-h-[56px] 2xl:min-h-[64px] border-b-line border-border-line/10 flex items-center gap-4 px-4 2xl:px-5 bg-bg-input/60 shrink-0 transition-colors min-w-0">
        <div className="flex items-center gap-3 shrink-0">
          <span className={`w-2.5 h-2.5 2xl:w-3 2xl:h-3 rounded-btn ${isGenerating ? 'bg-primary' : 'bg-secondary'} shadow-btn animate-pulse transition-colors`}></span>
          <span className="text-ui-label 2xl:text-ui-body text-text-main/68 font-black tracking-normal transition-colors">{t('preview.modeTitle')}</span>
        </div>
        <div className="min-w-0 flex-1 overflow-x-auto custom-scrollbar">
          <div className="flex items-center gap-2 min-w-max justify-end pr-1">
          <div className="shrink-0 flex bg-bg-input rounded-ui-md border-line border-border-line/20 overflow-hidden text-ui-caption 2xl:text-ui-label font-bold tracking-normal">
            <button
              onClick={() => setActiveView('images')}
              className={`min-h-ui-control-sm px-4 2xl:px-5 transition-colors ${activeView === 'images' ? 'bg-primary/20 text-primary' : 'text-text-main/45 hover:bg-white/5'}`}
            >
              {t('preview.imagesTab')}
            </button>
            <button
              onClick={() => setActiveView('logs')}
              className={`min-h-ui-control-sm px-4 2xl:px-5 transition-colors ${activeView === 'logs' ? 'bg-secondary/20 text-secondary' : 'text-text-main/45 hover:bg-white/5'}`}
            >
              {t('preview.logsTab')}
            </button>
          </div>
          {activeView === 'images' && generatedImages.length > 0 && (
            <button
              onClick={onClearGeneratedImages}
              className="shrink-0 min-h-ui-control-sm flex items-center gap-1.5 px-4 rounded-ui-md bg-bg-input text-text-main/55 text-ui-caption font-bold tracking-normal border-line border-border-line/20 hover:text-red-300 hover:border-red-400/30 transition-all"
              title={t('preview.clearImagesTitle')}
            >
              🗑️ {t('preview.clearImages')}
            </button>
          )}
        </div>
        </div>
      </div>
      
      <div ref={panelBodyRef} className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Skill selector (injected via children) */}
        {children && (
          <>
            <div
              className="px-4 py-3.5 border-b-line border-border-line/10 bg-bg-panel/30 shrink-0 overflow-y-auto custom-scrollbar"
              style={{ height: `${splitRatio * 100}%` }}
            >
              {children}
            </div>
            <button
              type="button"
              onMouseDown={() => setIsResizing(true)}
              className={`h-3 shrink-0 border-y border-border-line/10 bg-bg-input/40 hover:bg-primary/10 transition-colors relative ${isResizing ? 'bg-primary/10' : ''}`}
              title={t('preview.dragResizeTitle')}
            >
              <span className="absolute inset-x-0 top-1/2 -translate-y-1/2 mx-auto w-12 h-[2px] rounded-full bg-text-main/15" />
            </button>
          </>
        )}

        {/* Content area */}
        <div className="flex-1 min-h-0 flex flex-col relative p-4 2xl:p-6 bg-[radial-gradient(ellipse_at_center,rgba(var(--color-text-main)/0.03)_0%,transparent_80%)] overflow-hidden">
          {activeView === 'images' ? (
            previewCards.length === 0 ? (
              <div className="flex-1 border-line border-dashed border-border-line/20 rounded-panel flex flex-col items-center justify-center relative overflow-hidden group hover:border-secondary/50 transition-colors">
                <svg className="w-12 h-12 2xl:w-16 2xl:h-16 text-text-main/10 mb-4 group-hover:text-secondary/40 transition-colors duration-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <h4 className="text-text-main/45 font-bold tracking-normal text-ui-caption 2xl:text-ui-label bg-bg-input px-4 py-2 rounded-ui-md border-line border-border-line/10 transition-colors shadow-btn">{t('preview.emptyTitle')}</h4>
              </div>
            ) : (
              <div
                ref={imageScrollRef}
                className="flex-1 overflow-y-auto overflow-x-hidden custom-scrollbar rounded-panel"
                onScroll={(event) => setImageScrollTop(event.currentTarget.scrollTop)}
              >
                <div
                  className="relative w-full"
                  style={{ height: `${virtualizedImages.totalHeight}px` }}
                >
                  {virtualizedImages.items.map(({ index, card, style }) => (
                    card.kind === 'task' ? (
                    <div
                      key={`task-${card.task.id}`}
                      style={style}
                      className="relative rounded-ui-md border-line border-primary/25 overflow-hidden group shadow-btn bg-bg-input/40"
                    >
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[radial-gradient(circle_at_center,rgba(var(--color-primary)/0.16),transparent_70%)]">
                        <div className={`h-8 w-8 rounded-full border-2 ${card.task.status === 'running' ? 'border-primary/25 border-t-primary animate-spin' : card.task.status === 'canceled' ? 'border-yellow-400/60' : 'border-red-400/60'}`}></div>
                        <div className="text-ui-caption 2xl:text-ui-label font-bold tracking-normal text-text-main/75">
                          {card.task.status === 'running'
                            ? (card.task.phaseLabel || t('common.status.generating'))
                            : card.task.status === 'canceled'
                              ? t('common.status.stopped')
                              : t('common.status.failed')}
                        </div>
                        <div className="text-ui-micro font-sans text-text-main/45">{card.task.label}</div>
                        {card.task.failureCode && <div className="text-ui-micro font-sans text-red-300">{t('preview.error', { code: card.task.failureCode })}</div>}
                        {card.task.status === 'running' && (
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onStopPreviewTask?.(card.task); }}
                            className="mt-1 rounded-ui-sm border-line border-red-400/35 bg-red-500/15 px-3.5 py-1.5 text-ui-caption font-bold text-red-200 hover:bg-red-500/25"
                          >
                            {t('common.actions.stop')}
                          </button>
                        )}
                        {card.task.status !== 'running' && (
                          <div className="mt-1 flex items-center gap-1">
                            {card.task.status === 'failed' && card.task.canRetry && (
                              <button
                                type="button"
                                onClick={(event) => { event.stopPropagation(); onRetryPreviewTask?.(card.task); }}
                                className="rounded-ui-sm border-line border-primary/35 bg-primary/15 px-3 py-1.5 text-ui-caption font-bold text-primary hover:bg-primary/25"
                              >
                                {t('common.actions.retry')}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(event) => { event.stopPropagation(); onDeletePreviewTask?.(card.task); }}
                              className="rounded-ui-sm border-line border-text-main/20 bg-black/30 px-3 py-1.5 text-ui-caption font-bold text-text-main/60 hover:bg-white/10"
                            >
                              {t('common.actions.delete')}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    ) : (
                    <div
                      key={`${index}-${card.image.fullFilePath || card.image.fullUrl}`}
                      style={style}
                      draggable={Boolean(card.image.fullFilePath)}
                      onDragStart={(event) => {
                        if (!card.image.fullFilePath) return;
	                        const payload = JSON.stringify({
	                          type: 'guanghe-generated-image',
	                          sourcePath: card.image.fullFilePath,
	                          fullFilePath: card.image.fullFilePath,
	                          fullUrl: card.image.fullUrl || '',
	                          previewUrl: card.image.previewUrl || '',
	                        });
                        event.dataTransfer.effectAllowed = 'copy';
	                        event.dataTransfer.clearData();
	                        event.dataTransfer.setData('application/x-guanghe-generated-image', card.image.fullFilePath);
	                        event.dataTransfer.setData('application/json', payload);
	                        event.dataTransfer.setData('text/plain', card.image.fullFilePath);
		                        event.dataTransfer.setData('text/uri-list', toGeneratedImageFileUri(card.image.fullFilePath));
	                      }}
                      onClick={() => onFullscreen(card.image)}
                      className="relative rounded-ui-md border-line border-border-line/20 overflow-hidden cursor-zoom-in group shadow-btn hover:shadow-panel transition-all hover:-translate-y-1 bg-bg-input/20"
                    >
                      <img
                        src={card.image.previewUrl}
                        draggable={false}
                        className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.05]"
                        loading="lazy"
                        decoding="async"
                        onError={() => onPreviewImageError?.(card.image)}
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end gap-1.5 p-2 2xl:p-3">
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onRetouchImage?.(card.image); }}
                            className="rounded-ui-sm border-line border-primary/30 bg-black/60 px-2 py-1.5 text-ui-caption font-bold text-primary hover:bg-primary/20"
                          >
                            {t('preview.retouch')}
                          </button>
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onAddToProduct?.(card.image); }}
                            className="rounded-ui-sm border-line border-primary/30 bg-black/60 px-2 py-1.5 text-ui-caption font-bold text-primary hover:bg-primary/20"
                          >
                            {t('preview.product')}
                          </button>
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); onAddToReference?.(card.image); }}
                            className="rounded-ui-sm border-line border-secondary/30 bg-black/60 px-2 py-1.5 text-ui-caption font-bold text-secondary hover:bg-secondary/20"
                          >
                            {t('preview.reference')}
                          </button>
                        </div>
                        <span className="text-white/90 font-sans text-ui-micro 2xl:text-ui-caption bg-black/50 px-2.5 py-1.5 rounded-ui-sm backdrop-blur-md border border-white/10 tracking-normal shadow-lg flex items-center gap-1.5">
                          <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0zM10 7v3m0 0v3m0-3h3m-3 0H7" /></svg>
                          {t('preview.imageHint')}
                        </span>
                      </div>
                    </div>
                    )
                  ))}
                </div>
              </div>
            )
          ) : generationLogs.length === 0 ? (
            <div className="flex-1 border-line border-dashed border-border-line/20 rounded-panel flex flex-col items-center justify-center relative overflow-hidden group hover:border-secondary/50 transition-colors">
              <div className="text-text-main/25 text-xs font-mono">{t('preview.noLogs')}</div>
            </div>
          ) : (
            <div className="flex-1 min-h-0 rounded-panel border-line border-border-line/15 bg-[#070b12] overflow-hidden shadow-[inset_0_0_0_1px_rgba(255,255,255,0.03)]">
              <div className="px-4 py-2.5 border-b-line border-border-line/10 bg-black/20 text-[10px] font-mono tracking-widest uppercase text-text-main/35">
                {t('preview.logOutput')}
              </div>
              <div ref={logScrollRef} className="h-full overflow-auto custom-scrollbar px-4 pt-3 pb-8">
                <div className="space-y-1 font-mono text-[11px] leading-5 text-text-main/78">
                  {streamLogs.map(line => (
                    <div key={line.key} className="flex gap-3 whitespace-pre-wrap break-words">
                      <span className="shrink-0 text-text-main/35">
                        [{new Date(line.timestampMs).toLocaleTimeString()}]
                      </span>
                      <span className={
                        line.status === 'failed'
                          ? 'text-red-300'
                          : line.status === 'canceled'
                            ? 'text-yellow-300'
                            : line.text.includes('失败')
                              ? 'text-red-300'
                              : line.text.includes('成功')
                                ? 'text-secondary'
                                : 'text-text-main/78'
                      }>
                        {line.text}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
