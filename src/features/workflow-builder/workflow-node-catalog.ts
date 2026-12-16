import type { I18nContextValue } from '../../i18n/i18n-context';
import { getDefaultImageGenerationConfig } from './nodes/image/image-generate/image-generate-utils';
import { normalizeTextInputConfig } from './nodes/input/text-input/text-input-utils';
import { normalizeSaveFileConfig } from './nodes/output/save-file/save-file-utils';
import { buildWorkflowHandleId, withWorkflowNodePorts } from './workflow-ports';
import type { WorkflowCatalogGroup, WorkflowCatalogNode, WorkflowCanvasNode } from './workflow-types';

const node = (
  kind: WorkflowCatalogNode['kind'],
  groupId: WorkflowCatalogNode['groupId'],
  label: string,
  description: string,
  accent: WorkflowCatalogNode['accent'] = 'primary',
): WorkflowCatalogNode => ({
  kind,
  groupId,
  label,
  description,
  accent,
});

type TFunction = I18nContextValue['t'];

export const buildWorkflowNodeGroups = (t: TFunction): WorkflowCatalogGroup[] => [
  {
    id: 'input',
    title: t('workflow.groups.input'),
    nodes: [
      node('input.product', 'input', t('workflow.palette.productUpload'), t('workflow.nodes.productUploadDesc'), 'primary'),
      node('input.reference', 'input', t('workflow.palette.referenceUpload'), t('workflow.catalog.referenceUploadDesc'), 'primary'),
      node('input.video', 'input', t('workflow.palette.videoInput'), t('workflow.catalog.videoInputDesc'), 'tertiary'),
      node('prompt.text', 'input', t('workflow.palette.textInput'), t('workflow.catalog.textInputDesc'), 'secondary'),
      node('prompt.parameter', 'input', t('workflow.palette.parameterInput'), t('workflow.catalog.parameterInputDesc'), 'secondary'),
    ],
  },
  {
    id: 'image',
    title: t('workflow.groups.image'),
    nodes: [
      node('image.generate', 'image', t('workflow.palette.imageGenerate'), t('workflow.nodes.imageGenerateDesc'), 'primary'),
    ],
  },
  {
    id: 'video',
    title: t('workflow.groups.video'),
    nodes: [],
  },
  {
    id: 'analysis',
    title: t('workflow.groups.analysis'),
    nodes: [
      node('analysis.image', 'analysis', t('workflow.palette.imageAnalysis'), t('workflow.catalog.imageAnalysisDesc'), 'tertiary'),
      node('analysis.video', 'analysis', t('workflow.palette.videoSmartAnalysis'), t('workflow.catalog.videoSmartAnalysisDesc'), 'tertiary'),
      node('analysis.storyboardPrompt', 'analysis', t('workflow.palette.storyboardPrompt'), t('workflow.catalog.storyboardPromptDesc'), 'tertiary'),
    ],
  },
  {
    id: 'skill',
    title: t('workflow.groups.skill'),
    nodes: [
      node('skill.videoReplication', 'skill', t('workflow.palette.videoReplication'), t('workflow.catalog.videoReplicationDesc'), 'tertiary'),
    ],
  },
  {
    id: 'output',
    title: t('workflow.groups.output'),
    nodes: [
      node('output.textResult', 'output', t('workflow.palette.textResult'), t('workflow.catalog.textResultDesc'), 'secondary'),
      node('output.videoAnalysisResult', 'output', t('workflow.palette.videoAnalysisResult'), t('workflow.catalog.videoAnalysisResultDesc'), 'tertiary'),
      node('output.imageResult', 'output', t('workflow.palette.imageResult'), t('workflow.catalog.imageResultDesc'), 'primary'),
      node('output.videoResult', 'output', t('workflow.palette.videoResult'), t('workflow.catalog.videoResultDesc'), 'tertiary'),
      node('output.saveImage', 'output', t('workflow.palette.saveFile'), t('workflow.nodes.saveFileDesc'), 'secondary'),
    ],
  },
];

