import type { Edge } from '@xyflow/react';
import type { ApiConfig } from '../../../types';
import { runBackendImageBatch, runBackendTextGeneration, runBackendVideoAnalysis, type BackendImageBatchCompleted, type BackendImageBatchDebug, type BackendImageBatchProgress, type BackendImageBatchRequest } from '../../../utils/tauri-bridge';
import { buildChaojizhitiEndpoint } from '../../../utils/chaojizhiti-endpoint';
import { buildImageSmartAnalysisPrompt, normalizeImageSmartAnalysisConfig } from '../nodes/analysis/image-smart-analysis/image-smart-analysis-utils';
import { buildStoryboardPromptInstruction, normalizeStoryboardPromptConfig } from '../nodes/analysis/storyboard-prompt/storyboard-prompt-utils';
import { buildVideoSmartAnalysisPrompt, normalizeVideoSmartAnalysisConfig } from '../nodes/analysis/video-smart-analysis/video-smart-analysis-utils';
import { normalizeImageGenerationConfig } from '../nodes/image/image-generate/image-generate-utils';
import { normalizeImageInputConfig } from '../nodes/input/image-input/image-input-utils';
import { normalizeParameterInputConfig } from '../nodes/input/parameter-input/parameter-input-utils';
import { normalizeTextInputConfig, renderTextInputPrompt } from '../nodes/input/text-input/text-input-utils';
import { normalizeVideoInputConfig } from '../nodes/input/video-input/video-input-utils';
import { normalizeSaveFileConfig } from '../nodes/output/save-file/save-file-utils';
import { buildVideoReplicationPrompt, extractVideoReplicationOutput, normalizeVideoReplicationConfig } from '../nodes/skill/video-replication/video-replication-utils';
import { getWorkflowPortType, parseWorkflowHandleId } from '../workflow-ports';
import type { WorkflowCanvasNode, WorkflowGraphSnapshot, WorkflowPortType } from '../workflow-types';

export type WorkflowRunErrorCode =
  | 'missing_api_config'
  | 'missing_runnable_node'
  | 'missing_image_node'
  | 'missing_image_model'
  | 'missing_save_node'
  | 'missing_output_dir'
  | 'missing_prompt'
  | 'missing_text_model'
  | 'missing_analysis_instruction'
  | 'missing_video_input'
  | 'folder_mode_unsupported'
  | 'parameter_folder_unsupported'
  | 'webp_unsupported'
  | 'no_success_result';

export class WorkflowRunError extends Error {
  code: WorkflowRunErrorCode;

  constructor(code: WorkflowRunErrorCode) {
    super(code);
    this.name = 'WorkflowRunError';
    this.code = code;
  }
}

export type WorkflowRunCallbacks = {
  onProgress?: (payload: BackendImageBatchProgress) => void;
  onDebugLog?: (payload: BackendImageBatchDebug) => void;
  onTextAnalysisComplete?: (nodeId: string, text: string) => void;
  onImageGenerationComplete?: (nodeId: string, result: BackendImageBatchCompleted) => void;
};

export type WorkflowGraphRunCompleted = BackendImageBatchCompleted & {
  analysisOnly?: boolean;
  analysisCount?: number;
};

type VideoReplicationOutputMode = 'package' | 'storyboard' | 'video';

const findFirstNode = (
  nodes: WorkflowCanvasNode[],
  kind: WorkflowCanvasNode['data']['kind'],
) => nodes.find(node => node.data.kind === kind);

const isConnectedToTarget = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowGraphSnapshot['edges'],
  sourceNodeId: string,
  targetNodeId: string,
  portType?: WorkflowPortType,
) => edges.some(edge => {
  if (edge.source !== sourceNodeId || edge.target !== targetNodeId) return false;
  if (!portType) return true;
  const sourceNode = nodes.find(node => node.id === edge.source);
  const targetNode = nodes.find(node => node.id === edge.target);
  return getWorkflowPortType(sourceNode, 'output', edge.sourceHandle) === portType
    && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === portType;
});

