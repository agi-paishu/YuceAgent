import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ACTOR_ASSETS, PROP_ASSETS } from '../data/asset-manifest';
import { createDefaultBackgroundTransform } from '../engine/scene-store';
import {
  type ExportRatio,
  type HumanoidJointName,
  type ReferenceActor,
  type ReferenceBackgroundImage,
  type ReferenceBackgroundTransform,
  type ReferenceProp,
  type ReferenceScene,
  type ReferenceTransform,
  type Selection,
  type Vector3Value,
} from '../types';

type RootPatch = Partial<ReferenceTransform & { height: number }>;

interface SelectionInspectorProps {
  scene: ReferenceScene;
  selection: Selection | null;
  onActorRootChange: (actorId: string, patch: RootPatch) => void;
  onJointRotationChange: (actorId: string, jointName: HumanoidJointName, rotation: Vector3Value) => void;
  onPropTransformChange: (propId: string, patch: Partial<ReferenceTransform>) => void;
  onBackgroundTransformChange: (backgroundId: string, patch: Partial<ReferenceBackgroundTransform>) => void;
  onSelectionChange: (selection: Selection) => void;
  onExportRatioChange: (ratio: ExportRatio) => void;
  onExportFrameScaleChange: (scale: number) => void;
  onExportImage: () => void;
}

const exportRatios: ExportRatio[] = ['1:1', '3:4', '4:3', '9:16', '16:9'];
const frameScaleMin = 0.5;
const frameScaleMax = 1.1;
const frameScaleSteps = [-0.1, -0.05, 0.05, 0.1] as const;
const clampFrameScale = (scale: number) => {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(Math.max(Number(scale.toFixed(2)), frameScaleMin), frameScaleMax);
};
const formatFrameScale = (scale: number) => `${Math.round(scale * 100)}%`;

const jointLabels: Record<HumanoidJointName, string> = {
  head: '头部',
  neck: '颈部',
  chest: '胸腔',
  torso: '上躯干',
  abdomen: '腹部',
  waist: '腰部',
  leftShoulder: '左肩',
  leftUpperArm: '左上臂',
  rightShoulder: '右肩',
  rightUpperArm: '右上臂',
  leftElbow: '左肘',
  rightElbow: '右肘',
  leftWrist: '左腕',
  rightWrist: '右腕',
  leftThumb: '左拇指',
  rightThumb: '右拇指',
  leftIndex: '左食指',
  rightIndex: '右食指',
  leftMiddle: '左中指',
  rightMiddle: '右中指',
  leftRing: '左无名指',
  rightRing: '右无名指',
  leftPinky: '左小指',
  rightPinky: '右小指',
  leftHip: '左髋',
  rightHip: '右髋',
  leftKnee: '左膝',
  rightKnee: '右膝',
  leftAnkle: '左踝',
  rightAnkle: '右踝',
  leftToe: '左脚尖',
  rightToe: '右脚尖',
};

const jointGroups: Array<{ label: string; joints: HumanoidJointName[] }> = [
  { label: '头颈躯干', joints: ['head', 'neck', 'chest', 'torso', 'abdomen', 'waist'] },
  { label: '左臂', joints: ['leftShoulder', 'leftUpperArm', 'leftElbow', 'leftWrist'] },
  { label: '右臂', joints: ['rightShoulder', 'rightUpperArm', 'rightElbow', 'rightWrist'] },
  { label: '左手', joints: ['leftThumb', 'leftIndex', 'leftMiddle', 'leftRing', 'leftPinky'] },
  { label: '右手', joints: ['rightThumb', 'rightIndex', 'rightMiddle', 'rightRing', 'rightPinky'] },
  { label: '腿脚', joints: ['leftHip', 'rightHip', 'leftKnee', 'rightKnee', 'leftAnkle', 'rightAnkle', 'leftToe', 'rightToe'] },
];

const toFixedNumber = (value: number, digits = 2) => Number(value.toFixed(digits));

