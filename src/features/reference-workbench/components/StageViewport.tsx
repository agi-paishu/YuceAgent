import { useEffect, useRef, useState, type MouseEvent, type MutableRefObject, type PointerEvent } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { ACTOR_ASSETS } from '../data/asset-manifest';
import { cloneSkinnedAsset, collectBoneNames, loadReferenceAssetFromUrl } from '../engine/asset-loader';
import { getExportSize, getViewportFrameRect } from '../engine/export-reference';
import { mapBoneNamesToHumanoidJoints } from '../engine/humanoid-rig';
import { addGeneratedPropMeshes } from '../engine/procedural-props';
import { addActorSurfaceWireframe } from '../engine/topology-overlay';
import { ORBIT_MAX_DISTANCE, ORBIT_MIN_DISTANCE, getWheelDollyStep, normalizeWheelDelta } from '../engine/viewport-navigation';
import { logRuntime } from '../../../utils/runtime-logger';
import {
  HUMANOID_JOINT_NAMES,
  type ExportRatio,
  type HumanoidJointName,
  type ReferenceActorAsset,
  type ReferenceActor,
  type ReferenceProp,
  type ReferenceScene,
  type ReferenceTransform,
  type Selection,
  type Vector3Value,
} from '../types';

type TransformMode = 'translate' | 'rotate' | 'scale';
type SelectableKind = 'actor' | 'joint' | 'prop' | 'background';

type LoadedActorAsset = {
  object?: THREE.Object3D;
  boneMap: Partial<Record<HumanoidJointName, string>>;
  mappedJointCount: number;
  error?: string;
};

export interface StageViewportHandle {
  exportPng: (ratio: ExportRatio, frameScale: number) => string | null;
}

interface StageViewportProps {
  sceneState: ReferenceScene;
  apiRef: MutableRefObject<StageViewportHandle | null>;
  onSelectionChange: (selection: Selection) => void;
  onActorRootChange: (actorId: string, patch: Partial<ReferenceTransform & { height: number }>) => void;
  onJointRotationChange: (actorId: string, jointName: HumanoidJointName, rotation: Vector3Value) => void;
  onPropTransformChange: (propId: string, patch: Partial<ReferenceTransform>) => void;
  onBackgroundTransformChange: (backgroundId: string, patch: Partial<ReferenceTransform & { opacity: number }>) => void;
}

type SceneRefs = {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  orbitControls: OrbitControls;
  transformControls: TransformControls;
  transformHelper: THREE.Object3D;
  contentRoot: THREE.Group;
  floorMaterial: THREE.MeshStandardMaterial;
};

type SelectablePayload =
  | { kind: 'actor'; actorId: string }
  | { kind: 'joint'; actorId: string; jointName: HumanoidJointName }
  | { kind: 'prop'; propId: string }
  | { kind: 'background'; backgroundId: string };

const actorNodeKey = (actorId: string) => `actor:${actorId}`;
const jointNodeKey = (actorId: string, jointName: HumanoidJointName) => `joint:${actorId}:${jointName}`;
const jointMarkerNodeKey = (actorId: string, jointName: HumanoidJointName) => `joint-marker:${actorId}:${jointName}`;
const propNodeKey = (propId: string) => `prop:${propId}`;
const backgroundNodeKey = (backgroundId: string) => `background:${backgroundId}`;
const PRESERVE_SHARED_GEOMETRY_KEY = 'referenceWorkbenchPreserveSharedGeometry';
const REFERENCE_HELPER_KEY = 'referenceWorkbenchHelper';
const TRANSFORM_CONTROL_SIZE: Record<SelectableKind, number> = {
  actor: 0.42,
  joint: 0.24,
  prop: 0.36,
  background: 0.42,
};
const JOINT_HOTSPOT_SIZE = 22;
const JOINT_MARKER_RADIUS = 0.032;
const SELECTED_JOINT_MARKER_RADIUS = 0.052;
const JOINT_MARKER_COLOR = '#facc15';
const SELECTED_JOINT_MARKER_COLOR = '#22d3ee';
const STANDARD_ACTOR_SURFACE_COLOR = '#d8b89e';
const STANDARD_ACTOR_SURFACE_ASSET_IDS = new Set(['vroid-fem', 'vroid-masc']);
const DEFAULT_STAGE_BACKGROUND = '#050816';
const PRESERVE_ACTOR_DETAIL_MATERIAL_PATTERN = /face|eye|iris|highlight|brow|eyeline|mouth|lip|tooth|teeth|hair/i;
const BACKGROUND_ALPHA_TEST = 0.05;
const BACKGROUND_DEPTH_WRITE_OPACITY = 0.99;

const degToRad = (value: number) => THREE.MathUtils.degToRad(value);
const radToDeg = (value: number) => THREE.MathUtils.radToDeg(value);

const applyVector = (target: THREE.Vector3, value: Vector3Value) => {
  target.set(value.x, value.y, value.z);
};

const applyEulerDegrees = (target: THREE.Euler, value: Vector3Value) => {
  target.set(degToRad(value.x), degToRad(value.y), degToRad(value.z), 'XYZ');
};

const vectorFromThree = (value: THREE.Vector3): Vector3Value => ({
  x: Number(value.x.toFixed(3)),
  y: Number(value.y.toFixed(3)),
  z: Number(value.z.toFixed(3)),
});

const vectorFromEuler = (value: THREE.Euler): Vector3Value => ({
  x: Math.round(radToDeg(value.x)),
  y: Math.round(radToDeg(value.y)),
  z: Math.round(radToDeg(value.z)),
});

const vectorDeltaFromEuler = (value: THREE.Euler, base?: THREE.Euler): Vector3Value => ({
  x: Math.round(radToDeg(value.x - (base?.x ?? 0))),
  y: Math.round(radToDeg(value.y - (base?.y ?? 0))),
  z: Math.round(radToDeg(value.z - (base?.z ?? 0))),
});

const applyEulerDeltaDegrees = (target: THREE.Euler, value: Vector3Value) => {
  const base = target.clone();
  target.set(
    base.x + degToRad(value.x),
    base.y + degToRad(value.y),
    base.z + degToRad(value.z),
    'XYZ',
  );
  return base;
};

const createMaterial = (color: string, roughness = 0.78) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.04,
  });

const markSelectable = (object: THREE.Object3D, payload: SelectablePayload) => {
  object.userData.selectable = payload;
};

