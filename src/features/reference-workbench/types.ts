export type Vector3Value = {
  x: number;
  y: number;
  z: number;
};

export type ExportRatio = '1:1' | '3:4' | '4:3' | '9:16' | '16:9';

export type LibraryTab = 'actors' | 'props';

export const HUMANOID_JOINT_NAMES = [
  'head',
  'neck',
  'chest',
  'torso',
  'abdomen',
  'waist',
  'leftShoulder',
  'leftUpperArm',
  'rightShoulder',
  'rightUpperArm',
  'leftElbow',
  'rightElbow',
  'leftWrist',
  'rightWrist',
  'leftThumb',
  'rightThumb',
  'leftIndex',
  'rightIndex',
  'leftMiddle',
  'rightMiddle',
  'leftRing',
  'rightRing',
  'leftPinky',
  'rightPinky',
  'leftHip',
  'rightHip',
  'leftKnee',
  'rightKnee',
  'leftAnkle',
  'rightAnkle',
  'leftToe',
  'rightToe',
] as const;

export type HumanoidJointName = typeof HUMANOID_JOINT_NAMES[number];

export type Selection =
  | { type: 'actor'; actorId: string }
  | { type: 'joint'; actorId: string; jointName: HumanoidJointName }
  | { type: 'prop'; propId: string }
  | { type: 'background'; backgroundId: string };

export type ReferenceTransform = {
  position: Vector3Value;
  rotation: Vector3Value;
  scale: number;
};

export type ReferenceBackgroundTransform = ReferenceTransform & {
  opacity: number;
};

export type JointLimit = {
  x: [number, number];
  y: [number, number];
  z: [number, number];
};

export type ReferenceJoint = {
  boneName: string;
  rotation: Vector3Value;
  limits: JointLimit;
};

export type ActorBodyProfile = {
  shoulderWidth: number;
  chestWidth: number;
  waistWidth: number;
  hipWidth: number;
  torsoHeight: number;
  limbThickness: number;
  legThickness: number;
  headScale: number;
  height: number;
  chestVolume: number;
  waistCurve: number;
};

export type ReferenceActorAsset = {
  id: string;
  label: string;
  group: string;
  color: string;
  description: string;
  source: string;
  license: string;
  format: 'vrm' | 'glb' | 'gltf' | 'fbx' | 'pack';
  modelUrl?: string;
  thumbnailUrl?: string;
  sourceUrl?: string;
  status: 'loadable' | 'candidate' | 'manual';
  profile?: ActorBodyProfile;
};

export type ReferencePropAsset = {
  id: string;
  label: string;
  group: string;
  description: string;
  defaultScale: number;
};

export type GeneratedPropPrimitiveKind = 'box' | 'cylinder' | 'sphere' | 'cone' | 'torus';

export type GeneratedPropPart = {
  kind: GeneratedPropPrimitiveKind;
  label: string;
  color: string;
  position: Vector3Value;
  rotation: Vector3Value;
  size?: Vector3Value;
  radius?: number;
  radiusTop?: number;
  radiusBottom?: number;
  tube?: number;
  height?: number;
};

export type GeneratedReferencePropAsset = {
  id: string;
  label: string;
  group: 'AI 生成';
  description: string;
  sourcePrompt: string;
  createdAt: number;
  storagePath: string;
  glbFileName: string;
  defaultScale: number;
  parts: GeneratedPropPart[];
};

export type ReferenceActor = {
  id: string;
  assetId: string;
  label: string;
  color: string;
  root: ReferenceTransform & {
    height: number;
  };
  joints: Record<HumanoidJointName, ReferenceJoint>;
  hidden?: boolean;
  locked?: boolean;
  showJoints?: boolean;
};

export type ReferenceProp = {
  id: string;
  assetId: string;
  label: string;
  transform: ReferenceTransform;
  generatedAsset?: GeneratedReferencePropAsset;
  hidden?: boolean;
  locked?: boolean;
};

export type ReferenceBackgroundImage = {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
  transform: ReferenceBackgroundTransform;
  hidden?: boolean;
  locked?: boolean;
};

export type CameraState = {
  distance: number;
  target: Vector3Value;
};

export type ReferenceScene = {
  actors: ReferenceActor[];
  props: ReferenceProp[];
  selection: Selection | null;
  exportRatio: ExportRatio;
  exportFrameScale: number;
  backgroundImages: ReferenceBackgroundImage[];
  camera: CameraState;
  promptSummary: string;
};

export type ReferenceExportPayload = {
  file: File;
  dataUrl: string;
  promptSummary: string;
};

export type ImportedAssetSummary = {
  name: string;
  kind: 'actor' | 'prop';
  mappedJoints: string[];
  missingJoints: string[];
};