const hasIncomingEdgesToTarget = (
  nodes: WorkflowCanvasNode[],
  edges: WorkflowGraphSnapshot['edges'],
  targetNodeId: string,
  portType?: WorkflowPortType,
) => edges.some(edge => {
  if (edge.target !== targetNodeId) return false;
  if (!portType) return true;
  const sourceNode = nodes.find(node => node.id === edge.source);
  const targetNode = nodes.find(node => node.id === edge.target);
  return getWorkflowPortType(sourceNode, 'output', edge.sourceHandle) === portType
    && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === portType;
});

const collectInputNodes = (
  snapshot: WorkflowGraphSnapshot,
  targetNodeId: string,
  kind: WorkflowCanvasNode['data']['kind'],
  portType?: WorkflowPortType,
  allowGlobalFallback = true,
) => {
  const connectedNodes = snapshot.nodes.filter(node => (
    node.data.kind === kind
    && isConnectedToTarget(snapshot.nodes, snapshot.edges, node.id, targetNodeId, portType)
  ));
  if (connectedNodes.length > 0) return connectedNodes;
  if (hasIncomingEdgesToTarget(snapshot.nodes, snapshot.edges, targetNodeId, portType)) return [];
  if (!allowGlobalFallback) return [];
  return snapshot.nodes.filter(node => node.data.kind === kind);
};

const collectImagePaths = (
  snapshot: WorkflowGraphSnapshot,
  imageNodeId: string,
  kind: 'input.product' | 'input.reference',
  allowGlobalFallback = true,
) => {
  const slot = kind === 'input.product' ? 'productInput' : 'referenceInput';
  return collectInputNodes(snapshot, imageNodeId, kind, 'image', allowGlobalFallback).flatMap(node => {
    const config = normalizeImageInputConfig(node.data.config?.[slot]);
    if (config.sourceMode === 'folder') {
      throw new WorkflowRunError('folder_mode_unsupported');
    }
    return config.imagePaths || [];
  });
};

const collectPromptText = (
  snapshot: WorkflowGraphSnapshot,
  targetNodeId: string,
  allowGlobalFallback = true,
  includeVideoAnalysisResult = true,
) => {
  const promptParts: string[] = [];
  for (const node of collectInputNodes(snapshot, targetNodeId, 'prompt.text', 'text', allowGlobalFallback)) {
    const text = renderTextInputPrompt(normalizeTextInputConfig(node.data.config?.textInput));
    if (text) promptParts.push(text);
  }
  for (const node of collectInputNodes(snapshot, targetNodeId, 'prompt.parameter', 'text', allowGlobalFallback)) {
    const config = normalizeParameterInputConfig(node.data.config?.parameterInput);
    if (config.sourceMode === 'folder') {
      throw new WorkflowRunError('parameter_folder_unsupported');
    }
    const text = config.textValue?.trim();
    if (text) promptParts.push(text);
  }
  if (includeVideoAnalysisResult) {
    for (const node of collectInputNodes(snapshot, targetNodeId, 'output.videoAnalysisResult', 'text', false)) {
      const text = node.data.config?.videoAnalysisResult?.editedText?.trim();
      if (text) promptParts.push(text);
    }
  }
  return promptParts.join('\n\n').trim();
};

const collectVideoAnalysisResultNodes = (
  snapshot: WorkflowGraphSnapshot,
  targetNodeId: string,
) => collectInputNodes(snapshot, targetNodeId, 'output.videoAnalysisResult', 'text', false);

const collectConnectedAnalysisNodes = (
  snapshot: WorkflowGraphSnapshot,
  imageNodeId: string,
) => snapshot.nodes.filter(node => (
  node.data.kind === 'analysis.image'
  && isConnectedToTarget(snapshot.nodes, snapshot.edges, node.id, imageNodeId, 'text')
));

