import { useEffect, useRef, useState } from 'react';
import type { ApiConfig } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { callTextViaProxy } from '../../utils/api';
import { cancelBackendTextGeneration, cancelBackendVideoAnalysis, downloadDouyinVideo, runBackendTextGeneration, runBackendVideoAnalysis } from '../../utils/tauri-bridge';
import { logRuntime } from '../../utils/runtime-logger';
import { BRAND } from '../../config/brand';
import type { VideoBreakdownSummary, VideoTimelineRow } from './types';
import { parseTolerantJsonObject } from './json-tolerant';

type AnalysisOption = { id: string; label: string; desc: string };

interface VideoAnalyzePanelProps {
  textModel: string;
  apiConfig: ApiConfig;
  analyzePrompt: string;
  videoTaskMode: 'single' | 'batch';
  frameInterval: string;
  timelineRows: VideoTimelineRow[];
  breakdownSummary: VideoBreakdownSummary | null;
  selectedAnalysisOptions: string[];
  expandedSegmentIds: string[];
  analysisOptions: AnalysisOption[];
  onVideoTaskModeChange: (value: 'single' | 'batch') => void;
  onFrameIntervalChange: (value: string) => void;
  onSelectedAnalysisOptionsChange: (value: string[]) => void;
  onTimelineRowsChange: (value: VideoTimelineRow[]) => void;
  onBreakdownSummaryChange: (value: VideoBreakdownSummary | null) => void;
  onExpandedSegmentIdsChange: (value: string[]) => void;
  onSendToScript: () => void;
}

const fileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });

const fileToBytes = async (file: File): Promise<number[]> =>
  Array.from(new Uint8Array(await file.arrayBuffer()));

const isVideoFile = (file: File) =>
  file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(file.name);

const extractDroppedVideoFile = (dataTransfer: DataTransfer) =>
  Array.from(dataTransfer.files).find(isVideoFile) || null;

const extractJsonObject = (text: string, requestId?: string) => {
  const result = parseTolerantJsonObject(text);
  if (result.recovered || result.warnings.length) {
    logRuntime('video', 'warn', '视频拆解 JSON 容错解析完成', {
      source: result.source,
      recovered: result.recovered,
      warnings: result.warnings.slice(-6),
      rawChars: text.length,
    }, requestId);
  }
  return result.value;
};

const asText = (value: unknown, fallback = ''): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(item => asText(item)).filter(Boolean).join('；');
  if (value && typeof value === 'object') return JSON.stringify(value);
  return fallback;
};

const firstValue = (...values: unknown[]) => values.find(value => value !== undefined && value !== null && value !== '');

const firstArray = (...values: unknown[]) => {
  for (const value of values) {
    if (Array.isArray(value)) return value;
  }
  return [];
};

const findTimelineArray = (source: Record<string, unknown>) => {
  const direct = firstArray(
    source.timeline,
    source.segments,
    source.timeline_segments,
    source.scene_breakdown,
    source.breakdown,
    source.shots,
    source.items,
  );
  if (direct.length > 0) return direct;

  const candidates = Object.values(source).filter(Array.isArray) as unknown[][];
  return candidates.find(items => items.some(item => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    return Boolean(record.start_time ?? record.start ?? record.time_start ?? record.begin ?? record.from ?? record.end_time ?? record.end ?? record.time_end);
  })) || [];
};

const normalizeSegmentObject = (value: unknown) => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

const normalizeVideoAnalysisData = (data: unknown) => {
  const source = normalizeSegmentObject(data);
  const global = source.global_analysis || source.globalAnalysis || source.summary || source.analysis || {};
  const timeline = findTimelineArray(source).map((rawItem: unknown, index: number) => {
    const item = normalizeSegmentObject(rawItem);
    const segment = normalizeSegmentObject(item.segment_analysis || item.analysis || item.segment);
    return {
      ...item,
      segment_index: item?.segment_index ?? item?.index ?? index + 1,
      start_time: firstValue(item.start_time, item.start, item.time_start, item.begin, item.from, item.time),
      end_time: firstValue(item.end_time, item.end, item.time_end, item.finish, item.to),
      segment_reason: firstValue(item.segment_reason, item.reason, item.purpose, item.title),
      purpose: firstValue(item.purpose, item.segment_reason, item.reason, item.title),
      segment_analysis: {
        ...segment,
        visual: firstValue(segment.visual, segment.visual_description, segment.picture, item.visual, item.visual_description, item.picture, item.scene),
        camera: firstValue(segment.camera, segment.camera_movement, segment.shot, item.camera, item.camera_movement, item.shot),
        composition: firstValue(segment.composition, item.composition),
        subtitle: firstValue(segment.subtitle, segment.dialogue, segment.voiceover, segment.narration, item.subtitle, item.dialogue, item.voiceover, item.narration),
        screenText: firstValue(segment.screenText, segment.screen_text, segment.onscreen_text, segment.on_screen_text, segment.text_overlay, item.screenText, item.screen_text, item.onscreen_text, item.on_screen_text, item.text_overlay),
        emotion: firstValue(segment.emotion, item.emotion),
        selling: firstValue(segment.selling, item.selling),
        conversion: firstValue(segment.conversion, item.conversion),
        rhythm: firstValue(segment.rhythm, item.rhythm),
      },
    };
  }).filter((item: unknown) => item && typeof item === 'object');
  return {
    ...source,
    global_analysis: global,
    timeline,
  };
};

const buildJsonRepairPrompt = (rawText: string, parseError: string) => `你是严格 JSON 修复器。请把下面的视频拆解模型返回内容修复为一个严格 JSON 对象。

必须满足：
1. 只输出 JSON，不要 Markdown，不要解释。
2. 必须包含 global_analysis 对象。
3. 必须包含 timeline 数组。
4. timeline 每一项尽量包含 start_time、end_time、segment_reason、segment_analysis。
5. 如果原文使用 segments、shots、breakdown、scene_breakdown、timeline_segments，请统一改成 timeline。
6. 不要重新分析视频，只整理和修复已有内容。

解析错误：
${parseError}

原始内容：
${rawText.slice(0, 24000)}`;

