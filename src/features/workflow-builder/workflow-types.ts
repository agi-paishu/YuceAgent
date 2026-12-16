import type { Node } from '@xyflow/react';

export type WorkflowNodeGroupId = 'input' | 'image' | 'video' | 'analysis' | 'skill' | 'output';

export type WorkflowPortType = 'text' | 'image' | 'video';

export type WorkflowPortDirection = 'input' | 'output';

export type WorkflowPort = {
  id: string;
  type: WorkflowPortType;
  direction: WorkflowPortDirection;
  label: string;
  multiple?: boolean;
};

export type WorkflowNodeKind =
  | 'input.product'
  | 'input.reference'
  | 'input.video'
  | 'input.batchFolder'
  | 'prompt.text'
  | 'prompt.parameter'
  | 'image.generate'
  | 'image.retouch'
  | 'image.upscale'
  | 'video.analyze'
  | 'video.storyboard'
  | 'video.generate'
  | 'analysis.aiPrompt'
  | 'analysis.image'
  | 'analysis.video'
  | 'analysis.storyboardPrompt'
  | 'analysis.productExtract'
  | 'analysis.indexGrid'
  | 'skill.fixedTemplate'
  | 'skill.smartTemplate'
  | 'skill.quickTemplate'
  | 'skill.videoReplication'
  | 'skill.customTemplate'
  | 'output.saveImage'
  | 'output.textResult'
  | 'output.videoAnalysisResult'
  | 'output.imageResult'
  | 'output.videoResult'
  | 'output.saveVideo'
  | 'output.openFolder'
  | 'output.exportLog';

export type ImageInputSourceMode = 'image' | 'folder';

export type WorkflowImageInputConfig = {
  sourceMode: ImageInputSourceMode;
  maxImagesPerStyle: number;
  imagePaths?: string[];
  folderPath?: string;
  styleCount?: number;
  imageCount?: number;
  folderScanError?: string;
};

export type WorkflowProductInputConfig = WorkflowImageInputConfig;
export type WorkflowReferenceInputConfig = WorkflowImageInputConfig;

export type ParameterInputSourceMode = 'text' | 'folder';

export type WorkflowParameterInputConfig = {
  sourceMode: ParameterInputSourceMode;
  textValue?: string;
  folderPath?: string;
  txtFilePaths?: string[];
  txtFileCount?: number;
  folderScanError?: string;
};

export type WorkflowTextTemplateId = 'manual' | 'whiteBackground' | 'clothingTryOn';

export type WorkflowWhiteBackgroundConfig = {
  productName?: string;
  extraRequirements?: string;
};

export type WorkflowClothingTryOnConfig = {
  productName?: string;
  backgroundMode?: 'keep' | 'auto';
  poseMode?: 'keep' | 'auto';
  customContent?: string;
};

export type WorkflowTextInputConfig = {
  templateId?: WorkflowTextTemplateId;
  textValue?: string;
  whiteBackground?: WorkflowWhiteBackgroundConfig;
  clothingTryOn?: WorkflowClothingTryOnConfig;
};

export type VideoInputSourceMode = 'douyin' | 'file';

export type WorkflowVideoInputConfig = {
  sourceMode: VideoInputSourceMode;
  douyinUrl?: string;
  videoFilePath?: string;
  parsedVideoPath?: string;
  parsedVideoFileName?: string;
};

export type WorkflowImageSmartAnalysisConfig = {
  textModel: string;
  instruction: string;
};

export type WorkflowVideoSmartAnalysisTemplateId =
  | 'manual'
  | 'videoSceneBreakdown'
  | 'videoFrameBreakdown'
  | 'videoBreakdown';

export type WorkflowVideoSmartAnalysisMode = 'scene' | 'frame';

export type WorkflowVideoSmartAnalysisDetailLevel = 'concise' | 'standard' | 'full';

export type WorkflowVideoSmartAnalysisDimensionId =
  | 'basic'
  | 'scene'
  | 'lighting'
  | 'people'
  | 'product'
  | 'camera'
  | 'speech'
  | 'screenText'
  | 'rhythm'
  | 'emotion';

