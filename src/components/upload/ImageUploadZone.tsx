// ImageUploadZone: Reusable image upload area with grid preview
// Used for both product images and reference images

import type { BatchProductStyle, ImageItem } from '../../types';
import { useI18n } from '../../i18n';

interface ImageUploadZoneProps {
  images: ImageItem[];
  maxCount: number;
  label: string;
  colorClass: string; // e.g. 'primary' or 'secondary'
  uploadMode: 'single' | 'batch';
  onUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onPathUpload?: () => void;
  onFilesDrop: (files: File[]) => void;
  onRemove: (id: string) => void;
  onEditImage?: (image: ImageItem) => void;
  onInsertPromptToken?: (token: string) => void;
  onGeneratedImageDrop?: (sourcePath: string) => void;
  onSelectFolder?: () => void;
  folderMode?: boolean;
  batchStyles?: BatchProductStyle[];
  onRemoveStyle?: (styleName: string) => void;
  batchProductUploadLimit?: number;
  completedStyleNames?: string[];
  failedStyleNames?: string[];
  styleFilter?: 'all' | 'success' | 'failed';
  onStyleFilterChange?: (filter: 'all' | 'success' | 'failed') => void;
  onRetryFailedStyles?: () => void;
  onMoveFailedStyles?: () => void;
}

