import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FIXED_VIDEO_MATERIAL_ENDPOINT } from '../../config/runtime';
import type { ApiConfig } from '../../types';
import { openFolderDialog, openFolderInExplorer } from '../../utils/tauri-bridge';
import { downloadGeneratedVideo, queryVideoGeneration, submitVideoGeneration, uploadVideoRelay } from './custom-video-api';
import {
  HAPPYHORSE_MAX_IMAGES,
  HAPPYHORSE_TASK_STORAGE_KEY,
  buildHappyHorseRequest,
  compileHappyHorsePromptMentions,
  createHappyHorseProviderIdentity,
  detectHappyHorseMentionQuery,
  happyHorsePollingDelay,
  happyHorseRatiosForMode,
  parseHappyHorseQuery,
  readHappyHorseProviderError,
  readHappyHorseSavePathError,
  readHappyHorseTasks,
  readImageDimensions,
  remapHappyHorsePromptAfterImageRemoval,
  resolveHappyHorseMode,
  validateHappyHorseImageFile,
  type HappyHorseMentionQuery,
  type HappyHorseRatio,
  type HappyHorseTask,
  type HappyHorseTaskStatus,
} from './happyhorse-material';

type MaterialImage = {
  id: string;
  file: File;
  previewUrl: string;
  remoteUrl: string;
  status: 'local' | 'uploading' | 'ready' | 'failed';
  error?: string;
  width?: number;
  height?: number;
};

interface HappyHorseMaterialPanelProps {
  apiConfig: ApiConfig;
  savePath: string;
  onSavePathChange: (path: string) => void;
  onOpenModelSettings: () => void;
}

const sleep = (milliseconds: number) => new Promise(resolve => window.setTimeout(resolve, milliseconds));

const makeId = () => (
  typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
);

const messageFromError = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error);
  } catch {
    return '发生未知错误';
  }
};

const statusLabels: Record<HappyHorseTaskStatus, string> = {
  uploading: '上传素材',
  queued: '已提交',
  running: '生成中',
  retrying: '查询重试',
  success: '已完成',
  failed: '失败',
};

const modeLabels = { t2v: '文生视频', i2v: '图生视频', r2v: '参考图生视频' } as const;