const getActorAssetLabel = (actor: ReferenceActor) =>
  ACTOR_ASSETS.find(asset => asset.id === actor.assetId)?.label || actor.assetId;

const getPropAssetLabel = (prop: ReferenceProp) =>
  prop.generatedAsset?.label || PROP_ASSETS.find(asset => asset.id === prop.assetId)?.label || prop.assetId;

type AxisKey = keyof Vector3Value;

const axisMeta: Record<AxisKey, { label: string; name: string; color: string }> = {
  x: { label: 'X', name: '俯仰', color: '#fb7185' },
  y: { label: 'Y', name: '朝向', color: '#22c55e' },
  z: { label: 'Z', name: '侧倾', color: '#38bdf8' },
};

const roundAngle = (value: number) => Number(value.toFixed(1));
const negativeAngleSteps = [-10, -1, -0.1] as const;
const positiveAngleSteps = [10, 1, 0.1] as const;

const getStepLabel = (step: number) => `${step > 0 ? '+' : ''}${step}`;

interface NumberControlProps {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
}

function NumberControl({ label, value, min, max, step = 0.01, onChange }: NumberControlProps) {
  const hasRange = typeof min === 'number' && typeof max === 'number';
  const handleChange = (rawValue: string) => {
    const next = Number(rawValue);
    if (!Number.isFinite(next)) return;
    onChange(next);
  };

  return (
    <label className={`${hasRange ? 'grid-cols-[42px_1fr_74px]' : 'grid-cols-[42px_1fr]'} grid items-center gap-2 text-ui-caption`}>
      <span className="font-mono text-text-main/55">{label}</span>
      {hasRange && (
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={event => handleChange(event.currentTarget.value)}
          className="min-w-0 accent-primary"
        />
      )}
      <input
        type="number"
        min={hasRange ? min : undefined}
        max={hasRange ? max : undefined}
        step={step}
        value={toFixedNumber(value)}
        onChange={event => handleChange(event.currentTarget.value)}
        className="h-8 rounded-ui-sm border-line border-border-line/20 bg-bg-input px-2 text-right font-mono text-ui-caption text-text-main/80 outline-none focus:border-primary/45"
      />
    </label>
  );
}

interface AngleAxisControlProps {
  axis: AxisKey;
  value: number;
  onChange: (value: number) => void;
}

function AngleAxisControl({ axis, value, onChange }: AngleAxisControlProps) {
  const meta = axisMeta[axis];
  const buttonClass = 'h-7 rounded-ui-sm border-line border-border-line/15 bg-bg-input text-ui-micro font-black text-text-main/60 hover:border-primary/30 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35';

  const step = (amount: number) => {
    onChange(roundAngle(value + amount));
  };

  const handleInputChange = (rawValue: string) => {
    const next = Number(rawValue);
    if (Number.isFinite(next)) onChange(roundAngle(next));
  };

  return (
    <div className="rounded-ui-md border-line border-border-line/15 bg-bg-panel/70 p-2.5">
      <div className="mb-2 flex items-center gap-2">
        <span className="flex items-center gap-2">
          <span className="font-mono text-ui-micro font-black" style={{ color: meta.color }}>{meta.label}</span>
          <span className="truncate text-ui-micro text-text-main/45">{meta.name}</span>
        </span>
      </div>
      <input
        type="number"
        step={0.1}
        value={roundAngle(value)}
        onChange={event => handleInputChange(event.currentTarget.value)}
        className="h-8 w-full rounded-ui-sm border-line border-border-line/15 bg-bg-input px-2 text-right font-mono text-ui-caption text-text-main/85 outline-none focus:border-primary/45"
      />
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {negativeAngleSteps.map(amount => (
          <button key={amount} type="button" onClick={() => step(amount)} className={buttonClass}>
            {getStepLabel(amount)}
          </button>
        ))}
      </div>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {positiveAngleSteps.map(amount => (
          <button key={amount} type="button" onClick={() => step(amount)} className={buttonClass}>
            {getStepLabel(amount)}
          </button>
        ))}
      </div>
    </div>
  );
}