const requestActorAssetLoad = (
  asset: ReferenceActorAsset,
  loadedActorAssets: MutableRefObject<Map<string, LoadedActorAsset>>,
  loadingActorAssetIds: MutableRefObject<Set<string>>,
  onAssetLoadChange: () => void,
) => {
  if (!asset.modelUrl) return;
  if (loadedActorAssets.current.has(asset.id) || loadingActorAssetIds.current.has(asset.id)) return;

  loadingActorAssetIds.current.add(asset.id);
  loadReferenceAssetFromUrl(asset.modelUrl, asset.label, asset.format)
    .then(({ object }) => {
      refreshRenderableBounds(object);
      const boneMap = mapBoneNamesToHumanoidJoints(collectBoneNames(object));
      loadedActorAssets.current.set(asset.id, {
        object,
        boneMap,
        mappedJointCount: Object.keys(boneMap).length,
      });
    })
    .catch(error => {
      const message = error instanceof Error ? error.message : '资产加载失败';
      logRuntime('system', 'error', `3D 人物模型加载失败：${asset.label}`, {
        id: asset.id,
        modelUrl: asset.modelUrl,
        format: asset.format,
        error: message,
      });
      loadedActorAssets.current.set(asset.id, {
        boneMap: {},
        mappedJointCount: 0,
        error: message,
      });
    })
    .finally(() => {
      loadingActorAssetIds.current.delete(asset.id);
      onAssetLoadChange();
    });
};

const markReferenceHelper = (object: THREE.Object3D) => {
  object.traverse(child => {
    child.userData[REFERENCE_HELPER_KEY] = true;
  });
  object.userData[REFERENCE_HELPER_KEY] = true;
};

const setReferenceHelpersVisible = (root: THREE.Object3D, visible: boolean) => {
  const previous: Array<{ object: THREE.Object3D; visible: boolean }> = [];
  root.traverse(child => {
    if (!child.userData[REFERENCE_HELPER_KEY]) return;
    previous.push({ object: child, visible: child.visible });
    child.visible = visible;
  });
  return () => previous.forEach(item => {
    item.object.visible = item.visible;
  });
};

const createCapsule = (radius: number, length: number, material: THREE.Material) => {
  const geometry = new THREE.CapsuleGeometry(radius, Math.max(0.01, length - radius * 2), 12, 18);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

const createBox = (size: [number, number, number], material: THREE.Material) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
};

const disposeObject = (object: THREE.Object3D) => {
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.userData[PRESERVE_SHARED_GEOMETRY_KEY]) mesh.geometry.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      material.forEach(item => item.dispose());
    } else if (material) {
      material.dispose();
    }
  });
};

const getSelectablePayload = (object: THREE.Object3D): SelectablePayload | null => {
  let current: THREE.Object3D | null = object;
  while (current) {
    const payload = current.userData.selectable as SelectablePayload | undefined;
    if (payload) return payload;
    current = current.parent;
  }
  return null;
};

const getPrioritySelectablePayload = (hits: THREE.Intersection<THREE.Object3D>[]) => {
  const payloads = hits
    .map(hit => getSelectablePayload(hit.object))
    .filter((item): item is SelectablePayload => Boolean(item));

  return payloads.find(payload => payload.kind === 'joint') || payloads[0] || null;
};

const getJointMarkerObject = (
  nodeMap: Map<string, THREE.Object3D>,
  actorId: string,
  jointName: HumanoidJointName,
) =>
  nodeMap.get(jointMarkerNodeKey(actorId, jointName))
  || nodeMap.get(jointNodeKey(actorId, jointName));

const cloneRenderableAsset = (object: THREE.Object3D) => {
  const clone = cloneSkinnedAsset(object);
  clone.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry) mesh.userData[PRESERVE_SHARED_GEOMETRY_KEY] = true;
    const material = mesh.material;
    if (Array.isArray(material)) {
      mesh.material = material.map(item => item.clone());
    } else if (material) {
      mesh.material = material.clone();
    }
  });
  return clone;
};

const findBoneByName = (object: THREE.Object3D, boneName?: string) => {
  if (!boneName) return undefined;
  let match: THREE.Bone | undefined;
  object.traverse(child => {
    if (!match && (child as THREE.Bone).isBone && child.name === boneName) {
      match = child as THREE.Bone;
    }
  });
  return match;
};

const refreshRenderableBounds = (object: THREE.Object3D) => {
  object.updateMatrixWorld(true);
  object.traverse(child => {
    const skinnedMesh = child as THREE.SkinnedMesh;
    if (skinnedMesh.isSkinnedMesh) {
      skinnedMesh.skeleton.update();
      skinnedMesh.computeBoundingBox();
      skinnedMesh.computeBoundingSphere();
      skinnedMesh.frustumCulled = false;
    }
  });
  new THREE.Box3().setFromObject(object);
};

const normalizeModelToActorHeight = (model: THREE.Object3D, actorHeight: number) => {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.y) || size.y <= 0) return;
  const scale = actorHeight / size.y;
  const center = box.getCenter(new THREE.Vector3());
  model.scale.multiplyScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
};

const createReferenceModelMaterial = (
  sourceMaterial: THREE.Material | undefined,
  meshName: string,
  fallbackColor: string,
  forceSkinTone = false,
) => {
  if (sourceMaterial && !forceSkinTone) {
    const material = sourceMaterial.clone();
    material.name = sourceMaterial.name ? `${sourceMaterial.name}-reference-original` : `${meshName}-reference-original`;
    material.needsUpdate = true;
    return material;
  }

  const material = new THREE.MeshStandardMaterial({
    color: fallbackColor || '#cbd5e1',
    roughness: forceSkinTone ? 0.72 : 0.84,
    metalness: 0.02,
  });
  material.name = forceSkinTone
    ? `${meshName || 'model'}-reference-skin-tone`
    : `${meshName || 'model'}-reference-fallback`;
  return material;
};

const disposeMaterial = (material: THREE.Material | THREE.Material[] | undefined) => {
  if (Array.isArray(material)) {
    material.forEach(item => item.dispose());
    return;
  }
  material?.dispose();
};

const shouldKeepOriginalActorMaterial = (meshName: string, materialName?: string) =>
  PRESERVE_ACTOR_DETAIL_MATERIAL_PATTERN.test(meshName)
  || (materialName ? PRESERVE_ACTOR_DETAIL_MATERIAL_PATTERN.test(materialName) : false);

const applyReferenceModelMaterial = (
  mesh: THREE.Mesh,
  fallbackColor: string,
  forceStandardSurface = false,
) => {
  const standardSkinTone = forceStandardSurface ? STANDARD_ACTOR_SURFACE_COLOR : '';
  if (Array.isArray(mesh.material)) {
    if (mesh.material.length === 0) {
      mesh.material = createReferenceModelMaterial(undefined, mesh.name, standardSkinTone || fallbackColor, Boolean(standardSkinTone));
      return;
    }
    const nextMaterials = mesh.material.map(material => {
      const useSkinTone = Boolean(standardSkinTone) && !shouldKeepOriginalActorMaterial(mesh.name, material.name);
      return createReferenceModelMaterial(material, mesh.name, standardSkinTone || fallbackColor, useSkinTone);
    });
    disposeMaterial(mesh.material);
    mesh.material = nextMaterials;
    return;
  }

  const materialName = mesh.material?.name;
  const useSkinTone = Boolean(standardSkinTone) && !shouldKeepOriginalActorMaterial(mesh.name, materialName);
  const nextMaterial = createReferenceModelMaterial(mesh.material || undefined, mesh.name, standardSkinTone || fallbackColor, useSkinTone);
  disposeMaterial(mesh.material || undefined);
  mesh.material = nextMaterial;
};

