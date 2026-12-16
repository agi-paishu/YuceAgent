import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ApiConfig } from '../../types';
import {
  checkVideoRelay,
  getSeedanceCloudGroup,
  listSeedanceCloudAssets,
  queryVideoGeneration,
  submitVideoGeneration,
  uploadVideoRelay,
} from './custom-video-api';

type MediaKind = 'image' | 'video' | 'audio';
type AssetRole = 'first' | 'tail' | 'reference';
type UploadStatus = 'local' | 'uploading' | 'ready' | 'failed';
type TaskStatus = 'uploading' | 'queued' | 'running' | 'retrying' | 'success' | 'failed';

type VideoAsset = {
  id: string;
  name: string;
  sourceName?: string;
  kind: MediaKind;
  role: AssetRole;
  previewUrl: string;
  remoteUrl: string;
  file?: File;
  uploadStatus: UploadStatus;
  uploadError?: string;
};

type LibraryAsset = {
  id: string;
  name: string;
  kind: MediaKind;
  groupId: string;
  groupName: string;
  url: string;
  previewUrl: string;
  createdAt: string;
  status: string;
};

type CloudGroup = {
  id: string;
  name: string;
  description: string;
  projectName: string;
};

type GenerationTask = {
  id: string;
  taskId?: string;
  mode: string;
  prompt: string;
  status: TaskStatus;
  createdAt: string;
  createdAtIso: string;
  lastCheckedAt?: string;
  videoUrl?: string;
  error?: string;
  providerTerminal?: boolean;
};