interface AngleVectorControlProps {
  value: Vector3Value;
  onChange: (value: Vector3Value) => void;
}

function AngleVectorControl({ value, onChange }: AngleVectorControlProps) {
  return (
    <div className="flex flex-col gap-2">
      {(['x', 'y', 'z'] as const).map(axis => (
        <AngleAxisControl
          key={axis}
          axis={axis}
          value={value[axis]}
          onChange={next => onChange({ ...value, [axis]: next })}
        />
      ))}
    </div>
  );
}

interface VectorControlProps {
  value: Vector3Value;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: Vector3Value) => void;
}

function VectorControl({ value, min = -5, max = 5, step = 0.01, onChange }: VectorControlProps) {
  return (
    <div className="flex flex-col gap-2">
      {(['x', 'y', 'z'] as const).map(axis => (
        <NumberControl
          key={axis}
          label={axis.toUpperCase()}
          min={min}
          max={max}
          step={step}
          value={value[axis]}
          onChange={next => onChange({ ...value, [axis]: next })}
        />
      ))}
    </div>
  );
}

function EmptyInspector() {
  return (
    <div className="rounded-ui-md border-line border-border-line/15 bg-bg-input/45 p-4 text-ui-caption text-text-main/55">
      选择人物、关节或物品后，在这里调整位置、旋转和姿势参数。
    </div>
  );
}

interface JointPickerProps {
  actorId: string;
  activeJoint?: HumanoidJointName;
  onSelectionChange: (selection: Selection) => void;
}

interface CollapsibleInspectorSectionProps {
  children: ReactNode;
  open: boolean;
  title: string;
  tone?: 'primary' | 'default';
  onToggle: () => void;
}

function CollapsibleInspectorSection({
  children,
  open,
  title,
  tone = 'default',
  onToggle,
}: CollapsibleInspectorSectionProps) {
  const sectionTone = tone === 'primary'
    ? 'border-primary/20 bg-primary/6'
    : 'border-border-line/15 bg-bg-input/45';
  const titleTone = tone === 'primary' ? 'text-primary' : 'text-text-main/80';

  return (
    <section className={`rounded-ui-md border-line p-3.5 ${sectionTone}`}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex w-full items-center justify-between gap-3 text-left"
      >
        <span className={`text-ui-caption font-black ${titleTone}`}>{title}</span>
        <span className="rounded-ui-sm border-line border-border-line/15 bg-bg-panel/70 px-2 py-1 text-ui-micro font-bold text-text-main/55">
          {open ? '收起' : '展开'}
        </span>
      </button>
      {open && <div className="mt-3">{children}</div>}
    </section>
  );
}

