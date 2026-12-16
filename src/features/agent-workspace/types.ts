export type AgentRuntimeState = 'stopped' | 'starting' | 'running' | 'error';

export interface AgentRuntimeStatus {
  state: AgentRuntimeState;
  projectPath?: string | null;
  model?: string | null;
  port?: number | null;
  error?: string | null;
  engineVersion: string;
}

export interface AgentStartRequest {
  projectPath: string;
  endpoint: string;
  apiKey: string;
  model: string;
  imageModel: string;
  videoModel: string;
  textModels: string[];
  imageModels: string[];
  videoModels: string[];
}

export interface AgentProjectInfo {
  projectPath: string;
  model: string;
  initialized: boolean;
}

export interface AgentEventEnvelope {
  projectPath: string;
  payload: Record<string, unknown>;
}

export interface AgentSessionSummary {
  id: string;
  model: string;
  messages: number;
  title?: string | null;
}

export interface AgentChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'thinking' | 'tool' | 'error';
  content: string;
  toolName?: string;
  toolCallId?: string;
  toolDone?: boolean;
  toolInput?: unknown;
}

export interface AgentSessionHistory {
  id: string;
  messages: Array<{
    role: AgentChatMessage['role'];
    content: string;
    toolName?: string | null;
    toolDone?: boolean | null;
    toolInput?: unknown;
  }>;
}

export interface AgentApprovalRequest {
  id: number;
  tool_name: string;
  input: unknown;
  summary?: string | null;
}

export interface AgentSkillSummary {
  name: string;
  enabled: boolean;
  content: string;
  path: string;
  source: 'builtin' | 'custom';
  editable: boolean;
  valid: boolean;
  error?: string | null;
}

export interface AgentKmsSummary {
  name: string;
  active: boolean;
  pages: string[];
}

export interface AgentPromptInfo {
  name: string;
  label: string;
  description: string;
  category: string;
  content: string;
  renderedContent: string;
  defaultContent: string;
  unresolvedVariables: string[];
  usesBuiltin: boolean;
  path: string;
}

export interface AgentPromptVariablesInfo {
  assistantName: string;
  userName: string;
  path: string;
}

export interface AgentStagedAttachment {
  name: string;
  relativePath: string;
  bytes: number;
}

export interface AgentMcpTestResult {
  ok: boolean;
  message: string;
}

export type AgentManagerSection = 'mcp' | 'skills' | 'kms' | 'prompt';
