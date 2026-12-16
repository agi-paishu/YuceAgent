import { useEffect, useMemo, useRef, useState } from 'react';
import { logRuntime } from '../../utils/runtime-logger';
import type { VideoGenerationRecord, VideoStoryboardRecord, VideoTaskStatus } from './types';
import type { ReactNode } from 'react';

/* eslint-disable react-hooks/set-state-in-effect -- Video generation form mirrors the selected storyboard as editable draft state. */

interface VideoGeneratePanelProps {
  videoModel: string;
  storyboardHistory: VideoStoryboardRecord[];
  currentStoryboardId: string;
  onCurrentStoryboardChange: (id: string) => void;
}

const statusText: Record<VideoTaskStatus, string> = {
  waiting: '等待中',
  generating: '生成中',
  success: '成功',
  failed: '失败',
};

const statusClass: Record<VideoTaskStatus, string> = {
  waiting: 'border-yellow-400/25 bg-yellow-400/10 text-yellow-300',
  generating: 'border-secondary/30 bg-secondary/12 text-secondary',
  success: 'border-green-400/25 bg-green-500/10 text-green-300',
  failed: 'border-red-400/25 bg-red-500/10 text-red-300',
};

const ASPECT_RATIO_OPTIONS = ['1:1', '9:16', '16:9'];
const DURATION_OPTIONS = ['5', '8', '10', '15', 'custom'];

type VideoReferenceAsset = {
  id: string;
  kind: 'image' | 'video';
  source: 'storyboard' | 'upload';
  url: string;
  name: string;
};

