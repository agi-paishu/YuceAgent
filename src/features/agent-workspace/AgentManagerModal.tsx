import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { agentApi } from './agent-api';
import { displayAgentPath } from './path-display';
import type { AgentKmsSummary, AgentManagerSection, AgentPromptInfo, AgentPromptVariablesInfo, AgentSkillSummary } from './types';

interface AgentManagerModalProps {
  projectPath: string;
  section: AgentManagerSection;
  onClose: () => void;
  onRuntimeRestart: () => Promise<void>;
}

type McpTransport = 'stdio' | 'http';

interface McpDraft {
  originalName: string;
  name: string;
  transport: McpTransport;
  command: string;
  url: string;
  args: string;
  headers: string;
  env: string;
  enabled: boolean;
}

const SECTION_LABELS: Record<AgentManagerSection, string> = {
  mcp: 'MCP 管理',
  skills: 'Skills 管理',
  kms: '知识库管理',
  prompt: '提示词管理',
};

const PROMPT_NAMING_TAB = '__naming__';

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

const blankMcp = (): McpDraft => ({
  originalName: '',
  name: '',
  transport: 'stdio',
  command: '',
  url: '',
  args: '',
  headers: '',
  env: '',
  enabled: true,
});

const asObject = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
);

const errorText = (error: unknown) => error instanceof Error ? error.message : String(error || '操作失败');

