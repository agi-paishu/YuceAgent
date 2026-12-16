// RightPanel: Global parameters panel (model selection, count, aspect ratio, save path)

import type { ApiConfig, GenerationMode, ThemeId } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { getDefaultSavePath, openFolderDialog, openFolderInExplorer } from '../../utils/tauri-bridge';
import { WEB_UI_FLAGS } from '../../config/runtime';
import { IMAGE_RESOLUTIONS, getSupportedAspectRatios } from '../../utils/gpt-image-size';
import { useI18n } from '../../i18n';
import LanguageSelect from '../i18n/LanguageSelect';
import ThemeSelect from './ThemeSelect';

interface RightPanelProps {
  apiConfig: ApiConfig;
  selectedImageModel: string;
  selectedTextModel: string;
  selectedVideoModel: string;
  theme: ThemeId;
  imageCount: number;
  generationMode: GenerationMode;
  aspectRatio: string;
  savePath: string;
  onImageModelChange: (model: string) => void;
  onTextModelChange: (model: string) => void;
  onVideoModelChange: (model: string) => void;
  onThemeChange: (theme: ThemeId) => void;
  onImageCountChange: (count: number) => void;
  onGenerationModeChange: (mode: GenerationMode) => void;
  onAspectRatioChange: (ratio: string) => void;
  onSavePathChange: (path: string) => void;
  onSavePathOpen?: (path: string) => void;
  balanceAvailableText?: string;
  balanceTotalText?: string;
  balanceUnlimited?: boolean;
  onBalanceDetailOpen?: () => void;
  resolution?: string;
  onResolutionChange?: (res: string) => void;
}

