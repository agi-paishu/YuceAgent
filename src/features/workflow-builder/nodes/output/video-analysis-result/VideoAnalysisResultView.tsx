import { useEffect, useState } from 'react';
import {
  buildVideoAnalysisVisualModel,
  parseVideoAnalysisResult,
  type VideoAnalysisTimelineRow,
  type VideoAnalysisVisualModel,
} from './video-analysis-result-utils';
import type { ReactNode } from 'react';

interface VideoAnalysisResultViewProps {
  value: string;
  labels: {
    result: string;
    placeholder: string;
    rawResult: string;
    parseFailed: string;
    empty: string;
    edit: string;
    preview: string;
    save: string;
    saved: string;
  };
  onSave?: (text: string) => void;
}

const formatPrimitiveValue = (value: unknown) => {
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
};

const renderStructuredValue = (value: unknown, depth = 0): ReactNode => {
  if (Array.isArray(value)) {
    return (
      <div className="flex flex-col gap-1.5">
        {value.slice(0, 40).map((item, index) => (
          <div key={index} className="rounded-ui-sm border-line border-tertiary/12 bg-bg-panel/44 p-2">
            <div className="mb-1 text-[10px] font-black text-tertiary/80">#{index + 1}</div>
            {typeof item === 'object' && item !== null
              ? renderStructuredValue(item, depth + 1)
              : <div className="whitespace-pre-wrap text-ui-caption font-bold leading-relaxed text-text-main/72">{formatPrimitiveValue(item)}</div>}
          </div>
        ))}
        {value.length > 40 && (
          <div className="text-[10px] font-bold text-text-main/36">仅显示前 40 项，共 {value.length} 项</div>
        )}
      </div>
    );
  }

  if (typeof value === 'object' && value !== null) {
    return (
      <div className="flex flex-col gap-1.5">
        {Object.entries(value as Record<string, unknown>).slice(0, 80).map(([key, item]) => (
          <div key={key} className="rounded-ui-sm border-line border-border-line/12 bg-bg-panel/48 p-2">
            <div className="mb-1 truncate text-[10px] font-black text-tertiary">{key}</div>
            {typeof item === 'object' && item !== null && depth < 4
              ? renderStructuredValue(item, depth + 1)
              : <div className="whitespace-pre-wrap break-words text-ui-caption font-bold leading-relaxed text-text-main/72">{formatPrimitiveValue(item)}</div>}
          </div>
        ))}
      </div>
    );
  }

  return <div className="whitespace-pre-wrap text-ui-caption font-bold leading-relaxed text-text-main/72">{formatPrimitiveValue(value)}</div>;
};

const MiniInfoBlock = ({ label, value }: { label: string; value: string }) => (
  <div className="min-w-0 rounded-ui-sm border-line border-border-line/12 bg-bg-panel/52 p-2">
    <div className="text-[9px] font-black tracking-widest text-text-main/36">{label}</div>
    <div title={value} className="mt-1 line-clamp-4 text-[11px] font-bold leading-5 text-text-main/72">{value}</div>
  </div>
);

const EditableInfoBlock = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <label className="min-w-0 rounded-ui-sm border-line border-tertiary/14 bg-bg-panel/52 p-2">
    <span className="text-[9px] font-black tracking-widest text-tertiary/78">{label}</span>
    <textarea
      value={value}
      onChange={event => onChange(event.target.value)}
      onPointerDown={event => event.stopPropagation()}
      onClick={event => event.stopPropagation()}
      rows={3}
      className="mt-1 h-20 w-full resize-none rounded-ui-sm border-line border-border-line/12 bg-bg-input/62 px-2 py-1.5 text-[11px] font-bold leading-5 text-text-main/78 outline-none focus:border-tertiary/45 custom-scrollbar"
    />
  </label>
);

const SegmentField = ({ label, value }: { label: string; value: string }) => {
  if (!value) return null;
  return <MiniInfoBlock label={label} value={value} />;
};

