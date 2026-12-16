import * as THREE from 'three';
import { VRMLoaderPlugin, VRMUtils, type VRM } from '@pixiv/three-vrm';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { summarizeImportedRig } from './humanoid-rig';
import type { ImportedAssetSummary, ReferenceActorAsset } from '../types';

const isVrmSource = (source: string, format?: ReferenceActorAsset['format']) =>
  format === 'vrm' || /\.vrm(?:$|[?#])/i.test(source);

const createLoader = (source: string, format?: ReferenceActorAsset['format']) => {
  const loader = new GLTFLoader();
  if (isVrmSource(source, format)) {
    loader.register(parser => new VRMLoaderPlugin(parser));
  }
  return loader;
};

type VrmRuntimeObject = THREE.Object3D & {
  collider?: unknown;
  colliderMatrix?: unknown;
  shape?: unknown;
  springBone?: unknown;
  _geometry?: unknown;
};

const isVrmSpringBoneRuntimeObject = (child: THREE.Object3D) => {
  const runtimeObject = child as VrmRuntimeObject;
  const constructorName = child.constructor?.name || '';
  if (/VRMSpringBone(?:Collider|ColliderHelper|JointHelper)/.test(constructorName)) return true;

  const hasColliderShape = 'shape' in runtimeObject && 'colliderMatrix' in runtimeObject;
  const hasColliderHelper = 'collider' in runtimeObject && '_geometry' in runtimeObject;
  const hasJointHelper = 'springBone' in runtimeObject;
  return hasColliderShape || hasColliderHelper || hasJointHelper;
};

const removeVrmRuntimeHelpers = (scene: THREE.Object3D) => {
  const removable: THREE.Object3D[] = [];
  scene.traverse(child => {
    if (isVrmSpringBoneRuntimeObject(child)) {
      removable.push(child);
    }
  });
  removable.forEach(child => child.parent?.remove(child));
};

const prepareLoadedScene = (gltf: Awaited<ReturnType<GLTFLoader['loadAsync']>>) => {
  const vrm = gltf.userData.vrm as VRM | undefined;
  if (vrm) {
    removeVrmRuntimeHelpers(vrm.scene);
    VRMUtils.rotateVRM0(vrm);
    VRMUtils.removeUnnecessaryVertices(vrm.scene);
    removeVrmRuntimeHelpers(vrm.scene);
    return vrm.scene;
  }
  return gltf.scene;
};

export const collectBoneNames = (object: THREE.Object3D) => {
  const boneNames: string[] = [];
  object.traverse(child => {
    if ((child as THREE.Bone).isBone) {
      boneNames.push(child.name || `bone-${boneNames.length + 1}`);
    }
  });
  return boneNames;
};

export const cloneSkinnedAsset = (object: THREE.Object3D) =>
  SkeletonUtils.clone(object);

export const loadImportedReferenceAsset = async (file: File): Promise<{
  object: THREE.Object3D;
  summary: ImportedAssetSummary;
}> => {
  const url = URL.createObjectURL(file);
  try {
    const loader = createLoader(file.name);
    const gltf = await loader.loadAsync(url);
    const object = cloneSkinnedAsset(prepareLoadedScene(gltf));
    const summary = summarizeImportedRig(file.name, collectBoneNames(object));
    return { object, summary };
  } finally {
    URL.revokeObjectURL(url);
  }
};

export const loadReferenceAssetFromUrl = async (
  url: string,
  name: string,
  format?: ReferenceActorAsset['format'],
): Promise<{
  object: THREE.Object3D;
  summary: ImportedAssetSummary;
}> => {
  const loader = createLoader(url, format);
  const gltf = await loader.loadAsync(url);
  const object = cloneSkinnedAsset(prepareLoadedScene(gltf));
  const summary = summarizeImportedRig(name, collectBoneNames(object));
  return { object, summary };
};
