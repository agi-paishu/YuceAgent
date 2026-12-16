import { useCallback, useMemo, useState } from 'react';
import { DEFAULT_RUNTIME_CONFIG } from '../../config/runtime';
import { useI18n } from '../../i18n';
import type { ApiConfig } from '../../types';
import WorkflowCanvas from './WorkflowCanvas';
import { runWorkflowGraph, WorkflowRunError, type WorkflowRunErrorCode } from './runtime/workflow-runner';
import { toTauriFileUrl } from '../../utils/tauri-bridge';
import { createWorkflowNodeDragPayload, WORKFLOW_NODE_DRAG_TYPE } from './workflow-dnd';
import { buildInitialWorkflowNodes, buildWorkflowNodeGroups, initialWorkflowEdges } from './workflow-node-catalog';
import type { WorkflowGraphSnapshot, WorkflowMediaResultItem } from './workflow-types';

type MiniProgramCard = {
  id: string;
  name: string;
  nodeCount: number;
  createdAt: string;
};

type WorkflowView = 'apps' | 'builder';

type WorkflowPageProps = {
  apiConfig?: ApiConfig;
};

const getWorkflowRunErrorMessage = (
  code: WorkflowRunErrorCode,
  t: ReturnType<typeof useI18n>['t'],
) => {
  const keyByCode: Record<WorkflowRunErrorCode, string> = {
    missing_api_config: 'workflow.runner.errors.missingApiConfig',
    missing_runnable_node: 'workflow.runner.errors.missingRunnableNode',
    missing_image_node: 'workflow.runner.errors.missingImageNode',
    missing_image_model: 'workflow.runner.errors.missingImageModel',
    missing_save_node: 'workflow.runner.errors.missingSaveNode',
    missing_output_dir: 'workflow.runner.errors.missingOutputDir',
    missing_prompt: 'workflow.runner.errors.missingPrompt',
    missing_text_model: 'workflow.runner.errors.missingTextModel',
    missing_analysis_instruction: 'workflow.runner.errors.missingAnalysisInstruction',
    missing_video_input: 'workflow.runner.errors.missingVideoInput',
    folder_mode_unsupported: 'workflow.runner.errors.folderModeUnsupported',
    parameter_folder_unsupported: 'workflow.runner.errors.parameterFolderUnsupported',
    webp_unsupported: 'workflow.runner.errors.webpUnsupported',
    no_success_result: 'workflow.runner.errors.noSuccessResult',
  };
  return t(keyByCode[code]);
};