const collectConnectedVideoAnalysisNodes = (
  snapshot: WorkflowGraphSnapshot,
  imageNodeId: string,
) => snapshot.nodes.filter(node => (
  node.data.kind === 'analysis.video'
  && isConnectedToTarget(snapshot.nodes, snapshot.edges, node.id, imageNodeId, 'text')
));

const collectConnectedStoryboardPromptNodes = (
  snapshot: WorkflowGraphSnapshot,
  imageNodeId: string,
) => snapshot.nodes.filter(node => (
  node.data.kind === 'analysis.storyboardPrompt'
  && isConnectedToTarget(snapshot.nodes, snapshot.edges, node.id, imageNodeId, 'text')
));

const collectConnectedVideoReplicationNodes = (
  snapshot: WorkflowGraphSnapshot,
  targetNodeId: string,
  outputMode?: VideoReplicationOutputMode,
) => snapshot.nodes.filter(node => (
  node.data.kind === 'skill.videoReplication'
  && snapshot.edges.some(edge => {
    if (edge.source !== node.id || edge.target !== targetNodeId) return false;
    const targetNode = snapshot.nodes.find(item => item.id === edge.target);
    if (getWorkflowPortType(node, 'output', edge.sourceHandle) !== 'text') return false;
    if (getWorkflowPortType(targetNode, 'input', edge.targetHandle) !== 'text') return false;
    if (!outputMode) return true;
    const sourcePortId = parseWorkflowHandleId(edge.sourceHandle)?.id;
    if (outputMode === 'storyboard') return sourcePortId === 'storyboardImagePrompts' || sourcePortId === 'replicationPackage' || sourcePortId === 'text' || !sourcePortId;
    if (outputMode === 'video') return sourcePortId === 'videoGenerationPrompts' || sourcePortId === 'replicationPackage' || sourcePortId === 'text' || !sourcePortId;
    return sourcePortId === 'replicationPackage' || sourcePortId === 'text' || !sourcePortId;
  })
));

const getVideoReplicationOutputModeForTargetKind = (
  snapshot: WorkflowGraphSnapshot,
  sourceNodeId: string,
  targetKind: WorkflowCanvasNode['data']['kind'],
  fallback: VideoReplicationOutputMode,
): VideoReplicationOutputMode => {
  const edge = snapshot.edges.find(item => {
    if (item.source !== sourceNodeId) return false;
    const targetNode = snapshot.nodes.find(node => node.id === item.target);
    return targetNode?.data.kind === targetKind;
  });
  const sourcePortId = parseWorkflowHandleId(edge?.sourceHandle)?.id;
  if (sourcePortId === 'storyboardImagePrompts') return 'storyboard';
  if (sourcePortId === 'videoGenerationPrompts') return 'video';
  if (sourcePortId === 'replicationPackage') return 'package';
  return fallback;
};

const collectConnectedVideoAnalysisOutputNodes = (
  snapshot: WorkflowGraphSnapshot,
) => snapshot.nodes.filter(node => (
  (node.data.kind === 'analysis.video' || node.data.kind === 'skill.videoReplication')
  && snapshot.edges.some(edge => {
    if (edge.source !== node.id) return false;
    const targetNode = snapshot.nodes.find(item => item.id === edge.target);
    if (targetNode?.data.kind !== 'output.videoAnalysisResult') return false;
    return getWorkflowPortType(node, 'output', edge.sourceHandle) === 'text'
      && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'text';
  })
));

const collectConnectedTextResultAnalysisNodes = (
  snapshot: WorkflowGraphSnapshot,
) => snapshot.nodes.filter(node => (
  (node.data.kind === 'analysis.image' || node.data.kind === 'analysis.video' || node.data.kind === 'analysis.storyboardPrompt' || node.data.kind === 'skill.videoReplication')
  && snapshot.edges.some(edge => {
    if (edge.source !== node.id) return false;
    const targetNode = snapshot.nodes.find(item => item.id === edge.target);
    if (targetNode?.data.kind !== 'output.textResult') return false;
    return getWorkflowPortType(node, 'output', edge.sourceHandle) === 'text'
      && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'text';
  })
));