function JointPicker({ actorId, activeJoint, onSelectionChange }: JointPickerProps) {
  return (
    <div className="flex flex-col gap-3">
      {jointGroups.map(group => (
        <div key={group.label}>
          <div className="mb-1.5 text-ui-micro font-mono uppercase tracking-wide text-text-main/38">{group.label}</div>
          <div className="grid grid-cols-3 gap-2">
            {group.joints.map(jointName => (
              <button
                key={jointName}
                type="button"
                aria-pressed={jointName === activeJoint}
                data-reference-joint={jointName}
                onClick={() => onSelectionChange({ type: 'joint', actorId, jointName })}
                className={`rounded-ui-sm border-line px-2 py-2 text-ui-micro font-bold transition-colors ${
                  jointName === activeJoint
                    ? 'border-secondary/40 bg-secondary/15 text-secondary'
                    : 'border-border-line/15 bg-bg-panel/70 text-text-main/55 hover:border-secondary/30 hover:text-secondary'
                }`}
              >
                {jointLabels[jointName]}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

interface BackgroundInspectorProps {
  background: ReferenceBackgroundImage;
  onBackgroundTransformChange: (backgroundId: string, patch: Partial<ReferenceBackgroundTransform>) => void;
}

function BackgroundInspector({ background, onBackgroundTransformChange }: BackgroundInspectorProps) {
  if (!background) return null;

  const transform = background.transform;
  const resetBackground = () => onBackgroundTransformChange(background.id, createDefaultBackgroundTransform());

  return (
    <section className="rounded-ui-md border-line border-secondary/20 bg-secondary/6 p-3.5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-ui-caption font-black text-secondary">背景图节点</div>
          <div className="mt-1 truncate text-ui-micro text-text-main/45">{background.name}</div>
        </div>
        <button
          type="button"
          onClick={resetBackground}
          className="rounded-ui-sm border-line border-border-line/20 bg-bg-input px-2.5 py-1 text-ui-micro font-bold text-text-main/60 hover:border-secondary/35 hover:text-secondary"
        >
          重置
        </button>
      </div>

      <div className="flex flex-col gap-3">
        <div>
          <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">位置 XYZ</div>
          <VectorControl
            value={transform.position}
            min={-8}
            max={8}
            step={0.01}
            onChange={position => onBackgroundTransformChange(background.id, { position })}
          />
        </div>
        <div>
          <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">旋转 XYZ</div>
          <AngleVectorControl
            value={transform.rotation}
            onChange={rotation => onBackgroundTransformChange(background.id, { rotation })}
          />
        </div>
        <NumberControl
          label="缩放"
          min={0.2}
          max={5}
          step={0.01}
          value={transform.scale}
          onChange={scale => onBackgroundTransformChange(background.id, { scale })}
        />
        <NumberControl
          label="透明"
          min={0.1}
          max={1}
          step={0.01}
          value={transform.opacity}
          onChange={opacity => onBackgroundTransformChange(background.id, { opacity })}
        />
      </div>
    </section>
  );
}

export default function SelectionInspector({
  scene,
  selection,
  onActorRootChange,
  onJointRotationChange,
  onPropTransformChange,
  onBackgroundTransformChange,
  onSelectionChange,
  onExportRatioChange,
  onExportFrameScaleChange,
  onExportImage,
}: SelectionInspectorProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [rootSectionOpen, setRootSectionOpen] = useState(false);
  const [jointListOpen, setJointListOpen] = useState(false);
  const selectedActor = selection?.type === 'actor' || selection?.type === 'joint'
    ? scene.actors.find(actor => actor.id === selection.actorId)
    : undefined;
  const selectedProp = selection?.type === 'prop'
    ? scene.props.find(prop => prop.id === selection.propId)
    : undefined;
  const selectedBackground = selection?.type === 'background'
    ? scene.backgroundImages.find(background => background.id === selection.backgroundId)
    : undefined;
  const frameScale = clampFrameScale(scene.exportFrameScale);
  const handleFrameScaleChange = (scale: number) => onExportFrameScaleChange(clampFrameScale(scale));
  const selectedJoint = selection?.type === 'joint' && selectedActor
    ? selectedActor.joints[selection.jointName]
    : undefined;
  const selectionKey = !selection
    ? 'none'
    : selection.type === 'prop'
      ? `prop:${selection.propId}`
      : selection.type === 'joint'
        ? `joint:${selection.actorId}:${selection.jointName}`
        : selection.type === 'background'
          ? `background:${selection.backgroundId}`
          : `actor:${selection.actorId}`;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [selectionKey]);

  useEffect(() => {
    if (selection?.type !== 'joint' || !jointListOpen) return;

    const frame = window.requestAnimationFrame(() => {
      const currentJointButton = scrollRef.current?.querySelector<HTMLElement>(
        `[data-reference-joint="${selection.jointName}"]`,
      );
      currentJointButton?.scrollIntoView({ block: 'center', inline: 'nearest' });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [jointListOpen, selectionKey, selection?.type]);

  return (
    <aside className="w-[248px] 2xl:w-[270px] shrink-0 rounded-panel border-line border-secondary/20 bg-bg-panel/75 shadow-panel min-h-0 overflow-hidden flex flex-col" style={{ backdropFilter: 'var(--panel-blur)' }}>
      <div className="border-b-line border-border-line/15 p-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-ui-label font-black text-text-main/90">属性检查器</div>
            <div className="mt-1 truncate text-ui-caption text-text-main/45">
              {selection?.type === 'joint' && selectedActor ? `${selectedActor.label} / ${jointLabels[selection.jointName]}` : null}
              {selection?.type === 'actor' && selectedActor ? `${selectedActor.label} / ${getActorAssetLabel(selectedActor)}` : null}
              {selection?.type === 'prop' && selectedProp ? `${selectedProp.label} / ${getPropAssetLabel(selectedProp)}` : null}
              {selection?.type === 'background' && selectedBackground ? `背景图 / ${selectedBackground.name}` : null}
              {!selection ? '未选择对象' : null}
            </div>
          </div>
          <span className="rounded-full border-line border-secondary/25 bg-secondary/10 px-2.5 py-1 text-ui-micro font-mono text-secondary">
            3D
          </span>
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-3">
        {!selection && <EmptyInspector />}

        {selection?.type === 'background' && selectedBackground && (
          <BackgroundInspector
            background={selectedBackground}
            onBackgroundTransformChange={onBackgroundTransformChange}
          />
        )}

        {selection?.type === 'actor' && selectedActor && (
          <div className="flex flex-col gap-4">
            <CollapsibleInspectorSection
              open={rootSectionOpen}
              title="人物根节点"
              tone="primary"
              onToggle={() => setRootSectionOpen(open => !open)}
            >
              <div className="flex flex-col gap-3">
                <div>
                  <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">位置 XYZ</div>
                  <VectorControl
                    value={selectedActor.root.position}
                    min={-5}
                    max={5}
                    step={0.01}
                    onChange={position => onActorRootChange(selectedActor.id, { position })}
                  />
                </div>
                <div>
                  <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">整体旋转 XYZ</div>
                  <AngleVectorControl
                    value={selectedActor.root.rotation}
                    onChange={rotation => onActorRootChange(selectedActor.id, { rotation })}
                  />
                </div>
                <NumberControl
                  label="缩放"
                  min={0.35}
                  max={2.2}
                  step={0.01}
                  value={selectedActor.root.scale}
                  onChange={scale => onActorRootChange(selectedActor.id, { scale })}
                />
                <NumberControl
                  label="身高"
                  min={0.8}
                  max={2.25}
                  step={0.01}
                  value={selectedActor.root.height}
                  onChange={height => onActorRootChange(selectedActor.id, { height })}
                />
              </div>
            </CollapsibleInspectorSection>

            <CollapsibleInspectorSection
              open={jointListOpen}
              title="关键关节"
              onToggle={() => setJointListOpen(open => !open)}
            >
              <JointPicker actorId={selectedActor.id} onSelectionChange={onSelectionChange} />
            </CollapsibleInspectorSection>
          </div>
        )}

        {selection?.type === 'joint' && selectedActor && selectedJoint && (
          <div className="flex flex-col gap-4">
            <section className="rounded-ui-md border-line border-secondary/20 bg-secondary/6 p-3.5">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="text-ui-caption font-black text-secondary">{jointLabels[selection.jointName]}</div>
                <button
                  type="button"
                  onClick={() => onJointRotationChange(selectedActor.id, selection.jointName, { x: 0, y: 0, z: 0 })}
                  className="rounded-ui-sm border-line border-border-line/20 bg-bg-input px-2.5 py-1 text-ui-micro font-bold text-text-main/60 hover:border-secondary/35 hover:text-secondary"
                >
                  归零
                </button>
              </div>
              <div>
                <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">精细调整 / 精确数值 XYZ</div>
                <AngleVectorControl
                  value={selectedJoint.rotation}
                  onChange={rotation => onJointRotationChange(selectedActor.id, selection.jointName, rotation)}
                />
              </div>
            </section>

            <CollapsibleInspectorSection
              open={jointListOpen}
              title="关键关节"
              onToggle={() => setJointListOpen(open => !open)}
            >
              <JointPicker actorId={selectedActor.id} activeJoint={selection.jointName} onSelectionChange={onSelectionChange} />
            </CollapsibleInspectorSection>
          </div>
        )}

        {selection?.type === 'prop' && selectedProp && (
          <section className="rounded-ui-md border-line border-secondary/20 bg-secondary/6 p-3.5">
            <div className="mb-3 text-ui-caption font-black text-secondary">物品节点</div>
            <div className="flex flex-col gap-3">
              <div>
                <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">位置 XYZ</div>
                <VectorControl
                  value={selectedProp.transform.position}
                  min={-5}
                  max={5}
                  step={0.01}
                  onChange={position => onPropTransformChange(selectedProp.id, { position })}
                />
              </div>
              <div>
                <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">旋转 XYZ</div>
                <VectorControl
                  value={selectedProp.transform.rotation}
                  min={-180}
                  max={180}
                  step={1}
                  onChange={rotation => onPropTransformChange(selectedProp.id, { rotation })}
                />
              </div>
              <NumberControl
                label="缩放"
                min={0.2}
                max={3}
                step={0.01}
                value={selectedProp.transform.scale}
                onChange={scale => onPropTransformChange(selectedProp.id, { scale })}
              />
            </div>
          </section>
        )}
      </div>

      <div className="border-t-line border-border-line/15 p-3">
        <div className="mb-2 text-ui-micro font-mono uppercase tracking-wide text-text-main/45">参考图比例</div>
        <div className="mb-3 grid grid-cols-5 gap-1.5">
          {exportRatios.map(ratio => (
            <button
              key={ratio}
              type="button"
              onClick={() => onExportRatioChange(ratio)}
              data-reference-export-ratio={ratio}
              className={`rounded-ui-sm border-line px-1.5 py-2 text-ui-micro font-black transition-colors ${
                scene.exportRatio === ratio
                  ? 'border-primary/40 bg-primary/15 text-primary'
                  : 'border-border-line/15 bg-bg-input/50 text-text-main/55 hover:border-primary/30 hover:text-primary'
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>
        <div className="mb-3 rounded-ui-md border-line border-border-line/15 bg-bg-input/45 p-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-ui-micro font-mono uppercase tracking-wide text-text-main/45">取景框大小</span>
            <span className="rounded-ui-sm border-line border-secondary/25 bg-secondary/10 px-2 py-1 text-ui-micro font-black text-secondary">
              {formatFrameScale(frameScale)}
            </span>
          </div>
          <input
            type="range"
            min={frameScaleMin}
            max={frameScaleMax}
            step={0.01}
            value={frameScale}
            data-reference-frame-scale="true"
            onInput={event => handleFrameScaleChange(Number(event.currentTarget.value))}
            onChange={event => handleFrameScaleChange(Number(event.target.value))}
            className="h-5 w-full accent-primary"
          />
          <div className="mt-2 grid grid-cols-5 gap-1.5">
            {frameScaleSteps.map(step => (
              <button
                key={step}
                type="button"
                onClick={() => handleFrameScaleChange(frameScale + step)}
                className="h-7 rounded-ui-sm border-line border-border-line/15 bg-bg-panel/55 text-ui-micro font-black text-text-main/60 transition-colors hover:border-primary/30 hover:text-primary"
              >
                {step > 0 ? '+' : ''}{Math.round(step * 100)}%
              </button>
            ))}
            <button
              type="button"
              onClick={() => handleFrameScaleChange(1)}
              className="h-7 rounded-ui-sm border-line border-secondary/25 bg-secondary/10 text-ui-micro font-black text-secondary transition-colors hover:bg-secondary/15"
            >
              重置
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={onExportImage}
            className="h-10 rounded-ui-md border-line border-primary/35 bg-primary/12 px-2 text-ui-caption font-black text-primary shadow-btn transition-colors hover:bg-primary/18"
          >
            导出图片
          </button>
        </div>
      </div>
    </aside>
  );
}