const markModelMeshesSelectable = (
  model: THREE.Object3D,
  actorId: string,
  color: string,
  selectableObjects: THREE.Object3D[],
  forceStandardSurface = false,
) => {
  model.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      applyReferenceModelMaterial(mesh, color, forceStandardSurface);
      markSelectable(mesh, { kind: 'actor', actorId });
      selectableObjects.push(mesh);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.visible = true;
    }
  });
};

const buildActorAssetPlaceholder = (
  actor: ReferenceActor,
  hasError: boolean,
  selectableObjects: THREE.Object3D[],
) => {
  const group = new THREE.Group();
  const placeholderMaterial = new THREE.MeshBasicMaterial({
    color: hasError ? '#ef4444' : actor.color,
    transparent: true,
    opacity: hasError ? 0.38 : 0.24,
    wireframe: true,
    depthWrite: false,
  });
  const placeholder = createBox([0.46, 1.12, 0.46], placeholderMaterial);
  placeholder.position.y = 0.56;
  placeholder.castShadow = false;
  placeholder.receiveShadow = false;
  markSelectable(placeholder, { kind: 'actor', actorId: actor.id });
  markReferenceHelper(placeholder);
  selectableObjects.push(placeholder);
  group.add(placeholder);
  return group;
};

const selectionFromPayload = (payload: SelectablePayload): Selection => {
  if (payload.kind === 'actor') return { type: 'actor', actorId: payload.actorId };
  if (payload.kind === 'joint') return { type: 'joint', actorId: payload.actorId, jointName: payload.jointName };
  if (payload.kind === 'background') return { type: 'background', backgroundId: payload.backgroundId };
  return { type: 'prop', propId: payload.propId };
};

const buildJointMarker = (options?: { visible?: boolean; selected?: boolean }) => {
  const marker = new THREE.Group();
  const hitTarget = new THREE.Mesh(
    new THREE.SphereGeometry(0.12, 10, 8),
    new THREE.MeshBasicMaterial({
      color: '#ffffff',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  );
  hitTarget.renderOrder = 29;
  marker.add(hitTarget);
  if (options?.visible) {
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(options.selected ? SELECTED_JOINT_MARKER_RADIUS : JOINT_MARKER_RADIUS, 16, 10),
      new THREE.MeshBasicMaterial({
        color: options.selected ? SELECTED_JOINT_MARKER_COLOR : JOINT_MARKER_COLOR,
        transparent: true,
        opacity: options.selected ? 1 : 0.94,
        depthTest: false,
        depthWrite: false,
      }),
    );
    dot.renderOrder = 31;
    marker.add(dot);
  }
  markReferenceHelper(marker);
  return marker;
};

const createJointPivot = (
  actor: ReferenceActor,
  jointName: HumanoidJointName,
  nodeMap: Map<string, THREE.Object3D>,
  selectableObjects: THREE.Object3D[],
  selectedJointName?: HumanoidJointName | null,
) => {
  const pivot = new THREE.Group();
  applyEulerDegrees(pivot.rotation, actor.joints[jointName].rotation);
  const marker = buildJointMarker({
    visible: actor.showJoints,
    selected: selectedJointName === jointName,
  });
  markSelectable(marker, { kind: 'joint', actorId: actor.id, jointName });
  selectableObjects.push(marker);
  pivot.add(marker);
  nodeMap.set(jointNodeKey(actor.id, jointName), pivot);
  nodeMap.set(jointMarkerNodeKey(actor.id, jointName), marker);
  return pivot;
};

const addHumanFace = (head: THREE.Mesh, headRadius: number) => {
  const eyeMaterial = new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.5 });
  const noseMaterial = new THREE.MeshStandardMaterial({ color: '#1f2937', roughness: 0.7 });
  const leftEye = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.09, 10, 8), eyeMaterial);
  const rightEye = new THREE.Mesh(new THREE.SphereGeometry(headRadius * 0.09, 10, 8), eyeMaterial);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(headRadius * 0.08, headRadius * 0.18, 12), noseMaterial);
  leftEye.position.set(-headRadius * 0.32, headRadius * 0.1, headRadius * 0.88);
  rightEye.position.set(headRadius * 0.32, headRadius * 0.1, headRadius * 0.88);
  nose.position.set(0, -headRadius * 0.08, headRadius * 0.95);
  nose.rotation.x = Math.PI / 2;
  head.add(leftEye, rightEye, nose);
};