export default function HappyHorseMaterialPanel({ apiConfig, savePath, onSavePathChange, onOpenModelSettings }: HappyHorseMaterialPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [images, setImages] = useState<MaterialImage[]>([]);
  const [duration, setDuration] = useState('5');
  const [resolution, setResolution] = useState<'720P' | '1080P'>('720P');
  const [ratio, setRatio] = useState<HappyHorseRatio>('16:9');
  const [watermark, setWatermark] = useState(false);
  const [seed, setSeed] = useState('');
  const [tasks, setTasks] = useState<HappyHorseTask[]>(readHappyHorseTasks);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [fileError, setFileError] = useState('');
  const [formError, setFormError] = useState('');
  const [mentionQuery, setMentionQuery] = useState<HappyHorseMentionQuery | null>(null);
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);

  const mountedRef = useRef(true);
  const tasksRef = useRef(tasks);
  const apiConfigRef = useRef(apiConfig);
  const savePathRef = useRef(savePath);
  const pollingTaskIdsRef = useRef(new Set<string>());
  const savingTaskIdsRef = useRef(new Set<string>());
  const previewUrlsRef = useRef(new Set<string>());
  const submittingRef = useRef(false);
  const promptInputRef = useRef<HTMLTextAreaElement>(null);

  const endpoint = FIXED_VIDEO_MATERIAL_ENDPOINT;
  const apiKey = apiConfig.videoMaterialApiKey.trim();
  const modelName = apiConfig.videoMaterialModel.trim();
  const isConfigured = Boolean(apiKey && modelName);
  const detectedMode = useMemo(() => resolveHappyHorseMode(images.length), [images.length]);
  const supportedRatios = happyHorseRatiosForMode(detectedMode.mode);
  const mentionCandidates = useMemo(() => {
    if (!mentionQuery) return [];
    const normalizedQuery = mentionQuery.query.toLowerCase().replace(/\s+/g, '');
    return images
      .map((image, index) => ({ image, index, searchText: `图片${index + 1}` }))
      .filter(candidate => !normalizedQuery || candidate.searchText.includes(normalizedQuery));
  }, [images, mentionQuery]);

  useEffect(() => {
    const previewUrls = previewUrlsRef.current;
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      previewUrls.forEach(url => URL.revokeObjectURL(url));
      previewUrls.clear();
    };
  }, []);

  useEffect(() => {
    apiConfigRef.current = apiConfig;
  }, [apiConfig]);

  useEffect(() => {
    savePathRef.current = savePath;
  }, [savePath]);

  useEffect(() => {
    tasksRef.current = tasks;
    try {
      window.localStorage.setItem(HAPPYHORSE_TASK_STORAGE_KEY, JSON.stringify(tasks.slice(0, 100)));
    } catch {
      // A storage failure must not interrupt an active provider task.
    }
  }, [tasks]);

  const updateTask = useCallback((id: string, patch: Partial<HappyHorseTask>) => {
    setTasks(current => {
      const next = current.map(task => task.id === id ? { ...task, ...patch } : task).slice(0, 100);
      tasksRef.current = next;
      return next;
    });
  }, []);

  const saveTaskVideo = useCallback(async (task: HappyHorseTask, requestedOutputDir?: string) => {
    if (!task.videoUrl || task.localFilePath || savingTaskIdsRef.current.has(task.id)) return;
    const outputDir = (requestedOutputDir || task.outputDir || savePathRef.current).trim();
    if (!outputDir) {
      updateTask(task.id, { saveStatus: 'failed', saveError: '请先选择保存路径，再保存视频' });
      return;
    }

    savingTaskIdsRef.current.add(task.id);
    updateTask(task.id, { outputDir, saveStatus: 'saving', saveError: '' });
    try {
      const saved = await downloadGeneratedVideo({
        videoUrl: task.videoUrl,
        outputDir,
        taskId: task.taskId || task.id,
      });
      updateTask(task.id, {
        localFilePath: saved.filePath,
        saveStatus: 'saved',
        saveError: '',
      });
    } catch (error) {
      updateTask(task.id, {
        saveStatus: 'failed',
        saveError: `视频已生成，但保存失败：${messageFromError(error)}`,
      });
    } finally {
      savingTaskIdsRef.current.delete(task.id);
    }
  }, [updateTask]);

  const pollTask = useCallback(async (localTaskId: string, providerTaskId: string) => {
    if (pollingTaskIdsRef.current.has(localTaskId)) return;
    pollingTaskIdsRef.current.add(localTaskId);
    let consecutiveErrors = 0;

    try {
      while (mountedRef.current) {
        const currentTask = tasksRef.current.find(task => task.id === localTaskId);
        if (!currentTask || currentTask.providerTerminal || currentTask.videoUrl) return;

        await sleep(happyHorsePollingDelay(currentTask.createdAtIso, consecutiveErrors));
        if (!mountedRef.current) return;

        const currentConfig = apiConfigRef.current;
        const currentApiKey = currentConfig.videoMaterialApiKey.trim();
        if (!currentApiKey) {
          consecutiveErrors += 1;
          updateTask(localTaskId, {
            status: 'retrying',
            error: '视频素材连接尚未配置完整；保存配置后会自动继续查询',
          });
          continue;
        }

        if (currentTask.providerIdentity) {
          const currentProviderIdentity = await createHappyHorseProviderIdentity(FIXED_VIDEO_MATERIAL_ENDPOINT, currentApiKey);
          if (!currentProviderIdentity || currentProviderIdentity !== currentTask.providerIdentity) {
            consecutiveErrors += 1;
            updateTask(localTaskId, {
              status: 'retrying',
              error: '当前素材生成 API Key 与任务提交时不同；恢复提交任务时使用的 Key 后会自动继续查询',
            });
            continue;
          }
        }

        try {
          const raw = await queryVideoGeneration({
            endpoint: FIXED_VIDEO_MATERIAL_ENDPOINT,
            apiKey: currentApiKey,
            taskId: providerTaskId,
          });
          const parsed = parseHappyHorseQuery(raw, currentTask.watermark);
          const checkedAt = new Date().toLocaleTimeString();

          if (parsed.kind === 'success') {
            if (parsed.videoUrl) {
              updateTask(localTaskId, {
                status: 'success',
                providerStatus: 4,
                videoUrl: parsed.videoUrl,
                saveStatus: currentTask.outputDir ? 'pending' : undefined,
                saveError: '',
                error: '',
                lastCheckedAt: checkedAt,
                providerTerminal: true,
              });
              return;
            }
            consecutiveErrors += 1;
            updateTask(localTaskId, {
              status: 'retrying',
              providerStatus: 4,
              error: parsed.error || '服务端已标记成功，但 taskResults 暂无视频 URL；将继续查询结果',
              lastCheckedAt: checkedAt,
            });
            continue;
          }

          if (parsed.kind === 'failed') {
            updateTask(localTaskId, {
              status: 'failed',
              providerStatus: parsed.status ?? undefined,
              error: parsed.error,
              lastCheckedAt: checkedAt,
              providerTerminal: true,
            });
            return;
          }

          if (parsed.kind === 'running') {
            consecutiveErrors = 0;
            updateTask(localTaskId, {
              status: 'running',
              providerStatus: parsed.status,
              error: parsed.message,
              lastCheckedAt: checkedAt,
            });
            continue;
          }

          consecutiveErrors += 1;
          updateTask(localTaskId, {
            status: 'retrying',
            providerStatus: parsed.status ?? undefined,
            error: parsed.error,
            lastCheckedAt: checkedAt,
          });
        } catch (error) {
          consecutiveErrors += 1;
          updateTask(localTaskId, {
            status: 'retrying',
            error: `查询暂时失败：${messageFromError(error)}。任务不会停止，将自动重试`,
            lastCheckedAt: new Date().toLocaleTimeString(),
          });
        }
      }
    } finally {
      pollingTaskIdsRef.current.delete(localTaskId);
    }
  }, [updateTask]);

  useEffect(() => {
    if (!isConfigured) return;
    tasks.forEach(task => {
      if (task.taskId && !task.providerTerminal && !task.videoUrl) void pollTask(task.id, task.taskId);
    });
  }, [isConfigured, pollTask, tasks]);

  useEffect(() => {
    tasks.forEach(task => {
      if (task.videoUrl && task.outputDir && !task.localFilePath && task.saveStatus === 'pending') {
        void saveTaskVideo(task);
      }
    });
  }, [saveTaskVideo, tasks]);

  const updateImage = useCallback((id: string, patch: Partial<MaterialImage>) => {
    setImages(current => current.map(image => image.id === id ? { ...image, ...patch } : image));
  }, []);

  const addFiles = useCallback((files: File[]) => {
    if (isSubmitting) return;
    const available = Math.max(0, HAPPYHORSE_MAX_IMAGES - images.length);
    const accepted: MaterialImage[] = [];
    const errors: string[] = [];
    let overflowReported = false;

    files.forEach(file => {
      const validationError = validateHappyHorseImageFile(file);
      if (validationError) {
        errors.push(validationError);
        return;
      }
      if (accepted.length >= available) {
        if (!overflowReported) errors.push(`最多可添加 ${HAPPYHORSE_MAX_IMAGES} 张图片，请移除后再添加`);
        overflowReported = true;
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      previewUrlsRef.current.add(previewUrl);
      accepted.push({ id: makeId(), file, previewUrl, remoteUrl: '', status: 'local' });
    });

    if (accepted.length) setImages(current => [...current, ...accepted]);
    setFileError(errors.join('\n'));
    setFormError('');
  }, [images.length, isSubmitting]);

  const removeImage = (image: MaterialImage) => {
    if (isSubmitting) return;
    const removedIndex = images.findIndex(item => item.id === image.id);
    if (removedIndex < 0) return;
    const remapped = remapHappyHorsePromptAfterImageRemoval(prompt, removedIndex + 1);
    if (remapped.referencesRemovedImage) {
      setFileError(`图片 ${removedIndex + 1} 正在提示词中被引用，请先删除对应的 @图片${removedIndex + 1} / [Image ${removedIndex + 1}] 后再移除图片`);
      return;
    }
    URL.revokeObjectURL(image.previewUrl);
    previewUrlsRef.current.delete(image.previewUrl);
    setImages(current => current.filter(item => item.id !== image.id));
    if (remapped.prompt !== prompt) setPrompt(remapped.prompt);
    setMentionQuery(null);
    setFileError('');
    setFormError('');
  };

  const insertImageMention = (imageId: string) => {
    if (!mentionQuery) return;
    const imageIndex = images.findIndex(image => image.id === imageId);
    if (imageIndex < 0) {
      setMentionQuery(null);
      return;
    }
    const token = `@图片${imageIndex + 1}`;
    const nextPrompt = `${prompt.slice(0, mentionQuery.start)}${token} ${prompt.slice(mentionQuery.end)}`;
    const nextCursor = mentionQuery.start + token.length + 1;
    setPrompt(nextPrompt);
    setMentionQuery(null);
    setMentionActiveIndex(0);
    setFormError('');
    window.requestAnimationFrame(() => {
      promptInputRef.current?.focus();
      promptInputRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const uploadImage = useCallback(async (image: MaterialImage): Promise<MaterialImage> => {
    if (image.remoteUrl) return image;
    updateImage(image.id, { status: 'uploading', error: '' });
    try {
      const uploaded = await uploadVideoRelay(image.file);
      if (!uploaded.url.trim()) throw new Error('图片中转没有返回可用 URL');
      const ready = { ...image, remoteUrl: uploaded.url.trim(), status: 'ready' as const, error: '' };
      updateImage(image.id, ready);
      return ready;
    } catch (error) {
      const message = messageFromError(error);
      updateImage(image.id, { status: 'failed', error: message });
      throw new Error(`${image.file.name} 上传失败：${message}`);
    }
  }, [updateImage]);

  const validateSubmission = async () => {
    const normalizedPrompt = prompt.trim();
    if (!normalizedPrompt) throw new Error('请填写视频提示词');
    if (normalizedPrompt.length > 2500) throw new Error(`提示词当前 ${normalizedPrompt.length} 字，最多支持 2500 字`);
    if (!isConfigured) throw new Error('请先在模型设置中完成视频素材端点、API Key 和模型配置');
    const savePathError = readHappyHorseSavePathError(savePath);
    if (savePathError) throw new Error(savePathError);
    if (images.length > HAPPYHORSE_MAX_IMAGES) throw new Error(`最多支持 ${HAPPYHORSE_MAX_IMAGES} 张参考图片，请移除多余图片后重试`);
    const compiledMentionPrompt = compileHappyHorsePromptMentions(normalizedPrompt, images.length);
    if (compiledMentionPrompt.invalidIndexes.length) {
      throw new Error(`提示词引用了不存在的图片：${compiledMentionPrompt.invalidIndexes.map(index => `@图片${index}`).join('、')}，请重新选择引用`);
    }
    if (compiledMentionPrompt.prompt.length > 2500) {
      throw new Error(`图片引用转换后提示词为 ${compiledMentionPrompt.prompt.length} 字，超过 2500 字限制`);
    }

    const durationValue = Number(duration);
    if (!Number.isInteger(durationValue) || durationValue < 3 || durationValue > 15) {
      throw new Error('时长必须是 3 到 15 秒之间的整数');
    }

    let seedValue: number | undefined;
    if (seed.trim()) {
      seedValue = Number(seed);
      if (!Number.isSafeInteger(seedValue)) throw new Error('随机种子必须是安全范围内的整数，或留空使用随机种子');
    }

    images.forEach(image => {
      const validationError = validateHappyHorseImageFile(image.file);
      if (validationError) throw new Error(validationError);
    });

    if (images.length) {
      const minimumShortSide = images.length === 1 ? 300 : 400;
      const dimensionErrors: string[] = [];
      const dimensions = await Promise.all(images.map(async image => {
        const size = await readImageDimensions(image.file);
        if (Math.min(size.width, size.height) < minimumShortSide) {
          const modeHint = images.length === 1 ? '单图模式' : '多参考图模式';
          dimensionErrors.push(`${image.file.name} 为 ${size.width}×${size.height}px，短边 ${Math.min(size.width, size.height)}px；${modeHint}要求每张图片短边至少 ${minimumShortSide}px`);
        }
        return { id: image.id, ...size };
      }));
      setImages(current => current.map(image => {
        const size = dimensions.find(item => item.id === image.id);
        return size ? { ...image, width: size.width, height: size.height } : image;
      }));
      if (dimensionErrors.length) throw new Error(dimensionErrors.join('\n'));
    }

    return { normalizedPrompt, providerPrompt: compiledMentionPrompt.prompt, outputDir: savePath.trim(), durationValue, seedValue };
  };

  const handleSubmit = async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setFormError('');
    setFileError('');
    setIsSubmitting(true);
    let localTaskId = '';

    try {
      const validated = await validateSubmission();
      const imageSnapshot = [...images];
      const createdAt = new Date();
      localTaskId = makeId();
      const providerIdentity = await createHappyHorseProviderIdentity(endpoint, apiKey);
      const task: HappyHorseTask = {
        id: localTaskId,
        apiId: detectedMode.apiId,
        mode: detectedMode.mode,
        prompt: validated.normalizedPrompt,
        modelName,
        imageCount: imageSnapshot.length,
        duration: validated.durationValue,
        resolution,
        ratio: detectedMode.mode === 'i2v' ? undefined : ratio,
        watermark,
        seed: validated.seedValue,
        outputDir: validated.outputDir,
        status: imageSnapshot.length ? 'uploading' : 'queued',
        createdAtIso: createdAt.toISOString(),
        createdAtLabel: createdAt.toLocaleString(),
        providerIdentity: providerIdentity || undefined,
      };
      setTasks(current => {
        const next = [task, ...current].slice(0, 100);
        tasksRef.current = next;
        return next;
      });

      const uploaded: MaterialImage[] = [];
      for (const image of imageSnapshot) {
        uploaded.push(await uploadImage(image));
      }
      const request = buildHappyHorseRequest({
        prompt: validated.providerPrompt,
        modelName,
        duration: validated.durationValue,
        resolution,
        ratio,
        watermark,
        seed: validated.seedValue,
        imageUrls: uploaded.map(image => image.remoteUrl),
      });
      updateTask(localTaskId, { status: 'queued' });

      const submitted = await submitVideoGeneration({
        endpoint,
        apiKey,
        apiId: request.apiId,
        params: request.params,
        requestId: localTaskId,
      });
      if (!submitted.taskId.trim()) {
        throw new Error(readHappyHorseProviderError(submitted.raw) || '服务端未返回任务 ID，请检查接口配置与请求参数');
      }
      updateTask(localTaskId, { taskId: submitted.taskId.trim(), status: 'queued', error: '' });
      void pollTask(localTaskId, submitted.taskId.trim());
    } catch (error) {
      const message = messageFromError(error);
      setFormError(message);
      if (localTaskId) updateTask(localTaskId, { status: 'failed', error: message, providerTerminal: true });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const chooseSavePath = async () => {
    const selected = await openFolderDialog();
    if (selected) onSavePathChange(selected);
  };

  const openSaveFolder = (folderPath: string) => {
    if (folderPath.trim()) void openFolderInExplorer(folderPath.trim());
  };

  return (
    <div className="min-h-full min-w-0 space-y-3">
      <header className="flex flex-col gap-3 rounded-panel border-line border-border-line/15 bg-bg-input/30 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-black text-text-main">视频素材生成</h2>
            <span className="rounded-ui-pill border-line border-tertiary/25 bg-tertiary/10 px-2 py-1 text-ui-caption font-bold text-tertiary">HappyHorse 1.1</span>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2 sm:justify-end">
          <span className={`min-w-0 truncate text-ui-caption ${isConfigured ? 'text-green-300' : 'text-yellow-300'}`} title={modelName || '未配置模型'}>
            {isConfigured ? `已连接 · ${modelName}` : '连接配置未完成'}
          </span>
          <button type="button" onClick={onOpenModelSettings} className="min-h-ui-control-sm shrink-0 rounded-btn border-line border-tertiary/30 bg-tertiary/10 px-3 text-ui-label font-bold text-tertiary hover:bg-tertiary/20 focus-visible:outline-none focus-visible:shadow-ui-focus">
            模型设置
          </button>
        </div>
      </header>

      <div className="grid min-h-0 min-w-0 grid-cols-1 gap-3 2xl:grid-cols-[minmax(0,1fr)_minmax(340px,0.75fr)]">
        <main className="min-w-0 space-y-3">
          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4">
            <SectionHeading title="参考图片" description="支持 JPG / JPEG / PNG / WEBP / BMP，单张不超过 20MB，最多 9 张。" />
            <div
              onDragEnter={event => { event.preventDefault(); if (!isSubmitting) setIsDragging(true); }}
              onDragOver={event => event.preventDefault()}
              onDragLeave={event => { if (event.currentTarget === event.target) setIsDragging(false); }}
              onDrop={event => {
                event.preventDefault();
                setIsDragging(false);
                addFiles(Array.from(event.dataTransfer.files));
              }}
              aria-label="上传参考图片区域"
              className={`mt-3 rounded-btn border-line border-dashed p-4 transition-colors ${isDragging ? 'border-tertiary/60 bg-tertiary/10' : 'border-border-line/25 bg-bg-panel/35'}`}
            >
              <div className={`flex min-w-0 items-center gap-3 ${images.length ? '' : 'justify-center py-3'}`}>
                <label className={`flex min-h-ui-control-md shrink-0 cursor-pointer items-center rounded-btn border-line border-tertiary/35 bg-tertiary/15 px-4 py-2 text-ui-label font-bold text-tertiary hover:bg-tertiary/25 focus-within:shadow-ui-focus ${isSubmitting || images.length >= HAPPYHORSE_MAX_IMAGES ? 'pointer-events-none opacity-40' : ''}`}>
                  选择图片
                  <input
                    type="file"
                    multiple
                    accept=".jpg,.jpeg,.png,.webp,.bmp,image/jpeg,image/png,image/webp,image/bmp"
                    className="sr-only"
                    disabled={isSubmitting || images.length >= HAPPYHORSE_MAX_IMAGES}
                    onChange={event => {
                      addFiles(Array.from(event.currentTarget.files || []));
                      event.currentTarget.value = '';
                    }}
                  />
                </label>
                {images.length > 0 && (
                  <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 custom-scrollbar">
                  {images.map((image, index) => (
                    <div key={image.id} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-btn border-line border-border-line/20 bg-black/25">
                      <img src={image.previewUrl} alt={`参考图片 ${index + 1}`} className="h-full w-full object-cover" />
                      <span className="absolute left-1.5 top-1.5 rounded-ui-pill bg-black/70 px-1.5 py-0.5 text-ui-caption font-bold text-white/90">
                        {index + 1}
                      </span>
                      <button
                        type="button"
                        disabled={isSubmitting}
                        onClick={() => removeImage(image)}
                        aria-label={`移除图片 ${index + 1}`}
                        title={`移除图片 ${index + 1}`}
                        className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-base leading-none text-white/85 hover:bg-red-500/85 hover:text-white focus-visible:outline-none focus-visible:shadow-ui-focus disabled:opacity-35"
                      >
                        ×
                      </button>
                      <span className={`absolute inset-x-0 bottom-0 truncate bg-black/75 px-2 py-1 text-center text-ui-caption font-bold ${image.status === 'failed' ? 'text-red-300' : image.status === 'ready' ? 'text-green-300' : image.status === 'uploading' ? 'text-tertiary' : 'text-white/70'}`}>
                        {image.status === 'local' ? '待上传' : image.status === 'uploading' ? '上传中…' : image.status === 'ready' ? '已就绪' : '上传失败'}
                      </span>
                    </div>
                  ))}
                  </div>
                )}
              </div>
            </div>
            {fileError && <div role="alert" className="mt-2 whitespace-pre-line rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-ui-caption leading-5 text-red-300">{fileError}</div>}
          </section>

          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <SectionHeading title="生成参数" />
              <div className="rounded-ui-pill border-line border-secondary/30 bg-secondary/10 px-3 py-1.5 text-ui-caption font-bold text-secondary">
                自动 · {detectedMode.label} · API {detectedMode.apiId}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
              <FieldLabel label="时长" hint="3–15 秒">
                <input id="happyhorse-duration" type="number" min={3} max={15} step={1} value={duration} disabled={isSubmitting} onChange={event => setDuration(event.target.value)} className="min-h-ui-control-md w-full rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 text-ui-body text-text-main outline-none focus:border-tertiary/50 disabled:cursor-not-allowed disabled:opacity-45" />
              </FieldLabel>
              <FieldLabel label="分辨率">
                <select value={resolution} disabled={isSubmitting} onChange={event => setResolution(event.target.value as '720P' | '1080P')} className="min-h-ui-control-md w-full rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 text-ui-body text-text-main outline-none focus:border-tertiary/50 disabled:cursor-not-allowed disabled:opacity-45">
                  <option value="720P">720P</option>
                  <option value="1080P">1080P</option>
                </select>
              </FieldLabel>
              <FieldLabel label="画面比例" hint={detectedMode.mode === 'i2v' ? '接口不发送比例' : 'HappyHorse 1.1'}>
                <select disabled={isSubmitting || detectedMode.mode === 'i2v'} value={detectedMode.mode === 'i2v' ? 'source' : ratio} onChange={event => setRatio(event.target.value as HappyHorseRatio)} className="min-h-ui-control-md w-full rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 text-ui-body text-text-main outline-none focus:border-tertiary/50 disabled:cursor-not-allowed disabled:opacity-45">
                  {detectedMode.mode === 'i2v'
                    ? <option value="source">跟随输入图</option>
                    : supportedRatios.map(value => <option key={value} value={value}>{value}</option>)}
                </select>
              </FieldLabel>
              <FieldLabel label="随机种子" hint={seed.trim() ? '已固定' : '默认随机'}>
                <input type="number" step={1} value={seed} disabled={isSubmitting} onChange={event => setSeed(event.target.value)} placeholder="随机" aria-label="随机种子，留空则随机" className="min-h-ui-control-md w-full rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 text-ui-body text-text-main outline-none placeholder:text-text-main/35 focus:border-tertiary/50 disabled:cursor-not-allowed disabled:opacity-45" />
              </FieldLabel>
              <div className="grid min-w-0 gap-1.5">
                <span className="flex items-center justify-between gap-2 text-ui-label font-bold text-text-main/55">
                  <span>视频水印</span>
                  <span className="text-ui-caption font-normal text-text-main/30">{watermark ? '开启' : '关闭'}</span>
                </span>
                <button type="button" role="switch" aria-checked={watermark} disabled={isSubmitting} onClick={() => setWatermark(value => !value)} className="flex min-h-ui-control-md w-full items-center justify-between gap-2 rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 text-left text-ui-caption text-text-main/45 focus-visible:outline-none focus-visible:shadow-ui-focus disabled:cursor-not-allowed disabled:opacity-45">
                  <span className="truncate">优先水印版</span>
                  <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${watermark ? 'bg-tertiary' : 'bg-border-line/35'}`} aria-hidden="true">
                    <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${watermark ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
                  </span>
                </button>
              </div>
            </div>
          </section>

          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4">
            <div className="flex items-end justify-between gap-3">
              <SectionHeading title="提示词" />
              <span className={`shrink-0 text-ui-caption font-mono ${prompt.length >= 2400 ? 'text-yellow-300' : 'text-text-main/35'}`}>{prompt.length}/2500</span>
            </div>
            <label htmlFor="happyhorse-prompt" className="sr-only">HappyHorse 视频提示词</label>
            <div className="mt-3">
              <textarea
                ref={promptInputRef}
                id="happyhorse-prompt"
                value={prompt}
                maxLength={2500}
                aria-autocomplete="list"
                aria-controls={mentionQuery ? 'happyhorse-image-mention-list' : undefined}
                aria-expanded={mentionQuery !== null}
                onChange={event => {
                  const value = event.currentTarget.value;
                  const cursor = event.currentTarget.selectionStart ?? value.length;
                  setPrompt(value);
                  setMentionQuery(detectHappyHorseMentionQuery(value, cursor));
                  setMentionActiveIndex(0);
                  setFormError('');
                }}
                onClick={event => {
                  const cursor = event.currentTarget.selectionStart ?? prompt.length;
                  setMentionQuery(detectHappyHorseMentionQuery(prompt, cursor));
                  setMentionActiveIndex(0);
                }}
                onKeyDown={event => {
                  if (!mentionQuery) return;
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setMentionQuery(null);
                    return;
                  }
                  if (!mentionCandidates.length) return;
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    setMentionActiveIndex(current => (current + 1) % mentionCandidates.length);
                  } else if (event.key === 'ArrowUp') {
                    event.preventDefault();
                    setMentionActiveIndex(current => (current - 1 + mentionCandidates.length) % mentionCandidates.length);
                  } else if (event.key === 'Enter') {
                    event.preventDefault();
                    insertImageMention(mentionCandidates[Math.min(mentionActiveIndex, mentionCandidates.length - 1)].image.id);
                  }
                }}
                placeholder={images.length ? '例如：@图片1 保持主体外观，结合 @图片2 的场景，镜头缓慢推进……' : '例如：清晨的海岸公路，一辆银色跑车沿弯道前进，低机位跟拍……'}
                className="min-h-36 w-full resize-y rounded-btn border-line border-border-line/20 bg-bg-panel/65 p-3 text-ui-body leading-6 text-text-main outline-none placeholder:text-text-main/25 focus:border-tertiary/50 custom-scrollbar"
              />
            </div>
            {formError && <div role="alert" className="mt-2 whitespace-pre-line rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-ui-caption leading-5 text-red-300">{formError}</div>}
            <button type="button" disabled={isSubmitting || !isConfigured || !prompt.trim()} onClick={() => void handleSubmit()} className="mt-3 min-h-ui-control-lg w-full rounded-btn border-line border-tertiary/45 bg-tertiary/20 px-4 text-ui-body font-black text-tertiary transition-colors hover:bg-tertiary/30 focus-visible:outline-none focus-visible:shadow-ui-focus disabled:cursor-not-allowed disabled:opacity-40">
              {isSubmitting ? (images.length ? '上传素材并提交中…' : '正在提交任务…') : `生成视频 · ${detectedMode.label}`}
            </button>
            {mentionQuery && (
              <div id="happyhorse-image-mention-list" role="listbox" aria-label="选择引用图片" className="mt-2 w-max max-w-full overflow-x-auto rounded-panel border-line border-tertiary/30 bg-bg-panel/70 p-1.5 custom-scrollbar">
                {mentionCandidates.length ? (
                  <div className="flex w-max gap-1">
                    {mentionCandidates.map((candidate, candidateIndex) => {
                      const active = candidateIndex === Math.min(mentionActiveIndex, mentionCandidates.length - 1);
                      return (
                        <button
                          key={candidate.image.id}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onMouseDown={event => event.preventDefault()}
                          onMouseEnter={() => setMentionActiveIndex(candidateIndex)}
                          onClick={() => insertImageMention(candidate.image.id)}
                          className={`flex h-11 w-28 shrink-0 items-center gap-2 rounded-btn border-line px-1.5 text-left focus-visible:outline-none focus-visible:shadow-ui-focus ${active ? 'border-tertiary/45 bg-tertiary/15' : 'border-transparent hover:bg-white/5'}`}
                        >
                          <img src={candidate.image.previewUrl} alt="" className="h-8 w-8 shrink-0 rounded-btn object-cover" />
                          <span className="min-w-0 truncate text-ui-label font-black text-tertiary">@图片{candidate.index + 1}</span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="w-56 px-3 py-3 text-center text-ui-caption text-text-main/40">没有匹配的图片</p>
                )}
              </div>
            )}
            {!isConfigured && <p className="mt-2 text-center text-ui-caption text-yellow-300">请先完成视频素材生成配置，任务会使用独立的端点、Key 与模型。</p>}
          </section>
        </main>

        <aside className="min-h-0 min-w-0 rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4 2xl:max-h-[calc(100vh-190px)] 2xl:overflow-y-auto custom-scrollbar">
          <div className="flex items-center justify-between gap-3">
            <SectionHeading title="任务与结果" description="非终态任务会在重启后继续查询。" />
            <span className="shrink-0 rounded-ui-pill bg-bg-panel/60 px-2 py-1 text-ui-caption text-text-main/45">{tasks.length}/100</span>
          </div>
          <div className="mt-3 flex min-w-0 items-center gap-2">
            <div className="flex min-h-ui-control-md min-w-0 flex-1 items-center gap-2 rounded-btn border-line border-border-line/20 bg-bg-panel/55 px-3" title={savePath || '尚未选择保存路径'}>
              <span className="shrink-0 text-ui-caption font-bold text-text-main/35">保存路径</span>
              <span className={`min-w-0 flex-1 truncate text-ui-caption ${savePath ? 'text-text-main/60' : 'text-yellow-300/80'}`}>
                {savePath || '请选择生成视频保存文件夹'}
              </span>
            </div>
            <button type="button" onClick={() => void chooseSavePath()} className="min-h-ui-control-md shrink-0 rounded-btn border-line border-tertiary/30 bg-tertiary/10 px-3 text-ui-caption font-bold text-tertiary hover:bg-tertiary/20 focus-visible:outline-none focus-visible:shadow-ui-focus">
              选择
            </button>
            {savePath && (
              <button type="button" onClick={() => openSaveFolder(savePath)} className="min-h-ui-control-md shrink-0 rounded-btn border-line border-border-line/20 bg-bg-panel/55 px-3 text-ui-caption font-bold text-text-main/55 hover:bg-bg-panel/80 focus-visible:outline-none focus-visible:shadow-ui-focus">
                打开
              </button>
            )}
          </div>
          <div className="mt-3 space-y-3">
            {tasks.length ? tasks.map(task => (
              <TaskCard
                key={task.id}
                task={task}
                currentSavePath={savePath}
                onSave={() => void saveTaskVideo(task, savePath)}
                onOpenFolder={openSaveFolder}
              />
            )) : (
              <div className="rounded-btn border-line border-dashed border-border-line/20 bg-bg-panel/30 px-4 py-12 text-center">
                <div className="text-2xl text-text-main/25" aria-hidden="true">▶</div>
                <p className="mt-2 text-ui-body font-bold text-text-main/55">暂无生成任务</p>
                <p className="mt-1 text-ui-caption leading-5 text-text-main/35">提交后可在这里查看任务状态、错误原因与视频结果。</p>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function SectionHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="min-w-0">
      <h3 className="text-ui-title-sm font-black text-text-main/80">{title}</h3>
      {description && <p className="mt-1 text-ui-caption leading-5 text-text-main/40">{description}</p>}
    </div>
  );
}

function FieldLabel({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="grid min-w-0 gap-1.5">
      <span className="flex items-center justify-between gap-2 text-ui-label font-bold text-text-main/55">
        <span>{label}</span>
        {hint && <span className="text-right text-ui-caption font-normal text-text-main/30">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function TaskCard({
  task,
  currentSavePath,
  onSave,
  onOpenFolder,
}: {
  task: HappyHorseTask;
  currentSavePath: string;
  onSave: () => void;
  onOpenFolder: (folderPath: string) => void;
}) {
  const statusClass = task.status === 'success'
    ? 'border-green-400/30 bg-green-400/10 text-green-300'
    : task.status === 'failed'
      ? 'border-red-400/30 bg-red-400/10 text-red-300'
      : task.status === 'retrying'
        ? 'border-yellow-400/30 bg-yellow-400/10 text-yellow-300'
        : 'border-tertiary/30 bg-tertiary/10 text-tertiary';

  return (
    <article className="min-w-0 rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span role="status" className={`rounded-ui-pill border-line px-2 py-1 text-ui-caption font-bold ${statusClass}`}>{statusLabels[task.status]}</span>
            <span className="text-ui-caption font-bold text-text-main/55">{modeLabels[task.mode]} · {task.apiId}</span>
          </div>
          <p className="mt-2 line-clamp-2 text-ui-body leading-5 text-text-main/65" title={task.prompt}>{task.prompt}</p>
        </div>
        <time dateTime={task.createdAtIso} className="shrink-0 text-ui-caption text-text-main/30">{task.createdAtLabel}</time>
      </div>

      {task.videoUrl && (
        <div className="mt-3 overflow-hidden rounded-btn border-line border-green-400/20 bg-black/35">
          <video src={task.videoUrl} controls preload="metadata" playsInline className="aspect-video w-full bg-black object-contain">
            当前环境无法播放该视频。
          </video>
          <a href={task.videoUrl} target="_blank" rel="noreferrer" className="block border-t-line border-white/10 px-3 py-2 text-ui-caption font-bold text-green-300 hover:bg-white/5">在新窗口打开视频</a>
        </div>
      )}

      {task.videoUrl && (
        <div className={`mt-3 rounded-btn border-line px-3 py-2 ${task.saveStatus === 'failed' ? 'border-yellow-400/20 bg-yellow-400/10' : task.localFilePath ? 'border-green-400/20 bg-green-400/10' : 'border-border-line/15 bg-bg-input/35'}`}>
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className={`truncate text-ui-caption font-bold ${task.saveStatus === 'failed' ? 'text-yellow-300' : task.localFilePath ? 'text-green-300' : 'text-text-main/55'}`} title={task.localFilePath || task.outputDir || currentSavePath || undefined}>
                {task.saveStatus === 'saving'
                  ? `正在保存到：${task.outputDir || currentSavePath}`
                  : task.localFilePath
                    ? `已保存：${task.localFilePath}`
                    : task.saveStatus === 'failed'
                      ? task.saveError || '自动保存失败，可重新保存'
                      : task.outputDir
                        ? `等待保存到：${task.outputDir}`
                        : '尚未保存到本地'}
              </p>
            </div>
            {task.localFilePath && task.outputDir ? (
              <button type="button" onClick={() => onOpenFolder(task.outputDir!)} className="min-h-ui-control-sm shrink-0 rounded-btn border-line border-green-400/25 bg-green-400/10 px-3 text-ui-caption font-bold text-green-300 hover:bg-green-400/20 focus-visible:outline-none focus-visible:shadow-ui-focus">
                打开文件夹
              </button>
            ) : (
              <button type="button" disabled={task.saveStatus === 'saving' || !currentSavePath.trim()} onClick={onSave} className="min-h-ui-control-sm shrink-0 rounded-btn border-line border-tertiary/30 bg-tertiary/10 px-3 text-ui-caption font-bold text-tertiary hover:bg-tertiary/20 focus-visible:outline-none focus-visible:shadow-ui-focus disabled:cursor-not-allowed disabled:opacity-40">
                {task.saveStatus === 'saving' ? '保存中…' : task.saveStatus === 'failed' ? '重新保存' : '保存到当前路径'}
              </button>
            )}
          </div>
        </div>
      )}

      {task.error && (
        <div className={`mt-3 whitespace-pre-line rounded-btn px-3 py-2 text-ui-caption leading-5 ${task.status === 'retrying' ? 'bg-yellow-400/10 text-yellow-300' : 'bg-red-400/10 text-red-300'}`}>
          {task.error}
        </div>
      )}

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-ui-caption">
        <div><dt className="inline text-text-main/30">模型：</dt><dd className="inline break-all text-text-main/55">{task.modelName}</dd></div>
        <div><dt className="inline text-text-main/30">素材：</dt><dd className="inline text-text-main/55">{task.imageCount} 张</dd></div>
        <div><dt className="inline text-text-main/30">参数：</dt><dd className="inline text-text-main/55">{task.duration}s · {task.resolution}{task.ratio ? ` · ${task.ratio}` : ''} · 种子 {task.seed ?? '随机'}</dd></div>
        <div><dt className="inline text-text-main/30">水印：</dt><dd className="inline text-text-main/55">{task.watermark ? '开启' : '关闭'}</dd></div>
      </dl>
      {task.taskId && <p className="mt-2 break-all text-ui-caption font-mono text-text-main/30">任务 ID：{task.taskId}</p>}
      {task.lastCheckedAt && <p className="mt-1 text-ui-caption text-text-main/25">最近查询：{task.lastCheckedAt}{task.providerStatus !== undefined ? ` · 状态 ${task.providerStatus}` : ''}</p>}
    </article>
  );
}
