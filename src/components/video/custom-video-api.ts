import { isTauri } from '../../hooks/usePlatform';

export type VideoRelayHealth = {
  available: boolean;
  status: number;
  message: string;
};

export type VideoRelayUploadResponse = {
  hash: string;
  url: string;
  fileType: string;
  duplicate: boolean;
  deleteUrl?: string;
  verified: boolean;
};

export type ReplicationProjectCreateResponse = {
  projectId: string;
  projectRoot: string;
  sourceVideoPath: string;
  relaySourcePath: string;
  productImagePaths: string[];
  durationSeconds: number;
  analysisDurationSeconds: number;
};

export type ReplicationFrameCandidateResponse = {
  id: string;
  shotId: string;
  filePath: string;
  timestampSeconds: number;
  sharpness: number;
  selected: boolean;
};

export type ReplicationComposeResponse = {
  filePath: string;
  fileName: string;
  durationSeconds: number;
};

export type VideoGenerationSubmitResponse = {
  taskId: string;
  raw: unknown;
};

export type ArkSeedanceCredentialState = {
  configured: boolean;
  keySuffix: string;
  keyFingerprint: string;
  endpoint: string;
  assetConfigured: boolean;
  accessKeySuffix: string;
  assetKeyFingerprint: string;
  projectName: string;
  assetEndpoint: string;
};

export type ArkSeedanceCloudGroup = {
  id: string;
  name: string;
  description: string;
  groupType: 'LivenessFace' | 'AIGC' | string;
  projectName: string;
};

export type ArkSeedanceCloudAsset = {
  id: string;
  name: string;
  groupId: string;
  groupType: 'LivenessFace' | 'AIGC' | string;
  assetType: 'Image' | 'Video' | 'Audio' | string;
  status: 'Active' | 'Processing' | 'Failed' | string;
  previewUrl: string;
  projectName: string;
  errorCode: string;
  errorMessage: string;
};

export type ArkSeedanceCloudCreateResponse = {
  id: string;
};

export type ArkSeedanceCloudGroupClearResponse = {
  deletedIds: string[];
  failures: Array<{ id: string; message: string }>;
};

export type ArkSeedanceCloudCatalog = {
  groups: ArkSeedanceCloudGroup[];
  assets: ArkSeedanceCloudAsset[];
  projectName: string;
};

export type ArkSeedanceSubmitResponse = {
  taskId: string;
  raw: unknown;
};

export type VideoResultDownloadResponse = {
  filePath: string;
  fileName: string;
  bytesWritten: number;
};

export type SeedanceAssetDetail = {
  localAssetId: number;
  assetId: string;
  assetName: string;
  assetType: string;
  groupName: string;
  vendorUrl: string;
  status: number;
  vendorStatus: string;
};

export type SeedanceCloudGroup = {
  id: string;
  name: string;
  description: string;
  groupType: string;
  projectName: string;
};

export type SeedanceCloudAsset = {
  id: string;
  name: string;
  assetType: string;
  status: string;
  url: string;
  createdTime: string;
};

export type SeedanceCloudAssetList = {
  items: SeedanceCloudAsset[];
  totalCount: number;
  nextPageToken: string;
};

async function invokeCommand<T>(command: string, request?: unknown): Promise<T> {
  if (!isTauri()) {
    throw new Error('视频生成与图片中转需要在桌面开发模式中使用');
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(command, request === undefined ? undefined : { request });
}

const fileToBase64Payload = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(new Error(`${file.name} 读取失败，请重新选择文件`));
  reader.onload = () => {
    if (typeof reader.result !== 'string') {
      reject(new Error(`${file.name} 无法转换为上传数据`));
      return;
    }
    const separatorIndex = reader.result.indexOf(',');
    if (separatorIndex < 0 || separatorIndex === reader.result.length - 1) {
      reject(new Error(`${file.name} 无法转换为有效的 Base64 数据`));
      return;
    }
    resolve(reader.result.slice(separatorIndex + 1));
  };
  reader.readAsDataURL(file);
});

export const checkVideoRelay = () => invokeCommand<VideoRelayHealth>('check_video_relay');

export const uploadVideoRelay = async (file: File) => invokeCommand<VideoRelayUploadResponse>(
  'upload_video_relay',
  {
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    dataBase64: await fileToBase64Payload(file),
  },
);

export const uploadVideoRelayPath = (filePath: string, mimeType?: string) => invokeCommand<VideoRelayUploadResponse>(
  'upload_video_relay_path',
  { filePath, mimeType },
);

export const createVideoReplicationProject = (request: {
  outputDir: string;
  sourceVideoPath: string;
  productImagePaths: string[];
  trimStartSeconds: number;
  trimEndSeconds: number;
}) => invokeCommand<ReplicationProjectCreateResponse>('video_replication_project_create', request);

export const saveVideoReplicationProject = (projectRoot: string, project: unknown) => invokeCommand<void>(
  'video_replication_project_save',
  { projectRoot, project },
);

