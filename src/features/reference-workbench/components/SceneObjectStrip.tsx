import { useRef, type WheelEvent } from 'react';
import type { ReferenceActor, ReferenceBackgroundImage, ReferenceProp, Selection } from '../types';

interface SceneObjectStripProps {
  actors: ReferenceActor[];
  props: ReferenceProp[];
  backgrounds: ReferenceBackgroundImage[];
  selection: Selection | null;
  onSelect: (selection: Selection) => void;
  onDuplicateActor: (actorId: string) => void;
  onDuplicateProp: (propId: string) => void;
  onRemoveActor: (actorId: string) => void;
  onRemoveProp: (propId: string) => void;
  onRemoveBackground: (backgroundId: string) => void;
  onToggleActorHidden: (actorId: string) => void;
  onToggleActorLocked: (actorId: string) => void;
  onToggleActorJoints: (actorId: string) => void;
  onTogglePropHidden: (propId: string) => void;
  onTogglePropLocked: (propId: string) => void;
  onToggleBackgroundHidden: (backgroundId: string) => void;
  onToggleBackgroundLocked: (backgroundId: string) => void;
}

const isActorSelected = (selection: Selection | null, actorId: string) =>
  (selection?.type === 'actor' || selection?.type === 'joint') && selection.actorId === actorId;

const isPropSelected = (selection: Selection | null, propId: string) =>
  selection?.type === 'prop' && selection.propId === propId;

const isBackgroundSelected = (selection: Selection | null, backgroundId: string) =>
  selection?.type === 'background' && selection.backgroundId === backgroundId;

