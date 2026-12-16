// Platform detection hook: detect Web vs Tauri environment

/**
 * Check if running inside Tauri desktop app
 */
export const isTauri = (): boolean => {
  return '__TAURI__' in window || '__TAURI_INTERNALS__' in window;
};

/**
 * Get current platform info
 */
export const getPlatformInfo = () => ({
  isTauri: isTauri(),
  isWeb: !isTauri(),
  userAgent: navigator.userAgent,
});
