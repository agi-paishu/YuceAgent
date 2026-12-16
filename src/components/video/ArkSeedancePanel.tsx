import { useCallback, useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';
import { openFolderDialog, openFolderInExplorer } from '../../utils/tauri-bridge';
import { ARK_SEEDANCE_CREDENTIALS_CHANGED_EVENT } from '../settings/ArkSeedanceSettingsSection';
import {
  clearArkSeedanceAigcGroup,
  createArkSeedanceAigcAsset,
  createArkSeedanceAigcGroup,
  deleteArkSeedanceAigcAsset,
  downloadGeneratedVideo,
  getArkSeedanceCredentialState,
  listArkSeedanceCloudCatalog,
  queryArkSeedanceTask,
  submitArkSeedanceTask,
  uploadVideoRelay,
  type ArkSeedanceCredentialState,
  type ArkSeedanceCloudAsset as ArkRemoteCloudAsset,
  type ArkSeedanceCloudGroup,
} from './custom-video-api';
import {
  ARK_TASK_STORAGE_KEY,
  arkPollingDelay,
  compileArkPrompt,
  parseArkTaskResponse,
  readArkTasks,
  type ArkGenerationTask,
} from './ark-seedance-task';

type ArkAssetKind = 'image' | 'video' | 'audio';
type ArkAssetSource = 'local' | 'cloud';
type UploadState = 'uploading' | 'ready' | 'failed';
type CloudMutationState = 'idle' | 'creating-group' | 'uploading-oss' | 'creating-asset' | 'deleting-asset' | 'clearing-group';

type ArkAsset = {
  id: string;
  kind: ArkAssetKind;
  source: ArkAssetSource;
  name: string;
  file?: File;
  previewUrl: string;
  remoteUrl: string;
  uploadState: UploadState;
  uploadError: string;
  deleteUrl?: string;
};

type ArkCloudAsset = {
  id: string;
  kind: ArkAssetKind;
  name: string;
  groupId?: string;
  groupType?: string;
  status?: string;
  previewUrl?: string;
  errorCode?: string;
  errorMessage?: string;
};

type CloudDeleteTarget =
  | { kind: 'asset'; id: string; name: string }
  | { kind: 'group-contents'; id: string; name: string; assetIds: string[] };

type StoredModelChoice = {
  modelName: string;
};

const DEFAULT_ENDPOINT = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seedance-2-0-260128';
const MODEL_OPTIONS = [
  { value: DEFAULT_MODEL, label: 'Seedance 2.0' },
  { value: 'doubao-seedance-2-0-fast-260128', label: 'Seedance 2.0 Fast' },
  { value: 'doubao-seedance-2-0-mini-260615', label: 'Seedance 2.0 Mini' },
] as const;
const MODEL_STORAGE_KEY = 'guang.ark-seedance.model.v1';
const OUTPUT_DIR_STORAGE_KEY = 'guang.ark-seedance.output-dir.v1';
const MAX_ASSETS = 15;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const MAX_AIGC_IMAGE_BYTES = 30 * 1024 * 1024;
const AIGC_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'tiff', 'tif', 'gif', 'heic', 'heif']);
const ACCEPTED_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'mp4', 'mp3', 'wav', 'ogg', 'flac', 'm4a']);

const readModelChoice = (): StoredModelChoice => {
  try {
    const value = JSON.parse(window.localStorage.getItem(MODEL_STORAGE_KEY) || '{}') as Partial<StoredModelChoice> & { choice?: string; customModel?: string };
    return {
      modelName: typeof value.modelName === 'string' && value.modelName.trim()
        ? value.modelName
        : value.choice === '__custom_endpoint__' && typeof value.customModel === 'string' && value.customModel.trim()
          ? value.customModel
          : DEFAULT_MODEL,
    };
  } catch {
    return { modelName: DEFAULT_MODEL };
  }
};

const readOutputDir = () => window.localStorage.getItem(OUTPUT_DIR_STORAGE_KEY) || '';

const fileExtension = (file: File) => file.name.split('.').pop()?.toLowerCase() || '';

const readImageDimensions = (file: File): Promise<{ width: number; height: number } | null> => new Promise(resolve => {
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    URL.revokeObjectURL(url);
    resolve({ width: image.naturalWidth, height: image.naturalHeight });
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    resolve(null);
  };
  image.src = url;
});

const assetKind = (file: File): ArkAssetKind => (
  file.type.startsWith('video/') || fileExtension(file) === 'mp4'
    ? 'video'
    : file.type.startsWith('audio/') || ['mp3', 'wav', 'ogg', 'flac', 'm4a'].includes(fileExtension(file))
      ? 'audio'
      : 'image'
);

const normalizeRemoteCloudAsset = (item: ArkRemoteCloudAsset): ArkCloudAsset => ({
  id: item.id,
  kind: item.assetType.toLowerCase() === 'video' ? 'video' : item.assetType.toLowerCase() === 'audio' ? 'audio' : 'image',
  name: item.name,
  groupId: item.groupId,
  groupType: item.groupType,
  status: item.status,
  previewUrl: item.previewUrl,
  errorCode: item.errorCode,
  errorMessage: item.errorMessage,
});

const assetAlias = (asset: ArkAsset, assets: ArkAsset[], prefix: string) => {
  const index = assets.filter(item => item.kind === asset.kind).findIndex(item => item.id === asset.id);
  return `${prefix}${index + 1}`;
};