function McpManager({ projectPath, onRuntimeRestart }: Pick<AgentManagerModalProps, 'projectPath' | 'onRuntimeRestart'>) {
  const [config, setConfig] = useState<Record<string, unknown>>({ mcpServers: {}, disabledMcpServers: {} });
  const [draft, setDraft] = useState<McpDraft>(blankMcp);
  const [secretName, setSecretName] = useState('');
  const [secretValue, setSecretValue] = useState('');
  const [status, setStatus] = useState('');
  const loadRequestId = useRef(0);
  const actionRequestId = useRef(0);
  const activeProjectPathRef = useRef(projectPath);

  useLayoutEffect(() => {
    activeProjectPathRef.current = projectPath;
    actionRequestId.current += 1;
    return () => {
      actionRequestId.current += 1;
    };
  }, [projectPath]);

  const isCurrentAction = (requestId: number, actionProjectPath: string) => (
    requestId === actionRequestId.current && actionProjectPath === activeProjectPathRef.current
  );

  const load = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    const loadProjectPath = projectPath;
    try {
      const nextConfig = await agentApi.mcp.get(projectPath);
      if (requestId !== loadRequestId.current || loadProjectPath !== activeProjectPathRef.current) return;
      setConfig(nextConfig);
      setStatus('');
    } catch (error) {
      if (requestId !== loadRequestId.current || loadProjectPath !== activeProjectPathRef.current) return;
      setStatus(errorText(error));
    }
  }, [projectPath]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setConfig({ mcpServers: {}, disabledMcpServers: {} });
      setDraft(blankMcp());
      setSecretName('');
      setSecretValue('');
      setStatus('');
      void load();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      loadRequestId.current += 1;
    };
  }, [load]);

  const entries = useMemo(() => {
    const active = asObject(config.mcpServers);
    const disabled = asObject(config.disabledMcpServers);
    return [
      ...Object.entries(active).map(([name, value]) => ({ name, value: asObject(value), enabled: true })),
      ...Object.entries(disabled).map(([name, value]) => ({ name, value: asObject(value), enabled: false })),
    ].sort((a, b) => a.name.localeCompare(b.name));
  }, [config]);

  const edit = (name: string, value: Record<string, unknown>, enabled: boolean) => {
    const isHttp = typeof value.url === 'string';
    setDraft({
      originalName: name,
      name,
      transport: isHttp ? 'http' : 'stdio',
      command: typeof value.command === 'string' ? value.command : '',
      url: typeof value.url === 'string' ? value.url : '',
      args: Array.isArray(value.args) ? value.args.join('\n') : '',
      headers: value.headers ? JSON.stringify(value.headers, null, 2) : '',
      env: value.env ? JSON.stringify(value.env, null, 2) : '',
      enabled,
    });
  };

  const serverFromDraft = () => draft.transport === 'http'
    ? {
        url: draft.url.trim(),
        transport: 'http',
        ...(draft.headers.trim() ? { headers: JSON.parse(draft.headers) } : {}),
      }
    : {
        command: draft.command.trim(),
        args: draft.args.split('\n').map(item => item.trim()).filter(Boolean),
        ...(draft.env.trim() ? { env: JSON.parse(draft.env) } : {}),
      };

  const saveDraft = async () => {
    const requestId = ++actionRequestId.current;
    const actionProjectPath = projectPath;
    try {
      const name = draft.name.trim();
      if (!name) throw new Error('请填写 MCP 名称。');
      const active = { ...asObject(config.mcpServers) };
      const disabled = { ...asObject(config.disabledMcpServers) };
      if (draft.originalName) {
        delete active[draft.originalName];
        delete disabled[draft.originalName];
      }
      const server = serverFromDraft();
      (draft.enabled ? active : disabled)[name] = server;
      const next = { ...config, mcpServers: active, disabledMcpServers: disabled };
      const savedConfig = await agentApi.mcp.save(projectPath, next);
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      loadRequestId.current += 1;
      setConfig(savedConfig);
      setDraft(blankMcp());
      setStatus('全局 MCP 配置已校验并保存，正在重启当前超级智体。');
      await onRuntimeRestart();
    } catch (error) {
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(errorText(error));
    }
  };

  const testDraft = async () => {
    const requestId = ++actionRequestId.current;
    const actionProjectPath = projectPath;
    try {
      const name = draft.name.trim();
      if (!name) throw new Error('请填写 MCP 名称。');
      const server = serverFromDraft();
      if (draft.transport === 'stdio') {
        const commandPreview = [draft.command.trim(), ...draft.args.split('\n').map(item => item.trim()).filter(Boolean)].join(' ');
        if (!window.confirm(`连接测试将启动以下 MCP 命令：\n\n${commandPreview}\n\n是否继续？`)) return;
      }
      const result = await agentApi.mcp.test(projectPath, name, server);
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(result.message);
    } catch (error) {
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(errorText(error));
    }
  };

  const remove = async (name: string) => {
    if (!window.confirm(`确认从全局配置删除 MCP「${name}」？`)) return;
    const requestId = ++actionRequestId.current;
    const actionProjectPath = projectPath;
    const active = { ...asObject(config.mcpServers) };
    const disabled = { ...asObject(config.disabledMcpServers) };
    delete active[name];
    delete disabled[name];
    try {
      const savedConfig = await agentApi.mcp.save(projectPath, { ...config, mcpServers: active, disabledMcpServers: disabled });
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      loadRequestId.current += 1;
      setConfig(savedConfig);
      await onRuntimeRestart();
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(`已从全局配置删除 MCP：${name}`);
    } catch (error) {
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(errorText(error));
    }
  };

  const saveSecret = async () => {
    const requestId = ++actionRequestId.current;
    const actionProjectPath = projectPath;
    try {
      await agentApi.mcp.setSecret(projectPath, secretName, secretValue);
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setSecretName('');
      setSecretValue('');
      setStatus('秘密值已保存到系统凭据库，全局 MCP 配置不会保存明文。');
      await onRuntimeRestart();
    } catch (error) {
      if (!isCurrentAction(requestId, actionProjectPath)) return;
      setStatus(errorText(error));
    }
  };

  return (
    <div className="grid min-h-[540px] grid-cols-[230px_1fr] gap-4">
      <div className="rounded-panel border-line border-border-line/15 bg-bg-base/45 p-3">
        <button onClick={() => setDraft(blankMcp())} className="mb-3 w-full rounded-btn border-line border-primary/30 bg-primary/12 px-3 py-2 text-xs font-black text-primary">新增 MCP</button>
        <div className="space-y-2">
          {entries.map(item => (
            <div key={item.name} className="rounded-btn border-line border-border-line/15 bg-bg-input/55 p-2">
              <button onClick={() => edit(item.name, item.value, item.enabled)} className="w-full text-left">
                <div className="truncate text-xs font-bold text-text-main/80">{item.name}</div>
                <div className={`mt-1 text-[10px] ${item.enabled ? 'text-emerald-300' : 'text-text-main/35'}`}>{item.enabled ? '已启用' : '已停用'} · {item.value.url ? 'HTTP' : 'stdio'}</div>
              </button>
              <button onClick={() => void remove(item.name)} className="mt-2 text-[10px] text-red-300/70 hover:text-red-300">删除</button>
            </div>
          ))}
          {entries.length === 0 && <div className="py-8 text-center text-xs text-text-main/35">当前还没有全局 MCP</div>}
        </div>
      </div>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1"><span className="text-xs text-text-main/55">名称</span><input value={draft.name} onChange={event => setDraft(prev => ({ ...prev, name: event.target.value }))} className="agent-input" /></label>
          <label className="space-y-1"><span className="text-xs text-text-main/55">传输方式</span><select value={draft.transport} onChange={event => setDraft(prev => ({ ...prev, transport: event.target.value as McpTransport }))} className="agent-input"><option value="stdio">stdio</option><option value="http">HTTP</option></select></label>
        </div>
        {draft.transport === 'stdio' ? (
          <>
            <label className="block space-y-1"><span className="text-xs text-text-main/55">命令</span><input value={draft.command} onChange={event => setDraft(prev => ({ ...prev, command: event.target.value }))} placeholder="npx / uvx / 可执行文件路径" className="agent-input" /></label>
            <label className="block space-y-1"><span className="text-xs text-text-main/55">参数（每行一个）</span><textarea value={draft.args} onChange={event => setDraft(prev => ({ ...prev, args: event.target.value }))} className="agent-textarea min-h-28" /></label>
            <label className="block space-y-1"><span className="text-xs text-text-main/55">环境变量 JSON（秘密值请使用 ${'{ENV_NAME}'}）</span><textarea value={draft.env} onChange={event => setDraft(prev => ({ ...prev, env: event.target.value }))} className="agent-textarea min-h-24" /></label>
          </>
        ) : (
          <>
            <label className="block space-y-1"><span className="text-xs text-text-main/55">URL</span><input value={draft.url} onChange={event => setDraft(prev => ({ ...prev, url: event.target.value }))} placeholder="https://example.com/mcp" className="agent-input" /></label>
            <label className="block space-y-1"><span className="text-xs text-text-main/55">Headers JSON（秘密值请使用 ${'{ENV_NAME}'}）</span><textarea value={draft.headers} onChange={event => setDraft(prev => ({ ...prev, headers: event.target.value }))} className="agent-textarea min-h-28" /></label>
          </>
        )}
        <label className="flex items-center gap-2 text-xs text-text-main/65"><input type="checkbox" checked={draft.enabled} onChange={event => setDraft(prev => ({ ...prev, enabled: event.target.checked }))} />启用此 MCP</label>
        <div className="flex gap-2">
          <button onClick={() => void saveDraft()} className="agent-primary-button">保存并重启</button>
          <button onClick={() => void testDraft()} className="agent-secondary-button">测试连接</button>
        </div>

        <div className="rounded-panel border-line border-primary/15 bg-primary/5 p-4">
          <div className="text-xs font-black text-text-main/75">秘密环境变量</div>
          <p className="mt-1 text-[10px] text-text-main/40">值写入系统凭据库，仅在超级智体及 MCP 子进程启动时注入，不写入配置文件。</p>
          <div className="mt-3 grid grid-cols-[1fr_1.5fr_auto] gap-2">
            <input value={secretName} onChange={event => setSecretName(event.target.value)} placeholder="ENV_NAME" className="agent-input" />
            <input type="password" value={secretValue} onChange={event => setSecretValue(event.target.value)} placeholder="秘密值" className="agent-input" />
            <button onClick={() => void saveSecret()} className="agent-secondary-button">保存</button>
          </div>
        </div>
        {status && <div className="rounded-btn border-line border-primary/20 bg-primary/8 px-3 py-2 text-xs text-text-main/65">{status}</div>}
      </div>
    </div>
  );
}