const buildActorObject = (
  actor: ReferenceActor,
  selection: Selection | null,
  nodeMap: Map<string, THREE.Object3D>,
  selectableObjects: THREE.Object3D[],
  loadedActorAssets: Map<string, LoadedActorAsset>,
) => {
  const asset = ACTOR_ASSETS.find(item => item.id === actor.assetId) || ACTOR_ASSETS[0];
  const root = new THREE.Group();
  root.name = actor.label;
  applyVector(root.position, actor.root.position);
  applyEulerDegrees(root.rotation, actor.root.rotation);
  root.scale.setScalar(actor.root.scale);
  markSelectable(root, { kind: 'actor', actorId: actor.id });
  nodeMap.set(actorNodeKey(actor.id), root);
  if (!asset) return root;

  const selectedActor = selection?.type === 'actor' && selection.actorId === actor.id;
  const selectedJointName = selection?.type === 'joint' && selection.actorId === actor.id ? selection.jointName : null;

  if (asset?.modelUrl) {
    const loadedAsset = loadedActorAssets.get(asset.id);
    const baseRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.012, 8, 64),
      new THREE.MeshBasicMaterial({ color: selectedActor || selectedJointName ? '#38bdf8' : '#334155' }),
    );
    baseRing.rotation.x = Math.PI / 2;
    baseRing.position.y = 0.015;
    markReferenceHelper(baseRing);
    markSelectable(baseRing, { kind: 'actor', actorId: actor.id });
    selectableObjects.push(baseRing);
    root.add(baseRing);

    if (loadedAsset?.object) {
      const model = cloneRenderableAsset(loadedAsset.object);
      normalizeModelToActorHeight(model, actor.root.height);
      markModelMeshesSelectable(
        model,
        actor.id,
        actor.color,
        selectableObjects,
        STANDARD_ACTOR_SURFACE_ASSET_IDS.has(asset.id),
      );
      refreshRenderableBounds(model);
      addActorSurfaceWireframe(model);
      root.add(model);

      HUMANOID_JOINT_NAMES.forEach(jointName => {
        const mappedBoneName = loadedAsset.boneMap[jointName];
        const bone = findBoneByName(model, mappedBoneName);
        if (!bone) return;
        const baseRotation = applyEulerDeltaDegrees(bone.rotation, actor.joints[jointName].rotation);
        bone.userData.referenceBaseRotation = baseRotation;
        nodeMap.set(jointNodeKey(actor.id, jointName), bone);
      });

      root.updateMatrixWorld(true);
      model.updateMatrixWorld(true);
      HUMANOID_JOINT_NAMES.forEach(jointName => {
        const mappedBoneName = loadedAsset.boneMap[jointName];
        const bone = findBoneByName(model, mappedBoneName);
        if (!bone) return;
        const marker = buildJointMarker({
          visible: actor.showJoints,
          selected: selectedJointName === jointName,
        });
        marker.position.copy(root.worldToLocal(bone.getWorldPosition(new THREE.Vector3())));
        markSelectable(marker, { kind: 'joint', actorId: actor.id, jointName });
        selectableObjects.push(marker);
        nodeMap.set(jointMarkerNodeKey(actor.id, jointName), marker);
        root.add(marker);
      });

      return root;
    }

    root.add(buildActorAssetPlaceholder(actor, Boolean(loadedAsset?.error), selectableObjects));
    return root;
  }

  const profile = asset.profile || {
    shoulderWidth: 1.06,
    chestWidth: 0.88,
    waistWidth: 0.62,
    hipWidth: 0.82,
    torsoHeight: 1.18,
    limbThickness: 0.19,
    legThickness: 0.24,
    headScale: 1,
    height: 1.78,
    chestVolume: 0.22,
    waistCurve: 0.12,
  };
  const bodyMaterial = createMaterial(actor.color);
  const accentMaterial = createMaterial(selectedActor ? '#93c5fd' : actor.color, 0.68);
  const height = actor.root.height;
  const bodyScale = height / profile.height;
  const headRadius = 0.145 * profile.headScale * bodyScale;
  const shoulderY = height * 0.72;
  const chestY = height * 0.62;
  const waistY = height * 0.49;
  const hipY = height * 0.44;
  const shoulderX = profile.shoulderWidth * 0.33 * bodyScale;
  const hipX = profile.hipWidth * 0.22 * bodyScale;
  const upperArmLength = height * 0.19;
  const lowerArmLength = height * 0.19;
  const thighLength = height * 0.24;
  const shinLength = height * 0.24;
  const armRadius = profile.limbThickness * 0.28 * bodyScale;
  const legRadius = profile.legThickness * 0.28 * bodyScale;

  const waistPivot = createJointPivot(actor, 'waist', nodeMap, selectableObjects, selectedJointName);
  waistPivot.position.y = waistY;
  root.add(waistPivot);

  const chestPivot = createJointPivot(actor, 'chest', nodeMap, selectableObjects, selectedJointName);
  chestPivot.position.y = chestY;
  root.add(chestPivot);

  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 20), accentMaterial);
  chest.name = `${actor.label}-胸腔`;
  chest.position.y = chestY;
  chest.scale.set(profile.chestWidth * 0.38 * bodyScale, profile.torsoHeight * 0.24 * bodyScale, (profile.chestWidth * 0.34 + profile.chestVolume * 0.18) * bodyScale);
  chest.castShadow = true;
  chest.receiveShadow = true;
  markSelectable(chest, { kind: 'actor', actorId: actor.id });
  selectableObjects.push(chest);
  root.add(chest);

  const waist = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 16), bodyMaterial);
  waist.position.y = waistY;
  waist.scale.set(profile.waistWidth * 0.32 * bodyScale, profile.torsoHeight * 0.17 * bodyScale, (profile.waistWidth * 0.28 + Math.max(profile.waistCurve, 0) * 0.16) * bodyScale);
  waist.castShadow = true;
  waist.receiveShadow = true;
  markSelectable(waist, { kind: 'actor', actorId: actor.id });
  selectableObjects.push(waist);
  root.add(waist);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 16), bodyMaterial);
  pelvis.position.y = hipY;
  pelvis.scale.set(profile.hipWidth * 0.34 * bodyScale, 0.16 * bodyScale, profile.hipWidth * 0.3 * bodyScale);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  markSelectable(pelvis, { kind: 'actor', actorId: actor.id });
  selectableObjects.push(pelvis);
  root.add(pelvis);

  const neckPivot = createJointPivot(actor, 'neck', nodeMap, selectableObjects, selectedJointName);
  neckPivot.position.y = height - headRadius * 2.3;
  root.add(neckPivot);

  const headPivot = createJointPivot(actor, 'head', nodeMap, selectableObjects, selectedJointName);
  headPivot.position.y = height - headRadius * 1.15;
  const head = new THREE.Mesh(new THREE.SphereGeometry(headRadius, 32, 20), bodyMaterial);
  head.scale.set(0.88, 1.12, 0.92);
  head.castShadow = true;
  head.receiveShadow = true;
  markSelectable(head, { kind: 'joint', actorId: actor.id, jointName: 'head' });
  selectableObjects.push(head);
  addHumanFace(head, headRadius);
  headPivot.add(head);
  root.add(headPivot);

  const buildArm = (side: 'left' | 'right') => {
    const sign = side === 'left' ? -1 : 1;
    const shoulderName = `${side}Shoulder` as HumanoidJointName;
    const elbowName = `${side}Elbow` as HumanoidJointName;
    const wristName = `${side}Wrist` as HumanoidJointName;
    const shoulderPivot = createJointPivot(actor, shoulderName, nodeMap, selectableObjects, selectedJointName);
    shoulderPivot.position.set(sign * shoulderX, shoulderY, 0);
    const upperArm = createCapsule(armRadius, upperArmLength, bodyMaterial);
    upperArm.position.y = -upperArmLength / 2;
    upperArm.rotation.z = sign * degToRad(4);
    markSelectable(upperArm, { kind: 'joint', actorId: actor.id, jointName: shoulderName });
    selectableObjects.push(upperArm);
    shoulderPivot.add(upperArm);

    const elbowPivot = createJointPivot(actor, elbowName, nodeMap, selectableObjects, selectedJointName);
    elbowPivot.position.y = -upperArmLength;
    const foreArm = createCapsule(armRadius * 0.86, lowerArmLength, bodyMaterial);
    foreArm.position.y = -lowerArmLength / 2;
    markSelectable(foreArm, { kind: 'joint', actorId: actor.id, jointName: elbowName });
    selectableObjects.push(foreArm);
    elbowPivot.add(foreArm);

    const wristPivot = createJointPivot(actor, wristName, nodeMap, selectableObjects, selectedJointName);
    wristPivot.position.y = -lowerArmLength;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(armRadius * 1.18, 18, 12), bodyMaterial);
    hand.position.y = -armRadius * 1.2;
    hand.scale.set(0.8, 1.25, 0.72);
    hand.castShadow = true;
    hand.receiveShadow = true;
    markSelectable(hand, { kind: 'joint', actorId: actor.id, jointName: wristName });
    selectableObjects.push(hand);
    wristPivot.add(hand);
    elbowPivot.add(wristPivot);
    shoulderPivot.add(elbowPivot);
    root.add(shoulderPivot);
  };

  const buildLeg = (side: 'left' | 'right') => {
    const sign = side === 'left' ? -1 : 1;
    const hipName = `${side}Hip` as HumanoidJointName;
    const kneeName = `${side}Knee` as HumanoidJointName;
    const ankleName = `${side}Ankle` as HumanoidJointName;
    const toeName = `${side}Toe` as HumanoidJointName;
    const hipPivot = createJointPivot(actor, hipName, nodeMap, selectableObjects, selectedJointName);
    hipPivot.position.set(sign * hipX, hipY, 0);
    const thigh = createCapsule(legRadius, thighLength, bodyMaterial);
    thigh.position.y = -thighLength / 2;
    markSelectable(thigh, { kind: 'joint', actorId: actor.id, jointName: hipName });
    selectableObjects.push(thigh);
    hipPivot.add(thigh);

    const kneePivot = createJointPivot(actor, kneeName, nodeMap, selectableObjects, selectedJointName);
    kneePivot.position.y = -thighLength;
    const shin = createCapsule(legRadius * 0.82, shinLength, bodyMaterial);
    shin.position.y = -shinLength / 2;
    markSelectable(shin, { kind: 'joint', actorId: actor.id, jointName: kneeName });
    selectableObjects.push(shin);
    kneePivot.add(shin);

    const anklePivot = createJointPivot(actor, ankleName, nodeMap, selectableObjects, selectedJointName);
    anklePivot.position.y = -shinLength;
    const footBase = createBox([legRadius * 1.7, legRadius * 0.55, legRadius * 3.1], bodyMaterial);
    footBase.position.set(0, -legRadius * 0.4, legRadius * 0.8);
    markSelectable(footBase, { kind: 'joint', actorId: actor.id, jointName: ankleName });
    selectableObjects.push(footBase);
    const toePivot = createJointPivot(actor, toeName, nodeMap, selectableObjects, selectedJointName);
    toePivot.position.set(0, -legRadius * 0.4, legRadius * 1.62);
    anklePivot.add(footBase, toePivot);
    kneePivot.add(anklePivot);
    hipPivot.add(kneePivot);
    root.add(hipPivot);
  };

  buildArm('left');
  buildArm('right');
  buildLeg('left');
  buildLeg('right');

  const baseRing = new THREE.Mesh(
    new THREE.TorusGeometry(Math.max(0.34, profile.hipWidth * 0.28), 0.012, 8, 64),
    new THREE.MeshBasicMaterial({ color: selectedActor || selectedJointName ? '#38bdf8' : '#334155' }),
  );
  baseRing.rotation.x = Math.PI / 2;
  baseRing.position.y = 0.015;
  markReferenceHelper(baseRing);
  markSelectable(baseRing, { kind: 'actor', actorId: actor.id });
  selectableObjects.push(baseRing);
  root.add(baseRing);

  return root;
};