export const buildInitialWorkflowNodes = (t: TFunction, imageModels?: string): WorkflowCanvasNode[] => {
  const product = node('input.product', 'input', t('workflow.palette.productUpload'), t('workflow.nodes.productUploadDesc'), 'primary');
  const reference = node('input.reference', 'input', t('workflow.palette.referenceUpload'), t('workflow.catalog.referenceUploadDesc'), 'primary');
  const text = node('prompt.text', 'input', t('workflow.palette.textInput'), t('workflow.catalog.textInputDesc'), 'secondary');
  const parameter = node('prompt.parameter', 'input', t('workflow.palette.parameterInput'), t('workflow.catalog.parameterInputDesc'), 'secondary');
  const image = node('image.generate', 'image', t('workflow.palette.imageGenerate'), t('workflow.nodes.imageGenerateDesc'), 'primary');
  const imageResult = node('output.imageResult', 'output', t('workflow.palette.imageResult'), t('workflow.catalog.imageResultDesc'), 'primary');
  const save = node('output.saveImage', 'output', t('workflow.palette.saveFile'), t('workflow.nodes.saveFileDesc'), 'secondary');

  return [
    withWorkflowNodePorts({
      id: 'input-product',
      type: 'workflowNode',
      position: { x: 80, y: 80 },
      data: {
        ...product,
        configured: false,
        summary: t('workflow.nodeStatus.notConfigured'),
        config: {
          productInput: {
            sourceMode: 'image',
            maxImagesPerStyle: 5,
          },
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'input-reference',
      type: 'workflowNode',
      position: { x: 80, y: 300 },
      data: {
        ...reference,
        configured: false,
        summary: t('workflow.nodeStatus.notConfigured'),
        config: {
          referenceInput: {
            sourceMode: 'image',
            maxImagesPerStyle: 5,
          },
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'input-parameter',
      type: 'workflowNode',
      position: { x: 80, y: 520 },
      data: {
        ...parameter,
        configured: false,
        summary: t('workflow.nodeStatus.notConfigured'),
        config: {
          parameterInput: {
            sourceMode: 'text',
            textValue: '',
            txtFilePaths: [],
          },
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'input-text',
      type: 'workflowNode',
      position: { x: 380, y: 20 },
      data: {
        ...text,
        configured: false,
        summary: t('workflow.textInputSettings.emptySummary'),
        config: {
          textInput: normalizeTextInputConfig(),
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'image-generate',
      type: 'workflowNode',
      position: { x: 680, y: 190 },
      data: {
        ...image,
        configured: true,
        summary: t('workflow.imageGenerateSettings.summary')
          .replace('{model}', getDefaultImageGenerationConfig(imageModels).imageModel || '-')
          .replace('{ratio}', getDefaultImageGenerationConfig(imageModels).aspectRatio)
          .replace('{resolution}', getDefaultImageGenerationConfig(imageModels).resolution)
          .replace('{count}', String(getDefaultImageGenerationConfig(imageModels).outputCount)),
        config: {
          imageGeneration: getDefaultImageGenerationConfig(imageModels),
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'output-save',
      type: 'workflowNode',
      position: { x: 980, y: 190 },
      data: {
        ...save,
        configured: false,
        summary: t('workflow.saveFileSettings.emptySummary'),
        config: {
          saveFile: normalizeSaveFileConfig(),
        },
      },
    }),
    withWorkflowNodePorts({
      id: 'output-image-result',
      type: 'workflowNode',
      position: { x: 980, y: 430 },
      data: {
        ...imageResult,
        configured: true,
        summary: t('workflow.imageResultSettings.emptySummary'),
        config: {
          imageResult: {},
        },
      },
    }),
  ];
};

export const initialWorkflowEdges = [
  { id: 'edge-input-image', source: 'input-product', sourceHandle: buildWorkflowHandleId('output', 'image'), target: 'image-generate', targetHandle: buildWorkflowHandleId('input', 'image') },
  { id: 'edge-reference-image', source: 'input-reference', sourceHandle: buildWorkflowHandleId('output', 'image'), target: 'image-generate', targetHandle: buildWorkflowHandleId('input', 'image') },
  { id: 'edge-parameter-image', source: 'input-parameter', sourceHandle: buildWorkflowHandleId('output', 'text'), target: 'image-generate', targetHandle: buildWorkflowHandleId('input', 'text') },
  { id: 'edge-text-image', source: 'input-text', sourceHandle: buildWorkflowHandleId('output', 'text'), target: 'image-generate', targetHandle: buildWorkflowHandleId('input', 'text') },
  { id: 'edge-image-save', source: 'image-generate', sourceHandle: buildWorkflowHandleId('output', 'image'), target: 'output-save', targetHandle: buildWorkflowHandleId('input', 'image') },
  { id: 'edge-image-result', source: 'image-generate', sourceHandle: buildWorkflowHandleId('output', 'image'), target: 'output-image-result', targetHandle: buildWorkflowHandleId('input', 'image') },
];