const ASPECT_RATIOS = ['自适应', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const GROUP_STORAGE_KEY = 'guang.custom-video.seedance-cloud-groups.v1';
const TASK_STORAGE_KEY = 'guang.custom-video.generation-tasks.v1';
const MAX_ASSETS = 12;
const MAX_TASK_HISTORY = 100;
const MAX_RELAY_FILE_BYTES = 50 * 1024 * 1024;

interface CustomVideoPanelProps {
  apiConfig: ApiConfig;
  videoModel: string;
  onOpenModelSettings: () => void;
}

const sleep = (milliseconds: number) => new Promise(resolve => window.setTimeout(resolve, milliseconds));

const getKind = (file: File): MediaKind => (
  file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image'
);

const kindLabel = (kind: MediaKind) => kind === 'image' ? '图片' : kind === 'video' ? '视频' : '音频';

const assetAliasPrefix = (kind: MediaKind) => kind === 'image' ? '图' : kind === 'video' ? '视频' : '音频';

const nextAssetAlias = (kind: MediaKind, current: VideoAsset[]) => {
  const prefix = assetAliasPrefix(kind);
  const maxIndex = current.reduce((maximum, asset) => {
    if (asset.kind !== kind) return maximum;
    const match = asset.name.match(new RegExp(`^${prefix}(\\d+)$`));
    return match ? Math.max(maximum, Number(match[1])) : maximum;
  }, 0);
  return `${prefix}${maxIndex + 1}`;
};

const readCloudGroupIds = (): string[] => {
  try {
    const value = JSON.parse(window.localStorage.getItem(GROUP_STORAGE_KEY) || '[]');
    return Array.isArray(value) ? value.filter(item => typeof item === 'string' && item.trim()) : [];
  } catch {
    return [];
  }
};

const readGenerationTasks = (): GenerationTask[] => {
  try {
    const value = JSON.parse(window.localStorage.getItem(TASK_STORAGE_KEY) || '[]');
    if (!Array.isArray(value)) return [];
    const validStatuses = new Set<TaskStatus>(['uploading', 'queued', 'running', 'retrying', 'success', 'failed']);
    return value
      .filter(item => item && typeof item === 'object')
      .map(item => {
        const task = item as Partial<GenerationTask>;
        if (!task.id || !task.mode || !task.prompt || !task.createdAt || !validStatuses.has(task.status as TaskStatus)) return null;
        const normalized: GenerationTask = {
          id: task.id,
          taskId: task.taskId,
          mode: task.mode,
          prompt: task.prompt,
          status: task.status as TaskStatus,
          createdAt: task.createdAt,
          createdAtIso: task.createdAtIso || new Date().toISOString(),
          lastCheckedAt: task.lastCheckedAt,
          videoUrl: task.videoUrl,
          error: task.error,
          providerTerminal: task.providerTerminal,
        };
        if (normalized.taskId && !normalized.videoUrl && !normalized.providerTerminal) {
          normalized.status = 'retrying';
          normalized.error = '软件已恢复该任务，将继续查询服务端状态';
        } else if (!normalized.taskId && ['uploading', 'queued', 'running', 'retrying'].includes(normalized.status)) {
          normalized.status = 'failed';
          normalized.error = '上次提交未完成且没有服务端任务 ID，无法自动恢复';
        }
        return normalized;
      })
      .filter((task): task is GenerationTask => Boolean(task))
      .slice(0, MAX_TASK_HISTORY);
  } catch {
    return [];
  }
};

const pollingDelay = (createdAtIso: string, consecutiveErrors: number) => {
  const elapsed = Math.max(0, Date.now() - Date.parse(createdAtIso));
  const ageDelay = elapsed < 60_000 ? 3_000 : elapsed < 10 * 60_000 ? 10_000 : elapsed < 60 * 60_000 ? 30_000 : 60_000;
  const errorDelay = Math.min(60_000, 3_000 * (2 ** Math.min(consecutiveErrors, 5)));
  return Math.max(ageDelay, errorDelay);
};

const responseValue = (value: unknown, path: string[]): unknown => {
  let current = value;
  for (const key of path) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
};

const taskResult = (raw: unknown) => {
  const status = String(
    responseValue(raw, ['result', 'status'])
      || responseValue(raw, ['data', 'status'])
      || responseValue(raw, ['status'])
      || '',
  ).toUpperCase();
  const videoUrl = String(
    responseValue(raw, ['result', 'videoUrl'])
      || responseValue(raw, ['data', 'videoUrl'])
      || responseValue(raw, ['videoUrl'])
      || '',
  );
  const error = String(
    responseValue(raw, ['result', 'errorMsg'])
      || responseValue(raw, ['error', 'message'])
      || responseValue(raw, ['message'])
      || '',
  );
  return { status, videoUrl, error };
};

export default function CustomVideoPanel({ apiConfig, videoModel, onOpenModelSettings }: CustomVideoPanelProps) {
  const [prompt, setPrompt] = useState('');
  const [duration, setDuration] = useState('5');
  const [resolution, setResolution] = useState('720p');
  const [aspectRatio, setAspectRatio] = useState('9:16');
  const [generateAudio, setGenerateAudio] = useState(true);
  const [enableTools, setEnableTools] = useState(false);
  const [assets, setAssets] = useState<VideoAsset[]>([]);
  const [groupIds, setGroupIds] = useState<string[]>(readCloudGroupIds);
  const [cloudGroups, setCloudGroups] = useState<CloudGroup[]>([]);
  const [library, setLibrary] = useState<LibraryAsset[]>([]);
  const [isLibraryOpen, setIsLibraryOpen] = useState(false);
  const [groupIdInput, setGroupIdInput] = useState('');
  const [isLoadingLibrary, setIsLoadingLibrary] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionStep, setMentionStep] = useState<'root' | 'categories' | 'assets'>('root');
  const [mentionCategory, setMentionCategory] = useState('');
  const [relayState, setRelayState] = useState<'idle' | 'checking' | 'ready' | 'failed'>('idle');
  const [relayMessage, setRelayMessage] = useState('');
  const [assetError, setAssetError] = useState('');
  const [tasks, setTasks] = useState<GenerationTask[]>(readGenerationTasks);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const objectUrlsRef = useRef<string[]>([]);
  const mountedRef = useRef(true);
  const tasksRef = useRef(tasks);
  const apiConfigRef = useRef(apiConfig);
  const pollingTaskIdsRef = useRef(new Set<string>());
  const submittingRef = useRef(false);

  const configuredModel = apiConfig.videoModel.split(',')[0]?.trim() || videoModel.trim() || '';
  const isVideoConfigured = Boolean(apiConfig.videoEndpoint.trim() && apiConfig.videoApiKey.trim() && configuredModel);
  const firstFrame = assets.find(asset => asset.role === 'first');
  const tailFrame = assets.find(asset => asset.role === 'tail');
  const detectedMode = assets.length === 0
    ? { apiId: '752', label: '文生视频' }
    : assets.every(asset => asset.kind === 'image' && (asset.role === 'first' || asset.role === 'tail')) && Boolean(firstFrame)
      ? { apiId: '753', label: tailFrame ? '首尾帧图生视频' : '图生视频' }
      : { apiId: '754', label: '多素材参考生视频' };
  const mentionAssets = useMemo(() => {
    if (mentionQuery === null) return [];
    const query = mentionQuery.toLowerCase();
    return assets.filter(asset => asset.name.toLowerCase().includes(query)).slice(0, 8);
  }, [assets, mentionQuery]);
  const cloudCategories = cloudGroups;
  const cloudMentionAssets = useMemo(() => {
    const query = (mentionQuery || '').toLowerCase();
    return library.filter(item => {
      const matchesCategory = item.groupId === mentionCategory;
      return matchesCategory && (!query || item.name.toLowerCase().includes(query));
    }).slice(0, 30);
  }, [library, mentionCategory, mentionQuery]);
  const canSubmit = Boolean(prompt.trim()) && isVideoConfigured && !isSubmitting;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    apiConfigRef.current = apiConfig;
  }, [apiConfig]);

  useEffect(() => {
    tasksRef.current = tasks;
    window.localStorage.setItem(TASK_STORAGE_KEY, JSON.stringify(tasks));
  }, [tasks]);

  useEffect(() => {
    window.localStorage.setItem(GROUP_STORAGE_KEY, JSON.stringify(groupIds));
  }, [groupIds]);

  const addFiles = (files: File[]) => {
    if (submittingRef.current) return;
    const available = Math.max(0, MAX_ASSETS - assets.length);
    const next: VideoAsset[] = [];
    const errors: string[] = [];
    files.forEach((file, index) => {
      if (file.size <= 0) {
        errors.push(`${file.name}：文件为空`);
        return;
      }
      if (file.size > MAX_RELAY_FILE_BYTES) {
        errors.push(`${file.name}：超过中转服务 50MB 上限`);
        return;
      }
      if (next.length >= available) {
        if (!errors.some(message => message.includes(`最多添加 ${MAX_ASSETS} 个素材`))) {
          errors.push(`最多添加 ${MAX_ASSETS} 个素材，请移除后再添加`);
        }
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(previewUrl);
      const kind = getKind(file);
      const shouldBeFirst = assets.length === 0 && next.length === 0 && kind === 'image';
      next.push({
        id: `${file.name}-${file.lastModified}-${Date.now()}-${index}`,
        name: nextAssetAlias(kind, [...assets, ...next]),
        sourceName: file.name.replace(/\.[^.]+$/, '').slice(0, 64),
        kind,
        role: shouldBeFirst ? 'first' : 'reference',
        previewUrl,
        remoteUrl: '',
        file,
        uploadStatus: 'local',
      });
    });
    setAssetError(errors.join('\n'));
    setAssets(current => [...current, ...next]);
  };

  const updateAsset = (id: string, patch: Partial<VideoAsset>) => {
    setAssets(current => current.map(asset => asset.id === id ? { ...asset, ...patch } : asset));
  };

  const setAssetRole = (id: string, role: AssetRole) => {
    setAssets(current => current.map(asset => {
      if (asset.id === id) return { ...asset, role };
      if ((role === 'first' || role === 'tail') && asset.role === role) return { ...asset, role: 'reference' };
      return asset;
    }));
  };

  const removeAsset = (asset: VideoAsset) => {
    if (asset.file && asset.previewUrl) {
      URL.revokeObjectURL(asset.previewUrl);
      objectUrlsRef.current = objectUrlsRef.current.filter(url => url !== asset.previewUrl);
    }
    setAssets(current => current.filter(item => item.id !== asset.id));
  };

  const runRelayCheck = async () => {
    setRelayState('checking');
    setRelayMessage('正在检测图片中转连接…');
    try {
      const result = await checkVideoRelay();
      setRelayState(result.available ? 'ready' : 'failed');
      setRelayMessage(result.message);
    } catch (error) {
      setRelayState('failed');
      setRelayMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const uploadAsset = async (asset: VideoAsset): Promise<VideoAsset> => {
    if (asset.remoteUrl) return asset;
    if (!asset.file) throw new Error(`${asset.name} 缺少本地文件`);
    if (asset.file.size > MAX_RELAY_FILE_BYTES) throw new Error(`${asset.name} 超过中转服务 50MB 上限`);
    updateAsset(asset.id, { uploadStatus: 'uploading', uploadError: '' });
    try {
      const result = await uploadVideoRelay(asset.file);
      const ready = { ...asset, remoteUrl: result.url, uploadStatus: 'ready' as const, uploadError: '' };
      updateAsset(asset.id, ready);
      return ready;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateAsset(asset.id, { uploadStatus: 'failed', uploadError: message });
      throw new Error(`${asset.name}：${message}`);
    }
  };

  const compilePrompt = (resolvedAssets: VideoAsset[]) => {
    let compiled = prompt.trim();
    const counters: Record<MediaKind, number> = { image: 0, video: 0, audio: 0 };
    const labels = new Map<string, string>();
    resolvedAssets.forEach(asset => {
      counters[asset.kind] += 1;
      labels.set(asset.id, `${kindLabel(asset.kind)}${counters[asset.kind]}`);
    });
    [...resolvedAssets]
      .sort((left, right) => right.name.length - left.name.length)
      .forEach(asset => {
        compiled = compiled.replaceAll(`@${asset.name}`, labels.get(asset.id) || asset.name);
      });
    return compiled;
  };

  const buildRequest = (resolvedAssets: VideoAsset[]) => {
    const base = {
      prompt: compilePrompt(resolvedAssets),
      model_name: configuredModel,
      duration,
      mode: resolution,
      aspect_ratio: aspectRatio === '自适应' ? 'adaptive' : aspectRatio,
      generate_audio: generateAudio,
      tools: enableTools,
    };
    if (detectedMode.apiId === '753') {
      const first = resolvedAssets.find(asset => asset.role === 'first');
      const tail = resolvedAssets.find(asset => asset.role === 'tail');
      return {
        apiId: detectedMode.apiId,
        params: { ...base, image: first?.remoteUrl || '', image_tail: tail?.remoteUrl || '' },
      };
    }
    if (detectedMode.apiId === '754') {
      return {
        apiId: detectedMode.apiId,
        params: {
          ...base,
          multi_model_url: resolvedAssets.map(asset => ({ type: asset.kind, url: asset.remoteUrl })),
        },
      };
    }
    return { apiId: detectedMode.apiId, params: base };
  };

  const updateTask = useCallback((id: string, patch: Partial<GenerationTask>) => {
    setTasks(current => {
      const next = current.map(task => task.id === id ? { ...task, ...patch } : task);
      tasksRef.current = next;
      return next;
    });
  }, []);

  const pollTask = useCallback(async (localTaskId: string, providerTaskId: string) => {
    if (pollingTaskIdsRef.current.has(localTaskId)) return;
    pollingTaskIdsRef.current.add(localTaskId);
    let consecutiveErrors = 0;
    try {
      while (mountedRef.current) {
        const currentTask = tasksRef.current.find(task => task.id === localTaskId);
        if (!currentTask || currentTask.videoUrl || currentTask.providerTerminal) return;
        await sleep(pollingDelay(currentTask.createdAtIso, consecutiveErrors));
        if (!mountedRef.current) return;
        try {
          const currentConfig = apiConfigRef.current;
          const raw = await queryVideoGeneration({
            endpoint: currentConfig.videoEndpoint,
            apiKey: currentConfig.videoApiKey,
            taskId: providerTaskId,
          });
          const result = taskResult(raw);
          const lastCheckedAt = new Date().toLocaleTimeString();
          consecutiveErrors = 0;
          if (['SUCCESS', 'SUCCEEDED', 'COMPLETED'].includes(result.status)) {
            if (result.videoUrl) {
              updateTask(localTaskId, { status: 'success', videoUrl: result.videoUrl, error: '', lastCheckedAt, providerTerminal: true });
              return;
            }
            updateTask(localTaskId, { status: 'retrying', error: '服务端已返回成功，但暂未返回视频地址，将继续查询', lastCheckedAt });
            continue;
          }
          if (['FAILED', 'FAIL', 'ERROR', 'CANCELED', 'CANCELLED'].includes(result.status)) {
            updateTask(localTaskId, {
              status: 'failed',
              error: result.error || `视频任务状态：${result.status}`,
              lastCheckedAt,
              providerTerminal: true,
            });
            return;
          }
          updateTask(localTaskId, { status: 'running', error: '', lastCheckedAt });
        } catch (error) {
          consecutiveErrors += 1;
          updateTask(localTaskId, {
            status: 'retrying',
            error: `查询暂时失败，将自动重试：${error instanceof Error ? error.message : String(error)}`,
            lastCheckedAt: new Date().toLocaleTimeString(),
          });
        }
      }
    } finally {
      pollingTaskIdsRef.current.delete(localTaskId);
    }
  }, [updateTask]);

  useEffect(() => {
    if (!isVideoConfigured) return;
    tasksRef.current
      .filter(task => task.taskId && !task.videoUrl && !task.providerTerminal)
      .forEach(task => void pollTask(task.id, task.taskId as string));
  }, [isVideoConfigured, apiConfig.videoEndpoint, apiConfig.videoApiKey, pollTask]);

  const createTask = async () => {
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    const localTaskId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `video-${crypto.randomUUID()}`
      : `video-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const pendingTask: GenerationTask = {
      id: localTaskId,
      mode: detectedMode.label,
      prompt: prompt.trim(),
      status: assets.some(asset => !asset.remoteUrl) ? 'uploading' : 'queued',
      createdAt: new Date().toLocaleTimeString(),
      createdAtIso: new Date().toISOString(),
    };
    setTasks(current => {
      const next = [pendingTask, ...current].slice(0, MAX_TASK_HISTORY);
      tasksRef.current = next;
      return next;
    });
    setIsSubmitting(true);
    try {
      const normalizedNames = assets.map(asset => asset.name.trim().toLowerCase());
      if (normalizedNames.some((name, index) => !name || normalizedNames.indexOf(name) !== index)) {
        throw new Error('素材名称不能为空或重复，请先修改素材名称再使用 @ 引用');
      }
      const resolvedAssets: VideoAsset[] = [];
      for (const asset of assets) {
        resolvedAssets.push(await uploadAsset(asset));
      }
      updateTask(localTaskId, { status: 'queued' });
      const request = buildRequest(resolvedAssets);
      const response = await submitVideoGeneration({
        endpoint: apiConfig.videoEndpoint,
        apiKey: apiConfig.videoApiKey,
        apiId: request.apiId,
        params: request.params,
        requestId: localTaskId,
      });
      updateTask(localTaskId, { taskId: response.taskId, status: 'running' });
      void pollTask(localTaskId, response.taskId);
    } catch (error) {
      updateTask(localTaskId, {
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const insertMention = (asset: VideoAsset) => {
    const token = `@${asset.name}`;
    setPrompt(current => mentionQuery === null
      ? `${current}${current && !current.endsWith(' ') ? ' ' : ''}${token} `
      : `${current.replace(/@[^@\s]*$/, '')}${token} `);
    setMentionQuery(null);
  };

  const selectCloudMention = (item: LibraryAsset) => {
    const selected = assets.find(asset => asset.remoteUrl === item.url) || addLibraryAsset(item);
    if (selected) insertMention(selected);
  };

  const addLibraryAsset = (item: LibraryAsset): VideoAsset | null => {
    if (assets.some(asset => asset.remoteUrl === item.url) || assets.length >= MAX_ASSETS) return null;
    const selected: VideoAsset = {
      id: `library-${item.id}-${Date.now()}`,
      name: nextAssetAlias(item.kind, assets),
      sourceName: item.name,
      kind: item.kind,
      role: assets.length === 0 && item.kind === 'image' ? 'first' : 'reference',
      previewUrl: item.previewUrl,
      remoteUrl: item.url,
      uploadStatus: 'ready',
    };
    setAssets(current => current.some(asset => asset.remoteUrl === item.url) || current.length >= MAX_ASSETS ? current : [...current, selected]);
    return selected;
  };

  const refreshCloudLibrary = async (ids = groupIds) => {
    if (!isVideoConfigured) {
      setLibraryError('请先在视频模型配置中设置 API 端点、Key 和模型名称');
      return;
    }
    const uniqueIds = Array.from(new Set(ids.map(id => id.trim()).filter(Boolean)));
    setIsLoadingLibrary(true);
    setLibraryError('');
    try {
      const nextGroups: CloudGroup[] = [];
      const nextAssets: LibraryAsset[] = [];
      for (const groupId of uniqueIds) {
        const group = await getSeedanceCloudGroup({
          endpoint: apiConfig.videoEndpoint,
          apiKey: apiConfig.videoApiKey,
          groupId,
          projectName: 'default',
        });
        nextGroups.push({
          id: group.id || groupId,
          name: group.name || '未命名分类',
          description: group.description,
          projectName: group.projectName || 'default',
        });
        let pageToken = '';
        const seenTokens = new Set<string>();
        do {
          const page = await listSeedanceCloudAssets({
            endpoint: apiConfig.videoEndpoint,
            apiKey: apiConfig.videoApiKey,
            groupId,
            projectName: group.projectName || 'default',
            pageSize: 100,
            pageToken: pageToken || undefined,
          });
          page.items
            .filter(item => item.id && item.url && item.status.toLowerCase() === 'success')
            .forEach(item => {
              const normalizedType = item.assetType.toLowerCase();
              const kind: MediaKind = normalizedType === 'video' ? 'video' : normalizedType === 'audio' ? 'audio' : 'image';
              nextAssets.push({
                id: item.id,
                name: item.name || '未命名素材',
                kind,
                groupId: group.id || groupId,
                groupName: group.name || '未命名分类',
                url: item.url,
                previewUrl: item.url,
                createdAt: item.createdTime,
                status: item.status,
              });
            });
          if (!page.nextPageToken || seenTokens.has(page.nextPageToken)) break;
          seenTokens.add(page.nextPageToken);
          pageToken = page.nextPageToken;
        } while (seenTokens.size < 100);
      }
      setGroupIds(uniqueIds);
      setCloudGroups(nextGroups);
      setLibrary(nextAssets);
      if (!mentionCategory && nextGroups[0]) setMentionCategory(nextGroups[0].id);
    } catch (error) {
      setLibraryError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsLoadingLibrary(false);
    }
  };

  const addCloudGroup = async () => {
    const groupId = groupIdInput.trim();
    if (!groupId) return;
    const nextIds = Array.from(new Set([...groupIds, groupId]));
    setGroupIdInput('');
    await refreshCloudLibrary(nextIds);
  };

  const removeCloudGroup = (groupId: string) => {
    setGroupIds(current => current.filter(id => id !== groupId));
    setCloudGroups(current => current.filter(group => group.id !== groupId));
    setLibrary(current => current.filter(item => item.groupId !== groupId));
    if (mentionCategory === groupId) setMentionCategory('');
  };

  const openCloudLibrary = () => {
    setIsLibraryOpen(true);
    if (groupIds.length) void refreshCloudLibrary();
  };

  return (
    <div className="min-h-full flex flex-col gap-3">
      <section className="rounded-panel border-line border-tertiary/25 bg-tertiary/5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-8 w-8 items-center justify-center rounded-full border border-tertiary/30 bg-tertiary/15 text-sm">✦</span>
            <div>
              <div className="flex items-center gap-2"><span className="text-xs font-black text-text-main/85">智能生成</span><span className="rounded-full bg-tertiary/15 px-2 py-0.5 text-[9px] font-bold text-tertiary">{detectedMode.label}</span></div>
              <p className="mt-1 text-[9px] text-text-main/35">按素材自动选择文生、图生或参考生接口；无需手动切换模式。</p>
            </div>
          </div>
          <button type="button" onClick={onOpenModelSettings} className={`flex max-w-full items-center gap-2 rounded-btn border-line px-2.5 py-1.5 text-[10px] ${isVideoConfigured ? 'border-border-line/15 bg-bg-panel/45 text-text-main/55' : 'border-yellow-400/30 bg-yellow-400/10 text-yellow-300'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${isVideoConfigured ? 'bg-green-400' : 'bg-yellow-300'}`} />
            <span className="truncate">{configuredModel || '视频模型未设置'}</span><span className="font-bold">设置</span>
          </button>
        </div>
      </section>

      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-black tracking-widest text-text-main/80">生成参数</span>
          <button type="button" disabled={relayState === 'checking'} onClick={() => void runRelayCheck()} className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 px-2.5 py-1.5 text-xs text-text-main/55 hover:text-tertiary disabled:opacity-50">
            {relayState === 'checking' ? '检测中转中…' : '检测图片中转'}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
          <SelectField label="时长" value={duration} onChange={setDuration} options={Array.from({ length: 9 }, (_, index) => `${index + 4} 秒`)} values={Array.from({ length: 9 }, (_, index) => String(index + 4))} />
          <SelectField label="清晰度" value={resolution} onChange={setResolution} options={['720p 标准', '480p 快速']} values={['720p', '480p']} />
          <SelectField label="画面比例" value={aspectRatio} onChange={setAspectRatio} options={ASPECT_RATIOS} values={ASPECT_RATIOS} />
          <ToggleField label="生成声音" desc="环境声与对白" checked={generateAudio} onChange={setGenerateAudio} />
          <ToggleField label="联网搜索" desc="允许 Seedance 在生成时使用联网信息" checked={enableTools} onChange={setEnableTools} />
        </div>
        {relayMessage && <div className={`mt-2 text-[10px] ${relayState === 'failed' ? 'text-red-300' : 'text-green-300'}`}>{relayMessage}</div>}
      </section>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 flex flex-col gap-3">
          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <SectionTitle title="参考素材" desc="首张图片默认作为首帧；可调整用途，最多添加 12 个素材。" />
              <button type="button" onClick={openCloudLibrary} className="rounded-btn border-line border-tertiary/25 bg-tertiary/10 px-2.5 py-1.5 text-[10px] font-bold text-tertiary">从素材库选择</button>
            </div>
            <label className="mt-2.5 flex min-h-20 cursor-pointer items-center justify-center gap-3 rounded-btn border-line border-dashed border-tertiary/30 bg-tertiary/5 px-4 text-center hover:bg-tertiary/10">
              <span className="text-xl text-tertiary">＋</span><span><span className="block text-xs font-bold text-text-main/70">添加本地素材</span><span className="mt-0.5 block text-[9px] text-text-main/35">图片 / 视频 / 音频，单个不超过 50MB，创建任务时自动上传并验证 URL</span></span>
              <input type="file" multiple accept="image/*,video/*,audio/*" className="hidden" onChange={event => { addFiles(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} />
            </label>
            {assetError && <div role="alert" className="mt-2 whitespace-pre-line rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-[10px] leading-5 text-red-300">{assetError}</div>}
            {assets.length > 0 && <div className="mt-2.5 grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {assets.map(asset => <AssetCard key={asset.id} asset={asset} onRoleChange={role => setAssetRole(asset.id, role)} onRemove={() => removeAsset(asset)} onRetry={() => void uploadAsset(asset)} />)}
            </div>}
          </section>

          <section className="relative rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3 flex-1">
            <SectionTitle title="画面描述与素材指令" desc="输入 @ 可引用已选择素材；提交时自动转换成图片1、视频1、音频1。" />
            {assets.length > 0 && <SelectedPreviewTray assets={assets} onMention={insertMention} onRemove={removeAsset} />}
            <textarea value={prompt} onChange={event => { const value = event.target.value; setPrompt(value); const match = value.match(/@([^@\s]*)$/); if (match && mentionQuery === null) setMentionStep('root'); setMentionQuery(match ? match[1] : null); }} className="mt-2.5 h-40 2xl:h-48 w-full resize-none rounded-btn border-line border-border-line/20 bg-bg-panel/60 p-3 text-xs leading-6 text-text-main/80 outline-none focus:border-tertiary/50 custom-scrollbar" placeholder="例如：@图1 保持人物脸部一致，穿着 @图2 的服装，在城市街道向镜头走来……" />
            {mentionQuery !== null && <MentionPicker step={mentionStep} currentAssets={mentionAssets} categories={cloudCategories} cloudAssets={cloudMentionAssets} selectedUrls={new Set(assets.map(asset => asset.remoteUrl))} isLoading={isLoadingLibrary} onStepChange={step => { setMentionStep(step); if (step !== 'root') setMentionQuery(''); if (step === 'categories' && groupIds.length) void refreshCloudLibrary(); }} onCategoryChange={category => { setMentionCategory(category); setMentionQuery(''); setMentionStep('assets'); }} onSelectCurrent={insertMention} onSelectCloud={selectCloudMention} onOpenLibrary={() => { setMentionQuery(null); openCloudLibrary(); }} />}
            <div className="mt-2 flex items-center justify-between gap-3 text-[9px] text-text-main/35"><span>{assets.length ? `已选择 ${assets.length} 个素材，可在提示词中使用 @` : '不添加素材时自动使用文生视频'}</span><span className="font-mono">{prompt.length} 字</span></div>
          </section>
        </div>

        <aside className="min-w-0 flex flex-col gap-3">
          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3 flex-1 min-h-44">
            <SectionTitle title="任务中心" desc="任务保存在本机；未完成任务会持续轮询，重启软件后自动恢复。" />
            <div className="mt-3 grid gap-2">
              {tasks.length ? tasks.map(task => <TaskCard key={task.id} task={task} />) : <div className="rounded-btn border-line border-dashed border-border-line/20 px-3 py-7 text-center text-[10px] leading-5 text-text-main/35">暂无任务<br />填写提示词后创建任务</div>}
            </div>
          </section>
          <button type="button" disabled={!canSubmit} onClick={() => void createTask()} className="w-full rounded-btn border-line border-tertiary/40 bg-tertiary px-4 py-3 text-xs font-black tracking-widest text-white shadow-btn enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35">
            {isSubmitting ? '正在处理素材与任务…' : isVideoConfigured ? `创建${detectedMode.label}任务` : '请先设置视频模型'}
          </button>
        </aside>
      </div>

      {isLibraryOpen && <LibraryModal library={library} groups={cloudGroups} selectedUrls={new Set(assets.map(asset => asset.remoteUrl))} groupIdInput={groupIdInput} isLoading={isLoadingLibrary} error={libraryError} onGroupIdChange={setGroupIdInput} onAddGroup={() => void addCloudGroup()} onRefresh={() => void refreshCloudLibrary()} onSelect={addLibraryAsset} onRemoveGroup={removeCloudGroup} onClose={() => setIsLibraryOpen(false)} />}
    </div>
  );
}

function SectionTitle({ title, desc }: { title: string; desc: string }) {
  return <div><h4 className="text-xs font-black tracking-widest text-text-main/80">{title}</h4><p className="mt-1 text-[10px] leading-4 text-text-main/35">{desc}</p></div>;
}

function SelectedPreviewTray({ assets, onMention, onRemove }: { assets: VideoAsset[]; onMention: (asset: VideoAsset) => void; onRemove: (asset: VideoAsset) => void }) {
  return <div className="mt-2.5 rounded-btn border-line border-border-line/15 bg-bg-panel/35 p-2">
    <div className="mb-2 flex items-center justify-between gap-2"><span className="text-[9px] font-bold tracking-widest text-text-main/45">当前引用素材</span><span className="text-[8px] text-text-main/30">点击编号插入提示词</span></div>
    <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">{assets.map(asset => <div key={asset.id} className="w-20 shrink-0 rounded-btn border-line border-border-line/15 bg-bg-input/45 p-1.5">
      <div className="relative aspect-square overflow-hidden rounded bg-black/25">{asset.kind === 'image' && asset.previewUrl ? <img src={asset.previewUrl} alt={asset.name} className="h-full w-full object-cover" /> : asset.kind === 'video' && asset.previewUrl ? <video src={asset.previewUrl} muted className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-tertiary">{asset.kind === 'audio' ? '♫' : 'asset'}</div>}<button type="button" onClick={() => onRemove(asset)} className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[8px] text-white">×</button></div>
      <button type="button" onClick={() => onMention(asset)} title={asset.sourceName} className="mt-1 w-full truncate text-center text-[9px] font-black text-tertiary">@{asset.name}</button>
    </div>)}</div>
  </div>;
}

function MentionPicker({ step, currentAssets, categories, cloudAssets, selectedUrls, isLoading, onStepChange, onCategoryChange, onSelectCurrent, onSelectCloud, onOpenLibrary }: { step: 'root' | 'categories' | 'assets'; currentAssets: VideoAsset[]; categories: CloudGroup[]; cloudAssets: LibraryAsset[]; selectedUrls: Set<string>; isLoading: boolean; onStepChange: (step: 'root' | 'categories' | 'assets') => void; onCategoryChange: (category: string) => void; onSelectCurrent: (asset: VideoAsset) => void; onSelectCloud: (asset: LibraryAsset) => void; onOpenLibrary: () => void }) {
  return <div className="mt-1.5 max-h-56 overflow-y-auto rounded-btn border-line border-tertiary/25 bg-bg-panel p-1.5 shadow-panel custom-scrollbar">
    {step === 'root' && <>
      <button type="button" onClick={() => onStepChange('categories')} className="flex w-full items-center justify-between rounded-btn border border-tertiary/15 bg-tertiary/5 px-3 py-2.5 text-left hover:bg-tertiary/10"><span><span className="block text-[10px] font-black text-tertiary">Seedance 云端素材</span><span className="mt-0.5 block text-[8px] text-text-main/30">从云端读取分类及可用素材</span></span><span className="text-tertiary">›</span></button>
      {currentAssets.length > 0 && <div className="mt-1.5"><div className="px-2 py-1 text-[8px] font-bold tracking-widest text-text-main/30">当前已选</div>{currentAssets.map(asset => <button key={asset.id} type="button" onClick={() => onSelectCurrent(asset)} className="flex w-full items-center justify-between rounded-btn px-2.5 py-2 text-left hover:bg-tertiary/10"><span className="text-[10px] font-bold text-text-main/70">@{asset.name}</span><span className="text-[8px] text-text-main/30">{asset.sourceName || kindLabel(asset.kind)}</span></button>)}</div>}
    </>}
    {step === 'categories' && <><button type="button" onClick={() => onStepChange('root')} className="mb-1.5 px-2 py-1 text-[9px] text-text-main/45 hover:text-tertiary">‹ 返回</button>{isLoading ? <div className="px-3 py-6 text-center text-[9px] text-text-main/35">正在从云端读取分类…</div> : categories.length ? <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">{categories.map(category => <button key={category.id} type="button" onClick={() => onCategoryChange(category.id)} title={category.description} className="flex items-center justify-between rounded-btn border-line border-border-line/15 bg-bg-input/40 px-2.5 py-2 text-[9px] font-bold text-text-main/60 hover:border-tertiary/25 hover:text-tertiary"><span className="truncate">{category.name}</span><span>›</span></button>)}</div> : <div className="px-3 py-6 text-center text-[9px] text-text-main/35">尚未接入素材组合<br /><button type="button" onClick={onOpenLibrary} className="mt-2 font-bold text-tertiary">打开素材库并添加组合 ID</button></div>}</>}
    {step === 'assets' && <><div className="mb-1.5 flex items-center justify-between"><button type="button" onClick={() => onStepChange('categories')} className="px-2 py-1 text-[9px] text-text-main/45 hover:text-tertiary">‹ 返回分类</button><button type="button" onClick={onOpenLibrary} className="px-2 py-1 text-[9px] font-bold text-tertiary">打开完整素材库</button></div>{cloudAssets.length ? <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">{cloudAssets.map(item => <button key={item.id} type="button" onClick={() => onSelectCloud(item)} className={`flex items-center gap-2 rounded-btn border-line p-1.5 text-left ${selectedUrls.has(item.url) ? 'border-green-400/30 bg-green-400/5' : 'border-border-line/15 bg-bg-input/40 hover:border-tertiary/25'}`}><div className="h-10 w-10 shrink-0 overflow-hidden rounded bg-black/25">{item.kind === 'image' && item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="h-full w-full object-cover" /> : item.kind === 'video' && item.previewUrl ? <video src={item.previewUrl} muted className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-[8px] text-tertiary">{kindLabel(item.kind)}</div>}</div><span className="min-w-0 flex-1"><span className="block truncate text-[9px] font-bold text-text-main/65">{item.name}</span><span className="mt-0.5 block truncate text-[8px] text-text-main/30">{item.groupName}</span></span><span className={`text-[9px] ${selectedUrls.has(item.url) ? 'text-green-300' : 'text-text-main/25'}`}>{selectedUrls.has(item.url) ? '✓' : '+'}</span></button>)}</div> : <div className="px-3 py-6 text-center text-[9px] text-text-main/35">该分类没有状态为 success 且带 URL 的素材</div>}</>}
  </div>;
}

function AssetCard({ asset, onRoleChange, onRemove, onRetry }: { asset: VideoAsset; onRoleChange: (role: AssetRole) => void; onRemove: () => void; onRetry: () => void }) {
  const status = asset.uploadStatus === 'uploading' ? '上传并验证中' : asset.uploadStatus === 'ready' ? 'URL 可用' : asset.uploadStatus === 'failed' ? '上传失败' : '等待上传';
  return <div className="flex min-w-0 items-center gap-2 rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2">
    <div className="h-16 w-16 shrink-0 overflow-hidden rounded-btn bg-black/25">{asset.kind === 'image' && asset.previewUrl ? <img src={asset.previewUrl} alt={asset.name} className="h-full w-full object-cover" /> : asset.kind === 'video' && asset.previewUrl ? <video src={asset.previewUrl} muted className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-lg text-tertiary">{asset.kind === 'audio' ? '♫' : asset.remoteUrl.startsWith('asset://') ? 'ID' : '◫'}</div>}</div>
    <div className="min-w-0 flex-1">
      <div className="flex items-center justify-between gap-2"><span className="text-xs font-black text-text-main/75">{asset.name}</span><button type="button" onClick={onRemove} className="text-[9px] text-red-300">移除</button></div>
      <select value={asset.role} disabled={asset.kind !== 'image'} onChange={event => onRoleChange(event.target.value as AssetRole)} className="mt-1.5 w-24 max-w-full rounded border border-border-line/15 bg-bg-input px-1.5 py-1 text-[9px] text-text-main/60 outline-none disabled:opacity-45"><option value="first">首帧</option><option value="tail">尾帧</option><option value="reference">普通参考</option></select>
      <div className={`mt-1 text-[8px] ${asset.uploadStatus === 'failed' ? 'text-red-300' : asset.uploadStatus === 'ready' ? 'text-green-300' : 'text-text-main/30'}`}>{status}{asset.uploadError ? `：${asset.uploadError}` : ''}{asset.uploadStatus === 'failed' && <button type="button" onClick={onRetry} className="ml-1 font-bold underline">重试</button>}</div>
    </div>
  </div>;
}

function TaskCard({ task }: { task: GenerationTask }) {
  const labels: Record<TaskStatus, string> = { uploading: '上传素材', queued: '已提交', running: '生成中', retrying: '查询重试中', success: '已完成', failed: '失败' };
  return <div className={`rounded-btn border-line p-3 ${task.status === 'failed' ? 'border-red-400/25 bg-red-400/5' : task.status === 'success' ? 'border-green-400/25 bg-green-400/5' : 'border-tertiary/20 bg-tertiary/5'}`}>
    <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold text-text-main/65">{labels[task.status]} · {task.mode}</span><span className="text-[8px] font-mono text-text-main/30">{task.createdAt}</span></div>
    <div className="mt-1.5 truncate text-[9px] text-text-main/40">{task.prompt}</div>
    {task.taskId && <div className="mt-1 break-all text-[8px] font-mono text-text-main/30">任务 ID：{task.taskId}</div>}
    {task.lastCheckedAt && <div className="mt-1 text-[8px] text-text-main/25">最近查询：{task.lastCheckedAt}</div>}
    {task.error && <div className={`mt-1.5 break-words text-[9px] ${task.status === 'retrying' ? 'text-yellow-300' : 'text-red-300'}`}>{task.error}</div>}
    {task.videoUrl && <a href={task.videoUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block text-[10px] font-bold text-green-300 underline">打开生成视频</a>}
  </div>;
}

function LibraryModal({ library, groups, selectedUrls, groupIdInput, isLoading, error, onGroupIdChange, onAddGroup, onRefresh, onSelect, onRemoveGroup, onClose }: { library: LibraryAsset[]; groups: CloudGroup[]; selectedUrls: Set<string>; groupIdInput: string; isLoading: boolean; error: string; onGroupIdChange: (value: string) => void; onAddGroup: () => void; onRefresh: () => void; onSelect: (asset: LibraryAsset) => VideoAsset | null; onRemoveGroup: (id: string) => void; onClose: () => void }) {
  const [category, setCategory] = useState('all');
  const [previewId, setPreviewId] = useState(library[0]?.id || '');
  const visible = category === 'all' ? library : library.filter(item => item.groupId === category);
  const preview = library.find(item => item.id === previewId) || library[0] || null;
  return <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm" onClick={onClose}><div className="h-full w-full max-w-5xl border-l-line border-tertiary/25 bg-bg-panel p-4 shadow-panel" onClick={event => event.stopPropagation()}>
    <div className="flex items-start justify-between gap-3"><SectionTitle title="Seedance 云端素材库" desc="分类名称由 GetAssetGroup 获取，分类内容由 ListAssets 分页实时读取。" /><div className="flex gap-2"><button type="button" disabled={isLoading} onClick={onRefresh} className="rounded-btn border-line border-border-line/15 px-3 py-1.5 text-[10px] text-tertiary disabled:opacity-35">{isLoading ? '同步中…' : '刷新云端'}</button><button type="button" onClick={onClose} className="rounded-btn border-line border-border-line/15 px-3 py-1.5 text-[10px] text-text-main/55">关闭</button></div></div>
    <div className="mt-3 rounded-panel border-line border-border-line/15 bg-bg-input/35 p-3"><div className="flex flex-wrap items-center gap-2"><span className="text-[10px] font-bold text-text-main/65">接入素材分类</span><input value={groupIdInput} onChange={event => onGroupIdChange(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') onAddGroup(); }} placeholder="输入组合 ID，例如 group-2026…" className="min-w-52 flex-1 rounded-btn border-line border-border-line/20 bg-bg-panel px-2.5 py-2 text-[10px] font-mono text-text-main outline-none" /><button type="button" disabled={isLoading || !groupIdInput.trim()} onClick={onAddGroup} className="rounded-btn bg-tertiary px-3 py-2 text-[10px] font-bold text-white disabled:opacity-35">{isLoading ? '读取中…' : '添加并读取'}</button></div><div className="mt-1.5 text-[9px] text-text-main/30">官方未提供“列出全部组合”接口，因此仅在本机保存组合 ID；分类名、素材状态和 URL 不缓存，每次打开或刷新都从云端获取。</div>{error && <div className="mt-2 text-[9px] text-red-300">{error}</div>}</div>
    <div className="mt-3 grid h-[calc(100vh-175px)] min-h-0 grid-cols-[150px_minmax(0,1fr)_230px] overflow-hidden rounded-panel border-line border-border-line/15">
      <nav className="overflow-y-auto border-r-line border-border-line/10 bg-bg-input/25 p-2 custom-scrollbar"><button type="button" onClick={() => setCategory('all')} className={`mb-1 w-full rounded-btn px-2.5 py-2 text-left text-[9px] font-bold ${category === 'all' ? 'bg-tertiary/15 text-tertiary' : 'text-text-main/45 hover:bg-bg-panel/50'}`}>全部素材 <span className="float-right text-[8px] opacity-50">{library.length}</span></button>{groups.map(group => <div key={group.id} className={`mb-1 rounded-btn ${category === group.id ? 'bg-tertiary/15' : 'hover:bg-bg-panel/50'}`}><button type="button" onClick={() => setCategory(group.id)} title={group.description} className={`w-full truncate px-2.5 pb-1 pt-2 text-left text-[9px] font-bold ${category === group.id ? 'text-tertiary' : 'text-text-main/45'}`}>{group.name}</button><div className="flex items-center justify-between px-2.5 pb-1.5"><span className="truncate text-[7px] font-mono text-text-main/25">{group.id}</span><button type="button" onClick={() => { onRemoveGroup(group.id); if (category === group.id) setCategory('all'); }} className="ml-1 text-[8px] text-red-300">移除</button></div></div>)}</nav>
      <div className="overflow-y-auto p-3 custom-scrollbar">{isLoading && !library.length ? <div className="py-16 text-center text-[10px] text-text-main/35">正在读取云端分类与素材…</div> : <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">{visible.map(item => <button key={`${item.groupId}-${item.id}`} type="button" onClick={() => setPreviewId(item.id)} className={`relative rounded-btn border-line p-2 text-left ${selectedUrls.has(item.url) ? 'border-green-400/35 bg-green-400/5' : 'border-border-line/15 bg-bg-input/30 hover:border-tertiary/25'}`}><div className="aspect-square overflow-hidden rounded-btn bg-black/25">{item.kind === 'image' && item.previewUrl ? <img src={item.previewUrl} alt={item.name} className="h-full w-full object-cover" /> : item.kind === 'video' && item.previewUrl ? <video src={item.previewUrl} muted className="h-full w-full object-cover" /> : <div className="flex h-full items-center justify-center text-sm text-tertiary">{kindLabel(item.kind)}</div>}</div><div className="mt-2 truncate text-[9px] font-bold text-text-main/65">{item.name}</div><div className="mt-0.5 truncate text-[8px] text-text-main/30">{item.groupName}</div>{selectedUrls.has(item.url) && <span className="absolute right-3 top-3 rounded-full bg-green-500 px-1.5 py-0.5 text-[8px] text-white">✓</span>}</button>)}{!visible.length && <div className="col-span-full py-12 text-center text-[9px] text-text-main/35">{groups.length ? '该分类没有状态为 success 且带 URL 的素材' : '请先输入素材组合 ID'}</div>}</div>}</div>
      <aside className="overflow-y-auto border-l-line border-border-line/10 bg-bg-input/20 p-3 custom-scrollbar">{preview ? <><div className="aspect-square overflow-hidden rounded-btn bg-black/25">{preview.kind === 'image' && preview.previewUrl ? <img src={preview.previewUrl} alt={preview.name} className="h-full w-full object-contain" /> : preview.kind === 'video' && preview.previewUrl ? <video src={preview.previewUrl} controls className="h-full w-full object-contain" /> : <div className="flex h-full items-center justify-center text-sm text-tertiary">{kindLabel(preview.kind)}</div>}</div><div className="mt-3 text-xs font-black text-text-main/70">{preview.name}</div><div className="mt-1 text-[9px] text-text-main/35">{preview.groupName} · {kindLabel(preview.kind)} · {preview.status}</div><div className="mt-2 break-all text-[8px] font-mono text-text-main/25">{preview.id}</div><button type="button" disabled={selectedUrls.has(preview.url)} onClick={() => onSelect(preview)} className="mt-3 w-full rounded-btn bg-tertiary px-3 py-2 text-[10px] font-bold text-white disabled:bg-green-500/20 disabled:text-green-300">{selectedUrls.has(preview.url) ? '已加入当前任务' : '加入当前任务'}</button></> : <div className="flex h-full items-center justify-center text-center text-[9px] text-text-main/35">选择素材后<br />在这里查看预览</div>}</aside>
    </div>
  </div></div>;
}

function SelectField({ label, value, onChange, options, values }: { label: string; value: string; onChange: (value: string) => void; options: string[]; values: string[] }) {
  return <label className="grid gap-1.5"><span className="text-xs font-bold tracking-widest text-text-main/45">{label}</span><select value={value} onChange={event => onChange(event.target.value)} className="w-full rounded-btn border-line border-border-line/20 bg-bg-panel/65 px-3 py-2.5 text-sm font-mono text-text-main/75 outline-none focus:border-tertiary/45">{options.map((option, index) => <option key={values[index]} value={values[index]}>{option}</option>)}</select></label>;
}

function ToggleField({ label, desc, checked, onChange }: { label: string; desc: string; checked: boolean; onChange: (value: boolean) => void }) {
  return <button type="button" onClick={() => onChange(!checked)} className="flex items-center justify-between gap-3 rounded-btn border-line border-border-line/15 bg-bg-panel/45 px-3 py-2.5 text-left"><span><span className="block text-xs font-bold text-text-main/70">{label}</span><span className="mt-0.5 block text-[10px] text-text-main/30">{desc}</span></span><span className={`relative h-5 w-9 rounded-full transition-colors ${checked ? 'bg-tertiary' : 'bg-border-line/30'}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-[18px]' : 'translate-x-0.5'}`} /></span></button>;
}