export default function RightPanel({
  apiConfig, selectedImageModel, selectedTextModel, selectedVideoModel,
  theme, imageCount, generationMode, aspectRatio, savePath,
  onImageModelChange, onTextModelChange, onVideoModelChange,
  onThemeChange, onImageCountChange, onGenerationModeChange, onAspectRatioChange, onSavePathChange,
  onSavePathOpen,
  balanceAvailableText = '--',
  balanceTotalText = '--',
  balanceUnlimited = false,
  onBalanceDetailOpen,
  resolution = '2K', onResolutionChange,
}: RightPanelProps) {
  const { t } = useI18n();
  const supportedRatios = getSupportedAspectRatios(selectedImageModel);

  const handlePickFolder = async () => {
    if (isTauri()) {
      const folder = await openFolderDialog();
      if (folder) onSavePathChange(folder);
    }
  };

  const handleOpenFolder = async () => {
    const path = savePath.trim();
    if (path) {
      if (onSavePathOpen) {
        await onSavePathOpen(path);
        return;
      }
      await openFolderInExplorer(path);
      return;
    }
    const defaultPath = await getDefaultSavePath();
    if (defaultPath && onSavePathOpen) {
      await onSavePathOpen(defaultPath);
      return;
    }
    if (defaultPath) {
      await openFolderInExplorer(defaultPath);
    }
  };

  return (
    <div className="w-[292px] 2xl:w-[340px] shrink-0 border-line border-primary/20 rounded-panel bg-bg-panel/80 flex flex-col shadow-panel relative min-h-0 transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="p-4 2xl:p-5 flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="border-b-line border-primary/30 pb-4 2xl:pb-5 mb-4 2xl:mb-5 shrink-0 transition-colors">
          <div className="mb-3 grid grid-cols-2 gap-2">
            <div className="min-w-0">
              <ThemeSelect theme={theme} onThemeChange={onThemeChange} />
            </div>
            <div className="min-w-0">
              <LanguageSelect />
            </div>
          </div>
          <div className="min-w-0 w-full">
            <div className="text-ui-title-sm 2xl:text-ui-title-md font-black tracking-normal leading-tight">
              {balanceUnlimited ? (
                <span className="text-secondary flex items-center justify-between gap-3 min-w-0">
                  <span className="min-w-0 truncate">{t('rightPanel.usage.label')}: <span className="text-emerald-400">{t('rightPanel.usage.unlimited')}</span></span>
                  {onBalanceDetailOpen ? (
                    <button
                      type="button"
                      onClick={onBalanceDetailOpen}
                      className="shrink-0 rounded-ui-md border-line border-secondary/20 bg-secondary/10 px-3.5 py-2 text-ui-label 2xl:text-ui-title-sm font-black text-secondary hover:bg-secondary/20"
                    >
                      {t('rightPanel.usage.bill')}
                    </button>
                  ) : null}
                </span>
              ) : (
                <span className="flex items-center justify-between gap-3 min-w-0">
                  <span className="min-w-0 truncate text-secondary">
                    {t('rightPanel.usage.label')}: <span className="text-emerald-400">{balanceAvailableText}</span> / {balanceTotalText}
                  </span>
                  {onBalanceDetailOpen ? (
                    <button
                      type="button"
                      onClick={onBalanceDetailOpen}
                      className="shrink-0 rounded-ui-md border-line border-secondary/20 bg-secondary/10 px-3.5 py-2 text-ui-label 2xl:text-ui-title-sm font-black text-secondary hover:bg-secondary/20"
                    >
                      {t('rightPanel.usage.bill')}
                    </button>
                  ) : null}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-4 2xl:gap-5 pr-1.5 min-h-0">
          {/* Image Model */}
          <div className="flex flex-col gap-2 shrink-0">
            <label className="text-ui-label font-black text-primary tracking-normal transition-colors">{t('rightPanel.imageModel')}</label>
            <select
              value={selectedImageModel}
              onChange={(e) => onImageModelChange(e.target.value)}
              className="min-h-ui-control-lg bg-bg-input border-line border-border-line/20 rounded-ui-md px-4 py-3 text-text-main/92 font-sans text-ui-caption 2xl:text-ui-label tracking-normal outline-none focus:border-primary transition-colors appearance-none cursor-pointer shadow-panel"
            >
              {apiConfig.imageModel.split(',').map(m => m.trim()).filter(Boolean).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </div>

          {/* Text Model */}
          <div className="flex flex-col gap-2 shrink-0">
            <label className="text-ui-label font-black text-secondary tracking-normal transition-colors">{t('rightPanel.textModel')}</label>
            <select
              value={selectedTextModel}
              onChange={(e) => onTextModelChange(e.target.value)}
              className="min-h-ui-control-lg bg-bg-input border-line border-border-line/20 rounded-ui-md px-4 py-3 text-text-main/92 font-sans text-ui-caption 2xl:text-ui-label tracking-normal outline-none focus:border-secondary transition-colors appearance-none cursor-pointer shadow-panel"
            >
              {apiConfig.textModel.split(',').map(m => m.trim()).filter(Boolean).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </div>

          {/* Video Model */}
          <div className="flex flex-col gap-2 shrink-0">
            <label className="text-ui-label font-black text-tertiary tracking-normal transition-colors">{t('rightPanel.videoModel')}</label>
            <select
              value={selectedVideoModel}
              onChange={(e) => onVideoModelChange(e.target.value)}
              className="min-h-ui-control-lg bg-bg-input border-line border-border-line/20 rounded-ui-md px-4 py-3 text-text-main/92 font-sans text-ui-caption 2xl:text-ui-label tracking-normal outline-none focus:border-tertiary transition-colors appearance-none cursor-pointer shadow-panel"
            >
              {apiConfig.videoModel.split(',').map(m => m.trim()).filter(Boolean).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </div>

          {/* Count slider */}
          <div className="flex flex-col gap-2 shrink-0 mt-0.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-ui-label font-black text-text-main/75 tracking-normal transition-colors">
                {t('rightPanel.count')}
              </label>
              <div className="flex items-center rounded-ui-md border-line border-border-line/20 bg-bg-input/80 overflow-hidden text-ui-micro 2xl:text-ui-caption font-bold">
                {([
                  { value: 'single', label: t('rightPanel.modes.single') },
                  { value: 'concurrent', label: t('rightPanel.modes.concurrent') },
                ] as const).map(item => {
                  return (
                    <button
                      key={item.value}
                      type="button"
                      title={t('rightPanel.modes.switchTitle', { mode: item.label })}
                      onClick={() => onGenerationModeChange(item.value)}
                      className={`min-h-ui-control-sm px-2.5 border-r-line border-border-line/10 last:border-r-0 transition-colors ${
                        generationMode === item.value
                          ? 'bg-primary/20 text-primary'
                          : 'text-text-main/45 hover:bg-white/5'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="min-h-ui-control-lg flex items-center gap-3 bg-bg-input border-line border-border-line/10 rounded-ui-md py-3.5 px-4 shadow-panel transition-colors">
              <input
                type="range" min="1" max="10" value={imageCount}
                onChange={(e) => onImageCountChange(parseInt(e.target.value))}
                className="flex-1 h-1.5 bg-border-line/20 rounded-btn appearance-none cursor-pointer accent-[var(--color-primary)]"
              />
              <span className="text-ui-label font-black text-text-main min-w-[24px] text-right">{imageCount}</span>
            </div>
          </div>

          {/* Aspect ratio */}
          <div className="flex flex-col gap-2 shrink-0 mt-0.5">
            <label className="text-ui-label font-black text-text-main/75 tracking-normal transition-colors">{t('rightPanel.aspectRatio')}</label>
            <div className="grid grid-cols-3 bg-bg-input rounded-ui-md border-line border-border-line/20 overflow-hidden text-ui-caption font-black tracking-normal shadow-panel transition-colors shrink-0">
              {supportedRatios.map(ratio => (
                <button
                  key={ratio}
                  onClick={() => onAspectRatioChange(ratio)}
                  title={t('rightPanel.chooseRatio', { ratio })}
                  className={`min-h-[46px] border-r-line border-b-line border-border-line/10 transition-colors ${
                    aspectRatio === ratio
                      ? 'bg-secondary/20 text-secondary shadow-btn'
                      : 'text-text-main/40 hover:bg-white/5'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </div>

          {/* Resolution */}
          <div className="flex flex-col gap-2 shrink-0 mt-0.5">
            <label className="text-ui-label font-black text-text-main/75 tracking-normal transition-colors">{t('rightPanel.resolution')}</label>
            <div className="flex bg-bg-input rounded-ui-md border-line border-border-line/20 overflow-hidden text-ui-label font-black tracking-normal shadow-panel transition-colors shrink-0">
              {IMAGE_RESOLUTIONS.map(res => (
                <button
                  key={res}
                  onClick={() => onResolutionChange?.(res)}
                  className={`min-h-ui-control-lg flex-1 transition-colors ${resolution === res ? 'bg-secondary/20 text-secondary shadow-btn' : 'text-text-main/45 hover:bg-white/5'}`}
                >
                  {res}
                </button>
              ))}
            </div>
          </div>

          {!WEB_UI_FLAGS.hideLocalPaths && (
            <>
              {/* Save path */}
              <div className="flex flex-col gap-2 shrink-0 mt-0.5">
                <label className="text-ui-label font-black text-text-main/75 tracking-normal transition-colors">{t('rightPanel.savePath.label')}</label>
                <div className="flex items-stretch gap-2 min-w-0">
                  <input
                    type="text"
                    value={savePath}
                    onChange={(e) => onSavePathChange(e.target.value)}
                    className="min-h-ui-control-lg min-w-0 flex-1 bg-bg-input border-line border-border-line/20 rounded-ui-md px-4 py-3 text-text-main/82 text-ui-caption font-sans outline-none focus:border-primary/50 transition-colors truncate"
                    placeholder={isTauri() ? t('rightPanel.savePath.selectPlaceholder') : t('rightPanel.savePath.browserPlaceholder')}
                  />
                  {isTauri() && (
                    <div className="flex w-[58px] shrink-0 flex-col gap-1.5">
                      <button
                        onClick={handlePickFolder}
                        className="min-h-[34px] w-full rounded-ui-md bg-bg-input border-line border-border-line/20 text-text-main/55 hover:text-primary text-ui-caption transition-colors"
                        title={t('rightPanel.savePath.chooseFolder')}
                      >
                        📁
                      </button>
                      <button
                        onClick={handleOpenFolder}
                        className="min-h-[34px] w-full rounded-ui-md bg-bg-input border-line border-border-line/20 text-text-main/55 hover:text-secondary text-ui-caption font-bold transition-colors"
                        title={t('rightPanel.savePath.openFolder')}
                      >
                        {t('rightPanel.savePath.open')}
                      </button>
                    </div>
                  )}
                </div>
              </div>

            </>
          )}
        </div>
      </div>
    </div>
  );
}