export const loadVideoReplicationProject = (projectRoot: string) => invokeCommand<unknown>(
  'video_replication_project_load',
  { projectRoot },
);

export const listVideoReplicationProjects = (outputDir: string) => invokeCommand<unknown[]>(
  'video_replication_project_list',
  { outputDir },
);

export const extractVideoReplicationFrames = (request: {
  projectRoot: string;
  videoPath: string;
  shots: Array<{ shotId: string; startSeconds: number; endSeconds: number; candidateTimesSeconds?: number[] }>;
}) => invokeCommand<ReplicationFrameCandidateResponse[]>('video_replication_extract_frames', request);

export const composeVideoReplication = (request: {
  projectRoot: string;
  projectId: string;
  aspectRatio: string;
  videoResolution: string;
  segments: Array<{ shotId: string; filePath: string; durationSeconds: number }>;
  transcript: Array<{ shotId: string; startSeconds: number; endSeconds: number; text: string }>;
}) => invokeCommand<ReplicationComposeResponse>('video_replication_compose', request);

export const submitVideoGeneration = (request: {
  endpoint: string;
  apiKey: string;
  apiId: string;
  params: Record<string, unknown>;
  requestId?: string;
}) => invokeCommand<VideoGenerationSubmitResponse>('submit_video_generation', request);

export const queryVideoGeneration = (request: {
  endpoint: string;
  apiKey: string;
  taskId: string;
}) => invokeCommand<Record<string, unknown>>('query_video_generation', request);

export const downloadGeneratedVideo = (request: {
  videoUrl: string;
  outputDir: string;
  taskId: string;
  filePrefix?: string;
}) => invokeCommand<VideoResultDownloadResponse>('download_generated_video', request);

export const allowMediaPreview = (path: string) => invokeCommand<string>('allow_media_preview', { path });

export const getSeedanceAssetDetail = (request: {
  endpoint: string;
  apiKey: string;
  localAssetId: number;
}) => invokeCommand<SeedanceAssetDetail>('get_seedance_asset_detail', request);

export const getSeedanceCloudGroup = (request: {
  endpoint: string;
  apiKey: string;
  groupId: string;
  projectName?: string;
}) => invokeCommand<SeedanceCloudGroup>('get_seedance_cloud_group', request);

export const listSeedanceCloudAssets = (request: {
  endpoint: string;
  apiKey: string;
  groupId: string;
  projectName?: string;
  pageSize?: number;
  pageToken?: string;
  name?: string;
}) => invokeCommand<SeedanceCloudAssetList>('list_seedance_cloud_assets', request);

export const getArkSeedanceCredentialState = () => invokeCommand<ArkSeedanceCredentialState>(
  'get_ark_seedance_credential_state',
);

export const saveArkSeedanceCredential = (apiKey: string) => invokeCommand<ArkSeedanceCredentialState>(
  'save_ark_seedance_credential',
  { apiKey },
);

export const clearArkSeedanceCredential = () => invokeCommand<ArkSeedanceCredentialState>(
  'clear_ark_seedance_credential',
);

export const saveArkSeedanceAssetCredential = (request: {
  accessKeyId: string;
  secretAccessKey: string;
  projectName: string;
}) => invokeCommand<ArkSeedanceCredentialState>('save_ark_seedance_asset_credential', request);

export const clearArkSeedanceAssetCredential = () => invokeCommand<ArkSeedanceCredentialState>(
  'clear_ark_seedance_asset_credential',
);

export const listArkSeedanceCloudCatalog = (groupType?: 'LivenessFace' | 'AIGC') => invokeCommand<ArkSeedanceCloudCatalog>(
  'list_ark_seedance_cloud_catalog',
  { groupType },
);

export const createArkSeedanceAigcGroup = (request: { name: string; description?: string }) => invokeCommand<ArkSeedanceCloudCreateResponse>(
  'create_ark_seedance_aigc_group',
  request,
);

export const createArkSeedanceAigcAsset = (request: { groupId: string; url: string; name?: string }) => invokeCommand<ArkSeedanceCloudCreateResponse>(
  'create_ark_seedance_aigc_asset',
  request,
);

export const deleteArkSeedanceAigcAsset = (id: string) => invokeCommand<void>(
  'delete_ark_seedance_aigc_asset',
  { id },
);

export const clearArkSeedanceAigcGroup = (groupId: string) => invokeCommand<ArkSeedanceCloudGroupClearResponse>(
  'clear_ark_seedance_aigc_group',
  { groupId },
);

export const submitArkSeedanceTask = (request: {
  requestId: string;
  model: string;
  prompt: string;
  references: Array<{ kind: 'image' | 'video' | 'audio'; url: string }>;
  generateAudio: boolean;
  ratio: string;
  duration: number;
  webSearch: boolean;
}) => invokeCommand<ArkSeedanceSubmitResponse>('submit_ark_seedance_task', request);

export const queryArkSeedanceTask = (taskId: string) => invokeCommand<Record<string, unknown>>(
  'query_ark_seedance_task',
  { taskId },
);
