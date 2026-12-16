import type { Connection, Edge } from '@xyflow/react';
import type { WorkflowCanvasNode, WorkflowNodeKind, WorkflowPort, WorkflowPortDirection, WorkflowPortType } from './workflow-types';

export const WORKFLOW_PORT_COLORS: Record<WorkflowPortType, { stroke: string; fill: string; shadow: string; label: string }> = {
  text: {
    stroke: '#facc15',
    fill: '#2b2206',
    shadow: 'rgba(250, 204, 21, 0.55)',
    label: '文本',
  },
  image: {
    stroke: '#fb4566',
    fill: '#2b0710',
    shadow: 'rgba(251, 69, 102, 0.56)',
    label: '图片',
  },
  video: {
    stroke: '#38bdf8',
    fill: '#062235',
    shadow: 'rgba(56, 189, 248, 0.56)',
    label: '视频',
  },
};

export const buildWorkflowHandleId = (direction: WorkflowPortDirection, type: WorkflowPortType, id: string = type) => `${direction}:${type}:${id}`;

export const parseWorkflowHandleId = (handleId?: string | null): { direction: WorkflowPortDirection; type: WorkflowPortType; id: string } | null => {
  if (!handleId) return null;
  const [direction, type, id] = handleId.split(':');
  if ((direction !== 'input' && direction !== 'output') || (type !== 'text' && type !== 'image' && type !== 'video')) {
    return null;
  }
  return {
    direction: direction as WorkflowPortDirection,
    type: type as WorkflowPortType,
    id: id || type,
  };
};

const port = (
  direction: WorkflowPortDirection,
  type: WorkflowPortType,
  label: string,
  multiple = true,
  id: string = type,
): WorkflowPort => ({
  id,
  type,
  direction,
  label,
  multiple,
});

export const getWorkflowNodePorts = (kind: WorkflowNodeKind): WorkflowPort[] => {
  switch (kind) {
    case 'input.product':
    case 'input.reference':
      return [port('output', 'image', '图片')];
    case 'input.video':
      return [port('output', 'video', '视频')];
    case 'prompt.text':
    case 'prompt.parameter':
      return [port('output', 'text', '文本')];
    case 'analysis.image':
    case 'analysis.storyboardPrompt':
      return [
        port('input', 'text', '文本'),
        port('input', 'image', '图片'),
        port('output', 'text', '文本'),
      ];
    case 'analysis.video':
      return [
        port('input', 'text', '文本'),
        port('input', 'video', '视频'),
        port('output', 'text', '文本'),
      ];
    case 'skill.videoReplication':
      return [
        port('input', 'text', '文本'),
        port('input', 'video', '视频'),
        port('input', 'image', '产品/人物参考图'),
        port('output', 'text', '复刻包', true, 'replicationPackage'),
        port('output', 'text', '分镜图提示词', true, 'storyboardImagePrompts'),
        port('output', 'text', '视频生成提示词', true, 'videoGenerationPrompts'),
      ];
    case 'image.generate':
      return [
        port('input', 'text', '文本'),
        port('input', 'image', '图片'),
        port('output', 'image', '图片'),
      ];
    case 'video.generate':
      return [
        port('input', 'text', '文本'),
        port('input', 'image', '图片'),
        port('input', 'video', '视频'),
        port('output', 'video', '视频'),
      ];
    case 'output.textResult':
    case 'output.videoAnalysisResult':
      return [
        port('input', 'text', '文本'),
        port('output', 'text', '文本'),
      ];
    case 'output.imageResult':
      return [port('input', 'image', '图片')];
    case 'output.videoResult':
      return [port('input', 'video', '视频')];
    case 'output.saveImage':
      return [
        port('input', 'text', '文本'),
        port('input', 'image', '图片'),
        port('input', 'video', '视频'),
      ];
    default:
      return [];
  }
};

export const getWorkflowPortType = (node: WorkflowCanvasNode | undefined, direction: WorkflowPortDirection, handleId?: string | null) => {
  const parsed = parseWorkflowHandleId(handleId);
  if (parsed?.direction === direction) return parsed.type;
  const ports = node?.data.ports || (node ? getWorkflowNodePorts(node.data.kind) : []);
  const fallback = ports.find(portItem => portItem.direction === direction);
  return fallback?.type;
};

export const canConnectWorkflowPorts = (nodes: WorkflowCanvasNode[], connection: Connection | Edge) => {
  if (!connection.source || !connection.target || connection.source === connection.target) return false;
  const sourceNode = nodes.find(node => node.id === connection.source);
  const targetNode = nodes.find(node => node.id === connection.target);
  const sourceType = getWorkflowPortType(sourceNode, 'output', connection.sourceHandle);
  const targetType = getWorkflowPortType(targetNode, 'input', connection.targetHandle);
  return Boolean(sourceType && targetType && sourceType === targetType);
};

export const withWorkflowNodePorts = <T extends { data: { kind: WorkflowNodeKind; ports?: WorkflowPort[] } }>(node: T): T => ({
  ...node,
  data: {
    ...node.data,
    ports: node.data.ports || getWorkflowNodePorts(node.data.kind),
  },
});