const SEGMENT_FIELDS: Array<{ key: keyof Omit<VideoAnalysisTimelineRow, 'id' | 'index'>; label: string }> = [
  { key: 'timeRange', label: '时间' },
  { key: 'purpose', label: '作用' },
  { key: 'visual', label: '画面' },
  { key: 'camera', label: '镜头' },
  { key: 'composition', label: '构图' },
  { key: 'subtitle', label: '字幕/口播' },
  { key: 'screenText', label: '画面文字' },
  { key: 'selling', label: '卖点' },
  { key: 'emotion', label: '情绪' },
  { key: 'rhythm', label: '节奏' },
  { key: 'conversion', label: '转化' },
];

const SegmentCard = ({ row }: { row: VideoAnalysisTimelineRow }) => (
  <details className="group overflow-hidden rounded-ui-sm border-line border-tertiary/14 bg-bg-panel/48">
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-tertiary/8">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ui-sm border-line border-tertiary/22 bg-tertiary/12 text-[10px] font-black text-tertiary">
          {String(row.index).padStart(2, '0')}
        </span>
        <div className="min-w-0">
          <div className="truncate text-ui-caption font-black text-text-main/82">{row.timeRange}</div>
          <div title={row.purpose} className="mt-0.5 truncate text-[10px] font-bold text-text-main/38">{row.purpose}</div>
        </div>
      </div>
      <span className="shrink-0 text-[10px] font-black text-tertiary transition-transform group-open:rotate-90">▶</span>
    </summary>
    <div className="border-t-line border-border-line/10 p-2">
      <div className="grid grid-cols-2 gap-1.5">
        <SegmentField label="画面" value={row.visual} />
        <SegmentField label="镜头" value={row.camera} />
        <SegmentField label="构图" value={row.composition} />
        <SegmentField label="字幕/口播" value={row.subtitle} />
        <SegmentField label="画面文字" value={row.screenText} />
        <SegmentField label="卖点" value={row.selling} />
        <SegmentField label="情绪" value={row.emotion} />
        <SegmentField label="节奏" value={row.rhythm} />
        <SegmentField label="转化" value={row.conversion} />
      </div>
    </div>
  </details>
);

const EditableSegmentCard = ({ row, onChange }: { row: VideoAnalysisTimelineRow; onChange: (next: VideoAnalysisTimelineRow) => void }) => (
  <details className="group overflow-hidden rounded-ui-sm border-line border-tertiary/18 bg-bg-panel/48" open>
    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 transition-colors hover:bg-tertiary/8">
      <div className="flex min-w-0 items-center gap-2">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-ui-sm border-line border-tertiary/22 bg-tertiary/12 text-[10px] font-black text-tertiary">
          {String(row.index).padStart(2, '0')}
        </span>
        <div className="min-w-0">
          <div className="truncate text-ui-caption font-black text-text-main/82">{row.timeRange || `片段 ${row.index}`}</div>
          <div title={row.purpose} className="mt-0.5 truncate text-[10px] font-bold text-text-main/38">{row.purpose || '片段拆解'}</div>
        </div>
      </div>
      <span className="shrink-0 text-[10px] font-black text-tertiary transition-transform group-open:rotate-90">▶</span>
    </summary>
    <div className="border-t-line border-border-line/10 p-2">
      <div className="grid grid-cols-2 gap-1.5">
        {SEGMENT_FIELDS.map(field => (
          <EditableInfoBlock
            key={field.key}
            label={field.label}
            value={row[field.key] || ''}
            onChange={value => onChange({ ...row, [field.key]: value })}
          />
        ))}
      </div>
    </div>
  </details>
);

const modelToJsonText = (model: VideoAnalysisVisualModel) => JSON.stringify({
  global_analysis: Object.fromEntries(model.summaryItems.map(item => [item.key, item.value])),
  timeline: model.timelineRows.map(row => {
    const [startTime = '', endTime = ''] = row.timeRange.split('-').map(item => item.trim());
    return {
      segment_index: row.index,
      start_time: startTime,
      end_time: endTime,
      segment_reason: row.purpose,
      purpose: row.purpose,
      segment_analysis: {
        visual: row.visual,
        camera: row.camera,
        composition: row.composition,
        subtitle: row.subtitle,
        screenText: row.screenText,
        selling: row.selling,
        emotion: row.emotion,
        rhythm: row.rhythm,
        conversion: row.conversion,
      },
    };
  }),
}, null, 2);

