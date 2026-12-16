import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import type { GeneratedPropPart, GeneratedReferencePropAsset, Vector3Value } from '../types';

const degToRad = (value: number) => THREE.MathUtils.degToRad(value);

const applyVector = (target: THREE.Vector3, value: Vector3Value) => {
  target.set(value.x, value.y, value.z);
};

const applyRotation = (target: THREE.Euler, value: Vector3Value) => {
  target.set(degToRad(value.x), degToRad(value.y), degToRad(value.z), 'XYZ');
};

const createMaterial = (color: string) => new THREE.MeshStandardMaterial({
  color,
  roughness: 0.82,
  metalness: 0.03,
});

const createGeometry = (part: GeneratedPropPart) => {
  switch (part.kind) {
    case 'cylinder':
      return new THREE.CylinderGeometry(part.radius ?? 0.08, part.radius ?? 0.08, part.height ?? 0.4, 24);
    case 'sphere':
      return new THREE.SphereGeometry(part.radius ?? 0.16, 24, 16);
    case 'cone':
      return new THREE.ConeGeometry(part.radius ?? 0.16, part.height ?? 0.36, 24);
    case 'torus':
      return new THREE.TorusGeometry(part.radius ?? 0.2, part.tube ?? 0.025, 12, 48);
    case 'box':
    default: {
      const size = part.size ?? { x: 0.4, y: 0.4, z: 0.4 };
      return new THREE.BoxGeometry(size.x, size.y, size.z);
    }
  }
};

export const addGeneratedPropMeshes = (
  asset: GeneratedReferencePropAsset,
  group: THREE.Group,
  onMesh?: (mesh: THREE.Mesh, part: GeneratedPropPart) => void,
) => {
  asset.parts.forEach(part => {
    const mesh = new THREE.Mesh(createGeometry(part), createMaterial(part.color));
    mesh.name = part.label;
    applyVector(mesh.position, part.position);
    applyRotation(mesh.rotation, part.rotation);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    onMesh?.(mesh, part);
    group.add(mesh);
  });
};

export const buildGeneratedPropObject = (asset: GeneratedReferencePropAsset) => {
  const group = new THREE.Group();
  group.name = asset.label;
  addGeneratedPropMeshes(asset, group);
  return group;
};

const disposeObject = (object: THREE.Object3D) => {
  object.traverse(child => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose();
    const material = mesh.material;
    if (Array.isArray(material)) {
      material.forEach(item => item.dispose());
    } else {
      material?.dispose();
    }
  });
};

export const exportGeneratedPropToGlbBlob = (asset: GeneratedReferencePropAsset) => {
  const object = buildGeneratedPropObject(asset);
  return new Promise<Blob>((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      object,
      result => {
        disposeObject(object);
        if (result instanceof ArrayBuffer) {
          resolve(new Blob([result], { type: 'model/gltf-binary' }));
          return;
        }
        resolve(new Blob([JSON.stringify(result)], { type: 'model/gltf+json' }));
      },
      error => {
        disposeObject(object);
        reject(error);
      },
      { binary: true },
    );
  });
};