const collectVideoPath = (
  snapshot: WorkflowGraphSnapshot,
  targetNodeId: string,
  allowGlobalFallback = true,
) => {
  const videoNodes = collectInputNodes(snapshot, targetNodeId, 'input.video', 'video', allowGlobalFallback);
  for (const node of videoNodes) {
    const config = normalizeVideoInputConfig(node.data.config?.videoInput);
    const path = config.sourceMode === 'douyin'
      ? config.parsedVideoPath
      : config.videoFilePath;
    if (path?.trim()) return path.trim();
  }
  return '';
};

const normalizeEndpoint = (endpoint: string) => {
  const normalized = buildChaojizhitiEndpoint(endpoint);
  return normalized || endpoint.trim();
};

const getPathLeaf = (filePath: string) => {
  const parts = filePath.split(/[/\\]+/).filter(Boolean);
  return parts.at(-1) || 'workflow-video.mp4';
};

const runImageSmartAnalysisNodes = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  imageNodeId: string,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const results: string[] = [];
  for (const node of collectConnectedAnalysisNodes(snapshot, imageNodeId)) {
    const config = normalizeImageSmartAnalysisConfig(node.data.config?.imageSmartAnalysis, apiConfig.textModel);
    if (!config.textModel.trim()) throw new WorkflowRunError('missing_text_model');
    if (!config.instruction.trim()) throw new WorkflowRunError('missing_analysis_instruction');
    const inputText = collectPromptText(snapshot, node.id, allowGlobalFallback);
    const prompt = buildImageSmartAnalysisPrompt(config, inputText);
    const requestId = `workflow-analysis-${node.id}-${Date.now().toString(36)}`;
    const response = await runBackendTextGeneration({
      requestId,
      endpoint,
      apiKey,
      textModel: config.textModel,
      prompt,
      productImages: [],
      referenceImages: [],
      productImagePaths: collectImagePaths(snapshot, node.id, 'input.product', allowGlobalFallback),
      referenceImagePaths: collectImagePaths(snapshot, node.id, 'input.reference', allowGlobalFallback),
      maxTokens: 4000,
      temperature: 0.7,
      retryCount: 3,
      stream: false,
      labelMode: 'fixed',
    });
    const text = response.text.trim();
    if (text) {
      callbacks.onTextAnalysisComplete?.(node.id, text);
      results.push(text);
    }
  }
  return results;
};

const runVideoSmartAnalysisNodes = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  imageNodeId: string,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const results: string[] = [];
  for (const node of collectConnectedVideoAnalysisNodes(snapshot, imageNodeId)) {
    const text = await runSingleVideoSmartAnalysisNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
    if (text) {
      results.push(text);
    }
  }
  return results;
};

const runStoryboardPromptNodes = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  imageNodeId: string,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const results: string[] = [];
  for (const node of collectConnectedStoryboardPromptNodes(snapshot, imageNodeId)) {
    const text = await runSingleStoryboardPromptNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
    if (text) {
      results.push(text);
    }
  }
  return results;
};

