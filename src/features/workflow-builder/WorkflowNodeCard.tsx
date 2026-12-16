import { Handle, Position, type NodeProps } from '@xyflow/react';
import { DEFAULT_ANALYZE_PROMPT } from '../../components/video/prompts';
import { buildVideoSmartAnalysisPrompt } from './nodes/analysis/video-smart-analysis/video-smart-analysis-utils';
import VideoAnalysisResultView from './nodes/output/video-analysis-result/VideoAnalysisResultView';
import { buildWorkflowHandleId, WORKFLOW_PORT_COLORS } from './workflow-ports';
import type {
  WorkflowCanvasNode,
  WorkflowImageGenerationConfig,
  WorkflowPort,
  WorkflowPortDirection,
  WorkflowTextTemplateId,
  WorkflowVideoSmartAnalysisDetailLevel,
  WorkflowVideoSmartAnalysisDimensionId,
  WorkflowVideoSmartAnalysisTemplateId,
} from './workflow-types';

const nodeAccentClass = (accent: WorkflowCanvasNode['data']['accent']) => {
  if (accent === 'secondary') return 'border-secondary/24 bg-secondary/[0.07] text-secondary shadow-secondary/10';
  if (accent === 'tertiary') return 'border-tertiary/24 bg-tertiary/[0.07] text-tertiary shadow-tertiary/10';
  return 'border-primary/24 bg-primary/[0.07] text-primary shadow-primary/10';
};

const portTop = (index: number, total: number) => `${((index + 1) / (total + 1)) * 100}%`;

const videoAnalysisDimensionIds: WorkflowVideoSmartAnalysisDimensionId[] = [
  'basic',
  'scene',
  'lighting',
  'people',
  'product',
  'camera',
  'speech',
  'screenText',
  'rhythm',
  'emotion',
];

const renderPortHandles = (
  ports: WorkflowPort[],
  direction: WorkflowPortDirection,
) => {
  const filteredPorts = ports.filter(port => port.direction === direction);
  const isInput = direction === 'input';
  return filteredPorts.map((port, index) => {
    const color = WORKFLOW_PORT_COLORS[port.type];
    return (
      <div
        key={`${direction}-${port.type}-${port.id}`}
        className={`pointer-events-none absolute z-40 ${isInput ? 'left-[-10px]' : 'right-[-10px]'}`}
        style={{ top: portTop(index, filteredPorts.length), transform: 'translateY(-50%)' }}
      >
        <Handle
          id={buildWorkflowHandleId(direction, port.type, port.id)}
          type={isInput ? 'target' : 'source'}
          position={isInput ? Position.Left : Position.Right}
          isConnectable
          className="!pointer-events-auto !relative !left-auto !right-auto !top-auto !z-50 !h-[26px] !w-[26px] !translate-x-0 !translate-y-0 !rounded-full !border-[3px]"
          style={{
            borderColor: color.stroke,
            background: color.fill,
            boxShadow: `0 0 18px ${color.shadow}`,
          }}
        />
        <span
          className={`absolute top-[calc(100%+6px)] whitespace-nowrap rounded-full border-line px-1.5 py-0.5 text-[10px] font-black leading-none ${isInput ? 'right-0' : 'left-0'}`}
          style={{
            borderColor: `${color.stroke}55`,
            background: `${color.fill}dd`,
            color: color.stroke,
          }}
        >
          {port.label || color.label}
        </span>
      </div>
    );
  });
};

