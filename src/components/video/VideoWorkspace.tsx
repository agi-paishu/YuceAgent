import { useEffect, useState } from 'react';
import { callImageViaProxy, callTextViaProxy } from '../../utils/api';
import { useRef } from 'react';
import { isTauri } from '../../hooks/usePlatform';
import { runBackendImageBatch, runBackendTextGeneration, toTauriFileUrl } from '../../utils/tauri-bridge';
import { cancelBackendTextGeneration, stopBackendImageBatch } from '../../utils/tauri-bridge';
import { logRuntime } from '../../utils/runtime-logger';
import {
  buildStoryboardPrompt,
  buildVideoScriptPrompt,
  DEFAULT_ANALYZE_PROMPT,
  DEFAULT_SCRIPT_PROMPT,
  DEFAULT_STORYBOARD_PROMPT,
  estimatePromptTokens,
  SCRIPT_PROMPT_STORAGE_KEY,
  STORYBOARD_PROMPT_STORAGE_KEY,
} from './prompts';
import type { ApiConfig, ImageOutputFormat, ImageQuality, LabelMode } from '../../types';
import VideoAnalyzePanel from './VideoAnalyzePanel';
import CustomVideoPanel from './CustomVideoPanel';
import ArkSeedancePanel from './ArkSeedancePanel';
import HappyHorseMaterialPanel from './HappyHorseMaterialPanel';
import VideoReplicationPanel from './VideoReplicationPanel';
import VideoGeneratePanel from './VideoGeneratePanel';
import { isVideoTabInDevelopment, VIDEO_DEVELOPMENT_MESSAGE, type VideoBreakdownSummary, type VideoScriptDraft, type VideoScriptSource, type VideoStoryboardRecord, type VideoTimelineRow, type VideoWorkspaceTab } from './types';
import {
  SCENE_BACKGROUND_OPTIONS,
  SUBTITLE_MODE_OPTIONS,
  VIDEO_LANGUAGE_OPTIONS,
  buildBreakdownPayload,
  buildLabeledProductImages,
  buildStoryboardScriptPayload,
  buildStoryboardVideoPrompt,
  createId,
  extractJsonObject,
  extractStoryboardImagePrompt,
  getScriptDurationSeconds,
  isCanceledError,
  normalizeScriptDraft,
  normalizeShotTiming,
  readStoredPrompt,
  resolveShotCount,
  type ProductImagePreview,
} from './workspace-logic';

interface VideoWorkspaceProps {
  apiConfig: ApiConfig;
  textModel: string;
  imageModel: string;
  videoModel: string;
  resolution: string;
  imageQuality: ImageQuality;
  imageOutputFormat: ImageOutputFormat;
  labelMode: LabelMode;
  savePath: string;
  onSavePathChange: (path: string) => void;
  activeTab: VideoWorkspaceTab;
  onTabChange: (tab: VideoWorkspaceTab) => void;
  onOpenModelSettings: () => void;
}

const TABS: { id: VideoWorkspaceTab; label: string; desc: string }[] = [
  { id: 'analyze', label: '视频拆解', desc: '导入高价值视频并逐秒解析' },
  { id: 'script', label: '脚本生成', desc: '替换为新产品并生成复刻脚本' },
  { id: 'generate', label: '视频生成', desc: '分镜图与视频模型生成队列' },
  { id: 'custom', label: 'JD-Seedance', desc: '京东云文生、图生与参考生视频' },
  { id: 'ark', label: '字节-Seedance', desc: '火山方舟 Seedance 2.0' },
  { id: 'material', label: '视频素材生成', desc: 'HappyHorse 自动模式生成素材' },
  { id: 'replication', label: '视频复刻', desc: 'Gemini拆解并逐镜头替换商品' },
];

const ANALYSIS_OPTIONS = [
  { id: 'hook', label: '开头钩子', desc: '前三秒抓人方式' },
  { id: 'hookScore', label: '钩子评分', desc: '开头吸引力评分' },
  { id: 'selling', label: '卖点逻辑', desc: '卖点推进顺序' },
  { id: 'camera', label: '镜头运镜', desc: '景别、转场、运动' },
  { id: 'composition', label: '画面构图', desc: '主体、留白、层次' },
  { id: 'subtitle', label: '字幕口播', desc: '字幕与逐句文案' },
  { id: 'screenText', label: '画面文字拆解', desc: '大字报、贴纸、价格、卖点文字' },
  { id: 'emotion', label: '情绪曲线', desc: '情绪变化与爆点' },
  { id: 'rhythm', label: '节奏密度', desc: '剪辑速度和停顿' },
  { id: 'conversion', label: '转化设计', desc: '促单和行动号召' },
  { id: 'viral', label: '爆点因素', desc: '容易传播原因' },
  { id: 'formula', label: '内容公式', desc: '结构公式抽象' },
];