const addPropMeshes = (prop: ReferenceProp, group: THREE.Group, material: THREE.Material) => {
  if (prop.generatedAsset) {
    addGeneratedPropMeshes(prop.generatedAsset, group, mesh => {
      markSelectable(mesh, { kind: 'prop', propId: prop.id });
    });
    return;
  }

  const addBox = (size: [number, number, number], position: [number, number, number]) => {
    const mesh = createBox(size, material);
    mesh.position.set(...position);
    markSelectable(mesh, { kind: 'prop', propId: prop.id });
    group.add(mesh);
    return mesh;
  };
  const addCylinder = (radius: number, height: number, position: [number, number, number]) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 20), material);
    mesh.position.set(...position);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    markSelectable(mesh, { kind: 'prop', propId: prop.id });
    group.add(mesh);
    return mesh;
  };

  switch (prop.assetId) {
    case 'table':
      addBox([0.92, 0.08, 0.68], [0, 0.72, 0]);
      [[-0.38, 0.36, -0.26], [0.38, 0.36, -0.26], [-0.38, 0.36, 0.26], [0.38, 0.36, 0.26]].forEach(position => addCylinder(0.035, 0.72, position as [number, number, number]));
      break;
    case 'chair':
      addBox([0.48, 0.07, 0.48], [0, 0.44, 0]);
      addBox([0.48, 0.52, 0.07], [0, 0.74, -0.21]);
      [[-0.2, 0.22, -0.18], [0.2, 0.22, -0.18], [-0.2, 0.22, 0.18], [0.2, 0.22, 0.18]].forEach(position => addCylinder(0.025, 0.44, position as [number, number, number]));
      break;
    case 'sofa':
      addBox([1.25, 0.32, 0.7], [0, 0.32, 0]);
      addBox([1.3, 0.42, 0.12], [0, 0.55, -0.32]);
      addBox([0.14, 0.34, 0.7], [-0.72, 0.43, 0]);
      addBox([0.14, 0.34, 0.7], [0.72, 0.43, 0]);
      break;
    case 'bed':
      addBox([1.6, 0.24, 1.15], [0, 0.26, 0]);
      addBox([1.65, 0.58, 0.1], [0, 0.55, -0.6]);
      break;
    case 'window':
      addBox([0.08, 1.0, 0.05], [-0.42, 0.85, 0]);
      addBox([0.08, 1.0, 0.05], [0.42, 0.85, 0]);
      addBox([0.92, 0.08, 0.05], [0, 1.32, 0]);
      addBox([0.92, 0.08, 0.05], [0, 0.38, 0]);
      addBox([0.05, 0.9, 0.04], [0, 0.85, 0.01]);
      addBox([0.9, 0.05, 0.04], [0, 0.85, 0.01]);
      break;
    case 'door':
      addBox([0.72, 1.55, 0.08], [0, 0.78, 0]);
      addCylinder(0.025, 0.04, [0.26, 0.78, 0.06]);
      break;
    case 'cabinet':
      addBox([0.76, 1.1, 0.42], [0, 0.56, 0]);
      addBox([0.03, 1.0, 0.44], [0, 0.56, 0.03]);
      break;
    case 'lamp':
      addCylinder(0.08, 0.05, [0, 0.025, 0]);
      addCylinder(0.025, 0.72, [0, 0.38, 0]);
      {
        const shade = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.22, 24), material);
        shade.position.set(0, 0.82, 0);
        shade.castShadow = true;
        markSelectable(shade, { kind: 'prop', propId: prop.id });
        group.add(shade);
      }
      break;
    case 'phone':
      addBox([0.22, 0.02, 0.42], [0, 0.04, 0]);
      break;
    case 'book':
      addBox([0.42, 0.06, 0.58], [0, 0.06, 0]);
      break;
    case 'platform':
      addBox([1.1, 0.18, 1.1], [0, 0.09, 0]);
      break;
    default:
      addBox([0.6, 0.6, 0.6], [0, 0.3, 0]);
      break;
  }
};

