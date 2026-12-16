import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApiConfig, ImageOutputFormat, ImageQuality, LabelMode } from '../../types';
import { callImageViaProxy } from '../../utils/api';
import { compressImageFileForUpload, createImageIndexGridDataUrl } from '../../utils/canvas';
import { isTauri } from '../../hooks/usePlatform';
import { readLocalImageAsDataUrl, runBackendImageBatch, stageBackendUploadedImages, toTauriFileUrl } from '../../utils/tauri-bridge';
import { logRuntime } from '../../utils/runtime-logger';
import FullscreenLightbox from '../preview/FullscreenLightbox';
import ImageMarkupModal from './ImageMarkupModal';

interface RetouchHistoryItem {
  id: string;
  createdAt: number;
  prompt: string;
  model: string;
  filePath?: string;
  previewUrl: string;
}

interface UploadedRetouchImage {
  id: string;
  file: File;
  url: string;
  tempFilePath?: string;
}

interface RetouchPanelProps {
  apiConfig: ApiConfig;
  imageModel: string;
  imageModels: string[];
  aspectRatio: string;
  resolution: string;
  imageQuality: ImageQuality;
  imageOutputFormat: ImageOutputFormat;
  labelMode: LabelMode;
  savePath: string;
}

const HISTORY_KEY = 'guanghe_retouch_history';
const MAX_HISTORY = 200;
const MAX_UPLOADS = 10;

const createId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const loadHistory = (): RetouchHistoryItem[] => {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is RetouchHistoryItem =>
          item && typeof item.id === 'string' && typeof item.previewUrl === 'string'
        )
      : [];
  } catch {
    return [];
  }
};

const fileToDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('图片读取失败'));
  reader.onerror = () => reject(reader.error || new Error('图片读取失败'));
  reader.readAsDataURL(file);
});

const extractClipboardImageFiles = (clipboardData: DataTransfer) => {
  const files = Array.from(clipboardData.files).filter(file => file.type.startsWith('image/'));
  if (files.length > 0) return files;

  return Array.from(clipboardData.items)
    .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
    .map(item => item.getAsFile())
    .filter((file): file is File => Boolean(file));
};

const extractDroppedImageFiles = (dataTransfer: DataTransfer) =>
  Array.from(dataTransfer.files).filter(file => file.type.startsWith('image/'));

const dataUrlToFile = async (dataUrl: string, name: string) => {
  const match = dataUrl.match(/^data:([^;,]+)?(;base64)?,(.*)$/s);
  if (!match) {
    throw new Error('无效的图片 data URL，无法转换为文件。');
  }
  const mimeType = match[1] || 'image/png';
  const isBase64 = Boolean(match[2]);
  const payload = match[3] || '';
  const binary = isBase64
    ? atob(payload.replace(/\s/g, ''))
    : decodeURIComponent(payload);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], name, { type: mimeType });
};

const urlToFile = async (url: string, name: string) => {
  const response = await fetch(url);
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type || 'image/png' });
};

const getPathLeaf = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || 'retouch-history.png';
const isUnsafeLocalImageSrc = (url: string) => /^file:\/\//i.test(url) || /^[a-z]:[\\/]/i.test(url);
const scheduleRevokeObjectUrl = (url?: string) => {
  if (!url?.startsWith('blob:')) return;
  window.setTimeout(() => URL.revokeObjectURL(url), 3000);
};

const buildImageLabel = (index: number) => `图片${index + 1}`;
const IMAGE_INDEX_PROMPT_DIRECTIVE = '【图片索引图说明】：图片中包含“图片索引图”，它只用于识别图片编号和用途，不能出现在最终结果中。';

const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error || '未知错误');

const getReferencedImageIndexes = (prompt: string, uploads: UploadedRetouchImage[]) => {
  const referenced = new Set<number>();
  for (const match of prompt.matchAll(/@图片(\d+)/g)) {
    const index = Number(match[1]) - 1;
    if (Number.isInteger(index) && index >= 0 && index < uploads.length) {
      referenced.add(index);
    }
  }
  return referenced;
};

