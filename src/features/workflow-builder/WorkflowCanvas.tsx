import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addEdge,
  Background,
  BackgroundVariant,
  ControlButton,
  Controls,
  ConnectionMode,
  MarkerType,
  MiniMap,
  ReactFlow,
  type ReactFlowInstance,
  reconnectEdge,
  type Connection,
  type Edge,
  type NodeTypes,
  useEdgesState,
  useNodesState,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { downloadDouyinVideo, openFolderDialog, openImageFilesDialog, openVideoFilesDialog, readTextFilesFromFolder, scanBatchProductFolder, toTauriFileUrl, revokeTauriFileUrls } from '../../utils/tauri-bridge';
import { getSupportedAspectRatios, IMAGE_RESOLUTIONS } from '../../utils/gpt-image-size';
import { createImageSmartAnalysisSummary, normalizeImageSmartAnalysisConfig, parseWorkflowTextModels } from './nodes/analysis/image-smart-analysis/image-smart-analysis-utils';
import { createStoryboardPromptSummary, normalizeStoryboardPromptConfig } from './nodes/analysis/storyboard-prompt/storyboard-prompt-utils';
import { createVideoSmartAnalysisSummary, normalizeVideoSmartAnalysisConfig } from './nodes/analysis/video-smart-analysis/video-smart-analysis-utils';
import { createImageGenerationSummary, normalizeImageGenerationConfig, parseWorkflowImageModels } from './nodes/image/image-generate/image-generate-utils';
import ImageInputNodeSettings from './nodes/input/image-input/ImageInputNodeSettings';
import { createImageInputSummary, normalizeImageInputConfig } from './nodes/input/image-input/image-input-utils';
import ParameterInputNodeSettings from './nodes/input/parameter-input/ParameterInputNodeSettings';
import { createParameterInputSummary, normalizeParameterInputConfig } from './nodes/input/parameter-input/parameter-input-utils';
import { createTextInputSummary, normalizeTextInputConfig, renderTextInputPrompt } from './nodes/input/text-input/text-input-utils';
import { createVideoInputSummary, normalizeVideoInputConfig } from './nodes/input/video-input/video-input-utils';
import { createSaveFileSummary, normalizeSaveFileConfig } from './nodes/output/save-file/save-file-utils';
import { createVideoReplicationSummary, normalizeVideoReplicationConfig } from './nodes/skill/video-replication/video-replication-utils';
import { createWorkflowGraphSnapshot } from './runtime/workflow-runner';
import { parseWorkflowNodeDragPayload, WORKFLOW_NODE_DRAG_TYPE } from './workflow-dnd';
import WorkflowNodeCard from './WorkflowNodeCard';
import { buildWorkflowHandleId, canConnectWorkflowPorts, getWorkflowNodePorts, getWorkflowPortType, WORKFLOW_PORT_COLORS } from './workflow-ports';
import type { WorkflowCanvasNode, WorkflowCatalogNode, WorkflowGraphSnapshot, WorkflowImageGenerationConfig, WorkflowImageInputConfig, WorkflowImageSmartAnalysisConfig, WorkflowMediaResultItem, WorkflowNodeKind, WorkflowParameterInputConfig, WorkflowSaveFileConfig, WorkflowStoryboardPromptConfig, WorkflowTextInputConfig, WorkflowVideoAnalysisResultConfig, WorkflowVideoInputConfig, WorkflowVideoReplicationConfig, WorkflowVideoSmartAnalysisConfig } from './workflow-types';
import type { WorkflowVideoSmartAnalysisDimensionId } from './workflow-types';

type ImageInputLabels = {
  title: string;
  subtitle: string;
  sourceMode: string;
  imageMode: string;
  folderMode: string;
  maxImagesPerStyle: string;
  save: string;
  close: string;
  imageSummary: string;
  folderSummary: string;
  imageSelectedSummary: string;
  folderSelectedSummary: string;
  noImages: string;
  noFolder: string;
  desktopOnly: string;
  settings: string;
  chooseImages: string;
  chooseFolder: string;
  loading: string;
  imageIndexLabel: string;
  removeImage: string;
};

type ImageInputKind = Extract<WorkflowNodeKind, 'input.product' | 'input.reference'>;

type WorkflowCanvasProps = {
  initialNodes: WorkflowCanvasNode[];
  initialEdges: Edge[];
  canvasLabels: {
    clear: string;
  };
  imageInputLabels: {
    product: ImageInputLabels;
    reference: ImageInputLabels;
  };
  parameterInputLabels: {
    title: string;
    subtitle: string;
    sourceMode: string;
    textMode: string;
    folderMode: string;
    textPlaceholder: string;
    save: string;
    close: string;
    textSummary: string;
    textFilledSummary: string;
    folderSummary: string;
    folderSelectedSummary: string;
    noFolder: string;
    chooseFolder: string;
    editText: string;
    loading: string;
    desktopOnly: string;
    settings: string;
  };
  nodeStatusLabels: {
    notConfigured: string;
  };
  textInputLabels: {
    prompt: string;
    textPlaceholder: string;
    emptySummary: string;
    filledSummary: string;
    whiteBackgroundSummary: string;
    clothingTryOnSummary: string;
    template: string;
    manualTemplate: string;
    whiteBackgroundTemplate: string;
    clothingTryOnTemplate: string;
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
  videoInputLabels: {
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
    douyinSummary: string;
    fileSummary: string;
    emptySummary: string;
  };
  imageGenerationLabels: {
    title: string;
    subtitle: string;
    imageModel: string;
    aspectRatio: string;
    resolution: string;
    outputCount: string;
    quality: string;
    outputFormat: string;
    save: string;
    close: string;
    summary: string;
    emptyModels: string;
    desktopOnly: string;
    qualities: Record<string, string>;
    outputFormats: Record<string, string>;
    settings: string;
    imageModels: string;
  };
  imageSmartAnalysisLabels: {
    textModel: string;
    instruction: string;
    instructionPlaceholder: string;
    emptySummary: string;
    filledSummary: string;
    textModels: string;
    resultReadySummary: string;
  };
  videoSmartAnalysisLabels: {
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
    emptySummary: string;
    filledSummary: string;
    textModels: string;
    resultReadySummary: string;
  };
  storyboardPromptLabels: {
    textModel: string;
    durationSeconds: string;
    durationSecondsPlaceholder: string;
    speechMode: string;
    narrationMode: string;
    dialogueMode: string;
    customContent: string;
    customContentPlaceholder: string;
    emptySummary: string;
    filledSummary: string;
    textModels: string;
    resultReadySummary: string;
  };
  videoReplicationLabels: {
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
    textModels: string;
    resultReadySummary: string;
  };
  textResultLabels: {
    result: string;
    placeholder: string;
    emptySummary: string;
    filledSummary: string;
  };
  videoAnalysisResultLabels: {
    result: string;
    placeholder: string;
    rawResult: string;
    parseFailed: string;
    empty: string;
    emptySummary: string;
    filledSummary: string;
    edit: string;
    preview: string;
    save: string;
    saved: string;
  };
  imageResultLabels: {
    result: string;
    placeholder: string;
    emptySummary: string;
    filledSummary: string;
  };
  videoResultLabels: {
    result: string;
    placeholder: string;
    emptySummary: string;
    filledSummary: string;
  };
  saveFileLabels: {
    savePath: string;
    chooseFolder: string;
    loading: string;
    emptySummary: string;
    imageModeSummary: string;
    folderModeSummary: string;
    currentFolderStrategy: string;
    styleFolderStrategy: string;
  };
  analysisResultsByNodeId?: Record<string, string>;
  imageResults?: WorkflowMediaResultItem[];
  imageResultsByNodeId?: Record<string, WorkflowMediaResultItem[]>;
  videoResults?: WorkflowMediaResultItem[];
  onGraphChange?: (snapshot: WorkflowGraphSnapshot) => void;
};

const nodeTypes: NodeTypes = {
  workflowNode: WorkflowNodeCard,
};

const defaultEdgeOptions = {
  animated: true,
  reconnectable: true,
  className: 'workflow-edge',
  markerEnd: {
    type: MarkerType.ArrowClosed,
    width: 18,
    height: 18,
    color: 'rgb(var(--color-primary) / 0.82)',
  },
  style: {
    stroke: 'rgb(var(--color-primary) / 0.82)',
    strokeWidth: 3,
  },
  zIndex: 20,
};

const isImageInputKind = (kind: WorkflowNodeKind): kind is ImageInputKind => (
  kind === 'input.product' || kind === 'input.reference'
);

const getImageInputSlot = (kind: ImageInputKind) => (
  kind === 'input.reference' ? 'referenceInput' : 'productInput'
);

const getDefaultWorkflowHandleId = (
  node: WorkflowCanvasNode | undefined,
  direction: 'input' | 'output',
) => {
  const port = (node?.data.ports || (node ? getWorkflowNodePorts(node.data.kind) : []))
    .find(portItem => portItem.direction === direction);
  return port ? buildWorkflowHandleId(direction, port.type, port.id) : undefined;
};

const getWorkflowEdgeOptions = (connection: Connection | Edge) => {
  const type = getWorkflowPortType(undefined, 'output', connection.sourceHandle)
    || getWorkflowPortType(undefined, 'input', connection.targetHandle)
    || ('text' as const);
  const color = WORKFLOW_PORT_COLORS[type].stroke;
  return {
    ...defaultEdgeOptions,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 18,
      height: 18,
      color,
    },
    style: {
      stroke: color,
      strokeWidth: 3,
    },
  };
};

const normalizeWorkflowConnection = (connection: Connection, nodes: WorkflowCanvasNode[]): Connection | null => {
  if (!connection.source || !connection.target || connection.source === connection.target) return null;
  const sourceNode = nodes.find(node => node.id === connection.source);
  const targetNode = nodes.find(node => node.id === connection.target);
  const normalized = {
    ...connection,
    sourceHandle: connection.sourceHandle || getDefaultWorkflowHandleId(sourceNode, 'output') || null,
    targetHandle: connection.targetHandle || getDefaultWorkflowHandleId(targetNode, 'input') || null,
  };
  return canConnectWorkflowPorts(nodes, normalized) ? normalized : null;
};

