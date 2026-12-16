import { isTauri } from '../hooks/usePlatform';
import { BRAND } from '../config/brand';
import { logRuntime } from './runtime-logger';

const RUNTIME_LOG_WINDOW_LABEL = 'runtime-logs';

export const openRuntimeLogWindow = async (): Promise<boolean> => {
  if (!isTauri()) return false;

  try {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existed = await WebviewWindow.getByLabel(RUNTIME_LOG_WINDOW_LABEL);
    if (existed) {
      await existed.show();
      await existed.setFocus();
      logRuntime('system', 'debug', '聚焦已有详细日志独立窗口');
      return true;
    }

    const windowRef = new WebviewWindow(RUNTIME_LOG_WINDOW_LABEL, {
      url: '/?runtimeLogs=1',
      title: `${BRAND.appName} - 详细运行日志`,
      width: 1120,
      height: 760,
      minWidth: 900,
      minHeight: 620,
      resizable: true,
      fullscreen: false,
      decorations: true,
      focus: true,
    });

    windowRef.once('tauri://created', () => {
      logRuntime('system', 'info', '详细日志独立窗口已打开');
    });
    windowRef.once('tauri://error', event => {
      logRuntime('system', 'error', '详细日志独立窗口打开失败', String(event.payload || 'unknown'));
    });
    return true;
  } catch (error) {
    logRuntime('system', 'error', '详细日志独立窗口打开异常', error instanceof Error ? error.message : String(error));
    return false;
  }
};