const runSingleStoryboardPromptNode = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  node: WorkflowCanvasNode,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const config = normalizeStoryboardPromptConfig(node.data.config?.storyboardPrompt, apiConfig.textModel);
  if (!config.textModel.trim()) throw new WorkflowRunError('missing_text_model');
  const upstreamTextParts = [
    ...await runImageSmartAnalysisNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
    ...await runVideoSmartAnalysisNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
    ...await runVideoAnalysisResultSourceNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
    ...await runVideoReplicationNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
  ];
  const directText = collectPromptText(snapshot, node.id, allowGlobalFallback, false);
  const inputText = [...upstreamTextParts, directText].filter(Boolean).join('\n\n').trim();
  const prompt = buildStoryboardPromptInstruction(config, inputText);
  const requestId = `workflow-storyboard-prompt-${node.id}-${Date.now().toString(36)}`;
  const response = await runBackendTextGeneration({
    requestId,
    endpoint,
    apiKey,
    textModel: config.textModel,
    prompt,
    productImages: [],
    referenceImages: [],
    productImagePaths: collectImagePaths(snapshot, node.id, 'input.product', allowGlobalFallback),
    referenceImagePaths: collectImagePaths(snapshot, node.id, 'input.reference', allowGlobalFallback),
    maxTokens: 6000,
    temperature: 0.45,
    retryCount: 3,
    stream: false,
    labelMode: 'fixed',
  });
  const text = response.text.trim();
  if (text) callbacks.onTextAnalysisComplete?.(node.id, text);
  return text;
};

const runVideoAnalysisResultSourceNodes = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  targetNodeId: string,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const results: string[] = [];
  for (const resultNode of collectVideoAnalysisResultNodes(snapshot, targetNodeId)) {
    const savedText = resultNode.data.config?.videoAnalysisResult?.editedText?.trim();
    if (savedText) {
      results.push(savedText);
      continue;
    }
    const upstreamVideoAnalysisNodes = snapshot.nodes.filter(node => (
      (node.data.kind === 'analysis.video' || node.data.kind === 'skill.videoReplication')
      && isConnectedToTarget(snapshot.nodes, snapshot.edges, node.id, resultNode.id, 'text')
    ));
    for (const node of upstreamVideoAnalysisNodes) {
      const text = node.data.kind === 'skill.videoReplication'
        ? await runSingleVideoReplicationNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks, getVideoReplicationOutputModeForTargetKind(snapshot, node.id, 'output.videoAnalysisResult', 'package'))
        : await runSingleVideoSmartAnalysisNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
      if (text) results.push(text);
    }
  }
  return results;
};

const runSingleVideoSmartAnalysisNode = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  node: WorkflowCanvasNode,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
) => {
  const config = normalizeVideoSmartAnalysisConfig(node.data.config?.videoSmartAnalysis, apiConfig.textModel);
  if (!config.textModel.trim()) throw new WorkflowRunError('missing_text_model');
  if (!config.instruction.trim()) throw new WorkflowRunError('missing_analysis_instruction');
  const videoFilePath = collectVideoPath(snapshot, node.id, allowGlobalFallback);
  if (!videoFilePath) throw new WorkflowRunError('missing_video_input');
  const inputText = collectPromptText(snapshot, node.id, allowGlobalFallback);
  const prompt = buildVideoSmartAnalysisPrompt(config, inputText);
  const requestId = `workflow-video-analysis-${node.id}-${Date.now().toString(36)}`;
  const response = await runBackendVideoAnalysis({
    requestId,
    endpoint,
    apiKey,
    textModel: config.textModel,
    prompt,
    videoFilePath,
    videoFileName: getPathLeaf(videoFilePath),
    maxTokens: 8000,
    temperature: 0.2,
    timeoutMs: 600000,
  });
  const text = response.text.trim();
  if (text) callbacks.onTextAnalysisComplete?.(node.id, text);
  return text;
};

