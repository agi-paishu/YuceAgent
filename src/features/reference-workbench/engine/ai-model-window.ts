import { isTauri } from '../../../hooks/usePlatform';
import { BRAND } from '../../../config/brand';
import { requestSelectGeneratedPropAsset } from './ai-prop-generator';

const AI_MODEL_WINDOW_LABEL = 'reference-ai-model';

const buildWindowUrl = (assetId?: string) => {
  const params = new URLSearchParams({ referenceAiModel: '1' });
  if (assetId) params.set('assetId', assetId);
  return `/?${params.toString()}`;
};

export const openReferenceAiModelWindow = async (assetId?: string): Promise<boolean> => {
  const url = buildWindowUrl(assetId);

  if (!isTauri()) {
    const opened = window.open(url, AI_MODEL_WINDOW_LABEL, 'width=1180,height=780,resizable=yes,scrollbars=no');
    opened?.focus();
    return Boolean(opened);
  }

  try {
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const existed = await WebviewWindow.getByLabel(AI_MODEL_WINDOW_LABEL);
    if (existed) {
      await existed.show();
      await existed.setFocus();
      if (assetId) requestSelectGeneratedPropAsset(assetId);
      return true;
    }

    const windowRef = new WebviewWindow(AI_MODEL_WINDOW_LABEL, {
      url,
      title: `${BRAND.appName} - AI 生成模型`,
      width: 1180,
      height: 780,
      minWidth: 980,
      minHeight: 640,
      resizable: true,
      fullscreen: false,
      decorations: true,
      focus: true,
    });

    return await new Promise<boolean>(resolve => {
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      windowRef.once('tauri://created', () => finish(true));
      windowRef.once('tauri://error', () => finish(false));
      window.setTimeout(() => finish(true), 1000);
    });
  } catch {
    return false;
  }
};