export default function VideoWorkspace({
  apiConfig,
  textModel,
  imageModel,
  videoModel,
  resolution,
  imageQuality,
  imageOutputFormat,
  labelMode,
  savePath,
  onSavePathChange,
  activeTab,
  onTabChange,
  onOpenModelSettings,
}: VideoWorkspaceProps) {
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [analyzePrompt, setAnalyzePrompt] = useState(DEFAULT_ANALYZE_PROMPT);
  const [scriptPrompt, setScriptPrompt] = useState(() => readStoredPrompt(SCRIPT_PROMPT_STORAGE_KEY, DEFAULT_SCRIPT_PROMPT));
  const [storyboardPrompt, setStoryboardPrompt] = useState(() => readStoredPrompt(STORYBOARD_PROMPT_STORAGE_KEY, DEFAULT_STORYBOARD_PROMPT));
  const [scriptSettingsTab, setScriptSettingsTab] = useState<'script' | 'storyboard'>('script');
  const [videoTaskMode, setVideoTaskMode] = useState<'single' | 'batch'>('single');
  const [frameInterval, setFrameInterval] = useState('smart');
  const [selectedAnalysisOptions, setSelectedAnalysisOptions] = useState<string[]>(ANALYSIS_OPTIONS.map(option => option.id));
  const [timelineRows, setTimelineRows] = useState<VideoTimelineRow[]>([]);
  const [breakdownSummary, setBreakdownSummary] = useState<VideoBreakdownSummary | null>(null);
  const [expandedSegmentIds, setExpandedSegmentIds] = useState<string[]>([]);
  const [scriptSource, setScriptSource] = useState<VideoScriptSource | null>(null);
  const [storyboardHistory, setStoryboardHistory] = useState<VideoStoryboardRecord[]>([]);
  const [currentStoryboardId, setCurrentStoryboardId] = useState('');
  const liveScriptSource: VideoScriptSource | null = timelineRows.length
    ? {
        segments: timelineRows,
        summary: breakdownSummary,
        selectedAnalysisOptions,
        sentAt: scriptSource?.sentAt || '当前视频拆解结果',
      }
    : scriptSource;
  const sendBreakdownToScript = () => {
    setScriptSource({
      segments: timelineRows,
      summary: breakdownSummary,
      selectedAnalysisOptions,
      sentAt: new Date().toLocaleString(),
    });
    onTabChange('script');
  };
  const saveSettingsPrompts = () => {
    if (activeTab === 'script') {
      try {
        window.localStorage.setItem(SCRIPT_PROMPT_STORAGE_KEY, scriptPrompt);
        window.localStorage.setItem(STORYBOARD_PROMPT_STORAGE_KEY, storyboardPrompt);
      } catch (error) {
        console.warn('保存视频脚本提示词失败', error);
      }
    }
    setIsSettingsOpen(false);
  };
  const isStandalonePage = activeTab === 'material' || activeTab === 'ark' || activeTab === 'replication';

  return (
    <div className="flex-1 min-w-0 min-h-0 rounded-panel border-line border-secondary/25 bg-bg-panel/70 shadow-panel overflow-hidden flex flex-col transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
      {!isStandalonePage && <div className="shrink-0 border-b-line border-border-line/15 px-4 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-xl">🎬</span>
            <h2 className="text-lg 2xl:text-xl font-black tracking-widest text-text-main">视频复刻引擎</h2>
          </div>
          <p className="text-[10px] 2xl:text-xs text-text-main/40 mt-1">
            Gemini 视频理解拆解结构，替换新产品后生成脚本、分镜图和视频
          </p>
        </div>
        <button
          onClick={() => setIsSettingsOpen(true)}
          className="shrink-0 px-3 py-2 rounded-btn border-line border-secondary/30 bg-secondary/10 text-xs font-bold text-secondary hover:bg-secondary/20 transition-all"
        >
          设置提示词
        </button>
      </div>}

      {!isStandalonePage && <div className="shrink-0 px-4 py-3 border-b-line border-border-line/10">
        <div className="grid grid-cols-2 xl:grid-cols-5 gap-2">
          {TABS.map(tab => {
            const isDevelopment = isVideoTabInDevelopment(tab.id);
            return (
              <button
                key={tab.id}
                type="button"
                aria-disabled={isDevelopment}
                title={isDevelopment ? VIDEO_DEVELOPMENT_MESSAGE : tab.desc}
                onClick={() => onTabChange(tab.id)}
                className={`rounded-btn border-line p-3 text-left transition-all ${
                  isDevelopment
                    ? 'cursor-not-allowed border-border-line/10 bg-bg-input/25 opacity-50 grayscale'
                    : activeTab === tab.id
                      ? 'border-secondary/45 bg-secondary/15 shadow-btn'
                      : 'border-border-line/15 bg-bg-input/45 hover:border-secondary/30 hover:bg-secondary/8'
                }`}
              >
                <div className={`text-sm font-black ${isDevelopment ? 'text-text-main/40' : activeTab === tab.id ? 'text-secondary' : 'text-text-main/75'}`}>
                  {tab.label}
                </div>
                <div className="text-[10px] text-text-main/35 mt-1 truncate">{isDevelopment ? VIDEO_DEVELOPMENT_MESSAGE : tab.desc}</div>
              </button>
            );
          })}
        </div>
      </div>}

      <div className={`flex-1 min-h-0 overflow-y-auto custom-scrollbar ${isStandalonePage ? 'p-3' : 'p-4'}`}>
        <div className={activeTab === 'analyze' ? 'block min-h-full' : 'hidden'}>
          <VideoAnalyzePanel
            textModel={textModel}
            apiConfig={apiConfig}
            analyzePrompt={analyzePrompt}
            videoTaskMode={videoTaskMode}
            frameInterval={frameInterval}
            timelineRows={timelineRows}
            breakdownSummary={breakdownSummary}
            selectedAnalysisOptions={selectedAnalysisOptions}
            expandedSegmentIds={expandedSegmentIds}
            analysisOptions={ANALYSIS_OPTIONS}
            onVideoTaskModeChange={setVideoTaskMode}
            onFrameIntervalChange={setFrameInterval}
            onSelectedAnalysisOptionsChange={setSelectedAnalysisOptions}
            onTimelineRowsChange={setTimelineRows}
            onBreakdownSummaryChange={setBreakdownSummary}
            onExpandedSegmentIdsChange={setExpandedSegmentIds}
            onSendToScript={sendBreakdownToScript}
          />
        </div>
        <div className={activeTab === 'script' ? 'block min-h-full' : 'hidden'}>
          <ScriptPanel
            apiConfig={apiConfig}
            textModel={textModel}
            imageModel={imageModel}
            resolution={resolution}
            imageQuality={imageQuality}
            imageOutputFormat={imageOutputFormat}
            labelMode={labelMode}
            savePath={savePath}
            scriptSource={scriptSource || liveScriptSource}
            scriptPrompt={scriptPrompt}
            storyboardPrompt={storyboardPrompt}
            onStoryboardGenerated={(record) => {
              setStoryboardHistory(records => [record, ...records.filter(item => item.id !== record.id)].slice(0, 50));
              setCurrentStoryboardId(record.id);
            }}
            onOpenVideoGenerate={() => onTabChange('generate')}
          />
        </div>
        <div className={activeTab === 'generate' ? 'block min-h-full' : 'hidden'}>
          <VideoGeneratePanel
            videoModel={videoModel}
            storyboardHistory={storyboardHistory}
            currentStoryboardId={currentStoryboardId}
            onCurrentStoryboardChange={setCurrentStoryboardId}
          />
        </div>
        <div className={activeTab === 'custom' ? 'block min-h-full' : 'hidden'}>
          <CustomVideoPanel
            key="custom-video-numbered-assets-v1"
            apiConfig={apiConfig}
            videoModel={videoModel}
            onOpenModelSettings={onOpenModelSettings}
          />
        </div>
        <div className={activeTab === 'ark' ? 'block min-h-full' : 'hidden'}>
          <ArkSeedancePanel onOpenModelSettings={onOpenModelSettings} />
        </div>
        <div className={activeTab === 'material' ? 'block min-h-full' : 'hidden'}>
          <HappyHorseMaterialPanel
            apiConfig={apiConfig}
            savePath={savePath}
            onSavePathChange={onSavePathChange}
            onOpenModelSettings={onOpenModelSettings}
          />
        </div>
        <div className={activeTab === 'replication' ? 'block min-h-full' : 'hidden'}>
          <VideoReplicationPanel
            apiConfig={apiConfig}
            textModel={textModel}
            imageModel={imageModel}
            imageQuality={imageQuality}
            imageOutputFormat={imageOutputFormat}
            labelMode={labelMode}
            savePath={savePath}
            onSavePathChange={onSavePathChange}
          />
        </div>
      </div>

      {isSettingsOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xl flex items-center justify-center p-6">
          <div className="w-full max-w-3xl rounded-panel border-line border-secondary/30 bg-bg-panel shadow-panel overflow-hidden">
            <div className="px-4 py-3 border-b-line border-border-line/15 flex items-center justify-between">
              <div>
                <div className="text-sm font-black text-secondary tracking-widest">
                  {activeTab === 'script' ? '脚本与分镜提示词设置' : '视频理解提示词设置'}
                </div>
                <div className="text-[10px] text-text-main/40 mt-1">
                  {activeTab === 'script' ? '设置复刻脚本生成与分镜表生成提示词' : '后续接入 Gemini 视频分析时使用，按勾选项输出结构化拆解 JSON'}
                </div>
              </div>
              <button onClick={() => setIsSettingsOpen(false)} className="px-3 py-1.5 rounded-btn border-line border-border-line/20 text-xs text-text-main/50 hover:text-secondary">关闭</button>
            </div>
            <div className="p-4">
              {activeTab === 'script' ? (
                <div className="grid gap-3">
                  <div className="grid grid-cols-2 gap-2 rounded-btn border-line border-border-line/15 bg-bg-input/45 p-1">
                    {[
                      { id: 'script', label: '脚本生成提示词' },
                      { id: 'storyboard', label: '分镜表生成提示词' },
                    ].map(tab => (
                      <button
                        key={tab.id}
                        onClick={() => setScriptSettingsTab(tab.id as 'script' | 'storyboard')}
                        className={`rounded-btn px-3 py-2 text-xs font-bold transition-all ${
                          scriptSettingsTab === tab.id
                            ? 'bg-secondary/20 text-secondary border-line border-secondary/35'
                            : 'text-text-main/45 hover:text-text-main hover:bg-bg-panel/55'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={scriptSettingsTab === 'script' ? scriptPrompt : storyboardPrompt}
                    onChange={(event) => {
                      if (scriptSettingsTab === 'script') {
                        setScriptPrompt(event.target.value);
                      } else {
                        setStoryboardPrompt(event.target.value);
                      }
                    }}
                    className="w-full h-80 rounded-btn border-line border-border-line/20 bg-bg-input/70 p-3 text-xs leading-6 text-text-main/80 outline-none focus:border-secondary/50 custom-scrollbar"
                  />
                </div>
              ) : (
                <textarea
                  value={analyzePrompt}
                  onChange={(event) => setAnalyzePrompt(event.target.value)}
                  className="w-full h-72 rounded-btn border-line border-border-line/20 bg-bg-input/70 p-3 text-xs leading-6 text-text-main/80 outline-none focus:border-secondary/50 custom-scrollbar"
                />
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  onClick={() => {
                    if (activeTab === 'script') {
                      if (scriptSettingsTab === 'script') {
                        setScriptPrompt(DEFAULT_SCRIPT_PROMPT);
                      } else {
                        setStoryboardPrompt(DEFAULT_STORYBOARD_PROMPT);
                      }
                    } else {
                      setAnalyzePrompt(DEFAULT_ANALYZE_PROMPT);
                    }
                  }}
                  className="px-3 py-2 rounded-btn border-line border-border-line/20 text-xs text-text-main/50 hover:text-text-main"
                >
                  恢复默认
                </button>
                <button onClick={saveSettingsPrompts} className="px-4 py-2 rounded-btn bg-secondary/20 border-line border-secondary/40 text-xs font-bold text-secondary hover:bg-secondary/30">确定保存</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ScriptPanel({
  apiConfig,
  textModel,
  imageModel,
  resolution,
  imageQuality,
  imageOutputFormat,
  labelMode,
  savePath,
  scriptSource,
  scriptPrompt,
  storyboardPrompt,
  onStoryboardGenerated,
  onOpenVideoGenerate,
}: {
  apiConfig: ApiConfig;
  textModel: string;
  imageModel: string;
  resolution: string;
  imageQuality: ImageQuality;
  imageOutputFormat: ImageOutputFormat;
  labelMode: LabelMode;
  savePath: string;
  scriptSource: VideoScriptSource | null;
  scriptPrompt: string;
  storyboardPrompt: string;
  onStoryboardGenerated: (record: VideoStoryboardRecord) => void;
  onOpenVideoGenerate: () => void;
}) {
  const [scriptDuration, setScriptDuration] = useState('15');
  const [customDuration, setCustomDuration] = useState('');
  const [shotCount, setShotCount] = useState('auto');
  const [videoAspectRatio, setVideoAspectRatio] = useState('9:16');
  const [sceneBackground, setSceneBackground] = useState('智能场景');
  const [customSceneBackground, setCustomSceneBackground] = useState('');
  const [useProductImageBackground, setUseProductImageBackground] = useState(false);
  const [subtitleMode, setSubtitleMode] = useState('没字幕');
  const [videoLanguage, setVideoLanguage] = useState('中文简体');
  const [productName, setProductName] = useState('');
  const [customRequirements, setCustomRequirements] = useState('');
  const [productImages, setProductImages] = useState<ProductImagePreview[]>([]);
  const [scriptDraft, setScriptDraft] = useState<VideoScriptDraft | null>(null);
  const [isStoryboardGenerated, setIsStoryboardGenerated] = useState(false);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [isGeneratingStoryboard, setIsGeneratingStoryboard] = useState(false);
  const [storyboardImageUrl, setStoryboardImageUrl] = useState('');
  const [storyboardFilePath, setStoryboardFilePath] = useState('');
  const [storyboardPreviewUrl, setStoryboardPreviewUrl] = useState('');
  const [scriptError, setScriptError] = useState('');
  const [storyboardError, setStoryboardError] = useState('');
  const [composedScriptPrompt, setComposedScriptPrompt] = useState('');
  const [composedStoryboardPrompt, setComposedStoryboardPrompt] = useState('');
  const scriptAbortRef = useRef<AbortController | null>(null);
  const storyboardAbortRef = useRef<AbortController | null>(null);
  const scriptRequestIdRef = useRef('');
  const storyboardPromptRequestIdRef = useRef('');
  const storyboardBatchIdRef = useRef('');
  const durationOptions = ['custom', '5', '10', '12', '15', '20', '25', '30'];
  const shotCountOptions = ['auto', ...Array.from({ length: 15 }, (_, index) => String(index + 1))];
  void labelMode;

  useEffect(() => {
    return () => {
      productImages.forEach(image => URL.revokeObjectURL(image.url));
    };
  }, [productImages]);

  const updateScriptDuration = (value: string) => {
    setScriptDuration(value);
  };

  const updateCustomDuration = (value: string) => {
    setCustomDuration(value);
  };

  const getResolvedSceneBackground = () => (
    sceneBackground === '自定义场景'
      ? `自定义场景：${customSceneBackground.trim() || '未填写，请根据产品和拆解内容生成合适场景'}`
      : sceneBackground
  );

  const stopScriptGeneration = () => {
    scriptAbortRef.current?.abort();
    if (scriptRequestIdRef.current) {
      cancelBackendTextGeneration(scriptRequestIdRef.current).catch(() => undefined);
    }
    setIsGeneratingScript(false);
    setScriptError('已停止生成复刻脚本');
  };

  const stopStoryboardGeneration = () => {
    storyboardAbortRef.current?.abort();
    if (storyboardPromptRequestIdRef.current) {
      cancelBackendTextGeneration(storyboardPromptRequestIdRef.current).catch(() => undefined);
    }
    if (storyboardBatchIdRef.current) {
      stopBackendImageBatch(storyboardBatchIdRef.current).catch(() => undefined);
    }
    setIsGeneratingStoryboard(false);
    setStoryboardError('已停止生成分镜图');
  };

  const generateScript = async () => {
    const hasBreakdown = Boolean(scriptSource?.segments?.length);
    if (!hasBreakdown) {
      setScriptError('请先完成视频拆解，再生成复刻脚本');
      return null;
    }
    if (!productName.trim()) {
      setScriptError('请填写产品名称');
      return null;
    }
    if (!productImages.length) {
      setScriptError('请至少上传 1 张产品图');
      return null;
    }
    if (sceneBackground === '自定义场景' && !customSceneBackground.trim()) {
      setScriptError('请填写自定义场景背景');
      return null;
    }

    const totalDuration = getScriptDurationSeconds(scriptDuration, customDuration);
    const finalShotCount = resolveShotCount(shotCount, scriptDuration, customDuration);
    const productImageRefs = productImages.map((image, index) => ({
      label: `图片${index + 1}`,
      name: image.name,
    }));
    const breakdownPayload = buildBreakdownPayload(scriptSource);
    const promptInput = {
      productName,
      customRequirements,
      sceneBackground: getResolvedSceneBackground(),
      useProductImageBackground,
      subtitleMode,
      videoLanguage,
      videoAspectRatio,
      scriptDurationSeconds: totalDuration,
      shotCount,
      productImages: productImageRefs,
      videoBreakdownJson: breakdownPayload,
    };
    const finalScriptPrompt = buildVideoScriptPrompt(scriptPrompt, promptInput);
    setComposedScriptPrompt(finalScriptPrompt);
    console.info('[VIDEO SCRIPT] composed prompt', finalScriptPrompt);
    logRuntime('video', 'debug', '视频复刻脚本提示词体积', {
      promptChars: finalScriptPrompt.length,
      estimatedTokens: estimatePromptTokens(finalScriptPrompt),
      breakdownDigestChars: JSON.stringify(breakdownPayload).length,
      breakdownDigestEstimatedTokens: estimatePromptTokens(JSON.stringify(breakdownPayload)),
      digestVersion: (breakdownPayload as Record<string, unknown>).digest_version || 'none',
    });
    logRuntime('video', 'debug', '视频复刻脚本最终提示词', finalScriptPrompt);
    setIsGeneratingScript(true);
    setScriptError('');
    setStoryboardError('');
    try {
      const controller = new AbortController();
      scriptAbortRef.current = controller;
      const inputImages = await buildLabeledProductImages(productImages);
      const requestId = createId('video-script');
      scriptRequestIdRef.current = requestId;
      const text = isTauri()
        ? (await runBackendTextGeneration({
            requestId,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            textModel,
            prompt: finalScriptPrompt,
            productImages: inputImages,
            referenceImages: [],
            productImagePaths: [],
            referenceImagePaths: [],
            maxTokens: 12000,
            temperature: 0.35,
            stream: false,
            labelMode: 'fixed',
          })).text
        : await callTextViaProxy({
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            model: textModel,
            prompt: finalScriptPrompt,
            requestId,
            productImages: inputImages,
            referenceImages: [],
            maxTokens: 12000,
            temperature: 0.35,
            labelMode: 'fixed',
            signal: controller.signal,
          });
      if (controller.signal.aborted) throw new DOMException('视频脚本生成已停止', 'AbortError');
      logRuntime('video', 'debug', '视频复刻脚本文字模型原始返回', text, scriptRequestIdRef.current);
      const scriptJson = normalizeShotTiming(extractJsonObject(text, scriptRequestIdRef.current), totalDuration, finalShotCount);
      logRuntime('video', 'debug', '视频复刻脚本解析 JSON', scriptJson, scriptRequestIdRef.current);
      const nextDraft = normalizeScriptDraft(scriptJson, totalDuration, finalShotCount, productName, customRequirements, videoAspectRatio);
      logRuntime('video', 'info', '视频复刻脚本生成完成', {
        productName,
        videoAspectRatio,
        totalDuration,
        shotCount: nextDraft.shotCount,
        shots: nextDraft.shots,
      }, scriptRequestIdRef.current);
      setScriptDraft(nextDraft);
      setIsStoryboardGenerated(false);
      setStoryboardImageUrl('');
      setStoryboardFilePath('');
      setComposedStoryboardPrompt('');
      return nextDraft;
    } catch (error) {
      if (isCanceledError(error)) {
        setScriptError('已停止生成复刻脚本');
        return null;
      }
      const message = error instanceof Error ? error.message : String(error);
      setScriptError(message);
      throw error;
    } finally {
      setIsGeneratingScript(false);
      scriptAbortRef.current = null;
      scriptRequestIdRef.current = '';
    }
  };

  const generateStoryboardGrid = async () => {
    let currentDraft = scriptDraft;
    if (!currentDraft) {
      currentDraft = await generateScript();
      if (!currentDraft) return;
    }
    const totalDuration = getScriptDurationSeconds(scriptDuration, customDuration);
    const requestId = createId('video-storyboard');
    storyboardBatchIdRef.current = requestId;
    storyboardPromptRequestIdRef.current = `${requestId}-prompt`;
    const productImageRefs = productImages.map((image, index) => ({
      label: `图片${index + 1}`,
      name: image.name,
    }));
    const storyboardScriptPayload = buildStoryboardScriptPayload(currentDraft, {
      productName,
      customRequirements,
      sceneBackground: getResolvedSceneBackground(),
      useProductImageBackground,
      subtitleMode,
      videoLanguage,
      videoAspectRatio,
      scriptDurationSeconds: totalDuration,
      productImages: productImageRefs,
    });
    const storyboardScriptPayloadJson = JSON.stringify(storyboardScriptPayload);
    const promptInput = {
      productName,
      customRequirements,
      sceneBackground: getResolvedSceneBackground(),
      useProductImageBackground,
      subtitleMode,
      videoLanguage,
      videoAspectRatio,
      scriptDurationSeconds: totalDuration,
      shotCount,
      productImages: productImageRefs,
      videoBreakdownJson: {
        source: 'not-used-in-storyboard-v14',
        instruction: '分镜表阶段只读取 new_video_script_payload，不重复注入原视频拆解内容。',
      },
      newVideoScriptPayload: storyboardScriptPayload,
    };
    const finalStoryboardPrompt = buildStoryboardPrompt(storyboardPrompt, promptInput);
    setComposedStoryboardPrompt(finalStoryboardPrompt);
    console.info('[VIDEO STORYBOARD] composed prompt', finalStoryboardPrompt);
    logRuntime('video', 'debug', '分镜表提示词体积', {
      promptChars: finalStoryboardPrompt.length,
      estimatedTokens: estimatePromptTokens(finalStoryboardPrompt),
      scriptPayloadChars: storyboardScriptPayloadJson.length,
      scriptPayloadEstimatedTokens: estimatePromptTokens(storyboardScriptPayloadJson),
      payloadVersion: storyboardScriptPayload.payload_version,
      shotCount: storyboardScriptPayload.script_meta.final_shot_count,
      videoAspectRatio,
      subtitleMode,
      videoLanguage,
    }, storyboardPromptRequestIdRef.current);
    logRuntime('video', 'debug', '分镜表提示词生成阶段最终提示词', finalStoryboardPrompt, storyboardPromptRequestIdRef.current);
    setIsGeneratingStoryboard(true);
    setStoryboardError('');
    try {
      const controller = new AbortController();
      storyboardAbortRef.current = controller;
      const inputImages = await buildLabeledProductImages(productImages);
      const storyboardJsonText = isTauri()
        ? (await runBackendTextGeneration({
            requestId: storyboardPromptRequestIdRef.current,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            textModel,
            prompt: finalStoryboardPrompt,
            productImages: inputImages,
            referenceImages: [],
            productImagePaths: [],
            referenceImagePaths: [],
            maxTokens: 6000,
            temperature: 0.2,
            stream: false,
            labelMode: 'fixed',
          })).text
        : await callTextViaProxy({
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            model: textModel,
            prompt: finalStoryboardPrompt,
            requestId: storyboardPromptRequestIdRef.current,
            productImages: inputImages,
            referenceImages: [],
            maxTokens: 6000,
            temperature: 0.2,
            labelMode: 'fixed',
            signal: controller.signal,
          });
      if (controller.signal.aborted) throw new DOMException('视频分镜生成已停止', 'AbortError');
      logRuntime('video', 'debug', '分镜表提示词文字模型原始返回', storyboardJsonText, storyboardPromptRequestIdRef.current);
      const storyboardImagePrompt = extractStoryboardImagePrompt(extractJsonObject(storyboardJsonText, storyboardPromptRequestIdRef.current), videoAspectRatio, subtitleMode, videoLanguage, storyboardScriptPayload);
      const mergedVideoPrompt = buildStoryboardVideoPrompt(storyboardScriptPayload);
      logRuntime('video', 'debug', '分镜表图片模型最终提示词', storyboardImagePrompt, requestId);
      let generatedFilePath = '';
      let generatedPreviewUrl = '';
      if (isTauri()) {
        const completed = await runBackendImageBatch({
          batchId: requestId,
          endpoint: apiConfig.imageEndpoint,
          apiKey: apiConfig.imageApiKey,
          imageModel,
          generationMode: 'single',
          prompts: [storyboardImagePrompt],
          outputCount: 1,
          productImages: inputImages,
          referenceImages: [],
          productImagePaths: [],
          referenceImagePaths: [],
          aspectRatio: videoAspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
          labelMode: 'fixed',
          outputDir: savePath.trim() || undefined,
          prefix: 'GH-storyboard',
          concurrency: 1,
          requestIntervalMs: 0,
        });
        if (controller.signal.aborted) throw new DOMException('视频分镜生成已停止', 'AbortError');
        const first = completed.results[0];
        if (!first) throw new Error('分镜表图片生成失败：没有返回图片');
        setStoryboardFilePath(first.filePath);
        const previewUrl = await toTauriFileUrl(first.filePath).catch(() => '');
        setStoryboardImageUrl(previewUrl);
        generatedFilePath = first.filePath;
        generatedPreviewUrl = previewUrl;
        logRuntime('video', 'info', '分镜表图片生成完成', {
          filePath: first.filePath,
          fileName: first.fileName,
          previewUrl,
          model: imageModel,
          aspectRatio: videoAspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
        }, requestId);
      } else {
        const images = await callImageViaProxy({
          endpoint: apiConfig.imageEndpoint,
          apiKey: apiConfig.imageApiKey,
          model: imageModel,
          prompt: storyboardImagePrompt,
          requestId,
          productImages: inputImages,
          referenceImages: [],
          aspectRatio: videoAspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
          labelMode: 'fixed',
          outputCount: 1,
          signal: controller.signal,
        });
        if (controller.signal.aborted) throw new DOMException('视频分镜生成已停止', 'AbortError');
        setStoryboardFilePath('');
        setStoryboardImageUrl(images[0] || '');
        generatedFilePath = '';
        generatedPreviewUrl = images[0] || '';
        logRuntime('video', 'info', '分镜表图片生成完成', {
          imageCount: images.length,
          firstImagePreview: images[0]?.slice(0, 300),
          firstImageChars: images[0]?.length || 0,
          model: imageModel,
          aspectRatio: videoAspectRatio,
          resolution,
          imageQuality,
          imageOutputFormat,
        }, requestId);
      }
      setIsStoryboardGenerated(true);
      if (generatedPreviewUrl) {
        onStoryboardGenerated({
          id: requestId,
          imageUrl: generatedPreviewUrl,
          filePath: generatedFilePath,
          prompt: storyboardImagePrompt,
          videoPrompt: mergedVideoPrompt || `严格参考当前分镜图，生成 ${videoAspectRatio} ${totalDuration} 秒电商短视频，保持产品、场景、光线和镜头顺序一致。`,
          model: imageModel,
          aspectRatio: videoAspectRatio,
          durationSeconds: totalDuration,
          shotCount: currentDraft.shotCount,
          subtitleMode,
          videoLanguage,
          createdAt: new Date().toLocaleString(),
        });
      }
    } catch (error) {
      if (isCanceledError(error)) {
        setStoryboardError('已停止生成分镜图');
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setStoryboardError(message);
      throw error;
    } finally {
      setIsGeneratingStoryboard(false);
      storyboardAbortRef.current = null;
      storyboardPromptRequestIdRef.current = '';
      storyboardBatchIdRef.current = '';
    }
  };

  return (
    <div className="grid grid-cols-[340px_minmax(0,1fr)] gap-4 min-h-full">
      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/35 p-4 flex flex-col gap-3">
        <PanelTitle title="新产品信息" desc="基于原视频结构生成新脚本" />
        {scriptSource && (
          <div className="rounded-btn border-line border-secondary/20 bg-secondary/8 p-3">
            <div className="text-[10px] font-bold text-secondary tracking-widest">已接收拆解内容</div>
            <div className="mt-1 text-[10px] text-text-main/45 leading-4">
              {scriptSource.segments.length} 个片段 · {scriptSource.selectedAnalysisOptions.length} 个分析项 · {scriptSource.sentAt}
            </div>
          </div>
        )}
        {[
          { label: '产品名称', value: productName, setter: setProductName },
        ].map(field => (
          <label key={field.label} className="block">
            <span className="text-[10px] font-bold text-text-main/45 tracking-widest">{field.label}</span>
            <input
              value={field.value}
              onChange={(event) => field.setter(event.target.value)}
              className="mt-1 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/45"
              placeholder={`填写${field.label}`}
            />
          </label>
        ))}
        <label className="block">
          <span className="text-[10px] font-bold text-text-main/45 tracking-widest">场景背景</span>
          <select
            value={sceneBackground}
            onChange={(event) => setSceneBackground(event.target.value)}
            className="mt-1 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/45"
          >
            {SCENE_BACKGROUND_OPTIONS.map(option => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </label>
        {sceneBackground === '自定义场景' && (
          <input
            value={customSceneBackground}
            onChange={(event) => setCustomSceneBackground(event.target.value)}
            className="w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/45"
            placeholder="例如：清晨厨房、都市夜景、高端浴室、极简摄影棚"
          />
        )}
        <div className="grid grid-cols-2 gap-2">
          <label className="block min-w-0">
            <span className="text-[10px] font-bold text-text-main/45 tracking-widest">字幕选择</span>
            <select
              value={subtitleMode}
              onChange={(event) => setSubtitleMode(event.target.value)}
              className="mt-1 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-2 py-2 text-xs outline-none focus:border-secondary/45"
            >
              {SUBTITLE_MODE_OPTIONS.map(option => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
          <label className="block min-w-0">
            <span className="text-[10px] font-bold text-text-main/45 tracking-widest">视频语音</span>
            <select
              value={videoLanguage}
              onChange={(event) => setVideoLanguage(event.target.value)}
              className="mt-1 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-2 py-2 text-xs outline-none focus:border-secondary/45"
            >
              {VIDEO_LANGUAGE_OPTIONS.map(option => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          <span className="text-[10px] font-bold text-text-main/45 tracking-widest">自定义需求</span>
          <textarea
            value={customRequirements}
            onChange={(event) => setCustomRequirements(event.target.value)}
            className="mt-1 w-full h-20 rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs leading-5 outline-none focus:border-secondary/45"
            placeholder="填写额外要求，例如：更偏小红书种草、口播更自然、突出轻奢感、不要强促销"
          />
        </label>
        <div className="rounded-btn border-line border-dashed border-primary/30 bg-primary/5 min-h-28 p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-text-main/70">上传产品图</div>
            </div>
            <label className={`shrink-0 px-3 py-2 rounded-btn border-line text-xs font-bold cursor-pointer transition-all ${
              useProductImageBackground
                ? 'border-secondary/40 bg-secondary/15 text-secondary'
                : 'border-border-line/20 bg-bg-input/55 text-text-main/55 hover:border-secondary/30'
            }`}>
              <input
                type="checkbox"
                checked={useProductImageBackground}
                onChange={(event) => setUseProductImageBackground(event.target.checked)}
                className="mr-1 align-middle"
              />
              参考产品图背景
            </label>
            <label className="shrink-0 px-3 py-2 rounded-btn border-line border-primary/30 bg-primary/10 text-xs font-bold text-primary cursor-pointer hover:bg-primary/20">
              选择图片
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files || []).slice(0, 10);
                  setProductImages(currentImages => {
                    currentImages.forEach(image => URL.revokeObjectURL(image.url));
                    return files.map((file, index) => ({
                      id: `${file.name}-${file.lastModified}-${index}`,
                      name: file.name,
                      url: URL.createObjectURL(file),
                    }));
                  });
                  event.currentTarget.value = '';
                }}
              />
            </label>
          </div>
          {productImages.length > 0 ? (
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {productImages.map((image, index) => (
                <div key={image.id} className="group relative aspect-square overflow-hidden rounded-btn border-line border-primary/35 bg-bg-input">
                  <img src={image.url} alt={`产品图 ${index + 1}`} className="h-full w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 bg-black/65 px-1.5 py-1 text-[9px] font-bold text-white truncate">
                    图片{index + 1}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="mt-3 rounded-btn border-line border-border-line/10 bg-bg-input/40 px-3 py-4 text-center text-[10px] text-text-main/35">
              上传后显示对应缩略图，不预留空位置
            </div>
          )}
        </div>
        <button
          onClick={() => {
            if (isGeneratingScript) {
              stopScriptGeneration();
              return;
            }
            void generateScript().catch(() => undefined);
          }}
          disabled={isGeneratingStoryboard}
          className="rounded-btn bg-primary/20 border-line border-primary/40 py-3 text-sm font-black text-primary hover:bg-primary/30 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isGeneratingScript ? '正在生成脚本-点击停止' : '生成复刻脚本'}
        </button>
        <button
          onClick={() => {
            if (isGeneratingStoryboard) {
              stopStoryboardGeneration();
              return;
            }
            void generateStoryboardGrid().catch(() => undefined);
          }}
          disabled={isGeneratingScript}
          className="rounded-btn bg-secondary/18 border-line border-secondary/35 py-3 text-sm font-black text-secondary hover:bg-secondary/28 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          {isGeneratingStoryboard ? '正在生成分镜图-点击停止' : '生成分镜表图'}
        </button>
        {scriptError && <div className="rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-[10px] leading-4 text-red-300">{scriptError}</div>}
        {storyboardError && <div className="rounded-btn border-line border-red-400/25 bg-red-500/10 px-3 py-2 text-[10px] leading-4 text-red-300">{storyboardError}</div>}
      </section>
      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4 min-w-0">
        <div className="flex items-start justify-between gap-3">
          <PanelTitle title="新视频脚本" desc="" />
          <div className="shrink-0 flex items-center gap-1.5">
            <span className="text-[10px] font-bold text-text-main/45">比例</span>
            <select
              value={videoAspectRatio}
              onChange={(event) => setVideoAspectRatio(event.target.value)}
              className="w-20 rounded-btn border-line border-secondary/25 bg-bg-input px-1.5 py-2 text-[11px] font-mono text-secondary outline-none focus:border-secondary/50"
            >
              {['1:1', '9:16', '16:9'].map(ratio => (
                <option key={ratio} value={ratio}>{ratio}</option>
              ))}
            </select>
            <span className="text-[10px] font-bold text-text-main/45">镜头</span>
            <select
              value={shotCount}
              onChange={(event) => setShotCount(event.target.value)}
              className="w-20 rounded-btn border-line border-secondary/25 bg-bg-input px-1.5 py-2 text-[11px] font-mono text-secondary outline-none focus:border-secondary/50"
            >
              {shotCountOptions.map(count => (
                <option key={count} value={count}>{count === 'auto' ? '自动' : `${count} 镜头`}</option>
              ))}
            </select>
            <span className="text-[10px] font-bold text-text-main/45">时间</span>
            <select
              value={scriptDuration}
              onChange={(event) => updateScriptDuration(event.target.value)}
              className="w-24 rounded-btn border-line border-primary/25 bg-bg-input px-1.5 py-2 text-[11px] font-mono text-primary outline-none focus:border-primary/50"
            >
              {durationOptions.map(option => (
                <option key={option} value={option}>{option === 'custom' ? '自定义时间' : `${option} 秒`}</option>
              ))}
            </select>
          </div>
        </div>
        {scriptDuration === 'custom' && (
          <input
            value={customDuration}
            onChange={(event) => updateCustomDuration(event.target.value)}
            className="mt-3 w-44 rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-primary/45"
            placeholder="输入秒数，最多 30"
          />
        )}
        <div className="mt-4 grid gap-3">
          <div className="rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-black text-text-main/80">新视频脚本内容</div>
                <div className="mt-1 text-[10px] text-text-main/40">
                  {scriptDraft ? `已生成 ${scriptDraft.shotCount} 个镜头脚本` : '等待生成新视频脚本'}
                </div>
              </div>
              <span className={`shrink-0 rounded-btn border-line px-2 py-1 text-[10px] font-bold ${
                scriptDraft
                  ? 'border-primary/25 bg-primary/10 text-primary'
                  : 'border-border-line/15 bg-bg-input/45 text-text-main/35'
              }`}>
                {scriptDraft ? '已生成' : '待生成'}
              </span>
            </div>
          </div>

          {scriptDraft ? (
            <>
              <div className="rounded-panel border-line border-primary/20 bg-primary/8 p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-black text-primary">脚本总览</div>
                    <div className="mt-1 text-[11px] leading-5 text-text-main/60">{scriptDraft.structure}</div>
                  </div>
                  <div className="shrink-0 rounded-btn border-line border-primary/25 bg-bg-input/50 px-3 py-2 text-center">
                    <div className="text-lg font-black text-primary">{scriptDraft.shotCount}</div>
                    <div className="text-[9px] text-text-main/40">镜头</div>
                  </div>
                </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <InfoBlock label="产品重点" value={scriptDraft.coreSellingPoint} />
                <InfoBlock label="节奏规则" value={scriptDraft.rhythm} />
              </div>
              {composedScriptPrompt && (
                <details className="mt-3 rounded-btn border-line border-primary/15 bg-bg-input/45 p-2">
                  <summary className="cursor-pointer text-[10px] font-bold text-primary">脚本生成最终提示词预览</summary>
                  <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap text-[10px] leading-5 text-text-main/55 custom-scrollbar">{composedScriptPrompt}</pre>
                </details>
              )}
            </div>

              <div className={`rounded-panel border-line p-3 ${
                isStoryboardGenerated
                  ? 'border-secondary/25 bg-secondary/8'
                  : 'border-border-line/15 bg-bg-panel/35'
              }`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className={`text-sm font-black ${isStoryboardGenerated ? 'text-secondary' : 'text-text-main/70'}`}>
                      {isStoryboardGenerated ? '分镜表图' : '等待分镜图生成'}
                    </div>
                    <div className="mt-1 text-[10px] text-text-main/45">
                      {isStoryboardGenerated
                        ? `已生成一张 ${scriptDraft.shotCount} 镜头 ${videoAspectRatio} 分镜表图。`
                        : '点击左侧“生成分镜表图”后，这里会显示一张完整分镜图。'}
                    </div>
                  </div>
                  <span className={`text-[10px] font-mono ${isStoryboardGenerated ? 'text-green-400' : 'text-text-main/35'}`}>
                    {isGeneratingStoryboard ? '生成中' : isStoryboardGenerated ? '已生成' : '待生成'}
                  </span>
                </div>
                {isStoryboardGenerated ? (
                  <>
                {storyboardImageUrl ? (
                  <div
                    className="mt-3 cursor-zoom-in overflow-hidden rounded-btn border-line border-secondary/25 bg-bg-input/45"
                    onClick={() => setStoryboardPreviewUrl(storyboardImageUrl)}
                    title="点击放大查看分镜表图"
                  >
                    <img src={storyboardImageUrl} alt="电商短视频分镜表图" className="mx-auto max-h-[720px] w-auto max-w-full object-contain" />
                  </div>
                ) : (
                  <div className="mt-3 rounded-btn border-line border-secondary/20 bg-bg-input/45 px-3 py-6 text-center text-xs text-secondary/70">
                    分镜表图片已生成，但预览地址暂不可用
                  </div>
                )}
                {storyboardFilePath && (
                  <div className="mt-2 truncate text-[10px] text-text-main/35">保存路径：{storyboardFilePath}</div>
                )}
                <button
                  onClick={onOpenVideoGenerate}
                  className="mt-3 w-full rounded-btn border-line border-secondary/35 bg-secondary/15 py-2.5 text-xs font-black text-secondary hover:bg-secondary/25"
                >
                  发送到视频生成
                </button>
                {composedStoryboardPrompt && (
                  <details className="mt-3 rounded-btn border-line border-secondary/15 bg-bg-input/45 p-2">
                    <summary className="cursor-pointer text-[10px] font-bold text-secondary">分镜表最终提示词预览</summary>
                    <pre className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap text-[10px] leading-5 text-text-main/55 custom-scrollbar">{composedStoryboardPrompt}</pre>
                  </details>
                )}
                  </>
                ) : (
                  <div className="mt-3 rounded-btn border-line border-dashed border-border-line/20 bg-bg-input/35 px-3 py-6 text-center text-xs text-text-main/35">
                    {isGeneratingStoryboard ? '正在生成分镜图...' : '等待分镜图生成'}
                  </div>
                )}
              </div>

              {scriptDraft.shots.map(shot => (
                <div key={shot.id} className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-black text-text-main/85 truncate">{shot.title} · 镜头 #{shot.shotIndex}</div>
                      <div className="mt-1 text-[10px] font-mono text-secondary">{shot.duration}</div>
                    </div>
                    <div className={`shrink-0 w-20 aspect-video rounded-btn border-line flex items-center justify-center text-[10px] font-bold ${
                      isStoryboardGenerated
                        ? 'border-secondary/30 bg-secondary/12 text-secondary'
                        : 'border-border-line/15 bg-bg-input/45 text-text-main/30'
                    }`}>
                      {isStoryboardGenerated ? `镜头 ${shot.shotIndex}` : '待分镜图'}
                    </div>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <InfoBlock label="原片段参考" value={shot.sourceSegmentRefs.join('；') || '未返回'} />
                    <InfoBlock label="复刻维度" value={shot.replicatedDimensions.join('；') || '未返回'} />
                    <InfoBlock label="开头钩子" value={shot.hook || '非钩子镜头'} />
                    <InfoBlock label="钩子评分" value={shot.hookScore || '非钩子镜头'} />
                    <InfoBlock label="分镜角色" value={shot.storyboardRole || '未返回'} />
                    <InfoBlock label="卖点逻辑" value={shot.selling || '未返回'} />
                    <InfoBlock label="画面内容" value={shot.visual} />
                    <InfoBlock label="产品动作" value={shot.productAction || '未返回'} />
                    <InfoBlock label="产品可见度" value={shot.productVisibility || '未返回'} />
                    <InfoBlock label="镜头运动" value={shot.camera} />
                    <InfoBlock label="摄影参数" value={shot.cameraParameters || '未返回'} />
                    <InfoBlock label="画面构图" value={shot.composition || '未返回'} />
                    <InfoBlock label="口播/字幕" value={shot.voice} />
                    <InfoBlock label="画面文字" value={shot.screenText || shot.subtitle || '无'} />
                    <InfoBlock label="情绪曲线" value={shot.emotion || '未返回'} />
                    <InfoBlock label="节奏密度" value={shot.rhythm} />
                    <InfoBlock label="转化设计" value={shot.conversion || '无'} />
                    <InfoBlock label="灯光" value={shot.lightingSetup || '未返回'} />
                    <InfoBlock label="转场" value={shot.transition || '未返回'} />
                    <InfoBlock label="连续性" value={shot.continuityNote || '未返回'} />
                    <InfoBlock label="产品图引用" value={shot.productImageReference.join('；') || '未返回'} />
                    <InfoBlock label="爆点因素" value={shot.viral || '未返回'} />
                    <InfoBlock label="内容公式" value={shot.formula || '未返回'} />
                    <InfoBlock label="说话人/语气" value={`${shot.speaker} · ${shot.speechStyle}`} />
                    <InfoBlock label="表演提示" value={shot.deliveryNote} />
                    <InfoBlock label="声音提示" value={shot.audioCue} />
                  </div>
                  <div className="mt-2 rounded-btn border-line border-border-line/10 bg-bg-input/55 p-2">
                    <div className="text-[9px] font-bold text-text-main/35 tracking-widest">分镜表画面提示词</div>
                    <div className="mt-1 text-[11px] leading-5 text-text-main/65">{shot.imagePrompt}</div>
                  </div>
                  <div className="mt-2 rounded-btn border-line border-border-line/10 bg-bg-input/55 p-2">
                    <div className="text-[9px] font-bold text-text-main/35 tracking-widest">视频生成提示词</div>
                    <div className="mt-1 text-[11px] leading-5 text-text-main/65">{shot.videoPrompt}</div>
                  </div>
                </div>
              ))}
            </>
          ) : (
            <div className="grid gap-3">
              <div className="rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-6 text-center">
                <div className="text-sm font-black text-text-main/70">等待生成新视频脚本</div>
                <div className="mt-2 text-xs text-text-main/40">选择镜头数量和脚本时间后，点击左侧“生成复刻脚本”。</div>
              </div>
              <div className="rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-6 text-center">
                <div className="text-sm font-black text-text-main/70">等待分镜图生成</div>
                <div className="mt-2 text-xs text-text-main/40">生成脚本后，再点击“生成分镜表图”，这里会显示分镜图预览。</div>
              </div>
            </div>
          )}
        </div>
      </section>
      {storyboardPreviewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-xl" onClick={() => setStoryboardPreviewUrl('')}>
          <div className="relative max-h-[92vh] max-w-[94vw]" onClick={(event) => event.stopPropagation()}>
            <img src={storyboardPreviewUrl} alt="分镜表图放大预览" className="max-h-[92vh] max-w-[94vw] rounded-panel border-line border-secondary/35 object-contain shadow-panel" />
            <button onClick={() => setStoryboardPreviewUrl('')} className="absolute right-3 top-3 rounded-btn border-line border-white/20 bg-black/70 px-3 py-1.5 text-xs font-bold text-white">关闭</button>
          </div>
        </div>
      )}
    </div>
  );
}

function PanelTitle({ title, desc }: { title: string; desc: string }) {
  return (
    <div>
      <h3 className="text-sm 2xl:text-base font-black text-text-main/85 tracking-widest">{title}</h3>
      <p className="mt-1 text-[10px] 2xl:text-xs text-text-main/40">{desc}</p>
    </div>
  );
}

function InfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-btn border-line border-border-line/10 bg-bg-input/45 p-2 min-w-0">
      <div className="text-[9px] font-bold text-text-main/35 tracking-widest">{label}</div>
      <div className="mt-1 text-[11px] leading-5 text-text-main/70 line-clamp-2">{value}</div>
    </div>
  );
}