const runSingleVideoReplicationNode = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  node: WorkflowCanvasNode,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
  outputMode: VideoReplicationOutputMode = 'package',
) => {
  const config = normalizeVideoReplicationConfig(node.data.config?.videoReplication, apiConfig.textModel);
  if (!config.textModel.trim()) throw new WorkflowRunError('missing_text_model');
  const videoFilePath = collectVideoPath(snapshot, node.id, allowGlobalFallback);
  if (!videoFilePath) throw new WorkflowRunError('missing_video_input');
  const productImagePaths = collectImagePaths(snapshot, node.id, 'input.product', allowGlobalFallback);
  const referenceImagePaths = collectImagePaths(snapshot, node.id, 'input.reference', allowGlobalFallback);
  const upstreamTextParts = [
    ...await runVideoSmartAnalysisNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
    ...await runVideoAnalysisResultSourceNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks),
  ];
  const directText = collectPromptText(snapshot, node.id, allowGlobalFallback, false);
  const inputText = [...upstreamTextParts, directText].filter(Boolean).join('\n\n').trim();
  const prompt = buildVideoReplicationPrompt(config, inputText);
  const requestId = `workflow-video-replication-${node.id}-${Date.now().toString(36)}`;
  const response = await runBackendVideoAnalysis({
    requestId,
    endpoint,
    apiKey,
    textModel: config.textModel,
    prompt,
    productImagePaths,
    referenceImagePaths,
    videoFilePath,
    videoFileName: getPathLeaf(videoFilePath),
    maxTokens: 12000,
    temperature: 0.25,
    timeoutMs: 600000,
    responseSchemaMode: 'free_json',
  });
  const text = response.text.trim();
  if (text) callbacks.onTextAnalysisComplete?.(node.id, text);
  return extractVideoReplicationOutput(text, outputMode);
};

const runVideoReplicationNodes = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  targetNodeId: string,
  endpoint: string,
  apiKey: string,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
  outputMode: VideoReplicationOutputMode = 'storyboard',
) => {
  const results: string[] = [];
  for (const node of collectConnectedVideoReplicationNodes(snapshot, targetNodeId, outputMode)) {
    const text = await runSingleVideoReplicationNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks, outputMode);
    if (text) results.push(text);
  }
  return results;
};

const runVideoAnalysisOutputWorkflow = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  callbacks: WorkflowRunCallbacks,
): Promise<WorkflowGraphRunCompleted> => {
  const endpoint = normalizeEndpoint(apiConfig.endpoint);
  const apiKey = apiConfig.apiKey.trim();
  if (!endpoint || !apiKey) throw new WorkflowRunError('missing_api_config');

  const videoAnalysisNodes = collectConnectedVideoAnalysisOutputNodes(snapshot);
  if (videoAnalysisNodes.length === 0) throw new WorkflowRunError('missing_runnable_node');
  const uniqueNodes = Array.from(new Map(videoAnalysisNodes.map(node => [node.id, node])).values());
  const allowGlobalFallback = uniqueNodes.length === 1;
  let analysisCount = 0;
  for (const node of uniqueNodes) {
    const text = node.data.kind === 'skill.videoReplication'
      ? await runSingleVideoReplicationNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks, getVideoReplicationOutputModeForTargetKind(snapshot, node.id, 'output.videoAnalysisResult', 'package'))
      : await runSingleVideoSmartAnalysisNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
    if (text) analysisCount += 1;
  }

  return {
    batchId: `workflow-analysis-${Date.now().toString(36)}`,
    outputDir: '',
    total: uniqueNodes.length,
    success: analysisCount,
    failed: uniqueNodes.length - analysisCount,
    canceled: 0,
    results: [],
    failures: [],
    analysisOnly: true,
    analysisCount,
  };
};