const buildRetouchPrompt = (prompt: string, uploads: UploadedRetouchImage[]) => {
  if (uploads.length === 0) return prompt;
  const referencedIndexes = getReferencedImageIndexes(prompt, uploads);
  if (uploads.length < 2 || referencedIndexes.size === 0) return prompt;
  const labels = Array.from(referencedIndexes).sort((a, b) => a - b).map(index => `@${buildImageLabel(index)}`).join('、');
  return [
    IMAGE_INDEX_PROMPT_DIRECTIVE,
    '',
    '【用户精修要求】',
    prompt,
    '',
    '【用户引用说明】',
    `用户在提示词中使用了图片编号引用：${labels}。请通过额外输入的“图片索引图”理解这些编号对应的原始输入图片。`,
  ].join('\n');
};

const buildModelInputImages = async (prompt: string, uploads: UploadedRetouchImage[]) => {
  const referencedIndexes = getReferencedImageIndexes(prompt, uploads);
  const inputImages = await Promise.all(uploads.map(item => fileToDataUrl(item.file)));
  if (uploads.length < 2 || referencedIndexes.size === 0) {
    return inputImages;
  }
  const imageIndexGrid = await createImageIndexGridDataUrl({
    productImages: inputImages.map((url, index) => ({
      url,
      label: buildImageLabel(index),
    })),
    referenceImages: [],
  });
  return [...inputImages, imageIndexGrid];
};