export default function VideoGeneratePanel({
  videoModel,
  storyboardHistory,
  currentStoryboardId,
  onCurrentStoryboardChange,
}: VideoGeneratePanelProps) {
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoAspectRatio, setVideoAspectRatio] = useState('9:16');
  const [videoDuration, setVideoDuration] = useState('15');
  const [customDuration, setCustomDuration] = useState('');
  const [taskStatus, setTaskStatus] = useState<VideoTaskStatus>('waiting');
  const [videoHistory, setVideoHistory] = useState<VideoGenerationRecord[]>([]);
  const [referenceAssets, setReferenceAssets] = useState<VideoReferenceAsset[]>([]);
  const [removedStoryboardIds, setRemovedStoryboardIds] = useState<string[]>([]);
  const [previewAsset, setPreviewAsset] = useState<VideoReferenceAsset | null>(null);
  const [previewVideoUrl, setPreviewVideoUrl] = useState('');
  const uploadUrlsRef = useRef<string[]>([]);

  const currentStoryboard = useMemo(
    () => storyboardHistory.find(item => item.id === currentStoryboardId) || storyboardHistory[0],
    [currentStoryboardId, storyboardHistory],
  );

  useEffect(() => {
    if (!currentStoryboard) return;
    setVideoPrompt(current => current.trim() ? current : currentStoryboard.videoPrompt);
    setVideoAspectRatio(currentStoryboard.aspectRatio || '9:16');
    setVideoDuration(DURATION_OPTIONS.includes(String(currentStoryboard.durationSeconds)) ? String(currentStoryboard.durationSeconds) : 'custom');
    setCustomDuration(DURATION_OPTIONS.includes(String(currentStoryboard.durationSeconds)) ? '' : String(currentStoryboard.durationSeconds));
    if (!removedStoryboardIds.includes(currentStoryboard.id)) {
      setReferenceAssets(assets => {
        if (assets.some(asset => asset.id === currentStoryboard.id)) return assets;
        return [
          {
            id: currentStoryboard.id,
            kind: 'image',
            source: 'storyboard',
            url: currentStoryboard.imageUrl,
            name: `分镜图 ${currentStoryboard.createdAt}`,
          },
          ...assets,
        ];
      });
    }
    setTaskStatus('waiting');
  }, [currentStoryboard, removedStoryboardIds]);

  useEffect(() => () => {
    uploadUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    uploadUrlsRef.current = [];
  }, []);

  const resolvedDurationSeconds = () => {
    const value = Number(videoDuration === 'custom' ? customDuration : videoDuration);
    if (!Number.isFinite(value) || value <= 0) return 15;
    return Math.min(300, Math.max(1, Math.round(value)));
  };

  const startVideoTask = () => {
    if (!referenceAssets.length) {
      setTaskStatus('failed');
      return;
    }
    const task: VideoGenerationRecord = {
      id: `video-task-${Date.now().toString(36)}`,
      storyboardId: currentStoryboard?.id || '',
      prompt: videoPrompt.trim() || currentStoryboard?.videoPrompt || '',
      model: videoModel,
      aspectRatio: videoAspectRatio,
      durationSeconds: resolvedDurationSeconds(),
      status: 'waiting',
      createdAt: new Date().toLocaleString(),
      errorCode: 'VIDEO_API_PENDING',
    };
    setVideoHistory(records => [task, ...records].slice(0, 50));
    setTaskStatus('waiting');
    logRuntime('video', 'info', '视频生成任务已创建', {
      model: videoModel,
      aspectRatio: videoAspectRatio,
      durationSeconds: resolvedDurationSeconds(),
      storyboardFilePath: currentStoryboard?.filePath || '',
      referenceAssets: referenceAssets.map(asset => ({
        name: asset.name,
        kind: asset.kind,
        source: asset.source,
      })),
      referenceAssetCount: referenceAssets.length,
      prompt: task.prompt,
      status: 'VIDEO_API_PENDING',
    });
  };

  const addUploadedAssets = (files: File[], kind: 'image' | 'video') => {
    const nextAssets = files.map((file, index) => ({
      id: `upload-${kind}-${file.name}-${file.lastModified}-${Date.now()}-${index}`,
      kind,
      source: 'upload' as const,
      url: URL.createObjectURL(file),
      name: file.name,
    }));
    uploadUrlsRef.current.push(...nextAssets.map(asset => asset.url));
    setReferenceAssets(assets => [...assets, ...nextAssets].slice(0, 30));
  };

  const removeAsset = (asset: VideoReferenceAsset) => {
    setReferenceAssets(assets => assets.filter(item => item.id !== asset.id));
    if (asset.source === 'storyboard') {
      setRemovedStoryboardIds(ids => ids.includes(asset.id) ? ids : [...ids, asset.id]);
    } else {
      URL.revokeObjectURL(asset.url);
      uploadUrlsRef.current = uploadUrlsRef.current.filter(url => url !== asset.url);
    }
  };

  const selectStoryboard = (storyboard: VideoStoryboardRecord) => {
    setRemovedStoryboardIds(ids => ids.filter(id => id !== storyboard.id));
    onCurrentStoryboardChange(storyboard.id);
    setReferenceAssets(assets => {
      if (assets.some(asset => asset.id === storyboard.id)) return assets;
      return [
        {
          id: storyboard.id,
          kind: 'image',
          source: 'storyboard',
          url: storyboard.imageUrl,
          name: `分镜图 ${storyboard.createdAt}`,
        },
        ...assets,
      ];
    });
  };

  return (
    <div className="min-h-full grid grid-rows-[auto_minmax(0,1fr)] gap-4">
      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/35 p-3">
        <div className="grid grid-cols-[minmax(0,1fr)_160px_220px] gap-2">
          <ParamCard label="视频模型" value={videoModel || '未设置'} />
          <label className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 px-3 py-2 min-w-0">
            <div className="text-[9px] font-bold tracking-widest text-text-main/35">视频比例</div>
            <select
              value={videoAspectRatio}
              onChange={(event) => setVideoAspectRatio(event.target.value)}
              className="mt-1 w-full bg-transparent text-xs font-mono text-secondary outline-none"
            >
              {ASPECT_RATIO_OPTIONS.map(option => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          </label>
          <div className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 px-3 py-2 min-w-0">
            <div className="text-[9px] font-bold tracking-widest text-text-main/35">视频时长</div>
            <div className="mt-1 flex items-center gap-2">
              <select
                value={videoDuration}
                onChange={(event) => setVideoDuration(event.target.value)}
                className="min-w-0 flex-1 bg-transparent text-xs font-mono text-secondary outline-none"
              >
                {DURATION_OPTIONS.map(option => (
                  <option key={option} value={option}>{option === 'custom' ? '自定义秒数' : `${option} 秒`}</option>
                ))}
              </select>
              {videoDuration === 'custom' && (
                <input
                  value={customDuration}
                  onChange={(event) => setCustomDuration(event.target.value.replace(/[^\d]/g, ''))}
                  className="w-16 rounded-btn border-line border-border-line/15 bg-bg-input px-2 py-1 text-xs font-mono text-primary outline-none focus:border-primary/45"
                  placeholder="秒"
                />
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-[minmax(0,0.95fr)_minmax(360px,0.75fr)] gap-4 min-h-0">
        <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4 min-h-0 flex flex-col">
          <div className="flex items-start justify-between gap-3">
            <PanelTitle title="生成视频使用的图片" desc="分镜图、上传图片、上传视频都会作为本次视频生成参考素材" />
            <div className="shrink-0 flex gap-2">
              <label className="rounded-btn border-line border-primary/30 bg-primary/10 px-3 py-2 text-xs font-bold text-primary cursor-pointer hover:bg-primary/20">
                上传图片
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    addUploadedAssets(Array.from(event.currentTarget.files || []), 'image');
                    event.currentTarget.value = '';
                  }}
                />
              </label>
              <label className="rounded-btn border-line border-secondary/30 bg-secondary/10 px-3 py-2 text-xs font-bold text-secondary cursor-pointer hover:bg-secondary/20">
                上传视频
                <input
                  type="file"
                  accept="video/*"
                  multiple
                  className="hidden"
                  onChange={(event) => {
                    addUploadedAssets(Array.from(event.currentTarget.files || []), 'video');
                    event.currentTarget.value = '';
                  }}
                />
              </label>
            </div>
          </div>
          <div className="mt-3 flex-1 min-h-[360px] rounded-panel border-line border-border-line/15 bg-bg-panel/45 p-3 overflow-y-auto custom-scrollbar">
            {referenceAssets.length ? (
              <div className="grid grid-cols-4 gap-2">
                {referenceAssets.map(asset => (
                  <div key={asset.id} className="group relative overflow-hidden rounded-btn border-line border-border-line/15 bg-bg-input">
                    <button
                      type="button"
                      className="block w-full cursor-zoom-in"
                      onClick={() => setPreviewAsset(asset)}
                      title="点击放大预览"
                    >
                      <div className="aspect-square bg-black/30">
                        {asset.kind === 'video' ? (
                          <video src={asset.url} muted className="h-full w-full object-cover" />
                        ) : (
                          <img src={asset.url} alt={asset.name} className="h-full w-full object-cover" />
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => removeAsset(asset)}
                      className="absolute right-1.5 top-1.5 rounded-full border border-white/20 bg-black/70 px-1.5 py-0.5 text-[10px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100"
                      title="删除后本次生成不使用该素材"
                    >
                      ×
                    </button>
                    <div className="absolute inset-x-0 bottom-0 bg-black/70 px-1.5 py-1">
                      <div className="truncate text-[9px] font-bold text-white">
                        {asset.source === 'storyboard' ? '分镜图' : asset.kind === 'video' ? '参考视频' : '参考图'}
                      </div>
                      <div className="truncate text-[8px] text-white/55">{asset.name}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-center text-xs text-text-main/35">
                暂无参考素材<br />请先生成分镜图，或上传图片/视频
              </div>
            )}
          </div>

          <div className="mt-3">
            <div className="mb-2 text-[10px] font-bold tracking-widest text-text-main/45">分镜图生成历史</div>
            {storyboardHistory.length ? (
              <div className="grid grid-cols-5 gap-2">
                {storyboardHistory.slice(0, 20).map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => selectStoryboard(item)}
                    className={`overflow-hidden rounded-btn border-line bg-bg-panel/55 text-left transition-all ${
                      currentStoryboard?.id === item.id
                        ? 'border-secondary/45 shadow-btn'
                        : 'border-border-line/15 hover:border-secondary/30'
                    }`}
                  >
                    <div className="aspect-[9/14] bg-bg-input">
                      <img src={item.imageUrl} alt="分镜缩略图" className="h-full w-full object-cover" />
                    </div>
                    <div className="p-1.5">
                      <div className="truncate text-[9px] font-mono text-secondary">{item.aspectRatio} · {item.durationSeconds}s</div>
                      <div className="truncate text-[9px] text-text-main/35">{item.createdAt}</div>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="rounded-btn border-line border-dashed border-border-line/20 bg-bg-input/35 px-3 py-5 text-center text-xs text-text-main/35">
                暂无分镜图历史
              </div>
            )}
          </div>
        </section>

        <section className="min-h-0 grid grid-rows-[minmax(0,1fr)_auto] gap-4">
          <div className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4 min-h-0 flex flex-col">
            <PanelTitle title="生成视频历史" desc="后续接入真实视频接口后，生成结果会显示在这里" />
            <div className="mt-3 flex-1 min-h-0 overflow-y-auto custom-scrollbar grid gap-2 content-start">
              {videoHistory.length ? videoHistory.map(item => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => item.videoUrl && setPreviewVideoUrl(item.videoUrl)}
                  className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-3 text-left hover:border-secondary/30"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-text-main/75">{item.model}</div>
                      <div className="mt-1 text-[10px] text-text-main/35">{item.createdAt}</div>
                    </div>
                    <span className={`shrink-0 rounded-btn border-line px-2 py-1 text-[10px] font-bold ${statusClass[item.status]}`}>
                      {statusText[item.status]}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1.5 text-[10px] text-text-main/45">
                    <span>{item.aspectRatio}</span>
                    <span>{item.durationSeconds} 秒</span>
                    <span>{item.errorCode || '无错误'}</span>
                  </div>
                </button>
              )) : (
                <div className="rounded-btn border-line border-dashed border-border-line/20 bg-bg-input/35 px-3 py-8 text-center text-xs text-text-main/35">
                  暂无视频生成历史
                </div>
              )}
            </div>
          </div>

          <div className="rounded-panel border-line border-border-line/15 bg-bg-input/35 p-4">
            <PanelTitle title="视频提示词" desc="生成视频时会使用当前分镜图 + 这里的视频提示词" />
            <textarea
              value={videoPrompt}
              onChange={(event) => setVideoPrompt(event.target.value)}
              className="mt-3 h-36 w-full rounded-btn border-line border-border-line/20 bg-bg-panel/55 p-3 text-xs leading-5 text-text-main/75 outline-none focus:border-secondary/45 custom-scrollbar"
              placeholder="输入视频生成提示词，例如：严格参考分镜图，保持产品一致，按镜头时间生成完整竖版短视频..."
            />
            <div className="mt-3 flex items-center justify-between gap-3">
              <span className={`rounded-btn border-line px-3 py-2 text-xs font-bold ${statusClass[taskStatus]}`}>
                当前任务状态：{statusText[taskStatus]}
              </span>
              <button
                onClick={startVideoTask}
                disabled={!referenceAssets.length}
                className="rounded-btn bg-secondary/20 border-line border-secondary/40 px-5 py-3 text-sm font-black text-secondary hover:bg-secondary/30 disabled:cursor-not-allowed disabled:opacity-45"
              >
                生成视频
              </button>
            </div>
          </div>
        </section>
      </div>

      {previewAsset && (
        <Lightbox onClose={() => setPreviewAsset(null)}>
          {previewAsset.kind === 'video' ? (
            <video src={previewAsset.url} controls autoPlay className="max-h-[92vh] max-w-[94vw] rounded-panel border-line border-secondary/35 bg-black shadow-panel" />
          ) : (
            <img src={previewAsset.url} alt="参考素材放大预览" className="max-h-[92vh] max-w-[94vw] rounded-panel border-line border-secondary/35 object-contain shadow-panel" />
          )}
        </Lightbox>
      )}
      {previewVideoUrl && (
        <Lightbox onClose={() => setPreviewVideoUrl('')}>
          <video src={previewVideoUrl} controls autoPlay className="max-h-[92vh] max-w-[94vw] rounded-panel border-line border-secondary/35 bg-black shadow-panel" />
        </Lightbox>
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

function ParamCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 px-3 py-2 min-w-0">
      <div className="text-[9px] font-bold tracking-widest text-text-main/35">{label}</div>
      <div className="mt-1 truncate text-xs font-mono text-secondary">{value}</div>
    </div>
  );
}

function Lightbox({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6 backdrop-blur-xl" onClick={onClose}>
      <div className="relative max-h-[92vh] max-w-[94vw]" onClick={(event) => event.stopPropagation()}>
        {children}
        <button onClick={onClose} className="absolute right-3 top-3 rounded-btn border-line border-white/20 bg-black/70 px-3 py-1.5 text-xs font-bold text-white">关闭</button>
      </div>
    </div>
  );
}