export default function ImageUploadZone({ 
  images, maxCount, label, colorClass, uploadMode, onUpload, onPathUpload, onFilesDrop, onRemove, onEditImage, onInsertPromptToken, onGeneratedImageDrop, onSelectFolder, folderMode, batchStyles = [], onRemoveStyle, completedStyleNames = [], failedStyleNames = [], styleFilter = 'all', onStyleFilterChange, onRetryFailedStyles, onMoveFailedStyles
}: ImageUploadZoneProps) {
  const { t } = useI18n();
  const visibleImages = uploadMode === 'batch' ? images.slice(0, 24) : images;
  const useFolderPicker = Boolean(folderMode && uploadMode === 'batch');
  const hasBatchStyles = useFolderPicker && batchStyles.length > 0;
  const completedStyles = new Set(completedStyleNames);
  const failedStyles = new Set(failedStyleNames);
  const styleSummaries = hasBatchStyles ? batchStyles : Array.from(images.reduce((groups, image) => {
    const parts = (image.relativePath || image.file.name).split(/[\\/]/).filter(Boolean);
    const styleName = parts.length > 1 ? parts[0] : t('upload.defaultStyle');
    const current = groups.get(styleName) || { id: styleName, styleName, folderPath: '', imageCount: 0, imagePaths: [] as string[], ids: [] as string[] };
    current.imageCount += 1;
    current.ids.push(image.id);
    groups.set(styleName, current);
    return groups;
  }, new Map<string, BatchProductStyle & { ids: string[] }>()).values());
  const displayedCount = hasBatchStyles
    ? t('upload.styleCount', { count: batchStyles.length })
    : t('upload.count', { count: images.length, max: maxCount });
  const filteredStyleSummaries = styleSummaries.filter(style => {
    if (styleFilter === 'success') return completedStyles.has(style.styleName) && !failedStyles.has(style.styleName);
    if (styleFilter === 'failed') return failedStyles.has(style.styleName);
    return true;
  });

	  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
	    e.preventDefault();
	    e.dataTransfer.dropEffect = 'copy';
	  };

	  const normalizeDraggedPath = (value: string) => {
	    const firstLine = value
	      .split(/\r?\n/)
	      .map(line => line.trim().replace(/^["']|["']$/g, ''))
	      .find(line => line && !line.startsWith('#')) || '';
	    if (!firstLine) return '';

	    if (firstLine.startsWith('file://')) {
	      try {
	        const pathname = decodeURIComponent(new URL(firstLine).pathname);
	        return pathname.replace(/^\/([A-Za-z]:\/)/, '$1');
	      } catch {
	        return decodeURIComponent(firstLine.replace(/^file:\/\/(?:localhost)?/, '')).replace(/^\/([A-Za-z]:\/)/, '$1');
	      }
	    }

	    if (firstLine.startsWith('asset://') || firstLine.startsWith('http://asset.localhost') || firstLine.startsWith('https://asset.localhost')) {
	      try {
	        const pathname = decodeURIComponent(new URL(firstLine).pathname);
	        return pathname.replace(/^\/([A-Za-z]:\/)/, '$1');
	      } catch {
	        return '';
	      }
	    }

	    return firstLine;
	  };

	  const getPathFromGeneratedPayload = (payload: unknown) => {
	    if (!payload || typeof payload !== 'object') return '';
	    const record = payload as Record<string, unknown>;
	    if (record.type && record.type !== 'guanghe-generated-image') return '';
	    const keys = ['sourcePath', 'fullFilePath', 'filePath', 'path', 'sourceUrl', 'fullUrl', 'previewUrl', 'url'];
	    for (const key of keys) {
	      const value = record[key];
	      if (typeof value !== 'string') continue;
	      const parsedPath = normalizeDraggedPath(value);
	      if (parsedPath) return parsedPath;
	    }
	    return '';
	  };

	  const getGeneratedImagePathFromDrop = (dataTransfer: DataTransfer) => {
	    const customPath = normalizeDraggedPath(dataTransfer.getData('application/x-guanghe-generated-image'));
	    if (customPath) return customPath;

	    const jsonPayload = dataTransfer.getData('application/json');
	    if (jsonPayload) {
	      try {
	        const parsedPath = getPathFromGeneratedPayload(JSON.parse(jsonPayload));
	        if (parsedPath) return parsedPath;
	      } catch {
	        // Continue with plain-text fallbacks below.
	      }
	    }

	    const uriPath = normalizeDraggedPath(dataTransfer.getData('text/uri-list'));
	    if (uriPath) return uriPath;

	    const plainText = dataTransfer.getData('text/plain');
	    if (plainText) {
	      try {
	        const parsedPath = getPathFromGeneratedPayload(JSON.parse(plainText));
	        if (parsedPath) return parsedPath;
	      } catch {
	        return normalizeDraggedPath(plainText);
	      }
	    }

	    return '';
	  };

	  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
	    e.preventDefault();
	    e.stopPropagation();
	    const generatedImagePath = getGeneratedImagePathFromDrop(e.dataTransfer);
	    if (generatedImagePath) {
	      onGeneratedImageDrop?.(generatedImagePath);
      return;
    }
    const files = Array.from(e.dataTransfer.files).filter(file => file.type.startsWith('image/'));
    if (files.length > 0) onFilesDrop(files);
  };

  return (
    <div className="flex-1 rounded-panel border-line border-border-line/20 bg-bg-panel/60 flex flex-col relative overflow-hidden shadow-panel min-h-0 transition-colors" 
         onDragOver={handleDragOver}
         onDrop={handleDrop}
         style={{ backdropFilter: 'var(--panel-blur)' }}>
      
      {/* Header */}
      <div className="flex min-h-[44px] items-center justify-between px-3.5 py-2.5 border-b-line border-border-line/10 shrink-0">
        <span className={`text-ui-label 2xl:text-ui-body font-black text-${colorClass} tracking-normal`}>
          {label}
        </span>
        <span className={`min-w-[42px] text-center text-ui-caption font-mono text-${colorClass}/75 bg-${colorClass}/10 px-2.5 py-1 rounded-ui-sm border-line border-${colorClass}/20`}>
          {displayedCount}
        </span>
      </div>

      {/* Content */}
      {images.length === 0 && !hasBatchStyles ? (
        // Empty state: Upload prompt
        <label
          className="flex-1 flex flex-col items-center justify-center cursor-pointer group hover:bg-white/5 transition-all p-4"
          onClick={(event) => {
            if (useFolderPicker) {
              event.preventDefault();
              onSelectFolder?.();
              return;
            }
            if (onPathUpload) {
              event.preventDefault();
              onPathUpload();
            }
          }}
        >
          {!useFolderPicker && !onPathUpload && (
            <input
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={onUpload}
            />
          )}
          <div className={`w-12 h-12 rounded-ui-md bg-${colorClass}/10 border-line border-${colorClass}/20 flex items-center justify-center mb-3 group-hover:scale-110 transition-transform`}>
            <svg className={`w-6 h-6 text-${colorClass}/65`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.5" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          </div>
          <p className="text-text-main/55 text-ui-caption 2xl:text-ui-label font-bold tracking-normal">
            {useFolderPicker ? t('upload.selectParentFolder') : t('upload.clickOrDrop')}
          </p>
        </label>
      ) : (
        // Grid preview
        <div className="flex-1 overflow-y-auto custom-scrollbar p-3">
          {useFolderPicker ? (
            <div className="flex flex-col gap-2">
              {hasBatchStyles && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
                    <button
                      type="button"
                      onClick={() => onStyleFilterChange?.(styleFilter === 'success' ? 'all' : 'success')}
                      className={`min-h-ui-control-sm shrink-0 whitespace-nowrap rounded-ui-sm border-line px-2.5 text-ui-micro font-bold transition-colors ${
                        styleFilter === 'success'
                          ? 'border-green-400/45 bg-green-400/15 text-green-300'
                          : 'border-border-line/15 bg-bg-input/55 text-text-main/60 hover:border-green-400/35 hover:text-green-300'
                      }`}
                    >
                      {t('upload.showSuccess')}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStyleFilterChange?.(styleFilter === 'failed' ? 'all' : 'failed')}
                      className={`min-h-ui-control-sm shrink-0 whitespace-nowrap rounded-ui-sm border-line px-2.5 text-ui-micro font-bold transition-colors ${
                        styleFilter === 'failed'
                          ? 'border-red-400/45 bg-red-400/15 text-red-300'
                          : 'border-border-line/15 bg-bg-input/55 text-text-main/60 hover:border-red-400/35 hover:text-red-300'
                      }`}
                    >
                      {t('upload.showFailed')}
                    </button>
                    <button
                      type="button"
                      disabled={failedStyles.size === 0}
                      onClick={() => onRetryFailedStyles?.()}
                      className="min-h-ui-control-sm shrink-0 whitespace-nowrap rounded-ui-sm border-line border-primary/30 bg-primary/10 px-2.5 text-ui-micro font-bold text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:border-border-line/10 disabled:bg-bg-input/35 disabled:text-text-main/25"
                    >
                      {t('upload.retryFailed')}
                    </button>
                    <button
                      type="button"
                      disabled={failedStyles.size === 0}
                      onClick={() => onMoveFailedStyles?.()}
                      className="min-h-ui-control-sm shrink-0 whitespace-nowrap rounded-ui-sm border-line border-red-400/30 bg-red-500/10 px-2.5 text-ui-micro font-bold text-red-300 transition-colors hover:bg-red-500/15 disabled:cursor-not-allowed disabled:border-border-line/10 disabled:bg-bg-input/35 disabled:text-text-main/25"
                    >
                      {t('upload.moveFailed')}
                    </button>
                  </div>
                </div>
              )}
              {filteredStyleSummaries.map(style => (
                <div key={style.styleName} className="flex items-center justify-between gap-2 rounded-ui-md border-line border-border-line/15 bg-bg-input/55 px-3 py-2.5">
	                  <div className="min-w-0">
	                    <div className="truncate text-ui-caption 2xl:text-ui-label font-bold text-text-main/85">
	                      {style.styleName}
	                    </div>
	                    <div className="mt-0.5 truncate text-ui-micro font-medium text-text-main/40">
	                      {t('upload.styleImageSummary', { count: style.imageCount })}
	                    </div>
                      {(style.hasParameterFile || style.hasReferenceFolder) && (
                        <div className="mt-1 flex max-w-full flex-wrap gap-1">
                          {style.hasParameterFile && (
                            <span className="rounded-ui-sm border-line border-secondary/25 bg-secondary/10 px-1.5 py-0.5 text-ui-micro font-bold text-secondary/80">
                              {t('upload.parameterFileBadge')}
                            </span>
                          )}
                          {style.hasReferenceFolder && (
                            <span className="rounded-ui-sm border-line border-primary/25 bg-primary/10 px-1.5 py-0.5 text-ui-micro font-bold text-primary/80">
                              {t('upload.referenceFolderBadge', { count: style.referenceImageCount || 0 })}
                            </span>
                          )}
                        </div>
                      )}
	                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {failedStyles.has(style.styleName) ? (
                      <span className="rounded-ui-sm border-line border-red-400/25 bg-red-400/10 px-2 py-1 text-ui-micro font-bold text-red-300">
                        {t('upload.failed')}
                      </span>
                    ) : completedStyles.has(style.styleName) && (
                      <span className="rounded-ui-sm border-line border-green-400/25 bg-green-400/10 px-2 py-1 text-ui-micro font-bold text-green-400">
                        {t('upload.completed')}
                      </span>
                    )}
                    <button
                      onClick={(event) => {
                        event.stopPropagation();
                        event.preventDefault();
                        if (hasBatchStyles) {
                          onRemoveStyle?.(style.styleName);
                          return;
                        }
                        (style as BatchProductStyle & { ids?: string[] }).ids?.forEach(onRemove);
                      }}
                      className="w-7 h-7 rounded-ui-sm bg-black/40 border-line border-text-main/15 text-xs text-text-main/60 hover:bg-primary hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
              {!hasBatchStyles && images.length < maxCount && (
                <button
                  onClick={(event) => {
                    event.preventDefault();
                    onSelectFolder?.();
                  }}
                  className="mt-1 min-h-ui-control-sm rounded-ui-md border-line border-dashed border-primary/30 bg-primary/5 px-3 py-2 text-ui-caption font-bold text-primary hover:bg-primary/10"
                >
                  {t('upload.reselectParentFolder')}
                </button>
              )}
            </div>
          ) : (
          <>
          {uploadMode === 'batch' && images.length > visibleImages.length && (
            <div className="mb-2 rounded-ui-md border-line border-primary/20 bg-primary/10 px-3 py-2 text-ui-caption text-primary/85">
              {t('upload.batchPreviewSummary', { count: images.length, visibleCount: visibleImages.length })}
            </div>
          )}
          <div className="grid grid-cols-2 2xl:grid-cols-3 gap-2.5">
            {visibleImages.map((img, index) => {
              const imageToken = `${label}${index + 1}`;
              return (
              <div key={img.id} className="relative aspect-square rounded-ui-md border-line border-border-line/30 overflow-hidden group shadow-btn transition-transform hover:scale-[1.03] bg-bg-input">
                <img src={img.url} className={`w-full h-full object-cover opacity-90 group-hover:opacity-100 transition-opacity ${img.processingStatus === 'processing' ? 'blur-[1px]' : ''}`} />
                <button
                  type="button"
                  title={t('upload.insertToken', { token: imageToken })}
                  onClick={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    onInsertPromptToken?.(`@${imageToken}`);
                  }}
                  className={`absolute left-1.5 top-1.5 rounded-ui-sm border-line border-${colorClass}/35 bg-black/75 px-2.5 py-1.5 text-ui-micro 2xl:text-ui-caption font-bold text-${colorClass} hover:bg-${colorClass}/20 z-20`}
                >
                  {imageToken}
                </button>
                {img.processingStatus === 'processing' && (
                  <div className="absolute inset-0 bg-black/45 flex items-center justify-center text-ui-label 2xl:text-ui-body font-bold text-primary z-10">
                    {t('upload.processing')}
                  </div>
                )}
                {img.processingStatus === 'failed' && (
                  <div className="absolute inset-0 bg-red-950/65 flex items-center justify-center px-2 text-center text-ui-label 2xl:text-ui-body font-bold text-red-200 z-10">
                    {t('upload.processFailed')}
                  </div>
                )}
                <button 
                  onClick={(e) => { e.stopPropagation(); e.preventDefault(); onRemove(img.id); }}
                  className="absolute top-1 right-1 w-7 h-7 bg-black/80 border-line border-text-main/20 rounded-ui-sm flex items-center justify-center text-text-main/80 text-xs hover:bg-primary hover:text-white cursor-pointer z-20"
                >✕</button>
                {onEditImage && (
                  <button
                    disabled={img.processingStatus === 'processing' || img.processingStatus === 'failed'}
                    onClick={(e) => {
                      e.stopPropagation();
                      e.preventDefault();
                      if (img.processingStatus === 'processing' || img.processingStatus === 'failed') return;
                      onEditImage(img);
                    }}
                    className={`absolute left-1.5 right-1.5 bottom-1.5 py-2 rounded-ui-sm border-line text-ui-caption font-bold z-20 ${
                      img.processingStatus === 'processing' || img.processingStatus === 'failed'
                        ? 'bg-black/65 border-text-main/15 text-text-main/35 cursor-not-allowed'
                        : 'bg-black/75 border-primary/35 text-primary hover:bg-primary/20'
                    }`}
                  >
                    {img.processingStatus === 'processing' ? t('upload.retouchingImport') : img.processingStatus === 'failed' ? t('upload.unavailableRetouch') : t('upload.retouch')}
                  </button>
                )}
              </div>
            );
            })}
            {images.length < maxCount && (
              <label
                className="relative aspect-square rounded-ui-md border-line border-dashed border-border-line/40 bg-bg-input/50 flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:bg-primary/10 hover:border-primary/40 transition-all group"
                onClick={(event) => {
                  if (useFolderPicker) {
                    event.preventDefault();
                    onSelectFolder?.();
                    return;
                  }
                  if (onPathUpload) {
                    event.preventDefault();
                    onPathUpload();
                  }
                }}
              >
                <span className="text-3xl leading-none text-text-main/30 group-hover:text-primary group-hover:scale-110 transition-all">+</span>
                <span className="text-ui-caption font-bold text-text-main/45 group-hover:text-primary transition-colors">{t('upload.continueImport')}</span>
                {!useFolderPicker && !onPathUpload && (
                  <input
                    type="file"
                    multiple
                    accept="image/*"
                    className="hidden"
                    onChange={onUpload}
                  />
                )}
              </label>
            )}
          </div>
          </>
          )}
        </div>
      )}
    </div>
  );
}
