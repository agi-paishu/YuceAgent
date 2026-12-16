/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WEB_DEMO?: string;
  readonly VITE_DEFAULT_API_ENDPOINT?: string;
  readonly VITE_DEFAULT_API_KEY?: string;
  readonly VITE_DEFAULT_VIDEO_API_ENDPOINT?: string;
  readonly VITE_DEFAULT_VIDEO_API_KEY?: string;
  readonly VITE_DEFAULT_VIDEO_MATERIAL_API_KEY?: string;
  readonly VITE_DEFAULT_TEXT_MODEL?: string;
  readonly VITE_DEFAULT_IMAGE_MODEL?: string;
  readonly VITE_DEFAULT_VIDEO_MODEL?: string;
  readonly VITE_DEFAULT_AGENT_MODEL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