const buildPropObject = (
  prop: ReferenceProp,
  selection: Selection | null,
  nodeMap: Map<string, THREE.Object3D>,
  selectableObjects: THREE.Object3D[],
) => {
  const active = selection?.type === 'prop' && selection.propId === prop.id;
  const group = new THREE.Group();
  applyVector(group.position, prop.transform.position);
  applyEulerDegrees(group.rotation, prop.transform.rotation);
  group.scale.setScalar(prop.transform.scale);
  markSelectable(group, { kind: 'prop', propId: prop.id });
  nodeMap.set(propNodeKey(prop.id), group);

  const material = createMaterial(active ? '#22d3ee' : '#14b8a6', 0.82);
  addPropMeshes(prop, group, material);
  group.traverse(child => {
    const payload = getSelectablePayload(child);
    if (payload?.kind === 'prop') selectableObjects.push(child);
  });

  if (active) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.48, 0.01, 8, 64),
      new THREE.MeshBasicMaterial({ color: '#67e8f9' }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.02;
    markReferenceHelper(ring);
    group.add(ring);
  }

  return group;
};

const buildBackgroundPlane = (
  backgroundImage: ReferenceScene['backgroundImages'][number],
  selection: Selection | null,
  texture: THREE.Texture,
  index: number,
  nodeMap: Map<string, THREE.Object3D>,
  selectableObjects: THREE.Object3D[],
) => {
  const aspect = backgroundImage.width > 0 && backgroundImage.height > 0
    ? backgroundImage.width / backgroundImage.height
    : 16 / 9;
  const baseHeight = 3.2;
  const opacity = THREE.MathUtils.clamp(backgroundImage.transform.opacity, 0.05, 1);
  const shouldWriteDepth = opacity >= BACKGROUND_DEPTH_WRITE_OPACITY;
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(baseHeight * aspect, baseHeight),
    new THREE.MeshBasicMaterial({
      map: texture,
      color: '#ffffff',
      side: THREE.DoubleSide,
      transparent: !shouldWriteDepth,
      opacity,
      alphaTest: BACKGROUND_ALPHA_TEST,
      depthTest: true,
      depthWrite: shouldWriteDepth,
      toneMapped: false,
    }),
  );

  plane.name = '参考背景图';
  plane.renderOrder = -20 + index;
  applyVector(plane.position, backgroundImage.transform.position);
  applyEulerDegrees(plane.rotation, backgroundImage.transform.rotation);
  plane.scale.setScalar(backgroundImage.transform.scale);
  markSelectable(plane, { kind: 'background', backgroundId: backgroundImage.id });
  selectableObjects.push(plane);
  nodeMap.set(backgroundNodeKey(backgroundImage.id), plane);

  if (selection?.type === 'background' && selection.backgroundId === backgroundImage.id) {
    const edge = new THREE.LineSegments(
      new THREE.EdgesGeometry(plane.geometry),
      new THREE.LineBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.9 }),
    );
    edge.renderOrder = 32;
    markReferenceHelper(edge);
    plane.add(edge);
  }

  return plane;
};