export default function SceneObjectStrip({
  actors,
  props,
  backgrounds,
  selection,
  onSelect,
  onDuplicateActor,
  onDuplicateProp,
  onRemoveActor,
  onRemoveProp,
  onRemoveBackground,
  onToggleActorHidden,
  onToggleActorLocked,
  onToggleActorJoints,
  onTogglePropHidden,
  onTogglePropLocked,
  onToggleBackgroundHidden,
  onToggleBackgroundLocked,
}: SceneObjectStripProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    const target = scrollRef.current;
    if (!target || target.scrollWidth <= target.clientWidth) return;

    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;

    event.preventDefault();
    target.scrollLeft += delta;
  };

  return (
    <div className="shrink-0 rounded-panel border-line border-border-line/15 bg-bg-panel/70 p-2.5 shadow-panel">
      <div className="flex items-center justify-between gap-3">
        <div className="text-ui-caption font-black text-text-main/80">场景对象</div>
        <div className="text-ui-micro font-mono text-text-main/35">{actors.length} 人物 / {props.length} 物品 / {backgrounds.length} 背景</div>
      </div>

      <div
        ref={scrollRef}
        data-reference-scene-scroll="true"
        onWheel={handleWheel}
        className="mt-2 flex gap-2 overflow-x-scroll overflow-y-hidden pb-2 custom-scrollbar"
        style={{ scrollbarGutter: 'stable' }}
      >
        {actors.map(actor => {
          const active = isActorSelected(selection, actor.id);
          return (
            <div
              key={actor.id}
              className={`w-[164px] shrink-0 rounded-ui-md border-line p-2.5 transition-colors ${
                active
                  ? 'border-primary/45 bg-primary/12'
                  : 'border-border-line/15 bg-bg-input/55 hover:border-primary/25'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect({ type: 'actor', actorId: actor.id })}
                className="flex w-full items-center gap-2 text-left"
              >
                <span className="h-7 w-7 rounded-ui-sm border-line border-white/15" style={{ background: actor.color }} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-ui-caption font-black text-text-main/85">{actor.label}</span>
                  <span className="block truncate text-ui-micro text-text-main/40">
                    {actor.locked ? '锁定' : '可编辑'} / {actor.hidden ? '隐藏' : '可见'} / {actor.showJoints ? '关节开' : '关节关'}
                  </span>
                </span>
              </button>
              <div className="mt-2 grid grid-cols-5 gap-1.5">
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-primary" onClick={() => onToggleActorHidden(actor.id)}>
                  {actor.hidden ? '显' : '隐'}
                </button>
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-primary" onClick={() => onToggleActorLocked(actor.id)}>
                  {actor.locked ? '解' : '锁'}
                </button>
                <button
                  type="button"
                  title={actor.showJoints ? '隐藏关节点' : '显示关节点'}
                  className={`rounded-ui-sm border-line py-1 text-ui-micro transition-colors ${
                    actor.showJoints
                      ? 'border-secondary/35 bg-secondary/12 text-secondary'
                      : 'border-border-line/15 bg-bg-panel/70 text-text-main/55 hover:text-secondary'
                  }`}
                  onClick={() => onToggleActorJoints(actor.id)}
                >
                  点
                </button>
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-primary" onClick={() => onDuplicateActor(actor.id)}>
                  复
                </button>
                <button type="button" className="rounded-ui-sm border-line border-red-500/20 bg-red-500/5 py-1 text-ui-micro text-red-300 hover:bg-red-500/10" onClick={() => onRemoveActor(actor.id)}>
                  删
                </button>
              </div>
            </div>
          );
        })}

        {props.map(prop => {
          const active = isPropSelected(selection, prop.id);
          return (
            <div
              key={prop.id}
              className={`w-[138px] shrink-0 rounded-ui-md border-line p-2.5 transition-colors ${
                active
                  ? 'border-secondary/45 bg-secondary/12'
                  : 'border-border-line/15 bg-bg-input/55 hover:border-secondary/25'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect({ type: 'prop', propId: prop.id })}
                className="w-full text-left"
              >
                <span className="block truncate text-ui-caption font-black text-text-main/85">{prop.label}</span>
                <span className="block truncate text-ui-micro text-text-main/40">
                  {prop.generatedAsset ? 'AI生成 / ' : ''}{prop.locked ? '锁定' : '可编辑'} / {prop.hidden ? '隐藏' : '可见'}
                </span>
              </button>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-secondary" onClick={() => onTogglePropHidden(prop.id)}>
                  {prop.hidden ? '显' : '隐'}
                </button>
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-secondary" onClick={() => onTogglePropLocked(prop.id)}>
                  {prop.locked ? '解' : '锁'}
                </button>
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-secondary" onClick={() => onDuplicateProp(prop.id)}>
                  复
                </button>
                <button type="button" className="rounded-ui-sm border-line border-red-500/20 bg-red-500/5 py-1 text-ui-micro text-red-300 hover:bg-red-500/10" onClick={() => onRemoveProp(prop.id)}>
                  删
                </button>
              </div>
            </div>
          );
        })}

        {backgrounds.map((background, index) => {
          const active = isBackgroundSelected(selection, background.id);
          return (
            <div
              key={background.id}
              className={`w-[148px] shrink-0 rounded-ui-md border-line p-2.5 transition-colors ${
                active
                  ? 'border-cyan-300/50 bg-cyan-400/12'
                  : 'border-border-line/15 bg-bg-input/55 hover:border-cyan-300/25'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect({ type: 'background', backgroundId: background.id })}
                className="w-full text-left"
              >
                <span className="block truncate text-ui-caption font-black text-text-main/85">背景{index + 1}</span>
                <span className="block truncate text-ui-micro text-text-main/40">{background.name}</span>
                <span className="mt-0.5 block truncate text-ui-micro text-text-main/35">
                  {background.locked ? '锁定' : '可编辑'} / {background.hidden ? '隐藏' : '可见'}
                </span>
              </button>
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-secondary" onClick={() => onToggleBackgroundHidden(background.id)}>
                  {background.hidden ? '显' : '隐'}
                </button>
                <button type="button" className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 py-1 text-ui-micro text-text-main/55 hover:text-secondary" onClick={() => onToggleBackgroundLocked(background.id)}>
                  {background.locked ? '解' : '锁'}
                </button>
                <button type="button" className="rounded-ui-sm border-line border-red-500/20 bg-red-500/5 py-1 text-ui-micro text-red-300 hover:bg-red-500/10" onClick={() => onRemoveBackground(background.id)}>
                  删
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