export default function ArkSeedancePanel({ onOpenModelSettings }: { onOpenModelSettings: () => void }) {
  const { t } = useI18n();
  const [storedModel] = useState(readModelChoice);
  const [credential, setCredential] = useState<ArkSeedanceCredentialState>({ configured: false, keySuffix: '', keyFingerprint: '', endpoint: DEFAULT_ENDPOINT, assetConfigured: false, accessKeySuffix: '', assetKeyFingerprint: '', projectName: 'default', assetEndpoint: 'ark.cn-beijing.volcengineapi.com' });
  const [credentialState, setCredentialState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [credentialError, setCredentialError] = useState('');
  const [isCloudOpen, setIsCloudOpen] = useState(false);
  const [remoteCloudGroups, setRemoteCloudGroups] = useState<ArkSeedanceCloudGroup[]>([]);
  const [remoteCloudAssets, setRemoteCloudAssets] = useState<ArkCloudAsset[]>([]);
  const [cloudCatalogState, setCloudCatalogState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [cloudCatalogError, setCloudCatalogError] = useState('');
  const [cloudGroupType, setCloudGroupType] = useState<'LivenessFace' | 'AIGC'>('LivenessFace');
  const [selectedVirtualPersonId, setSelectedVirtualPersonId] = useState('');
  const [virtualPersonName, setVirtualPersonName] = useState('');
  const [virtualPersonDescription, setVirtualPersonDescription] = useState('');
  const [cloudMutationState, setCloudMutationState] = useState<CloudMutationState>('idle');
  const [cloudMutationMessage, setCloudMutationMessage] = useState('');
  const [cloudDeleteTarget, setCloudDeleteTarget] = useState<CloudDeleteTarget | null>(null);
  const [modelName, setModelName] = useState(storedModel.modelName);
  const [prompt, setPrompt] = useState('');
  const [assets, setAssets] = useState<ArkAsset[]>([]);
  const [assetError, setAssetError] = useState('');
  const [ratio, setRatio] = useState('16:9');
  const [durationChoice, setDurationChoice] = useState('5');
  const [customDuration, setCustomDuration] = useState('20');
  const [generateAudio, setGenerateAudio] = useState(true);
  const [webSearch, setWebSearch] = useState(false);
  const [tasks, setTasks] = useState<ArkGenerationTask[]>(readArkTasks);
  const [outputDir, setOutputDir] = useState(readOutputDir);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const objectUrlsRef = useRef<string[]>([]);
  const tasksRef = useRef(tasks);
  const pollingTaskIdsRef = useRef(new Set<string>());
  const savingTaskIdsRef = useRef(new Set<string>());
  const submitLockRef = useRef(false);

  const effectiveModel = modelName.trim();
  const effectiveDuration = Number(durationChoice === 'custom' ? customDuration : durationChoice);
  const hasImage = assets.some(asset => asset.kind === 'image');
  const hasVideo = assets.some(asset => asset.kind === 'video');
  const hasAudio = assets.some(asset => asset.kind === 'audio');
  const visibleCloudAssets = remoteCloudAssets.filter(item => item.groupType === cloudGroupType);
  const visibleCloudGroups = remoteCloudGroups.filter(item => item.groupType === cloudGroupType);
  const modeLabel = hasVideo ? t('video.arkSeedance.mode.edit') : hasImage || hasAudio ? t('video.arkSeedance.mode.reference') : t('video.arkSeedance.mode.text');
  const getAssetAlias = (asset: ArkAsset) => assetAlias(asset, assets, t(`video.arkSeedance.kind.${asset.kind}`));

  useEffect(() => {
    let cancelled = false;
    void getArkSeedanceCredentialState()
      .then(state => {
        if (cancelled) return;
        setCredential(state);
        setCredentialState('ready');
      })
      .catch(error => {
        if (cancelled) return;
        setCredentialState('error');
        setCredentialError(error instanceof Error ? error.message : String(error));
      });
    const handleCredentialChange = (event: Event) => {
      const state = (event as CustomEvent<ArkSeedanceCredentialState>).detail;
      if (!state) return;
      setCredential(state);
      setCredentialState('ready');
      setCredentialError('');
      setRemoteCloudGroups([]);
      setRemoteCloudAssets([]);
    };
    window.addEventListener(ARK_SEEDANCE_CREDENTIALS_CHANGED_EVENT, handleCredentialChange);
    return () => {
      cancelled = true;
      window.removeEventListener(ARK_SEEDANCE_CREDENTIALS_CHANGED_EVENT, handleCredentialChange);
    };
  }, []);

  useEffect(() => () => {
    objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
  }, []);

  useEffect(() => {
    window.localStorage.setItem(MODEL_STORAGE_KEY, JSON.stringify({ modelName }));
  }, [modelName]);

  useEffect(() => {
    tasksRef.current = tasks;
    window.localStorage.setItem(ARK_TASK_STORAGE_KEY, JSON.stringify(tasks.slice(0, 100)));
  }, [tasks]);

  useEffect(() => {
    window.localStorage.setItem(OUTPUT_DIR_STORAGE_KEY, outputDir);
  }, [outputDir]);

  const openCloudAssets = useCallback(async (requestedType: 'LivenessFace' | 'AIGC' = cloudGroupType) => {
    setCloudGroupType(requestedType);
    setIsCloudOpen(true);
    setCloudCatalogError('');
    if (!credential.assetConfigured) return;
    setCloudCatalogState('loading');
    try {
      const catalog = await listArkSeedanceCloudCatalog(requestedType);
      const loaded = catalog.assets.map(normalizeRemoteCloudAsset);
      setRemoteCloudGroups(current => [
        ...current.filter(item => item.groupType !== requestedType),
        ...catalog.groups,
      ]);
      if (requestedType === 'AIGC') {
        setSelectedVirtualPersonId(current => catalog.groups.some(group => group.id === current) ? current : catalog.groups[0]?.id || '');
      }
      setRemoteCloudAssets(current => [
        ...current.filter(item => item.groupType !== requestedType),
        ...loaded,
      ]);
      setCloudCatalogState('ready');
    } catch (error) {
      setCloudCatalogState('error');
      setCloudCatalogError(error instanceof Error ? error.message : String(error));
    }
  }, [cloudGroupType, credential.assetConfigured]);

  const processingCloudAssetCount = remoteCloudAssets.filter(item => item.groupType === 'AIGC' && item.status === 'Processing').length;
  useEffect(() => {
    if (!isCloudOpen || cloudGroupType !== 'AIGC' || processingCloudAssetCount === 0 || cloudCatalogState === 'loading') return;
    const timer = window.setTimeout(() => void openCloudAssets('AIGC'), 8000);
    return () => window.clearTimeout(timer);
  }, [cloudCatalogState, cloudGroupType, isCloudOpen, openCloudAssets, processingCloudAssetCount]);

  const createVirtualPerson = async () => {
    if (cloudMutationState !== 'idle') return;
    const name = virtualPersonName.trim();
    if (!name) {
      setCloudCatalogError('请输入虚拟人名称');
      return;
    }
    setCloudCatalogError('');
    setCloudMutationMessage('');
    setCloudMutationState('creating-group');
    try {
      const created = await createArkSeedanceAigcGroup({ name, description: virtualPersonDescription.trim() });
      setVirtualPersonName('');
      setVirtualPersonDescription('');
      setSelectedVirtualPersonId(created.id);
      setCloudMutationMessage(`虚拟人“${name}”已创建，可以上传人物图片`);
      await openCloudAssets('AIGC');
    } catch (error) {
      setCloudCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudMutationState('idle');
    }
  };

  const uploadVirtualPersonImage = async (file: File) => {
    if (cloudMutationState !== 'idle') return;
    if (!selectedVirtualPersonId) {
      setCloudCatalogError('请先创建或选择一个虚拟人分类');
      return;
    }
    const extension = fileExtension(file);
    if (!AIGC_IMAGE_EXTENSIONS.has(extension)) {
      setCloudCatalogError('虚拟人图片支持 JPG、PNG、WEBP、BMP、TIFF、GIF、HEIC/HEIF');
      return;
    }
    if (file.size <= 0 || file.size >= MAX_AIGC_IMAGE_BYTES) {
      setCloudCatalogError('虚拟人图片必须小于30MB');
      return;
    }
    setCloudCatalogError('');
    setCloudMutationMessage('正在上传图片到OSS中转…');
    setCloudMutationState('uploading-oss');
    try {
      const dimensions = await readImageDimensions(file);
      if (dimensions) {
        const ratio = dimensions.width / dimensions.height;
        if (dimensions.width < 300 || dimensions.width > 6000 || dimensions.height < 300 || dimensions.height > 6000 || ratio <= 0.4 || ratio >= 2.5) {
          throw new Error(`图片尺寸不符合方舟要求：当前${dimensions.width}×${dimensions.height}，宽高需为300–6000px且宽高比在0.4–2.5之间`);
        }
      }
      const uploaded = await uploadVideoRelay(file);
      if (!uploaded.verified || !uploaded.url.startsWith('https://')) throw new Error('OSS回读验证失败，未向火山方舟提交素材');
      setCloudMutationState('creating-asset');
      setCloudMutationMessage('OSS上传成功，正在提交火山方舟预处理…');
      const name = Array.from(file.name.replace(/\.[^.]+$/, '')).slice(0, 64).join('');
      const created = await createArkSeedanceAigcAsset({ groupId: selectedVirtualPersonId, url: uploaded.url, name });
      setCloudMutationMessage(`素材 ${created.id} 已提交，正在云端处理中`);
      await openCloudAssets('AIGC');
    } catch (error) {
      setCloudCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudMutationState('idle');
    }
  };

  const requestDeleteCloudAsset = (item: ArkCloudAsset) => {
    if (assets.some(asset => asset.remoteUrl === `asset://${item.id}`)) {
      setCloudCatalogError('该素材正在当前视频参考区使用，请先从参考素材中移除后再删除');
      return;
    }
    setCloudCatalogError('');
    setCloudDeleteTarget({ kind: 'asset', id: item.id, name: item.name || item.id });
  };

  const requestClearCloudGroup = (group: ArkSeedanceCloudGroup, groupAssets: ArkCloudAsset[]) => {
    const usedIds = groupAssets
      .filter(item => assets.some(asset => asset.remoteUrl === `asset://${item.id}`))
      .map(item => item.id);
    if (usedIds.length > 0) {
      setCloudCatalogError(`该分类有 ${usedIds.length} 个素材正在当前视频参考区使用，请先移除后再清空`);
      return;
    }
    setCloudCatalogError('');
    setCloudDeleteTarget({
      kind: 'group-contents',
      id: group.id,
      name: group.name || group.id,
      assetIds: groupAssets.map(item => item.id),
    });
  };

  const confirmCloudDelete = async () => {
    const target = cloudDeleteTarget;
    if (!target || cloudMutationState !== 'idle') return;
    setCloudCatalogError('');
    setCloudMutationMessage('');
    setCloudMutationState(target.kind === 'asset' ? 'deleting-asset' : 'clearing-group');
    try {
      let successMessage = '';
      let failureMessage = '';
      if (target.kind === 'asset') {
        await deleteArkSeedanceAigcAsset(target.id);
        successMessage = `素材“${target.name}”已永久删除`;
      } else {
        const result = await clearArkSeedanceAigcGroup(target.id);
        const failed = result.failures.length;
        successMessage = failed > 0
          ? `已删除 ${result.deletedIds.length} 个素材，${failed} 个删除失败；分类仍保留，可查看错误后重试`
          : `已清空“${target.name}”中的 ${result.deletedIds.length} 个素材；分类本身仍保留`;
        if (failed > 0) failureMessage = result.failures.map(item => `${item.id}：${item.message}`).join('\n');
      }
      setCloudDeleteTarget(null);
      await openCloudAssets('AIGC');
      setCloudMutationMessage(successMessage);
      if (failureMessage) setCloudCatalogError(failureMessage);
    } catch (error) {
      setCloudCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setCloudMutationState('idle');
    }
  };

  const uploadLocalAsset = async (id: string, file: File) => {
    setAssets(current => current.map(item => item.id === id ? { ...item, uploadState: 'uploading', uploadError: '' } : item));
    try {
      const result = await uploadVideoRelay(file);
      setAssets(current => current.map(item => item.id === id ? {
        ...item,
        remoteUrl: result.url,
        uploadState: 'ready',
        uploadError: '',
        deleteUrl: result.deleteUrl,
      } : item));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setAssets(current => current.map(item => item.id === id ? { ...item, uploadState: 'failed', uploadError: message } : item));
    }
  };

  const addFiles = (files: File[]) => {
    setAssetError('');
    const available = Math.max(0, MAX_ASSETS - assets.length);
    const accepted: ArkAsset[] = [];
    let errorKey = '';
    files.slice(0, available).forEach((file, index) => {
      if (!ACCEPTED_EXTENSIONS.has(fileExtension(file))) {
        errorKey ||= 'video.arkSeedance.unsupportedFile';
        return;
      }
      if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
        errorKey ||= 'video.arkSeedance.fileTooLarge';
        return;
      }
      const previewUrl = URL.createObjectURL(file);
      objectUrlsRef.current.push(previewUrl);
      accepted.push({
        id: `${file.name}-${file.lastModified}-${Date.now()}-${index}`,
        kind: assetKind(file),
        source: 'local',
        name: file.name,
        file,
        previewUrl,
        remoteUrl: '',
        uploadState: 'uploading',
        uploadError: '',
      });
    });
    if (errorKey) setAssetError(t(errorKey));
    setAssets(current => [...current, ...accepted]);
    void (async () => {
      for (const asset of accepted) {
        if (asset.file) await uploadLocalAsset(asset.id, asset.file);
      }
    })();
  };

  const addCloudAsset = (cloudAsset: ArkCloudAsset, mention: boolean) => {
    const remoteUrl = `asset://${cloudAsset.id}`;
    const existing = assets.find(item => item.remoteUrl === remoteUrl);
    let selected = existing;
    let alias = existing ? getAssetAlias(existing) : '';
    if (!existing && assets.length < MAX_ASSETS) {
      selected = {
        id: `cloud-${cloudAsset.id}`,
        kind: cloudAsset.kind,
        source: 'cloud',
        name: cloudAsset.name || cloudAsset.id,
        previewUrl: cloudAsset.previewUrl || '',
        remoteUrl,
        uploadState: 'ready',
        uploadError: '',
      };
      alias = `${t(`video.arkSeedance.kind.${cloudAsset.kind}`)}${assets.filter(item => item.kind === cloudAsset.kind).length + 1}`;
      setAssets(current => [...current, selected as ArkAsset]);
    }
    if (mention && selected) {
      const token = `@${alias}`;
      setPrompt(current => `${current}${current && !/\s$/.test(current) ? ' ' : ''}${token} `);
      setIsCloudOpen(false);
    }
  };

  const removeAsset = (asset: ArkAsset) => {
    const prefix = t(`video.arkSeedance.kind.${asset.kind}`);
    const kindAssets = assets.filter(item => item.kind === asset.kind);
    const removedIndex = kindAssets.findIndex(item => item.id === asset.id) + 1;
    const mentionPattern = new RegExp(`@${prefix}\\s*${removedIndex}(?!\\d)`);
    if (mentionPattern.test(prompt)) {
      setAssetError(t('video.arkSeedance.removeReferenced').replace('{alias}', `${prefix}${removedIndex}`));
      return;
    }
    if (asset.previewUrl) {
      URL.revokeObjectURL(asset.previewUrl);
      objectUrlsRef.current = objectUrlsRef.current.filter(url => url !== asset.previewUrl);
    }
    setAssets(current => current.filter(item => item.id !== asset.id));
    const renumberPattern = new RegExp(`@${prefix}\\s*(\\d+)`, 'g');
    setPrompt(current => current.replace(renumberPattern, (match, rawIndex: string) => {
      const index = Number(rawIndex);
      return index > removedIndex ? `@${prefix}${index - 1}` : match;
    }));
    setAssetError('');
  };

  const insertMention = (asset: ArkAsset) => {
    if (asset.uploadState !== 'ready') return;
    const token = `@${getAssetAlias(asset)}`;
    setPrompt(current => `${current}${current && !/\s$/.test(current) ? ' ' : ''}${token} `);
  };

  const updateTask = useCallback((id: string, patch: Partial<ArkGenerationTask>) => {
    setTasks(current => {
      const next = current.map(task => task.id === id ? { ...task, ...patch } : task);
      tasksRef.current = next;
      return next;
    });
  }, []);

  const saveTaskVideo = useCallback(async (task: ArkGenerationTask, requestedOutputDir?: string) => {
    if (!task.videoUrl || task.localFilePath || savingTaskIdsRef.current.has(task.id)) return;
    const targetDir = (requestedOutputDir || task.outputDir || outputDir).trim();
    if (!targetDir) {
      updateTask(task.id, { saveStatus: 'failed', saveError: t('video.arkSeedance.savePathRequired') });
      return;
    }
    savingTaskIdsRef.current.add(task.id);
    updateTask(task.id, { outputDir: targetDir, saveStatus: 'saving', saveError: '' });
    try {
      const saved = await downloadGeneratedVideo({
        videoUrl: task.videoUrl,
        outputDir: targetDir,
        taskId: task.taskId,
        filePrefix: 'ark-seedance',
      });
      updateTask(task.id, { localFilePath: saved.filePath, saveStatus: 'saved', saveError: '' });
    } catch (error) {
      updateTask(task.id, {
        saveStatus: 'failed',
        saveError: `${t('video.arkSeedance.saveFailed')}：${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      savingTaskIdsRef.current.delete(task.id);
    }
  }, [outputDir, t, updateTask]);

  const pollTask = useCallback(async (localTaskId: string, providerTaskId: string) => {
    if (pollingTaskIdsRef.current.has(localTaskId)) return;
    pollingTaskIdsRef.current.add(localTaskId);
    let consecutiveErrors = 0;
    try {
      while (true) {
        const currentTask = tasksRef.current.find(task => task.id === localTaskId);
        if (!currentTask || currentTask.videoUrl || currentTask.providerTerminal) return;
        await new Promise(resolve => window.setTimeout(resolve, arkPollingDelay(currentTask.createdAtIso, consecutiveErrors)));
        try {
          const raw = await queryArkSeedanceTask(providerTaskId);
          const parsed = parseArkTaskResponse(raw);
          const lastCheckedAt = new Date().toISOString();
          consecutiveErrors = 0;
          if (parsed.terminalSuccess) {
            if (parsed.videoUrl) {
              const completedTask: ArkGenerationTask = {
                ...currentTask,
                status: 'success',
                videoUrl: parsed.videoUrl,
                error: '',
                lastCheckedAt,
                providerTerminal: true,
                saveStatus: currentTask.saveStatus || 'pending',
              };
              updateTask(localTaskId, completedTask);
              void saveTaskVideo(completedTask);
              return;
            }
            updateTask(localTaskId, { status: 'retrying', error: t('video.arkSeedance.successWithoutUrl'), lastCheckedAt });
            continue;
          }
          if (parsed.terminalFailure) {
            updateTask(localTaskId, { status: 'failed', error: parsed.error || t('video.arkSeedance.providerFailed'), lastCheckedAt, providerTerminal: true });
            return;
          }
          updateTask(localTaskId, {
            status: parsed.status === 'queued' ? 'queued' : 'running',
            error: '',
            lastCheckedAt,
          });
        } catch (error) {
          consecutiveErrors += 1;
          updateTask(localTaskId, {
            status: 'retrying',
            error: error instanceof Error ? error.message : String(error),
            lastCheckedAt: new Date().toISOString(),
          });
        }
      }
    } finally {
      pollingTaskIdsRef.current.delete(localTaskId);
    }
  }, [saveTaskVideo, t, updateTask]);

  useEffect(() => {
    if (!credential.configured || !credential.keyFingerprint) return;
    tasks
      .filter(task => task.keyFingerprint === credential.keyFingerprint && !task.videoUrl && !task.providerTerminal)
      .forEach(task => void pollTask(task.id, task.taskId));
    tasks
      .filter(task => task.keyFingerprint === credential.keyFingerprint && task.videoUrl && !task.localFilePath && task.saveStatus === 'pending')
      .forEach(task => void saveTaskVideo(task));
  }, [credential.configured, credential.keyFingerprint, pollTask, saveTaskVideo, tasks]);

  const chooseOutputDir = async () => {
    const selected = await openFolderDialog();
    if (selected) setOutputDir(selected);
  };

  const createTask = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setSubmitError('');
    if (!credential.configured) {
      setSubmitError(t('video.arkSeedance.needKey'));
      submitLockRef.current = false;
      return;
    }
    if (!effectiveModel) {
      setSubmitError(t('video.arkSeedance.modelRequired'));
      submitLockRef.current = false;
      return;
    }
    if (!Number.isInteger(effectiveDuration) || effectiveDuration < 1 || effectiveDuration > 300) {
      setSubmitError(t('video.arkSeedance.durationInvalid'));
      submitLockRef.current = false;
      return;
    }
    if (!outputDir.trim()) {
      setSubmitError(t('video.arkSeedance.savePathRequired'));
      submitLockRef.current = false;
      return;
    }
    const pendingAssets = assets.filter(asset => asset.uploadState !== 'ready' || !asset.remoteUrl);
    if (pendingAssets.length > 0) {
      setSubmitError(t('video.arkSeedance.assetsNotReady'));
      submitLockRef.current = false;
      return;
    }
    const imageCount = assets.filter(asset => asset.kind === 'image').length;
    const videoCount = assets.filter(asset => asset.kind === 'video').length;
    const audioCount = assets.filter(asset => asset.kind === 'audio').length;
    if (imageCount > 9 || videoCount > 3 || audioCount > 3) {
      setSubmitError(t('video.arkSeedance.assetLimitError'));
      submitLockRef.current = false;
      return;
    }
    const compiled = compileArkPrompt(prompt, assets);
    if (compiled.invalidMentions.length > 0) {
      setSubmitError(t('video.arkSeedance.invalidMentions').replace('{mentions}', compiled.invalidMentions.join('、')));
      submitLockRef.current = false;
      return;
    }
    if (!compiled.text && assets.length === 0) {
      setSubmitError(t('video.arkSeedance.promptOrAssetRequired'));
      submitLockRef.current = false;
      return;
    }
    setIsSubmitting(true);
    try {
      const localTaskId = `ark-${crypto.randomUUID()}`;
      const response = await submitArkSeedanceTask({
        requestId: localTaskId,
        model: effectiveModel,
        prompt: compiled.text,
        references: assets.map(asset => ({ kind: asset.kind, url: asset.remoteUrl })),
        generateAudio,
        ratio,
        duration: effectiveDuration,
        webSearch,
      });
      const createdAtIso = new Date().toISOString();
      const localTask: ArkGenerationTask = {
        id: localTaskId,
        taskId: response.taskId,
        keyFingerprint: credential.keyFingerprint,
        prompt,
        compiledPrompt: compiled.text,
        model: effectiveModel,
        ratio,
        duration: effectiveDuration,
        generateAudio,
        webSearch,
        status: 'queued',
        createdAtIso,
        outputDir: outputDir.trim(),
        saveStatus: 'pending',
      };
      tasksRef.current = [localTask, ...tasksRef.current].slice(0, 100);
      setTasks(tasksRef.current);
      void pollTask(localTask.id, localTask.taskId);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsSubmitting(false);
      submitLockRef.current = false;
    }
  };

  return (
    <div className="min-h-full space-y-3">
      <section className="rounded-panel border-line border-secondary/25 bg-secondary/5 px-3 py-2.5 2xl:px-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-ui-sm border-line border-secondary/30 bg-secondary/10 text-xs font-black text-secondary">ARK</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-black tracking-wide text-text-main">{t('video.arkSeedance.title')}</h2>
                <span className="rounded-ui-pill border-line border-secondary/25 bg-secondary/10 px-2 py-0.5 text-ui-caption font-bold text-secondary">{t('video.arkSeedance.badge')}</span>
                <span className="rounded-ui-pill border-line border-border-line/20 bg-bg-input/60 px-2 py-0.5 text-ui-caption text-text-main/45">{modeLabel}</span>
              </div>
              <p className="mt-0.5 text-ui-caption text-text-main/40">{t('video.arkSeedance.subtitle')}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`hidden items-center gap-1.5 rounded-ui-pill border-line px-2.5 py-1 text-ui-caption font-bold sm:flex ${credential.configured ? 'border-green-400/25 bg-green-400/5 text-green-300' : 'border-yellow-400/25 bg-yellow-400/5 text-yellow-300'}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${credential.configured ? 'bg-green-400' : 'bg-yellow-300'}`} />
              {credentialState === 'loading' ? t('video.arkSeedance.loadingConfig') : credential.configured ? t('video.arkSeedance.configured') : t('video.arkSeedance.needKey')}
            </span>
            <button type="button" onClick={onOpenModelSettings} className="min-h-ui-control rounded-btn border-line border-secondary/30 bg-secondary/10 px-3 text-ui-body font-black text-secondary hover:bg-secondary/15">⚙ 模型配置</button>
          </div>
        </div>
        {credentialState === 'error' && credentialError && <p className="mt-2 break-words rounded-btn bg-red-400/10 px-2.5 py-2 text-ui-caption text-red-300">配置读取失败：{credentialError}</p>}
      </section>

      <div className="grid min-h-0 grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_320px]">
        <main className="min-w-0 space-y-3">
          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <SectionTitle title={t('video.arkSeedance.referenceTitle')} desc={t('video.arkSeedance.referenceDesc')} />
              <div className="flex items-center gap-2">
                <span className="text-ui-caption text-text-main/35">{assets.length}/{MAX_ASSETS}</span>
                <button type="button" disabled={!credential.assetConfigured} onClick={() => void openCloudAssets()} title={!credential.assetConfigured ? t('video.arkSeedance.cloudDisabled') : undefined} className="min-h-8 rounded-btn border-line border-secondary/25 bg-secondary/10 px-2.5 text-ui-caption font-black text-secondary disabled:cursor-not-allowed disabled:border-border-line/15 disabled:bg-bg-panel/40 disabled:text-text-main/25">☁ {t('video.arkSeedance.cloudAssets')} {remoteCloudAssets.length || ''}</button>
              </div>
            </div>
            <label className="mt-2.5 flex min-h-20 cursor-pointer items-center justify-center gap-3 rounded-btn border-line border-dashed border-secondary/30 bg-secondary/5 px-4 text-center hover:bg-secondary/10">
              <span className="text-xl text-secondary">＋</span>
              <span><span className="block text-ui-body font-bold text-text-main/70">{t('video.arkSeedance.addAsset')}</span><span className="mt-0.5 block text-ui-caption text-text-main/35">{t('video.arkSeedance.assetHint')}</span></span>
              <input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.bmp,.gif,.mp4,.mp3,.wav,.ogg,.flac,.m4a" className="hidden" onChange={event => { addFiles(Array.from(event.currentTarget.files || [])); event.currentTarget.value = ''; }} />
            </label>
            {assetError && <p className="mt-2 text-ui-caption text-red-300">{assetError}</p>}
            {assets.length > 0 && <div className="mt-2.5 flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {assets.map(asset => <div key={asset.id} className={`w-28 shrink-0 rounded-btn border-line bg-bg-panel/50 p-1.5 ${asset.uploadState === 'failed' ? 'border-red-400/25' : 'border-border-line/15'}`}>
                <div className="relative aspect-video overflow-hidden rounded bg-black/25">
                  {asset.kind === 'image' && asset.previewUrl ? <img src={asset.previewUrl} alt={asset.name} className="h-full w-full object-cover" /> : asset.kind === 'video' && asset.previewUrl ? <video src={asset.previewUrl} muted className="h-full w-full object-cover" /> : <div className="flex h-full flex-col items-center justify-center gap-1 text-secondary"><span className="text-lg">{asset.kind === 'audio' ? '♫' : asset.kind === 'video' ? '▶' : '▧'}</span><span className="text-[8px] font-bold">{asset.source === 'cloud' ? 'ASSET' : asset.kind.toUpperCase()}</span></div>}
                  <button type="button" onClick={() => removeAsset(asset)} aria-label={`${t('video.arkSeedance.remove')}${getAssetAlias(asset)}`} className="absolute right-1 top-1 rounded-full bg-black/70 px-1.5 py-0.5 text-[8px] text-white">×</button>
                </div>
                <div className={`mt-1 truncate text-center text-[9px] ${asset.uploadState === 'ready' ? 'text-green-300' : asset.uploadState === 'failed' ? 'text-red-300' : 'text-yellow-300'}`} title={asset.uploadError || asset.remoteUrl}>
                  {asset.source === 'cloud' ? t('video.arkSeedance.cloudReady') : t(`video.arkSeedance.${asset.uploadState}`)}
                </div>
                {asset.uploadState === 'failed' && asset.file ? <button type="button" onClick={() => void uploadLocalAsset(asset.id, asset.file as File)} className="mt-1 w-full text-center text-ui-caption font-black text-red-300">{t('video.arkSeedance.retry')}</button> : <button type="button" disabled={asset.uploadState !== 'ready'} onClick={() => insertMention(asset)} className="mt-0.5 w-full truncate text-center text-ui-caption font-black text-secondary disabled:cursor-not-allowed disabled:opacity-30">@{getAssetAlias(asset)}</button>}
              </div>)}
            </div>}
          </section>

          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
            <SectionTitle title={t('video.arkSeedance.promptTitle')} desc={t('video.arkSeedance.promptDesc')} />
            <textarea value={prompt} onChange={event => setPrompt(event.target.value)} placeholder={t('video.arkSeedance.promptPlaceholder')} className="mt-2.5 h-40 w-full resize-none rounded-btn border-line border-border-line/20 bg-bg-panel/60 p-3 text-ui-body leading-6 text-text-main/80 outline-none focus:border-secondary/50 custom-scrollbar" />
            <div className="mt-2 flex items-center justify-between gap-3 text-ui-caption text-text-main/35"><span>{modeLabel} · {t('video.arkSeedance.currentModel')}：{effectiveModel || t('video.arkSeedance.notSet')}</span><span className="font-mono">{prompt.length} {t('video.arkSeedance.characters')}</span></div>
          </section>

          <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
            <SectionTitle title={t('video.arkSeedance.parameters')} desc={t('video.arkSeedance.parametersDesc')} />
            <div className="mt-2.5 grid grid-cols-2 gap-2 lg:grid-cols-4">
              <label className="col-span-2 rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2"><span className="block text-ui-caption font-bold text-text-main/55">{t('video.arkSeedance.model')}</span><input list="ark-seedance-models" value={modelName} onChange={event => setModelName(event.target.value)} placeholder={t('video.arkSeedance.modelPlaceholder')} className="mt-1 min-h-ui-control w-full rounded border border-border-line/15 bg-bg-input px-2 font-mono text-ui-body text-text-main outline-none focus:border-secondary/40" /><datalist id="ark-seedance-models">{MODEL_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</datalist></label>
              <CompactSelect label={t('video.arkSeedance.ratio')} value={ratio} onChange={setRatio} options={[["16:9", "16:9"], ["9:16", "9:16"], ["1:1", "1:1"], ["4:3", "4:3"], ["3:4", "3:4"], ["21:9", "21:9"], ["adaptive", t('video.arkSeedance.adaptive')]]} />
              <label className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2"><span className="block text-ui-caption font-bold text-text-main/55">{t('video.arkSeedance.duration')}</span><div className="mt-1 flex gap-1.5"><select value={durationChoice} onChange={event => setDurationChoice(event.target.value)} className="min-h-ui-control min-w-0 flex-1 rounded border border-border-line/15 bg-bg-input px-2 text-ui-body text-text-main outline-none focus:border-secondary/40"><option value="5">5s</option><option value="10">10s</option><option value="15">15s</option><option value="30">30s</option><option value="custom">{t('video.arkSeedance.customDuration')}</option></select>{durationChoice === 'custom' && <input type="number" min="1" max="300" step="1" value={customDuration} onChange={event => setCustomDuration(event.target.value)} aria-label={t('video.arkSeedance.customDuration')} className="min-h-ui-control w-20 rounded border border-border-line/15 bg-bg-input px-2 text-ui-body text-text-main outline-none focus:border-secondary/40" />}</div></label>
              <ToggleControl label={t('video.arkSeedance.generateAudio')} checked={generateAudio} onChange={setGenerateAudio} />
              <ToggleControl label={t('video.arkSeedance.webSearch')} checked={webSearch} onChange={setWebSearch} />
            </div>
            {Number.isFinite(effectiveDuration) && effectiveDuration > 15 && <p className="mt-2 rounded-btn border-line border-yellow-400/15 bg-yellow-400/5 px-2.5 py-2 text-ui-caption leading-5 text-yellow-200/75">{t('video.arkSeedance.durationCompatibility')}</p>}
          </section>
        </main>

        <aside className="min-w-0 space-y-3">
          <section className="min-h-60 rounded-panel border-line border-border-line/15 bg-bg-input/25 p-3">
            <SectionTitle title={t('video.arkSeedance.taskCenter')} desc={t('video.arkSeedance.taskDesc')} />
            <div className="mt-2 flex min-w-0 items-center gap-2 rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2"><div className="min-w-0 flex-1"><div className="text-ui-caption font-bold text-text-main/50">{t('video.arkSeedance.outputDir')}</div><div className="mt-0.5 truncate font-mono text-[9px] text-text-main/35" title={outputDir}>{outputDir || t('video.arkSeedance.outputDirEmpty')}</div></div>{outputDir && <button type="button" onClick={() => void openFolderInExplorer(outputDir)} className="shrink-0 rounded-btn border-line border-border-line/20 px-2 py-1 text-ui-caption text-text-main/55">{t('video.arkSeedance.openFolder')}</button>}<button type="button" onClick={() => void chooseOutputDir()} className="shrink-0 rounded-btn border-line border-secondary/25 px-2 py-1 text-ui-caption font-black text-secondary">{t('video.arkSeedance.chooseFolder')}</button></div>
            {tasks.length === 0 ? <div className="mt-3 rounded-btn border-line border-dashed border-border-line/20 px-3 py-8 text-center"><div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full border-line border-secondary/20 bg-secondary/5 text-sm text-secondary">◎</div><div className="mt-2 text-ui-body font-bold text-text-main/55">{t('video.arkSeedance.emptyTask')}</div><p className="mt-1 text-ui-caption leading-5 text-text-main/30">{t('video.arkSeedance.emptyTaskDesc')}</p></div> : <div className="mt-3 max-h-[52vh] space-y-2 overflow-y-auto pr-1 custom-scrollbar">{tasks.map(task => <ArkTaskCard key={task.id} task={task} activeKeyFingerprint={credential.keyFingerprint} onRetrySave={() => void saveTaskVideo(task, outputDir)} />)}</div>}
          </section>
          <button type="button" onClick={() => void createTask()} disabled={isSubmitting} className="w-full rounded-btn border-line border-secondary/35 bg-secondary px-4 py-3 text-ui-body font-black tracking-widest text-white hover:bg-secondary/90 disabled:cursor-not-allowed disabled:opacity-40">{isSubmitting ? t('video.arkSeedance.submitting') : t('video.arkSeedance.createTask')}</button>
          {submitError && <p className="break-words rounded-btn bg-red-400/10 px-3 py-2 text-center text-ui-caption text-red-300">{submitError}</p>}
          <p className="text-center text-ui-caption text-text-main/30">{t('video.arkSeedance.realTaskNotice')}</p>
        </aside>
      </div>

      {isCloudOpen && <Modal title={t('video.arkSeedance.cloudTitle')} desc={t('video.arkSeedance.cloudDesc')} onClose={() => setIsCloudOpen(false)}>
        <CloudAssetManager
          groupType={cloudGroupType}
          groups={visibleCloudGroups}
          cloudAssets={visibleCloudAssets}
          selectedGroupId={selectedVirtualPersonId}
          virtualPersonName={virtualPersonName}
          virtualPersonDescription={virtualPersonDescription}
          loading={cloudCatalogState === 'loading'}
          mutationState={cloudMutationState}
          mutationMessage={cloudMutationMessage}
          error={cloudCatalogError}
          addedUrls={new Set(assets.map(item => item.remoteUrl))}
          referenceCount={assets.length}
          onGroupType={value => void openCloudAssets(value)}
          onRefresh={() => void openCloudAssets(cloudGroupType)}
          onSelectGroup={setSelectedVirtualPersonId}
          onVirtualPersonName={setVirtualPersonName}
          onVirtualPersonDescription={setVirtualPersonDescription}
          onCreateVirtualPerson={() => void createVirtualPerson()}
          onUploadImage={file => void uploadVirtualPersonImage(file)}
          onAdd={(item, mention) => addCloudAsset(item, mention)}
          onDeleteAsset={requestDeleteCloudAsset}
          onClearGroup={requestClearCloudGroup}
        />
      </Modal>}

      {cloudDeleteTarget && <Modal
        title={cloudDeleteTarget.kind === 'asset' ? '永久删除云端素材' : '清空虚拟人分类'}
        desc="此操作会修改火山方舟云端数据，删除后无法恢复。"
        onClose={() => { if (cloudMutationState === 'idle') setCloudDeleteTarget(null); }}
      >
        <div className="space-y-3">
          <div className="rounded-btn border-line border-red-400/20 bg-red-400/5 p-3 text-ui-body leading-6 text-red-200">
            {cloudDeleteTarget.kind === 'asset'
              ? <>将永久删除素材“<strong>{cloudDeleteTarget.name}</strong>”。已经引用该 Asset ID 的历史项目可能无法再次生成。</>
              : <>将永久删除“<strong>{cloudDeleteTarget.name}</strong>”中的 <strong>{cloudDeleteTarget.assetIds.length}</strong> 个素材。分类本身会保留，可以继续上传新素材。</>}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={cloudMutationState !== 'idle'} onClick={() => setCloudDeleteTarget(null)} className="min-h-ui-control rounded-btn border-line border-border-line/20 px-4 text-ui-body text-text-main/60 disabled:opacity-35">取消</button>
            <button type="button" disabled={cloudMutationState !== 'idle'} onClick={() => void confirmCloudDelete()} className="min-h-ui-control rounded-btn bg-red-500 px-4 text-ui-body font-black text-white disabled:opacity-35">{cloudMutationState === 'deleting-asset' ? '正在删除…' : cloudMutationState === 'clearing-group' ? '正在清空…' : cloudDeleteTarget.kind === 'asset' ? '确认永久删除' : '确认清空内容'}</button>
          </div>
        </div>
      </Modal>}
    </div>
  );
}

function CloudAssetManager({
  groupType,
  groups,
  cloudAssets,
  selectedGroupId,
  virtualPersonName,
  virtualPersonDescription,
  loading,
  mutationState,
  mutationMessage,
  error,
  addedUrls,
  referenceCount,
  onGroupType,
  onRefresh,
  onSelectGroup,
  onVirtualPersonName,
  onVirtualPersonDescription,
  onCreateVirtualPerson,
  onUploadImage,
  onAdd,
  onDeleteAsset,
  onClearGroup,
}: {
  groupType: 'LivenessFace' | 'AIGC';
  groups: ArkSeedanceCloudGroup[];
  cloudAssets: ArkCloudAsset[];
  selectedGroupId: string;
  virtualPersonName: string;
  virtualPersonDescription: string;
  loading: boolean;
  mutationState: CloudMutationState;
  mutationMessage: string;
  error: string;
  addedUrls: Set<string>;
  referenceCount: number;
  onGroupType: (value: 'LivenessFace' | 'AIGC') => void;
  onRefresh: () => void;
  onSelectGroup: (id: string) => void;
  onVirtualPersonName: (value: string) => void;
  onVirtualPersonDescription: (value: string) => void;
  onCreateVirtualPerson: () => void;
  onUploadImage: (file: File) => void;
  onAdd: (asset: ArkCloudAsset, mention: boolean) => void;
  onDeleteAsset: (asset: ArkCloudAsset) => void;
  onClearGroup: (group: ArkSeedanceCloudGroup, assets: ArkCloudAsset[]) => void;
}) {
  const { t } = useI18n();
  const mutating = mutationState !== 'idle';
  const selectedAssets = groupType === 'AIGC'
    ? cloudAssets.filter(item => item.groupId === selectedGroupId)
    : cloudAssets;
  const statusMeta = (status?: string) => status === 'Active'
    ? { label: '可使用', className: 'bg-green-400/10 text-green-300' }
    : status === 'Failed'
      ? { label: '处理失败', className: 'bg-red-400/10 text-red-300' }
      : { label: status === 'Processing' ? '云端处理中' : '状态未知', className: 'bg-yellow-400/10 text-yellow-300' };

  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-2">
        <button type="button" onClick={() => onGroupType('LivenessFace')} className={`rounded-btn border-line px-3 py-2 text-ui-caption font-black ${groupType === 'LivenessFace' ? 'border-secondary/40 bg-secondary/15 text-secondary' : 'border-border-line/15 text-text-main/40'}`}>真人素材 · 仅查看</button>
        <button type="button" onClick={() => onGroupType('AIGC')} className={`rounded-btn border-line px-3 py-2 text-ui-caption font-black ${groupType === 'AIGC' ? 'border-primary/40 bg-primary/15 text-primary' : 'border-border-line/15 text-text-main/40'}`}>虚拟人素材</button>
      </div>
      <button type="button" onClick={onRefresh} disabled={loading || mutating} className="rounded-btn border-line border-secondary/25 px-3 py-2 text-ui-caption font-black text-secondary disabled:opacity-40">{loading ? '正在读取…' : '刷新云端素材'}</button>
    </div>

    {groupType === 'AIGC' && <div className="grid gap-3 rounded-btn border-line border-primary/15 bg-primary/5 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div>
        <div className="text-ui-body font-black text-text-main/75">创建虚拟人分类</div>
        <p className="mt-1 text-ui-caption text-text-main/35">一个分类代表一个虚拟人物，不同角度和造型图片放在同一分类。</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <input aria-label="虚拟人名称" value={virtualPersonName} maxLength={64} onChange={event => onVirtualPersonName(event.target.value)} placeholder="虚拟人名称，例如：小美" className="min-h-ui-control rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body text-text-main outline-none focus:border-primary/45" />
          <input aria-label="虚拟人说明" value={virtualPersonDescription} maxLength={300} onChange={event => onVirtualPersonDescription(event.target.value)} placeholder="可选说明，例如：红发电商模特" className="min-h-ui-control rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body text-text-main outline-none focus:border-primary/45" />
        </div>
        <button type="button" onClick={onCreateVirtualPerson} disabled={mutating || !virtualPersonName.trim()} className="mt-2 min-h-ui-control rounded-btn bg-primary px-4 text-ui-caption font-black text-white disabled:opacity-35">{mutationState === 'creating-group' ? '正在创建…' : '创建虚拟人'}</button>
      </div>
      <div>
        <div className="text-ui-body font-black text-text-main/75">上传人物图片</div>
        <p className="mt-1 text-ui-caption text-text-main/35">图片先经OSS中转，再提交方舟异步处理；只有“可使用”状态才能生成视频。</p>
        <select aria-label="选择虚拟人分类" value={selectedGroupId} onChange={event => onSelectGroup(event.target.value)} className="mt-2 min-h-ui-control w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 text-ui-body text-text-main">
          <option value="">选择虚拟人分类</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.name || group.id}</option>)}
        </select>
        <label className={`mt-2 flex min-h-ui-control cursor-pointer items-center justify-center rounded-btn border-line border-secondary/25 bg-secondary/10 px-4 text-ui-caption font-black text-secondary ${mutating || !selectedGroupId ? 'pointer-events-none opacity-35' : ''}`}>
          {mutationState === 'uploading-oss' ? '正在上传OSS…' : mutationState === 'creating-asset' ? '正在提交方舟…' : '选择图片并上传'}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/bmp,image/tiff,image/gif,image/heic,image/heif" className="sr-only" disabled={mutating || !selectedGroupId} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onUploadImage(file); }} />
        </label>
      </div>
    </div>}

    {mutationMessage && <div role="status" className="rounded-btn border-line border-secondary/20 bg-secondary/5 px-3 py-2 text-ui-caption text-secondary">{mutationMessage}</div>}
    {error && <div role="alert" className="rounded-btn bg-red-400/10 px-3 py-2 text-ui-caption text-red-300">{error}</div>}

    {groupType === 'AIGC' && groups.length > 0 && <div className="space-y-2">
      <div className="flex max-w-full gap-2 overflow-x-auto pb-1 custom-scrollbar">{groups.map(group => {
      const count = cloudAssets.filter(item => item.groupId === group.id).length;
      return <button key={group.id} type="button" onClick={() => onSelectGroup(group.id)} className={`shrink-0 rounded-btn border-line px-3 py-2 text-left ${selectedGroupId === group.id ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border-line/15 bg-bg-input/35 text-text-main/55'}`}><span className="block max-w-40 truncate text-ui-caption font-black">{group.name || group.id}</span><span className="mt-0.5 block text-[9px] opacity-65">{count} 个素材</span></button>;
      })}</div>
      {(() => {
        const selectedGroup = groups.find(group => group.id === selectedGroupId);
        if (!selectedGroup) return null;
        const groupAssets = cloudAssets.filter(item => item.groupId === selectedGroup.id);
        return <div className="flex flex-wrap items-center justify-between gap-2 rounded-btn border-line border-border-line/12 bg-bg-input/25 px-3 py-2"><span className="text-ui-caption text-text-main/40">清空只删除分类内素材，分类本身保留。</span><button type="button" disabled={mutating || groupAssets.length === 0} onClick={() => onClearGroup(selectedGroup, groupAssets)} className="rounded-btn border-line border-red-400/25 px-3 py-1.5 text-ui-caption font-black text-red-300 disabled:opacity-30">清空分类内容</button></div>;
      })()}
    </div>}

    {loading ? <div className="py-10 text-center text-ui-body text-secondary animate-pulse">正在通过AK/SK读取云端素材…</div> : selectedAssets.length === 0 ? <div className="rounded-btn border-line border-dashed border-border-line/20 py-10 text-center text-ui-body text-text-main/35">{groupType === 'AIGC' && !groups.length ? '还没有虚拟人，请先创建虚拟人分类' : groupType === 'AIGC' ? '该虚拟人还没有素材，可以上传第一张人物图片' : '当前分类没有可显示的素材'}</div> : <div className="grid max-h-[48vh] grid-cols-1 gap-2 overflow-y-auto custom-scrollbar sm:grid-cols-2">{selectedAssets.map(item => {
      const added = addedUrls.has(`asset://${item.id}`);
      const active = item.status === 'Active';
      const status = statusMeta(item.status);
      return <article key={item.id} className="rounded-btn border-line border-border-line/15 bg-bg-input/35 p-3">
        <div className="flex items-start gap-3">{item.kind === 'image' && item.previewUrl ? <img src={item.previewUrl} alt={item.name || item.id} className="h-16 w-14 shrink-0 rounded-btn object-cover" /> : <div className="flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-btn border-line border-secondary/20 bg-secondary/5 text-secondary"><span>{item.kind === 'image' ? '▧' : item.kind === 'video' ? '▶' : '♫'}</span><span className="mt-0.5 text-[8px] font-black">{t(`video.arkSeedance.kind.${item.kind}`)}</span></div>}
          <div className="min-w-0 flex-1"><div className="flex items-center gap-2"><div className="truncate text-ui-body font-black text-text-main/70">{item.name || item.id}</div><span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black ${status.className}`}>{status.label}</span></div><div className="mt-1 truncate font-mono text-[9px] text-text-main/30">{item.id}</div>{item.status === 'Processing' && <div className="mt-1 text-[9px] text-yellow-200/65">系统每8秒自动刷新处理状态</div>}{item.status === 'Failed' && <div className="mt-1 break-words text-[9px] text-red-300/80">{[item.errorCode, item.errorMessage].filter(Boolean).join(' · ') || '方舟预处理失败，请更换符合要求的图片后重新上传'}</div>}</div>
        </div>
        <div className="mt-3 grid grid-cols-[1fr_1fr_auto] gap-2"><button type="button" disabled={!active || added || referenceCount >= MAX_ASSETS} onClick={() => onAdd(item, false)} className="min-h-8 rounded-btn border-line border-secondary/25 px-2 text-ui-caption font-black text-secondary disabled:opacity-35">{added ? t('video.arkSeedance.alreadyAdded') : active ? t('video.arkSeedance.addReference') : '等待可用'}</button><button type="button" onClick={() => onAdd(item, true)} disabled={!active || (referenceCount >= MAX_ASSETS && !added)} className="min-h-8 rounded-btn bg-secondary px-2 text-ui-caption font-black text-white disabled:opacity-35">@ {active ? t('video.arkSeedance.mentionPrompt') : '不可使用'}</button><button type="button" aria-label={`删除素材 ${item.name || item.id}`} title="永久删除云端素材" disabled={mutating} onClick={() => onDeleteAsset(item)} className="min-h-8 rounded-btn border-line border-red-400/25 px-2.5 text-ui-caption font-black text-red-300 disabled:opacity-35">删除</button></div>
      </article>;
    })}</div>}
  </div>;
}

function ArkTaskCard({ task, activeKeyFingerprint, onRetrySave }: { task: ArkGenerationTask; activeKeyFingerprint: string; onRetrySave: () => void }) {
  const { t } = useI18n();
  const keyMatches = Boolean(activeKeyFingerprint && task.keyFingerprint === activeKeyFingerprint);
  const statusClass = task.status === 'success'
    ? 'border-green-400/20 bg-green-400/5 text-green-300'
    : task.status === 'failed'
      ? 'border-red-400/20 bg-red-400/5 text-red-300'
      : task.status === 'retrying'
        ? 'border-yellow-400/20 bg-yellow-400/5 text-yellow-300'
        : 'border-secondary/20 bg-secondary/5 text-secondary';
  return <article className="overflow-hidden rounded-btn border-line border-border-line/15 bg-bg-panel/45">
    <div className="flex items-start justify-between gap-2 p-2.5"><div className="min-w-0"><div className="truncate font-mono text-[9px] text-text-main/30" title={task.taskId}>{task.taskId}</div><div className="mt-1 line-clamp-2 text-ui-caption leading-4 text-text-main/60" title={task.prompt}>{task.prompt || t('video.arkSeedance.noPrompt')}</div></div><span className={`shrink-0 rounded-ui-pill border-line px-2 py-0.5 text-[9px] font-black ${statusClass}`}>{t(`video.arkSeedance.taskStatus.${task.status}`)}</span></div>
    <div className="flex flex-wrap gap-x-2 gap-y-1 border-t-line border-border-line/10 px-2.5 py-2 text-[9px] text-text-main/35"><span>{task.model}</span><span>{task.ratio}</span><span>{task.duration}s</span>{task.webSearch && <span>🌐 {t('video.arkSeedance.webSearch')}</span>}</div>
    {!keyMatches && !task.providerTerminal && <div className="border-t-line border-yellow-400/10 bg-yellow-400/5 px-2.5 py-2 text-[9px] text-yellow-300">{t('video.arkSeedance.keyMismatchPaused')}</div>}
    {task.error && <div className={`border-t-line px-2.5 py-2 text-[9px] leading-4 ${task.status === 'retrying' ? 'border-yellow-400/10 text-yellow-300' : 'border-red-400/10 text-red-300'}`}>{task.error}</div>}
    {task.saveStatus === 'saving' && <div className="border-t-line border-secondary/10 px-2.5 py-2 text-[9px] text-secondary">{t('video.arkSeedance.savingVideo')}</div>}
    {task.localFilePath && <div className="truncate border-t-line border-green-400/10 px-2.5 py-2 font-mono text-[9px] text-green-300" title={task.localFilePath}>{t('video.arkSeedance.savedTo')} {task.localFilePath}</div>}
    {task.saveStatus === 'failed' && <div className="flex items-center justify-between gap-2 border-t-line border-red-400/10 px-2.5 py-2"><span className="min-w-0 break-words text-[9px] text-red-300">{task.saveError}</span><button type="button" onClick={onRetrySave} className="shrink-0 rounded border border-red-400/20 px-2 py-1 text-[9px] font-black text-red-200">{t('video.arkSeedance.retrySave')}</button></div>}
    {task.videoUrl && <div className="border-t-line border-border-line/10"><video src={task.videoUrl} controls preload="metadata" playsInline className="aspect-video w-full bg-black object-contain" /><a href={task.videoUrl} target="_blank" rel="noreferrer" className="block px-2.5 py-2 text-center text-ui-caption font-black text-green-300 hover:bg-white/5">{t('video.arkSeedance.openVideo')}</a></div>}
  </article>;
}

function Modal({ title, desc, onClose, children }: { title: string; desc: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div role="dialog" aria-modal="true" aria-label={title} className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-panel border-line border-secondary/25 bg-bg-panel p-4 shadow-2xl custom-scrollbar"><div className="mb-3 flex items-start justify-between gap-3"><div><h3 className="text-base font-black text-text-main">{title}</h3><p className="mt-1 text-ui-caption text-text-main/40">{desc}</p></div><button type="button" onClick={onClose} className="rounded-full border border-border-line/20 px-2 py-1 text-ui-body text-text-main/45 hover:text-text-main">×</button></div>{children}</div></div>;
}

function SectionTitle({ title, desc }: { title: string; desc: string }) {
  return <div><h3 className="text-ui-body font-black tracking-wide text-text-main/80">{title}</h3><p className="mt-1 text-ui-caption leading-4 text-text-main/35">{desc}</p></div>;
}

function CompactSelect({ label, value, options, onChange }: { label: string; value: string; options: [string, string][]; onChange: (value: string) => void }) {
  return <label className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2"><span className="block text-ui-caption font-bold text-text-main/55">{label}</span><select value={value} onChange={event => onChange(event.target.value)} className="mt-1 min-h-ui-control w-full rounded border border-border-line/15 bg-bg-input px-2 text-ui-body text-text-main outline-none focus:border-secondary/40">{options.map(([optionValue, optionLabel]) => <option key={optionValue} value={optionValue}>{optionLabel}</option>)}</select></label>;
}

function ToggleControl({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <label className="flex min-h-[62px] cursor-pointer items-center justify-between gap-2 rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-2"><span className="text-ui-caption font-bold text-text-main/55">{label}</span><input type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} className="h-4 w-4 accent-secondary" /></label>;
}