export default function StageViewport({
  sceneState,
  apiRef,
  onSelectionChange,
  onActorRootChange,
  onJointRotationChange,
  onPropTransformChange,
  onBackgroundTransformChange,
}: StageViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const refs = useRef<SceneRefs | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const nodeMapRef = useRef(new Map<string, THREE.Object3D>());
  const selectableObjectsRef = useRef<THREE.Object3D[]>([]);
  const loadedActorAssetsRef = useRef(new Map<string, LoadedActorAsset>());
  const loadingActorAssetIdsRef = useRef(new Set<string>());
  const backgroundTextureRef = useRef(new Map<string, THREE.Texture>());
  const sceneStateRef = useRef(sceneState);
  const callbacksRef = useRef({
    onActorRootChange,
    onJointRotationChange,
    onPropTransformChange,
    onBackgroundTransformChange,
  });
  const [transformMode, setTransformMode] = useState<TransformMode>('translate');
  const [assetLoadVersion, setAssetLoadVersion] = useState(0);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });

  sceneStateRef.current = sceneState;
  callbacksRef.current = {
    onActorRootChange,
    onJointRotationChange,
    onPropTransformChange,
    onBackgroundTransformChange,
  };
  const backgroundTextureKey = sceneState.backgroundImages
    .map(background => `${background.id}:${background.hidden ? 'hidden' : 'visible'}:${background.dataUrl}`)
    .join('|');

  useEffect(() => {
    sceneState.actors.forEach(actor => {
      const asset = ACTOR_ASSETS.find(item => item.id === actor.assetId);
      if (!asset) return;
      requestActorAssetLoad(
        asset,
        loadedActorAssetsRef,
        loadingActorAssetIdsRef,
        () => setAssetLoadVersion(value => value + 1),
      );
    });
  }, [sceneState.actors]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(DEFAULT_STAGE_BACKGROUND);
    scene.fog = new THREE.Fog(DEFAULT_STAGE_BACKGROUND, 8, 18);

    const camera = new THREE.PerspectiveCamera(56, 1, 0.05, 100);
    camera.position.set(2.6, 2.25, sceneState.camera.distance);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = false;
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight('#ffffff', 2.2);
    scene.add(ambientLight);

    const floorMaterial = new THREE.MeshStandardMaterial({ color: '#0d1220', roughness: 0.95, metalness: 0 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), floorMaterial);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = false;
    scene.add(floor);

    const grid = new THREE.GridHelper(16, 32, '#0ea5e9', '#164e63');
    grid.position.y = 0.004;
    markReferenceHelper(grid);
    scene.add(grid);

    const axes = new THREE.AxesHelper(1.2);
    axes.position.set(-3.8, 0.02, -3.8);
    markReferenceHelper(axes);
    scene.add(axes);

    const contentRoot = new THREE.Group();
    scene.add(contentRoot);

    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enableDamping = true;
    orbitControls.dampingFactor = 0.08;
    orbitControls.target.set(sceneState.camera.target.x, sceneState.camera.target.y, sceneState.camera.target.z);
    orbitControls.minDistance = ORBIT_MIN_DISTANCE;
    orbitControls.maxDistance = ORBIT_MAX_DISTANCE;
    orbitControls.enableZoom = false;
    orbitControls.enablePan = true;

    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(TRANSFORM_CONTROL_SIZE.actor);
    const transformHelper = transformControls.getHelper();
    markReferenceHelper(transformHelper);
    scene.add(transformHelper);

    const handleDraggingChanged = (event: { value: unknown }) => {
      orbitControls.enabled = event.value !== true;
    };

    const wheelDollyDirection = new THREE.Vector3();
    const handleWheelDolly = (event: WheelEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!orbitControls.enabled) return;

      const deltaY = normalizeWheelDelta(event);
      if (deltaY === 0) return;

      const distanceToTarget = camera.position.distanceTo(orbitControls.target);
      const step = getWheelDollyStep(deltaY, distanceToTarget);
      const signedStep = deltaY < 0 ? step : -step;

      camera.getWorldDirection(wheelDollyDirection);
      camera.position.addScaledVector(wheelDollyDirection, signedStep);
      orbitControls.target.addScaledVector(wheelDollyDirection, signedStep);
      orbitControls.update();
    };

    const handleObjectChange = () => {
      const selected = sceneStateRef.current.selection;
      const target = transformControls.object;
      if (!selected || !target) return;

      if (selected.type === 'actor') {
        callbacksRef.current.onActorRootChange(selected.actorId, {
          position: vectorFromThree(target.position),
          rotation: vectorFromEuler(target.rotation),
          scale: Number(target.scale.x.toFixed(3)),
        });
        return;
      }

      if (selected.type === 'joint') {
        callbacksRef.current.onJointRotationChange(
          selected.actorId,
          selected.jointName,
          vectorDeltaFromEuler(target.rotation, target.userData.referenceBaseRotation as THREE.Euler | undefined),
        );
        return;
      }

      if (selected.type === 'background') {
        callbacksRef.current.onBackgroundTransformChange(selected.backgroundId, {
          position: vectorFromThree(target.position),
          rotation: vectorFromEuler(target.rotation),
          scale: Number(target.scale.x.toFixed(3)),
        });
        return;
      }

      callbacksRef.current.onPropTransformChange(selected.propId, {
        position: vectorFromThree(target.position),
        rotation: vectorFromEuler(target.rotation),
        scale: Number(target.scale.x.toFixed(3)),
      });
    };

    transformControls.addEventListener('dragging-changed', handleDraggingChanged);
    transformControls.addEventListener('objectChange', handleObjectChange);
    renderer.domElement.addEventListener('wheel', handleWheelDolly, { capture: true, passive: false });

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const width = Math.max(320, rect.width);
      const height = Math.max(260, rect.height);
      renderer.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      setViewportSize(current => (
        Math.round(current.width) === Math.round(width) && Math.round(current.height) === Math.round(height)
          ? current
          : { width, height }
      ));
    };

    const animate = () => {
      orbitControls.update();
      renderer.render(scene, camera);
      animationFrameRef.current = window.requestAnimationFrame(animate);
    };

    refs.current = { scene, camera, renderer, orbitControls, transformControls, transformHelper, contentRoot, floorMaterial };
    resize();
    animate();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    window.addEventListener('resize', resize);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', resize);
      renderer.domElement.removeEventListener('wheel', handleWheelDolly, { capture: true });
      transformControls.removeEventListener('dragging-changed', handleDraggingChanged);
      transformControls.removeEventListener('objectChange', handleObjectChange);
      if (animationFrameRef.current !== null) window.cancelAnimationFrame(animationFrameRef.current);
      backgroundTextureRef.current.forEach(texture => texture.dispose());
      backgroundTextureRef.current.clear();
      disposeObject(contentRoot);
      floor.geometry.dispose();
      floorMaterial.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
      refs.current = null;
    };
  }, []);

  useEffect(() => {
    const current = refs.current;
    if (!current) return undefined;

    backgroundTextureRef.current.forEach(texture => texture.dispose());
    backgroundTextureRef.current.clear();

    current.scene.background = new THREE.Color(DEFAULT_STAGE_BACKGROUND);

    if (sceneState.backgroundImages.length === 0) {
      current.scene.background = new THREE.Color(DEFAULT_STAGE_BACKGROUND);
      current.floorMaterial.transparent = false;
      current.floorMaterial.opacity = 1;
      current.floorMaterial.needsUpdate = true;
      return undefined;
    }

    sceneState.backgroundImages.forEach(background => {
      const texture = new THREE.TextureLoader().load(background.dataUrl);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      texture.magFilter = THREE.LinearFilter;
      texture.generateMipmaps = false;
      backgroundTextureRef.current.set(background.id, texture);
    });

    const hasVisibleBackground = sceneState.backgroundImages.some(background => !background.hidden);
    current.floorMaterial.transparent = hasVisibleBackground;
    current.floorMaterial.opacity = hasVisibleBackground ? 0.22 : 1;
    current.floorMaterial.needsUpdate = true;

    return () => {
      backgroundTextureRef.current.forEach(texture => texture.dispose());
      backgroundTextureRef.current.clear();
    };
  }, [backgroundTextureKey]);

  useEffect(() => {
    const current = refs.current;
    if (!current) return;
    const { contentRoot, transformControls } = current;
    disposeObject(contentRoot);
    contentRoot.clear();
    nodeMapRef.current.clear();
    selectableObjectsRef.current = [];

    sceneState.backgroundImages
      .filter(background => !background.hidden)
      .forEach((background, index) => {
        const texture = backgroundTextureRef.current.get(background.id);
        if (!texture) return;
        const backgroundPlane = buildBackgroundPlane(
          background,
          sceneState.selection,
          texture,
          index,
          nodeMapRef.current,
          selectableObjectsRef.current,
        );
        contentRoot.add(backgroundPlane);
      });

    sceneState.actors
      .filter(actor => !actor.hidden)
      .forEach(actor => contentRoot.add(buildActorObject(actor, sceneState.selection, nodeMapRef.current, selectableObjectsRef.current, loadedActorAssetsRef.current)));

    sceneState.props
      .filter(prop => !prop.hidden)
      .forEach(prop => contentRoot.add(buildPropObject(prop, sceneState.selection, nodeMapRef.current, selectableObjectsRef.current)));

    const selection = sceneState.selection;
    let target: THREE.Object3D | undefined;
    let isLocked = false;
    if (selection?.type === 'actor') {
      const actor = sceneState.actors.find(item => item.id === selection.actorId);
      target = nodeMapRef.current.get(actorNodeKey(selection.actorId));
      isLocked = Boolean(actor?.locked);
    } else if (selection?.type === 'joint') {
      const actor = sceneState.actors.find(item => item.id === selection.actorId);
      target = nodeMapRef.current.get(jointNodeKey(selection.actorId, selection.jointName));
      isLocked = Boolean(actor?.locked);
    } else if (selection?.type === 'prop') {
      const prop = sceneState.props.find(item => item.id === selection.propId);
      target = nodeMapRef.current.get(propNodeKey(selection.propId));
      isLocked = Boolean(prop?.locked);
    } else if (selection?.type === 'background') {
      const background = sceneState.backgroundImages.find(item => item.id === selection.backgroundId);
      target = nodeMapRef.current.get(backgroundNodeKey(selection.backgroundId));
      isLocked = Boolean(background?.locked);
    }

    if (selection && target && !isLocked) {
      const mode = selection?.type === 'joint' ? 'rotate' : transformMode;
      const selectedControlKind = selection.type === 'actor' ? 'actor' : selection.type === 'joint' ? 'joint' : selection.type === 'background' ? 'background' : 'prop';
      transformControls.setMode(mode);
      transformControls.setSize(TRANSFORM_CONTROL_SIZE[selectedControlKind]);
      transformControls.setSpace(mode === 'translate' ? 'world' : 'local');
      transformControls.attach(target);
    } else {
      transformControls.detach();
    }
  }, [assetLoadVersion, sceneState, transformMode]);

  useEffect(() => {
    apiRef.current = {
      exportPng: (ratio: ExportRatio, frameScale: number) => {
        const current = refs.current;
        if (!current) return null;
        const { scene, camera, renderer, orbitControls } = current;
        const previousSize = renderer.getSize(new THREE.Vector2());
        const previousPixelRatio = renderer.getPixelRatio();
        const previousAspect = camera.aspect;
        const previousView = camera.view ? { ...camera.view } : null;
        const restoreHelpers = setReferenceHelpersVisible(scene, false);
        const size = getExportSize(ratio);
        const frameRect = getViewportFrameRect(previousSize.x, previousSize.y, ratio, frameScale);
        const renderScale = Math.min(
          4,
          Math.max(
            previousPixelRatio,
            size.width / Math.max(1, frameRect.width),
            size.height / Math.max(1, frameRect.height),
          ),
        );
        const renderWidth = Math.max(1, Math.round(previousSize.x * renderScale));
        const renderHeight = Math.max(1, Math.round(previousSize.y * renderScale));

        try {
          renderer.setPixelRatio(1);
          renderer.setSize(renderWidth, renderHeight, false);
          camera.aspect = previousAspect;
          camera.clearViewOffset();
          camera.updateProjectionMatrix();
          orbitControls.update();
          renderer.render(scene, camera);
          const sourceCanvas = renderer.domElement;
          const outputCanvas = document.createElement('canvas');
          outputCanvas.width = size.width;
          outputCanvas.height = size.height;
          const context = outputCanvas.getContext('2d');
          if (!context) return null;
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          context.drawImage(
            sourceCanvas,
            Math.round(frameRect.left * renderScale),
            Math.round(frameRect.top * renderScale),
            Math.round(frameRect.width * renderScale),
            Math.round(frameRect.height * renderScale),
            0,
            0,
            size.width,
            size.height,
          );
          return outputCanvas.toDataURL('image/png');
        } finally {
          restoreHelpers();
          renderer.setPixelRatio(previousPixelRatio);
          renderer.setSize(previousSize.x, previousSize.y);
          camera.aspect = previousAspect;
          if (previousView) {
            camera.setViewOffset(
              previousView.fullWidth,
              previousView.fullHeight,
              previousView.offsetX,
              previousView.offsetY,
              previousView.width,
              previousView.height,
            );
          } else {
            camera.clearViewOffset();
          }
          camera.updateProjectionMatrix();
          orbitControls.update();
          renderer.render(scene, camera);
        }
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement> | MouseEvent<HTMLDivElement>) => {
    const current = refs.current;
    const container = containerRef.current;
    if (!current || !container) return;
    if ((current.transformControls as TransformControls & { dragging?: boolean }).dragging) return;
    const rect = container.getBoundingClientRect();
    let nearestJointPayload: SelectablePayload | null = null;
    let nearestJointDistance = Number.POSITIVE_INFINITY;

    for (const actor of sceneStateRef.current.actors) {
      if (actor.hidden) continue;

      for (const jointName of HUMANOID_JOINT_NAMES) {
        const jointObject = getJointMarkerObject(nodeMapRef.current, actor.id, jointName);
        if (!jointObject) continue;

        const projected = jointObject
          .getWorldPosition(new THREE.Vector3())
          .project(current.camera);
        if (projected.z < -1 || projected.z > 1) continue;

        const screenX = ((projected.x + 1) / 2) * rect.width + rect.left;
        const screenY = ((-projected.y + 1) / 2) * rect.height + rect.top;
        const distance = Math.hypot(screenX - event.clientX, screenY - event.clientY);
        if (distance > JOINT_HOTSPOT_SIZE || distance >= nearestJointDistance) continue;

        nearestJointDistance = distance;
        nearestJointPayload = { kind: 'joint', actorId: actor.id, jointName };
      }
    }

    if (nearestJointPayload) {
      onSelectionChange(selectionFromPayload(nearestJointPayload));
      return;
    }

    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, current.camera);
    const hits = raycaster.intersectObjects(selectableObjectsRef.current, true);
    const payload = getPrioritySelectablePayload(hits);
    if (payload) onSelectionChange(selectionFromPayload(payload));
  };

  const modeButtons: Array<{ id: TransformMode; label: string }> = [
    { id: 'translate', label: '移动' },
    { id: 'rotate', label: '旋转' },
    { id: 'scale', label: '缩放' },
  ];
  const viewfinderFrame = getViewportFrameRect(
    viewportSize.width,
    viewportSize.height,
    sceneState.exportRatio,
    sceneState.exportFrameScale,
  );
  const showViewfinder = viewportSize.width > 0 && viewportSize.height > 0;

  return (
    <main className="relative min-h-0 flex-1 overflow-hidden rounded-panel border-line border-border-line/15 bg-[#050816] shadow-panel">
      <div ref={containerRef} onPointerDown={handlePointerDown} onMouseDown={handlePointerDown} className="absolute inset-0" />
      {showViewfinder && (
        <div
          data-reference-viewfinder="true"
          className="pointer-events-none absolute border-line border-secondary/70 shadow-[0_0_0_9999px_rgba(2,6,23,0.18),0_0_24px_rgba(34,211,238,0.18)]"
          style={{
            left: `${viewfinderFrame.left}px`,
            top: `${viewfinderFrame.top}px`,
            width: `${viewfinderFrame.width}px`,
            height: `${viewfinderFrame.height}px`,
          }}
        >
          <div className="absolute -left-px -top-px h-7 w-7 border-l-2 border-t-2 border-secondary" />
          <div className="absolute -right-px -top-px h-7 w-7 border-r-2 border-t-2 border-secondary" />
          <div className="absolute -bottom-px -left-px h-7 w-7 border-b-2 border-l-2 border-secondary" />
          <div className="absolute -bottom-px -right-px h-7 w-7 border-b-2 border-r-2 border-secondary" />
          <div className="absolute left-1/2 top-0 h-full w-px bg-secondary/20" />
          <div className="absolute left-0 top-1/2 h-px w-full bg-secondary/20" />
          <div className="absolute right-2 top-2 rounded-ui-sm border-line border-secondary/35 bg-bg-panel/75 px-2 py-1 text-ui-micro font-mono font-black text-secondary">
            {sceneState.exportRatio}
          </div>
        </div>
      )}
      <div className="pointer-events-auto absolute left-4 bottom-4 flex gap-2 rounded-ui-md border-line border-border-line/15 bg-bg-panel/75 p-1.5 shadow-panel">
        {modeButtons.map(item => (
          <button
            key={item.id}
            type="button"
            disabled={sceneState.selection?.type === 'joint'}
            onClick={() => setTransformMode(item.id)}
            className={`h-8 rounded-ui-sm px-3 text-ui-caption font-black transition-colors ${
              transformMode === item.id
                ? 'bg-primary/18 text-primary border-line border-primary/35'
                : 'text-text-main/55 hover:bg-white/6 hover:text-text-main/85 disabled:opacity-35 disabled:hover:bg-transparent'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </main>
  );
}
