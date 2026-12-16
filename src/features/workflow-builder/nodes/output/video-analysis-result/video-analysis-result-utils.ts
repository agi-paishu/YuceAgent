export type ParsedVideoAnalysisResult =
  | { kind: 'empty'; rawText: string }
  | { kind: 'json'; rawText: string; value: unknown }
  | { kind: 'text'; rawText: string; error?: string };

export interface VideoAnalysisSummaryItem {
  key: string;
  label: string;
  value: string;
}

export interface VideoAnalysisTimelineRow {
  id: string;
  index: number;
  timeRange: string;
  purpose: string;
  visual: string;
  camera: string;
  subtitle: string;
  screenText: string;
  selling: string;
  emotion: string;
  rhythm: string;
  conversion: string;
  composition: string;
}

export interface VideoAnalysisVisualModel {
  summaryItems: VideoAnalysisSummaryItem[];
  timelineRows: VideoAnalysisTimelineRow[];
}

const stripMarkdownFence = (text: string) => {
  const trimmed = text.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch?.[1]?.trim() || trimmed;
};

const tryParseJson = (text: string) => {
  try {
    return { ok: true as const, value: JSON.parse(text) as unknown };
  } catch (error) {
    return {
      ok: false as const,
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

const extractJsonCandidate = (text: string) => {
  const candidates = [
    { start: text.indexOf('{'), end: text.lastIndexOf('}') },
    { start: text.indexOf('['), end: text.lastIndexOf(']') },
  ].filter(candidate => candidate.start >= 0 && candidate.end > candidate.start);

  const best = candidates.sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
  return best ? text.slice(best.start, best.end + 1).trim() : '';
};

export const parseVideoAnalysisResult = (rawText: string): ParsedVideoAnalysisResult => {
  const text = rawText.trim();
  if (!text) return { kind: 'empty', rawText };

  const fenced = stripMarkdownFence(text);
  const direct = tryParseJson(fenced);
  if (direct.ok) return { kind: 'json', rawText, value: direct.value };

  const candidate = extractJsonCandidate(fenced);
  if (candidate && candidate !== fenced) {
    const extracted = tryParseJson(candidate);
    if (extracted.ok) return { kind: 'json', rawText, value: extracted.value };
  }

  return { kind: 'text', rawText, error: direct.error };
};

const normalizeRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};

const asText = (value: unknown, fallback = ''): string => {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(item => asText(item)).filter(Boolean).join('；');
  if (value && typeof value === 'object') {
    const record = normalizeRecord(value);
    const preferred = record.content ?? record.text ?? record.summary ?? record.description ?? record.reason;
    if (preferred !== undefined) return asText(preferred, fallback);
    return JSON.stringify(value);
  }
  return fallback;
};

const firstValue = (...values: unknown[]) =>
  values.find(value => value !== undefined && value !== null && value !== '');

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

  return Object.values(source)
    .filter(Array.isArray)
    .find(items => items.some(item => {
      const record = normalizeRecord(item);
      return Boolean(record.start_time ?? record.start ?? record.time_start ?? record.begin ?? record.from ?? record.end_time ?? record.end ?? record.time_end);
    })) || [];
};

const compactSummaryValue = (value: unknown) => asText(value).slice(0, 360);

export const buildVideoAnalysisVisualModel = (value: unknown): VideoAnalysisVisualModel => {
  const source = normalizeRecord(value);
  const global = normalizeRecord(source.global_analysis ?? source.globalAnalysis ?? source.summary ?? source.video_summary ?? {});
  const brief = normalizeRecord(global.script_generation_brief);
  const hook = normalizeRecord(global.hook);
  const hookScore = normalizeRecord(global.hookScore ?? global.hook_score);

  const summaryCandidates: VideoAnalysisSummaryItem[] = [
    { key: 'videoSummary', label: '视频概括', value: compactSummaryValue(global.video_summary ?? source.video_summary ?? source.summary) },
    { key: 'targetAudience', label: '目标人群', value: compactSummaryValue(global.target_audience ?? source.target_audience) },
    { key: 'hook', label: '开头钩子', value: compactSummaryValue(hook.content ?? global.hook) },
    { key: 'hookScore', label: '钩子评分', value: compactSummaryValue(hookScore.score ? `${hookScore.score}/10：${hookScore.reason || ''}` : global.hookScore ?? global.hook_score) },
    { key: 'rhythm', label: '节奏结构', value: compactSummaryValue(global.rhythm ?? global.rhythm_structure ?? brief.rhythm_rule) },
    { key: 'selling', label: '卖点逻辑', value: compactSummaryValue(global.selling ?? global.selling_logic) },
    { key: 'conversion', label: '转化路径', value: compactSummaryValue(global.conversion ?? global.conversion_path) },
    { key: 'viral', label: '传播点', value: compactSummaryValue(global.viral ?? global.viral_points) },
    { key: 'formula', label: '内容公式', value: compactSummaryValue(global.formula) },
    { key: 'replication', label: '复刻建议', value: compactSummaryValue(brief.replicable_structure ?? source.replication_advice ?? global.replication) },
  ].filter(item => item.value);

  const timelineRows = findTimelineArray(source).map((rawItem, index) => {
    const item = normalizeRecord(rawItem);
    const segment = normalizeRecord(item.segment_analysis ?? item.analysis ?? item.segment);
    const subtitlePayload = normalizeRecord(segment.subtitle);
    const start = asText(firstValue(item.start_time, item.start, item.time_start, item.begin, item.from, item.time), '');
    const end = asText(firstValue(item.end_time, item.end, item.time_end, item.finish, item.to), '');
    const subtitle = asText(firstValue(subtitlePayload.text, segment.subtitle, item.subtitle, item.dialogue, item.voiceover, item.narration), '');
    return {
      id: `video-analysis-row-${index}`,
      index: Number(item.segment_index ?? item.index ?? index + 1) || index + 1,
      timeRange: start || end ? `${start || '--'}-${end || '--'}` : `片段 ${index + 1}`,
      purpose: asText(firstValue(item.purpose, item.segment_reason, item.reason, item.title), '片段拆解'),
      visual: asText(firstValue(segment.visual, segment.visual_description, segment.picture, item.visual, item.visual_description, item.picture, item.scene), ''),
      camera: asText(firstValue(segment.camera, segment.camera_movement, segment.shot, item.camera, item.camera_movement, item.shot), ''),
      subtitle,
      screenText: asText(firstValue(segment.screenText, segment.screen_text, segment.onscreen_text, item.screenText, item.screen_text, item.onscreen_text), ''),
      selling: asText(firstValue(segment.selling, item.selling), ''),
      emotion: asText(firstValue(segment.emotion, item.emotion), ''),
      rhythm: asText(firstValue(segment.rhythm, item.rhythm), ''),
      conversion: asText(firstValue(segment.conversion, item.conversion), ''),
      composition: asText(firstValue(segment.composition, item.composition), ''),
    };
  }).filter(row => row.visual || row.camera || row.subtitle || row.screenText || row.purpose);

  return {
    summaryItems: summaryCandidates,
    timelineRows,
  };
};