export default function WorkflowPage({ apiConfig = DEFAULT_RUNTIME_CONFIG }: WorkflowPageProps) {
  const { t } = useI18n();
  const [activeView, setActiveView] = useState<WorkflowView>('apps');
  const [workflowName, setWorkflowName] = useState('');
  const [nodeSearch, setNodeSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    input: true,
    image: true,
    video: true,
    analysis: true,
    skill: true,
    output: true,
  });
  const [miniPrograms, setMiniPrograms] = useState<MiniProgramCard[]>([
    {
      id: 'demo-product-flow',
      name: t('workflow.apps.demoName'),
      nodeCount: 5,
      createdAt: t('workflow.apps.demoTime'),
    },
  ]);
  const [openedProgram, setOpenedProgram] = useState<MiniProgramCard | null>(null);
  const [workflowSnapshot, setWorkflowSnapshot] = useState<WorkflowGraphSnapshot | null>(null);
  const [isRunningWorkflow, setIsRunningWorkflow] = useState(false);
  const [workflowRunStatus, setWorkflowRunStatus] = useState(t('workflow.runner.idle'));
  const [analysisResultsByNodeId, setAnalysisResultsByNodeId] = useState<Record<string, string>>({});
  const [imageResults, setImageResults] = useState<WorkflowMediaResultItem[]>([]);
  const [imageResultsByNodeId, setImageResultsByNodeId] = useState<Record<string, WorkflowMediaResultItem[]>>({});
  const [videoResults, setVideoResults] = useState<WorkflowMediaResultItem[]>([]);

  const workflowNodes = useMemo(() => buildInitialWorkflowNodes(t, apiConfig.imageModel), [apiConfig.imageModel, t]);
  const workflowEdges = useMemo(() => initialWorkflowEdges, []);
  const nodeGroups = useMemo(() => buildWorkflowNodeGroups(t), [t]);

  const filteredNodeGroups = useMemo(() => {
    const keyword = nodeSearch.trim().toLowerCase();
    if (!keyword) return nodeGroups;
    return nodeGroups
      .map(group => ({
        ...group,
        nodes: group.nodes.filter(node =>
          node.label.toLowerCase().includes(keyword)
          || node.description.toLowerCase().includes(keyword)
          || group.title.toLowerCase().includes(keyword)
        ),
      }))
      .filter(group => group.nodes.length > 0);
  }, [nodeGroups, nodeSearch]);

  const runtimePanels = useMemo(() => [
    t('workflow.preview.productArea'),
    t('workflow.preview.promptArea'),
    t('workflow.preview.modelArea'),
    t('workflow.preview.saveArea'),
  ], [t]);

  const createMiniProgram = () => {
    const name = workflowName.trim() || t('workflow.builder.defaultName');
    const next: MiniProgramCard = {
      id: `workflow-${Date.now()}`,
      name,
      nodeCount: workflowNodes.length,
      createdAt: t('workflow.apps.justNow'),
    };
    setMiniPrograms(previous => [next, ...previous]);
    setWorkflowName('');
    setActiveView('apps');
  };

  const toggleNodeGroup = (groupId: string) => {
    setCollapsedGroups(previous => ({
      ...previous,
      [groupId]: !previous[groupId],
    }));
  };

  const handleRunWorkflow = useCallback(async () => {
    if (!workflowSnapshot || isRunningWorkflow) return;
    setIsRunningWorkflow(true);
    setAnalysisResultsByNodeId({});
    setImageResults([]);
    setImageResultsByNodeId({});
    setVideoResults([]);
    setWorkflowRunStatus(t('workflow.runner.running'));
    try {
      const result = await runWorkflowGraph(workflowSnapshot, apiConfig, {
        onTextAnalysisComplete: (nodeId, text) => {
          setAnalysisResultsByNodeId(previous => ({
            ...previous,
            [nodeId]: text,
          }));
        },
        onImageGenerationComplete: async (nodeId, nodeResult) => {
          const nextNodeResults = await Promise.all(nodeResult.results.map(async item => ({
            filePath: item.filePath,
            fileName: item.fileName,
            mimeType: item.mimeType,
            previewUrl: await toTauriFileUrl(item.filePath).catch(() => ''),
          })));
          setImageResultsByNodeId(previous => ({
            ...previous,
            [nodeId]: nextNodeResults,
          }));
        },
        onProgress: payload => {
          setWorkflowRunStatus(
            t('workflow.runner.progress')
              .replace('{completed}', String(payload.completed))
              .replace('{total}', String(payload.total))
              .replace('{success}', String(payload.success))
              .replace('{failed}', String(payload.failed)),
          );
        },
        onDebugLog: payload => {
          console.info(`[WORKFLOW RUN] [${payload.batchId}] ${payload.line}`);
        },
      });
      if (result.analysisOnly) {
        setWorkflowRunStatus(
          t('workflow.runner.analysisSuccess')
            .replace('{count}', String(result.analysisCount || 0)),
        );
        return;
      }
      const nextImageResults = await Promise.all(result.results.map(async item => ({
        filePath: item.filePath,
        fileName: item.fileName,
        mimeType: item.mimeType,
        previewUrl: await toTauriFileUrl(item.filePath).catch(() => ''),
      })));
      setImageResults(nextImageResults);
      setWorkflowRunStatus(
        t('workflow.runner.success')
          .replace('{success}', String(result.success))
          .replace('{failed}', String(result.failed))
          .replace('{dir}', result.outputDir || '-'),
      );
    } catch (error) {
      const message = error instanceof WorkflowRunError
        ? getWorkflowRunErrorMessage(error.code, t)
        : (error instanceof Error ? error.message : String(error));
      setWorkflowRunStatus(t('workflow.runner.failed').replace('{message}', message));
    } finally {
      setIsRunningWorkflow(false);
    }
  }, [
    apiConfig,
    isRunningWorkflow,
    t,
    workflowSnapshot,
  ]);

  return (
    <div className="flex-1 min-w-0 min-h-0 overflow-hidden rounded-panel border-line border-primary/18 bg-bg-panel/62 shadow-panel transition-colors" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="flex h-full min-h-0 flex-col">
        <div className="shrink-0 border-b-line border-primary/18 bg-bg-input/28 px-5 py-4 2xl:px-6 2xl:py-5">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="min-w-0 justify-self-start">
              <div className="text-ui-title-sm 2xl:text-ui-title-md font-black tracking-normal text-text-main/88">
                {t('workflow.title')}
              </div>
            </div>
            <div className="flex shrink-0 items-center justify-self-center rounded-ui-lg border-line border-border-line/12 bg-bg-input p-1.5">
              {(['apps', 'builder'] as WorkflowView[]).map(view => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setActiveView(view)}
                  className={`min-h-ui-control-md rounded-ui-md px-8 text-ui-label 2xl:text-ui-body font-black transition-all ${
                    activeView === view
                      ? 'bg-primary/16 text-primary shadow-[0_0_0_1px_rgba(var(--color-primary)/0.18)]'
                      : 'text-text-main/42 hover:bg-white/5 hover:text-text-main/72'
                  }`}
                >
                  {view === 'apps' ? t('workflow.tabs.apps') : t('workflow.tabs.builder')}
                </button>
              ))}
            </div>
            <div className="justify-self-end" />
          </div>
        </div>

        {activeView === 'apps' ? (
          <div className="min-h-0 flex-1 overflow-y-auto p-5 2xl:p-6 custom-scrollbar">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-ui-body 2xl:text-ui-title-sm font-black text-text-main/84">{t('workflow.apps.title')}</div>
                <div className="mt-1 text-ui-caption text-text-main/42">{t('workflow.apps.desc')}</div>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('builder')}
                className="min-h-ui-control-md rounded-ui-md border-line border-primary/25 bg-primary/12 px-4 text-ui-caption font-black text-primary transition-all hover:bg-primary/20"
              >
                {t('workflow.apps.create')}
              </button>
            </div>

            {miniPrograms.length === 0 ? (
              <div className="flex min-h-[360px] flex-col items-center justify-center rounded-ui-lg border-line border-dashed border-border-line/20 bg-bg-input/28 p-8 text-center">
                <div className="text-ui-body font-black text-text-main/72">{t('workflow.apps.emptyTitle')}</div>
                <div className="mt-2 max-w-md text-ui-caption leading-relaxed text-text-main/42">{t('workflow.apps.emptyDesc')}</div>
                <button
                  type="button"
                  onClick={() => setActiveView('builder')}
                  className="mt-5 min-h-ui-control-md rounded-ui-md border-line border-primary/25 bg-primary/12 px-5 text-ui-caption font-black text-primary transition-all hover:bg-primary/20"
                >
                  {t('workflow.apps.emptyAction')}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3">
                {miniPrograms.map(program => (
                  <article
                    key={program.id}
                    className="rounded-ui-lg border-line border-border-line/12 bg-bg-input/54 p-4 shadow-panel transition-all hover:border-primary/25 hover:bg-bg-input/72"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-ui-body font-black text-text-main/84">{program.name}</div>
                        <div className="mt-1 text-ui-caption text-text-main/38">{program.createdAt}</div>
                      </div>
                      <span className="shrink-0 rounded-full border-line border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-ui-micro font-black text-emerald-300">
                        {t('workflow.apps.ready')}
                      </span>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-2">
                      <div className="rounded-ui-sm bg-bg-panel/56 px-3 py-2">
                        <div className="text-ui-micro text-text-main/35">{t('workflow.apps.nodeCount')}</div>
                        <div className="mt-1 text-ui-label font-black text-text-main/78">{program.nodeCount}</div>
                      </div>
                      <div className="rounded-ui-sm bg-bg-panel/56 px-3 py-2">
                        <div className="text-ui-micro text-text-main/35">{t('workflow.apps.inputCount')}</div>
                        <div className="mt-1 text-ui-label font-black text-text-main/78">4</div>
                      </div>
                      <div className="rounded-ui-sm bg-bg-panel/56 px-3 py-2">
                        <div className="text-ui-micro text-text-main/35">{t('workflow.apps.outputCount')}</div>
                        <div className="mt-1 text-ui-label font-black text-text-main/78">2</div>
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setOpenedProgram(program)}
                        className="min-h-ui-control-sm rounded-ui-md border-line border-primary/25 bg-primary/12 px-3 text-ui-caption font-black text-primary transition-all hover:bg-primary/20"
                      >
                        {t('workflow.apps.open')}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setWorkflowName(program.name);
                          setActiveView('builder');
                        }}
                        className="min-h-ui-control-sm rounded-ui-md border-line border-border-line/15 bg-bg-panel/70 px-3 text-ui-caption font-bold text-text-main/52 transition-all hover:text-text-main/78"
                      >
                        {t('workflow.apps.edit')}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="grid flex-1 min-h-0 grid-cols-[184px_minmax(0,1fr)] 2xl:grid-cols-[200px_minmax(0,1fr)]">
            <aside className="flex min-h-0 flex-col border-r-line border-border-line/12 bg-bg-input/20 p-2.5 2xl:p-3">
              <div className="shrink-0">
                <label className="flex flex-col gap-2">
                  <span className="text-ui-caption font-black text-primary/78">{t('workflow.search.title')}</span>
                  <input
                    type="text"
                    value={nodeSearch}
                    onChange={event => setNodeSearch(event.target.value)}
                    placeholder={t('workflow.search.placeholder')}
                    className="min-h-ui-control-md rounded-ui-md border-line border-border-line/14 bg-bg-input px-3.5 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-primary/38"
                  />
                </label>
              </div>

              <div className="mt-3 min-h-0 flex-1 overflow-y-auto pr-1 custom-scrollbar">
                <div className="flex flex-col gap-2.5">
                  {filteredNodeGroups.length === 0 ? (
                    <div className="rounded-ui-md border-line border-dashed border-border-line/20 bg-bg-panel/45 px-3 py-5 text-center text-ui-caption font-bold text-text-main/38">
                      {t('workflow.search.empty')}
                    </div>
                  ) : (
                    filteredNodeGroups.map(group => {
                      const isCollapsed = !nodeSearch.trim() && collapsedGroups[group.id] === true;
                      return (
                      <section key={group.id} className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/48 p-2">
                        <button
                          type="button"
                          onClick={() => toggleNodeGroup(group.id)}
                          className="flex min-h-ui-control-sm w-full items-center justify-between gap-2 rounded-ui-sm px-1 text-left transition-all hover:bg-white/5"
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-ui-sm border-line border-border-line/12 bg-bg-input text-ui-micro font-black text-text-main/42 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}>
                              ▾
                            </span>
                            <span className="truncate text-ui-caption font-black text-text-main/76">{group.title}</span>
                          </div>
                          <div className="rounded-full border-line border-border-line/12 bg-bg-input px-1.5 py-0.5 text-[9px] font-black text-text-main/38">
                            {group.nodes.length}
                          </div>
                        </button>
                        {!isCollapsed && (
                          <div className="mt-2 grid grid-cols-1 gap-1.5">
                            {group.nodes.map(node => (
                              <button
                                key={node.kind}
                                type="button"
                                draggable
                                onDragStart={event => {
                                  event.dataTransfer.effectAllowed = 'copy';
                                  event.dataTransfer.setData(WORKFLOW_NODE_DRAG_TYPE, createWorkflowNodeDragPayload(node));
                                }}
                                className="min-h-[34px] rounded-ui-sm border-line border-border-line/12 bg-bg-input/64 px-2.5 text-left text-ui-caption font-bold text-text-main/64 transition-all hover:border-primary/25 hover:bg-primary/8 hover:text-text-main/84"
                              >
                                {node.label}
                              </button>
                            ))}
                          </div>
                        )}
                      </section>
                    );
                    })
                  )}
                </div>
              </div>

              <div className="mt-3 shrink-0 rounded-ui-lg border-line border-primary/18 bg-bg-panel/58 p-3 shadow-panel">
                <button
                  type="button"
                  onClick={handleRunWorkflow}
                  disabled={isRunningWorkflow}
                  className="mb-2 min-h-ui-control-md w-full rounded-ui-md border-line border-secondary/30 bg-secondary/16 px-4 text-ui-caption font-black text-secondary transition-all hover:bg-secondary/24"
                >
                  {isRunningWorkflow ? t('workflow.runner.runningButton') : t('workflow.builder.run')}
                </button>
                <div className="mb-2 min-h-[32px] rounded-ui-sm border-line border-border-line/10 bg-bg-input/45 px-2.5 py-1.5 text-[10px] font-bold leading-relaxed text-text-main/45">
                  {workflowRunStatus}
                </div>
                <input
                  type="text"
                  value={workflowName}
                  onChange={event => setWorkflowName(event.target.value)}
                  placeholder={t('workflow.builder.namePlaceholder')}
                  className="min-h-ui-control-md w-full rounded-ui-md border-line border-border-line/14 bg-bg-input px-2.5 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-primary/38"
                />
                <button
                  type="button"
                  onClick={createMiniProgram}
                  className="mt-2 min-h-ui-control-md w-full rounded-ui-md border-line border-primary/25 bg-primary/14 px-4 text-ui-caption font-black text-primary transition-all hover:bg-primary/22"
                >
                  {t('workflow.builder.create')}
                </button>
              </div>
            </aside>

            <main className="relative min-h-0 overflow-hidden bg-[radial-gradient(circle_at_1px_1px,rgba(var(--color-border),0.28)_1px,transparent_0)] [background-size:28px_28px]">
              <div className="absolute inset-0 bg-gradient-to-br from-primary/[0.04] via-transparent to-secondary/[0.05]" />
              <div className="relative h-full p-6 2xl:p-8">
                <div className="h-full min-h-[420px]">
                  <WorkflowCanvas
                    initialNodes={workflowNodes}
                    initialEdges={workflowEdges}
                    canvasLabels={{
                      clear: t('workflow.canvas.clear'),
                    }}
                    imageInputLabels={{
                      product: {
                        title: t('workflow.productInputSettings.title'),
                        subtitle: t('workflow.productInputSettings.subtitle'),
                        sourceMode: t('workflow.productInputSettings.sourceMode'),
                        imageMode: t('workflow.productInputSettings.imageMode'),
                        folderMode: t('workflow.productInputSettings.folderMode'),
                        maxImagesPerStyle: t('workflow.productInputSettings.maxImagesPerStyle'),
                        save: t('workflow.productInputSettings.save'),
                        close: t('workflow.productInputSettings.close'),
                        imageSummary: t('workflow.productInputSettings.imageSummary'),
                        folderSummary: t('workflow.productInputSettings.folderSummary'),
                        imageSelectedSummary: t('workflow.productInputSettings.imageSelectedSummary'),
                        folderSelectedSummary: t('workflow.productInputSettings.folderSelectedSummary'),
                        noImages: t('workflow.productInputSettings.noImages'),
                        noFolder: t('workflow.productInputSettings.noFolder'),
                        desktopOnly: t('workflow.productInputSettings.desktopOnly'),
                        settings: t('workflow.nodeActions.settings'),
                        chooseImages: t('workflow.productInputSettings.chooseImages'),
                        chooseFolder: t('workflow.productInputSettings.chooseFolder'),
                        loading: t('workflow.productInputSettings.loading'),
                        imageIndexLabel: t('workflow.productInputSettings.imageIndexLabel'),
                        removeImage: t('workflow.productInputSettings.removeImage'),
                      },
                      reference: {
                        title: t('workflow.referenceInputSettings.title'),
                        subtitle: t('workflow.referenceInputSettings.subtitle'),
                        sourceMode: t('workflow.referenceInputSettings.sourceMode'),
                        imageMode: t('workflow.referenceInputSettings.imageMode'),
                        folderMode: t('workflow.referenceInputSettings.folderMode'),
                        maxImagesPerStyle: t('workflow.referenceInputSettings.maxImagesPerStyle'),
                        save: t('workflow.referenceInputSettings.save'),
                        close: t('workflow.referenceInputSettings.close'),
                        imageSummary: t('workflow.referenceInputSettings.imageSummary'),
                        folderSummary: t('workflow.referenceInputSettings.folderSummary'),
                        imageSelectedSummary: t('workflow.referenceInputSettings.imageSelectedSummary'),
                        folderSelectedSummary: t('workflow.referenceInputSettings.folderSelectedSummary'),
                        noImages: t('workflow.referenceInputSettings.noImages'),
                        noFolder: t('workflow.referenceInputSettings.noFolder'),
                        desktopOnly: t('workflow.referenceInputSettings.desktopOnly'),
                        settings: t('workflow.nodeActions.settings'),
                        chooseImages: t('workflow.referenceInputSettings.chooseImages'),
                        chooseFolder: t('workflow.referenceInputSettings.chooseFolder'),
                        loading: t('workflow.referenceInputSettings.loading'),
                        imageIndexLabel: t('workflow.referenceInputSettings.imageIndexLabel'),
                        removeImage: t('workflow.referenceInputSettings.removeImage'),
                      },
                    }}
                    parameterInputLabels={{
                      title: t('workflow.parameterInputSettings.title'),
                      subtitle: t('workflow.parameterInputSettings.subtitle'),
                      sourceMode: t('workflow.parameterInputSettings.sourceMode'),
                      textMode: t('workflow.parameterInputSettings.textMode'),
                      folderMode: t('workflow.parameterInputSettings.folderMode'),
                      textPlaceholder: t('workflow.parameterInputSettings.textPlaceholder'),
                      save: t('workflow.parameterInputSettings.save'),
                      close: t('workflow.parameterInputSettings.close'),
                      textSummary: t('workflow.parameterInputSettings.textSummary'),
                      textFilledSummary: t('workflow.parameterInputSettings.textFilledSummary'),
                      folderSummary: t('workflow.parameterInputSettings.folderSummary'),
                      folderSelectedSummary: t('workflow.parameterInputSettings.folderSelectedSummary'),
                      noFolder: t('workflow.parameterInputSettings.noFolder'),
                      chooseFolder: t('workflow.parameterInputSettings.chooseFolder'),
                      editText: t('workflow.parameterInputSettings.editText'),
                      loading: t('workflow.parameterInputSettings.loading'),
                      desktopOnly: t('workflow.parameterInputSettings.desktopOnly'),
                      settings: t('workflow.nodeActions.settings'),
                    }}
                    nodeStatusLabels={{
                      notConfigured: t('workflow.nodeStatus.notConfigured'),
                    }}
                    textInputLabels={{
                      prompt: t('workflow.textInputSettings.prompt'),
                      textPlaceholder: t('workflow.textInputSettings.textPlaceholder'),
                      emptySummary: t('workflow.textInputSettings.emptySummary'),
                      filledSummary: t('workflow.textInputSettings.filledSummary'),
                      whiteBackgroundSummary: t('workflow.textInputSettings.whiteBackgroundSummary'),
                      clothingTryOnSummary: t('workflow.textInputSettings.clothingTryOnSummary'),
                      template: t('workflow.textInputSettings.template'),
                      manualTemplate: t('workflow.textInputSettings.manualTemplate'),
                      whiteBackgroundTemplate: t('workflow.textInputSettings.whiteBackgroundTemplate'),
                      clothingTryOnTemplate: t('workflow.textInputSettings.clothingTryOnTemplate'),
                      productName: t('workflow.textInputSettings.productName'),
                      productNamePlaceholder: t('workflow.textInputSettings.productNamePlaceholder'),
                      extraRequirements: t('workflow.textInputSettings.extraRequirements'),
                      extraRequirementsPlaceholder: t('workflow.textInputSettings.extraRequirementsPlaceholder'),
                      backgroundMode: t('workflow.textInputSettings.backgroundMode'),
                      keepBackground: t('workflow.textInputSettings.keepBackground'),
                      autoBackground: t('workflow.textInputSettings.autoBackground'),
                      poseMode: t('workflow.textInputSettings.poseMode'),
                      keepPose: t('workflow.textInputSettings.keepPose'),
                      autoPose: t('workflow.textInputSettings.autoPose'),
                      customContent: t('workflow.textInputSettings.customContent'),
                      customContentPlaceholder: t('workflow.textInputSettings.customContentPlaceholder'),
                    }}
                    videoInputLabels={{
                      douyinMode: t('workflow.videoInputSettings.douyinMode'),
                      fileMode: t('workflow.videoInputSettings.fileMode'),
                      douyinUrl: t('workflow.videoInputSettings.douyinUrl'),
                      douyinUrlPlaceholder: t('workflow.videoInputSettings.douyinUrlPlaceholder'),
                      chooseVideo: t('workflow.videoInputSettings.chooseVideo'),
                      parseVideo: t('workflow.videoInputSettings.parseVideo'),
                      loading: t('workflow.videoInputSettings.loading'),
                      noVideo: t('workflow.videoInputSettings.noVideo'),
                      preview: t('workflow.videoInputSettings.preview'),
                      parseEmptyUrl: t('workflow.videoInputSettings.parseEmptyUrl'),
                      parseSuccess: t('workflow.videoInputSettings.parseSuccess'),
                      fileSuccess: t('workflow.videoInputSettings.fileSuccess'),
                      parseFailed: t('workflow.videoInputSettings.parseFailed'),
                      douyinSummary: t('workflow.videoInputSettings.douyinSummary'),
                      fileSummary: t('workflow.videoInputSettings.fileSummary'),
                      emptySummary: t('workflow.videoInputSettings.emptySummary'),
                    }}
                    imageGenerationLabels={{
                      title: t('workflow.imageGenerateSettings.title'),
                      subtitle: t('workflow.imageGenerateSettings.subtitle'),
                      imageModel: t('workflow.imageGenerateSettings.imageModel'),
                      aspectRatio: t('workflow.imageGenerateSettings.aspectRatio'),
                      resolution: t('workflow.imageGenerateSettings.resolution'),
                      outputCount: t('workflow.imageGenerateSettings.outputCount'),
                      quality: t('workflow.imageGenerateSettings.quality'),
                      outputFormat: t('workflow.imageGenerateSettings.outputFormat'),
                      save: t('workflow.imageGenerateSettings.save'),
                      close: t('workflow.imageGenerateSettings.close'),
                      summary: t('workflow.imageGenerateSettings.summary'),
                      emptyModels: t('workflow.imageGenerateSettings.emptyModels'),
                      desktopOnly: t('workflow.imageGenerateSettings.desktopOnly'),
                      qualities: {
                        low: t('workflow.imageGenerateSettings.qualities.low'),
                        medium: t('workflow.imageGenerateSettings.qualities.medium'),
                        high: t('workflow.imageGenerateSettings.qualities.high'),
                      },
                      outputFormats: {
                        png: t('workflow.imageGenerateSettings.outputFormats.png'),
                        jpeg: t('workflow.imageGenerateSettings.outputFormats.jpeg'),
                        webp: t('workflow.imageGenerateSettings.outputFormats.webp'),
                      },
                      settings: t('workflow.nodeActions.settings'),
                      imageModels: apiConfig.imageModel,
                    }}
                    imageSmartAnalysisLabels={{
                      textModel: t('workflow.imageSmartAnalysisSettings.textModel'),
                      instruction: t('workflow.imageSmartAnalysisSettings.instruction'),
                      instructionPlaceholder: t('workflow.imageSmartAnalysisSettings.instructionPlaceholder'),
                      emptySummary: t('workflow.imageSmartAnalysisSettings.emptySummary'),
                      filledSummary: t('workflow.imageSmartAnalysisSettings.filledSummary'),
                      textModels: apiConfig.textModel,
                      resultReadySummary: t('workflow.imageSmartAnalysisSettings.resultReadySummary'),
                    }}
                    videoSmartAnalysisLabels={{
                      template: t('workflow.videoSmartAnalysisSettings.template'),
                      manualTemplate: t('workflow.videoSmartAnalysisSettings.manualTemplate'),
                      videoBreakdownTemplate: t('workflow.videoSmartAnalysisSettings.videoBreakdownTemplate'),
                      videoSceneBreakdownTemplate: t('workflow.videoSmartAnalysisSettings.videoSceneBreakdownTemplate'),
                      videoFrameBreakdownTemplate: t('workflow.videoSmartAnalysisSettings.videoFrameBreakdownTemplate'),
                      textModel: t('workflow.videoSmartAnalysisSettings.textModel'),
                      instruction: t('workflow.videoSmartAnalysisSettings.instruction'),
                      instructionPlaceholder: t('workflow.videoSmartAnalysisSettings.instructionPlaceholder'),
                      analysisMode: t('workflow.videoSmartAnalysisSettings.analysisMode'),
                      sceneMode: t('workflow.videoSmartAnalysisSettings.sceneMode'),
                      frameMode: t('workflow.videoSmartAnalysisSettings.frameMode'),
                      customMode: t('workflow.videoSmartAnalysisSettings.customMode'),
                      frameInterval: t('workflow.videoSmartAnalysisSettings.frameInterval'),
                      detailLevel: t('workflow.videoSmartAnalysisSettings.detailLevel'),
                      conciseDetail: t('workflow.videoSmartAnalysisSettings.conciseDetail'),
                      standardDetail: t('workflow.videoSmartAnalysisSettings.standardDetail'),
                      fullDetail: t('workflow.videoSmartAnalysisSettings.fullDetail'),
                      dimensions: t('workflow.videoSmartAnalysisSettings.dimensions'),
                      dimensionLabels: {
                        basic: t('workflow.videoSmartAnalysisSettings.dimensionBasic'),
                        scene: t('workflow.videoSmartAnalysisSettings.dimensionScene'),
                        lighting: t('workflow.videoSmartAnalysisSettings.dimensionLighting'),
                        people: t('workflow.videoSmartAnalysisSettings.dimensionPeople'),
                        product: t('workflow.videoSmartAnalysisSettings.dimensionProduct'),
                        camera: t('workflow.videoSmartAnalysisSettings.dimensionCamera'),
                        speech: t('workflow.videoSmartAnalysisSettings.dimensionSpeech'),
                        screenText: t('workflow.videoSmartAnalysisSettings.dimensionScreenText'),
                        rhythm: t('workflow.videoSmartAnalysisSettings.dimensionRhythm'),
                        emotion: t('workflow.videoSmartAnalysisSettings.dimensionEmotion'),
                      },
                      customRequirement: t('workflow.videoSmartAnalysisSettings.customRequirement'),
                      customRequirementPlaceholder: t('workflow.videoSmartAnalysisSettings.customRequirementPlaceholder'),
                      customDimensions: t('workflow.videoSmartAnalysisSettings.customDimensions'),
                      customDimensionKey: t('workflow.videoSmartAnalysisSettings.customDimensionKey'),
                      customDimensionLabel: t('workflow.videoSmartAnalysisSettings.customDimensionLabel'),
                      customDimensionDescription: t('workflow.videoSmartAnalysisSettings.customDimensionDescription'),
                      addCustomDimension: t('workflow.videoSmartAnalysisSettings.addCustomDimension'),
                      removeCustomDimension: t('workflow.videoSmartAnalysisSettings.removeCustomDimension'),
                      emptyCustomDimensions: t('workflow.videoSmartAnalysisSettings.emptyCustomDimensions'),
                      emptySummary: t('workflow.videoSmartAnalysisSettings.emptySummary'),
                      filledSummary: t('workflow.videoSmartAnalysisSettings.filledSummary'),
                      textModels: apiConfig.textModel,
                      resultReadySummary: t('workflow.videoSmartAnalysisSettings.resultReadySummary'),
                    }}
                    storyboardPromptLabels={{
                      textModel: t('workflow.storyboardPromptSettings.textModel'),
                      durationSeconds: t('workflow.storyboardPromptSettings.durationSeconds'),
                      durationSecondsPlaceholder: t('workflow.storyboardPromptSettings.durationSecondsPlaceholder'),
                      speechMode: t('workflow.storyboardPromptSettings.speechMode'),
                      narrationMode: t('workflow.storyboardPromptSettings.narrationMode'),
                      dialogueMode: t('workflow.storyboardPromptSettings.dialogueMode'),
                      customContent: t('workflow.storyboardPromptSettings.customContent'),
                      customContentPlaceholder: t('workflow.storyboardPromptSettings.customContentPlaceholder'),
                      emptySummary: t('workflow.storyboardPromptSettings.emptySummary'),
                      filledSummary: t('workflow.storyboardPromptSettings.filledSummary'),
                      textModels: apiConfig.textModel,
                      resultReadySummary: t('workflow.storyboardPromptSettings.resultReadySummary'),
                    }}
                    videoReplicationLabels={{
                      textModel: t('workflow.videoReplicationSettings.textModel'),
                      durationSeconds: t('workflow.videoReplicationSettings.durationSeconds'),
                      durationSecondsPlaceholder: t('workflow.videoReplicationSettings.durationSecondsPlaceholder'),
                      shotCount: t('workflow.videoReplicationSettings.shotCount'),
                      shotCountPlaceholder: t('workflow.videoReplicationSettings.shotCountPlaceholder'),
                      granularity: t('workflow.videoReplicationSettings.granularity'),
                      granularityScene: t('workflow.videoReplicationSettings.granularityScene'),
                      granularityShot: t('workflow.videoReplicationSettings.granularityShot'),
                      granularityFrame: t('workflow.videoReplicationSettings.granularityFrame'),
                      detailLevel: t('workflow.videoReplicationSettings.detailLevel'),
                      detailStandard: t('workflow.videoReplicationSettings.detailStandard'),
                      detailFull: t('workflow.videoReplicationSettings.detailFull'),
                      outputLanguage: t('workflow.videoReplicationSettings.outputLanguage'),
                      languageZh: t('workflow.videoReplicationSettings.languageZh'),
                      languageEn: t('workflow.videoReplicationSettings.languageEn'),
                      languageSource: t('workflow.videoReplicationSettings.languageSource'),
                      subtitleMode: t('workflow.videoReplicationSettings.subtitleMode'),
                      subtitleFull: t('workflow.videoReplicationSettings.subtitleFull'),
                      subtitleSummary: t('workflow.videoReplicationSettings.subtitleSummary'),
                      subtitleIgnore: t('workflow.videoReplicationSettings.subtitleIgnore'),
                      audioMode: t('workflow.videoReplicationSettings.audioMode'),
                      audioFull: t('workflow.videoReplicationSettings.audioFull'),
                      audioSpeech: t('workflow.videoReplicationSettings.audioSpeech'),
                      audioIgnore: t('workflow.videoReplicationSettings.audioIgnore'),
                      keepCharacterConsistency: t('workflow.videoReplicationSettings.keepCharacterConsistency'),
                      keepStyleConsistency: t('workflow.videoReplicationSettings.keepStyleConsistency'),
                      keepProductConsistency: t('workflow.videoReplicationSettings.keepProductConsistency'),
                      includeCameraMotion: t('workflow.videoReplicationSettings.includeCameraMotion'),
                      includeTransition: t('workflow.videoReplicationSettings.includeTransition'),
                      includeNegativePrompt: t('workflow.videoReplicationSettings.includeNegativePrompt'),
                      negativeConstraints: t('workflow.videoReplicationSettings.negativeConstraints'),
                      negativeConstraintsPlaceholder: t('workflow.videoReplicationSettings.negativeConstraintsPlaceholder'),
                      customContent: t('workflow.videoReplicationSettings.customContent'),
                      customContentPlaceholder: t('workflow.videoReplicationSettings.customContentPlaceholder'),
                      outputPreview: t('workflow.videoReplicationSettings.outputPreview'),
                      emptySummary: t('workflow.videoReplicationSettings.emptySummary'),
                      filledSummary: t('workflow.videoReplicationSettings.filledSummary'),
                      textModels: apiConfig.textModel,
                      resultReadySummary: t('workflow.videoReplicationSettings.resultReadySummary'),
                    }}
                    textResultLabels={{
                      result: t('workflow.textResultSettings.result'),
                      placeholder: t('workflow.textResultSettings.placeholder'),
                      emptySummary: t('workflow.textResultSettings.emptySummary'),
                      filledSummary: t('workflow.textResultSettings.filledSummary'),
                    }}
                    videoAnalysisResultLabels={{
                      result: t('workflow.videoAnalysisResultSettings.result'),
                      placeholder: t('workflow.videoAnalysisResultSettings.placeholder'),
                      rawResult: t('workflow.videoAnalysisResultSettings.rawResult'),
                      parseFailed: t('workflow.videoAnalysisResultSettings.parseFailed'),
                      empty: t('workflow.videoAnalysisResultSettings.empty'),
                      emptySummary: t('workflow.videoAnalysisResultSettings.emptySummary'),
                      filledSummary: t('workflow.videoAnalysisResultSettings.filledSummary'),
                      edit: t('workflow.videoAnalysisResultSettings.edit'),
                      preview: t('workflow.videoAnalysisResultSettings.preview'),
                      save: t('workflow.videoAnalysisResultSettings.save'),
                      saved: t('workflow.videoAnalysisResultSettings.saved'),
                    }}
                    imageResultLabels={{
                      result: t('workflow.imageResultSettings.result'),
                      placeholder: t('workflow.imageResultSettings.placeholder'),
                      emptySummary: t('workflow.imageResultSettings.emptySummary'),
                      filledSummary: t('workflow.imageResultSettings.filledSummary'),
                    }}
                    videoResultLabels={{
                      result: t('workflow.videoResultSettings.result'),
                      placeholder: t('workflow.videoResultSettings.placeholder'),
                      emptySummary: t('workflow.videoResultSettings.emptySummary'),
                      filledSummary: t('workflow.videoResultSettings.filledSummary'),
                    }}
                    saveFileLabels={{
                      savePath: t('workflow.saveFileSettings.savePath'),
                      chooseFolder: t('workflow.saveFileSettings.chooseFolder'),
                      loading: t('workflow.saveFileSettings.loading'),
                      emptySummary: t('workflow.saveFileSettings.emptySummary'),
                      imageModeSummary: t('workflow.saveFileSettings.imageModeSummary'),
                      folderModeSummary: t('workflow.saveFileSettings.folderModeSummary'),
                      currentFolderStrategy: t('workflow.saveFileSettings.currentFolderStrategy'),
                      styleFolderStrategy: t('workflow.saveFileSettings.styleFolderStrategy'),
                    }}
                    analysisResultsByNodeId={analysisResultsByNodeId}
                    imageResults={imageResults}
                    imageResultsByNodeId={imageResultsByNodeId}
                    videoResults={videoResults}
                    onGraphChange={setWorkflowSnapshot}
                  />
                </div>
              </div>
            </main>
          </div>
        )}
      </div>

      {openedProgram && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/58 px-4 py-6"
          onClick={() => setOpenedProgram(null)}
          role="dialog"
          aria-modal="true"
          aria-label={t('workflow.window.title')}
        >
          <div
            className="w-full max-w-3xl rounded-panel border-line border-primary/22 bg-bg-panel p-5 shadow-2xl"
            style={{ backdropFilter: 'var(--panel-blur)' }}
            onClick={event => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b-line border-border-line/12 pb-4">
              <div className="min-w-0">
                <div className="truncate text-ui-title-sm font-black text-text-main/88">{openedProgram.name}</div>
                <div className="mt-1 text-ui-caption text-text-main/42">{t('workflow.window.desc')}</div>
              </div>
              <button
                type="button"
                onClick={() => setOpenedProgram(null)}
                className="min-h-ui-control-sm w-9 rounded-ui-md border-line border-border-line/15 bg-bg-input text-ui-body font-black text-text-main/48 transition-all hover:text-text-main/78"
                aria-label={t('workflow.window.close')}
              >
                ×
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3">
              {runtimePanels.map(label => (
                <div key={label} className="min-h-[104px] rounded-ui-md border-line border-border-line/12 bg-bg-input/52 p-4">
                  <div className="text-ui-caption font-black text-text-main/70">{label}</div>
                  <div className="mt-2 text-ui-micro leading-relaxed text-text-main/38">{t('workflow.window.placeholder')}</div>
                </div>
              ))}
            </div>
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="min-h-ui-control-md rounded-ui-md border-line border-primary/25 bg-primary/12 px-5 text-ui-caption font-black text-primary opacity-70"
              >
                {t('workflow.window.run')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