const ScrollArea = ({ children }: { children: ReactNode }) => (
  <div
    className="nodrag nopan nowheel workflow-result-scrollbar h-[540px] max-h-[540px] overflow-y-scroll overscroll-contain pr-2"
    style={{ scrollbarGutter: 'stable' }}
    onWheel={event => event.stopPropagation()}
    onWheelCapture={event => event.stopPropagation()}
    onTouchMove={event => event.stopPropagation()}
  >
    {children}
  </div>
);

const VisualResult = ({
  model,
  rawValue,
  editing,
  onModelChange,
}: {
  model: VideoAnalysisVisualModel;
  rawValue: unknown;
  editing: boolean;
  onModelChange: (next: VideoAnalysisVisualModel) => void;
}) => {
  const hasVisualContent = model.summaryItems.length > 0 || model.timelineRows.length > 0;
  if (!hasVisualContent) {
    return (
      <ScrollArea>
        {renderStructuredValue(rawValue)}
      </ScrollArea>
    );
  }

  return (
    <ScrollArea>
      <div className="grid grid-cols-3 gap-1.5">
        <MiniInfoBlock label="总结字段" value={`${model.summaryItems.length} 项`} />
        <MiniInfoBlock label="片段数量" value={`${model.timelineRows.length} 个`} />
        <MiniInfoBlock label="显示模式" value={editing ? '卡片编辑' : '可视化解析'} />
      </div>
      {model.summaryItems.length > 0 && (
        <div className="mt-2 rounded-ui-sm border-line border-primary/16 bg-primary/8 p-2">
          <div className="mb-2 text-[10px] font-black text-primary">拆解总结</div>
          <div className="grid grid-cols-2 gap-1.5">
            {model.summaryItems.map((item, index) => (
              editing ? (
                <EditableInfoBlock
                  key={item.key}
                  label={item.label}
                  value={item.value}
                  onChange={value => {
                    const nextItems = model.summaryItems.map((current, itemIndex) => (
                      itemIndex === index ? { ...current, value } : current
                    ));
                    onModelChange({ ...model, summaryItems: nextItems });
                  }}
                />
              ) : (
                <MiniInfoBlock key={item.key} label={item.label} value={item.value} />
              )
            ))}
          </div>
        </div>
      )}
      <div className="mt-2 flex flex-col gap-1.5">
        {model.timelineRows.length > 0 ? (
          model.timelineRows.map((row, index) => (
            editing ? (
              <EditableSegmentCard
                key={row.id}
                row={row}
                onChange={nextRow => {
                  const nextRows = model.timelineRows.map((current, rowIndex) => (
                    rowIndex === index ? nextRow : current
                  ));
                  onModelChange({ ...model, timelineRows: nextRows });
                }}
              />
            ) : (
              <SegmentCard key={row.id} row={row} />
            )
          ))
        ) : (
          <div className="rounded-ui-sm border-line border-dashed border-border-line/16 bg-bg-panel/42 px-3 py-4 text-center text-ui-caption font-bold text-text-main/34">
            未识别到 timeline / segments / shots 片段数组
          </div>
        )}
        {model.timelineRows.length > 60 && (
          <div className="text-[10px] font-bold text-text-main/36">仅显示前 60 个片段，共 {model.timelineRows.length} 个</div>
        )}
      </div>
      <details className="mt-2 rounded-ui-sm border-line border-border-line/12 bg-bg-panel/42 p-2">
        <summary className="cursor-pointer text-[10px] font-black text-tertiary">原始结构字段</summary>
        <div
          className="nodrag nopan nowheel workflow-result-scrollbar mt-2 max-h-72 overflow-y-scroll pr-2"
          style={{ scrollbarGutter: 'stable' }}
          onWheel={event => event.stopPropagation()}
          onWheelCapture={event => event.stopPropagation()}
        >
          {renderStructuredValue(rawValue)}
        </div>
      </details>
    </ScrollArea>
  );
};

