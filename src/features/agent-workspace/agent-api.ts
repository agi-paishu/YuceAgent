import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  AgentEventEnvelope,
  AgentKmsSummary,
  AgentMcpTestResult,
  AgentProjectInfo,
  AgentPromptInfo,
  AgentPromptVariablesInfo,
  AgentRuntimeStatus,
  AgentSessionHistory,
  AgentSessionSummary,
  AgentSkillSummary,
  AgentStartRequest,
  AgentStagedAttachment,
} from './types';

const projectRequest = (projectPath: string) => ({ projectPath });

export const agentApi = {
  projects: {
    open: (projectPath: string, defaultModel: string) => invoke<AgentProjectInfo>('agent_project_open', {
      request: { projectPath, defaultModel },
    }),
  },
  models: {
    select: (projectPath: string, model: string) => invoke<AgentProjectInfo>('agent_project_select_model', {
      request: { projectPath, model },
    }),
  },
  runtime: {
    start: (request: AgentStartRequest) =>
      invoke<AgentRuntimeStatus>('agent_runtime_start', { request }),
    stop: () => invoke<AgentRuntimeStatus>('agent_runtime_stop'),
    restart: () => invoke<AgentRuntimeStatus>('agent_runtime_restart'),
    status: () => invoke<AgentRuntimeStatus>('agent_runtime_status'),
  },
  ipc: {
    send: (message: Record<string, unknown>) => invoke<void>('agent_ipc_send', { message }),
    subscribe: (handler: (event: AgentEventEnvelope) => void): Promise<UnlistenFn> =>
      listen<AgentEventEnvelope>('agent://event', event => handler(event.payload)),
  },
  attachments: {
    stage: (projectPath: string, name: string, dataBase64: string) => invoke<AgentStagedAttachment>('agent_stage_attachment', {
      request: { projectPath, name, dataBase64 },
    }),
  },
  sessions: {
    list: (projectPath: string) => invoke<AgentSessionSummary[]>('agent_sessions_list', {
      request: projectRequest(projectPath),
    }),
    read: (projectPath: string, id: string) => invoke<AgentSessionHistory>('agent_session_read', {
      request: { projectPath, id },
    }),
  },
  mcp: {
    get: (projectPath: string) => invoke<Record<string, unknown>>('agent_mcp_get', { request: projectRequest(projectPath) }),
    save: (projectPath: string, config: Record<string, unknown>) => invoke<Record<string, unknown>>('agent_mcp_save', {
      request: { projectPath, config },
    }),
    test: (projectPath: string, name: string, server: Record<string, unknown>) => invoke<AgentMcpTestResult>('agent_mcp_test', {
      request: { projectPath, name, server },
    }),
    setSecret: (projectPath: string, envName: string, value: string) => invoke<void>('agent_secret_set', {
      request: { projectPath, envName, value },
    }),
    removeSecret: (projectPath: string, envName: string) => invoke<void>('agent_secret_remove', {
      request: { projectPath, envName },
    }),
  },
  skills: {
    list: (projectPath: string) => invoke<AgentSkillSummary[]>('agent_skills_list', { request: projectRequest(projectPath) }),
    save: (projectPath: string, name: string, content: string, enabled: boolean) => invoke<AgentSkillSummary>('agent_skill_save', {
      request: { projectPath, name, content, enabled },
    }),
    remove: (projectPath: string, name: string) => invoke<void>('agent_skill_remove', {
      request: { projectPath, name },
    }),
    import: (projectPath: string, sourcePath: string, name?: string) => invoke<{ skills: AgentSkillSummary[] }>('agent_skill_import', {
      request: { projectPath, sourcePath, name: name || null },
    }),
  },
  kms: {
    list: (projectPath: string) => invoke<AgentKmsSummary[]>('agent_kms_list', { request: projectRequest(projectPath) }),
    read: (projectPath: string, knowledgeBase: string, page: string) => invoke<string>('agent_kms_read', {
      request: { projectPath, knowledgeBase, page },
    }),
    write: (projectPath: string, knowledgeBase: string, page: string, content: string, active: boolean) =>
      invoke<void>('agent_kms_write', { request: { projectPath, knowledgeBase, page, content, active } }),
    remove: (projectPath: string, knowledgeBase: string, page?: string) => invoke<void>('agent_kms_remove', {
      request: { projectPath, knowledgeBase, page: page || null },
    }),
    import: (projectPath: string, knowledgeBase: string, sourcePath: string, active: boolean) =>
      invoke<AgentKmsSummary>('agent_kms_import', { request: { projectPath, knowledgeBase, sourcePath, active } }),
  },
  prompts: {
    list: (projectPath: string) => invoke<AgentPromptInfo[]>('agent_prompts_list', { request: projectRequest(projectPath) }),
    save: (projectPath: string, name: string, content: string) => invoke<AgentPromptInfo>('agent_prompt_save', {
      request: { projectPath, name, content },
    }),
    reset: (projectPath: string, name: string) => invoke<AgentPromptInfo>('agent_prompt_reset', {
      request: { projectPath, name },
    }),
    variables: {
      get: (projectPath: string) => invoke<AgentPromptVariablesInfo>('agent_prompt_variables_get', {
        request: projectRequest(projectPath),
      }),
      save: (projectPath: string, assistantName: string, userName: string) =>
        invoke<AgentPromptVariablesInfo>('agent_prompt_variables_save', {
          request: { projectPath, assistantName, userName },
        }),
    },
  },
};

export const fileToBase64 = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = () => reject(reader.error || new Error('读取附件失败。'));
  reader.onload = () => {
    const value = String(reader.result || '');
    resolve(value.includes(',') ? value.slice(value.indexOf(',') + 1) : value);
  };
  reader.readAsDataURL(file);
});
