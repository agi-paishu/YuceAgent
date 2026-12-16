import type { WorkflowCatalogNode } from './workflow-types';

export const WORKFLOW_NODE_DRAG_TYPE = 'application/x-guang-workflow-node';

export type WorkflowNodeDragPayload = WorkflowCatalogNode;

export const createWorkflowNodeDragPayload = (node: WorkflowCatalogNode) => JSON.stringify(node);

export const parseWorkflowNodeDragPayload = (value: string): WorkflowNodeDragPayload | null => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<WorkflowNodeDragPayload>;
    if (!parsed.kind || !parsed.label || !parsed.groupId || !parsed.description || !parsed.accent) return null;
    return parsed as WorkflowNodeDragPayload;
  } catch {
    return null;
  }
};