export type WorkflowVideoSmartAnalysisCustomDimension = {
  id: string;
  key: string;
  label: string;
  description: string;
};

export type WorkflowVideoSmartAnalysisConfig = {
  templateId?: WorkflowVideoSmartAnalysisTemplateId;
  textModel: string;
  instruction: string;
  analysisMode?: WorkflowVideoSmartAnalysisMode;
  frameIntervalSeconds?: string;
  detailLevel?: WorkflowVideoSmartAnalysisDetailLevel;
  selectedDimensions?: WorkflowVideoSmartAnalysisDimensionId[];
  customDimensions?: WorkflowVideoSmartAnalysisCustomDimension[];
  customRequirement?: string;
};

export type WorkflowStoryboardSpeechMode = 'narration' | 'dialogue';

export type WorkflowStoryboardPromptConfig = {
  textModel: string;
  durationSeconds: number;
  speechMode?: WorkflowStoryboardSpeechMode;
  customContent?: string;
};

export type WorkflowVideoReplicationGranularity = 'scene' | 'shot' | 'frame';
export type WorkflowVideoReplicationDetailLevel = 'standard' | 'full';
export type WorkflowVideoReplicationLanguage = 'zh' | 'en' | 'source';
export type WorkflowVideoReplicationSubtitleMode = 'full' | 'summary' | 'ignore';
export type WorkflowVideoReplicationAudioMode = 'full' | 'speech' | 'ignore';

export type WorkflowVideoReplicationConfig = {
  textModel: string;
  durationSeconds: number;
  shotCount: number;
  granularity?: WorkflowVideoReplicationGranularity;
  detailLevel?: WorkflowVideoReplicationDetailLevel;
  outputLanguage?: WorkflowVideoReplicationLanguage;
  subtitleMode?: WorkflowVideoReplicationSubtitleMode;
  audioMode?: WorkflowVideoReplicationAudioMode;
  keepCharacterConsistency?: boolean;
  keepStyleConsistency?: boolean;
  keepProductConsistency?: boolean;
  includeCameraMotion?: boolean;
  includeTransition?: boolean;
  includeNegativePrompt?: boolean;
  negativeConstraints?: string;
  customContent?: string;
};

export type WorkflowImageGenerationConfig = {
  imageModel: string;
  aspectRatio: string;
  resolution: string;
  outputCount: number;
  quality: 'low' | 'medium' | 'high';
  outputFormat: 'png' | 'jpeg' | 'webp';
};

export type WorkflowSaveFileConfig = {
  outputDir?: string;
};

export type WorkflowTextResultConfig = {
  title?: string;
};

export type WorkflowVideoAnalysisResultConfig = {
  title?: string;
  editedText?: string;
};

export type WorkflowImageResultConfig = {
  title?: string;
};

export type WorkflowVideoResultConfig = {
  title?: string;
};

export type WorkflowMediaResultItem = {
  filePath: string;
  fileName: string;
  previewUrl?: string;
  mimeType?: string;
};

export type WorkflowNodeConfig = {
  productInput?: WorkflowProductInputConfig;
  referenceInput?: WorkflowReferenceInputConfig;
  videoInput?: WorkflowVideoInputConfig;
  textInput?: WorkflowTextInputConfig;
  parameterInput?: WorkflowParameterInputConfig;
  imageSmartAnalysis?: WorkflowImageSmartAnalysisConfig;
  videoSmartAnalysis?: WorkflowVideoSmartAnalysisConfig;
  storyboardPrompt?: WorkflowStoryboardPromptConfig;
  videoReplication?: WorkflowVideoReplicationConfig;
  imageGeneration?: WorkflowImageGenerationConfig;
  saveFile?: WorkflowSaveFileConfig;
  textResult?: WorkflowTextResultConfig;
  videoAnalysisResult?: WorkflowVideoAnalysisResultConfig;
  imageResult?: WorkflowImageResultConfig;
  videoResult?: WorkflowVideoResultConfig;
};