const buildWorkflowEdgeId = (connection: Connection) => [
  'edge',
  connection.source,
  connection.sourceHandle || 'out',
  connection.target,
  connection.targetHandle || 'in',
].join('-');

const guessVideoMimeType = (filePath: string, fallback = 'video/mp4') => {
  const normalized = filePath.toLowerCase();
  if (normalized.endsWith('.mp4')) return 'video/mp4';
  if (normalized.endsWith('.mov') || normalized.endsWith('.m4v')) return 'video/quicktime';
  if (normalized.endsWith('.webm')) return 'video/webm';
  if (normalized.endsWith('.mkv')) return 'video/x-matroska';
  if (normalized.endsWith('.avi')) return 'video/x-msvideo';
  return fallback;
};

const createWorkflowVideoPreviewUrl = async (filePath: string, mimeType?: string) => {
  const { readFile } = await import('@tauri-apps/plugin-fs');
  const bytes = await readFile(filePath);
  const blob = new Blob([bytes], { type: mimeType || guessVideoMimeType(filePath) });
  return URL.createObjectURL(blob);
};

const revokeWorkflowVideoPreviewUrl = (url?: string) => {
  if (url?.startsWith('blob:')) {
    URL.revokeObjectURL(url);
  }
};

export default function WorkflowCanvas({ initialNodes, initialEdges, canvasLabels, imageInputLabels, parameterInputLabels, nodeStatusLabels, textInputLabels, videoInputLabels, imageGenerationLabels, imageSmartAnalysisLabels, videoSmartAnalysisLabels, storyboardPromptLabels, videoReplicationLabels, textResultLabels, videoAnalysisResultLabels, imageResultLabels, videoResultLabels, saveFileLabels, analysisResultsByNodeId = {}, imageResults = [], imageResultsByNodeId = {}, videoResults = [], onGraphChange }: WorkflowCanvasProps) {
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [busyActionNodeId, setBusyActionNodeId] = useState<string | null>(null);
  const [previewUrlsByNodeId, setPreviewUrlsByNodeId] = useState<Record<string, string[]>>({});
  const [videoPreviewUrlsByNodeId, setVideoPreviewUrlsByNodeId] = useState<Record<string, string>>({});
  const [videoStatusByNodeId, setVideoStatusByNodeId] = useState<Record<string, { kind: 'idle' | 'loading' | 'success' | 'error'; message?: string }>>({});
  const videoPreviewUrlsRef = useRef<Record<string, string>>({});
  const [flowInstance, setFlowInstance] = useState<ReactFlowInstance<WorkflowCanvasNode, Edge> | null>(null);
  const normalizedInitialEdges = useMemo<Edge[]>(
    () => initialEdges.map(edge => ({
      ...getWorkflowEdgeOptions(edge),
      ...edge,
      sourceHandle: edge.sourceHandle,
      targetHandle: edge.targetHandle,
    })),
    [initialEdges],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<WorkflowCanvasNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(normalizedInitialEdges);

  const fitViewOptions = useMemo(() => ({ padding: 0.25 }), []);

  useEffect(() => () => {
    revokeTauriFileUrls();
    Object.values(videoPreviewUrlsRef.current).forEach(revokeWorkflowVideoPreviewUrl);
  }, []);

  useEffect(() => {
    videoPreviewUrlsRef.current = videoPreviewUrlsByNodeId;
  }, [videoPreviewUrlsByNodeId]);

  useEffect(() => {
    onGraphChange?.(createWorkflowGraphSnapshot(nodes, edges));
  }, [edges, nodes, onGraphChange]);

  const onConnect = useCallback((connection: Connection) => {
    const normalizedConnection = normalizeWorkflowConnection(connection, nodes);
    if (!normalizedConnection) return;
    console.info('[WORKFLOW] connect', {
      source: normalizedConnection.source,
      sourceHandle: normalizedConnection.sourceHandle,
      target: normalizedConnection.target,
      targetHandle: normalizedConnection.targetHandle,
    });
    setEdges(currentEdges => {
      const duplicatedEdge = currentEdges.find(edge => (
        edge.source === normalizedConnection.source
        && edge.target === normalizedConnection.target
        && edge.sourceHandle === normalizedConnection.sourceHandle
        && edge.targetHandle === normalizedConnection.targetHandle
      ));
      if (duplicatedEdge) {
        return currentEdges.map(edge => (
          edge.id === duplicatedEdge.id
            ? {
                ...edge,
                ...getWorkflowEdgeOptions(edge),
                selected: true,
              }
            : {
                ...edge,
                selected: false,
              }
        ));
      }
      const nextEdge: Edge = {
        id: buildWorkflowEdgeId(normalizedConnection),
        ...normalizedConnection,
        ...getWorkflowEdgeOptions(normalizedConnection),
      };
      const nextEdges = addEdge(nextEdge, currentEdges);
      console.info('[WORKFLOW] edge-added', {
        id: nextEdge.id,
        total: nextEdges.length,
      });
      return nextEdges;
    });
  }, [nodes, setEdges]);

  const onReconnect = useCallback((oldEdge: Edge, newConnection: Connection) => {
    const normalizedConnection = normalizeWorkflowConnection(newConnection, nodes);
    if (!normalizedConnection) return;
    setEdges(currentEdges => reconnectEdge(oldEdge, {
      ...normalizedConnection,
      ...getWorkflowEdgeOptions(normalizedConnection),
    }, currentEdges));
  }, [nodes, setEdges]);

  const handleClearCanvas = useCallback(() => {
    if (nodes.length === 0 && edges.length === 0) return;
    const canvasFilePaths = nodes.flatMap(node => [
      ...(node.data.config?.productInput?.imagePaths || []),
      ...(node.data.config?.referenceInput?.imagePaths || []),
      node.data.config?.videoInput?.videoFilePath,
      node.data.config?.videoInput?.parsedVideoPath,
    ]).filter((value): value is string => Boolean(value));
    if (canvasFilePaths.length > 0) revokeTauriFileUrls(canvasFilePaths);
    Object.values(videoPreviewUrlsRef.current).forEach(revokeWorkflowVideoPreviewUrl);
    videoPreviewUrlsRef.current = {};
    setNodes([]);
    setEdges([]);
    setEditingNodeId(null);
    setBusyActionNodeId(null);
    setPreviewUrlsByNodeId({});
    setVideoPreviewUrlsByNodeId({});
    setVideoStatusByNodeId({});
  }, [edges.length, nodes.length, setEdges, setNodes]);

  const buildDroppedNode = useCallback((catalogNode: WorkflowCatalogNode, position: WorkflowCanvasNode['position']): WorkflowCanvasNode => {
    const id = `${catalogNode.kind.replace(/[^a-z0-9]+/gi, '-')}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const baseData = {
      ...catalogNode,
      ports: getWorkflowNodePorts(catalogNode.kind),
      configured: false,
      summary: nodeStatusLabels.notConfigured,
    };

    if (catalogNode.kind === 'input.product' || catalogNode.kind === 'input.reference') {
      const config = {
        sourceMode: 'image' as const,
        maxImagesPerStyle: 5,
      };
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          config: catalogNode.kind === 'input.reference'
            ? { referenceInput: config }
            : { productInput: config },
        },
      };
    }

    if (catalogNode.kind === 'prompt.text') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: textInputLabels.emptySummary,
          config: {
            textInput: normalizeTextInputConfig(),
          },
        },
      };
    }

    if (catalogNode.kind === 'input.video') {
      const config = normalizeVideoInputConfig();
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: createVideoInputSummary(config, {
            douyinSummary: videoInputLabels.douyinSummary,
            fileSummary: videoInputLabels.fileSummary,
            emptySummary: videoInputLabels.emptySummary,
          }),
          config: {
            videoInput: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'prompt.parameter') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          config: {
            parameterInput: {
              sourceMode: 'text',
              textValue: '',
              txtFilePaths: [],
            },
          },
        },
      };
    }

    if (catalogNode.kind === 'image.generate') {
      const config = normalizeImageGenerationConfig(undefined, imageGenerationLabels.imageModels);
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          configured: Boolean(config.imageModel),
          summary: createImageGenerationSummary(config, {
            summary: imageGenerationLabels.summary,
          }),
          config: {
            imageGeneration: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'analysis.image') {
      const config = normalizeImageSmartAnalysisConfig(undefined, imageSmartAnalysisLabels.textModels);
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          configured: Boolean(config.textModel && config.instruction.trim()),
          summary: createImageSmartAnalysisSummary(config, {
            emptySummary: imageSmartAnalysisLabels.emptySummary,
            filledSummary: imageSmartAnalysisLabels.filledSummary,
          }),
          config: {
            imageSmartAnalysis: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'analysis.video') {
      const config = normalizeVideoSmartAnalysisConfig(undefined, videoSmartAnalysisLabels.textModels);
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          configured: Boolean(config.textModel && config.instruction.trim()),
          summary: createVideoSmartAnalysisSummary(config, {
            emptySummary: videoSmartAnalysisLabels.emptySummary,
            filledSummary: videoSmartAnalysisLabels.filledSummary,
          }),
          config: {
            videoSmartAnalysis: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'analysis.storyboardPrompt') {
      const config = normalizeStoryboardPromptConfig(undefined, storyboardPromptLabels.textModels);
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          configured: Boolean(config.textModel),
          summary: createStoryboardPromptSummary(config, {
            emptySummary: storyboardPromptLabels.emptySummary,
            filledSummary: storyboardPromptLabels.filledSummary,
          }),
          config: {
            storyboardPrompt: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'skill.videoReplication') {
      const config = normalizeVideoReplicationConfig(undefined, videoReplicationLabels.textModels);
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          configured: Boolean(config.textModel),
          summary: createVideoReplicationSummary(config, {
            emptySummary: videoReplicationLabels.emptySummary,
            filledSummary: videoReplicationLabels.filledSummary,
          }),
          config: {
            videoReplication: config,
          },
        },
      };
    }

    if (catalogNode.kind === 'output.saveImage') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: saveFileLabels.emptySummary,
          config: {
            saveFile: normalizeSaveFileConfig(),
          },
        },
      };
    }

    if (catalogNode.kind === 'output.textResult') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: textResultLabels.emptySummary,
          config: {
            textResult: {},
          },
        },
      };
    }

    if (catalogNode.kind === 'output.videoAnalysisResult') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: videoAnalysisResultLabels.emptySummary,
          config: {
            videoAnalysisResult: {},
          },
        },
      };
    }

    if (catalogNode.kind === 'output.imageResult') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: imageResultLabels.emptySummary,
          config: {
            imageResult: {},
          },
        },
      };
    }

    if (catalogNode.kind === 'output.videoResult') {
      return {
        id,
        type: 'workflowNode',
        position,
        data: {
          ...baseData,
          summary: videoResultLabels.emptySummary,
          config: {
            videoResult: {},
          },
        },
      };
    }

    return {
      id,
      type: 'workflowNode',
      position,
      data: baseData,
    };
  }, [
    imageGenerationLabels.imageModels,
    imageGenerationLabels.summary,
    imageResultLabels.emptySummary,
    imageSmartAnalysisLabels.emptySummary,
    imageSmartAnalysisLabels.filledSummary,
    imageSmartAnalysisLabels.textModels,
    nodeStatusLabels.notConfigured,
    saveFileLabels.emptySummary,
    textResultLabels.emptySummary,
    videoAnalysisResultLabels.emptySummary,
    videoResultLabels.emptySummary,
    textInputLabels.emptySummary,
    videoInputLabels.douyinSummary,
    videoInputLabels.emptySummary,
    videoInputLabels.fileSummary,
    videoSmartAnalysisLabels.emptySummary,
    videoSmartAnalysisLabels.filledSummary,
    videoSmartAnalysisLabels.textModels,
    storyboardPromptLabels.emptySummary,
    storyboardPromptLabels.filledSummary,
    storyboardPromptLabels.textModels,
  ]);

  const handleCanvasDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(WORKFLOW_NODE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleCanvasDrop = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    if (!flowInstance) return;
    const payload = parseWorkflowNodeDragPayload(event.dataTransfer.getData(WORKFLOW_NODE_DRAG_TYPE));
    if (!payload) return;
    event.preventDefault();
    const position = flowInstance.screenToFlowPosition({
      x: event.clientX,
      y: event.clientY,
    });
    const nextNode = buildDroppedNode(payload, position);
    setNodes(currentNodes => currentNodes.concat(nextNode));
  }, [
    buildDroppedNode,
    flowInstance,
    setNodes,
  ]);

  const getImageInputLabels = useCallback((kind: ImageInputKind) => (
    kind === 'input.reference' ? imageInputLabels.reference : imageInputLabels.product
  ), [imageInputLabels.product, imageInputLabels.reference]);

  const applyImageInputConfig = useCallback((nodeId: string, kind: ImageInputKind, config: WorkflowImageInputConfig) => {
    const labels = getImageInputLabels(kind);
    const slot = getImageInputSlot(kind);
    const summary = createImageInputSummary(config, {
      imageSummary: labels.imageSummary,
      folderSummary: labels.folderSummary,
      imageSelectedSummary: labels.imageSelectedSummary,
      folderSelectedSummary: labels.folderSelectedSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: true,
          summary,
          config: {
            ...node.data.config,
            [slot]: config,
          },
        },
      };
    }));
  }, [
    getImageInputLabels,
    setNodes,
  ]);

  const handleImageInputAction = useCallback(async (nodeId: string) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || !isImageInputKind(targetNode.data.kind)) return;
    const slot = getImageInputSlot(targetNode.data.kind);
    const currentConfig = normalizeImageInputConfig(targetNode.data.config?.[slot]);

    setBusyActionNodeId(nodeId);
    try {
      if (currentConfig.sourceMode === 'folder') {
        const folderPath = await openFolderDialog();
        if (!folderPath) return;
        try {
          const result = await scanBatchProductFolder(folderPath);
          applyImageInputConfig(nodeId, targetNode.data.kind, {
            ...currentConfig,
            folderPath,
            styleCount: result.styleCount,
            imageCount: result.imageCount,
            folderScanError: undefined,
          });
        } catch (error) {
          applyImageInputConfig(nodeId, targetNode.data.kind, {
            ...currentConfig,
            folderPath,
            styleCount: 0,
            imageCount: 0,
            folderScanError: error instanceof Error ? error.message : String(error),
          });
        }
        return;
      }

      const imagePaths = await openImageFilesDialog();
      if (imagePaths.length === 0) return;
      const limitedImagePaths = imagePaths.slice(0, currentConfig.maxImagesPerStyle);
      const previewUrls = await Promise.all(limitedImagePaths.map(path => toTauriFileUrl(path)));
      revokeTauriFileUrls(currentConfig.imagePaths);
      setPreviewUrlsByNodeId(previous => ({
        ...previous,
        [nodeId]: previewUrls,
      }));
      applyImageInputConfig(nodeId, targetNode.data.kind, {
        ...currentConfig,
        sourceMode: 'image',
        imagePaths: limitedImagePaths,
        folderScanError: undefined,
      });
    } finally {
      setBusyActionNodeId(current => current === nodeId ? null : current);
    }
  }, [applyImageInputConfig, nodes]);

  const handleRemovePreviewImage = useCallback((nodeId: string, imageIndex: number) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || !isImageInputKind(targetNode.data.kind)) return;
    const slot = getImageInputSlot(targetNode.data.kind);
    const currentConfig = normalizeImageInputConfig(targetNode.data.config?.[slot]);
    const nextImagePaths = (currentConfig.imagePaths || []).filter((_, index) => index !== imageIndex);
    const removedPath = currentConfig.imagePaths?.[imageIndex];
    if (removedPath) revokeTauriFileUrls([removedPath]);
    setPreviewUrlsByNodeId(previous => ({
      ...previous,
      [nodeId]: (previous[nodeId] || []).filter((_, index) => index !== imageIndex),
    }));
    applyImageInputConfig(nodeId, targetNode.data.kind, {
      ...currentConfig,
      imagePaths: nextImagePaths,
    });
  }, [applyImageInputConfig, nodes]);

  const applyParameterInputConfig = useCallback((nodeId: string, config: WorkflowParameterInputConfig) => {
    const summary = createParameterInputSummary(config, {
      textSummary: parameterInputLabels.textSummary,
      textFilledSummary: parameterInputLabels.textFilledSummary,
      folderSummary: parameterInputLabels.folderSummary,
      folderSelectedSummary: parameterInputLabels.folderSelectedSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: config.sourceMode === 'folder' ? Boolean(config.folderPath) : Boolean((config.textValue || '').trim()),
          summary,
          config: {
            ...node.data.config,
            parameterInput: config,
          },
        },
      };
    }));
  }, [
    parameterInputLabels.folderSelectedSummary,
    parameterInputLabels.folderSummary,
    parameterInputLabels.textFilledSummary,
    parameterInputLabels.textSummary,
    setNodes,
  ]);

  const handleParameterInputAction = useCallback(async (nodeId: string) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'prompt.parameter') return;
    const currentConfig = normalizeParameterInputConfig(targetNode.data.config?.parameterInput);
    if (currentConfig.sourceMode === 'text') {
      return;
    }

    setBusyActionNodeId(nodeId);
    try {
      const folderPath = await openFolderDialog();
      if (!folderPath) return;
      const txtFilePaths = await readTextFilesFromFolder(folderPath);
      applyParameterInputConfig(nodeId, {
        ...currentConfig,
        folderPath,
        txtFilePaths,
        txtFileCount: txtFilePaths.length,
        folderScanError: undefined,
      });
    } catch (error) {
      applyParameterInputConfig(nodeId, {
        ...currentConfig,
        txtFilePaths: [],
        txtFileCount: 0,
        folderScanError: error instanceof Error ? error.message : String(error),
      });
    } finally {
      setBusyActionNodeId(current => current === nodeId ? null : current);
    }
  }, [applyParameterInputConfig, nodes]);

  const handleParameterTextChange = useCallback((nodeId: string, value: string) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'prompt.parameter') return;
    const currentConfig = normalizeParameterInputConfig(targetNode.data.config?.parameterInput);
    applyParameterInputConfig(nodeId, {
      ...currentConfig,
      sourceMode: 'text',
      textValue: value,
      folderScanError: undefined,
    });
  }, [applyParameterInputConfig, nodes]);

  const applyTextInputConfig = useCallback((nodeId: string, config: WorkflowTextInputConfig) => {
    const normalizedConfig = normalizeTextInputConfig(config);
    const summary = createTextInputSummary(normalizedConfig, {
      emptySummary: textInputLabels.emptySummary,
      filledSummary: textInputLabels.filledSummary,
      whiteBackgroundSummary: textInputLabels.whiteBackgroundSummary,
      clothingTryOnSummary: textInputLabels.clothingTryOnSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(renderTextInputPrompt(normalizedConfig).trim()),
          summary,
          config: {
            ...node.data.config,
            textInput: normalizedConfig,
          },
        },
      };
    }));
  }, [
    setNodes,
    textInputLabels.emptySummary,
    textInputLabels.filledSummary,
    textInputLabels.whiteBackgroundSummary,
    textInputLabels.clothingTryOnSummary,
  ]);

  const handleTextInputChange = useCallback((nodeId: string, next: Partial<WorkflowTextInputConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'prompt.text') return;
    const currentConfig = normalizeTextInputConfig(targetNode.data.config?.textInput);
    applyTextInputConfig(nodeId, {
      ...currentConfig,
      ...next,
      whiteBackground: {
        ...currentConfig.whiteBackground,
        ...next.whiteBackground,
      },
      clothingTryOn: {
        ...currentConfig.clothingTryOn,
        ...next.clothingTryOn,
      },
    });
  }, [applyTextInputConfig, nodes]);

  const applyVideoInputConfig = useCallback((nodeId: string, config: WorkflowVideoInputConfig) => {
    const normalizedConfig = normalizeVideoInputConfig(config);
    const summary = createVideoInputSummary(normalizedConfig, {
      douyinSummary: videoInputLabels.douyinSummary,
      fileSummary: videoInputLabels.fileSummary,
      emptySummary: videoInputLabels.emptySummary,
    });
    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: normalizedConfig.sourceMode === 'file'
            ? Boolean(normalizedConfig.videoFilePath)
            : Boolean((normalizedConfig.douyinUrl || '').trim()),
          summary,
          config: {
            ...node.data.config,
            videoInput: normalizedConfig,
          },
        },
      };
    }));
  }, [
    setNodes,
    videoInputLabels.douyinSummary,
    videoInputLabels.emptySummary,
    videoInputLabels.fileSummary,
  ]);

  const handleVideoInputChange = useCallback((nodeId: string, next: Partial<WorkflowVideoInputConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'input.video') return;
    const currentConfig = normalizeVideoInputConfig(targetNode.data.config?.videoInput);
    if (next.sourceMode || next.douyinUrl !== undefined || next.parsedVideoPath === '') {
      const oldPath = currentConfig.sourceMode === 'file' ? currentConfig.videoFilePath : currentConfig.parsedVideoPath;
      if (oldPath) revokeTauriFileUrls([oldPath]);
      setVideoPreviewUrlsByNodeId(previous => {
        const nextPreviewUrls = { ...previous };
        revokeWorkflowVideoPreviewUrl(nextPreviewUrls[nodeId]);
        delete nextPreviewUrls[nodeId];
        return nextPreviewUrls;
      });
      setVideoStatusByNodeId(previous => {
        const nextStatuses = { ...previous };
        delete nextStatuses[nodeId];
        return nextStatuses;
      });
    }
    applyVideoInputConfig(nodeId, {
      ...currentConfig,
      ...next,
    });
  }, [
    applyVideoInputConfig,
    nodes,
  ]);

  const handleVideoInputAction = useCallback(async (nodeId: string) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'input.video') return;
    const currentConfig = normalizeVideoInputConfig(targetNode.data.config?.videoInput);
    setBusyActionNodeId(nodeId);
    setVideoStatusByNodeId(previous => ({
      ...previous,
      [nodeId]: { kind: 'loading', message: videoInputLabels.loading },
    }));
    try {
      if (currentConfig.sourceMode === 'file') {
        const paths = await openVideoFilesDialog();
        if (paths.length === 0) {
          setVideoStatusByNodeId(previous => {
            const nextStatuses = { ...previous };
            delete nextStatuses[nodeId];
            return nextStatuses;
          });
          return;
        }
        const previewUrl = await createWorkflowVideoPreviewUrl(paths[0]);
        revokeTauriFileUrls([currentConfig.videoFilePath || '']);
        setVideoPreviewUrlsByNodeId(previous => {
          revokeWorkflowVideoPreviewUrl(previous[nodeId]);
          return {
            ...previous,
            [nodeId]: previewUrl,
          };
        });
        applyVideoInputConfig(nodeId, {
          ...currentConfig,
          videoFilePath: paths[0],
        });
        setVideoStatusByNodeId(previous => ({
          ...previous,
          [nodeId]: { kind: 'success', message: videoInputLabels.fileSuccess },
        }));
        return;
      }

      const url = (currentConfig.douyinUrl || '').trim();
      if (!url) {
        setVideoStatusByNodeId(previous => ({
          ...previous,
          [nodeId]: { kind: 'error', message: videoInputLabels.parseEmptyUrl },
        }));
        return;
      }
      const result = await downloadDouyinVideo(url);
      const previewUrl = await createWorkflowVideoPreviewUrl(result.filePath, result.mimeType || 'video/mp4');
      revokeTauriFileUrls([currentConfig.parsedVideoPath || '']);
      setVideoPreviewUrlsByNodeId(previous => {
        revokeWorkflowVideoPreviewUrl(previous[nodeId]);
        return {
          ...previous,
          [nodeId]: previewUrl,
        };
      });
      applyVideoInputConfig(nodeId, {
        ...currentConfig,
        parsedVideoPath: result.filePath,
        parsedVideoFileName: result.fileName,
      });
      setVideoStatusByNodeId(previous => ({
        ...previous,
        [nodeId]: { kind: 'success', message: videoInputLabels.parseSuccess },
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setVideoStatusByNodeId(previous => ({
        ...previous,
        [nodeId]: {
          kind: 'error',
          message: videoInputLabels.parseFailed.replace('{message}', message),
        },
      }));
    } finally {
      setBusyActionNodeId(current => current === nodeId ? null : current);
    }
  }, [
    applyVideoInputConfig,
    nodes,
    videoInputLabels.fileSuccess,
    videoInputLabels.loading,
    videoInputLabels.parseEmptyUrl,
    videoInputLabels.parseFailed,
    videoInputLabels.parseSuccess,
  ]);

  const applyImageGenerationConfig = useCallback((nodeId: string, config: WorkflowImageGenerationConfig) => {
    const normalizedConfig = normalizeImageGenerationConfig(config, imageGenerationLabels.imageModels);
    const summary = createImageGenerationSummary(normalizedConfig, {
      summary: imageGenerationLabels.summary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.imageModel),
          summary,
          config: {
            ...node.data.config,
            imageGeneration: normalizedConfig,
          },
        },
      };
    }));
  }, [
    imageGenerationLabels.imageModels,
    imageGenerationLabels.summary,
    setNodes,
  ]);

  const handleImageGenerationControlChange = useCallback((nodeId: string, next: Partial<WorkflowImageGenerationConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'image.generate') return;
    const currentConfig = normalizeImageGenerationConfig(targetNode.data.config?.imageGeneration, imageGenerationLabels.imageModels);
    const nextConfig = normalizeImageGenerationConfig({
      ...currentConfig,
      ...next,
    }, imageGenerationLabels.imageModels);
    applyImageGenerationConfig(nodeId, nextConfig);
  }, [
    applyImageGenerationConfig,
    imageGenerationLabels.imageModels,
    nodes,
  ]);

  const applyImageSmartAnalysisConfig = useCallback((nodeId: string, config: WorkflowImageSmartAnalysisConfig) => {
    const normalizedConfig = normalizeImageSmartAnalysisConfig(config, imageSmartAnalysisLabels.textModels);
    const summary = createImageSmartAnalysisSummary(normalizedConfig, {
      emptySummary: imageSmartAnalysisLabels.emptySummary,
      filledSummary: imageSmartAnalysisLabels.filledSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.textModel && normalizedConfig.instruction.trim()),
          summary,
          config: {
            ...node.data.config,
            imageSmartAnalysis: normalizedConfig,
          },
        },
      };
    }));
  }, [
    imageSmartAnalysisLabels.emptySummary,
    imageSmartAnalysisLabels.filledSummary,
    imageSmartAnalysisLabels.textModels,
    setNodes,
  ]);

  const handleImageSmartAnalysisChange = useCallback((nodeId: string, next: Partial<WorkflowImageSmartAnalysisConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'analysis.image') return;
    const currentConfig = normalizeImageSmartAnalysisConfig(targetNode.data.config?.imageSmartAnalysis, imageSmartAnalysisLabels.textModels);
    applyImageSmartAnalysisConfig(nodeId, {
      ...currentConfig,
      ...next,
    });
  }, [
    applyImageSmartAnalysisConfig,
    imageSmartAnalysisLabels.textModels,
    nodes,
  ]);

  const applyVideoSmartAnalysisConfig = useCallback((nodeId: string, config: WorkflowVideoSmartAnalysisConfig) => {
    const normalizedConfig = normalizeVideoSmartAnalysisConfig(config, videoSmartAnalysisLabels.textModels);
    const summary = createVideoSmartAnalysisSummary(normalizedConfig, {
      emptySummary: videoSmartAnalysisLabels.emptySummary,
      filledSummary: videoSmartAnalysisLabels.filledSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.textModel && normalizedConfig.instruction.trim()),
          summary,
          config: {
            ...node.data.config,
            videoSmartAnalysis: normalizedConfig,
          },
        },
      };
    }));
  }, [
    setNodes,
    videoSmartAnalysisLabels.emptySummary,
    videoSmartAnalysisLabels.filledSummary,
    videoSmartAnalysisLabels.textModels,
  ]);

  const handleVideoSmartAnalysisChange = useCallback((nodeId: string, next: Partial<WorkflowVideoSmartAnalysisConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'analysis.video') return;
    const currentConfig = normalizeVideoSmartAnalysisConfig(targetNode.data.config?.videoSmartAnalysis, videoSmartAnalysisLabels.textModels);
    applyVideoSmartAnalysisConfig(nodeId, {
      ...currentConfig,
      ...next,
    });
  }, [
    applyVideoSmartAnalysisConfig,
    nodes,
    videoSmartAnalysisLabels.textModels,
  ]);

  const applyStoryboardPromptConfig = useCallback((nodeId: string, config: WorkflowStoryboardPromptConfig) => {
    const normalizedConfig = normalizeStoryboardPromptConfig(config, storyboardPromptLabels.textModels);
    const summary = createStoryboardPromptSummary(normalizedConfig, {
      emptySummary: storyboardPromptLabels.emptySummary,
      filledSummary: storyboardPromptLabels.filledSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.textModel),
          summary,
          config: {
            ...node.data.config,
            storyboardPrompt: normalizedConfig,
          },
        },
      };
    }));
  }, [
    setNodes,
    storyboardPromptLabels.emptySummary,
    storyboardPromptLabels.filledSummary,
    storyboardPromptLabels.textModels,
  ]);

  const handleStoryboardPromptChange = useCallback((nodeId: string, next: Partial<WorkflowStoryboardPromptConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'analysis.storyboardPrompt') return;
    const currentConfig = normalizeStoryboardPromptConfig(targetNode.data.config?.storyboardPrompt, storyboardPromptLabels.textModels);
    applyStoryboardPromptConfig(nodeId, {
      ...currentConfig,
      ...next,
    });
  }, [
    applyStoryboardPromptConfig,
    nodes,
    storyboardPromptLabels.textModels,
  ]);

  const applyVideoReplicationConfig = useCallback((nodeId: string, config: WorkflowVideoReplicationConfig) => {
    const normalizedConfig = normalizeVideoReplicationConfig(config, videoReplicationLabels.textModels);
    const summary = createVideoReplicationSummary(normalizedConfig, {
      emptySummary: videoReplicationLabels.emptySummary,
      filledSummary: videoReplicationLabels.filledSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.textModel),
          summary,
          config: {
            ...node.data.config,
            videoReplication: normalizedConfig,
          },
        },
      };
    }));
  }, [
    setNodes,
    videoReplicationLabels.emptySummary,
    videoReplicationLabels.filledSummary,
    videoReplicationLabels.textModels,
  ]);

  const handleVideoReplicationChange = useCallback((nodeId: string, next: Partial<WorkflowVideoReplicationConfig>) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'skill.videoReplication') return;
    const currentConfig = normalizeVideoReplicationConfig(targetNode.data.config?.videoReplication, videoReplicationLabels.textModels);
    applyVideoReplicationConfig(nodeId, {
      ...currentConfig,
      ...next,
    });
  }, [
    applyVideoReplicationConfig,
    nodes,
    videoReplicationLabels.textModels,
  ]);

  const applySaveFileConfig = useCallback((nodeId: string, config: WorkflowSaveFileConfig) => {
    const productInput = nodes.find(node => node.data.kind === 'input.product')?.data.config?.productInput;
    const normalizedConfig = normalizeSaveFileConfig(config);
    const summary = createSaveFileSummary(normalizedConfig, productInput, {
      emptySummary: saveFileLabels.emptySummary,
      imageModeSummary: saveFileLabels.imageModeSummary,
      folderModeSummary: saveFileLabels.folderModeSummary,
    });

    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(normalizedConfig.outputDir),
          summary,
          config: {
            ...node.data.config,
            saveFile: normalizedConfig,
          },
        },
      };
    }));
  }, [
    nodes,
    saveFileLabels.emptySummary,
    saveFileLabels.folderModeSummary,
    saveFileLabels.imageModeSummary,
    setNodes,
  ]);

  const handleSaveFileAction = useCallback(async (nodeId: string) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'output.saveImage') return;
    setBusyActionNodeId(nodeId);
    try {
      const outputDir = await openFolderDialog();
      if (!outputDir) return;
      applySaveFileConfig(nodeId, { outputDir });
    } finally {
      setBusyActionNodeId(current => current === nodeId ? null : current);
    }
  }, [applySaveFileConfig, nodes]);

  const applyVideoAnalysisResultConfig = useCallback((nodeId: string, config: WorkflowVideoAnalysisResultConfig) => {
    const targetNode = nodes.find(node => node.id === nodeId);
    if (!targetNode || targetNode.data.kind !== 'output.videoAnalysisResult') return;
    setNodes(currentNodes => currentNodes.map(node => {
      if (node.id !== nodeId) return node;
      const nextConfig = {
        ...node.data.config?.videoAnalysisResult,
        ...config,
      };
      return {
        ...node,
        data: {
          ...node.data,
          configured: Boolean(nextConfig.editedText?.trim()),
          config: {
            ...node.data.config,
            videoAnalysisResult: nextConfig,
          },
        },
      };
    }));
  }, [nodes, setNodes]);

  const handleVideoAnalysisResultSave = useCallback((nodeId: string, text: string) => {
    applyVideoAnalysisResultConfig(nodeId, { editedText: text });
  }, [applyVideoAnalysisResultConfig]);

  const renderedNodes = useMemo(
    () => nodes.map(node => {
      const imageInputKind = isImageInputKind(node.data.kind) ? node.data.kind : null;
      const isImageInput = imageInputKind !== null;
      const isTextInput = node.data.kind === 'prompt.text';
      const isVideoInput = node.data.kind === 'input.video';
      const isParameterInput = node.data.kind === 'prompt.parameter';
      const isImageGeneration = node.data.kind === 'image.generate';
      const isImageSmartAnalysis = node.data.kind === 'analysis.image';
      const isVideoSmartAnalysis = node.data.kind === 'analysis.video';
      const isStoryboardPrompt = node.data.kind === 'analysis.storyboardPrompt';
      const isVideoReplication = node.data.kind === 'skill.videoReplication';
      const isSaveFile = node.data.kind === 'output.saveImage';
      const isTextResult = node.data.kind === 'output.textResult';
      const isVideoAnalysisResult = node.data.kind === 'output.videoAnalysisResult';
      const isImageResult = node.data.kind === 'output.imageResult';
      const isVideoResult = node.data.kind === 'output.videoResult';
      const textInput = normalizeTextInputConfig(node.data.config?.textInput);
      const videoInput = normalizeVideoInputConfig(node.data.config?.videoInput);
      const parameterInput = normalizeParameterInputConfig(node.data.config?.parameterInput);
      const imageGeneration = normalizeImageGenerationConfig(node.data.config?.imageGeneration, imageGenerationLabels.imageModels);
      const saveFile = normalizeSaveFileConfig(node.data.config?.saveFile);
      const videoAnalysisResult = node.data.config?.videoAnalysisResult;
      const imageSmartAnalysis = normalizeImageSmartAnalysisConfig(node.data.config?.imageSmartAnalysis, imageSmartAnalysisLabels.textModels);
      const videoSmartAnalysis = normalizeVideoSmartAnalysisConfig(node.data.config?.videoSmartAnalysis, videoSmartAnalysisLabels.textModels);
      const storyboardPrompt = normalizeStoryboardPromptConfig(node.data.config?.storyboardPrompt, storyboardPromptLabels.textModels);
      const videoReplication = normalizeVideoReplicationConfig(node.data.config?.videoReplication, videoReplicationLabels.textModels);
      const productInput = nodes.find(currentNode => currentNode.data.kind === 'input.product')?.data.config?.productInput;
      const incomingEdges = edges.filter(edge => edge.target === node.id);
      const connectedImageResults = isImageResult
        ? incomingEdges.flatMap(edge => {
            const sourceNode = nodes.find(currentNode => currentNode.id === edge.source);
            const targetNode = nodes.find(currentNode => currentNode.id === edge.target);
            const isConnectedImageGeneration = sourceNode?.data.kind === 'image.generate'
              && getWorkflowPortType(sourceNode, 'output', edge.sourceHandle) === 'image'
              && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'image';
            if (!isConnectedImageGeneration) return [];
            return imageResultsByNodeId[sourceNode.id] || imageResults;
          })
        : [];
      const connectedVideoResults = isVideoResult && incomingEdges.some(edge => {
        const sourceNode = nodes.find(currentNode => currentNode.id === edge.source);
        const targetNode = nodes.find(currentNode => currentNode.id === edge.target);
        return sourceNode?.data.kind === 'video.generate'
          && getWorkflowPortType(sourceNode, 'output', edge.sourceHandle) === 'video'
          && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'video';
      })
        ? videoResults
        : [];
      const textResultValue = (() => {
        if (!isTextResult && !isVideoAnalysisResult) return '';
        const sourceIds = edges
          .filter(edge => {
            if (edge.target !== node.id) return false;
            const sourceNode = nodes.find(currentNode => currentNode.id === edge.source);
            const targetNode = nodes.find(currentNode => currentNode.id === edge.target);
            return getWorkflowPortType(sourceNode, 'output', edge.sourceHandle) === 'text'
              && getWorkflowPortType(targetNode, 'input', edge.targetHandle) === 'text';
          })
          .map(edge => edge.source);
        return sourceIds
          .map(sourceId => {
            if (analysisResultsByNodeId[sourceId]) return analysisResultsByNodeId[sourceId];
            const sourceNode = nodes.find(currentNode => currentNode.id === sourceId);
            if (sourceNode?.data.kind === 'output.videoAnalysisResult') {
              const savedText = sourceNode.data.config?.videoAnalysisResult?.editedText?.trim();
              if (savedText) return savedText;
              const upstreamIds = edges
                .filter(upstreamEdge => upstreamEdge.target === sourceNode.id)
                .map(upstreamEdge => upstreamEdge.source);
              return upstreamIds.map(upstreamId => analysisResultsByNodeId[upstreamId] || '').filter(Boolean).join('\n\n');
            }
            if (sourceNode?.data.kind === 'prompt.text') {
              return renderTextInputPrompt(normalizeTextInputConfig(sourceNode.data.config?.textInput));
            }
            if (sourceNode?.data.kind === 'prompt.parameter') {
              const sourceParameterInput = normalizeParameterInputConfig(sourceNode.data.config?.parameterInput);
              return sourceParameterInput.sourceMode === 'text' ? sourceParameterInput.textValue?.trim() || '' : '';
            }
            return '';
          })
          .filter(Boolean)
          .join('\n\n');
      })();
      const labels = imageInputKind ? getImageInputLabels(imageInputKind) : imageInputLabels.product;
      const slot = imageInputKind ? getImageInputSlot(imageInputKind) : 'productInput';
      const imageInput = node.data.config?.[slot];
      const imageCount = imageInput?.imagePaths?.length || 0;
      const modeLabel = imageInput?.sourceMode === 'folder'
        ? labels.folderMode
        : labels.imageMode;
      const metaLabel = imageInput?.sourceMode === 'folder'
        ? (imageInput?.folderPath
            ? labels.folderSelectedSummary
              .replace('{styles}', String(imageInput.styleCount || 0))
              .replace('{images}', String(imageInput.imageCount || 0))
            : labels.noFolder)
        : (imageCount > 0
            ? labels.imageSelectedSummary
              .replace('{selected}', String(imageCount))
              .replace('{count}', String(imageInput?.maxImagesPerStyle || 5))
            : labels.noImages);
      const nodeModeLabel = (() => {
        if (isImageInput) return modeLabel;
        if (isTextInput) return textInputLabels.prompt;
        if (isVideoInput) return videoInput.sourceMode === 'file' ? videoInputLabels.fileMode : videoInputLabels.douyinMode;
        if (isParameterInput) return parameterInput.sourceMode === 'folder' ? parameterInputLabels.folderMode : parameterInputLabels.textMode;
        if (isImageGeneration) return imageGeneration.resolution;
        if (isImageSmartAnalysis) return imageSmartAnalysisLabels.textModel;
        if (isVideoSmartAnalysis) return videoSmartAnalysisLabels.textModel;
        if (isStoryboardPrompt) return storyboardPromptLabels.textModel;
        if (isTextResult) return textResultLabels.result;
        if (isVideoAnalysisResult) return videoAnalysisResultLabels.result;
        if (isImageResult) return imageResultLabels.result;
        if (isVideoResult) return videoResultLabels.result;
        if (isSaveFile) return saveFileLabels.savePath;
        return undefined;
      })();
      const nodeInputMetaLabel = (() => {
        if (isImageInput) return metaLabel;
        if (isTextInput) {
          return createTextInputSummary(textInput, {
            emptySummary: textInputLabels.emptySummary,
            filledSummary: textInputLabels.filledSummary,
            whiteBackgroundSummary: textInputLabels.whiteBackgroundSummary,
            clothingTryOnSummary: textInputLabels.clothingTryOnSummary,
          });
        }
        if (isVideoInput) {
          return createVideoInputSummary(videoInput, {
            douyinSummary: videoInputLabels.douyinSummary,
            fileSummary: videoInputLabels.fileSummary,
            emptySummary: videoInputLabels.emptySummary,
          });
        }
        if (isParameterInput) {
          if (parameterInput.sourceMode === 'folder') {
            return parameterInput.folderPath
              ? parameterInputLabels.folderSelectedSummary.replace('{count}', String(parameterInput.txtFileCount || 0))
              : parameterInputLabels.noFolder;
          }
          const charCount = (parameterInput.textValue || '').trim().length;
          return charCount > 0
            ? parameterInputLabels.textFilledSummary.replace('{count}', String(charCount))
            : parameterInputLabels.textSummary;
        }
        if (isImageGeneration) {
          return imageGenerationLabels.summary
            .replace('{model}', imageGeneration.imageModel || '-')
            .replace('{ratio}', imageGeneration.aspectRatio)
            .replace('{resolution}', imageGeneration.resolution)
            .replace('{count}', String(imageGeneration.outputCount));
        }
        if (isSaveFile) {
          if (!saveFile.outputDir) return saveFileLabels.emptySummary;
          return productInput?.sourceMode === 'folder'
            ? saveFileLabels.styleFolderStrategy
            : saveFileLabels.currentFolderStrategy;
        }
        if (isImageSmartAnalysis) {
          const result = analysisResultsByNodeId[node.id];
          if (result) return imageSmartAnalysisLabels.resultReadySummary.replace('{count}', String(result.length));
          return createImageSmartAnalysisSummary(imageSmartAnalysis, {
            emptySummary: imageSmartAnalysisLabels.emptySummary,
            filledSummary: imageSmartAnalysisLabels.filledSummary,
          });
        }
        if (isVideoSmartAnalysis) {
          const result = analysisResultsByNodeId[node.id];
          if (result) return videoSmartAnalysisLabels.resultReadySummary.replace('{count}', String(result.length));
          return createVideoSmartAnalysisSummary(videoSmartAnalysis, {
            emptySummary: videoSmartAnalysisLabels.emptySummary,
            filledSummary: videoSmartAnalysisLabels.filledSummary,
          });
        }
        if (isStoryboardPrompt) {
          const result = analysisResultsByNodeId[node.id];
          if (result) return storyboardPromptLabels.resultReadySummary.replace('{count}', String(result.length));
          return createStoryboardPromptSummary(storyboardPrompt, {
            emptySummary: storyboardPromptLabels.emptySummary,
            filledSummary: storyboardPromptLabels.filledSummary,
          });
        }
        if (isVideoReplication) {
          const result = analysisResultsByNodeId[node.id];
          if (result) return videoReplicationLabels.resultReadySummary.replace('{count}', String(result.length));
          return createVideoReplicationSummary(videoReplication, {
            emptySummary: videoReplicationLabels.emptySummary,
            filledSummary: videoReplicationLabels.filledSummary,
          });
        }
        if (isTextResult) {
          return textResultValue
            ? textResultLabels.filledSummary.replace('{count}', String(textResultValue.length))
            : textResultLabels.emptySummary;
        }
        if (isVideoAnalysisResult) {
          const outputText = videoAnalysisResult?.editedText?.trim() || textResultValue;
          return outputText
            ? videoAnalysisResultLabels.filledSummary.replace('{count}', String(outputText.length))
            : videoAnalysisResultLabels.emptySummary;
        }
        if (isImageResult) {
          return connectedImageResults.length > 0
            ? imageResultLabels.filledSummary.replace('{count}', String(connectedImageResults.length))
            : imageResultLabels.emptySummary;
        }
        if (isVideoResult) {
          return connectedVideoResults.length > 0
            ? videoResultLabels.filledSummary.replace('{count}', String(connectedVideoResults.length))
            : videoResultLabels.emptySummary;
        }
        return undefined;
      })();
      return {
        ...node,
        data: {
          ...node.data,
          summary: isSaveFile
            ? createSaveFileSummary(saveFile, productInput, {
                emptySummary: saveFileLabels.emptySummary,
                imageModeSummary: saveFileLabels.imageModeSummary,
                folderModeSummary: saveFileLabels.folderModeSummary,
              })
            : node.data.summary,
          settingsLabel: isParameterInput ? parameterInputLabels.settings : labels.settings,
          nodeModeLabel,
          nodeInputMetaLabel,
          previewImageUrls: isImageInput && imageInput?.sourceMode !== 'folder'
            ? previewUrlsByNodeId[node.id]
            : undefined,
          previewImageIndexLabel: labels.imageIndexLabel,
          removeImageLabel: labels.removeImage,
          onRemovePreviewImage: isImageInput ? handleRemovePreviewImage : undefined,
          primaryActionLabel: isImageInput
            ? (imageInput?.sourceMode === 'folder' ? labels.chooseFolder : labels.chooseImages)
            : (isVideoInput && videoInput.sourceMode === 'file'
                ? videoInputLabels.chooseVideo
                : (isVideoInput
                  ? videoInputLabels.parseVideo
                  : (isParameterInput && parameterInput.sourceMode === 'folder'
                ? parameterInputLabels.chooseFolder
                : (isSaveFile ? saveFileLabels.chooseFolder : undefined)))),
          primaryActionBusyLabel: isSaveFile
            ? saveFileLabels.loading
            : (isVideoInput ? videoInputLabels.loading : (isParameterInput ? parameterInputLabels.loading : labels.loading)),
          primaryActionBusy: (isImageInput || isVideoInput || isParameterInput || isSaveFile) && busyActionNodeId === node.id,
          onPrimaryAction: isImageInput
            ? handleImageInputAction
            : (isVideoInput
                ? handleVideoInputAction
                : (isParameterInput && parameterInput.sourceMode === 'folder'
                ? handleParameterInputAction
                : (isSaveFile ? handleSaveFileAction : undefined))),
          onOpenSettings: (isImageInput || isParameterInput) ? setEditingNodeId : undefined,
          inlineTextValue: isParameterInput && parameterInput.sourceMode === 'text' ? parameterInput.textValue : undefined,
          inlineTextPlaceholder: isParameterInput && parameterInput.sourceMode === 'text' ? parameterInputLabels.textPlaceholder : undefined,
          onInlineTextChange: isParameterInput && parameterInput.sourceMode === 'text' ? handleParameterTextChange : undefined,
          textInputConfig: isTextInput ? textInput : undefined,
          textInputLabels: isTextInput ? {
            template: textInputLabels.template,
            manualTemplate: textInputLabels.manualTemplate,
            whiteBackgroundTemplate: textInputLabels.whiteBackgroundTemplate,
            clothingTryOnTemplate: textInputLabels.clothingTryOnTemplate,
            textPlaceholder: textInputLabels.textPlaceholder,
            productName: textInputLabels.productName,
            productNamePlaceholder: textInputLabels.productNamePlaceholder,
            extraRequirements: textInputLabels.extraRequirements,
            extraRequirementsPlaceholder: textInputLabels.extraRequirementsPlaceholder,
            backgroundMode: textInputLabels.backgroundMode,
            keepBackground: textInputLabels.keepBackground,
            autoBackground: textInputLabels.autoBackground,
            poseMode: textInputLabels.poseMode,
            keepPose: textInputLabels.keepPose,
            autoPose: textInputLabels.autoPose,
            customContent: textInputLabels.customContent,
            customContentPlaceholder: textInputLabels.customContentPlaceholder,
          } : undefined,
          onTextInputConfigChange: isTextInput ? handleTextInputChange : undefined,
          videoInputConfig: isVideoInput ? videoInput : undefined,
          videoInputLabels: isVideoInput ? {
            douyinMode: videoInputLabels.douyinMode,
            fileMode: videoInputLabels.fileMode,
            douyinUrl: videoInputLabels.douyinUrl,
            douyinUrlPlaceholder: videoInputLabels.douyinUrlPlaceholder,
            chooseVideo: videoInputLabels.chooseVideo,
            parseVideo: videoInputLabels.parseVideo,
            loading: videoInputLabels.loading,
            noVideo: videoInputLabels.noVideo,
            preview: videoInputLabels.preview,
            parseEmptyUrl: videoInputLabels.parseEmptyUrl,
            parseSuccess: videoInputLabels.parseSuccess,
            fileSuccess: videoInputLabels.fileSuccess,
            parseFailed: videoInputLabels.parseFailed,
          } : undefined,
          videoPreviewUrl: isVideoInput ? videoPreviewUrlsByNodeId[node.id] : undefined,
          videoStatusLabel: isVideoInput ? videoStatusByNodeId[node.id]?.message : undefined,
          videoStatusKind: isVideoInput ? videoStatusByNodeId[node.id]?.kind : undefined,
          onVideoInputChange: isVideoInput ? handleVideoInputChange : undefined,
          imageGenerationControlConfig: isImageGeneration ? imageGeneration : undefined,
          imageGenerationModelOptions: isImageGeneration ? parseWorkflowImageModels(imageGenerationLabels.imageModels) : undefined,
          imageGenerationAspectRatioOptions: isImageGeneration ? getSupportedAspectRatios(imageGeneration.imageModel) : undefined,
          imageGenerationResolutionOptions: isImageGeneration ? IMAGE_RESOLUTIONS : undefined,
          imageGenerationControlLabels: isImageGeneration ? {
            imageModel: imageGenerationLabels.imageModel,
            aspectRatio: imageGenerationLabels.aspectRatio,
            resolution: imageGenerationLabels.resolution,
            outputCount: imageGenerationLabels.outputCount,
            quality: imageGenerationLabels.quality,
            outputFormat: imageGenerationLabels.outputFormat,
            qualities: imageGenerationLabels.qualities,
            outputFormats: imageGenerationLabels.outputFormats,
          } : undefined,
          onImageGenerationControlChange: isImageGeneration ? handleImageGenerationControlChange : undefined,
          imageSmartAnalysisConfig: isImageSmartAnalysis ? {
            ...imageSmartAnalysis,
          } : undefined,
          imageSmartAnalysisTextModelOptions: isImageSmartAnalysis ? parseWorkflowTextModels(imageSmartAnalysisLabels.textModels) : undefined,
          imageSmartAnalysisLabels: isImageSmartAnalysis ? {
            textModel: imageSmartAnalysisLabels.textModel,
            instruction: imageSmartAnalysisLabels.instruction,
            instructionPlaceholder: imageSmartAnalysisLabels.instructionPlaceholder,
          } : undefined,
          onImageSmartAnalysisChange: isImageSmartAnalysis ? handleImageSmartAnalysisChange : undefined,
          videoSmartAnalysisConfig: isVideoSmartAnalysis ? {
            ...videoSmartAnalysis,
          } : undefined,
          videoSmartAnalysisTextModelOptions: isVideoSmartAnalysis ? parseWorkflowTextModels(videoSmartAnalysisLabels.textModels) : undefined,
          videoSmartAnalysisLabels: isVideoSmartAnalysis ? {
            template: videoSmartAnalysisLabels.template,
            manualTemplate: videoSmartAnalysisLabels.manualTemplate,
            videoBreakdownTemplate: videoSmartAnalysisLabels.videoBreakdownTemplate,
            videoSceneBreakdownTemplate: videoSmartAnalysisLabels.videoSceneBreakdownTemplate,
            videoFrameBreakdownTemplate: videoSmartAnalysisLabels.videoFrameBreakdownTemplate,
            textModel: videoSmartAnalysisLabels.textModel,
            instruction: videoSmartAnalysisLabels.instruction,
            instructionPlaceholder: videoSmartAnalysisLabels.instructionPlaceholder,
            analysisMode: videoSmartAnalysisLabels.analysisMode,
            sceneMode: videoSmartAnalysisLabels.sceneMode,
            frameMode: videoSmartAnalysisLabels.frameMode,
            customMode: videoSmartAnalysisLabels.customMode,
            frameInterval: videoSmartAnalysisLabels.frameInterval,
            detailLevel: videoSmartAnalysisLabels.detailLevel,
            conciseDetail: videoSmartAnalysisLabels.conciseDetail,
            standardDetail: videoSmartAnalysisLabels.standardDetail,
            fullDetail: videoSmartAnalysisLabels.fullDetail,
            dimensions: videoSmartAnalysisLabels.dimensions,
            dimensionLabels: videoSmartAnalysisLabels.dimensionLabels,
            customRequirement: videoSmartAnalysisLabels.customRequirement,
            customRequirementPlaceholder: videoSmartAnalysisLabels.customRequirementPlaceholder,
            customDimensions: videoSmartAnalysisLabels.customDimensions,
            customDimensionKey: videoSmartAnalysisLabels.customDimensionKey,
            customDimensionLabel: videoSmartAnalysisLabels.customDimensionLabel,
            customDimensionDescription: videoSmartAnalysisLabels.customDimensionDescription,
            addCustomDimension: videoSmartAnalysisLabels.addCustomDimension,
            removeCustomDimension: videoSmartAnalysisLabels.removeCustomDimension,
            emptyCustomDimensions: videoSmartAnalysisLabels.emptyCustomDimensions,
          } : undefined,
          onVideoSmartAnalysisChange: isVideoSmartAnalysis ? handleVideoSmartAnalysisChange : undefined,
          storyboardPromptConfig: isStoryboardPrompt ? {
            ...storyboardPrompt,
          } : undefined,
          storyboardPromptTextModelOptions: isStoryboardPrompt ? parseWorkflowTextModels(storyboardPromptLabels.textModels) : undefined,
          storyboardPromptLabels: isStoryboardPrompt ? {
            textModel: storyboardPromptLabels.textModel,
            durationSeconds: storyboardPromptLabels.durationSeconds,
            durationSecondsPlaceholder: storyboardPromptLabels.durationSecondsPlaceholder,
            speechMode: storyboardPromptLabels.speechMode,
            narrationMode: storyboardPromptLabels.narrationMode,
            dialogueMode: storyboardPromptLabels.dialogueMode,
            customContent: storyboardPromptLabels.customContent,
            customContentPlaceholder: storyboardPromptLabels.customContentPlaceholder,
          } : undefined,
          onStoryboardPromptChange: isStoryboardPrompt ? handleStoryboardPromptChange : undefined,
          videoReplicationConfig: isVideoReplication ? {
            ...videoReplication,
          } : undefined,
          videoReplicationTextModelOptions: isVideoReplication ? parseWorkflowTextModels(videoReplicationLabels.textModels) : undefined,
          videoReplicationResultValue: isVideoReplication ? analysisResultsByNodeId[node.id] : undefined,
          videoReplicationLabels: isVideoReplication ? {
            textModel: videoReplicationLabels.textModel,
            durationSeconds: videoReplicationLabels.durationSeconds,
            durationSecondsPlaceholder: videoReplicationLabels.durationSecondsPlaceholder,
            shotCount: videoReplicationLabels.shotCount,
            shotCountPlaceholder: videoReplicationLabels.shotCountPlaceholder,
            granularity: videoReplicationLabels.granularity,
            granularityScene: videoReplicationLabels.granularityScene,
            granularityShot: videoReplicationLabels.granularityShot,
            granularityFrame: videoReplicationLabels.granularityFrame,
            detailLevel: videoReplicationLabels.detailLevel,
            detailStandard: videoReplicationLabels.detailStandard,
            detailFull: videoReplicationLabels.detailFull,
            outputLanguage: videoReplicationLabels.outputLanguage,
            languageZh: videoReplicationLabels.languageZh,
            languageEn: videoReplicationLabels.languageEn,
            languageSource: videoReplicationLabels.languageSource,
            subtitleMode: videoReplicationLabels.subtitleMode,
            subtitleFull: videoReplicationLabels.subtitleFull,
            subtitleSummary: videoReplicationLabels.subtitleSummary,
            subtitleIgnore: videoReplicationLabels.subtitleIgnore,
            audioMode: videoReplicationLabels.audioMode,
            audioFull: videoReplicationLabels.audioFull,
            audioSpeech: videoReplicationLabels.audioSpeech,
            audioIgnore: videoReplicationLabels.audioIgnore,
            keepCharacterConsistency: videoReplicationLabels.keepCharacterConsistency,
            keepStyleConsistency: videoReplicationLabels.keepStyleConsistency,
            keepProductConsistency: videoReplicationLabels.keepProductConsistency,
            includeCameraMotion: videoReplicationLabels.includeCameraMotion,
            includeTransition: videoReplicationLabels.includeTransition,
            includeNegativePrompt: videoReplicationLabels.includeNegativePrompt,
            negativeConstraints: videoReplicationLabels.negativeConstraints,
            negativeConstraintsPlaceholder: videoReplicationLabels.negativeConstraintsPlaceholder,
            customContent: videoReplicationLabels.customContent,
            customContentPlaceholder: videoReplicationLabels.customContentPlaceholder,
            outputPreview: videoReplicationLabels.outputPreview,
            emptySummary: videoReplicationLabels.emptySummary,
            filledSummary: videoReplicationLabels.filledSummary,
            resultReadySummary: videoReplicationLabels.resultReadySummary,
          } : undefined,
          onVideoReplicationChange: isVideoReplication ? handleVideoReplicationChange : undefined,
          textResultValue: isTextResult ? textResultValue : undefined,
          textResultLabels: isTextResult ? {
            result: textResultLabels.result,
            placeholder: textResultLabels.placeholder,
          } : undefined,
          videoAnalysisResultValue: isVideoAnalysisResult ? (videoAnalysisResult?.editedText?.trim() || textResultValue) : undefined,
          videoAnalysisResultLabels: isVideoAnalysisResult ? {
            result: videoAnalysisResultLabels.result,
            placeholder: videoAnalysisResultLabels.placeholder,
            rawResult: videoAnalysisResultLabels.rawResult,
            parseFailed: videoAnalysisResultLabels.parseFailed,
            empty: videoAnalysisResultLabels.empty,
            edit: videoAnalysisResultLabels.edit,
            preview: videoAnalysisResultLabels.preview,
            save: videoAnalysisResultLabels.save,
            saved: videoAnalysisResultLabels.saved,
          } : undefined,
          onVideoAnalysisResultSave: isVideoAnalysisResult ? handleVideoAnalysisResultSave : undefined,
          imageResultItems: isImageResult ? connectedImageResults : undefined,
          imageResultLabels: isImageResult ? {
            result: imageResultLabels.result,
            placeholder: imageResultLabels.placeholder,
          } : undefined,
          videoResultItems: isVideoResult ? connectedVideoResults : undefined,
          videoResultLabels: isVideoResult ? {
            result: videoResultLabels.result,
            placeholder: videoResultLabels.placeholder,
          } : undefined,
        },
      };
    }),
    [
      nodes,
      busyActionNodeId,
      getImageInputLabels,
      handleImageInputAction,
      handleRemovePreviewImage,
      handleParameterInputAction,
      handleParameterTextChange,
      handleTextInputChange,
      handleVideoInputAction,
      handleVideoInputChange,
      handleImageGenerationControlChange,
      handleImageSmartAnalysisChange,
      handleVideoSmartAnalysisChange,
      handleStoryboardPromptChange,
      handleVideoAnalysisResultSave,
      imageGenerationLabels.aspectRatio,
      imageGenerationLabels.imageModels,
      imageGenerationLabels.imageModel,
      imageGenerationLabels.outputCount,
      imageGenerationLabels.outputFormat,
      imageGenerationLabels.outputFormats,
      imageGenerationLabels.quality,
      imageGenerationLabels.qualities,
      imageGenerationLabels.resolution,
      imageGenerationLabels.settings,
      imageGenerationLabels.summary,
      imageResultLabels.emptySummary,
      imageResultLabels.filledSummary,
      imageResultLabels.placeholder,
      imageResultLabels.result,
      imageResults,
      imageResultsByNodeId,
      imageSmartAnalysisLabels.emptySummary,
      imageSmartAnalysisLabels.filledSummary,
      imageSmartAnalysisLabels.instruction,
      imageSmartAnalysisLabels.instructionPlaceholder,
      imageSmartAnalysisLabels.resultReadySummary,
      imageSmartAnalysisLabels.textModel,
      imageSmartAnalysisLabels.textModels,
      imageInputLabels.product,
      parameterInputLabels.chooseFolder,
      parameterInputLabels.editText,
      parameterInputLabels.folderMode,
      parameterInputLabels.folderSelectedSummary,
      parameterInputLabels.loading,
      parameterInputLabels.noFolder,
      parameterInputLabels.settings,
      parameterInputLabels.textFilledSummary,
      parameterInputLabels.textMode,
      parameterInputLabels.textPlaceholder,
      parameterInputLabels.textSummary,
      previewUrlsByNodeId,
      saveFileLabels.chooseFolder,
      saveFileLabels.currentFolderStrategy,
      saveFileLabels.emptySummary,
      saveFileLabels.loading,
      saveFileLabels.savePath,
      saveFileLabels.styleFolderStrategy,
      textInputLabels.emptySummary,
      textInputLabels.filledSummary,
      textInputLabels.whiteBackgroundSummary,
      textInputLabels.clothingTryOnSummary,
      textInputLabels.prompt,
      textInputLabels.textPlaceholder,
      textInputLabels.template,
      textInputLabels.manualTemplate,
      textInputLabels.whiteBackgroundTemplate,
      textInputLabels.clothingTryOnTemplate,
      textInputLabels.productName,
      textInputLabels.productNamePlaceholder,
      textInputLabels.extraRequirements,
      textInputLabels.extraRequirementsPlaceholder,
      textInputLabels.backgroundMode,
      textInputLabels.keepBackground,
      textInputLabels.autoBackground,
      textInputLabels.poseMode,
      textInputLabels.keepPose,
      textInputLabels.autoPose,
      textInputLabels.customContent,
      textInputLabels.customContentPlaceholder,
      textResultLabels.emptySummary,
      textResultLabels.filledSummary,
      textResultLabels.placeholder,
      textResultLabels.result,
      videoAnalysisResultLabels.empty,
      videoAnalysisResultLabels.emptySummary,
      videoAnalysisResultLabels.edit,
      videoAnalysisResultLabels.filledSummary,
      videoAnalysisResultLabels.parseFailed,
      videoAnalysisResultLabels.placeholder,
      videoAnalysisResultLabels.rawResult,
      videoAnalysisResultLabels.preview,
      videoAnalysisResultLabels.result,
      videoAnalysisResultLabels.save,
      videoAnalysisResultLabels.saved,
      videoResultLabels.emptySummary,
      videoResultLabels.filledSummary,
      videoResultLabels.placeholder,
      videoResultLabels.result,
      videoResults,
      videoInputLabels.chooseVideo,
      videoInputLabels.douyinMode,
      videoInputLabels.douyinSummary,
      videoInputLabels.douyinUrl,
      videoInputLabels.douyinUrlPlaceholder,
      videoInputLabels.emptySummary,
      videoInputLabels.fileSuccess,
      videoInputLabels.fileMode,
      videoInputLabels.fileSummary,
      videoInputLabels.loading,
      videoInputLabels.noVideo,
      videoInputLabels.parseEmptyUrl,
      videoInputLabels.parseFailed,
      videoInputLabels.parseVideo,
      videoInputLabels.parseSuccess,
      videoInputLabels.preview,
      videoPreviewUrlsByNodeId,
      videoStatusByNodeId,
      videoSmartAnalysisLabels.emptySummary,
      videoSmartAnalysisLabels.filledSummary,
      videoSmartAnalysisLabels.addCustomDimension,
      videoSmartAnalysisLabels.analysisMode,
      videoSmartAnalysisLabels.conciseDetail,
      videoSmartAnalysisLabels.customDimensionDescription,
      videoSmartAnalysisLabels.customDimensionKey,
      videoSmartAnalysisLabels.customDimensionLabel,
      videoSmartAnalysisLabels.customDimensions,
      videoSmartAnalysisLabels.customMode,
      videoSmartAnalysisLabels.customRequirement,
      videoSmartAnalysisLabels.customRequirementPlaceholder,
      videoSmartAnalysisLabels.detailLevel,
      videoSmartAnalysisLabels.dimensionLabels,
      videoSmartAnalysisLabels.dimensions,
      videoSmartAnalysisLabels.emptyCustomDimensions,
      videoSmartAnalysisLabels.frameInterval,
      videoSmartAnalysisLabels.frameMode,
      videoSmartAnalysisLabels.fullDetail,
      videoSmartAnalysisLabels.instruction,
      videoSmartAnalysisLabels.instructionPlaceholder,
      videoSmartAnalysisLabels.manualTemplate,
      videoSmartAnalysisLabels.removeCustomDimension,
      videoSmartAnalysisLabels.resultReadySummary,
      videoSmartAnalysisLabels.sceneMode,
      videoSmartAnalysisLabels.standardDetail,
      videoSmartAnalysisLabels.template,
      videoSmartAnalysisLabels.textModel,
      videoSmartAnalysisLabels.textModels,
      videoSmartAnalysisLabels.videoBreakdownTemplate,
      videoSmartAnalysisLabels.videoFrameBreakdownTemplate,
      videoSmartAnalysisLabels.videoSceneBreakdownTemplate,
      storyboardPromptLabels.customContent,
      storyboardPromptLabels.customContentPlaceholder,
      storyboardPromptLabels.durationSeconds,
      storyboardPromptLabels.durationSecondsPlaceholder,
      storyboardPromptLabels.emptySummary,
      storyboardPromptLabels.filledSummary,
      storyboardPromptLabels.dialogueMode,
      storyboardPromptLabels.narrationMode,
      storyboardPromptLabels.resultReadySummary,
      storyboardPromptLabels.speechMode,
      storyboardPromptLabels.textModel,
      storyboardPromptLabels.textModels,
      analysisResultsByNodeId,
    ],
  );

  const editingImageInputNode = useMemo(
    () => nodes.find(node => node.id === editingNodeId && isImageInputKind(node.data.kind)) || null,
    [editingNodeId, nodes],
  );

  const editingParameterInputNode = useMemo(
    () => nodes.find(node => node.id === editingNodeId && node.data.kind === 'prompt.parameter') || null,
    [editingNodeId, nodes],
  );

  const updateImageInputConfig = useCallback((config: WorkflowImageInputConfig) => {
    if (!editingImageInputNode?.id || !isImageInputKind(editingImageInputNode.data.kind)) return;
    applyImageInputConfig(editingImageInputNode.id, editingImageInputNode.data.kind, config);
  }, [applyImageInputConfig, editingImageInputNode]);

  const editingImageInputConfig = editingImageInputNode && isImageInputKind(editingImageInputNode.data.kind)
    ? editingImageInputNode.data.config?.[getImageInputSlot(editingImageInputNode.data.kind)]
    : undefined;

  const editingImageInputLabels = editingImageInputNode && isImageInputKind(editingImageInputNode.data.kind)
    ? getImageInputLabels(editingImageInputNode.data.kind)
    : imageInputLabels.product;

  const updateParameterInputConfig = useCallback((config: WorkflowParameterInputConfig) => {
    if (!editingParameterInputNode?.id) return;
    applyParameterInputConfig(editingParameterInputNode.id, config);
  }, [applyParameterInputConfig, editingParameterInputNode?.id]);

  return (
    <div className="relative h-full w-full overflow-hidden rounded-ui-lg border-line border-border-line/10 bg-bg-base/40">
      <ReactFlow
        nodes={renderedNodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onReconnect={onReconnect}
        onInit={setFlowInstance}
        onDragOver={handleCanvasDragOver}
        onDrop={handleCanvasDrop}
        onPaneClick={() => {
          setEditingNodeId(null);
        }}
        defaultEdgeOptions={defaultEdgeOptions}
        isValidConnection={connection => canConnectWorkflowPorts(nodes, connection)}
        edgesReconnectable
        elementsSelectable
        nodesConnectable
        nodesFocusable
        edgesFocusable
        connectionMode={ConnectionMode.Loose}
        deleteKeyCode={['Backspace', 'Delete']}
        reconnectRadius={18}
        connectionRadius={20}
        fitView
        fitViewOptions={fitViewOptions}
        minZoom={0.25}
        maxZoom={1.6}
        colorMode="dark"
        proOptions={{ hideAttribution: true }}
      >
        <Background variant={BackgroundVariant.Dots} gap={28} size={1.1} color="rgba(255,255,255,0.16)" />
        <MiniMap
          pannable
          zoomable
          nodeStrokeWidth={3}
          className="!bg-bg-panel/80 !border-line !border-border-line/15 !rounded-ui-md !shadow-panel"
        />
        <Controls
          showInteractive={false}
          orientation="horizontal"
          className="!bg-bg-panel/80 !border-line !border-border-line/15 !rounded-ui-md !shadow-panel [&_button]:!bg-transparent [&_button]:!border-border-line/10 [&_button_svg]:!fill-text-main"
        >
          <ControlButton
            type="button"
            onClick={handleClearCanvas}
            disabled={nodes.length === 0 && edges.length === 0}
            title={canvasLabels.clear}
            aria-label={canvasLabels.clear}
            className="!w-auto !px-2.5 !text-[10px] !font-black !text-text-main/64 transition-all hover:!text-primary disabled:!cursor-not-allowed disabled:!text-text-main/24"
          >
            {canvasLabels.clear}
          </ControlButton>
        </Controls>
      </ReactFlow>
      {editingImageInputNode && (
        <ImageInputNodeSettings
          node={editingImageInputNode}
          config={editingImageInputConfig}
          labels={editingImageInputLabels}
          onChange={updateImageInputConfig}
          onClose={() => setEditingNodeId(null)}
        />
      )}
      {editingParameterInputNode && (
        <ParameterInputNodeSettings
          node={editingParameterInputNode}
          config={editingParameterInputNode.data.config?.parameterInput}
          labels={parameterInputLabels}
          onChange={updateParameterInputConfig}
          onClose={() => setEditingNodeId(null)}
        />
      )}
    </div>
  );
}
