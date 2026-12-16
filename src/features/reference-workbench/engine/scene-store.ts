import { ACTOR_ASSETS, PROP_ASSETS } from '../data/asset-manifest';
import { REFERENCE_ACTOR_COLORS } from '../data/reference-colors';
import {
  HUMANOID_JOINT_NAMES,
  type ExportRatio,
  type GeneratedReferencePropAsset,
  type HumanoidJointName,
  type ReferenceActor,
  type ReferenceBackgroundImage,
  type ReferenceBackgroundTransform,
  type ReferenceJoint,
  type ReferenceProp,
  type ReferenceScene,
  type ReferenceTransform,
  type Selection,
  type Vector3Value,
} from '../types';

const zeroVector = (): Vector3Value => ({ x: 0, y: 0, z: 0 });

const createId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const DEFAULT_ACTOR_HEIGHT = 1.76;

export const createDefaultBackgroundTransform = (): ReferenceBackgroundTransform => ({
  position: { x: 0, y: 1.45, z: -3.2 },
  rotation: { x: 0, y: 0, z: 0 },
  scale: 1,
  opacity: 1,
});

export const createBackgroundImage = (
  name: string,
  dataUrl: string,
  width: number,
  height: number,
  index: number,
): ReferenceBackgroundImage => {
  const transform = createDefaultBackgroundTransform();
  return {
    id: createId('background'),
    name: name || `背景图${index + 1}`,
    dataUrl,
    width,
    height,
    transform: {
      ...transform,
      position: {
        ...transform.position,
        x: transform.position.x + index * 0.12,
        z: transform.position.z - index * 0.04,
      },
    },
  };
};

const unrestrictedJointLimit: ReferenceJoint['limits'] = {
  x: [-360, 360],
  y: [-360, 360],
  z: [-360, 360],
};

const normalizeRotationValue = (value: number) => (
  Number.isFinite(value) ? Number(value.toFixed(2)) : 0
);

const createJoint = (jointName: HumanoidJointName): ReferenceJoint => {
  return {
    boneName: jointName,
    rotation: zeroVector(),
    limits: unrestrictedJointLimit,
  };
};

export const createActorJoints = (): Record<HumanoidJointName, ReferenceJoint> =>
  HUMANOID_JOINT_NAMES.reduce((joints, jointName) => {
    joints[jointName] = createJoint(jointName);
    return joints;
  }, {} as Record<HumanoidJointName, ReferenceJoint>);

export const createActorFromAsset = (
  assetId: string,
  index: number,
  position?: Partial<Vector3Value>,
): ReferenceActor => {
  const asset = ACTOR_ASSETS.find(item => item.id === assetId) || ACTOR_ASSETS[0];
  if (!asset) {
    throw new Error('人物库为空，无法创建人物。');
  }
  return {
    id: createId('actor'),
    assetId: asset.id,
    label: `角色${String.fromCharCode(65 + index)}`,
    color: REFERENCE_ACTOR_COLORS[index % REFERENCE_ACTOR_COLORS.length]?.value || asset.color,
    root: {
      position: {
        x: position?.x ?? (index - 1) * 1.35,
        y: position?.y ?? 0,
        z: position?.z ?? 0,
      },
      rotation: zeroVector(),
      scale: 1,
      height: asset.profile?.height ?? DEFAULT_ACTOR_HEIGHT,
    },
    joints: createActorJoints(),
    showJoints: true,
  };
};

export const createPropFromAsset = (
  assetId: string,
  index: number,
  position?: Partial<Vector3Value>,
): ReferenceProp => {
  const asset = PROP_ASSETS.find(item => item.id === assetId) || PROP_ASSETS[0];
  return {
    id: createId('prop'),
    assetId: asset.id,
    label: asset.label,
    transform: {
      position: {
        x: position?.x ?? 1.8 + (index % 4) * 0.45,
        y: position?.y ?? 0,
        z: position?.z ?? 1.2 + Math.floor(index / 4) * 0.55,
      },
      rotation: zeroVector(),
      scale: asset.defaultScale,
    },
  };
};

export const createPropFromGeneratedAsset = (
  asset: GeneratedReferencePropAsset,
  index: number,
  position?: Partial<Vector3Value>,
): ReferenceProp => ({
  id: createId('prop'),
  assetId: asset.id,
  label: asset.label,
  generatedAsset: asset,
  transform: {
    position: {
      x: position?.x ?? 1.8 + (index % 4) * 0.45,
      y: position?.y ?? 0,
      z: position?.z ?? 1.2 + Math.floor(index / 4) * 0.55,
    },
    rotation: zeroVector(),
    scale: asset.defaultScale,
  },
});

