import type { ApiConfig } from '../types';

const trimEnv = (value: string | undefined, fallback: string) => {
  const normalized = value?.trim();
  return normalized ? normalized : fallback;
};

export const WEB_DEMO_MODE = import.meta.env.VITE_WEB_DEMO === 'true';
export const FIXED_VIDEO_MATERIAL_ENDPOINT = 'https://model.jdcloud.com/joycreator/openApi';
export const DEFAULT_VIDEO_MATERIAL_MODEL = 'HappyHorse-1.1';

export const DEFAULT_RUNTIME_CONFIG: ApiConfig = {
  endpoint: trimEnv(import.meta.env.VITE_DEFAULT_API_ENDPOINT, ''),
  apiKey: trimEnv(import.meta.env.VITE_DEFAULT_API_KEY, ''),
  textModel: trimEnv(import.meta.env.VITE_DEFAULT_TEXT_MODEL, ''),
  imageEndpoint: trimEnv(import.meta.env.VITE_DEFAULT_IMAGE_API_ENDPOINT, trimEnv(import.meta.env.VITE_DEFAULT_API_ENDPOINT, '')),
  imageApiKey: trimEnv(import.meta.env.VITE_DEFAULT_IMAGE_API_KEY, trimEnv(import.meta.env.VITE_DEFAULT_API_KEY, '')),
  imageModel: trimEnv(import.meta.env.VITE_DEFAULT_IMAGE_MODEL, ''),
  videoEndpoint: trimEnv(import.meta.env.VITE_DEFAULT_VIDEO_API_ENDPOINT, ''),
  videoApiKey: trimEnv(import.meta.env.VITE_DEFAULT_VIDEO_API_KEY, ''),
  videoModel: trimEnv(import.meta.env.VITE_DEFAULT_VIDEO_MODEL, ''),
  videoMaterialEndpoint: FIXED_VIDEO_MATERIAL_ENDPOINT,
  videoMaterialApiKey: trimEnv(import.meta.env.VITE_DEFAULT_VIDEO_MATERIAL_API_KEY, ''),
  videoMaterialModel: DEFAULT_VIDEO_MATERIAL_MODEL,
  agentModel: trimEnv(import.meta.env.VITE_DEFAULT_AGENT_MODEL, trimEnv(import.meta.env.VITE_DEFAULT_TEXT_MODEL, '')),
};

export const WEB_UI_FLAGS = {
  hideLocalPaths: WEB_DEMO_MODE,
  browserDownloadOnly: WEB_DEMO_MODE,
};

export const APP_VERSION = trimEnv(import.meta.env.VITE_APP_VERSION, '0.0.0');