export type WorkflowNodeData = {
  label: string;
  description: string;
  groupId: WorkflowNodeGroupId;
  kind: WorkflowNodeKind;
  accent: 'primary' | 'secondary' | 'tertiary';
  config?: WorkflowNodeConfig;
  ports?: WorkflowPort[];
  configured?: boolean;
  summary?: string;
  settingsLabel?: string;
  nodeModeLabel?: string;
  nodeInputMetaLabel?: string;
  previewImageUrls?: string[];
  videoPreviewUrl?: string;
  videoStatusLabel?: string;
  videoStatusKind?: 'idle' | 'loading' | 'success' | 'error';
  previewImageIndexLabel?: string;
  removeImageLabel?: string;
  onRemovePreviewImage?: (nodeId: string, imageIndex: number) => void;
  primaryActionLabel?: string;
  primaryActionBusyLabel?: string;
  primaryActionBusy?: boolean;
  onPrimaryAction?: (nodeId: string) => void;
  onOpenSettings?: (nodeId: string) => void;
  inlineTextValue?: string;
  inlineTextPlaceholder?: string;
  onInlineTextChange?: (nodeId: string, value: string) => void;
  textInputConfig?: WorkflowTextInputConfig;
  textInputLabels?: {
    template: string;
    manualTemplate: string;
    whiteBackgroundTemplate: string;
    clothingTryOnTemplate: string;
    textPlaceholder: string;
    productName: string;
    productNamePlaceholder: string;
    extraRequirements: string;
    extraRequirementsPlaceholder: string;
    backgroundMode: string;
    keepBackground: string;
    autoBackground: string;
    poseMode: string;
    keepPose: string;
    autoPose: string;
    customContent: string;
    customContentPlaceholder: string;
  };
  onTextInputConfigChange?: (nodeId: string, next: Partial<WorkflowTextInputConfig>) => void;
  videoInputConfig?: WorkflowVideoInputConfig;
  videoInputLabels?: {
    douyinMode: string;
    fileMode: string;
    douyinUrl: string;
    douyinUrlPlaceholder: string;
    chooseVideo: string;
    parseVideo: string;
    loading: string;
    noVideo: string;
    preview: string;
    parseEmptyUrl: string;
    parseSuccess: string;
    fileSuccess: string;
    parseFailed: string;
  };
  onVideoInputChange?: (nodeId: string, next: Partial<WorkflowVideoInputConfig>) => void;
  imageSmartAnalysisConfig?: WorkflowImageSmartAnalysisConfig;
  imageSmartAnalysisTextModelOptions?: string[];
  imageSmartAnalysisLabels?: {
    textModel: string;
    instruction: string;
    instructionPlaceholder: string;
  };
  onImageSmartAnalysisChange?: (nodeId: string, next: Partial<WorkflowImageSmartAnalysisConfig>) => void;
  videoSmartAnalysisConfig?: WorkflowVideoSmartAnalysisConfig;
  videoSmartAnalysisTextModelOptions?: string[];
  videoSmartAnalysisLabels?: {
    template: string;
    manualTemplate: string;
    videoBreakdownTemplate: string;
    videoSceneBreakdownTemplate: string;
    videoFrameBreakdownTemplate: string;
    textModel: string;
    instruction: string;
    instructionPlaceholder: string;
    analysisMode: string;
    sceneMode: string;
    frameMode: string;
    customMode: string;
    frameInterval: string;
    detailLevel: string;
    conciseDetail: string;
    standardDetail: string;
    fullDetail: string;
    dimensions: string;
    dimensionLabels: Record<WorkflowVideoSmartAnalysisDimensionId, string>;
    customRequirement: string;
    customRequirementPlaceholder: string;
    customDimensions: string;
    customDimensionKey: string;
    customDimensionLabel: string;
    customDimensionDescription: string;
    addCustomDimension: string;
    removeCustomDimension: string;
    emptyCustomDimensions: string;
  };
  onVideoSmartAnalysisChange?: (nodeId: string, next: Partial<WorkflowVideoSmartAnalysisConfig>) => void;
  storyboardPromptConfig?: WorkflowStoryboardPromptConfig;
  storyboardPromptTextModelOptions?: string[];
  storyboardPromptLabels?: {
    textModel: string;
    durationSeconds: string;
    durationSecondsPlaceholder: string;
    speechMode: string;
    narrationMode: string;
    dialogueMode: string;
    customContent: string;
    customContentPlaceholder: string;
  };
  onStoryboardPromptChange?: (nodeId: string, next: Partial<WorkflowStoryboardPromptConfig>) => void;
  videoReplicationConfig?: WorkflowVideoReplicationConfig;
  videoReplicationTextModelOptions?: string[];
  videoReplicationResultValue?: string;
  videoReplicationLabels?: {
    textModel: string;
    durationSeconds: string;
    durationSecondsPlaceholder: string;
    shotCount: string;
    shotCountPlaceholder: string;
    granularity: string;
    granularityScene: string;
    granularityShot: string;
    granularityFrame: string;
    detailLevel: string;
    detailStandard: string;
    detailFull: string;
    outputLanguage: string;
    languageZh: string;
    languageEn: string;
    languageSource: string;
    subtitleMode: string;
    subtitleFull: string;
    subtitleSummary: string;
    subtitleIgnore: string;
    audioMode: string;
    audioFull: string;
    audioSpeech: string;
    audioIgnore: string;
    keepCharacterConsistency: string;
    keepStyleConsistency: string;
    keepProductConsistency: string;
    includeCameraMotion: string;
    includeTransition: string;
    includeNegativePrompt: string;
    negativeConstraints: string;
    negativeConstraintsPlaceholder: string;
    customContent: string;
    customContentPlaceholder: string;
    outputPreview: string;
    emptySummary: string;
    filledSummary: string;
    resultReadySummary: string;
  };
  onVideoReplicationChange?: (nodeId: string, next: Partial<WorkflowVideoReplicationConfig>) => void;
  textResultValue?: string;
  textResultLabels?: {
    result: string;
    placeholder: string;
  };
  videoAnalysisResultValue?: string;
  videoAnalysisResultLabels?: {
    result: string;
    placeholder: string;
    rawResult: string;
    parseFailed: string;
    empty: string;
    edit: string;
    preview: string;
    save: string;
    saved: string;
  };
  onVideoAnalysisResultSave?: (nodeId: string, text: string) => void;
  imageResultItems?: WorkflowMediaResultItem[];
  imageResultLabels?: {
    result: string;
    placeholder: string;
  };
  videoResultItems?: WorkflowMediaResultItem[];
  videoResultLabels?: {
    result: string;
    placeholder: string;
  };
  imageGenerationControlConfig?: WorkflowImageGenerationConfig;
  imageGenerationModelOptions?: string[];
  imageGenerationAspectRatioOptions?: readonly string[];
  imageGenerationResolutionOptions?: readonly string[];
  imageGenerationControlLabels?: {
    imageModel: string;
    aspectRatio: string;
    resolution: string;
    outputCount: string;
    quality: string;
    outputFormat: string;
    qualities: Record<string, string>;
    outputFormats: Record<string, string>;
  };
  onImageGenerationControlChange?: (nodeId: string, next: Partial<WorkflowImageGenerationConfig>) => void;
};

export type WorkflowCanvasNode = Node<WorkflowNodeData, 'workflowNode'>;

export type WorkflowCatalogNode = {
  kind: WorkflowNodeKind;
  label: string;
  description: string;
  groupId: WorkflowNodeGroupId;
  accent: WorkflowNodeData['accent'];
};

export type WorkflowCatalogGroup = {
  id: WorkflowNodeGroupId;
  title: string;
  nodes: WorkflowCatalogNode[];
};

export type WorkflowGraphSnapshot = {
  nodes: WorkflowCanvasNode[];
  edges: Array<{
    id: string;
    source: string;
    sourceHandle?: string | null;
    target: string;
    targetHandle?: string | null;
  }>;
};
