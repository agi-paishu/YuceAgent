export type VideoWorkspaceTab = 'analyze' | 'script' | 'generate' | 'custom' | 'ark' | 'material' | 'replication';

export const VIDEO_DEVELOPMENT_MESSAGE = '正在开发中';
export const isVideoTabInDevelopment = (tab: VideoWorkspaceTab): boolean => (
  tab === 'generate' || tab === 'custom'
);

export type VideoBreakdownMode = 'smart' | 'fixed' | 'hybrid';

export interface VideoBreakdownSummary {
  videoSummary: string;
  targetAudience: string;
  hook: string;
  hookScore: string;
  toneStyle: string;
  rhythmStructure: string;
  sellingLogic: string;
  conversionPath: string;
  viralPoints: string;
  retentionDesign: string;
  formula: string;
  replicationAdvice: string;
}

export interface VideoTimelineRow {
  id: string;
  second: string;
  endSecond: string;
  keyframeTime?: string;
  keyframeReason?: string;
  frameLabel: string;
  framePath?: string;
  framePreviewUrl?: string;
  visual: string;
  camera: string;
  subtitle: string;
  tone: string;
  voice: string;
  purpose: string;
  replication: string;
  analysis: Record<string, string>;
}

export interface VideoShotDraft {
  id: string;
  title: string;
  duration: string;
  prompt: string;
}

export interface VideoScriptSource {
  segments: VideoTimelineRow[];
  summary?: VideoBreakdownSummary | null;
  selectedAnalysisOptions: string[];
  sentAt: string;
}

export interface VideoScriptShot {
  id: string;
  title: string;
  duration: string;
  sourceSegmentRefs: string[];
  replicatedDimensions: string[];
  storyboardRole: string;
  hook: string;
  hookScore: string;
  visual: string;
  productAction: string;
  productVisibility: string;
  camera: string;
  cameraParameters: string;
  composition: string;
  voice: string;
  subtitle: string;
  screenText: string;
  speaker: string;
  speechStyle: string;
  deliveryNote: string;
  audioCue: string;
  emotion: string;
  selling: string;
  conversion: string;
  viral: string;
  formula: string;
  rhythm: string;
  lightingSetup: string;
  transition: string;
  continuityNote: string;
  productImageReference: string[];
  imagePrompt: string;
  videoPrompt: string;
  shotIndex: number;
}

export interface VideoScriptDraft {
  totalDuration: number;
  shotCount: number;
  structure: string;
  coreSellingPoint: string;
  rhythm: string;
  shots: VideoScriptShot[];
  rawJson?: unknown;
}

export type VideoTaskStatus = 'waiting' | 'generating' | 'success' | 'failed';

export interface VideoStoryboardRecord {
  id: string;
  imageUrl: string;
  filePath: string;
  prompt: string;
  videoPrompt: string;
  model: string;
  aspectRatio: string;
  durationSeconds: number;
  shotCount: number;
  subtitleMode: string;
  videoLanguage: string;
  createdAt: string;
}

export interface VideoGenerationRecord {
  id: string;
  storyboardId: string;
  videoUrl?: string;
  filePath?: string;
  prompt: string;
  model: string;
  aspectRatio: string;
  durationSeconds: number;
  status: VideoTaskStatus;
  createdAt: string;
  errorCode?: string;
}