const downloadBinaryFile = async (fileName: string, bytes: Uint8Array) => {
  if (isTauri()) {
    const { saveBinaryWithDialog } = await import('../../utils/tauri-bridge');
    await saveBinaryWithDialog(bytes, fileName, [{ name: 'Excel 文件', extensions: ['xlsx'] }]);
    return;
  }

  const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const buildBreakdownSummaryFromAnalysis = (data: unknown): VideoBreakdownSummary => {
  const source = normalizeSegmentObject(data);
  const global = normalizeSegmentObject(source.global_analysis);
  const brief = normalizeSegmentObject(global.script_generation_brief);
  const hook = normalizeSegmentObject(global.hook);
  const hookScore = normalizeSegmentObject(global.hookScore);
  return {
    videoSummary: asText(global.video_summary ?? source.video_summary, '模型已完成整条视频拆解'),
    targetAudience: asText(global.target_audience ?? source.target_audience, ''),
    hook: asText(hook.content ?? global.hook, ''),
    hookScore: asText(hookScore.score ? `${hookScore.score}/10：${hookScore.reason || ''}` : global.hookScore, ''),
    toneStyle: '',
    rhythmStructure: asText(global.rhythm ?? brief.rhythm_rule, ''),
    sellingLogic: asText(global.selling, ''),
    conversionPath: asText(global.conversion, ''),
    viralPoints: asText(global.viral, ''),
    retentionDesign: '',
    formula: asText(global.formula, ''),
    replicationAdvice: asText(brief.replicable_structure ?? source.replication_advice, ''),
  };
};

const buildTimelineRowsFromAnalysis = (data: unknown): VideoTimelineRow[] => {
  const normalizedData = normalizeVideoAnalysisData(data);
  const timeline = Array.isArray(normalizedData.timeline) ? normalizedData.timeline : [];
  if (timeline.length === 0) throw new Error('拆解 JSON 中缺少 timeline');

  const rows = timeline.map((rawItem: unknown, index: number) => {
    const item = normalizeSegmentObject(rawItem);
    const segment = normalizeSegmentObject(item.segment_analysis);
    const subtitlePayload = normalizeSegmentObject(segment.subtitle);
    const subtitle = asText(subtitlePayload.text ?? segment.subtitle ?? item.subtitle, '');
    const base = {
      id: `seg-real-${Date.now()}-${index}`,
      second: asText(item.start_time, `00:${String(index * 3).padStart(2, '0')}`),
      endSecond: asText(item.end_time, `00:${String((index + 1) * 3).padStart(2, '0')}`),
      frameLabel: asText(item.frame_image, `segment_${String(index + 1).padStart(2, '0')}`),
      visual: asText(segment.visual ?? item.visual ?? item.visual_description, '模型已返回片段画面分析'),
      camera: asText(segment.camera ?? item.camera ?? item.camera_movement, ''),
      subtitle,
      tone: '',
      voice: subtitle,
      purpose: asText(item.purpose ?? item.segment_reason, '片段拆解'),
      replication: asText(item.replication, ''),
    };
    return {
      ...base,
      analysis: {
        hook: '',
        hookScore: '',
        tone: '',
        selling: asText(segment.selling, ''),
        camera: base.camera,
        composition: asText(segment.composition ?? item.composition, ''),
        subtitle,
        screenText: asText(segment.screenText ?? segment.screen_text ?? segment.onscreen_text ?? item.screenText ?? item.screen_text ?? item.onscreen_text, ''),
        emotion: asText(segment.emotion ?? item.emotion, ''),
        rhythm: asText(segment.rhythm ?? item.rhythm, ''),
        conversion: asText(segment.conversion, ''),
        viral: asText(segment.viral, ''),
        formula: '',
      },
    };
  }).filter((row: VideoTimelineRow) => row.second || row.endSecond || row.visual || row.subtitle || row.purpose);

  if (rows.length === 0) throw new Error('拆解 JSON 中没有可用片段');
  return rows;
};

const buildVideoAnalyzePrompt = (params: {
  analyzePrompt: string;
  selectedAnalysisOptions: string[];
  frameInterval: string;
  customFrameInterval: string;
  videoLink: string;
  fileName?: string;
}) => {
  const interval = params.frameInterval === 'custom' ? params.customFrameInterval || 'custom' : params.frameInterval;
  return `${params.analyzePrompt}

【本次视频拆解参数】
{
  "selected_analysis_options": ${JSON.stringify(params.selectedAnalysisOptions)},
  "frame_interval_seconds": ${JSON.stringify(interval)},
  "video_source": ${JSON.stringify(params.fileName ? `本地上传视频：${params.fileName}` : params.videoLink || '未提供视频源')},
  "output_language": "zh-CN"
}

【执行要求】
1. 如果收到视频文件，请直接理解视频画面、字幕、口播、节奏和镜头变化。
2. 如果只收到视频链接，请基于链接可访问内容和用户提供信息尽力拆解；无法访问时必须在 video_summary 中说明无法直接读取链接。
3. 必须输出严格 JSON，且 timeline 必须是数组。
4. timeline 的每个片段必须包含 start_time、end_time、segment_reason、segment_analysis。
5. timeline 的每个片段必须包含 screenText 字段，用于拆解画面中的大字报、贴纸文字、价格、卖点标签、按钮文案等非语音字幕文字；没有则返回空字符串。
6. global_analysis 只写整条视频总结，timeline 只写片段独有内容，不要把开头钩子、整体节奏、整体卖点逻辑重复写到每个片段。
7. 不要输出 Markdown，不要输出代码块。`;
};

export default function VideoAnalyzePanel({
  textModel,
  apiConfig,
  analyzePrompt,
  videoTaskMode,
  frameInterval,
  timelineRows,
  breakdownSummary,
  selectedAnalysisOptions,
  expandedSegmentIds,
  analysisOptions,
  onVideoTaskModeChange,
  onFrameIntervalChange,
  onSelectedAnalysisOptionsChange,
  onTimelineRowsChange,
  onBreakdownSummaryChange,
  onExpandedSegmentIdsChange,
  onSendToScript,
}: VideoAnalyzePanelProps) {
  const selectedSet = new Set(selectedAnalysisOptions);
  const expandedSet = new Set(expandedSegmentIds);
  const globalAnalysisOptionIds = new Set(['hook', 'hookScore', 'selling', 'rhythm', 'conversion', 'viral', 'formula']);
  const segmentAnalysisOptionIds = selectedAnalysisOptions.filter(optionId => !globalAnalysisOptionIds.has(optionId));
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreviewUrl, setVideoPreviewUrl] = useState('');
  const [videoLink, setVideoLink] = useState('');
  const [customFrameInterval, setCustomFrameInterval] = useState('');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isDownloadingVideo, setIsDownloadingVideo] = useState(false);
  const [isVideoDragging, setIsVideoDragging] = useState(false);
  const [downloadedVideoPath, setDownloadedVideoPath] = useState('');
  const [analyzeError, setAnalyzeError] = useState('');
  const [rawAnalyzeJson, setRawAnalyzeJson] = useState('');
  const [isResultEditing, setIsResultEditing] = useState(false);
  const analyzeAbortRef = useRef<AbortController | null>(null);
  const videoAnalyzeRequestIdRef = useRef('');
  const textRepairRequestIdRef = useRef('');

  useEffect(() => {
    return () => {
      if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    };
  }, [videoPreviewUrl]);

  const toggleAnalysisOption = (id: string) => {
    onSelectedAnalysisOptionsChange(
      selectedSet.has(id)
        ? selectedAnalysisOptions.filter(item => item !== id)
        : [...selectedAnalysisOptions, id]
    );
  };
  const toggleSegment = (id: string) => {
    onExpandedSegmentIdsChange(
      expandedSet.has(id)
        ? expandedSegmentIds.filter(item => item !== id)
        : [...expandedSegmentIds, id]
    );
  };

  const updateSummaryField = (key: keyof VideoBreakdownSummary, value: string) => {
    onBreakdownSummaryChange({
      ...(breakdownSummary || {
        videoSummary: '',
        targetAudience: '',
        hook: '',
        hookScore: '',
        toneStyle: '',
        rhythmStructure: '',
        sellingLogic: '',
        conversionPath: '',
        viralPoints: '',
        retentionDesign: '',
        formula: '',
        replicationAdvice: '',
      }),
      [key]: value,
    });
  };

  const updateTimelineRow = (id: string, patch: Partial<VideoTimelineRow>) => {
    onTimelineRowsChange(timelineRows.map(row => row.id === id ? { ...row, ...patch } : row));
  };

  const updateTimelineAnalysis = (id: string, optionId: string, value: string) => {
    onTimelineRowsChange(timelineRows.map(row => row.id === id
      ? { ...row, analysis: { ...row.analysis, [optionId]: value } }
      : row
    ));
  };
  const handleVideoFileChange = (file: File | null) => {
    if (videoPreviewUrl) URL.revokeObjectURL(videoPreviewUrl);
    setVideoFile(file);
    setVideoPreviewUrl(file ? URL.createObjectURL(file) : '');
    setDownloadedVideoPath('');
    setAnalyzeError('');
  };

  const handleVideoDrop = (event: React.DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsVideoDragging(false);
    const file = extractDroppedVideoFile(event.dataTransfer);
    if (!file) {
      setAnalyzeError('请拖入 MP4 / MOV / WEBM 等视频文件');
      return;
    }
    handleVideoFileChange(file);
  };

  const handleDownloadVideoLink = async () => {
    if (!videoLink.trim()) {
      setAnalyzeError('请先粘贴抖音视频链接');
      return;
    }
    setIsDownloadingVideo(true);
    setAnalyzeError('');
    try {
      logRuntime('video', 'info', '视频链接下载按钮触发', { url: videoLink });
      const result = await downloadDouyinVideo(videoLink);
      const { readFile } = await import('@tauri-apps/plugin-fs');
      const bytes = await readFile(result.filePath);
      const blob = new Blob([bytes], { type: result.mimeType || 'video/mp4' });
      const file = new File([blob], result.fileName || 'douyin-video.mp4', { type: blob.type || 'video/mp4' });
      handleVideoFileChange(file);
      setDownloadedVideoPath(result.filePath);
      logRuntime('video', 'info', '视频链接下载后已载入预览', { fileName: result.fileName, bytes: bytes.length, filePath: result.filePath });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error || '视频链接下载失败');
      logRuntime('video', 'error', '视频链接下载流程失败', message);
      console.error('❌ [VIDEO DOWNLOAD] 抖音视频下载失败详情:\n', message);
      setAnalyzeError(message.split('\n')[0] || '视频链接下载失败');
    } finally {
      setIsDownloadingVideo(false);
    }
  };

  const stopVideoAnalyze = () => {
    analyzeAbortRef.current?.abort();
    if (videoAnalyzeRequestIdRef.current) {
      cancelBackendVideoAnalysis(videoAnalyzeRequestIdRef.current).catch(() => undefined);
    }
    if (textRepairRequestIdRef.current) {
      cancelBackendTextGeneration(textRepairRequestIdRef.current).catch(() => undefined);
    }
    setIsAnalyzing(false);
    setAnalyzeError('已停止视频拆解');
    logRuntime('video', 'warn', '用户停止视频拆解', {
      videoRequestId: videoAnalyzeRequestIdRef.current,
      repairRequestId: textRepairRequestIdRef.current,
    }, videoAnalyzeRequestIdRef.current || undefined);
  };

  const runVideoAnalyze = async () => {
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim() || !textModel.trim()) {
      setAnalyzeError('请先配置文字模型、API Key 和接口地址');
      return;
    }
    if (!videoFile && !videoLink.trim()) {
      setAnalyzeError('请先上传视频或填写视频链接');
      return;
    }
    const controller = new AbortController();
    analyzeAbortRef.current = controller;
    setIsAnalyzing(true);
    setAnalyzeError('');
    setRawAnalyzeJson('');
    try {
      const prompt = buildVideoAnalyzePrompt({
        analyzePrompt,
        selectedAnalysisOptions,
        frameInterval,
        customFrameInterval,
        videoLink,
        fileName: videoFile?.name,
      });
      const requestId = `video-analyze-${Date.now().toString(36)}`;
      videoAnalyzeRequestIdRef.current = requestId;
      logRuntime('video', 'info', '开始视频拆解流程', {
        requestId,
        model: textModel,
        hasVideoFile: Boolean(videoFile),
        downloadedVideoPath,
        frameInterval,
        selectedAnalysisOptions,
        promptChars: prompt.length,
      }, requestId);
      const videoDataUrl = videoFile ? await fileToDataUrl(videoFile) : '';
      if (controller.signal.aborted) throw new DOMException('视频拆解已停止', 'AbortError');
      const analyzeResponse = videoFile
        ? await runBackendVideoAnalysis({
          requestId,
          endpoint: apiConfig.endpoint,
          apiKey: apiConfig.apiKey,
          textModel,
          prompt,
          videoFilePath: downloadedVideoPath || undefined,
          videoFileName: videoFile.name,
          videoBytes: downloadedVideoPath ? undefined : await fileToBytes(videoFile),
          mimeType: videoFile.type || 'video/mp4',
          maxTokens: 8000,
          temperature: 0.2,
          timeoutMs: 600000,
        })
        : null;
      if (controller.signal.aborted) throw new DOMException('视频拆解已停止', 'AbortError');
      const text = analyzeResponse
        ? analyzeResponse.text
        : await callTextViaProxy({
          endpoint: apiConfig.endpoint,
          apiKey: apiConfig.apiKey,
          model: textModel,
          prompt,
          productImages: videoDataUrl ? [videoDataUrl] : [],
          maxTokens: 8000,
          temperature: 0.2,
          timeoutMs: 600000,
          retryCount: 3,
          labelMode: 'fixed',
          requestId,
          signal: controller.signal,
        });
      if (controller.signal.aborted) throw new DOMException('视频拆解已停止', 'AbortError');
      let data = normalizeVideoAnalysisData(extractJsonObject(text, requestId));
      let summary = buildBreakdownSummaryFromAnalysis(data);
      let rows: VideoTimelineRow[] = [];
      try {
        rows = buildTimelineRowsFromAnalysis(data);
      } catch (parseError) {
        const reason = parseError instanceof Error ? parseError.message : String(parseError);
        logRuntime('video', 'warn', '视频拆解本地结构归一化失败，准备调用模型纠错', {
          reason,
          rawChars: text.length,
        }, requestId);
        const repairPrompt = buildJsonRepairPrompt(text, reason);
        const repairRequestId = `${requestId}-repair`;
        textRepairRequestIdRef.current = repairRequestId;
        const repairedText = isTauri()
          ? (await runBackendTextGeneration({
            requestId: repairRequestId,
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            textModel,
            prompt: repairPrompt,
            productImages: [],
            referenceImages: [],
            productImagePaths: [],
            referenceImagePaths: [],
            maxTokens: 10000,
            temperature: 0,
            stream: false,
            labelMode: 'fixed',
          })).text
          : await callTextViaProxy({
            endpoint: apiConfig.endpoint,
            apiKey: apiConfig.apiKey,
            model: textModel,
            prompt: repairPrompt,
            productImages: [],
            referenceImages: [],
            maxTokens: 10000,
            temperature: 0,
            timeoutMs: 180000,
            retryCount: 2,
            labelMode: 'fixed',
            requestId: repairRequestId,
            signal: controller.signal,
          });
        if (controller.signal.aborted) throw new DOMException('视频拆解已停止', 'AbortError');
        try {
          data = normalizeVideoAnalysisData(extractJsonObject(repairedText, repairRequestId));
          summary = buildBreakdownSummaryFromAnalysis(data);
          rows = buildTimelineRowsFromAnalysis(data);
          logRuntime('video', 'info', '视频拆解 JSON 模型纠错完成', {
            repairedChars: repairedText.length,
            segments: rows.length,
          }, requestId);
        } catch (repairError) {
          logRuntime('video', 'error', '视频拆解 JSON 模型纠错后仍无法完整解析', {
            error: repairError instanceof Error ? repairError.message : String(repairError),
            repairedChars: repairedText.length,
          }, requestId);
          const partialTimeline = Array.isArray(data.timeline) ? data.timeline : [];
          const partialRows = partialTimeline.length > 0
            ? partialTimeline.map((rawItem: unknown, index: number) => {
              const item = normalizeSegmentObject(rawItem);
              const segment = normalizeSegmentObject(item.segment_analysis);
              return {
              id: `seg-partial-${Date.now()}-${index}`,
              second: asText(item.start_time, `00:${String(index * 3).padStart(2, '0')}`),
              endSecond: asText(item.end_time, `00:${String((index + 1) * 3).padStart(2, '0')}`),
              frameLabel: `segment_${String(index + 1).padStart(2, '0')}`,
              visual: asText(segment.visual ?? item.visual, ''),
              camera: asText(segment.camera ?? item.camera, ''),
              subtitle: asText(segment.subtitle ?? item.subtitle, ''),
              tone: '',
              voice: asText(segment.subtitle ?? item.subtitle, ''),
              purpose: asText(item.purpose ?? item.segment_reason, '片段拆解'),
              replication: '',
              analysis: {
                hook: '',
                hookScore: '',
                tone: '',
                selling: asText(segment.selling, ''),
                camera: asText(segment.camera ?? item.camera, ''),
                composition: asText(segment.composition, ''),
                subtitle: asText(segment.subtitle ?? item.subtitle, ''),
                screenText: asText(segment.screenText ?? segment.screen_text, ''),
                emotion: asText(segment.emotion, ''),
                rhythm: '',
                conversion: asText(segment.conversion, ''),
                viral: '',
                formula: '',
              },
            };
            }).filter((row: VideoTimelineRow) => row.visual || row.subtitle || row.purpose)
            : [];
          if (partialRows.length === 0) throw repairError;
          rows = partialRows;
          logRuntime('video', 'warn', '视频拆解使用部分可解析片段继续展示', {
            segments: rows.length,
          }, requestId);
        }
      }
      logRuntime('video', 'info', '视频拆解 JSON 解析完成', {
        summary: Boolean(summary),
        segments: rows.length,
        rawChars: text.length,
      }, requestId);
      if (controller.signal.aborted) throw new DOMException('视频拆解已停止', 'AbortError');
      setRawAnalyzeJson(JSON.stringify(data, null, 2));
      onBreakdownSummaryChange(summary);
      onTimelineRowsChange(rows);
      onExpandedSegmentIdsChange([]);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setAnalyzeError('已停止视频拆解');
        logRuntime('video', 'warn', '视频拆解已停止', { requestId: videoAnalyzeRequestIdRef.current }, videoAnalyzeRequestIdRef.current || undefined);
        return;
      }
      if (error instanceof Error && error.message.toLowerCase().includes('canceled')) {
        setAnalyzeError('已停止视频拆解');
        logRuntime('video', 'warn', '视频拆解已停止', { requestId: videoAnalyzeRequestIdRef.current }, videoAnalyzeRequestIdRef.current || undefined);
        return;
      }
      logRuntime('video', 'error', '视频拆解流程失败', error instanceof Error ? error.message : String(error));
      setAnalyzeError(error instanceof Error ? error.message : '视频拆解失败');
    } finally {
      setIsAnalyzing(false);
      analyzeAbortRef.current = null;
      videoAnalyzeRequestIdRef.current = '';
      textRepairRequestIdRef.current = '';
    }
  };

  const summaryItems = breakdownSummary
    ? SUMMARY_FIELD_META.map(item => ({ ...item, value: breakdownSummary[item.key] })).filter(item => item.value || isResultEditing)
    : [];

  const exportBreakdownExcel = async () => {
    logRuntime('storage', 'info', '开始导出视频拆解 Excel', { summaryItems: summaryItems.length, segments: timelineRows.length });
    const ExcelJS = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    workbook.creator = BRAND.appName;
    workbook.created = new Date();

    const summarySheet = workbook.addWorksheet('拆解总结');
    summarySheet.columns = [
      { header: '字段', key: 'label', width: 18 },
      { header: '内容', key: 'value', width: 80 },
    ];
    const summaryRows = summaryItems.length ? summaryItems : [{ label: '状态', value: '拆解总结待解析' }];
    summaryRows.forEach(item => summarySheet.addRow({ label: item.label, value: item.value }));
    summarySheet.getRow(1).font = { bold: true };
    summarySheet.getColumn(2).alignment = { wrapText: true, vertical: 'top' };

    const segmentSheet = workbook.addWorksheet('片段拆解');
    segmentSheet.columns = [
      { header: '序号', key: 'index', width: 8 },
      { header: '开始时间', key: 'start', width: 12 },
      { header: '结束时间', key: 'end', width: 12 },
      { header: '片段作用', key: 'purpose', width: 28 },
      { header: '画面内容', key: 'visual', width: 36 },
      { header: '镜头运镜', key: 'camera', width: 28 },
      { header: '字幕口播', key: 'subtitle', width: 32 },
      { header: '片段分析', key: 'analysis', width: 56 },
    ];
    const selectedSegmentOptions = segmentAnalysisOptionIds
      .map(optionId => analysisOptions.find(option => option.id === optionId)?.label || optionId);
    if (timelineRows.length === 0) {
      segmentSheet.addRow({ purpose: '拆解片段待解析' });
    } else {
      for (const [index, row] of timelineRows.entries()) {
        const analysis = selectedSegmentOptions
          .map((label, optionIndex) => `${label}: ${row.analysis[segmentAnalysisOptionIds[optionIndex]] || ''}`)
          .filter(Boolean)
          .join('\n');
        const excelRow = segmentSheet.addRow({
          index: index + 1,
          start: row.second,
          end: row.endSecond,
          purpose: row.purpose || '',
          visual: row.visual || '',
          camera: row.camera || '',
          subtitle: row.subtitle || '',
          analysis,
        });
        excelRow.height = 72;
      }
    }
    segmentSheet.getRow(1).font = { bold: true };
    segmentSheet.eachRow(row => {
      row.alignment = { wrapText: true, vertical: 'top' };
    });

    const stamp = new Date()
      .toLocaleString('zh-CN', { hour12: false })
      .replace(/[/:]/g, '')
      .replace(/\s+/g, '-');
    try {
      const buffer = await workbook.xlsx.writeBuffer();
      await downloadBinaryFile(`视频拆解-${stamp}.xlsx`, new Uint8Array(buffer));
      logRuntime('storage', 'info', '视频拆解 Excel 导出完成', { bytes: buffer.byteLength, segments: timelineRows.length });
    } catch (error) {
      logRuntime('storage', 'error', '视频拆解 Excel 导出失败', error instanceof Error ? error.message : String(error));
      console.error('❌ [VIDEO ANALYZE] 导出 Excel 失败:', error);
      setAnalyzeError(error instanceof Error ? error.message : '导出 Excel 失败');
    }
  };

  return (
    <div className="grid grid-cols-[320px_minmax(0,1fr)] 2xl:grid-cols-[360px_minmax(0,1fr)] gap-4 min-h-full">
      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/35 p-4 flex flex-col gap-3">
        <PanelTitle title="原视频导入" desc="当前按后端任务模式设计，前端只负责配置和展示" />
        <div className="flex bg-bg-input rounded-btn border-line border-border-line/20 overflow-hidden shadow-btn">
          <button onClick={() => onVideoTaskModeChange('single')} className={`flex-1 py-2 text-[10px] 2xl:text-xs font-bold tracking-wider transition-all ${videoTaskMode === 'single' ? 'bg-secondary/20 text-secondary' : 'text-text-main/40 hover:text-text-main/70 hover:bg-white/5'}`}>单次生成</button>
          <button disabled className="flex-1 py-2 text-[10px] 2xl:text-xs font-bold tracking-wider transition-all text-text-main/25 bg-bg-input/40 cursor-not-allowed" title="批量生成后续接入后端视频任务队列">批量生成</button>
        </div>
        <div className="rounded-btn border-line border-secondary/15 bg-secondary/5 px-3 py-2">
          <div className="text-[10px] font-bold text-secondary/80 tracking-widest">后端任务模式</div>
          <div className="mt-1 text-[10px] leading-4 text-text-main/45">单次生成会按一个视频创建一个后端任务；批量生成后续会按文件夹/多视频创建队列任务。</div>
        </div>
        <label
          className={`rounded-btn border-line border-dashed min-h-44 flex flex-col items-center justify-center text-center px-4 cursor-pointer transition-all overflow-hidden ${
            isVideoDragging
              ? 'border-secondary/80 bg-secondary/15 shadow-[0_0_28px_rgba(var(--color-secondary)/0.25)]'
              : 'border-secondary/35 bg-secondary/5 hover:bg-secondary/10'
          }`}
          onDragEnter={(event) => {
            event.preventDefault();
            event.stopPropagation();
            setIsVideoDragging(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'copy';
            setIsVideoDragging(true);
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
              setIsVideoDragging(false);
            }
          }}
          onDrop={handleVideoDrop}
        >
          {videoPreviewUrl ? <video src={videoPreviewUrl} controls className="w-full max-h-40 rounded-btn bg-black/40" /> : (
            <>
              <span className="text-3xl opacity-60">⬆️</span>
              <div className="mt-2 text-sm font-bold text-text-main/80">上传本地视频</div>
              <div className="mt-1 text-[10px] text-text-main/40">点击选择或拖入 MP4 / MOV / WEBM，直接交给多模态模型拆解</div>
            </>
          )}
          <input type="file" accept="video/mp4,video/quicktime,video/webm,video/*" className="hidden" onChange={(event) => handleVideoFileChange(event.currentTarget.files?.[0] || null)} />
        </label>
        {videoFile && (
          <div className="rounded-btn border-line border-secondary/15 bg-secondary/5 px-3 py-2 flex items-center justify-between gap-2">
            <span className="text-[10px] text-text-main/55 truncate">{videoFile.name}</span>
            <button onClick={() => handleVideoFileChange(null)} className="shrink-0 text-[10px] text-text-main/35 hover:text-secondary">移除</button>
          </div>
        )}
        <div>
          <label className="text-[10px] font-bold text-text-main/45 tracking-widest">视频链接</label>
          <div className="mt-2 flex gap-2">
            <input value={videoLink} onChange={(event) => setVideoLink(event.target.value)} className="flex-1 rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/45" placeholder="粘贴抖音链接，点击下载按钮" />
            <button onClick={handleDownloadVideoLink} disabled={isDownloadingVideo} className="px-3 rounded-btn border-line border-secondary/30 bg-secondary/10 text-xs font-bold text-secondary disabled:opacity-50 disabled:cursor-not-allowed">{isDownloadingVideo ? '下载中' : '下载'}</button>
          </div>
          {downloadedVideoPath && <div className="mt-2 text-[10px] leading-4 text-text-main/35 break-all">已下载到本地临时目录：{downloadedVideoPath}</div>}
        </div>
        <div className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] font-bold text-text-main/45 tracking-widest">抽帧间隔</div>
              <div className="mt-1 text-[10px] text-text-main/35">智能模式可由模型自动决定片段边界</div>
            </div>
            <select value={frameInterval} onChange={(event) => onFrameIntervalChange(event.target.value)} className="w-28 rounded-btn border-line border-secondary/25 bg-bg-input px-2 py-2 text-xs font-mono text-secondary outline-none focus:border-secondary/50">
              <option value="smart">智能拆解</option>
              <option value="none">不抽帧</option>
              <option value="1">每 1 秒</option>
              <option value="3">每 3 秒</option>
              <option value="custom">自定义</option>
            </select>
          </div>
          {frameInterval === 'custom' && <input value={customFrameInterval} onChange={(event) => setCustomFrameInterval(event.target.value)} className="mt-2 w-full rounded-btn border-line border-border-line/20 bg-bg-input px-3 py-2 text-xs outline-none focus:border-secondary/45" placeholder="输入自定义秒数，例如 2" />}
        </div>
        <div className="rounded-btn border-line border-border-line/15 bg-bg-panel/45 p-3">
          <div className="text-[10px] text-text-main/40">视频理解模型</div>
          <div className="mt-1 text-xs font-mono text-secondary truncate">{textModel}</div>
        </div>
        {analyzeError && <div className="rounded-btn border-line border-red-400/30 bg-red-500/10 px-3 py-2 text-[10px] leading-4 text-red-300">{analyzeError}</div>}
        <button
          onClick={isAnalyzing ? stopVideoAnalyze : runVideoAnalyze}
          className={`mt-auto rounded-btn border-line py-3 text-sm font-black transition ${
            isAnalyzing
              ? 'border-red-400/45 bg-red-500/15 text-red-300 hover:bg-red-500/25'
              : 'border-secondary/40 bg-secondary/20 text-secondary hover:bg-secondary/30'
          }`}
        >
          {isAnalyzing ? '正在拆解-点击停止' : '开始视频拆解'}
        </button>
      </section>

      <section className="rounded-panel border-line border-border-line/15 bg-bg-input/25 p-4 min-w-0">
        <PanelTitle title="片段拆解结果" desc="默认折叠显示，点击片段可展开查看勾选项分析" />
        <div className="mt-4 rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-3">
          <details className="group">
            <summary className="flex items-center justify-between gap-3 cursor-pointer list-none select-none">
              <div>
                <div className="text-[10px] font-bold text-text-main/45 tracking-widest">分析内容选择</div>
                <div className="mt-1 text-[10px] text-text-main/35">默认折叠，展开后选择本次需要拆解的维度</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-[10px] font-mono text-secondary">{selectedAnalysisOptions.length}/{analysisOptions.length}</span>
                <span className="text-[10px] text-text-main/35 group-open:rotate-90 transition-transform">▶</span>
              </div>
            </summary>
            <div className="mt-3 flex items-center gap-2 flex-wrap">
              <button onClick={() => onSelectedAnalysisOptionsChange(analysisOptions.map(option => option.id))} className="px-2 py-1 rounded-btn border-line border-secondary/25 bg-secondary/10 text-[10px] text-secondary hover:bg-secondary/20">全选</button>
              <button onClick={() => onSelectedAnalysisOptionsChange([])} className="px-2 py-1 rounded-btn border-line border-border-line/15 bg-bg-input text-[10px] text-text-main/45 hover:text-text-main">清空</button>
            </div>
            <div className="mt-3 grid grid-cols-4 2xl:grid-cols-6 gap-1.5">
              {analysisOptions.map(option => {
                const selected = selectedSet.has(option.id);
                return (
                  <button key={option.id} onClick={() => toggleAnalysisOption(option.id)} className={`rounded-btn border-line px-2 py-1.5 text-left transition-all ${selected ? 'border-secondary/45 bg-secondary/15 text-secondary shadow-btn' : 'border-border-line/15 bg-bg-input/45 text-text-main/55 hover:border-secondary/25 hover:text-text-main/80'}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] 2xl:text-[11px] font-black leading-4">{option.label}</span>
                      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${selected ? 'bg-secondary' : 'bg-text-main/20'}`}></span>
                    </div>
                    <div className="mt-0.5 text-[8px] 2xl:text-[9px] text-text-main/35 truncate">{option.desc}</div>
                  </button>
                );
              })}
            </div>
          </details>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          <StatusPill label="当前拆解模式" value={frameInterval === 'smart' ? '智能拆解' : '固定间隔'} />
          <StatusPill label="抽帧设置" value={frameInterval === 'smart' ? '智能拆解' : frameInterval === 'none' ? '不抽帧' : frameInterval === 'custom' ? '自定义秒数' : `每 ${frameInterval} 秒`} />
          <StatusPill label="返回片段数" value={`${timelineRows.length} 个片段`} />
        </div>
        {timelineRows.length > 0 && summaryItems.length === 0 && (
          <button
            onClick={() => setIsResultEditing(value => !value)}
            className="mt-3 w-full rounded-btn border-line border-primary/25 bg-primary/8 py-2 text-xs font-bold text-primary hover:bg-primary/15"
          >
            {isResultEditing ? '完成编辑拆解片段' : '编辑拆解片段'}
          </button>
        )}
        {summaryItems.length > 0 && (
          <div className="mt-3 rounded-panel border-line border-primary/20 bg-primary/8 p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-black text-primary">拆解总结</div>
                <div className="mt-1 text-[10px] text-text-main/40">整条视频级信息，发送脚本生成时会作为全局复刻依据</div>
              </div>
              <div className="shrink-0 flex items-center gap-2">
                <span className="text-[10px] font-mono text-primary">{summaryItems.length} 项</span>
                <button
                  onClick={() => setIsResultEditing(value => !value)}
                  className="px-2 py-1 rounded-btn border-line border-primary/25 bg-primary/10 text-[10px] font-bold text-primary hover:bg-primary/20"
                >
                  {isResultEditing ? '完成编辑' : '编辑'}
                </button>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {summaryItems.map(item => isResultEditing ? (
                <label key={item.key} className="rounded-btn border-line border-primary/15 bg-bg-input/55 p-2 min-w-0">
                  <span className="text-[9px] font-bold text-primary/75 tracking-widest">{item.label}</span>
                  <textarea
                    value={item.value}
                    onChange={(event) => updateSummaryField(item.key, event.target.value)}
                    className="mt-1 h-20 w-full resize-none rounded-btn border-line border-border-line/15 bg-bg-panel/70 p-2 text-[11px] leading-5 text-text-main/75 outline-none focus:border-primary/45 custom-scrollbar"
                  />
                </label>
              ) : (
                <MiniInfoBlock key={item.label} label={item.label} value={item.value} />
              ))}
            </div>
          </div>
        )}
        {summaryItems.length === 0 && (
          <div className="mt-3 rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-5 text-center">
            <div className="text-sm font-black text-text-main/60">拆解总结待解析</div>
            <div className="mt-1 text-[10px] text-text-main/35">上传视频并点击开始视频拆解后，这里会显示整条视频的钩子、节奏、卖点和转化总结。</div>
          </div>
        )}
        {rawAnalyzeJson && (
          <details className="mt-3 rounded-btn border-line border-secondary/15 bg-bg-panel/45 p-2">
            <summary className="cursor-pointer text-[10px] font-bold text-secondary">视频拆解原始 JSON</summary>
            <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-[10px] leading-5 text-text-main/55 custom-scrollbar">{rawAnalyzeJson}</pre>
          </details>
        )}
        <div className="mt-4 flex flex-col gap-2">
          {timelineRows.map((row, index) => (
            <div key={row.id} className="rounded-panel border-line border-border-line/15 bg-bg-panel/45 overflow-hidden">
              <button onClick={() => toggleSegment(row.id)} className="w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-secondary/8 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-btn bg-secondary/10 border-line border-secondary/20 flex items-center justify-center text-[10px] font-mono text-secondary shrink-0">{String(index + 1).padStart(2, '0')}</span>
                  <div className="min-w-0">
                    <div className="text-xs 2xl:text-sm font-black text-text-main/80 truncate">片段 {index + 1} · {row.second}-{row.endSecond}</div>
                    <div title={row.purpose} className="mt-0.5 text-[10px] text-text-main/40 truncate">{row.purpose} · {segmentAnalysisOptionIds.length} 个片段分析项</div>
                  </div>
                </div>
                <span className={`text-secondary text-xs transition-transform shrink-0 ${expandedSet.has(row.id) ? 'rotate-90' : ''}`}>▶</span>
              </button>
              {expandedSet.has(row.id) && (
                <div className="border-t-line border-border-line/10 p-3">
                  <div className="min-w-0">
                      <div className="grid grid-cols-2 gap-2">
                        {segmentAnalysisOptionIds.length > 0 ? segmentAnalysisOptionIds.map(optionId => {
                          const option = analysisOptions.find(item => item.id === optionId);
                          return isResultEditing ? (
                            <label key={`${row.id}-${optionId}`} className="rounded-btn border-line border-secondary/15 bg-bg-input/50 p-2 min-w-0">
                              <span className="text-[9px] font-bold text-secondary/75 tracking-widest">{option?.label || optionId}</span>
                              <textarea
                                value={row.analysis[optionId] || ''}
                                onChange={(event) => updateTimelineAnalysis(row.id, optionId, event.target.value)}
                                className="mt-1 h-20 w-full resize-none rounded-btn border-line border-border-line/15 bg-bg-panel/70 p-2 text-[11px] leading-5 text-text-main/75 outline-none focus:border-secondary/45 custom-scrollbar"
                                placeholder="填写片段分析内容"
                              />
                            </label>
                          ) : (
                            <MiniInfoBlock key={`${row.id}-${optionId}`} label={option?.label || optionId} value={row.analysis[optionId] || '等待模型返回对应分析内容'} />
                          );
                        }) : <div className="col-span-2 rounded-btn border-line border-border-line/10 bg-bg-input/45 p-3 text-xs text-text-main/45">请选择需要拆解的分析内容。</div>}
                      </div>
                      {isResultEditing ? (
                        <label className="mt-2 block">
                          <span className="text-[9px] font-bold text-secondary/75 tracking-widest">片段作用</span>
                          <input
                            value={row.purpose}
                            onChange={(event) => updateTimelineRow(row.id, { purpose: event.target.value })}
                            className="mt-1 w-full rounded-btn border-line border-border-line/15 bg-bg-panel/70 px-2 py-1.5 text-[11px] text-text-main/75 outline-none focus:border-secondary/45"
                          />
                        </label>
                      ) : (
                        <div title={row.purpose} className="mt-2 text-[10px] text-secondary/80 truncate">作用：{row.purpose}</div>
                      )}
                  </div>
                </div>
              )}
            </div>
          ))}
          {timelineRows.length === 0 && (
            <div className="rounded-panel border-line border-border-line/15 bg-bg-panel/35 p-8 text-center">
              <div className="text-sm font-black text-text-main/60">拆解片段待解析</div>
              <div className="mt-2 text-xs text-text-main/35">解析完成后会按片段显示时间段、画面内容、口播字幕和画面文字拆解。</div>
            </div>
          )}
        </div>
        <button
          onClick={onSendToScript}
          disabled={timelineRows.length === 0}
          className="mt-4 w-full rounded-btn border-line border-primary/35 bg-primary/12 py-2.5 text-xs font-black text-primary hover:bg-primary/20 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
        >
          发送到：脚本生成
        </button>
        <button
          onClick={exportBreakdownExcel}
          disabled={timelineRows.length === 0 && summaryItems.length === 0}
          className="mt-2 w-full rounded-btn border-line border-secondary/35 bg-secondary/12 py-2.5 text-xs font-black text-secondary hover:bg-secondary/20 transition-all disabled:opacity-45 disabled:cursor-not-allowed"
        >
          导出Excel文件
        </button>
      </section>
    </div>
  );
}

const SUMMARY_FIELD_META: Array<{ key: keyof VideoBreakdownSummary; label: string }> = [
  { key: 'videoSummary', label: '视频概括' },
  { key: 'hook', label: '开头钩子' },
  { key: 'hookScore', label: '钩子评分' },
  { key: 'rhythmStructure', label: '节奏结构' },
  { key: 'sellingLogic', label: '卖点逻辑' },
  { key: 'conversionPath', label: '转化路径' },
  { key: 'replicationAdvice', label: '复刻建议' },
];

function StatusPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-btn border-line border-secondary/15 bg-secondary/5 px-3 py-2 min-w-0">
      <div className="text-[10px] text-text-main/45 truncate">{label}</div>
      <div title={value} className="mt-1 text-xs font-mono text-secondary truncate">{value}</div>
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

function MiniInfoBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-btn border-line border-border-line/10 bg-bg-input/45 p-2 min-w-0">
      <div className="text-[9px] font-bold text-text-main/35 tracking-widest">{label}</div>
      <div title={value} className="mt-1 text-[11px] leading-5 text-text-main/70 line-clamp-2">{value}</div>
    </div>
  );
}