export default function WorkflowNodeCard({ id, data, selected }: NodeProps<WorkflowCanvasNode>) {
  const isImageGenerationNode = data.kind === 'image.generate';
  const isImageSmartAnalysisNode = data.kind === 'analysis.image';
  const isVideoSmartAnalysisNode = data.kind === 'analysis.video';
  const isStoryboardPromptNode = data.kind === 'analysis.storyboardPrompt';
  const isVideoReplicationNode = data.kind === 'skill.videoReplication';
  const isTextResultNode = data.kind === 'output.textResult';
  const isImageResultNode = data.kind === 'output.imageResult';
  const isVideoResultNode = data.kind === 'output.videoResult';
  const isVideoAnalysisResultNode = data.kind === 'output.videoAnalysisResult';
  const isVideoInputNode = data.kind === 'input.video';
  const isTextInputNode = data.kind === 'prompt.text';
  const nodeSizeClass = isImageGenerationNode
    ? 'min-h-[430px] w-[360px]'
    : isVideoSmartAnalysisNode
      ? 'min-h-[610px] w-[380px]'
    : isVideoReplicationNode
      ? 'min-h-[820px] w-[410px]'
    : (isImageSmartAnalysisNode || isStoryboardPromptNode)
      ? 'min-h-[390px] w-[330px]'
      : (isTextResultNode || isImageResultNode || isVideoResultNode)
        ? 'min-h-[340px] w-[330px]'
      : isVideoAnalysisResultNode
      ? 'min-h-[760px] w-[390px]'
      : isVideoInputNode
      ? 'w-[300px]'
      : isTextInputNode
      ? 'w-[310px]'
      : 'w-[230px]';
  const ports = data.ports || [];
  const textTemplateOptions: Array<{ id: WorkflowTextTemplateId; label: string }> = data.textInputLabels
    ? [
        { id: 'manual', label: data.textInputLabels.manualTemplate },
        { id: 'whiteBackground', label: data.textInputLabels.whiteBackgroundTemplate },
        { id: 'clothingTryOn', label: data.textInputLabels.clothingTryOnTemplate },
      ]
    : [];

  return (
    <div
      className={`relative ${nodeSizeClass} rounded-ui-lg border-line p-4 shadow-panel transition-all duration-200 ${nodeAccentClass(data.accent)} ${
        selected ? 'scale-[1.015] border-primary/70 bg-primary/[0.12] ring-2 ring-primary/55 shadow-[0_0_0_1px_rgba(var(--color-primary),0.22),0_0_30px_rgba(var(--color-primary),0.18)]' : 'hover:border-primary/35 hover:bg-bg-input/72'
      }`}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden rounded-ui-lg">
        <div className="absolute inset-0 bg-[linear-gradient(135deg,rgba(var(--color-primary),0.14),transparent_34%,rgba(255,255,255,0.035)_48%,transparent_62%)] opacity-80" />
      </div>
      <div className="pointer-events-none absolute left-0 top-0 h-8 w-8 border-l-2 border-t-2 border-current/35" />
      <div className="pointer-events-none absolute bottom-0 right-0 h-8 w-8 border-b-2 border-r-2 border-current/28" />
      {selected && (
        <div className="pointer-events-none absolute inset-x-3 top-0 h-px bg-gradient-to-r from-transparent via-current/80 to-transparent" />
      )}
      {renderPortHandles(ports, 'input')}
      {renderPortHandles(ports, 'output')}
      <div className="relative flex items-center justify-between gap-2">
        <span className="rounded-full border-line border-current/24 bg-bg-panel/58 px-2.5 py-1 text-ui-micro font-black opacity-85 shadow-[inset_0_0_10px_rgba(255,255,255,0.035)]">
          {data.groupId}
        </span>
        <div className="flex items-center gap-1.5">
          {data.onOpenSettings && (
            <button
              type="button"
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                data.onOpenSettings?.(id);
              }}
              className="nodrag nopan rounded-full border-line border-primary/30 bg-primary/14 px-2.5 py-1 text-ui-micro font-black text-primary transition-all hover:bg-primary/24"
            >
              {data.settingsLabel}
            </button>
          )}
          <span className={`rounded-full border-line px-2.5 py-1 text-ui-micro font-black ${
            data.configured
              ? 'border-emerald-400/25 bg-emerald-500/10 text-emerald-300'
              : 'border-border-line/12 bg-bg-panel/45 text-text-main/38'
          }`}>
            {data.configured ? '✓' : '!'}
          </span>
        </div>
      </div>
      <div className="relative mt-4 text-ui-body 2xl:text-ui-title-sm font-black text-text-main/90">{data.label}</div>
      <div className="relative mt-2 line-clamp-2 text-ui-caption leading-relaxed text-text-main/48">
        {data.description}
      </div>
      <div className="relative mt-3 rounded-ui-sm border-line border-border-line/12 bg-bg-panel/52 px-3 py-2 text-ui-caption font-bold text-text-main/48 shadow-[inset_0_0_16px_rgba(255,255,255,0.025)]">
        {data.summary}
      </div>
      {data.nodeModeLabel && (
        <div className="relative mt-2 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-ui-sm border-line border-primary/14 bg-bg-input/48 px-3 py-2.5">
          <span className="rounded-full border-line border-primary/24 bg-primary/12 px-2.5 py-1 text-ui-micro font-black text-primary">
            {data.nodeModeLabel}
          </span>
          <span className="truncate text-ui-caption font-bold text-text-main/46">
            {data.nodeInputMetaLabel}
          </span>
        </div>
      )}
      {data.previewImageUrls && data.previewImageUrls.length > 0 && (
        <div className="relative mt-3 grid grid-cols-5 gap-1.5">
          {data.previewImageUrls.slice(0, 5).map((url, index) => (
            <div
              key={`${url}-${index}`}
              className="min-w-0"
            >
              <div className="relative mx-auto h-8 w-8 overflow-hidden rounded-ui-sm border-line border-border-line/12 bg-bg-input">
                <img
                  src={url}
                  alt=""
                  className="h-full w-full object-cover"
                  draggable={false}
                />
                {data.onRemovePreviewImage && (
                  <button
                    type="button"
                    title={data.removeImageLabel}
                    aria-label={data.removeImageLabel}
                    onPointerDown={event => event.stopPropagation()}
                    onClick={event => {
                      event.stopPropagation();
                      data.onRemovePreviewImage?.(id, index);
                    }}
                    className="nodrag nopan absolute right-0 top-0 flex h-3.5 w-3.5 items-center justify-center rounded-bl-ui-sm bg-black/70 text-[9px] font-black leading-none text-white transition-all hover:bg-red-500"
                  >
                    ×
                  </button>
                )}
              </div>
              <div className="mt-1 truncate text-center text-[9px] font-bold leading-none text-text-main/38">
                {(data.previewImageIndexLabel || '{index}').replace('{index}', String(index + 1))}
              </div>
            </div>
          ))}
        </div>
      )}
      {data.textInputConfig && data.textInputLabels && data.onTextInputConfigChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-secondary/18 bg-bg-input/50 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <div className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.template}</span>
            <select
              value={data.textInputConfig.templateId || 'manual'}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onTextInputConfigChange?.(id, { templateId: event.target.value as WorkflowTextTemplateId })}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-secondary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-secondary/48"
            >
              {textTemplateOptions.map(option => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          {data.textInputConfig.templateId === 'whiteBackground' ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.productName}</span>
                <input
                  type="text"
                  value={data.textInputConfig.whiteBackground?.productName || ''}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => event.stopPropagation()}
                  onChange={event => data.onTextInputConfigChange?.(id, { whiteBackground: { productName: event.target.value } })}
                  placeholder={data.textInputLabels.productNamePlaceholder}
                  className="min-h-ui-control-sm rounded-ui-sm border-line border-secondary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-secondary/42"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.extraRequirements}</span>
                <textarea
                  value={data.textInputConfig.whiteBackground?.extraRequirements || ''}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => event.stopPropagation()}
                  onChange={event => data.onTextInputConfigChange?.(id, { whiteBackground: { extraRequirements: event.target.value } })}
                  placeholder={data.textInputLabels.extraRequirementsPlaceholder}
                  rows={3}
                  className="min-h-[72px] resize-none rounded-ui-sm border-line border-secondary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-secondary/42"
                />
              </label>
            </>
          ) : data.textInputConfig.templateId === 'clothingTryOn' ? (
            <>
              <label className="flex flex-col gap-1.5">
                <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.productName}</span>
                <input
                  type="text"
                  value={data.textInputConfig.clothingTryOn?.productName || ''}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => event.stopPropagation()}
                  onChange={event => data.onTextInputConfigChange?.(id, { clothingTryOn: { productName: event.target.value } })}
                  placeholder={data.textInputLabels.productNamePlaceholder}
                  className="min-h-ui-control-sm rounded-ui-sm border-line border-secondary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-secondary/42"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.backgroundMode}</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { mode: 'keep' as const, label: data.textInputLabels.keepBackground },
                      { mode: 'auto' as const, label: data.textInputLabels.autoBackground },
                    ].map(option => (
                      <button
                        key={option.mode}
                        type="button"
                        onPointerDown={event => event.stopPropagation()}
                        onClick={event => {
                          event.stopPropagation();
                          data.onTextInputConfigChange?.(id, { clothingTryOn: { backgroundMode: option.mode } });
                        }}
                        className={`min-h-[30px] rounded-ui-sm border-line px-1.5 text-[10px] font-black transition-all ${
                          data.textInputConfig?.clothingTryOn?.backgroundMode === option.mode
                            ? 'border-secondary/48 bg-secondary/20 text-secondary'
                            : 'border-border-line/12 bg-bg-panel/62 text-text-main/48 hover:border-secondary/24'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.poseMode}</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { mode: 'keep' as const, label: data.textInputLabels.keepPose },
                      { mode: 'auto' as const, label: data.textInputLabels.autoPose },
                    ].map(option => (
                      <button
                        key={option.mode}
                        type="button"
                        onPointerDown={event => event.stopPropagation()}
                        onClick={event => {
                          event.stopPropagation();
                          data.onTextInputConfigChange?.(id, { clothingTryOn: { poseMode: option.mode } });
                        }}
                        className={`min-h-[30px] rounded-ui-sm border-line px-1.5 text-[10px] font-black transition-all ${
                          data.textInputConfig?.clothingTryOn?.poseMode === option.mode
                            ? 'border-secondary/48 bg-secondary/20 text-secondary'
                            : 'border-border-line/12 bg-bg-panel/62 text-text-main/48 hover:border-secondary/24'
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-ui-caption font-black text-text-main/62">{data.textInputLabels.customContent}</span>
                <textarea
                  value={data.textInputConfig.clothingTryOn?.customContent || ''}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => event.stopPropagation()}
                  onChange={event => data.onTextInputConfigChange?.(id, { clothingTryOn: { customContent: event.target.value } })}
                  placeholder={data.textInputLabels.customContentPlaceholder}
                  rows={3}
                  className="min-h-[72px] resize-none rounded-ui-sm border-line border-secondary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-secondary/42"
                />
              </label>
            </>
          ) : (
            <textarea
              value={data.textInputConfig.textValue || ''}
              onChange={event => data.onTextInputConfigChange?.(id, { textValue: event.target.value })}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              placeholder={data.textInputLabels.textPlaceholder}
              rows={4}
              className="min-h-[92px] w-full resize-none rounded-ui-md border-line border-secondary/16 bg-bg-panel/68 px-3 py-2.5 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-secondary/42"
            />
          )}
        </div>
      )}
      {data.onInlineTextChange && (
        <textarea
          value={data.inlineTextValue || ''}
          onChange={event => data.onInlineTextChange?.(id, event.target.value)}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          placeholder={data.inlineTextPlaceholder}
          rows={4}
          className="nodrag nopan relative mt-3 min-h-[92px] w-full resize-none rounded-ui-md border-line border-primary/16 bg-bg-input/62 px-3 py-2.5 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-primary/42"
        />
      )}
      {data.videoInputConfig && data.videoInputLabels && data.onVideoInputChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { mode: 'douyin' as const, label: data.videoInputLabels.douyinMode },
              { mode: 'file' as const, label: data.videoInputLabels.fileMode },
            ].map(option => (
              <button
                key={option.mode}
                type="button"
                onPointerDown={event => event.stopPropagation()}
                onClick={event => {
                  event.stopPropagation();
                  data.onVideoInputChange?.(id, { sourceMode: option.mode });
                }}
                className={`min-h-[32px] rounded-ui-sm border-line px-2 text-ui-micro font-black transition-all ${
                  data.videoInputConfig?.sourceMode === option.mode
                    ? 'border-tertiary/45 bg-tertiary/18 text-tertiary shadow-[0_0_14px_rgba(var(--color-tertiary),0.16)]'
                    : 'border-border-line/12 bg-bg-panel/62 text-text-main/48 hover:border-tertiary/24 hover:text-text-main/78'
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          {data.videoInputConfig.sourceMode === 'douyin' ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoInputLabels.douyinUrl}</span>
              <input
                type="text"
                value={data.videoInputConfig.douyinUrl || ''}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoInputChange?.(id, {
                  douyinUrl: event.target.value,
                  parsedVideoPath: '',
                  parsedVideoFileName: '',
                })}
                placeholder={data.videoInputLabels.douyinUrlPlaceholder}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
              />
            </label>
          ) : (
            <div className="rounded-ui-sm border-line border-border-line/12 bg-bg-panel/54 px-3 py-2 text-ui-caption font-bold text-text-main/48">
              <div className="truncate">
                {data.videoInputConfig.videoFilePath || data.videoInputLabels.noVideo}
              </div>
            </div>
          )}
          {data.onPrimaryAction && (
            <button
              type="button"
              disabled={data.primaryActionBusy}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => {
                event.stopPropagation();
                data.onPrimaryAction?.(id);
              }}
              className="nodrag nopan min-h-ui-control-sm w-full rounded-ui-md border-line border-tertiary/30 bg-tertiary/14 px-3 text-ui-caption font-black text-tertiary transition-all hover:bg-tertiary/24 disabled:cursor-wait disabled:opacity-55"
            >
              {data.primaryActionBusy ? data.primaryActionBusyLabel : data.primaryActionLabel}
            </button>
          )}
          {data.videoStatusLabel && (
            <div className={`rounded-ui-sm border-line px-3 py-2 text-ui-caption font-bold ${
              data.videoStatusKind === 'error'
                ? 'border-red-400/22 bg-red-500/10 text-red-200'
                : data.videoStatusKind === 'success'
                  ? 'border-emerald-400/22 bg-emerald-500/10 text-emerald-200'
                  : 'border-tertiary/18 bg-tertiary/10 text-tertiary'
            }`}>
              {data.videoStatusLabel}
            </div>
          )}
          {data.videoPreviewUrl && (
            <div className="overflow-hidden rounded-ui-sm border-line border-tertiary/18 bg-black/70">
              <div className="border-b-line border-white/10 px-2.5 py-1 text-[10px] font-black text-tertiary">
                {data.videoInputLabels.preview}
              </div>
              <div className="h-[150px] w-full bg-black">
                <video
                  src={data.videoPreviewUrl}
                  controls
                  muted
                  className="block h-full w-full bg-black object-contain"
                />
              </div>
            </div>
          )}
        </div>
      )}
      {data.imageSmartAnalysisConfig && data.imageSmartAnalysisLabels && data.onImageSmartAnalysisChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.imageSmartAnalysisLabels.textModel}</span>
            <select
              value={data.imageSmartAnalysisConfig.textModel}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onImageSmartAnalysisChange?.(id, { textModel: event.target.value })}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-tertiary/42"
            >
              {(data.imageSmartAnalysisTextModelOptions || []).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.imageSmartAnalysisLabels.instruction}</span>
            <textarea
              value={data.imageSmartAnalysisConfig.instruction || ''}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onImageSmartAnalysisChange?.(id, { instruction: event.target.value })}
              placeholder={data.imageSmartAnalysisLabels.instructionPlaceholder}
              rows={4}
              className="min-h-[92px] resize-none rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
            />
          </label>
        </div>
      )}
      {data.videoSmartAnalysisConfig && data.videoSmartAnalysisLabels && data.onVideoSmartAnalysisChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.template}</span>
            <select
              value={data.videoSmartAnalysisConfig.templateId || 'manual'}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => {
                const templateId = event.target.value as WorkflowVideoSmartAnalysisTemplateId;
                data.onVideoSmartAnalysisChange?.(id, {
                  templateId,
                  analysisMode: templateId === 'videoFrameBreakdown' ? 'frame' : 'scene',
                  instruction: templateId !== 'manual'
                    ? DEFAULT_ANALYZE_PROMPT
                    : '',
                });
              }}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-tertiary/42"
            >
              <option value="manual">{data.videoSmartAnalysisLabels.manualTemplate}</option>
              <option value="videoSceneBreakdown">{data.videoSmartAnalysisLabels.videoSceneBreakdownTemplate}</option>
              <option value="videoFrameBreakdown">{data.videoSmartAnalysisLabels.videoFrameBreakdownTemplate}</option>
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.textModel}</span>
            <select
              value={data.videoSmartAnalysisConfig.textModel}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onVideoSmartAnalysisChange?.(id, { textModel: event.target.value })}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-tertiary/42"
            >
              {(data.videoSmartAnalysisTextModelOptions || []).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>
          {(data.videoSmartAnalysisConfig.templateId || 'manual') !== 'manual' && (
          <div className={`grid gap-2 ${(data.videoSmartAnalysisConfig.templateId || 'manual') === 'videoFrameBreakdown' ? 'grid-cols-[1fr_1fr]' : 'grid-cols-1'}`}>
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.detailLevel}</span>
              <select
                value={data.videoSmartAnalysisConfig.detailLevel || 'full'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoSmartAnalysisChange?.(id, {
                  detailLevel: event.target.value as WorkflowVideoSmartAnalysisDetailLevel,
                })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-tertiary/42"
              >
                <option value="concise">{data.videoSmartAnalysisLabels.conciseDetail}</option>
                <option value="standard">{data.videoSmartAnalysisLabels.standardDetail}</option>
                <option value="full">{data.videoSmartAnalysisLabels.fullDetail}</option>
              </select>
            </label>
            {(data.videoSmartAnalysisConfig.templateId || 'manual') === 'videoFrameBreakdown' && (
              <label className="flex flex-col gap-1.5">
                <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.frameInterval}</span>
                <input
                  value={data.videoSmartAnalysisConfig.frameIntervalSeconds || '3'}
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => event.stopPropagation()}
                  onChange={event => data.onVideoSmartAnalysisChange?.(id, { frameIntervalSeconds: event.target.value })}
                  className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-tertiary/42"
                />
              </label>
            )}
          </div>
          )}
          {(data.videoSmartAnalysisConfig.templateId || 'manual') !== 'manual' && (
          <div className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.dimensions}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {videoAnalysisDimensionIds.map(dimensionId => {
                const selected = (data.videoSmartAnalysisConfig?.selectedDimensions || []).includes(dimensionId);
                return (
                  <button
                    key={dimensionId}
                    type="button"
                    onPointerDown={event => event.stopPropagation()}
                    onClick={event => {
                      event.stopPropagation();
                      const current = data.videoSmartAnalysisConfig?.selectedDimensions || [];
                      const next = selected
                        ? current.filter(item => item !== dimensionId)
                        : [...current, dimensionId];
                      data.onVideoSmartAnalysisChange?.(id, { selectedDimensions: next });
                    }}
                    className={`min-h-[28px] rounded-ui-sm border-line px-2 text-ui-caption font-black transition-colors ${
                      selected
                        ? 'border-primary/55 bg-primary/14 text-primary'
                        : 'border-tertiary/14 bg-bg-panel/48 text-text-main/48 hover:border-tertiary/34'
                    }`}
                  >
                    {data.videoSmartAnalysisLabels!.dimensionLabels[dimensionId]}
                  </button>
                );
              })}
            </div>
          </div>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoSmartAnalysisLabels.instruction}</span>
            <textarea
              value={(data.videoSmartAnalysisConfig.templateId || 'manual') === 'manual'
                ? data.videoSmartAnalysisConfig.instruction || ''
                : buildVideoSmartAnalysisPrompt(data.videoSmartAnalysisConfig, '')}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => {
                if ((data.videoSmartAnalysisConfig?.templateId || 'manual') === 'manual') {
                  data.onVideoSmartAnalysisChange?.(id, { instruction: event.target.value });
                }
              }}
              placeholder={data.videoSmartAnalysisLabels.instructionPlaceholder}
              readOnly={(data.videoSmartAnalysisConfig.templateId || 'manual') !== 'manual'}
              rows={(data.videoSmartAnalysisConfig.templateId || 'manual') === 'manual' ? 4 : 8}
              className="min-h-[92px] resize-none rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
            />
          </label>
        </div>
      )}
      {data.storyboardPromptConfig && data.storyboardPromptLabels && data.onStoryboardPromptChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.storyboardPromptLabels.textModel}</span>
            <select
              value={data.storyboardPromptConfig.textModel}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onStoryboardPromptChange?.(id, { textModel: event.target.value })}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
            >
              {(data.storyboardPromptTextModelOptions || []).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.storyboardPromptLabels.durationSeconds}</span>
            <input
              type="number"
              min={1}
              max={300}
              step={1}
              value={data.storyboardPromptConfig.durationSeconds || 10}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onStoryboardPromptChange?.(id, { durationSeconds: Number(event.target.value) || 10 })}
              placeholder={data.storyboardPromptLabels.durationSecondsPlaceholder}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.storyboardPromptLabels.speechMode}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {([
                ['narration', data.storyboardPromptLabels.narrationMode],
                ['dialogue', data.storyboardPromptLabels.dialogueMode],
              ] as const).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    data.onStoryboardPromptChange?.(id, { speechMode: mode });
                  }}
                  className={`min-h-ui-control-sm rounded-ui-sm border-line px-3 text-ui-caption font-black transition-all ${
                    (data.storyboardPromptConfig?.speechMode || 'narration') === mode
                      ? 'border-tertiary/50 bg-tertiary/18 text-tertiary shadow-[0_0_18px_rgba(56,189,248,0.16)]'
                      : 'border-border-line/14 bg-bg-panel/58 text-text-main/52 hover:border-tertiary/24 hover:text-text-main/78'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.storyboardPromptLabels.customContent}</span>
            <textarea
              value={data.storyboardPromptConfig.customContent || ''}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onStoryboardPromptChange?.(id, { customContent: event.target.value })}
              placeholder={data.storyboardPromptLabels.customContentPlaceholder}
              rows={3}
              className="min-h-[72px] resize-none rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
            />
          </label>
        </div>
      )}
      {data.videoReplicationConfig && data.videoReplicationLabels && data.onVideoReplicationChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-2.5 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.textModel}</span>
            <select
              value={data.videoReplicationConfig.textModel}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onVideoReplicationChange?.(id, { textModel: event.target.value })}
              className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
            >
              {(data.videoReplicationTextModelOptions || []).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.durationSeconds}</span>
              <input
                type="number"
                min={3}
                max={300}
                step={1}
                value={data.videoReplicationConfig.durationSeconds || 10}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { durationSeconds: Number(event.target.value) || 10 })}
                placeholder={data.videoReplicationLabels.durationSecondsPlaceholder}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.shotCount}</span>
              <input
                type="number"
                min={1}
                max={60}
                step={1}
                value={data.videoReplicationConfig.shotCount || 5}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { shotCount: Number(event.target.value) || 5 })}
                placeholder={data.videoReplicationLabels.shotCountPlaceholder}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.granularity}</span>
              <select
                value={data.videoReplicationConfig.granularity || 'scene'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { granularity: event.target.value as any })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
              >
                <option value="scene">{data.videoReplicationLabels.granularityScene}</option>
                <option value="shot">{data.videoReplicationLabels.granularityShot}</option>
                <option value="frame">{data.videoReplicationLabels.granularityFrame}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.detailLevel}</span>
              <select
                value={data.videoReplicationConfig.detailLevel || 'full'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { detailLevel: event.target.value as any })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
              >
                <option value="standard">{data.videoReplicationLabels.detailStandard}</option>
                <option value="full">{data.videoReplicationLabels.detailFull}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.outputLanguage}</span>
              <select
                value={data.videoReplicationConfig.outputLanguage || 'zh'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { outputLanguage: event.target.value as any })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
              >
                <option value="zh">{data.videoReplicationLabels.languageZh}</option>
                <option value="en">{data.videoReplicationLabels.languageEn}</option>
                <option value="source">{data.videoReplicationLabels.languageSource}</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.subtitleMode}</span>
              <select
                value={data.videoReplicationConfig.subtitleMode || 'full'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { subtitleMode: event.target.value as any })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
              >
                <option value="full">{data.videoReplicationLabels.subtitleFull}</option>
                <option value="summary">{data.videoReplicationLabels.subtitleSummary}</option>
                <option value="ignore">{data.videoReplicationLabels.subtitleIgnore}</option>
              </select>
            </label>
            <label className="col-span-2 flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.audioMode}</span>
              <select
                value={data.videoReplicationConfig.audioMode || 'full'}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { audioMode: event.target.value as any })}
                className="min-h-ui-control-sm rounded-ui-sm border-line border-tertiary/22 bg-bg-panel/72 px-3 text-ui-caption font-black text-text-main outline-none transition-colors focus:border-tertiary/48"
              >
                <option value="full">{data.videoReplicationLabels.audioFull}</option>
                <option value="speech">{data.videoReplicationLabels.audioSpeech}</option>
                <option value="ignore">{data.videoReplicationLabels.audioIgnore}</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              ['keepCharacterConsistency', data.videoReplicationLabels.keepCharacterConsistency],
              ['keepStyleConsistency', data.videoReplicationLabels.keepStyleConsistency],
              ['keepProductConsistency', data.videoReplicationLabels.keepProductConsistency],
              ['includeCameraMotion', data.videoReplicationLabels.includeCameraMotion],
              ['includeTransition', data.videoReplicationLabels.includeTransition],
              ['includeNegativePrompt', data.videoReplicationLabels.includeNegativePrompt],
            ] as const).map(([key, label]) => {
              const active = data.videoReplicationConfig?.[key] !== false;
              return (
                <button
                  key={key}
                  type="button"
                  onPointerDown={event => event.stopPropagation()}
                  onClick={event => {
                    event.stopPropagation();
                    data.onVideoReplicationChange?.(id, { [key]: !active });
                  }}
                  className={`min-h-[30px] rounded-ui-sm border-line px-2 text-[11px] font-black transition-colors ${
                    active
                      ? 'border-tertiary/42 bg-tertiary/14 text-tertiary'
                      : 'border-border-line/14 bg-bg-panel/50 text-text-main/42'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {data.videoReplicationConfig.includeNegativePrompt !== false && (
            <label className="flex flex-col gap-1.5">
              <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.negativeConstraints}</span>
              <textarea
                value={data.videoReplicationConfig.negativeConstraints || ''}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onVideoReplicationChange?.(id, { negativeConstraints: event.target.value })}
                placeholder={data.videoReplicationLabels.negativeConstraintsPlaceholder}
                rows={2}
                className="min-h-[58px] resize-none rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
              />
            </label>
          )}
          <label className="flex flex-col gap-1.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.customContent}</span>
            <textarea
              value={data.videoReplicationConfig.customContent || ''}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onVideoReplicationChange?.(id, { customContent: event.target.value })}
              placeholder={data.videoReplicationLabels.customContentPlaceholder}
              rows={3}
              className="min-h-[78px] resize-none rounded-ui-sm border-line border-tertiary/16 bg-bg-panel/68 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main outline-none transition-colors placeholder:text-text-main/28 focus:border-tertiary/42"
            />
          </label>
          <div className="rounded-ui-sm border-line border-tertiary/14 bg-bg-panel/50 p-2">
            <div className="mb-1.5 text-ui-caption font-black text-text-main/62">{data.videoReplicationLabels.outputPreview}</div>
            <div
              className="nodrag nopan nowheel workflow-result-scrollbar h-[165px] overflow-y-auto overscroll-contain rounded-ui-sm border-line border-border-line/12 bg-bg-input/55 p-2 text-[11px] font-bold leading-5 text-text-main/70"
              onWheel={event => event.stopPropagation()}
              onWheelCapture={event => event.stopPropagation()}
              onTouchMove={event => event.stopPropagation()}
            >
              {data.videoReplicationResultValue
                ? <pre className="whitespace-pre-wrap break-words font-inherit">{data.videoReplicationResultValue}</pre>
                : <div className="text-text-main/34">{data.videoReplicationLabels.emptySummary}</div>}
            </div>
          </div>
        </div>
      )}
      {data.textResultLabels && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-1.5 rounded-ui-md border-line border-secondary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <span className="text-ui-caption font-black text-text-main/62">{data.textResultLabels.result}</span>
          <textarea
            value={data.textResultValue || ''}
            readOnly
            onPointerDown={event => event.stopPropagation()}
            onClick={event => event.stopPropagation()}
            placeholder={data.textResultLabels.placeholder}
            rows={8}
            className="min-h-[168px] resize-none rounded-ui-sm border-line border-border-line/12 bg-bg-panel/52 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main/72 outline-none placeholder:text-text-main/24"
          />
        </div>
      )}
      {data.videoAnalysisResultLabels && (
        <div className="nodrag nopan relative mt-3 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.videoAnalysisResultLabels.result}</div>
          <VideoAnalysisResultView
            value={data.videoAnalysisResultValue || ''}
            labels={data.videoAnalysisResultLabels}
            onSave={text => data.onVideoAnalysisResultSave?.(id, text)}
          />
        </div>
      )}
      {data.imageResultLabels && (
        <div className="nodrag nopan relative mt-3 rounded-ui-md border-line border-primary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.imageResultLabels.result}</div>
          {data.imageResultItems && data.imageResultItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {data.imageResultItems.slice(0, 6).map((item, index) => (
                <div key={`${item.filePath}-${index}`} className="min-w-0 overflow-hidden rounded-ui-sm border-line border-border-line/12 bg-bg-panel/58">
                  <div className="aspect-square bg-bg-input">
                    {item.previewUrl ? (
                      <img
                        src={item.previewUrl}
                        alt=""
                        className="h-full w-full object-cover"
                        draggable={false}
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-ui-micro font-black text-text-main/28">
                        IMG
                      </div>
                    )}
                  </div>
                  <div className="truncate px-2 py-1 text-[10px] font-bold text-text-main/42">
                    {item.fileName}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex min-h-[170px] items-center justify-center rounded-ui-sm border-line border-dashed border-border-line/16 bg-bg-panel/42 px-3 text-center text-ui-caption font-bold text-text-main/34">
              {data.imageResultLabels.placeholder}
            </div>
          )}
        </div>
      )}
      {data.videoResultLabels && (
        <div className="nodrag nopan relative mt-3 rounded-ui-md border-line border-tertiary/18 bg-bg-input/48 p-3 shadow-[inset_0_0_18px_rgba(255,255,255,0.025)]">
          <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.videoResultLabels.result}</div>
          {data.videoResultItems && data.videoResultItems.length > 0 ? (
            <div className="flex flex-col gap-2">
              {data.videoResultItems.slice(0, 3).map((item, index) => (
                <div key={`${item.filePath}-${index}`} className="overflow-hidden rounded-ui-sm border-line border-border-line/12 bg-bg-panel/58">
                  {item.previewUrl ? (
                    <video
                      src={item.previewUrl}
                      controls
                      muted
                      className="block h-[150px] w-full bg-black object-contain"
                    />
                  ) : (
                    <div className="flex h-[96px] items-center justify-center bg-bg-input text-ui-micro font-black text-text-main/28">
                      VIDEO
                    </div>
                  )}
                  <div className="truncate px-2 py-1 text-[10px] font-bold text-text-main/42">
                    {item.fileName}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex min-h-[170px] items-center justify-center rounded-ui-sm border-line border-dashed border-border-line/16 bg-bg-panel/42 px-3 text-center text-ui-caption font-bold text-text-main/34">
              {data.videoResultLabels.placeholder}
            </div>
          )}
        </div>
      )}
      {data.imageGenerationControlConfig && data.imageGenerationControlLabels && data.onImageGenerationControlChange && (
        <div className="nodrag nopan relative mt-3 flex flex-col gap-3 rounded-ui-md border-line border-primary/16 bg-bg-input/48 p-3.5 shadow-[inset_0_0_22px_rgba(255,255,255,0.025)]">
          <label className="flex flex-col gap-2 rounded-ui-md border-line border-border-line/12 bg-bg-panel/52 p-2.5">
            <span className="text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.imageModel}</span>
            <select
              value={data.imageGenerationControlConfig.imageModel}
              onPointerDown={event => event.stopPropagation()}
              onClick={event => event.stopPropagation()}
              onChange={event => data.onImageGenerationControlChange?.(id, { imageModel: event.target.value })}
              className="min-h-ui-control-md rounded-ui-sm border-line border-primary/18 bg-bg-input/80 px-3 text-ui-caption font-bold text-text-main outline-none transition-colors focus:border-primary/45"
            >
              {(data.imageGenerationModelOptions || []).map(model => (
                <option key={model} value={model}>{model}</option>
              ))}
            </select>
          </label>

          <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/44 p-2.5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.aspectRatio}</div>
              <div className="rounded-full border-line border-secondary/20 bg-secondary/10 px-2 py-0.5 text-[10px] font-black text-secondary">
                {data.imageGenerationControlConfig.aspectRatio}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(data.imageGenerationAspectRatioOptions || []).map(ratio => {
                const isActive = data.imageGenerationControlConfig?.aspectRatio === ratio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    onPointerDown={event => event.stopPropagation()}
                    onClick={event => {
                      event.stopPropagation();
                      data.onImageGenerationControlChange?.(id, { aspectRatio: ratio });
                    }}
                    className={`min-h-[32px] rounded-ui-sm border-line px-2 text-ui-micro font-black transition-all ${
                      isActive
                        ? 'border-secondary/45 bg-secondary/18 text-secondary shadow-[0_0_14px_rgba(var(--color-secondary),0.16)]'
                        : 'border-border-line/12 bg-bg-input/62 text-text-main/48 hover:border-primary/24 hover:text-text-main/78'
                    }`}
                  >
                    {ratio}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_108px] gap-2.5">
            <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/44 p-2.5">
              <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.resolution}</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(data.imageGenerationResolutionOptions || []).map(resolution => (
                  <button
                    key={resolution}
                    type="button"
                    onPointerDown={event => event.stopPropagation()}
                    onClick={event => {
                      event.stopPropagation();
                      data.onImageGenerationControlChange?.(id, { resolution });
                    }}
                    className={`min-h-[34px] rounded-ui-sm border-line px-2 text-ui-micro font-black transition-all ${
                      data.imageGenerationControlConfig?.resolution === resolution
                        ? 'border-secondary/45 bg-secondary/18 text-secondary shadow-[0_0_14px_rgba(var(--color-secondary),0.16)]'
                        : 'border-border-line/12 bg-bg-input/62 text-text-main/48 hover:border-primary/24 hover:text-text-main/78'
                    }`}
                  >
                    {resolution}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/44 p-2.5">
              <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.outputCount}</div>
              <input
                type="number"
                min={1}
                max={10}
                value={data.imageGenerationControlConfig.outputCount}
                onPointerDown={event => event.stopPropagation()}
                onClick={event => event.stopPropagation()}
                onChange={event => data.onImageGenerationControlChange?.(id, { outputCount: Number(event.target.value) })}
                className="min-h-[34px] w-full rounded-ui-sm border-line border-primary/16 bg-bg-input/78 px-2 text-center text-ui-caption font-black text-text-main outline-none transition-colors focus:border-primary/45"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/44 p-2.5">
              <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.quality}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {Object.entries(data.imageGenerationControlLabels.qualities).map(([quality, label]) => {
                  const isActive = data.imageGenerationControlConfig!.quality === quality;
                  return (
                    <button
                      key={quality}
                      type="button"
                      onPointerDown={event => event.stopPropagation()}
                      onClick={event => {
                        event.stopPropagation();
                        data.onImageGenerationControlChange?.(id, { quality: quality as WorkflowImageGenerationConfig['quality'] });
                      }}
                      className={`min-h-[32px] rounded-ui-sm border-line px-1.5 text-[10px] font-black transition-all ${
                        isActive
                          ? 'border-secondary/45 bg-secondary/18 text-secondary'
                          : 'border-border-line/12 bg-bg-input/62 text-text-main/48 hover:border-primary/24 hover:text-text-main/78'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="rounded-ui-md border-line border-border-line/12 bg-bg-panel/44 p-2.5">
              <div className="mb-2 text-ui-caption font-black text-text-main/62">{data.imageGenerationControlLabels.outputFormat}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {Object.entries(data.imageGenerationControlLabels.outputFormats).map(([format, label]) => {
                  const isActive = data.imageGenerationControlConfig!.outputFormat === format;
                  return (
                    <button
                      key={format}
                      type="button"
                      onPointerDown={event => event.stopPropagation()}
                      onClick={event => {
                        event.stopPropagation();
                        data.onImageGenerationControlChange?.(id, { outputFormat: format as WorkflowImageGenerationConfig['outputFormat'] });
                      }}
                      className={`min-h-[32px] rounded-ui-sm border-line px-1.5 text-[10px] font-black transition-all ${
                        isActive
                          ? 'border-secondary/45 bg-secondary/18 text-secondary'
                          : 'border-border-line/12 bg-bg-input/62 text-text-main/48 hover:border-primary/24 hover:text-text-main/78'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
      {data.onPrimaryAction && !data.videoInputConfig && (
        <button
          type="button"
          disabled={data.primaryActionBusy}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            data.onPrimaryAction?.(id);
          }}
          className="nodrag nopan relative mt-3 min-h-ui-control-sm w-full rounded-ui-md border-line border-primary/28 bg-primary/14 px-3 text-ui-caption font-black text-primary transition-all hover:bg-primary/24 disabled:cursor-wait disabled:opacity-55"
        >
          {data.primaryActionBusy ? data.primaryActionBusyLabel : data.primaryActionLabel}
        </button>
      )}
    </div>
  );
}
