import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import type { ApiConfig, LabelMode } from '../../types';
import { isTauri } from '../../hooks/usePlatform';
import { useI18n } from '../../i18n';
import { agentApi, fileToBase64 } from '../../features/agent-workspace/agent-api';
import AgentMentionPicker from '../../features/agent-workspace/AgentMentionPicker';
import AgentManagerModal from '../../features/agent-workspace/AgentManagerModal';
import {
  buildMentionCandidates,
  buildTurnResources,
  candidateToSelection,
  detectMentionQuery,
  filterMentionCandidates,
  removeMentionQuery,
  stripTurnResourceContext,
  type AgentMentionCandidate,
  type AgentMentionQuery,
  type AgentMentionSelection,
} from '../../features/agent-workspace/mentions';
import { displayAgentPath } from '../../features/agent-workspace/path-display';
import type {
  AgentApprovalRequest,
  AgentChatMessage,
  AgentManagerSection,
  AgentRuntimeStatus,
  AgentSessionSummary,
} from '../../features/agent-workspace/types';
import AgentMessageContent from './AgentMessageContent';

interface ChatPanelProps {
  apiConfig: ApiConfig;
  textModels: string[];
  defaultTextModel: string;
  imageModels: string[];
  defaultImageModel: string;
  videoModels: string[];
  defaultVideoModel: string;
  labelMode: LabelMode;
}

interface RuntimeModelCatalog {
  imageModel: string;
  videoModel: string;
  textModels: string[];
  imageModels: string[];
  videoModels: string[];
}

interface AgentProjectEntry {
  path: string;
  name: string;
}

const PROJECT_STORAGE_KEY = 'guanghe_agent_project_path';
const PROJECTS_STORAGE_KEY = 'guanghe_agent_projects';
const PROJECT_SESSION_CACHE_KEY = 'guanghe_agent_project_sessions';
const PROJECT_EXPANSION_STORAGE_KEY = 'guanghe_agent_expanded_projects';
const MAX_ATTACHMENTS = 8;
const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
const ATTACHMENT_MARKER = '\n\n<!-- guang-agent-attachments -->\n';

interface PendingNewSession {
  projectPath: string;
  previousSessionId: string;
  knownSessionIds: Set<string>;
  sessionId: string;
  firstMessageTitle: string;
  renameSent: boolean;
}

interface PendingSessionDelete {
  path: string;
  session: AgentSessionSummary;
}

interface PendingProjectDelete {
  path: string;
  name: string;
  active: boolean;
}

const getFocusableElements = (container: HTMLElement): HTMLElement[] => (
  Array.from(container.querySelectorAll<HTMLElement>([
    'a[href]',
    'button:not([disabled])',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(','))).filter(element => (
    !element.hasAttribute('hidden')
    && element.getAttribute('aria-hidden') !== 'true'
    && element.getClientRects().length > 0
  ))
);

const stoppedStatus = (): AgentRuntimeStatus => ({
  state: 'stopped',
  engineVersion: 'v0.97.0',
});

const createMessageId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const projectNameFromPath = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

const loadProjects = (): AgentProjectEntry[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECTS_STORAGE_KEY) || '[]') as AgentProjectEntry[];
    const projects = Array.isArray(parsed)
      ? parsed.filter(item => item && typeof item.path === 'string' && item.path.trim())
      : [];
    const previous = localStorage.getItem(PROJECT_STORAGE_KEY)?.trim();
    if (previous && !projects.some(item => item.path === previous)) {
      projects.unshift({ path: previous, name: projectNameFromPath(previous) });
    }
    return projects;
  } catch {
    return [];
  }
};

const loadProjectSessionCache = (): Record<string, AgentSessionSummary[]> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECT_SESSION_CACHE_KEY) || '{}') as Record<string, AgentSessionSummary[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const loadExpandedProjects = (): Set<string> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(PROJECT_EXPANSION_STORAGE_KEY) || '[]') as unknown;
    return new Set(Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []);
  } catch {
    return new Set();
  }
};

const normalizeModelError = (text: string, unsupportedToolMessage: string) => {
  if (/tool.?call|function.?call|tools? (?:are )?not supported|不支持.*工具/i.test(text)) {
    return `${unsupportedToolMessage}\n\n${text}`;
  }
  return text;
};

const safeStructuredText = (content: unknown, fallback = ''): string => {
  if (typeof content === 'string') return content;
  if (content == null) return fallback;
  if (content instanceof Error) return content.message || fallback;
  const seen = new WeakSet<object>();
  try {
    const serialized = JSON.stringify(content, (_key, value: unknown) => {
      if (typeof value === 'bigint') return value.toString();
      if (value && typeof value === 'object') {
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
      }
      return value;
    }, 2);
    return serialized ?? fallback;
  } catch {
    return fallback;
  }
};

const contentToText = (content: unknown): string => {
  if (!Array.isArray(content)) return safeStructuredText(content);

  const plainTextParts: string[] = [];
  for (const item of content) {
    if (typeof item === 'string') {
      plainTextParts.push(item);
      continue;
    }
    if (
      item
      && typeof item === 'object'
      && typeof (item as { text?: unknown }).text === 'string'
      && Object.keys(item).every(key => key === 'type' || key === 'text')
    ) {
      plainTextParts.push((item as { text: string }).text);
      continue;
    }
    return safeStructuredText(content);
  }
  return plainTextParts.join('\n');
};

const formatToolInput = (input: unknown) => {
  return safeStructuredText(input);
};

const displayUserText = (text: string) => stripTurnResourceContext(text).split(ATTACHMENT_MARKER, 1)[0];

// Assistant output can contain commands, paths, environment variables and
// migration diagnostics. Keep it byte-for-byte faithful so copied technical
// content and audit evidence are never changed by presentation code.
const displayAssistantText = (text: string): string => text;

const runtimeConfigSignature = (
  path: string,
  model: string,
  endpoint: string,
  apiKey: string,
  catalog: RuntimeModelCatalog,
) => {
  let keyFingerprint = 2166136261;
  for (let index = 0; index < apiKey.length; index += 1) {
    keyFingerprint = Math.imul(keyFingerprint ^ apiKey.charCodeAt(index), 16777619);
  }
  return JSON.stringify([
    path,
    model,
    endpoint,
    apiKey.length,
    keyFingerprint >>> 0,
    catalog.imageModel,
    catalog.videoModel,
    catalog.textModels,
    catalog.imageModels,
    catalog.videoModels,
  ]);
};

const sessionTitleFromMessage = (text: string) => {
  const visibleText = displayUserText(text).trim();
  const boundary = visibleText.search(/[。！？.!?\r\n]/);
  const firstSentence = (boundary > 0 ? visibleText.slice(0, boundary) : visibleText)
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(firstSentence).slice(0, 60).join('');
};

const isDefaultSessionTitle = (title: string | null | undefined, localizedUntitled: string) => {
  const normalized = (title || '').trim().toLocaleLowerCase();
  return new Set([
    '',
    localizedUntitled.trim().toLocaleLowerCase(),
    'untitled',
    'untitled chat',
    'new chat',
    'new session',
    '未命名',
    '未命名会话',
    '新会话',
    '新对话',
    '新建对话',
  ]).has(normalized);
};