export const buildPromptSummary = (scene: Pick<ReferenceScene, 'actors' | 'props' | 'exportRatio' | 'backgroundImages'>) => {
  const actorLines = scene.actors
    .filter(actor => !actor.hidden)
    .map(actor => {
      const activeJoints = HUMANOID_JOINT_NAMES
        .filter(jointName => {
          const rotation = actor.joints[jointName].rotation;
          return Math.abs(rotation.x) + Math.abs(rotation.y) + Math.abs(rotation.z) > 1;
        })
        .map(jointName => `${jointName}(${Math.round(actor.joints[jointName].rotation.x)},${Math.round(actor.joints[jointName].rotation.y)},${Math.round(actor.joints[jointName].rotation.z)})`);
      return `${actor.label}: 位置X${actor.root.position.x.toFixed(1)} Y${actor.root.position.y.toFixed(1)} Z${actor.root.position.z.toFixed(1)}, 身体旋转X${Math.round(actor.root.rotation.x)} Y${Math.round(actor.root.rotation.y)} Z${Math.round(actor.root.rotation.z)}度, 身高${actor.root.height.toFixed(2)}；关节${activeJoints.length ? activeJoints.join(' / ') : '自然站姿'}`;
    });
  const propLines = scene.props
    .filter(prop => !prop.hidden)
    .map(prop => {
      const generatedHint = prop.generatedAsset ? `，AI 生成模型：${prop.generatedAsset.description}` : '';
      return `${prop.label}: X${prop.transform.position.x.toFixed(1)} Y${prop.transform.position.y.toFixed(1)} Z${prop.transform.position.z.toFixed(1)}${generatedHint}`;
    });
  const backgroundLines = scene.backgroundImages
    .filter(background => !background.hidden)
    .map((background, index) => [
      `背景${index + 1}${background.name ? `（${background.name}）` : ''}`,
      `位置X${background.transform.position.x.toFixed(1)} Y${background.transform.position.y.toFixed(1)} Z${background.transform.position.z.toFixed(1)}`,
      `旋转X${Math.round(background.transform.rotation.x)} Y${Math.round(background.transform.rotation.y)} Z${Math.round(background.transform.rotation.z)}度`,
      `缩放${background.transform.scale.toFixed(2)}`,
    ].join('，'));
  const backgroundLine = backgroundLines.length
    ? `背景参考：使用 ${backgroundLines.length} 张上传背景图作为可调整背景板；${backgroundLines.join('；')}，用于环境、透视和构图参考。`
    : '背景参考：无上传背景图。';
  return [
    `参考工作台导出，画幅${scene.exportRatio}。`,
    actorLines.length ? `人物姿势与站位：${actorLines.join('；')}` : '人物姿势与站位：无。',
    propLines.length ? `物品和空间关系：${propLines.join('；')}` : '物品和空间关系：无。',
    backgroundLine,
    '生成图片时以导出图中真实可见的人物外观、姿势、身体朝向、构图、镜头和空间关系为准。',
  ].join('\n');
};

export const createInitialReferenceScene = (): ReferenceScene => {
  const actors = [
    createActorFromAsset('vroid-fem', 0, { x: -1.25 }),
    createActorFromAsset('vroid-masc', 1, { x: -0.15, z: 0.05 }),
  ];
  const props = [
    createPropFromAsset('table', 0, { x: 2.1, z: 0.75 }),
    createPropFromAsset('chair', 1, { x: 2.75, z: -0.2 }),
    createPropFromAsset('window', 2, { x: 2.8, y: 1.35, z: -1.35 }),
  ];
  const baseScene = {
    actors,
    props,
    selection: actors[0] ? ({ type: 'actor', actorId: actors[0].id } as Selection) : null,
    exportRatio: '3:4' as ExportRatio,
    exportFrameScale: 1,
    backgroundImages: [],
    camera: {
      distance: 10.2,
      target: { x: 0.12, y: 0.78, z: 0 },
    },
    promptSummary: '',
  };
  return {
    ...baseScene,
    promptSummary: buildPromptSummary(baseScene),
  };
};

export const withPromptSummary = (scene: ReferenceScene): ReferenceScene => ({
  ...scene,
  promptSummary: buildPromptSummary(scene),
});

export const clampVectorToJointLimits = (
  value: Vector3Value,
  _joint: ReferenceJoint,
): Vector3Value => ({
  x: normalizeRotationValue(value.x),
  y: normalizeRotationValue(value.y),
  z: normalizeRotationValue(value.z),
});

export const updateTransform = (
  current: ReferenceTransform,
  patch: Partial<ReferenceTransform>,
): ReferenceTransform => ({
  position: patch.position ? { ...current.position, ...patch.position } : current.position,
  rotation: patch.rotation ? { ...current.rotation, ...patch.rotation } : current.rotation,
  scale: patch.scale ?? current.scale,
});

export const updateBackgroundTransform = (
  current: ReferenceBackgroundTransform,
  patch: Partial<ReferenceBackgroundTransform>,
): ReferenceBackgroundTransform => ({
  position: patch.position ? { ...current.position, ...patch.position } : current.position,
  rotation: patch.rotation ? { ...current.rotation, ...patch.rotation } : current.rotation,
  scale: patch.scale ?? current.scale,
  opacity: patch.opacity ?? current.opacity,
});
