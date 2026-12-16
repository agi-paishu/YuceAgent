import * as THREE from 'three';

const ACTOR_SURFACE_WIREFRAME_COLOR = '#2563eb';
const ACTOR_SURFACE_WIREFRAME_OPACITY = 0.42;
const ACTOR_SURFACE_WIREFRAME_OFFSET = 0.001;
const ACTOR_SURFACE_WIREFRAME_TRIANGLE_STEP = 1;

const createSurfaceWireframeMaterial = () => {
  const material = new THREE.MeshBasicMaterial({
    color: ACTOR_SURFACE_WIREFRAME_COLOR,
    wireframe: true,
    transparent: true,
    opacity: ACTOR_SURFACE_WIREFRAME_OPACITY,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -1;
  material.polygonOffsetUnits = -1;
  return material;
};

const applySurfaceWireframeDensity = (geometry: THREE.BufferGeometry) => {
  if (ACTOR_SURFACE_WIREFRAME_TRIANGLE_STEP <= 1) return;
  const position = geometry.getAttribute('position');
  if (!position) return;

  const index = geometry.index;
  const triangleCount = Math.floor((index?.count || position.count) / 3);
  if (triangleCount <= ACTOR_SURFACE_WIREFRAME_TRIANGLE_STEP) return;

  const nextIndex: number[] = [];
  for (let triangleIndex = 0; triangleIndex < triangleCount; triangleIndex += ACTOR_SURFACE_WIREFRAME_TRIANGLE_STEP) {
    const base = triangleIndex * 3;
    if (index) {
      nextIndex.push(index.getX(base), index.getX(base + 1), index.getX(base + 2));
    } else {
      nextIndex.push(base, base + 1, base + 2);
    }
  }
  geometry.setIndex(nextIndex);
  geometry.clearGroups();
};

const createSurfaceWireframeGeometry = (source: THREE.BufferGeometry) => {
  const geometry = source.clone();
  applySurfaceWireframeDensity(geometry);
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();

  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal || position.count !== normal.count) return geometry;

  for (let index = 0; index < position.count; index += 1) {
    position.setXYZ(
      index,
      position.getX(index) + normal.getX(index) * ACTOR_SURFACE_WIREFRAME_OFFSET,
      position.getY(index) + normal.getY(index) * ACTOR_SURFACE_WIREFRAME_OFFSET,
      position.getZ(index) + normal.getZ(index) * ACTOR_SURFACE_WIREFRAME_OFFSET,
    );
  }
  position.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
};

const copyObjectTransform = (target: THREE.Object3D, source: THREE.Object3D) => {
  target.position.copy(source.position);
  target.quaternion.copy(source.quaternion);
  target.scale.copy(source.scale);
};

const createSurfaceWireframeOverlay = (source: THREE.Mesh) => {
  const material = createSurfaceWireframeMaterial();
  const geometry = createSurfaceWireframeGeometry(source.geometry);
  const skinnedSource = source as THREE.SkinnedMesh;
  let overlay: THREE.Mesh;

  if (skinnedSource.isSkinnedMesh) {
    const skinnedOverlay = new THREE.SkinnedMesh(geometry, material);
    skinnedOverlay.bind(skinnedSource.skeleton, skinnedSource.bindMatrix);
    overlay = skinnedOverlay;
  } else {
    overlay = new THREE.Mesh(geometry, material);
  }

  overlay.name = `${source.name || 'actor'}-surface-wireframe`;
  overlay.renderOrder = 32;
  overlay.frustumCulled = false;
  overlay.morphTargetDictionary = source.morphTargetDictionary;
  overlay.morphTargetInfluences = source.morphTargetInfluences;
  copyObjectTransform(overlay, source);
  return overlay;
};

export const addActorSurfaceWireframe = (model: THREE.Object3D) => {
  const meshOverlays: Array<{ parent: THREE.Object3D; overlay: THREE.Object3D }> = [];
  model.traverse(child => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry || !mesh.parent) return;
    meshOverlays.push({
      parent: mesh.parent,
      overlay: createSurfaceWireframeOverlay(mesh),
    });
  });
  meshOverlays.forEach(({ parent, overlay }) => parent.add(overlay));
};