const skillDescription = (content: string) => {
  const frontmatter = content.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] || '';
  const description = frontmatter.match(/^description:\s*(.+?)\s*$/m)?.[1]?.trim() || '';
  return description.replace(/^(['"])([\s\S]*)\1$/, '$2') || '超级智体产品内置 Skill';
};

function SkillsManager({ projectPath, onRuntimeRestart }: Pick<AgentManagerModalProps, 'projectPath' | 'onRuntimeRestart'>) {
  const [skills, setSkills] = useState<AgentSkillSummary[]>([]);
  const [selectedSkill, setSelectedSkill] = useState<AgentSkillSummary | null>(null);
  const [query, setQuery] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [draftEnabled, setDraftEnabled] = useState(true);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const loadRequestId = useRef(0);
  const activeProjectPathRef = useRef(projectPath);

  useLayoutEffect(() => {
    activeProjectPathRef.current = projectPath;
    return undefined;
  }, [projectPath]);

  const load = useCallback(async () => {
    const requestId = ++loadRequestId.current;
    const loadProjectPath = projectPath;
    setLoading(true);
    setLoadError('');
    try {
      const nextSkills = await agentApi.skills.list(projectPath);
      if (requestId !== loadRequestId.current || loadProjectPath !== activeProjectPathRef.current) return null;
      setSkills(nextSkills);
      setSelectedSkill(previous => nextSkills.find(skill => skill.name === previous?.name) || nextSkills[0] || null);
      setStatus('');
      return nextSkills;
    } catch (error) {
      if (requestId !== loadRequestId.current || loadProjectPath !== activeProjectPathRef.current) return null;
      setLoadError(errorText(error));
      return null;
    } finally {
      if (requestId === loadRequestId.current && loadProjectPath === activeProjectPathRef.current) setLoading(false);
    }
  }, [projectPath]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSkills([]);
      setSelectedSkill(null);
      setDraftContent('');
      setDraftEnabled(true);
      setQuery('');
      setStatus('');
      void load();
    }, 0);
    return () => {
      window.clearTimeout(timer);
      loadRequestId.current += 1;
    };
  }, [load]);

  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredSkills = useMemo(
    () => normalizedQuery
      ? skills.filter(skill => (
          skill.name.toLocaleLowerCase().includes(normalizedQuery)
          || skillDescription(skill.content).toLocaleLowerCase().includes(normalizedQuery)
        ))
      : skills,
    [normalizedQuery, skills],
  );
  const selectedName = selectedSkill?.name || '';
  const builtinSkills = filteredSkills.filter(skill => skill.source === 'builtin');
  const customSkills = filteredSkills.filter(skill => skill.source === 'custom');
  const isEditable = Boolean(selectedSkill?.editable);
  const dirty = Boolean(selectedSkill && (draftContent !== selectedSkill.content || draftEnabled !== selectedSkill.enabled));

  useEffect(() => {
    setDraftContent(selectedSkill?.content || '');
    setDraftEnabled(selectedSkill?.enabled ?? true);
  }, [selectedSkill]);

  const reloadAfterMutation = async (message: string, selectedNameAfter?: string) => {
    setStatus(`${message}，正在刷新 Agent 上下文。`);
    const nextSkills = await load();
    if (nextSkills && selectedNameAfter) {
      setSelectedSkill(nextSkills.find(skill => skill.name === selectedNameAfter) || null);
    }
    await onRuntimeRestart();
    setStatus(`${message}。`);
  };

  const importSkill = async () => {
    const selected = await open({ multiple: false, directory: true, title: '选择 Skill 文件夹或 zip 文件' });
    if (!selected || Array.isArray(selected)) return;
    try {
      const imported = await agentApi.skills.import(projectPath, selected);
      const names = imported.skills.map(skill => skill.name);
      const selectedNameAfter = names.length === 1 ? names[0] : undefined;
      await reloadAfterMutation(
        names.length === 1 ? `已导入自定义 Skill「${names[0]}」` : `已导入 ${names.length} 个自定义 Skills`,
        selectedNameAfter,
      );
    } catch (error) {
      setStatus(errorText(error));
    }
  };

  const importSkillZip = async () => {
    const selected = await open({ multiple: false, title: '选择 Skill zip 文件', filters: [{ name: 'Skill zip', extensions: ['zip'] }] });
    if (!selected || Array.isArray(selected)) return;
    try {
      const imported = await agentApi.skills.import(projectPath, selected);
      const names = imported.skills.map(skill => skill.name);
      const selectedNameAfter = names.length === 1 ? names[0] : undefined;
      await reloadAfterMutation(
        names.length === 1 ? `已导入自定义 Skill「${names[0]}」` : `已导入 ${names.length} 个自定义 Skills`,
        selectedNameAfter,
      );
    } catch (error) {
      setStatus(errorText(error));
    }
  };

  const saveSkill = async () => {
    if (!selectedSkill || !selectedSkill.editable) return;
    try {
      const saved = await agentApi.skills.save(projectPath, selectedSkill.name, draftContent, draftEnabled);
      await reloadAfterMutation(`已保存自定义 Skill「${saved.name}」`, saved.name);
    } catch (error) {
      setStatus(errorText(error));
    }
  };

  const toggleSkill = async (skill: AgentSkillSummary) => {
    if (!skill.editable) return;
    try {
      const saved = await agentApi.skills.save(projectPath, skill.name, skill.content, !skill.enabled);
      await reloadAfterMutation(`${saved.enabled ? '已启用' : '已停用'}自定义 Skill「${saved.name}」`, saved.name);
    } catch (error) {
      setStatus(errorText(error));
    }
  };

  const removeSkill = async (skill: AgentSkillSummary) => {
    if (!skill.editable) return;
    if (!window.confirm(`确认归档删除自定义 Skill「${skill.name}」？`)) return;
    try {
      await agentApi.skills.remove(projectPath, skill.name);
      await reloadAfterMutation(`已归档删除自定义 Skill「${skill.name}」`);
    } catch (error) {
      setStatus(errorText(error));
    }
  };

  const renderSkillButton = (skill: AgentSkillSummary) => (
    <button key={`${skill.source}:${skill.name}`} type="button" onClick={() => setSelectedSkill(skill)} className={`w-full rounded-btn border-line p-2 text-left transition-colors ${selectedName === skill.name ? 'border-primary/40 bg-primary/12' : 'border-border-line/15 bg-bg-input/55 hover:border-primary/25'}`} title={skill.name}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-xs font-bold text-text-main/80">{skill.name}</div>
        <span className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black ${skill.source === 'custom' ? 'bg-amber-300/12 text-amber-100' : 'bg-violet-300/12 text-violet-100'}`}>{skill.source === 'custom' ? '自定义' : '内置'}</span>
      </div>
      <div className="mt-1 line-clamp-2 text-[10px] leading-4 text-text-main/40">{skill.error || skillDescription(skill.content)}</div>
      <div className={`mt-1.5 text-[10px] font-bold ${skill.valid ? (skill.enabled ? 'text-emerald-300' : 'text-text-main/35') : 'text-red-200/80'}`}>
        {skill.valid ? (skill.enabled ? '已启用' : '已停用') : '校验失败'}
      </div>
    </button>
  );

  return (
    <div className="grid h-[540px] min-h-0 grid-cols-[280px_1fr] gap-4">
      <div className="flex min-h-0 flex-col rounded-panel border-line border-border-line/15 bg-bg-base/45 p-3">
        <div className="rounded-btn border-line border-primary/20 bg-primary/8 px-3 py-2">
          <div className="text-xs font-black text-primary">Skills · 内置 + 自定义</div>
          <div className="mt-1 text-[10px] leading-4 text-text-main/45">内置 Skills 只读；自定义 Skills 全局共享，启用后可在 AI 对话中通过 @ 选择。</div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void importSkill()} className="agent-secondary-button">导入文件夹</button>
            <button type="button" onClick={() => void importSkillZip()} className="agent-secondary-button">导入 zip</button>
          </div>
        </div>
        <div className="mt-3 text-[10px] text-text-main/40">内置 {skills.filter(skill => skill.source === 'builtin').length} 个 · 自定义 {skills.filter(skill => skill.source === 'custom').length} 个</div>
        <label className="mt-2 block">
          <span className="sr-only">按名称搜索 Skill</span>
          <input type="search" value={query} onChange={event => setQuery(event.target.value)} placeholder="搜索 Skill 名称" className="agent-input" />
        </label>
        <div className="mt-2 min-h-0 flex-1 space-y-3 overflow-y-auto pr-1 custom-scrollbar" aria-busy={loading}>
          {loadError && (
            <div role="alert" className="rounded-btn border-line border-red-300/20 bg-red-300/8 p-3 text-[10px] text-red-100/75">
              <div>Skills 列表加载失败：{loadError}</div>
              <button type="button" onClick={() => void load()} className="mt-2 font-bold text-red-100 underline underline-offset-2">重新加载</button>
            </div>
          )}
          {loading && skills.length === 0 && (
            <div role="status" className="space-y-2 py-2" aria-label="正在加载 Skills">
              {[0, 1, 2, 3, 4].map(item => <div key={item} className="h-12 animate-pulse rounded-btn bg-bg-input/65" />)}
            </div>
          )}
          {!loading && !loadError && skills.length === 0 && (
            <div className="py-10 text-center text-xs text-text-main/35"><div className="font-bold text-text-main/50">暂未读取到 Skills</div><button type="button" onClick={() => void load()} className="mt-2 text-[10px] font-bold text-primary hover:underline">重新加载</button></div>
          )}
          {!loading && skills.length > 0 && filteredSkills.length === 0 && (
            <div className="py-10 text-center text-xs text-text-main/35">没有匹配“{query.trim()}”的 Skill</div>
          )}
          {builtinSkills.length > 0 && <div className="space-y-2"><div className="px-1 text-[9px] font-black uppercase tracking-widest text-text-main/30">内置 Skills</div>{builtinSkills.map(renderSkillButton)}</div>}
          {customSkills.length > 0 && <div className="space-y-2"><div className="px-1 text-[9px] font-black uppercase tracking-widest text-text-main/30">自定义 Skills</div>{customSkills.map(renderSkillButton)}</div>}
        </div>
      </div>
      <div className="min-h-0 space-y-3 overflow-y-auto pr-1 custom-scrollbar">
        {status && <div className="rounded-btn border-line border-primary/20 bg-primary/8 px-3 py-2 text-xs text-text-main/65">{status}</div>}
        {selectedSkill ? <>
          <div className="rounded-panel border-line border-border-line/12 bg-bg-base/35 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><div className="text-sm font-black text-text-main/80">{selectedSkill.name}</div><div className="mt-1 text-xs leading-5 text-text-main/45">{skillDescription(selectedSkill.content)}</div></div>
              <span className={`rounded-btn border-line px-2.5 py-1 text-[10px] font-bold ${selectedSkill.source === 'custom' ? 'border-amber-300/20 bg-amber-300/8 text-amber-100' : 'border-emerald-300/20 bg-emerald-300/8 text-emerald-200'}`}>{selectedSkill.source === 'custom' ? '自定义' : '产品内置'} · {selectedSkill.enabled ? '已启用' : '已停用'}</span>
            </div>
            {selectedSkill.error && <div className="mt-3 rounded-btn border-line border-red-300/20 bg-red-300/8 px-3 py-2 text-xs text-red-100/75">{selectedSkill.error}</div>}
            <div className="mt-3 truncate font-mono text-[10px] text-text-main/30">{displayAgentPath(selectedSkill.path)}</div>
          </div>
          <label className="block space-y-2"><span className="text-xs font-bold text-text-main/65">SKILL.md 内容</span><textarea value={isEditable ? draftContent : selectedSkill.content} onChange={event => setDraftContent(event.target.value)} readOnly={!isEditable} aria-readonly={!isEditable} className={`agent-textarea min-h-[360px] font-mono ${isEditable ? '' : 'cursor-default opacity-80'}`} /></label>
          {isEditable ? <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-text-main/60"><input type="checkbox" checked={draftEnabled} onChange={event => setDraftEnabled(event.target.checked)} />在 Agent 中启用，并显示在 @ 自定义 Skills</label>
            <div className="flex gap-2"><button type="button" onClick={() => void removeSkill(selectedSkill)} className="agent-secondary-button text-red-100/80">归档删除</button><button type="button" onClick={() => void toggleSkill(selectedSkill)} className="agent-secondary-button">{selectedSkill.enabled ? '停用' : '启用'}</button><button type="button" onClick={() => void saveSkill()} disabled={!dirty || !draftContent.trim()} className="agent-primary-button">保存并应用</button></div>
          </div> : <p className="text-[10px] text-text-main/35">内置 Skill 内容不可编辑；产品升级时由超级智体统一更新。</p>}
        </> : !loading && <div className="py-24 text-center text-sm text-text-main/35">请选择一个 Skill 查看内容</div>}
      </div>
    </div>
  );
}

function KmsManager({ projectPath, onRuntimeRestart }: Pick<AgentManagerModalProps, 'projectPath' | 'onRuntimeRestart'>) {
  const [bases, setBases] = useState<AgentKmsSummary[]>([]);
  const [baseName, setBaseName] = useState('');
  const [page, setPage] = useState('overview.md');
  const [content, setContent] = useState('# 知识库\n\n');
  const [active, setActive] = useState(true);
  const [status, setStatus] = useState('');

  const load = useCallback(async () => {
    try { setBases(await agentApi.kms.list(projectPath)); } catch (error) { setStatus(errorText(error)); }
  }, [projectPath]);
  useEffect(() => { void load(); }, [load]);

  const selectPage = async (base: AgentKmsSummary, pageName: string) => {
    try {
      setBaseName(base.name); setPage(pageName); setActive(base.active);
      setContent(await agentApi.kms.read(projectPath, base.name, pageName));
    } catch (error) { setStatus(errorText(error)); }
  };

  const save = async () => {
    try {
      await agentApi.kms.write(projectPath, baseName, page, content, active);
      setStatus('知识库页面已保存，正在刷新 Agent 上下文。');
      await load();
      await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };

  const importFiles = async () => {
    const selected = await open({ multiple: false, title: '选择 Markdown、文本文件或知识库目录', filters: [{ name: '知识文件', extensions: ['md', 'txt'] }] });
    if (!selected || Array.isArray(selected)) return;
    try {
      await agentApi.kms.import(projectPath, baseName, selected, active);
      await load();
      await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };

  const remove = async (base: string, pageName?: string) => {
    if (!window.confirm(pageName ? `确认删除页面「${pageName}」？` : `确认删除知识库「${base}」？`)) return;
    try {
      await agentApi.kms.remove(projectPath, base, pageName);
      await load();
      await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };

  return (
    <div className="grid min-h-[540px] grid-cols-[250px_1fr] gap-4">
      <div className="rounded-panel border-line border-border-line/15 bg-bg-base/45 p-3">
        <button onClick={() => { setBaseName(''); setPage('overview.md'); setContent('# 知识库\n\n'); setActive(true); }} className="w-full agent-primary-button">新建知识库</button>
        <div className="mt-3 space-y-3">
          {bases.map(base => (
            <div key={base.name} className="rounded-btn border-line border-border-line/15 bg-bg-input/55 p-2">
              <div className="flex items-center justify-between"><button onClick={() => { setBaseName(base.name); setActive(base.active); }} className="truncate text-xs font-bold">{base.name}</button><span className={`text-[10px] ${base.active ? 'text-emerald-300' : 'text-text-main/35'}`}>{base.active ? '启用' : '停用'}</span></div>
              <div className="mt-2 space-y-1">{base.pages.map(item => <div key={item} className="flex items-center gap-1"><button onClick={() => void selectPage(base, item)} className="min-w-0 flex-1 truncate text-left text-[10px] text-text-main/55 hover:text-primary">{item}</button><button onClick={() => void remove(base.name, item)} className="text-[10px] text-red-300/60">×</button></div>)}</div>
              <button onClick={() => void remove(base.name)} className="mt-2 text-[10px] text-red-300/70">删除知识库</button>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><label className="space-y-1"><span className="text-xs text-text-main/55">知识库名称</span><input value={baseName} onChange={event => setBaseName(event.target.value)} className="agent-input" /></label><label className="space-y-1"><span className="text-xs text-text-main/55">页面路径</span><input value={page} onChange={event => setPage(event.target.value)} placeholder="overview.md" className="agent-input" /></label></div>
        <textarea value={content} onChange={event => setContent(event.target.value)} className="agent-textarea min-h-[410px] font-mono" />
        <div className="flex items-center justify-between"><label className="flex items-center gap-2 text-xs text-text-main/60"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />在 Agent 中启用</label><div className="flex gap-2"><button onClick={() => void importFiles()} className="agent-secondary-button">导入 Markdown</button><button onClick={() => void save()} className="agent-primary-button">保存页面</button></div></div>
        {status && <div className="text-xs text-text-main/60">{status}</div>}
      </div>
    </div>
  );
}

function PromptManager({ projectPath, onRuntimeRestart }: Pick<AgentManagerModalProps, 'projectPath' | 'onRuntimeRestart'>) {
  const [prompts, setPrompts] = useState<AgentPromptInfo[]>([]);
  const [selectedName, setSelectedName] = useState('system');
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [variables, setVariables] = useState<AgentPromptVariablesInfo>({ assistantName: '', userName: '', path: '' });
  const [variableDraft, setVariableDraft] = useState({ assistantName: '', userName: '' });
  const [status, setStatus] = useState('');

  const load = useCallback(async () => {
    const [items, naming] = await Promise.all([
      agentApi.prompts.list(projectPath),
      agentApi.prompts.variables.get(projectPath),
    ]);
    setPrompts(items);
    setDrafts(previous => Object.fromEntries(items.map(item => [item.name, previous[item.name] ?? item.content])));
    setVariables(naming);
    setVariableDraft({ assistantName: naming.assistantName, userName: naming.userName });
    if (!items.some(item => item.name === 'system') && items[0]) setSelectedName(items[0].name);
  }, [projectPath]);

  useEffect(() => {
    setPrompts([]);
    setSelectedName('system');
    setDrafts({});
    setVariables({ assistantName: '', userName: '', path: '' });
    setVariableDraft({ assistantName: '', userName: '' });
    setStatus('');
    void load().catch(error => setStatus(errorText(error)));
  }, [load, projectPath]);

  const prompt = prompts.find(item => item.name === selectedName) || null;
  const content = prompt ? drafts[prompt.name] ?? prompt.content : '';
  const isDirty = Boolean(prompt && content !== prompt.content);
  const variablesDirty = variableDraft.assistantName !== variables.assistantName || variableDraft.userName !== variables.userName;
  const categories = useMemo(() => Array.from(new Set(prompts.map(item => item.category))), [prompts]);
  const unresolvedVariables = useMemo(() => {
    const names = new Set<string>();
    for (const match of content.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) {
      if ((match[1] === 'assistant_name' && !variableDraft.assistantName.trim())
        || (match[1] === 'user_name' && !variableDraft.userName.trim())
        || !['assistant_name', 'user_name'].includes(match[1])) names.add(match[1]);
    }
    return [...names];
  }, [content, variableDraft]);
  const updatePrompt = (info: AgentPromptInfo) => {
    setPrompts(previous => previous.map(item => item.name === info.name ? info : item));
    setDrafts(previous => ({ ...previous, [info.name]: info.content }));
  };

  const saveVariables = async () => {
    try {
      const naming = await agentApi.prompts.variables.save(
        projectPath,
        variableDraft.assistantName,
        variableDraft.userName,
      );
      setVariables(naming);
      setVariableDraft({ assistantName: naming.assistantName, userName: naming.userName });
      const items = await agentApi.prompts.list(projectPath);
      setPrompts(items);
      setDrafts(previous => Object.fromEntries(items.map(item => [item.name, previous[item.name] ?? item.content])));
      setStatus('全局称呼已保存，正在重新生成提示词并重启 Agent。');
      await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };

  const save = async () => {
    if (!prompt) return;
    try {
      const info = await agentApi.prompts.save(projectPath, prompt.name, content);
      updatePrompt(info); setStatus(`${info.label}已保存，正在重建 Agent 上下文。`); await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };
  const reset = async () => {
    if (!prompt || !window.confirm(`确认删除“${prompt.label}”的全局覆盖并恢复超级智体内置版本？`)) return;
    try {
      const info = await agentApi.prompts.reset(projectPath, prompt.name);
      updatePrompt(info); setStatus(`${info.label}已恢复内置版本。`); await onRuntimeRestart();
    } catch (error) { setStatus(errorText(error)); }
  };
  return (
    <div className="space-y-4 min-h-[600px]">
      <div className="space-y-3 rounded-panel border-line border-primary/15 bg-primary/5 p-4">
        <div><div className="text-sm font-black text-text-main/80">超级智体 v0.97.0 内置提示词</div><div className="mt-1 text-[10px] text-text-main/35">15 份提示词和称呼设置由软件全局共享，所有项目使用同一套配置。</div></div>
        {categories.map(category => <div key={category} className="flex items-start gap-3"><span className="w-20 shrink-0 pt-2 text-[10px] font-bold text-text-main/35">{category}</span><div className="flex flex-wrap gap-2">{prompts.filter(item => item.category === category).map(item => <button key={item.name} type="button" onClick={() => { setSelectedName(item.name); setStatus(''); }} className={`rounded-btn border-line px-3 py-2 text-xs font-bold transition-colors ${selectedName === item.name ? 'border-primary/40 bg-primary/15 text-primary' : 'border-border-line/15 bg-bg-input/45 text-text-main/55 hover:border-primary/30'}`}><span className={`mr-1.5 inline-block h-1.5 w-1.5 rounded-full ${item.usesBuiltin ? 'bg-emerald-400' : 'bg-amber-300'}`} />{item.label}{drafts[item.name] !== item.content ? ' *' : ''}</button>)}{category === '运行模板' && <button type="button" onClick={() => { setSelectedName(PROMPT_NAMING_TAB); setStatus(''); }} className={`rounded-btn border-line px-3 py-2 text-xs font-bold transition-colors ${selectedName === PROMPT_NAMING_TAB ? 'border-cyan-300/40 bg-cyan-300/12 text-cyan-200' : 'border-border-line/15 bg-bg-input/45 text-text-main/55 hover:border-cyan-300/30'}`}><span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-cyan-300" />称呼设置{variablesDirty ? ' *' : ''}</button>}</div></div>)}
      </div>
      {selectedName === PROMPT_NAMING_TAB ? <div className="rounded-panel border-line border-cyan-300/15 bg-cyan-300/5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-sm font-black text-text-main/80">称呼设置</div><div className="mt-1 text-xs text-text-main/45">设置一次后，15 份内置提示词都会使用相同的 AI 名称和用户称呼。</div></div><button type="button" onClick={() => void saveVariables()} disabled={!variablesDirty || !variableDraft.assistantName.trim() || !variableDraft.userName.trim()} className="agent-primary-button">保存并应用</button></div>
        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="space-y-2"><span className="text-xs font-bold text-text-main/65">AI 名称</span><input value={variableDraft.assistantName} maxLength={80} onChange={event => setVariableDraft(previous => ({ ...previous, assistantName: event.target.value }))} placeholder="超级智体" className="agent-input" /><span className="block text-[10px] text-text-main/35">内置字段：<code className="text-cyan-200/70">{'{{assistant_name}}'}</code></span></label>
          <label className="space-y-2"><span className="text-xs font-bold text-text-main/65">用户称呼</span><input value={variableDraft.userName} maxLength={80} onChange={event => setVariableDraft(previous => ({ ...previous, userName: event.target.value }))} placeholder="智体用户" className="agent-input" /><span className="block text-[10px] text-text-main/35">内置字段：<code className="text-cyan-200/70">{'{{user_name}}'}</code></span></label>
        </div>
        <div className="mt-5 rounded-btn border-line border-border-line/12 bg-bg-base/35 px-4 py-3 text-xs text-text-main/45"><div>作用范围：所有项目的运行模板和内置子智体提示词。</div><div className="mt-1">保存后自动重新生成全局提示词并重启当前 Agent，其他项目下次打开时自动使用。</div>{variables.path && <div className="mt-2 truncate font-mono text-[10px] text-text-main/30">全局配置：{displayAgentPath(variables.path)}</div>}</div>
      </div> : prompt ? <>
        <div className="rounded-panel border-line border-border-line/12 bg-bg-base/35 p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-sm font-black text-text-main/80">{prompt.label} <span className="ml-2 font-mono text-[10px] text-text-main/30">{prompt.name}.md</span></div><div className="mt-1 text-xs text-text-main/45">{prompt.description}</div></div><div className={`rounded-btn border-line px-2.5 py-1 text-[10px] ${prompt.usesBuiltin ? 'border-emerald-400/20 bg-emerald-400/8 text-emerald-200' : 'border-amber-300/20 bg-amber-300/8 text-amber-200'}`}>{prompt.usesBuiltin ? '内置模板' : '全局模板'}</div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[10px] text-text-main/35"><span>全局运行文件：{displayAgentPath(prompt.path)}</span><span>内置 {prompt.defaultContent.length} 字符 · 模板 {content.length} 字符 · 已渲染 {prompt.renderedContent.length} 字符{isDirty ? ' · 未保存' : ''}</span></div></div>
        <label className="block space-y-2"><span className="text-xs font-bold text-text-main/65">提示词模板内容</span><textarea value={content} onChange={event => setDrafts(previous => ({ ...previous, [prompt.name]: event.target.value }))} className="agent-textarea min-h-[360px] font-mono" /></label>
        {unresolvedVariables.length > 0 && <div className="rounded-btn border-line border-amber-300/20 bg-amber-300/8 px-3 py-2 text-xs text-amber-100/75">以下变量尚未设置或不受支持：{unresolvedVariables.map(name => `{{${name}}}`).join('、')}</div>}
        <div className="flex flex-wrap items-center justify-between gap-3"><button type="button" onClick={() => setDrafts(previous => ({ ...previous, [prompt.name]: prompt.defaultContent }))} className="agent-secondary-button">载入内置内容</button><div className="flex gap-2"><button onClick={() => void reset()} disabled={prompt.usesBuiltin} className="agent-secondary-button">删除覆盖并恢复默认</button><button onClick={() => void save()} disabled={!isDirty || !content.trim()} className="agent-primary-button">保存并应用</button></div></div>
      </> : <div className="py-24 text-center text-sm text-text-main/35">正在读取提示词列表...</div>}
      {status && <div className="text-xs text-text-main/60">{status}</div>}
    </div>
  );
}

export default function AgentManagerModal(props: AgentManagerModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);
  const sectionScope = props.section === 'skills'
    ? '超级智体 Skills · 内置只读 · 自定义全局共享'
    : `全局共享配置 · 当前运行项目：${displayAgentPath(props.projectPath)}`;

  useLayoutEffect(() => {
    previouslyFocusedRef.current = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
    closeButtonRef.current?.focus();
    return () => {
      const previous = previouslyFocusedRef.current;
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      props.onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;

    const focusable = getFocusableElements(dialogRef.current);
    if (focusable.length === 0) {
      event.preventDefault();
      dialogRef.current.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialogRef.current.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !dialogRef.current.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-bg-base/85 p-6 backdrop-blur-xl">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="agent-manager-dialog-title" tabIndex={-1} onKeyDown={handleDialogKeyDown} className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-panel border-line border-primary/25 bg-bg-panel shadow-[0_35px_120px_rgba(0,0,0,0.65)]">
        <div className="flex items-center justify-between border-b-line border-primary/15 px-5 py-4">
          <div><h3 id="agent-manager-dialog-title" className="text-base font-black tracking-widest text-text-main">{SECTION_LABELS[props.section]}</h3><p className="mt-1 max-w-3xl truncate text-[10px] text-text-main/40">{sectionScope}</p></div>
          <button ref={closeButtonRef} type="button" onClick={props.onClose} aria-label={`关闭${SECTION_LABELS[props.section]}`} className="text-2xl text-text-main/40 hover:text-text-main">×</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5 custom-scrollbar">
          {props.section === 'mcp' && <McpManager projectPath={props.projectPath} onRuntimeRestart={props.onRuntimeRestart} />}
          {props.section === 'skills' && <SkillsManager projectPath={props.projectPath} onRuntimeRestart={props.onRuntimeRestart} />}
          {props.section === 'kms' && <KmsManager projectPath={props.projectPath} onRuntimeRestart={props.onRuntimeRestart} />}
          {props.section === 'prompt' && <PromptManager projectPath={props.projectPath} onRuntimeRestart={props.onRuntimeRestart} />}
        </div>
      </div>
    </div>
  );
}