export default function VideoAnalysisResultView({ value, labels, onSave }: VideoAnalysisResultViewProps) {
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [draft, setDraft] = useState(value || '');
  const [visualDraft, setVisualDraft] = useState<VideoAnalysisVisualModel>({ summaryItems: [], timelineRows: [] });
  const [savedVisible, setSavedVisible] = useState(false);
  const parsed = parseVideoAnalysisResult(value || '');

  useEffect(() => {
    setDraft(value || '');
    if (parsed.kind === 'json') {
      setVisualDraft(buildVideoAnalysisVisualModel(parsed.value));
    }
  }, [parsed.kind, value]);

  if (parsed.kind === 'empty') {
    return (
      <div className="flex min-h-[170px] items-center justify-center rounded-ui-sm border-line border-dashed border-border-line/16 bg-bg-panel/42 px-3 text-center text-ui-caption font-bold text-text-main/34">
        {labels.placeholder}
      </div>
    );
  }

  const saveDraft = () => {
    onSave?.(parsed.kind === 'json' ? modelToJsonText(visualDraft) : draft);
    setMode('preview');
    setSavedVisible(true);
    window.setTimeout(() => setSavedVisible(false), 1800);
  };

  const toolbar = (
    <div className="mb-2 flex items-center justify-between gap-2">
      <div className="min-w-0 truncate text-[10px] font-bold text-text-main/40">
        {value.length} 字
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {savedVisible && <span className="text-[10px] font-black text-emerald-300">{labels.saved}</span>}
        <button
          type="button"
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            setMode(current => current === 'edit' ? 'preview' : 'edit');
          }}
          className="rounded-ui-sm border-line border-tertiary/25 bg-tertiary/10 px-2 py-1 text-[10px] font-black text-tertiary transition-colors hover:bg-tertiary/18"
        >
          {mode === 'edit' ? labels.preview : labels.edit}
        </button>
        {mode === 'edit' && (
          <button
            type="button"
            onPointerDown={event => event.stopPropagation()}
            onClick={event => {
              event.stopPropagation();
              saveDraft();
            }}
            className="rounded-ui-sm border-line border-primary/30 bg-primary/14 px-2 py-1 text-[10px] font-black text-primary transition-colors hover:bg-primary/24"
          >
            {labels.save}
          </button>
        )}
      </div>
    </div>
  );

  if (mode === 'edit' && parsed.kind !== 'json') {
    return (
      <div>
        {toolbar}
        <textarea
          value={draft}
          onChange={event => setDraft(event.target.value)}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          className="h-[420px] w-full resize-none rounded-ui-sm border-line border-tertiary/18 bg-bg-panel/58 px-3 py-2 text-[11px] font-bold leading-relaxed text-text-main/78 outline-none transition-colors placeholder:text-text-main/24 focus:border-tertiary/45 custom-scrollbar"
        />
      </div>
    );
  }

  if (parsed.kind === 'json') {
    return (
      <div>
        {toolbar}
        <VisualResult
          model={mode === 'edit' ? visualDraft : buildVideoAnalysisVisualModel(parsed.value)}
          rawValue={parsed.value}
          editing={mode === 'edit'}
          onModelChange={setVisualDraft}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      {toolbar}
      <div className="rounded-ui-sm border-line border-amber-300/20 bg-amber-400/10 px-3 py-2 text-ui-caption font-bold text-amber-200">
        {labels.parseFailed}
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-ui-caption font-black text-text-main/62">{labels.rawResult}</span>
        <textarea
          value={parsed.rawText}
          readOnly
          onPointerDown={event => event.stopPropagation()}
          onClick={event => event.stopPropagation()}
          rows={8}
          className="min-h-[168px] resize-none rounded-ui-sm border-line border-border-line/12 bg-bg-panel/52 px-3 py-2 text-ui-caption font-bold leading-relaxed text-text-main/72 outline-none"
        />
      </label>
    </div>
  );
}