export default function RetouchPanel({
  apiConfig,
  imageModel,
  imageModels,
  aspectRatio,
  resolution,
  imageQuality,
  imageOutputFormat,
  savePath,
}: RetouchPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [uploads, setUploads] = useState<UploadedRetouchImage[]>([]);
  const [editingUpload, setEditingUpload] = useState<UploadedRetouchImage | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [history, setHistory] = useState<RetouchHistoryItem[]>(() => loadHistory());
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationError, setGenerationError] = useState('');
  const [isUploadDragging, setIsUploadDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);

  const historyForSavePath = useMemo(() => {
    if (!savePath.trim()) return history;
    return history.filter(item => !item.filePath || item.filePath.toLowerCase().includes(savePath.trim().toLowerCase()));
  }, [history, savePath]);

  useEffect(() => {
    const persisted = history.slice(0, MAX_HISTORY).map(item => (
      isTauri() && item.filePath ? { ...item, previewUrl: '' } : item
    ));
    localStorage.setItem(HISTORY_KEY, JSON.stringify(persisted));
  }, [history]);

  useEffect(() => {
    if (!isTauri()) return;
    const missing = history.filter(item => item.filePath && (!item.previewUrl || isUnsafeLocalImageSrc(item.previewUrl)));
    if (missing.length === 0) return;
    let canceled = false;
    Promise.all(missing.map(async item => {
      try {
        return [item.id, await toTauriFileUrl(item.filePath!)] as const;
      } catch {
        return [item.id, ''] as const;
      }
    })).then(resolved => {
      if (canceled) return;
      const urlMap = new Map(resolved);
      setHistory(prev => prev.map(item => urlMap.has(item.id) ? { ...item, previewUrl: urlMap.get(item.id)! } : item));
    });
    return () => { canceled = true; };
  }, [history]);

  const addFiles = async (files: File[]) => {
    const imageFiles = files.filter(file => file.type.startsWith('image/'));
    if (imageFiles.length === 0) return;
    const remainingSlots = Math.max(0, MAX_UPLOADS - uploads.length);
    if (remainingSlots === 0) return;
    const acceptedFiles = imageFiles.slice(0, remainingSlots);

    let compressed: File[];
    try {
      compressed = await Promise.all(acceptedFiles.map(compressImageFileForUpload));
    } catch (error) {
      console.warn('图片精修上传压缩失败:', error);
      return;
    }

    let stagedPaths: string[] = [];
    if (isTauri()) {
      try {
        const staged = await stageBackendUploadedImages({
          requestId: createId('retouch-upload'),
          group: 'retouch',
          files: await Promise.all(compressed.map(async file => ({
            name: file.name,
            bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
          }))),
        });
        stagedPaths = staged.files.sort((a, b) => a.index - b.index).map(item => item.filePath);
      } catch (error) {
        console.warn('图片精修上传暂存失败:', error);
      }
    }

    setUploads(prev => [
      ...prev,
      ...compressed.map((file, index) => ({
        id: createId('retouch-file'),
        file,
        url: URL.createObjectURL(file),
        tempFilePath: stagedPaths[index],
      })),
    ]);
  };

  const insertMention = (label: string) => {
    const target = promptInputRef.current;
    const mention = `@${label}`;
    if (!target) {
      setPrompt(prev => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${mention} `);
      setMentionOpen(false);
      return;
    }
    const start = target.selectionStart ?? prompt.length;
    const end = target.selectionEnd ?? start;
    const lastAt = prompt.lastIndexOf('@', start - 1);
    const shouldReplaceMention = lastAt >= 0 && !/\s/.test(prompt.slice(lastAt + 1, start));
    const replaceStart = shouldReplaceMention ? lastAt : start;
    const nextPrompt = `${prompt.slice(0, replaceStart)}${mention} ${prompt.slice(end)}`;
    setPrompt(nextPrompt);
    setMentionOpen(false);
    requestAnimationFrame(() => {
      target.focus();
      const cursor = replaceStart + mention.length + 1;
      target.setSelectionRange(cursor, cursor);
    });
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const images = extractClipboardImageFiles(event.clipboardData);
    if (images.length > 0) {
      event.preventDefault();
      void addFiles(images);
    }
  };

  const handlePanelPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.tagName === 'TEXTAREA') return;
    const images = extractClipboardImageFiles(event.clipboardData);
    if (images.length > 0) {
      event.preventDefault();
      void addFiles(images);
    }
  };

  const handleUploadDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsUploadDragging(false);
    const files = extractDroppedImageFiles(event.dataTransfer);
    if (files.length > 0) {
      void addFiles(files);
    }
  };

  const stageSingleFile = async (file: File) => {
    if (!isTauri()) return undefined;
    const staged = await stageBackendUploadedImages({
      requestId: createId('retouch-edit'),
      group: 'retouch',
      files: [{
        name: file.name,
        bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
      }],
    });
    return staged.files[0]?.filePath;
  };

  const saveEditedUpload = async (dataUrl: string) => {
    if (!editingUpload) return;
    try {
      const rawFile = await dataUrlToFile(dataUrl, `retouch-edit-${Date.now()}.png`);
      const file = await compressImageFileForUpload(rawFile);
      const tempFilePath = await stageSingleFile(file).catch(() => undefined);
      const url = URL.createObjectURL(file);
      setUploads(prev => prev.map(item => {
        if (item.id !== editingUpload.id) return item;
        scheduleRevokeObjectUrl(item.url);
        return { ...item, file, url, tempFilePath };
      }));
      setEditingUpload(null);
    } catch (error) {
      console.warn('图片精修保存失败:', error);
    }
  };

  const addHistoryToRetouch = async (item: RetouchHistoryItem) => {
    try {
      const fileName = item.filePath ? getPathLeaf(item.filePath) : `retouch-history-${item.id}.png`;
      const file = isTauri() && item.filePath
        ? await readLocalImageAsDataUrl(item.filePath).then(dataUrl => dataUrlToFile(dataUrl, fileName))
        : await urlToFile(item.previewUrl, fileName);
      await addFiles([file]);
    } catch (error) {
      console.warn('生成历史加入精修失败:', error);
    }
  };

  const generate = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt) return;
    const endpoint = apiConfig.imageEndpoint.trim();
    const apiKey = apiConfig.imageApiKey.trim();
    const model = imageModel.trim();
    const requestId = createId('retouch-gen');

    if (!endpoint || !apiKey || !model) {
      const missing = [
        !endpoint ? 'API 端点' : '',
        !apiKey ? 'API Key' : '',
        !model ? '图片模型' : '',
      ].filter(Boolean).join('、');
      const message = `图片精修缺少全局参数：${missing}。请先在设置中填写后再生成。`;
      setGenerationError(message);
      logRuntime('image', 'error', '图片精修参数校验失败', { missing, model }, requestId);
      return;
    }

    const hasUploads = uploads.length > 0;
    const effectivePrompt = hasUploads ? buildRetouchPrompt(cleanPrompt, uploads) : cleanPrompt;
    setGenerationError('');
    setIsGenerating(true);
    logRuntime('image', 'info', '图片精修提交生成', {
      model,
      hasEndpoint: Boolean(endpoint),
      hasApiKey: Boolean(apiKey),
      uploads: uploads.length,
      aspectRatio,
      resolution,
      imageQuality,
      imageOutputFormat,
      outputDir: savePath.trim() || '(默认保存目录)',
    }, requestId);
    try {
      if (isTauri()) {
        const inputImages = hasUploads
          ? await buildModelInputImages(cleanPrompt, uploads)
          : [];
        const completed = await runBackendImageBatch({
          batchId: requestId,
          endpoint,
          apiKey,
          imageModel: model,
          generationMode: 'single',
          prompts: [effectivePrompt],
          outputCount: 1,
          productImages: inputImages,
          referenceImages: [],
          productImagePaths: [],
          referenceImagePaths: [],
          aspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
          labelMode: 'fixed',
          outputDir: savePath.trim() || undefined,
          prefix: 'GH-retouch',
          concurrency: 1,
          requestIntervalMs: 0,
        });
        const items = await Promise.all(completed.results.map(async result => ({
          id: createId('retouch-history'),
          createdAt: Date.now(),
          prompt: cleanPrompt,
          model,
          filePath: result.filePath,
          previewUrl: await toTauriFileUrl(result.filePath).catch(() => ''),
        })));
        setHistory(prev => [...items, ...prev].slice(0, MAX_HISTORY));
        logRuntime('image', 'info', '图片精修生成完成', {
          images: completed.results.length,
          files: completed.results.map(result => result.filePath),
        }, requestId);
      } else {
        const productImages = hasUploads
          ? await buildModelInputImages(cleanPrompt, uploads)
          : [];
        const images = await callImageViaProxy({
          endpoint,
          apiKey,
          model,
          prompt: effectivePrompt,
          requestId,
          productImages,
          referenceImages: [],
          aspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
          labelMode: 'fixed',
          outputCount: 1,
        });
        setHistory(prev => [
          ...images.map(image => ({
            id: createId('retouch-history'),
            createdAt: Date.now(),
            prompt: cleanPrompt,
            model,
            previewUrl: image,
          })),
          ...prev,
        ].slice(0, MAX_HISTORY));
        logRuntime('image', 'info', '图片精修生成完成', { images: images.length }, requestId);
      }
    } catch (error) {
      const message = getErrorMessage(error);
      setGenerationError(`图片精修生成失败：${message}`);
      logRuntime('image', 'error', '图片精修生成失败', message, requestId);
      console.warn('图片精修生成失败:', error);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="flex-1 min-w-0 min-h-0 grid grid-cols-[360px_minmax(0,1fr)] gap-5 2xl:gap-8"
      onPaste={handlePanelPaste}
    >
      <section className="rounded-panel border-line border-primary/20 bg-bg-panel/70 shadow-panel flex flex-col min-h-0 overflow-hidden" style={{ backdropFilter: 'var(--panel-blur)' }}>
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4 flex flex-col gap-3 pb-0">
          <div
            className={`rounded-btn border-line bg-bg-input/40 p-3 transition-all ${
              isUploadDragging
                ? 'border-primary/70 shadow-[0_0_24px_rgba(var(--color-primary)/0.25)]'
                : 'border-border-line/20'
            }`}
            onDragEnter={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setIsUploadDragging(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = uploads.length >= MAX_UPLOADS ? 'none' : 'copy';
              setIsUploadDragging(true);
            }}
            onDragLeave={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setIsUploadDragging(false);
              }
            }}
            onDrop={handleUploadDrop}
          >
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-bold text-text-main/60">文件上传</span>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono text-primary/70">{uploads.length}/{MAX_UPLOADS}</span>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploads.length >= MAX_UPLOADS}
                  className="px-3 py-1.5 rounded-btn border-line border-primary/30 text-xs text-primary hover:bg-primary/10 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  上传图片
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files) void addFiles(Array.from(event.target.files));
                event.currentTarget.value = '';
              }}
            />
            {uploads.length === 0 ? (
              <div className={`h-28 rounded-btn border-line border-dashed flex items-center justify-center px-4 text-center text-xs transition-all ${
                isUploadDragging
                  ? 'border-primary/60 bg-primary/10 text-primary'
                  : 'border-border-line/30 text-text-main/35'
              }`}>
                拖动图片到这里，或 Ctrl+V 粘贴截图
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {uploads.map((item, index) => (
                  <div key={item.id} className="rounded-btn overflow-hidden border-line border-border-line/25 bg-bg-input">
                    <div className="relative aspect-square">
                      <img src={item.url} className="w-full h-full object-cover" />
                      <button
                        onClick={() => {
                          scheduleRevokeObjectUrl(item.url);
                          setUploads(prev => prev.filter(upload => upload.id !== item.id));
                        }}
                        className="absolute top-1 right-1 w-5 h-5 rounded-btn bg-black/80 text-white text-[10px] hover:bg-primary"
                      >×</button>
                    </div>
                    <div className="grid grid-cols-2 gap-1 p-1.5">
                      <button
                        onClick={() => setEditingUpload(item)}
                        className="rounded-btn border-line border-primary/25 bg-primary/10 px-1 py-1 text-[9px] font-bold text-primary hover:bg-primary/20"
                      >
                        精修图片
                      </button>
                      <button
                        onClick={() => insertMention(buildImageLabel(index))}
                        className="rounded-btn border-line border-secondary/25 bg-secondary/10 px-1 py-1 text-[9px] font-bold text-secondary hover:bg-secondary/20"
                      >
                        {buildImageLabel(index)}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="relative flex min-h-[240px] flex-col gap-2">
            <textarea
              ref={promptInputRef}
              value={prompt}
              onChange={(event) => {
                setPrompt(event.target.value);
                const cursor = event.target.selectionStart ?? event.target.value.length;
                const lastAt = event.target.value.lastIndexOf('@', cursor - 1);
                setMentionOpen(lastAt >= 0 && !/\s/.test(event.target.value.slice(lastAt + 1, cursor)));
              }}
              onKeyDown={(event) => {
                if (event.key === '@' && uploads.length > 0) setMentionOpen(true);
                if (event.key === 'Escape') setMentionOpen(false);
              }}
              onPaste={handlePaste}
              placeholder={uploads.length > 0 ? '输入精修要求，可点击图片标记插入 @图片1，或 Ctrl+V 粘贴截图...' : '输入文生图提示词，或 Ctrl+V 粘贴截图自动转为图生图...'}
              className="flex-1 min-h-[220px] resize-none rounded-btn border-line border-border-line/20 bg-bg-input/60 p-3 text-sm text-text-main/80 outline-none focus:border-primary/50 custom-scrollbar"
            />
            {mentionOpen && uploads.length > 0 && (
              <div className="absolute left-2 bottom-10 z-20 w-40 rounded-btn border-line border-primary/30 bg-bg-panel/95 p-1.5 shadow-panel">
                {uploads.map((_, index) => (
                  <button
                    key={index}
                    onMouseDown={(event) => {
                      event.preventDefault();
                      insertMention(buildImageLabel(index));
                    }}
                    className="block w-full rounded-btn px-2 py-1.5 text-left text-xs text-text-main/70 hover:bg-primary/10 hover:text-primary"
                  >
                    {buildImageLabel(index)}
                  </button>
                ))}
              </div>
            )}
          </div>
          {uploads.length > 0 && (
            <div className="rounded-btn border-line border-border-line/15 bg-bg-input/30 p-2">
              <div className="mb-1.5 text-[10px] font-bold text-text-main/45">快捷指定图片</div>
              <div className="flex flex-wrap gap-1.5">
                {uploads.map((_, index) => (
                  <button
                    key={index}
                    onClick={() => insertMention(buildImageLabel(index))}
                    className="px-2 py-1 rounded-btn border-line border-primary/25 bg-primary/10 text-[10px] font-bold text-primary hover:bg-primary/20"
                  >
                    @{buildImageLabel(index)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="shrink-0 border-t-line border-border-line/15 bg-bg-panel/95 p-4">
          {generationError && (
            <div className="mb-3 rounded-btn border-line border-red-500/30 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-300">
              {generationError}
            </div>
          )}
          <button
            onClick={generate}
            disabled={isGenerating || !prompt.trim()}
            className="w-full py-3 rounded-btn border-line border-primary/40 bg-primary/20 text-primary text-sm font-black tracking-widest disabled:opacity-40 disabled:cursor-not-allowed hover:bg-primary/30 transition-all"
          >
            {isGenerating ? '正在生成...' : '发送生成'}
          </button>
        </div>
      </section>

      <section className="rounded-panel border-line border-secondary/20 bg-bg-panel/70 shadow-panel flex flex-col min-h-0 overflow-hidden" style={{ backdropFilter: 'var(--panel-blur)' }}>
        <div className="shrink-0 px-4 py-3 border-b-line border-border-line/15 flex items-center justify-between">
          <div>
            <div className="text-sm font-black text-secondary tracking-widest">生成历史</div>
            <div className="text-[10px] text-text-main/35 mt-1">结果文件保存到当前选择的保存路径，历史最多保留 {MAX_HISTORY} 条</div>
          </div>
          <button onClick={() => setHistory([])} className="px-3 py-1.5 rounded-btn border-line border-border-line/25 text-xs text-text-main/45 hover:text-secondary hover:border-secondary/35">清空</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-4">
          {historyForSavePath.length === 0 ? (
            <div className="h-full flex items-center justify-center text-xs text-text-main/35">暂无生成历史</div>
          ) : (
            <div className="grid grid-cols-3 2xl:grid-cols-4 gap-3">
              {historyForSavePath.map(item => (
                <div key={item.id} className="rounded-btn border-line border-border-line/20 bg-bg-input/40 overflow-hidden group">
                  <button
                    onClick={() => item.previewUrl && setFullscreenImage(item.previewUrl)}
                    disabled={!item.previewUrl}
                    className="block w-full aspect-square bg-black/20 overflow-hidden"
                    title={item.previewUrl ? '点击放大预览' : '本地预览加载中'}
                  >
                    {item.previewUrl ? (
                      <img src={item.previewUrl} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-[10px] text-text-main/35">预览加载中</div>
                    )}
                  </button>
                  <div className="p-2 flex flex-col gap-2">
                    <div className="text-[10px] text-text-main/70 truncate">{item.prompt}</div>
                    <div className="text-[9px] text-text-main/35 truncate mt-1">{item.model}</div>
                    <button
                      onClick={() => { void addHistoryToRetouch(item); }}
                      disabled={uploads.length >= MAX_UPLOADS}
                      className="w-full rounded-btn border-line border-primary/25 bg-primary/10 px-2 py-1.5 text-[10px] font-bold text-primary hover:bg-primary/20 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      加入精修
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
      <ImageMarkupModal
        image={editingUpload}
        isOpen={Boolean(editingUpload)}
        imageModels={imageModels}
        defaultImageModel={imageModel}
        defaultAspectRatio={aspectRatio}
        defaultResolution={resolution}
        onClose={() => setEditingUpload(null)}
        onSave={(dataUrl) => { void saveEditedUpload(dataUrl); }}
      />
      <FullscreenLightbox imageUrl={fullscreenImage} onClose={() => setFullscreenImage(null)} />
    </div>
  );
}