export default function ChatPanel({
  apiConfig,
  textModels,
  defaultTextModel,
  imageModels,
  defaultImageModel,
  videoModels,
  defaultVideoModel,
  labelMode,
}: ChatPanelProps) {
  void labelMode;
  const { t } = useI18n();
  const [projectPath, setProjectPath] = useState(() => localStorage.getItem(PROJECT_STORAGE_KEY) || '');
  const [projects, setProjects] = useState<AgentProjectEntry[]>(loadProjects);
  const [sessionCache, setSessionCache] = useState<Record<string, AgentSessionSummary[]>>(loadProjectSessionCache);
  const [expandedProjects, setExpandedProjects] = useState<Set<string>>(loadExpandedProjects);
  const [selectedModel, setSelectedModel] = useState(defaultTextModel || textModels[0] || '');
  const [runtimeStatus, setRuntimeStatus] = useState<AgentRuntimeStatus>(stoppedStatus);
  const [sessions, setSessions] = useState<AgentSessionSummary[]>([]);
  const [activeSessionId, setActiveSessionId] = useState('');
  const [messages, setMessages] = useState<AgentChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const [mentionCandidates, setMentionCandidates] = useState<AgentMentionCandidate[]>([]);
  const [mentionQuery, setMentionQuery] = useState<AgentMentionQuery | null>(null);
  const [mentionSelections, setMentionSelections] = useState<AgentMentionSelection[]>([]);
  const [mentionActiveIndex, setMentionActiveIndex] = useState(0);
  const [mentionResourcesLoading, setMentionResourcesLoading] = useState(false);
  const [mentionResourcesError, setMentionResourcesError] = useState('');
  const [mentionResourcesVersion, setMentionResourcesVersion] = useState(0);
  const [isSending, setIsSending] = useState(false);
  const [runtimeError, setRuntimeError] = useState('');
  const [approvals, setApprovals] = useState<AgentApprovalRequest[]>([]);
  const [managerSection, setManagerSection] = useState<AgentManagerSection>('mcp');
  const [managerOpen, setManagerOpen] = useState(false);
  const [pendingProjectDelete, setPendingProjectDelete] = useState<PendingProjectDelete | null>(null);
  const [isDeletingProject, setIsDeletingProject] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<PendingSessionDelete | null>(null);
  const [isDeletingSession, setIsDeletingSession] = useState(false);
  const [isNewSessionPreparing, setIsNewSessionPreparing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const approvalDialogRef = useRef<HTMLDivElement | null>(null);
  const approvalDenyButtonRef = useRef<HTMLButtonElement | null>(null);
  const approvalPreviousFocusRef = useRef<HTMLElement | null>(null);
  const projectDeleteDialogRef = useRef<HTMLDivElement | null>(null);
  const projectDeleteCancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const projectDeletePreviousFocusRef = useRef<HTMLElement | null>(null);
  const deleteDialogRef = useRef<HTMLDivElement | null>(null);
  const deleteCancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const deletePreviousFocusRef = useRef<HTMLElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const projectPathRef = useRef(projectPath);
  const sessionsRef = useRef(sessions);
  const bootstrappedProjectRef = useRef('');
  const lastStartedConfigRef = useRef('');
  const pendingSessionIdRef = useRef('');
  const pendingNewSessionRef = useRef<PendingNewSession | null>(null);

  useEffect(() => { projectPathRef.current = projectPath; }, [projectPath]);
  useEffect(() => { sessionsRef.current = sessions; }, [sessions]);
  useEffect(() => { setApprovals([]); }, [projectPath]);
  useEffect(() => {
    if (runtimeStatus.state !== 'running') setApprovals([]);
  }, [runtimeStatus.state]);
  useEffect(() => { localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects)); }, [projects]);
  useEffect(() => { localStorage.setItem(PROJECT_SESSION_CACHE_KEY, JSON.stringify(sessionCache)); }, [sessionCache]);
  useEffect(() => {
    localStorage.setItem(PROJECT_EXPANSION_STORAGE_KEY, JSON.stringify([...expandedProjects]));
  }, [expandedProjects]);
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, isSending]);

  const fallbackModel = useMemo(() => (
    textModels.includes(defaultTextModel) ? defaultTextModel : textModels[0] || ''
  ), [defaultTextModel, textModels]);
  const runtimeModelCatalogJson = JSON.stringify({
    imageModel: imageModels.includes(defaultImageModel) ? defaultImageModel : imageModels[0] || '',
    videoModel: videoModels.includes(defaultVideoModel) ? defaultVideoModel : videoModels[0] || '',
    textModels,
    imageModels,
    videoModels,
  } satisfies RuntimeModelCatalog);
  const runtimeModelCatalog = useMemo<RuntimeModelCatalog>(
    () => JSON.parse(runtimeModelCatalogJson) as RuntimeModelCatalog,
    [runtimeModelCatalogJson],
  );

  const filteredMentionCandidates = useMemo(
    () => filterMentionCandidates(mentionCandidates, mentionQuery?.query || ''),
    [mentionCandidates, mentionQuery?.query],
  );

  useEffect(() => {
    setMentionActiveIndex(0);
  }, [mentionQuery?.query]);

  useEffect(() => {
    if (!projectPath || !isTauri() || managerOpen) {
      if (!projectPath) {
        setMentionCandidates([]);
        setMentionSelections([]);
        setMentionQuery(null);
        setMentionResourcesLoading(false);
        setMentionResourcesError('');
      }
      return;
    }

    let active = true;
    setMentionResourcesLoading(true);
    setMentionResourcesError('');
    void Promise.allSettled([
      agentApi.skills.list(projectPath),
      agentApi.kms.list(projectPath),
    ]).then(([skillsResult, kmsResult]) => {
      if (!active) return;
      const skills = skillsResult.status === 'fulfilled' ? skillsResult.value : [];
      const knowledgeBases = kmsResult.status === 'fulfilled' ? kmsResult.value : [];
      setMentionCandidates(buildMentionCandidates(skills, knowledgeBases));

      const errors = [skillsResult, kmsResult]
        .filter((result): result is PromiseRejectedResult => result.status === 'rejected')
        .map(result => errorText(result.reason));
      setMentionResourcesError(errors.join('\n'));
    }).finally(() => {
      if (active) setMentionResourcesLoading(false);
    });

    return () => { active = false; };
  }, [managerOpen, mentionResourcesVersion, projectPath]);

  const appendMessage = useCallback((message: AgentChatMessage) => {
    setMessages(previous => [...previous, message]);
  }, []);

  const loadOfflineSessions = useCallback(async (path: string) => {
    if (!path || !isTauri()) return [] as AgentSessionSummary[];
    const nextSessions = await agentApi.sessions.list(path);
    setSessionCache(previous => ({ ...previous, [path]: nextSessions }));
    if (path === projectPathRef.current) {
      sessionsRef.current = nextSessions;
      setSessions(nextSessions);
    }
    return nextSessions;
  }, []);

  const applyOfflineHistory = useCallback((history: Awaited<ReturnType<typeof agentApi.sessions.read>>) => {
    setMessages(history.messages.map((message, index) => ({
      id: createMessageId(`${message.role}-${index}`),
      role: message.role,
      content: message.role === 'user' ? displayUserText(message.content) : message.content,
      toolName: message.toolName || undefined,
      toolDone: message.toolDone || undefined,
      toolInput: message.toolInput,
    })));
  }, []);

  const resolvePendingNewSessionId = useCallback((candidateId: string, nextSessions: AgentSessionSummary[]) => {
    const pending = pendingNewSessionRef.current;
    if (!pending || pending.projectPath !== projectPathRef.current) return '';

    const localizedUntitled = t('agentChat.sessions.untitled');
    const markReadyWhenConfirmed = (id: string) => {
      const summary = nextSessions.find(session => session.id === id);
      if (summary?.messages === 0 && isDefaultSessionTitle(summary.title, localizedUntitled)) {
        setIsNewSessionPreparing(false);
      }
    };
    if (pending.sessionId) {
      markReadyWhenConfirmed(pending.sessionId);
      return pending.sessionId;
    }

    const isSafeCandidate = (id: string, requireSummary: boolean) => {
      if (!id || id === pending.previousSessionId || pending.knownSessionIds.has(id)) return false;
      const summary = nextSessions.find(session => session.id === id);
      if (!summary) return !requireSummary;
      return summary.messages === 0 && isDefaultSessionTitle(summary.title, localizedUntitled);
    };

    let resolvedId = isSafeCandidate(candidateId, false) ? candidateId : '';
    if (!resolvedId) {
      const newEmptySessions = nextSessions.filter(session => (
        isSafeCandidate(session.id, true)
      ));
      if (newEmptySessions.length === 1) resolvedId = newEmptySessions[0].id;
    }
    if (!resolvedId) return '';

    pending.sessionId = resolvedId;
    setActiveSessionId(resolvedId);
    markReadyWhenConfirmed(resolvedId);
    return resolvedId;
  }, [t]);

  const attemptAutoRenameNewSession = useCallback(async (
    nextSessions: AgentSessionSummary[],
    candidateId = '',
  ) => {
    const pending = pendingNewSessionRef.current;
    if (!pending || pending.projectPath !== projectPathRef.current) return false;
    const sessionId = resolvePendingNewSessionId(candidateId, nextSessions);
    if (!sessionId || !pending.firstMessageTitle || pending.renameSent) return false;

    const session = nextSessions.find(item => item.id === sessionId);
    if (!session) return false;
    if (!isDefaultSessionTitle(session.title, t('agentChat.sessions.untitled'))) {
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
      return false;
    }

    pending.renameSent = true;
    try {
      await agentApi.ipc.send({
        type: 'session_rename',
        id: sessionId,
        title: pending.firstMessageTitle,
      });
      if (pendingNewSessionRef.current === pending) {
        pendingNewSessionRef.current = null;
        setIsNewSessionPreparing(false);
      }
      void agentApi.ipc.send({ type: 'sessions_request' });
      return true;
    } catch (error) {
      pending.renameSent = false;
      setRuntimeError(errorText(error));
      return false;
    }
  }, [resolvePendingNewSessionId, t]);

  useEffect(() => {
    if (!isTauri()) return;
    let active = true;
    let unlisten: (() => void) | undefined;
    void agentApi.ipc.subscribe(envelope => {
      if (envelope.projectPath && projectPathRef.current && envelope.projectPath !== projectPathRef.current) return;
      const payload = envelope.payload;
      const type = String(payload.type || '');
      if (type === 'runtime_status') {
        const status = payload.status as AgentRuntimeStatus;
        setRuntimeStatus(status);
        if (status.error) setRuntimeError(status.error);
        return;
      }
      if (type === 'initial_state' || type === 'sessions_list') {
        const nextSessions = Array.isArray(payload.sessions)
          ? payload.sessions as unknown as AgentSessionSummary[]
          : sessionsRef.current;
        if (Array.isArray(payload.sessions)) {
          sessionsRef.current = nextSessions;
          setSessions(nextSessions);
          const activeProject = projectPathRef.current;
          if (activeProject) setSessionCache(previous => ({ ...previous, [activeProject]: nextSessions }));
          if (pendingSessionIdRef.current) {
            const id = pendingSessionIdRef.current;
            pendingSessionIdRef.current = '';
            void agentApi.ipc.send({ type: 'session_load', id });
          }
        }
        const currentId = typeof payload.current_id === 'string' ? payload.current_id : '';
        const resolvedNewSessionId = resolvePendingNewSessionId(currentId, nextSessions);
        if (resolvedNewSessionId) {
          setActiveSessionId(resolvedNewSessionId);
        } else if (!pendingNewSessionRef.current && currentId) {
          setActiveSessionId(currentId);
        }
        void attemptAutoRenameNewSession(nextSessions, currentId);
        return;
      }
      if (type === 'new_session_ack') {
        setMessages([]);
        const acknowledgedId = typeof payload.id === 'string'
          ? payload.id
          : typeof payload.current_id === 'string' ? payload.current_id : '';
        const resolvedNewSessionId = resolvePendingNewSessionId(acknowledgedId, sessionsRef.current);
        if (resolvedNewSessionId) setActiveSessionId(resolvedNewSessionId);
        void attemptAutoRenameNewSession(sessionsRef.current, acknowledgedId);
        void agentApi.ipc.send({ type: 'sessions_request' });
        return;
      }
      if (type === 'chat_history_replaced') {
        const restored: AgentChatMessage[] = [];
        if (Array.isArray(payload.messages)) {
          for (const raw of payload.messages as Array<Record<string, unknown>>) {
            const role = raw.role === 'user' ? 'user' : raw.role === 'tool' ? 'tool' : 'assistant';
            restored.push({
              id: createMessageId(role),
              role,
              content: role === 'user' ? displayUserText(contentToText(raw.content)) : contentToText(raw.content),
              toolName: role === 'tool' ? contentToText(raw.content) : undefined,
              toolDone: role === 'tool' ? true : undefined,
            });
          }
        }
        setMessages(restored);
        setIsSending(false);
        return;
      }
      if (type === 'chat_user_message') {
        appendMessage({ id: createMessageId('user'), role: 'user', content: displayUserText(String(payload.text || '')) });
        return;
      }
      if (type === 'chat_text_delta') {
        const delta = String(payload.text || '');
        if (!delta) return;
        setMessages(previous => {
          const last = previous[previous.length - 1];
          if (last?.role === 'assistant') {
            return [...previous.slice(0, -1), { ...last, content: last.content + delta }];
          }
          return [...previous, { id: createMessageId('assistant'), role: 'assistant', content: delta }];
        });
        return;
      }
      if (type === 'chat_thinking_delta') {
        const delta = String(payload.text || '');
        setMessages(previous => {
          const last = previous[previous.length - 1];
          if (last?.role === 'thinking') return [...previous.slice(0, -1), { ...last, content: last.content + delta }];
          return [...previous, { id: createMessageId('thinking'), role: 'thinking', content: delta }];
        });
        return;
      }
      if (type === 'chat_tool_call') {
        const toolName = String(payload.name || payload.tool_name || 'Tool');
        const toolCallId = String(payload.id || payload.call_id || createMessageId('tool'));
        appendMessage({
          id: toolCallId,
          role: 'tool',
          content: String(payload.summary || t('agentChat.messages.callingTool', { tool: toolName })),
          toolName,
          toolCallId,
          toolInput: payload.input,
          toolDone: false,
        });
        return;
      }
      if (type === 'chat_tool_result') {
        const toolName = String(payload.name || payload.tool_name || 'Tool');
        const toolCallId = payload.id ?? payload.call_id;
        const hasOutput = Object.prototype.hasOwnProperty.call(payload, 'output') && payload.output != null;
        const completedOutput = hasOutput
          ? safeStructuredText(payload.output, t('agentChat.messages.toolComplete'))
          : t('agentChat.messages.toolComplete');
        setMessages(previous => {
          const pending = [...previous].map((item, itemIndex) => ({ item, itemIndex })).reverse()
            .filter(entry => entry.item.role === 'tool' && !entry.item.toolDone);
          const exact = toolCallId == null
            ? undefined
            : pending.find(entry => entry.item.toolCallId === String(toolCallId));
          const index = (exact
            || pending.find(entry => !entry.item.toolName || entry.item.toolName === toolName)
            || pending[0])?.itemIndex;
          if (index == null) return [...previous, { id: createMessageId('tool'), role: 'tool', toolName, toolDone: true, content: completedOutput }];
          return previous.map((item, itemIndex) => itemIndex === index
            ? { ...item, toolDone: true, content: hasOutput ? completedOutput : item.content }
            : item);
        });
        return;
      }
      if (type === 'approval_request' && typeof payload.id === 'number') {
        setApprovals(previous => previous.some(item => item.id === payload.id) ? previous : [...previous, payload as unknown as AgentApprovalRequest]);
        return;
      }
      if (type === 'chat_error') {
        appendMessage({ id: createMessageId('error'), role: 'error', content: normalizeModelError(String(payload.text || t('agentChat.errors.requestFailed')), t('agentChat.errors.toolUnsupported')) });
        setIsSending(false);
        return;
      }
      if (type === 'chat_done') {
        setIsSending(false);
        void agentApi.ipc.send({ type: 'sessions_request' });
        return;
      }
      if (type === 'slash_output' && typeof payload.text === 'string') {
        appendMessage({ id: createMessageId('assistant'), role: 'assistant', content: payload.text });
      }
    }).then(value => {
      if (!active) {
        value();
        return;
      }
      unlisten = value;
    });
    return () => {
      active = false;
      unlisten?.();
    };
  }, [appendMessage, attemptAutoRenameNewSession, resolvePendingNewSessionId, t]);

  const startRuntime = useCallback(async (path = projectPath, model = selectedModel) => {
    if (!path || !model || !isTauri()) return;
    if (!apiConfig.endpoint.trim() || !apiConfig.apiKey.trim()) {
      setRuntimeError(t('agentChat.errors.missingApiConfig'));
      return;
    }
    const configSignature = runtimeConfigSignature(path, model, apiConfig.endpoint, apiConfig.apiKey, runtimeModelCatalog);
    lastStartedConfigRef.current = configSignature;
    try {
      setRuntimeError('');
      const status = await agentApi.runtime.start({
        projectPath: path,
        endpoint: apiConfig.endpoint,
        apiKey: apiConfig.apiKey,
        model,
        imageModel: runtimeModelCatalog.imageModel,
        videoModel: runtimeModelCatalog.videoModel,
        textModels: runtimeModelCatalog.textModels,
        imageModels: runtimeModelCatalog.imageModels,
        videoModels: runtimeModelCatalog.videoModels,
      });
      setRuntimeStatus(status);
    } catch (error) {
      setRuntimeStatus(previous => ({ ...previous, state: 'error', error: error instanceof Error ? error.message : String(error) }));
      setRuntimeError(error instanceof Error ? error.message : String(error));
    }
  }, [apiConfig.apiKey, apiConfig.endpoint, projectPath, runtimeModelCatalog, selectedModel, t]);

  useEffect(() => {
    if (!projectPath || !selectedModel || runtimeStatus.state !== 'running' || !isTauri()) return;
    const configSignature = runtimeConfigSignature(projectPath, selectedModel, apiConfig.endpoint, apiConfig.apiKey, runtimeModelCatalog);
    if (lastStartedConfigRef.current === configSignature) return;
    const timeout = window.setTimeout(() => void startRuntime(projectPath, selectedModel), 300);
    return () => window.clearTimeout(timeout);
  }, [apiConfig.apiKey, apiConfig.endpoint, projectPath, runtimeModelCatalog, runtimeStatus.state, selectedModel, startRuntime]);

  const openProject = useCallback(async (path: string) => {
    if (!path || !isTauri()) return false;
    if (path === projectPathRef.current && runtimeStatus.state === 'running') return true;
    if (
      projectPathRef.current
      && path !== projectPathRef.current
      && isSending
      && !window.confirm(t('agentChat.confirm.switchProject'))
    ) return false;
    try {
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
      const project = await agentApi.projects.open(path, fallbackModel);
      const resolvedModel = textModels.includes(project.model) ? project.model : fallbackModel;
      if (!resolvedModel) throw new Error(t('agentChat.errors.noModels'));
      if (project.model !== resolvedModel) await agentApi.models.select(project.projectPath, resolvedModel);
      localStorage.setItem(PROJECT_STORAGE_KEY, project.projectPath);
      setProjects(previous => previous.some(item => item.path === project.projectPath)
        ? previous
        : [...previous, { path: project.projectPath, name: projectNameFromPath(project.projectPath) }]);
      bootstrappedProjectRef.current = project.projectPath;
      projectPathRef.current = project.projectPath;
      setProjectPath(project.projectPath);
      setSelectedModel(resolvedModel);
      setMessages([]);
      setSessions([]);
      setMentionSelections([]);
      setMentionQuery(null);
      await loadOfflineSessions(project.projectPath);
      return true;
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : String(error));
      return false;
    }
  }, [fallbackModel, isSending, loadOfflineSessions, runtimeStatus.state, t, textModels]);

  useEffect(() => {
    if (!projectPath || bootstrappedProjectRef.current === projectPath || !isTauri()) return;
    void openProject(projectPath);
  }, [openProject, projectPath]);

  useEffect(() => {
    if (!projectPath || !selectedModel || !isTauri()) return;
    if (textModels.includes(selectedModel)) return;
    if (!fallbackModel) {
      setRuntimeError(t('agentChat.errors.noModels'));
      void agentApi.runtime.stop().then(setRuntimeStatus).catch(() => undefined);
      return;
    }
    void agentApi.models.select(projectPath, fallbackModel).then(() => {
      setSelectedModel(fallbackModel);
    }).catch(error => setRuntimeError(errorText(error)));
  }, [fallbackModel, projectPath, selectedModel, t, textModels]);

  const addProject = async () => {
    if (!isTauri()) return;
    const selected = await open({ directory: true, multiple: false, title: t('agentChat.project.selectTitle') });
    if (!selected || Array.isArray(selected)) return;
    await openProject(selected);
  };

  const removeProject = (path: string) => {
    setPendingProjectDelete({
      path,
      name: projectNameFromPath(path),
      active: projectPath === path,
    });
  };

  const closeProjectDeleteDialog = () => {
    if (!isDeletingProject) setPendingProjectDelete(null);
  };

  const confirmRemoveProject = async () => {
    const target = pendingProjectDelete;
    if (!target || isDeletingProject) return;
    setIsDeletingProject(true);
    try {
      setProjects(previous => previous.filter(item => item.path !== target.path));
      setExpandedProjects(previous => {
        const next = new Set(previous);
        next.delete(target.path);
        return next;
      });
      setSessionCache(previous => {
        const next = { ...previous };
        delete next[target.path];
        return next;
      });
      if (projectPath === target.path) {
        pendingNewSessionRef.current = null;
        setIsNewSessionPreparing(false);
        await agentApi.runtime.stop().catch(() => undefined);
        localStorage.removeItem(PROJECT_STORAGE_KEY);
        bootstrappedProjectRef.current = '';
        projectPathRef.current = '';
        setProjectPath('');
        setSessions([]);
        setMessages([]);
        setActiveSessionId('');
        setRuntimeStatus(stoppedStatus());
      }
      setPendingProjectDelete(null);
    } finally {
      setIsDeletingProject(false);
    }
  };

  const changeModel = async (model: string) => {
    if (!projectPath || !model || model === selectedModel) return;
    try {
      if (isSending) await agentApi.ipc.send({ type: 'shell_cancel' });
      await agentApi.models.select(projectPath, model);
      setSelectedModel(model);
      if (runtimeStatus.state === 'running') await startRuntime(projectPath, model);
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : String(error));
    }
  };

  const restartRuntime = useCallback(async () => {
    if (!projectPath) return;
    try {
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
      setApprovals([]);
      const currentSignature = runtimeConfigSignature(
        projectPath,
        selectedModel,
        apiConfig.endpoint,
        apiConfig.apiKey,
        runtimeModelCatalog,
      );
      if (runtimeStatus.state !== 'running' || lastStartedConfigRef.current !== currentSignature) {
        await startRuntime(projectPath, selectedModel);
      } else {
        const status = await agentApi.runtime.restart();
        lastStartedConfigRef.current = currentSignature;
        setRuntimeStatus(status);
      }
      setRuntimeError('');
      setMentionResourcesVersion(previous => previous + 1);
    } catch (error) {
      setRuntimeError(error instanceof Error ? error.message : String(error));
    }
  }, [apiConfig.apiKey, apiConfig.endpoint, projectPath, runtimeModelCatalog, runtimeStatus.state, selectedModel, startRuntime]);

  const stopRuntime = useCallback(async () => {
    if (runtimeStatus.state === 'stopped') return;
    try {
      if (isSending) await agentApi.ipc.send({ type: 'shell_cancel' }).catch(() => undefined);
      const status = await agentApi.runtime.stop();
      lastStartedConfigRef.current = '';
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
      setApprovals([]);
      setIsSending(false);
      setRuntimeStatus(status);
      setRuntimeError('');
      if (projectPath) await loadOfflineSessions(projectPath).catch(() => undefined);
    } catch (error) {
      setRuntimeError(errorText(error));
    }
  }, [isSending, loadOfflineSessions, projectPath, runtimeStatus.state]);

  const openManager = (section: AgentManagerSection) => {
    if (!projectPath) return;
    setMentionQuery(null);
    setManagerSection(section);
    setManagerOpen(true);
  };

  const addFiles = (files: File[]) => {
    if (files.length === 0) return;
    const errors: string[] = [];
    const accepted = files.filter(file => {
      if (file.size <= MAX_ATTACHMENT_BYTES) return true;
      errors.push(t('agentChat.composer.fileTooLarge', { name: file.name }));
      return false;
    });
    const remainingSlots = Math.max(0, MAX_ATTACHMENTS - attachments.length);
    if (accepted.length > remainingSlots) errors.push(t('agentChat.composer.tooManyFiles'));
    const nextFiles = accepted.slice(0, remainingSlots);
    if (nextFiles.length > 0) {
      setAttachments(previous => [...previous, ...nextFiles].slice(0, MAX_ATTACHMENTS));
    }
    setAttachmentError(errors.join('\n'));
  };

  const handleComposerDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    if (runtimeStatus.state === 'running' && !composerBlocked) setIsDraggingFiles(true);
  };

  const handleComposerDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    const acceptsDrop = runtimeStatus.state === 'running' && !composerBlocked;
    event.dataTransfer.dropEffect = acceptsDrop ? 'copy' : 'none';
    if (acceptsDrop) setIsDraggingFiles(true);
  };

  const handleComposerDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (nextTarget instanceof Node && event.currentTarget.contains(nextTarget)) return;
    setIsDraggingFiles(false);
  };

  const handleComposerDrop = (event: React.DragEvent<HTMLDivElement>) => {
    if (!Array.from(event.dataTransfer.types).includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingFiles(false);
    if (runtimeStatus.state !== 'running' || composerBlocked) return;
    addFiles(Array.from(event.dataTransfer.files));
  };

  const updateMentionQuery = (value: string, cursor: number | null) => {
    setMentionQuery(detectMentionQuery(value, cursor ?? value.length));
  };

  const selectMention = (candidate: AgentMentionCandidate) => {
    if (!mentionQuery) return;
    const nextInput = removeMentionQuery(inputText, mentionQuery);
    const selection = candidateToSelection(candidate);
    setInputText(nextInput.value);
    setMentionSelections(previous => previous.some(item => item.id === selection.id)
      ? previous
      : [...previous, selection]);
    setMentionQuery(null);
    window.requestAnimationFrame(() => {
      composerRef.current?.focus();
      composerRef.current?.setSelectionRange(nextInput.cursor, nextInput.cursor);
    });
  };

  const handleComposerKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (managerOpen || approvals.length > 0) {
      event.preventDefault();
      return;
    }
    if (event.nativeEvent.isComposing) return;
    if (mentionQuery) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMentionQuery(null);
        return;
      }
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (filteredMentionCandidates.length === 0) return;
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        setMentionActiveIndex(previous => (
          previous + direction + filteredMentionCandidates.length
        ) % filteredMentionCandidates.length);
        return;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        event.preventDefault();
        const candidate = filteredMentionCandidates[mentionActiveIndex] || filteredMentionCandidates[0];
        if (candidate) selectMention(candidate);
        return;
      }
    }

    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void sendMessage();
    }
  };

  const sendMessage = async () => {
    const text = inputText.trim();
    if (!projectPath || runtimeStatus.state !== 'running' || (!text && attachments.length === 0) || isSending || managerOpen || approvals.length > 0 || pendingDelete || isNewSessionPreparing) return;
    const userMessageText = text || t('agentChat.composer.analyzeAttachments');
    try {
      setIsSending(true);
      setRuntimeError('');
      const staged = [];
      for (const file of attachments) {
        staged.push(await agentApi.attachments.stage(projectPath, file.name, await fileToBase64(file)));
      }
      const attachmentText = staged.length > 0
        ? `${ATTACHMENT_MARKER}${t('agentChat.composer.attachmentInstruction')}\n${staged.map(item => `- ${item.relativePath}`).join('\n')}`
        : '';
      const pendingNewSession = pendingNewSessionRef.current;
      const firstMessageTitle = sessionTitleFromMessage(userMessageText);
      if (
        pendingNewSession
        && pendingNewSession.projectPath === projectPath
        && !pendingNewSession.firstMessageTitle
        && messages.length === 0
      ) {
        pendingNewSession.firstMessageTitle = firstMessageTitle;
        await attemptAutoRenameNewSession(sessionsRef.current, activeSessionId);
      } else if (!pendingNewSession && firstMessageTitle && messages.length === 0) {
        const activeSession = sessionsRef.current.find(session => session.id === activeSessionId);
        if (
          activeSession?.messages === 0
          && isDefaultSessionTitle(activeSession.title, t('agentChat.sessions.untitled'))
        ) {
          try {
            await agentApi.ipc.send({
              type: 'session_rename',
              id: activeSession.id,
              title: firstMessageTitle,
            });
            void agentApi.ipc.send({ type: 'sessions_request' });
          } catch (error) {
            setRuntimeError(errorText(error));
          }
        }
      }
      const turnResources = buildTurnResources(mentionSelections);
      await agentApi.ipc.send({
        type: 'shell_input',
        text: `${userMessageText}${attachmentText}`,
        ...(turnResources ? { turnResources } : {}),
      });
      setInputText('');
      setAttachments([]);
      setAttachmentError('');
      setMentionSelections([]);
      setMentionQuery(null);
    } catch (error) {
      setIsSending(false);
      setRuntimeError(error instanceof Error ? error.message : String(error));
    }
  };

  const newSession = async (path = projectPath) => {
    if (!path) return;
    if (path !== projectPath || runtimeStatus.state !== 'running') {
      setRuntimeError('请先点击“启动”运行 Agent，再新建对话。');
      return;
    }
    setIsNewSessionPreparing(true);
    try {
      const knownSessions = path === projectPath ? sessions : sessionCache[path] || [];
      const previousSessionId = path === projectPath ? activeSessionId : '';
      await agentApi.ipc.send({ type: 'shell_cancel' });
      setIsNewSessionPreparing(true);
      pendingNewSessionRef.current = {
        projectPath: path,
        previousSessionId,
        knownSessionIds: new Set(knownSessions.map(session => session.id)),
        sessionId: '',
        firstMessageTitle: '',
        renameSent: false,
      };
      setApprovals([]);
      setActiveSessionId('');
      setMessages([]);
      await agentApi.ipc.send({ type: 'new_session' });
      setMentionSelections([]);
      setMentionQuery(null);
    } catch (error) {
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
      setRuntimeError(errorText(error));
    }
  };

  const loadSession = async (path: string, id: string) => {
    pendingNewSessionRef.current = null;
    setIsNewSessionPreparing(false);
    setActiveSessionId(id);
    setApprovals([]);
    if (path !== projectPath) {
      const opened = await openProject(path);
      if (!opened) return;
    }
    if (path === projectPath && runtimeStatus.state === 'running') {
      await agentApi.ipc.send({ type: 'shell_cancel' });
      await agentApi.ipc.send({ type: 'session_load', id });
    } else {
      const history = await agentApi.sessions.read(path, id);
      applyOfflineHistory(history);
    }
    setMentionSelections([]);
    setMentionQuery(null);
  };

  const renameSession = async (path: string, session: AgentSessionSummary) => {
    const title = window.prompt(t('agentChat.sessions.renamePrompt'), session.title || '')?.trim();
    if (!title) return;
    if (pendingNewSessionRef.current?.sessionId === session.id) {
      pendingNewSessionRef.current = null;
      setIsNewSessionPreparing(false);
    }
    if (path !== projectPath || runtimeStatus.state !== 'running') {
      setRuntimeError('请先点击“启动”运行 Agent，再重命名对话。');
      return;
    }
    await agentApi.ipc.send({ type: 'session_rename', id: session.id, title });
  };

  const deleteSession = (path: string, session: AgentSessionSummary) => {
    setPendingDelete({ path, session });
  };

  const closeDeleteDialog = () => {
    if (!isDeletingSession) setPendingDelete(null);
  };

  const confirmDeleteSession = async () => {
    const target = pendingDelete;
    if (!target || isDeletingSession) return;
    setIsDeletingSession(true);
    try {
      if (target.path !== projectPath || runtimeStatus.state !== 'running') {
        setRuntimeError('请先点击“启动”运行 Agent，再删除对话。');
        return;
      }
      await agentApi.ipc.send({ type: 'session_delete', id: target.session.id });
      if (pendingNewSessionRef.current?.sessionId === target.session.id) {
        pendingNewSessionRef.current = null;
        setIsNewSessionPreparing(false);
      }
      if (activeSessionId === target.session.id) {
        setActiveSessionId('');
        setMessages([]);
      }
      setPendingDelete(null);
      void agentApi.ipc.send({ type: 'sessions_request' });
    } catch (error) {
      setRuntimeError(errorText(error));
    } finally {
      setIsDeletingSession(false);
    }
  };

  const respondApproval = async (decision: 'allow' | 'allow_for_session' | 'deny') => {
    const current = approvals[0];
    if (!current) return;
    await agentApi.ipc.send({ type: 'approval_response', id: current.id, decision });
    setApprovals(previous => previous.slice(1));
  };

  const visibleMessages = messages;
  const approval = approvals[0];
  const composerBlocked = managerOpen || Boolean(approval) || Boolean(pendingProjectDelete) || Boolean(pendingDelete) || isNewSessionPreparing;
  const runtimeCanStart = Boolean(
    projectPath
    && selectedModel
    && apiConfig.endpoint.trim()
    && apiConfig.apiKey.trim(),
  );

  useLayoutEffect(() => {
    if (!approval) return;
    approvalPreviousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setMentionQuery(null);
    approvalDenyButtonRef.current?.focus();
    return () => {
      const previous = approvalPreviousFocusRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, [approval]);

  useLayoutEffect(() => {
    if (!pendingProjectDelete) return;
    projectDeletePreviousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setMentionQuery(null);
    projectDeleteCancelButtonRef.current?.focus();
    return () => {
      const previous = projectDeletePreviousFocusRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, [pendingProjectDelete]);

  useLayoutEffect(() => {
    if (!pendingDelete) return;
    deletePreviousFocusRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    setMentionQuery(null);
    deleteCancelButtonRef.current?.focus();
    return () => {
      const previous = deletePreviousFocusRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, [pendingDelete]);

  const handleApprovalKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      // An approval can only be dismissed by one of the explicit decisions.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (event.key !== 'Tab' || !approvalDialogRef.current) return;

    const focusable = getFocusableElements(approvalDialogRef.current);
    if (focusable.length === 0) {
      event.preventDefault();
      approvalDialogRef.current.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !approvalDialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !approvalDialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleProjectDeleteDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeProjectDeleteDialog();
      return;
    }
    if (event.key !== 'Tab' || !projectDeleteDialogRef.current) return;

    const focusable = getFocusableElements(projectDeleteDialogRef.current);
    if (focusable.length === 0) {
      event.preventDefault();
      projectDeleteDialogRef.current.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !projectDeleteDialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !projectDeleteDialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  const handleDeleteDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeDeleteDialog();
      return;
    }
    if (event.key !== 'Tab' || !deleteDialogRef.current) return;

    const focusable = getFocusableElements(deleteDialogRef.current);
    if (focusable.length === 0) {
      event.preventDefault();
      deleteDialogRef.current.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !deleteDialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !deleteDialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-panel border-line border-primary/25 bg-bg-panel/60 shadow-panel backdrop-blur-3xl">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b-line border-primary/20 bg-bg-base/35 p-3">
        <div className="agent-secondary-button max-w-[320px] cursor-default truncate" title={projectPath ? displayAgentPath(projectPath) : t('agentChat.project.notSelected')}>{t('agentChat.project.path')}：{projectPath ? displayAgentPath(projectPath) : t('agentChat.project.notSelected')}</div>
        <select value={selectedModel} onChange={event => void changeModel(event.target.value)} disabled={!projectPath || textModels.length === 0} className="agent-input w-56" title={t('agentChat.models.savedModels')}>
          {textModels.length === 0 && <option value="">{t('agentChat.models.none')}</option>}
          {textModels.map(model => <option key={model} value={model}>{model}</option>)}
        </select>
        <button onClick={() => openManager('mcp')} disabled={!projectPath} className="agent-secondary-button">{t('agentChat.toolbar.mcp')}</button>
        <button onClick={() => openManager('skills')} disabled={!projectPath} className="agent-secondary-button">{t('agentChat.toolbar.skills')}</button>
        <button onClick={() => openManager('kms')} disabled={!projectPath} className="agent-secondary-button">{t('agentChat.toolbar.kms')}</button>
        <button onClick={() => openManager('prompt')} disabled={!projectPath} className="agent-secondary-button">{t('agentChat.toolbar.prompt')}</button>
        <div className="ml-auto flex items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${runtimeStatus.state === 'running' ? 'bg-emerald-400 shadow-[0_0_12px_rgba(52,211,153,0.7)]' : runtimeStatus.state === 'starting' ? 'bg-amber-300 animate-pulse' : runtimeStatus.state === 'error' ? 'bg-red-400' : 'bg-text-main/25'}`} />
          <span role="status" className="text-[10px] text-text-main/45">{t(`agentChat.runtime.${runtimeStatus.state}`)}</span>
          <button type="button" onClick={() => void startRuntime()} disabled={!runtimeCanStart || runtimeStatus.state === 'running' || runtimeStatus.state === 'starting'} className="agent-secondary-button">{t('agentChat.runtime.start')}</button>
          <button type="button" onClick={() => void stopRuntime()} disabled={runtimeStatus.state === 'stopped'} className="agent-secondary-button">{t('agentChat.runtime.stop')}</button>
          <button type="button" onClick={() => void restartRuntime()} disabled={!runtimeCanStart || runtimeStatus.state === 'starting'} className="agent-secondary-button">{t('agentChat.runtime.restart')}</button>
        </div>
      </div>

      {runtimeError && <div className="shrink-0 border-b-line border-red-400/20 bg-red-500/8 px-4 py-2 text-xs text-red-200"><span>{runtimeError}</span><button onClick={() => setRuntimeError('')} className="ml-3 text-red-200/50">×</button></div>}

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-64 shrink-0 flex-col gap-3 border-r-line border-primary/15 bg-bg-base/30 p-3">
          <button onClick={() => void addProject()} className="agent-primary-button w-full">＋ {t('agentChat.project.add')}</button>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1 custom-scrollbar">
            {projects.map(project => {
              const expanded = expandedProjects.has(project.path);
              const projectSessions = project.path === projectPath ? sessions : sessionCache[project.path] || [];
              const active = project.path === projectPath;
              return <div key={project.path} className={`rounded-btn border-line p-2 ${active ? 'border-primary/35 bg-primary/8' : 'border-border-line/15 bg-bg-input/35'}`}>
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => setExpandedProjects(previous => { const next = new Set(previous); if (next.has(project.path)) next.delete(project.path); else next.add(project.path); return next; })} className="px-1 text-[10px] text-text-main/45">{expanded ? '▼' : '▶'}</button>
                  <button type="button" onClick={() => void openProject(project.path)} className="min-w-0 flex-1 text-left"><div className="truncate text-xs font-black text-text-main/75">{project.name}</div><div className="truncate text-[9px] text-text-main/30">{displayAgentPath(project.path)}</div></button>
                  <button type="button" onClick={() => removeProject(project.path)} className="px-1 text-xs text-red-300/60" title={t('agentChat.project.remove')}>×</button>
                </div>
                {expanded && <div className="mt-2 space-y-1 border-t-line border-border-line/10 pt-2">
                  <button type="button" onClick={() => void newSession(project.path)} className="w-full rounded-btn border-line border-primary/15 bg-primary/8 px-2 py-1.5 text-left text-[10px] font-bold text-primary">＋ {t('agentChat.sessions.new')}</button>
                  {projectSessions.map(session => {
                    const selected = active && activeSessionId === session.id;
                    return <div key={session.id} className={`group rounded-btn border-line p-2 transition-colors ${selected ? 'border-cyan-300/55 bg-cyan-300/15 shadow-[inset_3px_0_0_rgba(103,232,249,0.9),0_0_18px_rgba(34,211,238,0.08)]' : 'border-transparent bg-bg-base/20'}`}>
                      <button type="button" aria-current={selected ? 'true' : undefined} onClick={() => void loadSession(project.path, session.id)} className="w-full text-left">
                        <div className={`flex items-center gap-1.5 truncate text-[11px] font-bold ${selected ? 'text-cyan-100' : 'text-text-main/65'}`}>
                          {selected && <span aria-hidden="true" className="text-[8px] text-cyan-300">●</span>}
                          <span className="truncate">{session.title || t('agentChat.sessions.untitled')}</span>
                        </div>
                        <div className={`mt-1 text-[9px] ${selected ? 'text-cyan-100/55' : 'text-text-main/30'}`}>{t('agentChat.sessions.messageCount', { count: session.messages })}</div>
                      </button>
                      <div className="mt-1.5 flex gap-3 opacity-60 group-hover:opacity-100"><button type="button" onClick={() => void renameSession(project.path, session)} className="text-[9px] text-primary/70">{t('agentChat.sessions.rename')}</button><button type="button" onClick={() => deleteSession(project.path, session)} className="text-[9px] text-red-300/70">{t('agentChat.sessions.delete')}</button></div>
                    </div>;
                  })}
                  {projectSessions.length === 0 && <div className="py-3 text-center text-[10px] text-text-main/25">{t('agentChat.sessions.none')}</div>}
                </div>}
              </div>;
            })}
            {projects.length === 0 && <div className="py-10 text-center text-xs text-text-main/30">{t('agentChat.project.empty')}</div>}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {!projectPath ? (
            <div className="flex flex-1 items-center justify-center p-8"><div className="max-w-md text-center"><div className="text-5xl">⌂</div><h3 className="mt-5 text-lg font-black tracking-widest text-text-main">{t('agentChat.project.chooseOrAdd')}</h3><p className="mt-3 text-sm leading-relaxed text-text-main/45">{t('agentChat.project.storageHint')}</p><button onClick={() => void addProject()} className="agent-primary-button mt-5 px-6">{t('agentChat.project.add')}</button></div></div>
          ) : (
            <>
              <div className="shrink-0 border-b-line border-primary/15 px-5 py-3"><div className="flex items-center justify-between"><div><h3 className="text-base font-black tracking-widest text-text-main">{t('agentChat.title')}</h3><p className="mt-1 text-[10px] text-text-main/40">{t('agentChat.models.current')}：{selectedModel || t('agentChat.models.notSet')} · {t('agentChat.runtime.productName')} {runtimeStatus.engineVersion || 'v0.97.0'}</p></div></div></div>
              <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 custom-scrollbar">
                {visibleMessages.length === 0 && <div className="py-16 text-center text-sm text-text-main/30">{t('agentChat.messages.ready')}</div>}
                {visibleMessages.map(message => (
                  <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[82%] rounded-panel border-line p-4 shadow-btn ${message.role === 'user' ? 'border-primary/30 bg-primary/12' : message.role === 'error' ? 'border-red-400/30 bg-red-500/8' : message.role === 'thinking' ? 'border-violet-300/20 bg-violet-300/5' : message.role === 'tool' ? 'border-amber-300/20 bg-amber-300/5' : 'border-border-line/20 bg-bg-input/55'}`}>
                      <div className="mb-2 text-[10px] font-bold text-text-main/40">{message.role === 'user' ? t('agentChat.roles.user') : message.role === 'thinking' ? t('agentChat.roles.thinking') : message.role === 'tool' ? `${message.toolDone ? '✓' : '▸'} ${message.toolName || t('agentChat.roles.tool')}` : message.role === 'error' ? t('agentChat.roles.error') : t('agentChat.roles.assistant')}</div>
                      {message.role === 'thinking' ? (
                        <details><summary className="cursor-pointer text-xs text-violet-200/70">{t('agentChat.messages.viewThinking')}</summary><div className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed text-text-main/60">{displayAssistantText(message.content)}</div></details>
                      ) : message.role === 'assistant' || message.role === 'tool' ? (
                        <div className="break-words text-xs leading-relaxed text-text-main/85 2xl:text-sm"><AgentMessageContent content={message.role === 'assistant' ? displayAssistantText(message.content) : message.content} /></div>
                      ) : (
                        <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-text-main/85 2xl:text-sm">{message.role === 'user' ? displayUserText(message.content) : message.content}</div>
                      )}
                      {message.role === 'tool' && message.toolInput != null && <details className="mt-3"><summary className="cursor-pointer text-[10px] text-text-main/35">{t('agentChat.messages.viewToolInput')}</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-[10px] text-text-main/45 custom-scrollbar">{formatToolInput(message.toolInput)}</pre></details>}
                    </div>
                  </div>
                ))}
                {isSending && <div className="text-xs font-mono text-primary/70">{t('agentChat.messages.working')}</div>}
              </div>
              <div
                aria-disabled={composerBlocked}
                aria-busy={isNewSessionPreparing}
                onDragEnter={handleComposerDragEnter}
                onDragOver={handleComposerDragOver}
                onDragLeave={handleComposerDragLeave}
                onDrop={handleComposerDrop}
                className={`relative shrink-0 border-t-line bg-bg-panel/80 p-4 transition-colors ${isDraggingFiles ? 'border-cyan-300/60 bg-cyan-300/8 ring-1 ring-inset ring-cyan-300/30' : 'border-primary/20'}`}
              >
                {isDraggingFiles && <div role="status" className="pointer-events-none absolute inset-2 z-20 flex items-center justify-center rounded-btn border-line border-cyan-300/55 bg-bg-panel/95 text-sm font-black text-cyan-100 shadow-panel">{t('agentChat.composer.dropHint')}</div>}
                {mentionSelections.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{mentionSelections.map(selection => {
                  const skill = selection.kind === 'skill';
                  const custom = selection.source === 'custom';
                  return <div key={selection.id} className={`flex items-center gap-2 rounded-btn border-line px-2 py-1 text-[10px] ${skill ? (custom ? 'border-amber-300/20 bg-amber-300/8 text-amber-100/75' : 'border-violet-300/20 bg-violet-300/8 text-violet-100/75') : 'border-cyan-300/20 bg-cyan-300/8 text-cyan-100/75'}`}><span className="font-black">{skill ? (custom ? '自' : '内') : 'KMS'}</span><span>@{selection.label}</span><button type="button" disabled={composerBlocked} onClick={() => setMentionSelections(previous => previous.filter(item => item.id !== selection.id))}>×</button></div>;
                })}</div>}
                {attachments.length > 0 && <div className="mb-3 flex flex-wrap gap-2">{attachments.map((file, index) => <div key={`${file.name}-${index}`} className="flex items-center gap-2 rounded-btn border-line border-border-line/15 bg-bg-input px-2 py-1 text-[10px] text-text-main/60"><span>{file.name}</span><button type="button" disabled={composerBlocked} onClick={() => setAttachments(previous => previous.filter((_, itemIndex) => itemIndex !== index))}>×</button></div>)}</div>}
                {attachmentError && <div role="alert" className="mb-2 whitespace-pre-line text-[10px] text-red-200">{attachmentError}<button type="button" onClick={() => setAttachmentError('')} className="ml-2 text-red-200/60">×</button></div>}
                <div className="mb-2 text-[9px] text-text-main/30">{t('agentChat.composer.dropHint')} · {attachments.length}/{MAX_ATTACHMENTS}</div>
                <div className="flex items-end gap-3">
                  <button type="button" disabled={runtimeStatus.state !== 'running' || composerBlocked} onClick={() => fileInputRef.current?.click()} className="agent-secondary-button">{t('agentChat.composer.upload')}</button>
                  <input ref={fileInputRef} type="file" multiple disabled={runtimeStatus.state !== 'running' || composerBlocked} className="hidden" onChange={event => { addFiles(Array.from(event.target.files || [])); event.target.value = ''; }} />
                  <div className="relative min-w-0 flex-1">
                    {mentionQuery && !composerBlocked && <AgentMentionPicker items={filteredMentionCandidates} activeIndex={mentionActiveIndex} loading={mentionResourcesLoading} error={mentionResourcesError} skillsLabel={t('agentChat.toolbar.skills')} kmsLabel={t('agentChat.toolbar.kms')} onActiveIndexChange={setMentionActiveIndex} onSelect={selectMention} />}
                    <textarea ref={composerRef} value={inputText} onChange={event => { setInputText(event.target.value); updateMentionQuery(event.target.value, event.currentTarget.selectionStart); }} onSelect={event => updateMentionQuery(event.currentTarget.value, event.currentTarget.selectionStart)} onBlur={() => setMentionQuery(null)} disabled={runtimeStatus.state !== 'running' || composerBlocked} onKeyDown={handleComposerKeyDown} aria-expanded={Boolean(mentionQuery && !composerBlocked)} aria-controls={mentionQuery && !composerBlocked ? 'agent-mention-picker' : undefined} aria-activedescendant={mentionQuery && !composerBlocked && filteredMentionCandidates[mentionActiveIndex] ? `agent-mention-option-${mentionActiveIndex}` : undefined} placeholder={isNewSessionPreparing ? t('agentChat.sessions.preparing') : runtimeStatus.state === 'running' ? t('agentChat.composer.placeholder') : t('agentChat.composer.waiting')} className="agent-textarea min-h-12 max-h-40 w-full" />
                  </div>
                  {isSending ? <button type="button" disabled={composerBlocked} onClick={() => void agentApi.ipc.send({ type: 'shell_cancel' })} className="rounded-btn border-line border-red-400/30 bg-red-500/10 px-5 py-3 text-sm font-black text-red-200">{t('agentChat.composer.stop')}</button> : <button type="button" onClick={() => void sendMessage()} disabled={composerBlocked || runtimeStatus.state !== 'running' || (!inputText.trim() && attachments.length === 0)} className="agent-primary-button px-5 py-3 text-sm">{t('agentChat.composer.send')}</button>}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {managerOpen && projectPath && <AgentManagerModal projectPath={projectPath} section={managerSection} onClose={() => setManagerOpen(false)} onRuntimeRestart={restartRuntime} />}

      {pendingProjectDelete && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-bg-base/85 p-6 backdrop-blur-xl">
        <div
          ref={projectDeleteDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="agent-project-delete-dialog-title"
          aria-describedby="agent-project-delete-dialog-description"
          aria-busy={isDeletingProject}
          tabIndex={-1}
          onKeyDown={handleProjectDeleteDialogKeyDown}
          className="w-full max-w-md rounded-panel border-line border-red-300/30 bg-bg-panel p-5 shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
        >
          <h2 id="agent-project-delete-dialog-title" className="text-sm font-black text-red-100">{t('agentChat.confirm.deleteProjectTitle')}</h2>
          <p id="agent-project-delete-dialog-description" className="mt-3 text-xs leading-relaxed text-text-main/65">
            {t(pendingProjectDelete.active ? 'agentChat.confirm.deleteActiveProjectBody' : 'agentChat.confirm.deleteProjectBody', { name: pendingProjectDelete.name })}
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button ref={projectDeleteCancelButtonRef} type="button" disabled={isDeletingProject} onClick={closeProjectDeleteDialog} className="agent-secondary-button">{t('agentChat.confirm.cancel')}</button>
            <button type="button" disabled={isDeletingProject} onClick={() => void confirmRemoveProject()} className="rounded-btn border-line border-red-300/35 bg-red-500/15 px-4 py-2 text-xs font-black text-red-100 hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-40">{t('agentChat.confirm.confirmRemoveProject')}</button>
          </div>
        </div>
      </div>}

      {pendingDelete && <div className="fixed inset-0 z-[95] flex items-center justify-center bg-bg-base/85 p-6 backdrop-blur-xl">
        <div
          ref={deleteDialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="agent-delete-dialog-title"
          aria-describedby="agent-delete-dialog-description"
          aria-busy={isDeletingSession}
          tabIndex={-1}
          onKeyDown={handleDeleteDialogKeyDown}
          className="w-full max-w-md rounded-panel border-line border-red-300/30 bg-bg-panel p-5 shadow-[0_30px_100px_rgba(0,0,0,0.7)]"
        >
          <h2 id="agent-delete-dialog-title" className="text-sm font-black text-red-100">{t('agentChat.confirm.deleteSessionTitle')}</h2>
          <p id="agent-delete-dialog-description" className="mt-3 text-xs leading-relaxed text-text-main/65">{t('agentChat.confirm.deleteSessionBody', { title: pendingDelete.session.title || pendingDelete.session.id })}</p>
          <div className="mt-5 flex justify-end gap-2">
            <button ref={deleteCancelButtonRef} type="button" disabled={isDeletingSession} onClick={closeDeleteDialog} className="agent-secondary-button">{t('agentChat.confirm.cancel')}</button>
            <button type="button" disabled={isDeletingSession} onClick={() => void confirmDeleteSession()} className="rounded-btn border-line border-red-300/35 bg-red-500/15 px-4 py-2 text-xs font-black text-red-100 hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-40">{t('agentChat.confirm.confirmDelete')}</button>
          </div>
        </div>
      </div>}

      {approval && <div className="fixed inset-0 z-[90] flex items-center justify-center bg-bg-base/85 p-6 backdrop-blur-xl"><div ref={approvalDialogRef} role="dialog" aria-modal="true" aria-labelledby="agent-approval-dialog-title" tabIndex={-1} onKeyDown={handleApprovalKeyDown} className="w-full max-w-2xl rounded-panel border-line border-amber-300/30 bg-bg-panel p-5 shadow-[0_30px_100px_rgba(0,0,0,0.7)]"><div id="agent-approval-dialog-title" className="text-sm font-black text-amber-200">{t('agentChat.approval.title')}：{approval.tool_name}</div>{approval.summary && <p className="mt-3 text-xs leading-relaxed text-text-main/65">{approval.summary}</p>}<pre className="mt-4 max-h-[45vh] overflow-auto whitespace-pre-wrap rounded-btn border-line border-border-line/15 bg-bg-base/60 p-3 text-[11px] text-text-main/60 custom-scrollbar">{formatToolInput(approval.input)}</pre><div className="mt-5 flex justify-end gap-2"><button ref={approvalDenyButtonRef} type="button" onClick={() => void respondApproval('deny')} className="agent-secondary-button text-red-200">{t('agentChat.approval.deny')}</button><button type="button" onClick={() => void respondApproval('allow_for_session')} className="agent-secondary-button">{t('agentChat.approval.session')}</button><button type="button" onClick={() => void respondApproval('allow')} className="agent-primary-button">{t('agentChat.approval.once')}</button></div></div></div>}
    </div>
  );
}

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error || 'Operation failed');