const runTextAnalysisOutputWorkflow = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  callbacks: WorkflowRunCallbacks,
): Promise<WorkflowGraphRunCompleted> => {
  const endpoint = normalizeEndpoint(apiConfig.endpoint);
  const apiKey = apiConfig.apiKey.trim();
  if (!endpoint || !apiKey) throw new WorkflowRunError('missing_api_config');

  const analysisNodes = collectConnectedTextResultAnalysisNodes(snapshot);
  if (analysisNodes.length === 0) throw new WorkflowRunError('missing_runnable_node');
  const uniqueNodes = Array.from(new Map(analysisNodes.map(node => [node.id, node])).values());
  const allowGlobalFallback = uniqueNodes.length === 1;
  let analysisCount = 0;
  for (const node of uniqueNodes) {
    let results: string[] = [];
    if (node.data.kind === 'analysis.image') {
      results = await runImageSmartAnalysisNodes(snapshot, apiConfig, node.id, endpoint, apiKey, allowGlobalFallback, callbacks);
    } else if (node.data.kind === 'analysis.video') {
      const text = await runSingleVideoSmartAnalysisNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
      results = text ? [text] : [];
    } else if (node.data.kind === 'analysis.storyboardPrompt') {
      const text = await runSingleStoryboardPromptNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks);
      results = text ? [text] : [];
    } else if (node.data.kind === 'skill.videoReplication') {
      const text = await runSingleVideoReplicationNode(snapshot, apiConfig, node, endpoint, apiKey, allowGlobalFallback, callbacks, getVideoReplicationOutputModeForTargetKind(snapshot, node.id, 'output.textResult', 'package'));
      results = text ? [text] : [];
    }
    if (results.length > 0) analysisCount += 1;
  }

  return {
    batchId: `workflow-analysis-${Date.now().toString(36)}`,
    outputDir: '',
    total: uniqueNodes.length,
    success: analysisCount,
    failed: uniqueNodes.length - analysisCount,
    canceled: 0,
    results: [],
    failures: [],
    analysisOnly: true,
    analysisCount,
  };
};

const buildWorkflowBatchRequest = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  imageNode: WorkflowCanvasNode,
  saveNode: WorkflowCanvasNode,
  allowGlobalFallback: boolean,
  callbacks: WorkflowRunCallbacks,
): Promise<BackendImageBatchRequest> => {
  const textEndpoint = normalizeEndpoint(apiConfig.endpoint);
  const textApiKey = apiConfig.apiKey.trim();
  const imageEndpoint = normalizeEndpoint(apiConfig.imageEndpoint);
  const imageApiKey = apiConfig.imageApiKey.trim();
  if (!textEndpoint || !textApiKey || !imageEndpoint || !imageApiKey) throw new WorkflowRunError('missing_api_config');

  const imageConfig = normalizeImageGenerationConfig(imageNode.data.config?.imageGeneration, apiConfig.imageModel);
  if (!imageConfig.imageModel.trim()) throw new WorkflowRunError('missing_image_model');
  if (imageConfig.outputFormat === 'webp') throw new WorkflowRunError('webp_unsupported');

  const saveConfig = normalizeSaveFileConfig(saveNode.data.config?.saveFile);
  if (!saveConfig.outputDir) throw new WorkflowRunError('missing_output_dir');

  const analysisPromptParts = [
    ...await runImageSmartAnalysisNodes(snapshot, apiConfig, imageNode.id, textEndpoint, textApiKey, allowGlobalFallback, callbacks),
    ...await runVideoSmartAnalysisNodes(snapshot, apiConfig, imageNode.id, textEndpoint, textApiKey, allowGlobalFallback, callbacks),
    ...await runVideoAnalysisResultSourceNodes(snapshot, apiConfig, imageNode.id, textEndpoint, textApiKey, allowGlobalFallback, callbacks),
    ...await runStoryboardPromptNodes(snapshot, apiConfig, imageNode.id, textEndpoint, textApiKey, allowGlobalFallback, callbacks),
    ...await runVideoReplicationNodes(snapshot, apiConfig, imageNode.id, textEndpoint, textApiKey, allowGlobalFallback, callbacks),
  ];
  const directPrompt = collectPromptText(snapshot, imageNode.id, allowGlobalFallback, false);
  const prompt = [...analysisPromptParts, directPrompt].filter(Boolean).join('\n\n').trim();
  if (!prompt) throw new WorkflowRunError('missing_prompt');

  const productImagePaths = collectImagePaths(snapshot, imageNode.id, 'input.product', allowGlobalFallback);
  const referenceImagePaths = collectImagePaths(snapshot, imageNode.id, 'input.reference', allowGlobalFallback);
  const batchId = `workflow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

  return {
    batchId,
    endpoint: imageEndpoint,
    apiKey: imageApiKey,
    imageModel: imageConfig.imageModel,
    generationMode: 'single',
    prompts: [prompt],
    outputCount: imageConfig.outputCount,
    productImages: [],
    referenceImages: [],
    productImagePaths,
    referenceImagePaths,
    aspectRatio: imageConfig.aspectRatio,
    resolution: imageConfig.resolution,
    imageQuality: imageConfig.quality,
    imageOutputFormat: imageConfig.outputFormat,
    labelMode: 'fixed',
    outputDir: saveConfig.outputDir,
    prefix: 'WF',
    concurrency: 1,
    requestIntervalMs: 0,
  };
};

const findSaveNodeForImageNode = (
  snapshot: WorkflowGraphSnapshot,
  imageNode: WorkflowCanvasNode,
) => {
  const connectedSaveNode = snapshot.edges
    .filter(edge => edge.source === imageNode.id)
    .map(edge => {
      const targetNode = snapshot.nodes.find(node => node.id === edge.target);
      if (targetNode?.data.kind !== 'output.saveImage') return undefined;
      return getWorkflowPortType(imageNode, 'output', edge.sourceHandle) === 'image'
        && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'image'
        ? targetNode
        : undefined;
    })
    .find(Boolean);
  return connectedSaveNode || findFirstNode(snapshot.nodes, 'output.saveImage');
};

export const runWorkflowGraph = async (
  snapshot: WorkflowGraphSnapshot,
  apiConfig: ApiConfig,
  callbacks: WorkflowRunCallbacks = {},
): Promise<WorkflowGraphRunCompleted> => {
  const imageNodes = snapshot.nodes.filter(node => node.data.kind === 'image.generate');
  if (imageNodes.length === 0) {
    const textAnalysisNodes = collectConnectedTextResultAnalysisNodes(snapshot);
    if (textAnalysisNodes.length > 0) return runTextAnalysisOutputWorkflow(snapshot, apiConfig, callbacks);
    return runVideoAnalysisOutputWorkflow(snapshot, apiConfig, callbacks);
  }
  const allowGlobalFallback = imageNodes.length === 1;
  const completedResults: BackendImageBatchCompleted[] = [];

  for (const imageNode of imageNodes) {
    const saveNode = findSaveNodeForImageNode(snapshot, imageNode);
    if (!saveNode) throw new WorkflowRunError('missing_save_node');
    const request = await buildWorkflowBatchRequest(snapshot, apiConfig, imageNode, saveNode, allowGlobalFallback, callbacks);
    const result = await runBackendImageBatch(request, callbacks);
    if (result.success > 0 && result.results.length > 0) {
      callbacks.onImageGenerationComplete?.(imageNode.id, result);
    }
    completedResults.push(result);
  }

  const combined: BackendImageBatchCompleted = {
    batchId: completedResults.map(result => result.batchId).join(','),
    outputDir: completedResults[0]?.outputDir || '',
    total: completedResults.reduce((sum, result) => sum + result.total, 0),
    success: completedResults.reduce((sum, result) => sum + result.success, 0),
    failed: completedResults.reduce((sum, result) => sum + result.failed, 0),
    canceled: completedResults.reduce((sum, result) => sum + result.canceled, 0),
    results: completedResults.flatMap(result => result.results),
    failures: completedResults.flatMap(result => result.failures),
  };

  if (combined.success <= 0 || combined.results.length === 0) {
    throw new WorkflowRunError('no_success_result');
  }
  return combined;
};

export const createWorkflowGraphSnapshot = (
  nodes: WorkflowCanvasNode[],
  edges: Edge[],
): WorkflowGraphSnapshot => ({
  nodes,
  edges: edges.map(edge => ({
    id: edge.id,
    source: edge.source,
    sourceHandle: edge.sourceHandle,
    target: edge.target,
    targetHandle: edge.targetHandle,
  })),
});
