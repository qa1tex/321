import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import {
  PLAYER_COLORS,
  type DungeonPropKind,
  type DungeonRoomRect,
  type EnemyKind,
  type LandmarkKind,
  type ResourceKind,
  type StructureKind,
} from '../shared/gameTypes';
import type { ProceduralTextures } from './textures';

export interface PlayerRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  torsoGroup: THREE.Group;
  headGroup: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  axeMesh: THREE.Group;
  bowMesh: THREE.Group;
  torchMesh: THREE.Group;
  torchFlame: THREE.Mesh;
  torchLight: THREE.PointLight;
  salveMesh: THREE.Group;
  kitMesh: THREE.Group;
  resourceMesh: THREE.Group;
  resLogMesh: THREE.Group;
  resStoneMesh: THREE.Group;
  resOrbMesh: THREE.Mesh;
  slashArc: THREE.Mesh;
  stepAccum: number;
  lastStepLeft: boolean;
  prevX: number;
  prevZ: number;
}

export interface EnemyRig {
  group: THREE.Group;
  legs: THREE.Object3D[];
  bodyMesh: THREE.Object3D;
  headGroup?: THREE.Group;
  weaponArm?: THREE.Object3D;
  tailMesh?: THREE.Object3D;
  furMat: THREE.MeshStandardMaterial;
  eyeGlowMats?: THREE.MeshBasicMaterial[];
  hitFlash: number;
  lastAttackAt: number;
}

export interface ResourceRig {
  group: THREE.Group;
  canopyGroup?: THREE.Group;
  wobble: number;
  wobbleDirX: number;
  wobbleDirZ: number;
  seed: number;
}

export interface HearthRig {
  group: THREE.Group;
  flames: THREE.Mesh[];
  embers: THREE.Mesh;
  groundGlow: THREE.Mesh;
  light: THREE.PointLight;
}

export interface DungeonPropRig {
  group: THREE.Group;
  spikesGroup?: THREE.Group;
  gateGroup?: THREE.Group;
  lidGroup?: THREE.Group;
  flameMesh?: THREE.Mesh;
  torchLight?: THREE.PointLight;
  portalDisc?: THREE.Mesh;
}

export interface FirstPersonViewModelRig {
  group: THREE.Group;
  leftHandGroup: THREE.Group;
  rightHandGroup: THREE.Group;
  axeMesh: THREE.Group;
  bowMesh: THREE.Group;
  torchMesh: THREE.Group;
  torchFlame: THREE.Mesh;
  torchLight: THREE.PointLight;
  salveMesh: THREE.Group;
  kitMesh: THREE.Group;
  resourceMesh: THREE.Group;
  resLogMesh: THREE.Group;
  resStoneMesh: THREE.Group;
  resOrbMesh: THREE.Mesh;
}

interface ModelPool {
  geos: Map<string, THREE.BufferGeometry>;
  mats: Map<string, THREE.Material>;
}

const modelPoolMap = new WeakMap<ProceduralTextures, ModelPool>();

function getModelPool(textures: ProceduralTextures): ModelPool {
  let pool = modelPoolMap.get(textures);
  if (!pool) {
    pool = { geos: new Map(), mats: new Map() };
    modelPoolMap.set(textures, pool);
  }
  return pool;
}

function pooledGeo<T extends THREE.BufferGeometry>(
  pool: ModelPool,
  key: string,
  factory: () => T
): T {
  let g = pool.geos.get(key) as T | undefined;
  if (!g) {
    g = factory();
    g.userData.pooled = true;
    pool.geos.set(key, g);
  }
  return g;
}

function pooledMat<T extends THREE.Material>(
  pool: ModelPool,
  key: string,
  factory: () => T
): T {
  let m = pool.mats.get(key) as T | undefined;
  if (!m) {
    m = factory();
    m.userData.pooled = true;
    pool.mats.set(key, m);
  }
  return m;
}

export function disposeModelPool(textures: ProceduralTextures) {
  const pool = modelPoolMap.get(textures);
  if (!pool) return;
  pool.geos.forEach((g) => g.dispose());
  pool.mats.forEach((m) => m.dispose());
  pool.geos.clear();
  pool.mats.clear();
  modelPoolMap.delete(textures);
}

/**
 * Deterministic spatial displacement on quantized coordinates so non-indexed
 * IcosahedronGeometry faces never split apart along shared vertices.
 */
export function createFacetedBoulderGeo(
  radius: number,
  detail: number,
  seed: number,
  withVertexColors = false
): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(radius, detail);
  const geo = base.index ? base.toNonIndexed() : base;
  if (base !== geo) base.dispose();

  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    // Quantize position so shared corners evaluate identically
    const qx = Math.round(vx * 500) * 0.002;
    const qy = Math.round(vy * 500) * 0.002;
    const qz = Math.round(vz * 500) * 0.002;
    const ridge =
      Math.sin(qx * 3.7 + seed) * 0.14 +
      Math.cos(qy * 4.3 - seed * 1.4) * 0.12 +
      Math.sin(qz * 3.9 + seed * 0.8) * 0.14 +
      Math.cos((qx + qz) * 5.2 + seed * 2.1) * 0.07;
    const flattenBottom = vy < -radius * 0.25 ? 0.68 : 1.0;
    const disp = 1.0 + ridge;
    pos.setXYZ(i, vx * disp, vy * disp * flattenBottom, vz * disp);
  }
  geo.computeVertexNormals();

  if (withVertexColors) {
    const norm = geo.attributes.normal as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();
    const mossCol = new THREE.Color(0x5d7a4a);
    const highlightCol = new THREE.Color(0xaab5c2);
    const baseSlate = new THREE.Color(0x7c8691);
    const dampBase = new THREE.Color(0x4b535e);

    for (let i = 0; i < pos.count; i++) {
      const vy = pos.getY(i);
      const ny = norm.getY(i);
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const mossPatch = Math.sin(vx * 3.1 + seed) * Math.cos(vz * 3.3 - seed);

      col.copy(baseSlate);
      if (ny > 0.45 && mossPatch > -0.15) {
        const t = Math.min(1, (ny - 0.45) * 1.8) * (0.45 + 0.55 * Math.max(0, mossPatch));
        col.lerp(mossCol, t);
      } else if (ny > 0.15 && vy > 0) {
        col.lerp(highlightCol, (ny - 0.15) * 0.65);
      } else if (vy < 0 || ny < -0.1) {
        col.lerp(dampBase, 0.55);
      }
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  }

  geo.computeBoundingSphere();
  return geo;
}

function createScallopedConeGeo(
  radius: number,
  height: number,
  radialSegs: number,
  heightSegs: number,
  seed: number,
  droop = 0.24
): THREE.BufferGeometry {
  const geo = new THREE.ConeGeometry(radius, height, radialSegs, heightSegs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const r = Math.hypot(vx, vz);
    if (r > 0.01) {
      const ang = Math.atan2(vz, vx);
      const hNorm = Math.max(0, Math.min(1, (vy + height * 0.5) / height));
      const rNorm = r / radius;
      const lobe =
        1.0 +
        Math.sin(ang * 5 + seed) * 0.22 * (1 - hNorm * 0.55) +
        Math.cos(ang * 3 - seed * 1.3) * 0.14;
      const sag = droop * rNorm * rNorm * (1 - hNorm * 0.7);
      pos.setXYZ(i, vx * lobe, vy - sag, vz * lobe);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function mergeNormalizedParts(
  parts: Array<{ geo: THREE.BufferGeometry; colorHex?: number }>
): THREE.BufferGeometry {
  const prepared: THREE.BufferGeometry[] = [];
  const c = new THREE.Color();
  for (const { geo, colorHex } of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.attributes.uv) {
      const count = g.attributes.position.count;
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    if (colorHex !== undefined) {
      c.setHex(colorHex);
      const count = g.attributes.position.count;
      const cols = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        cols[i * 3] = c.r;
        cols[i * 3 + 1] = c.g;
        cols[i * 3 + 2] = c.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    } else if (!g.attributes.color) {
      const count = g.attributes.position.count;
      const cols = new Float32Array(count * 3);
      cols.fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    for (const key of Object.keys(g.attributes)) {
      if (key !== 'position' && key !== 'normal' && key !== 'uv' && key !== 'color') {
        g.deleteAttribute(key);
      }
    }
    prepared.push(g);
  }
  const merged = BufferGeometryUtils.mergeGeometries(prepared, false);
  for (const p of prepared) p.dispose();
  merged.computeBoundingSphere();
  return merged;
}

export function createOrganicPineTrunkGeo(scaleHeight = 1.0): THREE.BufferGeometry {
  const parts: Array<{ geo: THREE.BufferGeometry }> = [];

  // Main curved segmented trunk with root flare
  const trunk = new THREE.CylinderGeometry(0.13 * scaleHeight, 0.27 * scaleHeight, 2.75 * scaleHeight, 8, 6);
  trunk.translate(0, 1.375 * scaleHeight, 0);
  const pos = trunk.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const hNorm = Math.max(0, Math.min(1, vy / (2.75 * scaleHeight)));
    const flare = vy < 0.55 * scaleHeight ? 1 + (1 - vy / (0.55 * scaleHeight)) * 0.42 : 1;
    const bendX = Math.sin(hNorm * Math.PI * 1.15) * 0.14 * scaleHeight;
    const bendZ = Math.cos(hNorm * Math.PI * 0.9) * 0.08 * scaleHeight - 0.08 * scaleHeight;
    pos.setXYZ(i, vx * flare + bendX, vy, vz * flare + bendZ);
  }
  trunk.computeVertexNormals();
  parts.push({ geo: trunk });

  // 4 organic root flares anchoring into terrain
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.35;
    const root = new THREE.CylinderGeometry(0.07 * scaleHeight, 0.21 * scaleHeight, 0.78 * scaleHeight, 6);
    root.rotateX(Math.sin(a) * 0.58);
    root.rotateZ(-Math.cos(a) * 0.58);
    root.translate(Math.cos(a) * 0.28 * scaleHeight, 0.22 * scaleHeight, Math.sin(a) * 0.28 * scaleHeight);
    parts.push({ geo: root });
  }

  // 3 angled dead lower branch stubs for silhouette breakup
  const stubAngles = [0.6, 2.7, 4.9];
  stubAngles.forEach((sa, idx) => {
    const stub = new THREE.CylinderGeometry(0.028 * scaleHeight, 0.065 * scaleHeight, 0.78 * scaleHeight, 5);
    stub.rotateZ(-Math.PI * 0.34);
    stub.rotateY(sa);
    const sy = (1.35 + idx * 0.36) * scaleHeight;
    stub.translate(Math.cos(sa) * 0.32 * scaleHeight, sy, -Math.sin(sa) * 0.32 * scaleHeight);
    parts.push({ geo: stub });
  });

  return mergeNormalizedParts(parts);
}

export function createOrganicPineCanopyGeo(scale = 1.0): THREE.BufferGeometry {
  // Rich asymmetric multi-tiered fir/pine boughs + jutting branch sub-clusters
  // Base vertex colors kept bright-mid pine so per-instance color tinting creates varied forest greens
  const tierDefs = [
    { r: 1.65, h: 1.75, y: 2.35, ox: 0.06, oz: -0.04, tiltX: 0.05, tiltZ: -0.04, seed: 1.2, col: 0x7aa380 },
    { r: 1.42, h: 1.65, y: 3.15, ox: -0.08, oz: 0.06, tiltX: -0.04, tiltZ: 0.05, seed: 2.7, col: 0x8ab58d },
    { r: 1.18, h: 1.55, y: 3.95, ox: 0.05, oz: 0.07, tiltX: 0.04, tiltZ: 0.03, seed: 4.1, col: 0x95c295 },
    { r: 0.9, h: 1.45, y: 4.72, ox: -0.04, oz: -0.05, tiltX: -0.03, tiltZ: -0.04, seed: 5.8, col: 0xa2cf9e },
    { r: 0.58, h: 1.25, y: 5.45, ox: 0.03, oz: 0.02, tiltX: 0.02, tiltZ: 0.02, seed: 7.4, col: 0xb2dcab },
  ];

  const parts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
  for (let i = 0; i < tierDefs.length; i++) {
    const t = tierDefs[i];
    const g = createScallopedConeGeo(t.r * scale, t.h * scale, 9, 3, t.seed, 0.25 * scale);
    g.rotateX(t.tiltX);
    g.rotateZ(t.tiltZ);
    g.rotateY(i * 0.75);
    g.translate(t.ox * scale, t.y * scale, t.oz * scale);
    parts.push({ geo: g, colorHex: t.col });

    // Angled side branch cluster protruding asymmetrically on lower 3 tiers
    if (i < 3) {
      const ba = i * 2.15 + 0.5;
      const sub = createScallopedConeGeo(t.r * 0.52 * scale, t.h * 0.56 * scale, 6, 2, t.seed + 3.3, 0.14 * scale);
      sub.rotateZ(-0.28);
      sub.rotateY(ba);
      sub.translate(
        (t.ox + Math.cos(ba) * t.r * 0.45) * scale,
        (t.y - 0.16) * scale,
        (t.oz - Math.sin(ba) * t.r * 0.45) * scale
      );
      parts.push({ geo: sub, colorHex: t.col });
    }
  }

  return mergeNormalizedParts(parts);
}

function createExtrudedAxeBladeGeo(scale = 1.0): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.05 * scale);
  shape.lineTo(0.14 * scale, -0.07 * scale);
  shape.quadraticCurveTo(0.32 * scale, -0.14 * scale, 0.34 * scale, -0.02 * scale);
  shape.quadraticCurveTo(0.32 * scale, 0.13 * scale, 0.21 * scale, 0.18 * scale);
  shape.quadraticCurveTo(0.11 * scale, 0.08 * scale, 0, 0.06 * scale);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    steps: 1,
    depth: 0.044 * scale,
    bevelEnabled: true,
    bevelThickness: 0.012 * scale,
    bevelSize: 0.01 * scale,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -0.022 * scale);
  geo.computeVertexNormals();
  return geo;
}

export interface InstancedResourcePool {
  group: THREE.Group;
  treeTrunkNear: THREE.InstancedMesh;
  treeCanopyNear: THREE.InstancedMesh;
  treeTrunkFar: THREE.InstancedMesh;
  treeCanopyFar: THREE.InstancedMesh;
  rockStone: THREE.InstancedMesh;
  rockMoss: THREE.InstancedMesh;
  rockOre: THREE.InstancedMesh;
  berryLeaf: THREE.InstancedMesh;
  berryFruit: THREE.InstancedMesh;
  relicWood: THREE.InstancedMesh;
  relicIron: THREE.InstancedMesh;
  relicRune: THREE.InstancedMesh;
  updateTime: (elapsed: number) => void;
  setTreeNearShadows: (enabled: boolean) => void;
  dispose: () => void;
}

export function createInstancedResourcePool(
  textures: ProceduralTextures
): InstancedResourcePool {
  const group = new THREE.Group();
  const windUniform = { value: 0 };

  // --- ORGANIC MULTI-TIER PINE TREE GEOMETRIES & MATERIALS ---
  const treeTrunkGeo = createOrganicPineTrunkGeo(1.0);
  const treeCanopyGeo = createOrganicPineCanopyGeo(1.0);

  const treeTrunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.barkRoughnessMap,
    color: 0x5c4434,
    roughness: 0.94,
    metalness: 0.02,
  });

  const treeCanopyMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    normalMap: textures.foliageNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    vertexColors: true,
    flatShading: true,
    roughness: 0.84,
    metalness: 0.02,
  });
  treeCanopyMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.vertexShader =
      `uniform float uTime;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 cw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float hFactor = clamp((position.y - 1.4) / 4.6, 0.0, 1.0);
         transformed.x += sin(uTime * 1.45 + cw.x * 0.25 + cw.z * 0.2) * 0.15 * hFactor;
         transformed.z += cos(uTime * 1.15 + cw.z * 0.28 + cw.x * 0.15) * 0.11 * hFactor;`
      );
  };

  // --- FACETED ICOSAHEDRON BOULDER GEOMETRIES & MATERIALS ---
  const rMain = createFacetedBoulderGeo(0.98, 1, 2.3, true);
  rMain.scale(1.18, 0.86, 1.04);
  rMain.translate(0, 0.52, 0);
  const rSide1 = createFacetedBoulderGeo(0.64, 1, 5.1, true);
  rSide1.rotateX(0.42);
  rSide1.rotateY(0.85);
  rSide1.translate(0.68, 0.34, 0.38);
  const rSide2 = createFacetedBoulderGeo(0.52, 1, 7.9, true);
  rSide2.rotateX(-0.35);
  rSide2.rotateY(0.35);
  rSide2.rotateZ(0.55);
  rSide2.translate(-0.64, 0.28, -0.3);
  const rockStoneGeo = mergeNormalizedParts([{ geo: rMain }, { geo: rSide1 }, { geo: rSide2 }]);

  const rockMossGeo = createFacetedBoulderGeo(0.54, 1, 9.4, false);
  rockMossGeo.scale(1.15, 0.28, 0.96);
  rockMossGeo.translate(-0.08, 1.02, -0.04);

  const c1 = new THREE.OctahedronGeometry(0.25, 0);
  c1.scale(0.85, 1.45, 0.85);
  c1.rotateX(0.42);
  c1.rotateY(0.32);
  c1.rotateZ(0.24);
  c1.translate(-0.24, 0.92, 0.48);
  const c2 = new THREE.OctahedronGeometry(0.18, 0);
  c2.scale(0.8, 1.35, 0.8);
  c2.rotateX(-0.32);
  c2.rotateY(0.75);
  c2.rotateZ(0.28);
  c2.translate(0.48, 0.78, -0.22);
  const c3 = new THREE.OctahedronGeometry(0.14, 0);
  c3.scale(0.8, 1.3, 0.8);
  c3.rotateX(0.22);
  c3.rotateZ(-0.45);
  c3.translate(-0.45, 0.66, 0.32);
  const rockOreGeo = mergeNormalizedParts([{ geo: c1 }, { geo: c2 }, { geo: c3 }]);

  const rockStoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    normalMap: textures.stoneNormalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.stoneRoughnessMap,
    vertexColors: true,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.08,
  });
  const rockMossMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    normalMap: textures.terrainNormalMap,
    color: 0x4c6844,
    flatShading: true,
    roughness: 0.92,
  });
  const rockOreMat = new THREE.MeshStandardMaterial({
    color: 0x62b2d0,
    emissive: 0x164254,
    emissiveIntensity: 0.52,
    flatShading: true,
    roughness: 0.18,
    metalness: 0.86,
  });

  // --- LEAFY BERRY BUSH WITH STEMS & RED/PURPLE BERRY CLUSTERS ---
  const bushParts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
  for (let s = 0; s < 4; s++) {
    const a = (s / 4) * Math.PI * 2 + 0.4;
    const stem = new THREE.CylinderGeometry(0.032, 0.055, 0.56, 5);
    stem.rotateZ(-Math.cos(a) * 0.38);
    stem.rotateX(Math.sin(a) * 0.38);
    stem.translate(Math.cos(a) * 0.14, 0.22, Math.sin(a) * 0.14);
    bushParts.push({ geo: stem, colorHex: 0x5c422c });
  }
  const leafLobes = [
    { r: 0.56, x: 0.0, y: 0.52, z: 0.0, sx: 1.15, sy: 0.88, sz: 1.12, seed: 1.5, col: 0x4b7c54 },
    { r: 0.44, x: 0.42, y: 0.42, z: 0.26, sx: 1.05, sy: 0.82, sz: 0.95, seed: 3.1, col: 0x629663 },
    { r: 0.42, x: -0.38, y: 0.38, z: -0.22, sx: 1.0, sy: 0.84, sz: 1.05, seed: 4.8, col: 0x56875b },
    { r: 0.38, x: -0.26, y: 0.46, z: 0.36, sx: 0.96, sy: 0.78, sz: 0.92, seed: 6.2, col: 0x6ea66c },
    { r: 0.36, x: 0.24, y: 0.64, z: -0.28, sx: 1.02, sy: 0.8, sz: 0.96, seed: 7.7, col: 0x7ab274 },
  ];
  for (const l of leafLobes) {
    const g = createFacetedBoulderGeo(l.r, 1, l.seed, false);
    g.scale(l.sx, l.sy, l.sz);
    g.translate(l.x, l.y, l.z);
    bushParts.push({ geo: g, colorHex: l.col });
  }
  const berryLeafGeo = mergeNormalizedParts(bushParts);

  // Distinct tight clusters of red & purple berries nestled across the foliage lobes
  const clusterCenters: Array<[number, number, number, number]> = [
    [0.24, 0.76, 0.44, 0xd82a3e],
    [-0.28, 0.72, 0.38, 0x7c2d7e],
    [0.54, 0.56, 0.34, 0xd82a3e],
    [-0.44, 0.54, -0.32, 0x86318c],
    [0.08, 0.9, -0.22, 0xc82438],
    [0.36, 0.68, -0.34, 0x6f2674],
    [-0.14, 0.84, 0.14, 0xe1354a],
  ];
  const berryFruitParts: Array<{ geo: THREE.BufferGeometry; colorHex: number }> = [];
  clusterCenters.forEach(([cx, cy, cz, col], idx) => {
    for (let b = 0; b < 3; b++) {
      const ba = b * 2.1 + idx * 0.7;
      const g = new THREE.IcosahedronGeometry(0.068 - b * 0.008, 0);
      g.translate(cx + Math.cos(ba) * 0.065, cy + (b === 0 ? 0.04 : -0.02), cz + Math.sin(ba) * 0.065);
      berryFruitParts.push({ geo: g, colorHex: col });
    }
  });
  const berryFruitGeo = mergeNormalizedParts(berryFruitParts);

  const berryLeafMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    normalMap: textures.foliageNormalMap,
    vertexColors: true,
    flatShading: true,
    roughness: 0.84,
  });
  const berryFruitMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.22,
    metalness: 0.08,
  });

  // --- SCULPTED RELIC CACHE (TIMBER PLANK CHEST + FORGED STRAPS + RUNE CRYSTAL) ---
  const relicWoodParts: Array<{ geo: THREE.BufferGeometry }> = [];
  const plankFront = new THREE.BoxGeometry(1.16, 0.54, 0.12);
  plankFront.translate(0, 0.27, 0.34);
  const plankBack = new THREE.BoxGeometry(1.16, 0.54, 0.12);
  plankBack.translate(0, 0.27, -0.34);
  const plankCore = new THREE.BoxGeometry(1.08, 0.5, 0.62);
  plankCore.translate(0, 0.25, 0);
  const rLid = new THREE.CylinderGeometry(0.4, 0.4, 1.18, 7, 1, false, 0, Math.PI);
  rLid.rotateZ(Math.PI / 2);
  rLid.translate(0, 0.54, 0);
  relicWoodParts.push({ geo: plankFront }, { geo: plankBack }, { geo: plankCore }, { geo: rLid });
  const relicWoodGeo = mergeNormalizedParts(relicWoodParts);

  const band1 = new THREE.CylinderGeometry(0.43, 0.43, 0.1, 7, 1, false, 0, Math.PI);
  band1.rotateZ(Math.PI / 2);
  band1.translate(-0.42, 0.54, 0);
  const band2 = new THREE.CylinderGeometry(0.43, 0.43, 0.1, 7, 1, false, 0, Math.PI);
  band2.rotateZ(Math.PI / 2);
  band2.translate(0.42, 0.54, 0);
  const strap1 = new THREE.BoxGeometry(0.11, 0.56, 0.84);
  strap1.translate(-0.42, 0.28, 0);
  const strap2 = new THREE.BoxGeometry(0.11, 0.56, 0.84);
  strap2.translate(0.42, 0.28, 0);
  const relicIronGeo = mergeNormalizedParts([
    { geo: band1 },
    { geo: band2 },
    { geo: strap1 },
    { geo: strap2 },
  ]);

  const relicRuneGeo = new THREE.OctahedronGeometry(0.14, 0);
  relicRuneGeo.scale(0.85, 1.35, 0.7);
  relicRuneGeo.translate(0, 0.54, 0.43);

  const relicWoodMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: 0x4b3828,
    roughness: 0.85,
  });
  const relicIronMat = new THREE.MeshStandardMaterial({
    color: 0x2e3540,
    roughness: 0.32,
    metalness: 0.86,
  });
  const relicRuneMat = new THREE.MeshStandardMaterial({
    color: 0x4cc9f0,
    emissive: 0x1d7ca8,
    emissiveIntensity: 1.4,
    roughness: 0.25,
  });

  const makeInst = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    cap: number,
    castShadow: boolean,
    receiveShadow: boolean
  ) => {
    const inst = new THREE.InstancedMesh(geo, mat, cap);
    inst.frustumCulled = false;
    inst.castShadow = castShadow;
    inst.receiveShadow = receiveShadow;
    inst.count = 0;
    inst.visible = false;
    group.add(inst);
    return inst;
  };

  const treeTrunkNear = makeInst(treeTrunkGeo, treeTrunkMat, 64, true, false);
  const treeCanopyNear = makeInst(treeCanopyGeo, treeCanopyMat, 64, true, false);
  const treeTrunkFar = makeInst(treeTrunkGeo, treeTrunkMat, 256, false, false);
  const treeCanopyFar = makeInst(treeCanopyGeo, treeCanopyMat, 256, false, false);

  const rockStone = makeInst(rockStoneGeo, rockStoneMat, 160, false, true);
  const rockMoss = makeInst(rockMossGeo, rockMossMat, 160, false, false);
  const rockOre = makeInst(rockOreGeo, rockOreMat, 160, false, false);

  const berryLeaf = makeInst(berryLeafGeo, berryLeafMat, 160, false, false);
  const berryFruit = makeInst(berryFruitGeo, berryFruitMat, 160, false, false);

  const relicWood = makeInst(relicWoodGeo, relicWoodMat, 64, false, true);
  const relicIron = makeInst(relicIronGeo, relicIronMat, 64, false, false);
  const relicRune = makeInst(relicRuneGeo, relicRuneMat, 64, false, false);

  return {
    group,
    treeTrunkNear,
    treeCanopyNear,
    treeTrunkFar,
    treeCanopyFar,
    rockStone,
    rockMoss,
    rockOre,
    berryLeaf,
    berryFruit,
    relicWood,
    relicIron,
    relicRune,
    updateTime: (elapsed: number) => {
      windUniform.value = elapsed;
    },
    setTreeNearShadows: (enabled: boolean) => {
      treeTrunkNear.castShadow = enabled;
      treeCanopyNear.castShadow = enabled;
    },
    dispose: () => {
      treeTrunkGeo.dispose();
      treeCanopyGeo.dispose();
      treeTrunkMat.dispose();
      treeCanopyMat.dispose();
      rockStoneGeo.dispose();
      rockMossGeo.dispose();
      rockOreGeo.dispose();
      rockStoneMat.dispose();
      rockMossMat.dispose();
      rockOreMat.dispose();
      berryLeafGeo.dispose();
      berryFruitGeo.dispose();
      berryLeafMat.dispose();
      berryFruitMat.dispose();
      relicWoodGeo.dispose();
      relicIronGeo.dispose();
      relicRuneGeo.dispose();
      relicWoodMat.dispose();
      relicIronMat.dispose();
      relicRuneMat.dispose();
      treeTrunkNear.dispose();
      treeCanopyNear.dispose();
      treeTrunkFar.dispose();
      treeCanopyFar.dispose();
      rockStone.dispose();
      rockMoss.dispose();
      rockOre.dispose();
      berryLeaf.dispose();
      berryFruit.dispose();
      relicWood.dispose();
      relicIron.dispose();
      relicRune.dispose();
    },
  };
}

function createFireFlameMat(seed: number, brightness = 1.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed },
      uBrightness: { value: brightness },
    },
    vertexShader: `
      uniform float uTime;
      uniform float uSeed;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec3 p = position;
        float h = clamp(uv.y, 0.0, 1.0);
        float swayX = sin(uTime * 7.2 + h * 5.0 + uSeed) * 0.11 * h * h;
        float swayZ = cos(uTime * 6.4 + h * 4.5 + uSeed * 1.7) * 0.09 * h * h;
        p.x += swayX;
        p.z += swayZ;
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uSeed;
      uniform float uBrightness;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      float fHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float fNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(fHash(i), fHash(i + vec2(1.0, 0.0)), u.x),
          mix(fHash(i + vec2(0.0, 1.0)), fHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      void main() {
        float h = clamp(vUv.y, 0.0, 1.0);
        float n1 = fNoise(vec2(vUv.x * 5.0 + uSeed, vUv.y * 4.5 - uTime * 3.8));
        float n2 = fNoise(vec2(vUv.x * 10.0 - uTime * 1.2, vUv.y * 8.0 - uTime * 6.1));
        float turb = n1 * 0.65 + n2 * 0.35;

        float body = smoothstep(0.0, 0.14, h) * smoothstep(1.0, 0.25 + turb * 0.45, h);
        float rim = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 0.65);
        float alpha = clamp(body * (0.55 + turb * 0.75) * (0.45 + rim * 0.65), 0.0, 1.0);

        vec3 coreCol = vec3(1.9, 1.45, 0.65);
        vec3 midCol = vec3(1.5, 0.48, 0.08);
        vec3 tipCol = vec3(0.85, 0.12, 0.02);
        vec3 col = mix(coreCol, midCol, smoothstep(0.08, 0.55, h));
        col = mix(col, tipCol, smoothstep(0.48, 0.95, h));
        gl_FragColor = vec4(col * uBrightness, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

function addContactShadow(
  group: THREE.Group,
  textures: ProceduralTextures,
  radius: number
) {
  const pool = getModelPool(textures);
  const geo = pooledGeo(pool, 'contact_shadow_plane', () => {
    const g = new THREE.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  });
  const mat = pooledMat(
    pool,
    'contact_shadow_mat',
    () =>
      new THREE.MeshBasicMaterial({
        map: textures.contactShadowMap,
        transparent: true,
        depthWrite: false,
        opacity: 0.48,
      })
  );
  const shadow = new THREE.Mesh(geo, mat);
  shadow.scale.set(radius * 2, 1, radius * 2);
  shadow.position.y = 0.03;
  group.add(shadow);
}

export function createHearthModel(textures: ProceduralTextures): HearthRig {
  const group = new THREE.Group();

  // Warm radial ground glow decal under the campfire pushing back darkness
  const glowGeo = new THREE.PlaneGeometry(22, 22);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMat = new THREE.MeshBasicMaterial({
    map: textures.hearthGlowMap,
    transparent: true,
    opacity: 0.74,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const groundGlow = new THREE.Mesh(glowGeo, glowMat);
  groundGlow.position.y = 0.04;
  group.add(groundGlow);

  // 12 beveled faceted hearthstones around the fire pit
  const stoneMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    normalMap: textures.stoneNormalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: textures.stoneRoughnessMap,
    vertexColors: true,
    flatShading: true,
    roughness: 0.86,
    metalness: 0.08,
  });
  const hearthStoneGeoA = createFacetedBoulderGeo(0.42, 1, 1.7, true);
  const hearthStoneGeoB = createFacetedBoulderGeo(0.38, 1, 4.3, true);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const rock = new THREE.Mesh(i % 2 === 0 ? hearthStoneGeoA : hearthStoneGeoB, stoneMat);
    const rad = 1.62 + (i % 3 === 0 ? 0.08 : -0.04);
    rock.position.set(Math.cos(a) * rad, 0.21, Math.sin(a) * rad);
    rock.rotation.set(i * 0.7, a + 0.35, i * 0.45);
    rock.scale.set(1.22, 0.66 + (i % 3) * 0.07, 0.94);
    rock.receiveShadow = true;
    group.add(rock);
  }

  // Recessed ash & glowing ember coal bed
  const emberMat = new THREE.MeshStandardMaterial({
    normalMap: textures.stoneNormalMap,
    color: 0x3b1708,
    emissive: 0xff5a1a,
    emissiveIntensity: 2.25,
    roughness: 0.82,
  });
  const embers = new THREE.Mesh(new THREE.CylinderGeometry(1.28, 1.42, 0.14, 16), emberMat);
  embers.position.y = 0.08;
  group.add(embers);

  // 6 crossed stacked split firewood logs in a sturdy campfire teepee
  const logMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.barkRoughnessMap,
    color: 0x5c3e2b,
    emissive: 0x7a1f05,
    emissiveIntensity: 0.44,
    roughness: 0.9,
    metalness: 0.02,
  });
  const splitLogGeo = new THREE.CylinderGeometry(0.11, 0.16, 2.1, 7);
  for (let i = 0; i < 6; i++) {
    const log = new THREE.Mesh(splitLogGeo, logMat);
    const angle = (i / 6) * Math.PI * 2 + 0.22;
    const tilt = i % 2 === 0 ? 0.48 : 0.62;
    log.position.set(Math.cos(angle) * 0.34, 0.34 + (i % 2) * 0.08, Math.sin(angle) * 0.34);
    log.rotation.order = 'YXZ';
    log.rotation.y = angle + (i % 2 === 0 ? 0.18 : -0.18);
    log.rotation.z = Math.PI / 2 - tilt;
    group.add(log);
  }

  // Forged iron tripod & kettle (high metalness contrast)
  const ironMat = new THREE.MeshStandardMaterial({
    normalMap: textures.stoneNormalMap,
    normalScale: new THREE.Vector2(0.35, 0.35),
    color: 0x262b33,
    metalness: 0.9,
    roughness: 0.28,
  });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.055, 2.8, 7), ironMat);
    pole.position.set(Math.cos(a) * 0.75, 1.18, Math.sin(a) * 0.75);
    pole.lookAt(0, 2.42, 0);
    pole.rotateX(Math.PI / 2);
    pole.castShadow = true;
    group.add(pole);
  }

  const kettle = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 16, 12, 0, Math.PI * 2, 0.35, Math.PI * 0.82),
    ironMat
  );
  kettle.position.set(0, 1.42, 0);
  kettle.castShadow = true;
  group.add(kettle);

  // 4 turbulent volumetric-look flame shells
  const flames: THREE.Mesh[] = [];
  const flameConfigs = [
    { r: 0.62, h: 1.75, y: 0.92, seed: 1.1, boost: 0.95 },
    { r: 0.44, h: 1.38, y: 0.80, seed: 2.7, boost: 1.1 },
    { r: 0.28, h: 1.02, y: 0.68, seed: 4.3, boost: 1.25 },
    { r: 0.16, h: 0.70, y: 0.56, seed: 6.1, boost: 1.35 },
  ];
  flameConfigs.forEach((cfg) => {
    const fMat = createFireFlameMat(cfg.seed, cfg.boost);
    const fMesh = new THREE.Mesh(new THREE.ConeGeometry(cfg.r, cfg.h, 12, 6, true), fMat);
    fMesh.position.y = cfg.y;
    flames.push(fMesh);
    group.add(fMesh);
  });

  const light = new THREE.PointLight(0xff7b28, 38, 42, 1.35);
  light.position.set(0, 2.35, 0);
  group.add(light);

  return { group, flames, embers, groundGlow, light };
}

export function createPlayerModel(slot: number, textures: ProceduralTextures): PlayerRig {
  const group = new THREE.Group();
  addContactShadow(group, textures, 0.8);

  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const tunicColor = PLAYER_COLORS[slot % PLAYER_COLORS.length];
  const tunicMat = new THREE.MeshStandardMaterial({
    color: tunicColor,
    normalMap: textures.fabricNormalMap,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.82,
    metalness: 0.04,
  });
  const cloakTrimMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    normalMap: textures.fabricNormalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.9,
    metalness: 0.02,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x4b3322,
    normalMap: textures.leatherNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.66,
    metalness: 0.12,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe6b89c,
    roughness: 0.62,
    metalness: 0.02,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.2,
    metalness: 0.92,
  });

  // Articulated legs (pivoted at hip y = 0.68)
  const makeLeg = (xOff: number) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(xOff, 0.68, 0);
    const pant = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.09, 0.44, 8), leatherMat);
    pant.position.y = -0.22;
    pant.castShadow = true;
    const bootShaft = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.115, 0.18, 8), leatherMat);
    bootShaft.position.set(0, -0.5, 0);
    bootShaft.castShadow = true;
    const bootToe = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 7), leatherMat);
    bootToe.scale.set(0.95, 0.72, 1.45);
    bootToe.position.set(0, -0.59, 0.055);
    bootToe.castShadow = true;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.08, 8), cloakTrimMat);
    cuff.position.set(0, -0.42, 0);
    legPivot.add(pant, bootShaft, bootToe, cuff);
    return legPivot;
  };

  const leftLeg = makeLeg(-0.16);
  const rightLeg = makeLeg(0.16);
  bodyGroup.add(leftLeg, rightLeg);

  // Torso group (pivoted at waist y = 0.72 for breathing & combat lean)
  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.72, 0);
  bodyGroup.add(torsoGroup);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.34, 0.78, 10), tunicMat);
  torso.position.y = 0.36;
  torso.castShadow = true;
  torsoGroup.add(torso);

  // Cozy fur parka lower trim
  const parkaFurHem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.345, 0.36, 0.1, 10),
    cloakTrimMat
  );
  parkaFurHem.position.y = 0.01;
  parkaFurHem.castShadow = true;
  torsoGroup.add(parkaFurHem);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.11, 10), leatherMat);
  belt.position.y = 0.14;
  const buckle = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.1, 0.05),
    new THREE.MeshStandardMaterial({ color: 0xd4a44a, roughness: 0.26, metalness: 0.88 })
  );
  buckle.position.set(0, 0.14, 0.3);
  torsoGroup.add(belt, buckle);

  const shoulderMantle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.36, 0.16, 10),
    cloakTrimMat
  );
  shoulderMantle.position.y = 0.68;
  shoulderMantle.castShadow = true;
  torsoGroup.add(shoulderMantle);

  // Stitched leather backpack with flap, brass clasps & wool bedroll
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.46, 0.24), leatherMat);
  pack.position.set(0, 0.4, -0.28);
  pack.castShadow = true;
  const packFlap = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.18, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.78 })
  );
  packFlap.position.set(0, 0.52, -0.28);
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a44a, roughness: 0.25, metalness: 0.88 });
  for (const bx of [-0.11, 0.11]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.04), brassMat);
    strap.position.set(bx, 0.36, -0.4);
    torsoGroup.add(strap);
  }
  const bedroll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.1, 0.1, 0.48, 8),
    new THREE.MeshStandardMaterial({ color: 0xb5a688, roughness: 0.92 })
  );
  bedroll.rotation.z = Math.PI / 2;
  bedroll.position.set(0, 0.69, -0.27);
  torsoGroup.add(pack, packFlap, bedroll);

  // Head group with fur-trimmed parka hood
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.94, 0);
  torsoGroup.add(headGroup);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), skinMat);
  head.castShadow = true;
  const hood = new THREE.Mesh(
    new THREE.SphereGeometry(0.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.7),
    tunicMat
  );
  hood.position.set(0, 0.02, -0.03);
  hood.rotation.x = -0.28;
  hood.castShadow = true;
  const hoodFur = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.055, 8, 16), cloakTrimMat);
  hoodFur.position.set(0, 0.02, 0.11);
  hoodFur.rotation.x = 0.2;
  headGroup.add(head, hood, hoodFur);

  // Left arm + fur cuff
  const leftArm = new THREE.Group();
  leftArm.position.set(-0.35, 0.66, 0);
  const lSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.078, 0.5, 8), tunicMat);
  lSleeve.position.y = -0.23;
  lSleeve.castShadow = true;
  const lCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8), cloakTrimMat);
  lCuff.position.y = -0.45;
  const lGlove = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), leatherMat);
  lGlove.position.y = -0.52;
  leftArm.add(lSleeve, lCuff, lGlove);
  torsoGroup.add(leftArm);

  // Right arm + fur cuff + visible equipped Axe & Bow
  const rightArm = new THREE.Group();
  rightArm.position.set(0.35, 0.66, 0);
  const rSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.078, 0.5, 8), tunicMat);
  rSleeve.position.y = -0.23;
  rSleeve.castShadow = true;
  const rCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 8), cloakTrimMat);
  rCuff.position.y = -0.45;
  const rGlove = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), leatherMat);
  rGlove.position.y = -0.52;
  rightArm.add(rSleeve, rCuff, rGlove);

  // Detailed bearded Norse axe (extruded beveled blade)
  const axeMesh = new THREE.Group();
  axeMesh.position.set(0, -0.48, 0.14);
  axeMesh.rotation.x = Math.PI / 2.15;
  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.032, 0.038, 0.94, 7),
    new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x7b5638, roughness: 0.85 })
  );
  handle.position.y = 0.24;
  const blade = new THREE.Mesh(createExtrudedAxeBladeGeo(1.0), steelMat);
  blade.rotation.y = -Math.PI / 2;
  blade.position.set(0, 0.59, 0.01);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 6), leatherMat);
  collar.position.set(0, 0.56, 0);
  axeMesh.add(handle, blade, collar);
  rightArm.add(axeMesh);

  // Detailed recurved bow + nocked arrow
  const bowMesh = new THREE.Group();
  bowMesh.position.set(0, -0.44, 0.24);
  const bowArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.42, 0.032, 6, 16, Math.PI * 0.92),
    new THREE.MeshStandardMaterial({ color: 0x875c34, roughness: 0.72 })
  );
  bowArc.rotation.y = Math.PI / 2;
  bowArc.rotation.z = -Math.PI * 0.46;
  const bowString = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, 0.78, 4),
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
  );
  bowString.position.set(0, 0, -0.08);
  const arrowShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.015, 0.015, 0.68, 5),
    new THREE.MeshStandardMaterial({ color: 0xc29a6b, roughness: 0.8 })
  );
  arrowShaft.rotation.x = Math.PI / 2;
  arrowShaft.position.set(0, 0, 0.18);
  bowMesh.add(bowArc, bowString, arrowShaft);
  bowMesh.visible = false;
  rightArm.add(bowMesh);

  // Torch with burning head & point light
  const torchMesh = new THREE.Group();
  torchMesh.position.set(0, -0.46, 0.14);
  torchMesh.rotation.x = Math.PI / 2.2;
  const torchShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.036, 0.72, 7),
    new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x5c3c24, roughness: 0.9 })
  );
  torchShaft.position.y = 0.22;
  const torchHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.075, 0.055, 0.16, 7),
    new THREE.MeshStandardMaterial({ color: 0x2a1b12, roughness: 0.92 })
  );
  torchHead.position.y = 0.58;
  const torchFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.26, 6),
    new THREE.MeshBasicMaterial({ color: 0xff8a24 })
  );
  torchFlame.position.y = 0.74;
  const torchLight = new THREE.PointLight(0xff842b, 0, 17, 1.4);
  torchLight.position.set(0, 0.85, 0);
  torchMesh.add(torchShaft, torchHead, torchFlame, torchLight);
  torchMesh.visible = false;
  rightArm.add(torchMesh);

  // Salve / Consumable apothecary jar
  const salveMesh = new THREE.Group();
  salveMesh.position.set(0, -0.5, 0.14);
  const jar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.085, 0.095, 0.18, 8),
    new THREE.MeshStandardMaterial({ color: 0x2f5e46, roughness: 0.45, metalness: 0.1 })
  );
  const lid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, 0.04, 8),
    new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.85 })
  );
  lid.position.y = 0.11;
  salveMesh.add(jar, lid);
  salveMesh.visible = false;
  rightArm.add(salveMesh);

  // Builder kit (wooden mallet)
  const kitMesh = new THREE.Group();
  kitMesh.position.set(0, -0.48, 0.16);
  kitMesh.rotation.x = Math.PI / 2.2;
  const malletHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.028, 0.62, 6),
    new THREE.MeshStandardMaterial({ color: 0x7b5638, roughness: 0.85 })
  );
  malletHandle.position.y = 0.2;
  const malletHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.24, 8),
    new THREE.MeshStandardMaterial({ color: 0x64432a, roughness: 0.8 })
  );
  malletHead.rotation.z = Math.PI / 2;
  malletHead.position.y = 0.48;
  kitMesh.add(malletHandle, malletHead);
  kitMesh.visible = false;
  rightArm.add(kitMesh);

  // Recognizable held resources: tied firewood logs, faceted granite stone, or rune/material shard
  const resourceMesh = new THREE.Group();
  resourceMesh.position.set(0, -0.5, 0.14);

  const resLogMesh = new THREE.Group();
  const resLogMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: 0x7c5335,
    roughness: 0.88,
  });
  const resLogGeo = new THREE.CylinderGeometry(0.048, 0.052, 0.32, 6);
  resLogGeo.rotateX(Math.PI / 2);
  for (const [lx, ly] of [
    [-0.045, 0],
    [0.045, 0],
    [0, 0.068],
  ]) {
    const l = new THREE.Mesh(resLogGeo, resLogMat);
    l.position.set(lx, ly, 0.03);
    resLogMesh.add(l);
  }
  const ropeRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.09, 0.014, 5, 10),
    leatherMat
  );
  ropeRing.position.set(0, 0.022, 0.03);
  resLogMesh.add(ropeRing);
  resourceMesh.add(resLogMesh);

  const resStoneMesh = new THREE.Group();
  const resStoneRock = new THREE.Mesh(
    createFacetedBoulderGeo(0.115, 0, 3.1, true),
    new THREE.MeshStandardMaterial({
      map: textures.stoneMap,
      vertexColors: true,
      flatShading: true,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  resStoneRock.scale.set(1.15, 0.85, 1.0);
  resStoneMesh.add(resStoneRock);
  resStoneMesh.visible = false;
  resourceMesh.add(resStoneMesh);

  const resOrbMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.1, 0),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x1e4e6e,
      emissiveIntensity: 0.45,
      flatShading: true,
      roughness: 0.35,
      metalness: 0.55,
    })
  );
  resOrbMesh.visible = false;
  resourceMesh.add(resOrbMesh);

  resourceMesh.visible = false;
  rightArm.add(resourceMesh);

  torsoGroup.add(rightArm);

  // Curved melee swing trail arc
  const arcGeo = new THREE.RingGeometry(0.95, 1.48, 16, 1, -Math.PI * 0.38, Math.PI * 0.76);
  arcGeo.rotateX(-Math.PI / 2);
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xffd580,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const slashArc = new THREE.Mesh(arcGeo, arcMat);
  slashArc.position.set(0, 1.05, 0.3);
  slashArc.rotation.y = Math.PI / 2;
  group.add(slashArc);

  return {
    group,
    bodyGroup,
    torsoGroup,
    headGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    axeMesh,
    bowMesh,
    torchMesh,
    torchFlame,
    torchLight,
    salveMesh,
    kitMesh,
    resourceMesh,
    resLogMesh,
    resStoneMesh,
    resOrbMesh,
    slashArc,
    stepAccum: 0,
    lastStepLeft: false,
    prevX: 0,
    prevZ: 0,
  };
}

export function createResourceModel(kind: ResourceKind, textures: ProceduralTextures): ResourceRig {
  const group = new THREE.Group();
  const pool = getModelPool(textures);
  let canopyGroup: THREE.Group | undefined;

  if (kind === 'tree') {
    addContactShadow(group, textures, 1.65);
    const trunkMat = pooledMat(
      pool,
      'res_tree_trunk',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.barkMap,
          normalMap: textures.barkNormalMap,
          normalScale: new THREE.Vector2(1.15, 1.15),
          roughnessMap: textures.barkRoughnessMap,
          color: 0x5c4434,
          roughness: 0.94,
          metalness: 0.02,
        })
    );
    const pineDeepMat = pooledMat(
      pool,
      'res_tree_deep',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.foliageNormalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          color: 0x5c7c66,
          roughness: 0.84,
          metalness: 0.02,
        })
    );
    const pineMidMat = pooledMat(
      pool,
      'res_tree_mid',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.foliageNormalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          color: 0x6f9476,
          roughness: 0.82,
          metalness: 0.02,
        })
    );
    const pineTopMat = pooledMat(
      pool,
      'res_tree_top',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.foliageNormalMap,
          normalScale: new THREE.Vector2(0.85, 0.85),
          color: 0x82ab84,
          roughness: 0.78,
          metalness: 0.02,
        })
    );

    const rootGeo = pooledGeo(
      pool,
      'res_tree_root',
      () => new THREE.CylinderGeometry(0.11, 0.24, 0.65, 6)
    );
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const root = new THREE.Mesh(rootGeo, trunkMat);
      root.position.set(Math.cos(a) * 0.24, 0.24, Math.sin(a) * 0.24);
      root.rotation.z = -Math.cos(a) * 0.45;
      root.rotation.x = Math.sin(a) * 0.45;
      root.castShadow = true;
      group.add(root);
    }

    const trunkGeo = pooledGeo(
      pool,
      'res_tree_trunk_geo',
      () => new THREE.CylinderGeometry(0.16, 0.29, 2.35, 9)
    );
    const trunk = new THREE.Mesh(trunkGeo, trunkMat);
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    group.add(trunk);

    canopyGroup = new THREE.Group();
    canopyGroup.position.y = 1.55;
    group.add(canopyGroup);

    const tiers = [
      { key: 'cone0', r: 1.55, h: 1.9, y: 0.95, mat: pineDeepMat, rot: 0.1 },
      { key: 'cone1', r: 1.28, h: 1.8, y: 1.95, mat: pineMidMat, rot: 0.55 },
      { key: 'cone2', r: 0.95, h: 1.65, y: 2.9, mat: pineMidMat, rot: 1.1 },
      { key: 'cone3', r: 0.6, h: 1.35, y: 3.72, mat: pineTopMat, rot: 1.7 },
    ];
    tiers.forEach((t, idx) => {
      const coneGeo = pooledGeo(pool, `res_tree_${t.key}`, () => new THREE.ConeGeometry(t.r, t.h, 8));
      const cone = new THREE.Mesh(coneGeo, t.mat);
      cone.position.y = t.y;
      cone.rotation.y = t.rot;
      cone.rotation.z = (idx % 2 === 0 ? 1 : -1) * 0.03;
      cone.castShadow = true;
      cone.receiveShadow = true;
      canopyGroup!.add(cone);
    });
  } else if (kind === 'rock') {
    addContactShadow(group, textures, 1.35);
    const stoneMat = pooledMat(
      pool,
      'res_rock_stone',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.stoneMap,
          normalMap: textures.stoneNormalMap,
          normalScale: new THREE.Vector2(1.2, 1.2),
          roughnessMap: textures.stoneRoughnessMap,
          color: 0x6c7580,
          roughness: 0.84,
          metalness: 0.09,
        })
    );
    const mossCapMat = pooledMat(
      pool,
      'res_rock_moss',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.terrainNormalMap,
          color: 0x4c6844,
          roughness: 0.92,
        })
    );
    const oreMat = pooledMat(
      pool,
      'res_rock_ore',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x62b2d0,
          emissive: 0x164254,
          emissiveIntensity: 0.5,
          roughness: 0.18,
          metalness: 0.86,
        })
    );

    const main = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_main', () => createFacetedBoulderGeo(0.98, 1, 2.3, false)),
      stoneMat
    );
    main.position.set(0, 0.56, 0);
    main.scale.set(1.18, 0.88, 1.02);
    main.castShadow = true;
    main.receiveShadow = true;

    const side1 = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_s1', () => createFacetedBoulderGeo(0.62, 1, 5.1, false)),
      stoneMat
    );
    side1.position.set(0.66, 0.36, 0.36);
    side1.rotation.set(0.5, 0.8, 0);
    side1.castShadow = true;

    const side2 = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_s2', () => createFacetedBoulderGeo(0.48, 1, 7.9, false)),
      stoneMat
    );
    side2.position.set(-0.62, 0.28, -0.28);
    side2.rotation.set(-0.4, 0.3, 0.6);
    side2.castShadow = true;

    const mossCap = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_cap', () => createFacetedBoulderGeo(0.52, 1, 9.4, false)),
      mossCapMat
    );
    mossCap.position.set(-0.08, 1.04, -0.05);
    mossCap.scale.set(1.1, 0.32, 0.95);

    const crystal1 = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_c1', () => new THREE.OctahedronGeometry(0.26, 0)),
      oreMat
    );
    crystal1.position.set(-0.22, 0.95, 0.48);
    crystal1.rotation.set(0.45, 0.3, 0.2);

    const crystal2 = new THREE.Mesh(
      pooledGeo(pool, 'res_rock_c2', () => new THREE.OctahedronGeometry(0.19, 0)),
      oreMat
    );
    crystal2.position.set(0.46, 0.8, -0.24);
    crystal2.rotation.set(-0.3, 0.7, 0.25);

    group.add(main, side1, side2, mossCap, crystal1, crystal2);
  } else if (kind === 'relic') {
    addContactShadow(group, textures, 1.15);
    const chestWoodMat = pooledMat(
      pool,
      'res_relic_wood',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.barkMap,
          color: 0x4b3828,
          roughness: 0.85,
        })
    );
    const ironBandMat = pooledMat(
      pool,
      'res_relic_iron',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x2e3540,
          roughness: 0.32,
          metalness: 0.86,
        })
    );
    const runeGlowMat = pooledMat(
      pool,
      'res_relic_rune',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x4cc9f0,
          emissive: 0x1d7ca8,
          emissiveIntensity: 1.4,
          roughness: 0.25,
        })
    );

    const base = new THREE.Mesh(
      pooledGeo(pool, 'res_relic_base', () => new THREE.BoxGeometry(1.15, 0.58, 0.78)),
      chestWoodMat
    );
    base.position.y = 0.29;
    base.castShadow = true;
    base.receiveShadow = true;

    const lid = new THREE.Mesh(
      pooledGeo(
        pool,
        'res_relic_lid',
        () => new THREE.CylinderGeometry(0.39, 0.39, 1.16, 8, 1, false, 0, Math.PI)
      ),
      chestWoodMat
    );
    lid.rotation.z = Math.PI / 2;
    lid.position.y = 0.58;
    lid.castShadow = true;

    const bandGeo = pooledGeo(
      pool,
      'res_relic_band',
      () => new THREE.BoxGeometry(0.1, 0.68, 0.84)
    );
    for (const bx of [-0.42, 0.42]) {
      const band = new THREE.Mesh(bandGeo, ironBandMat);
      band.position.set(bx, 0.36, 0);
      group.add(band);
    }

    const clasp = new THREE.Mesh(
      pooledGeo(pool, 'res_relic_clasp', () => new THREE.OctahedronGeometry(0.14, 0)),
      runeGlowMat
    );
    clasp.position.set(0, 0.56, 0.42);
    group.add(base, lid, clasp);
  } else {
    addContactShadow(group, textures, 0.95);
    const leafMat = pooledMat(
      pool,
      'res_berry_leaf',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.foliageNormalMap,
          color: 0x5f8f66,
          roughness: 0.82,
        })
    );
    const leafLightMat = pooledMat(
      pool,
      'res_berry_leaflight',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.foliageMap,
          normalMap: textures.foliageNormalMap,
          color: 0x76a874,
          roughness: 0.78,
        })
    );
    const berryMat = pooledMat(
      pool,
      'res_berry_fruit',
      () =>
        new THREE.MeshPhysicalMaterial({
          color: 0xc82a3b,
          roughness: 0.18,
          metalness: 0.05,
          clearcoat: 0.75,
          clearcoatRoughness: 0.16,
        })
    );

    const bush1 = new THREE.Mesh(
      pooledGeo(pool, 'res_berry_b1', () => new THREE.DodecahedronGeometry(0.64, 1)),
      leafMat
    );
    bush1.position.set(0, 0.46, 0);
    bush1.castShadow = true;
    const bush2 = new THREE.Mesh(
      pooledGeo(pool, 'res_berry_b2', () => new THREE.DodecahedronGeometry(0.46, 1)),
      leafLightMat
    );
    bush2.position.set(0.38, 0.36, 0.24);
    bush2.castShadow = true;
    const bush3 = new THREE.Mesh(
      pooledGeo(pool, 'res_berry_b3', () => new THREE.DodecahedronGeometry(0.44, 1)),
      leafMat
    );
    bush3.position.set(-0.36, 0.33, -0.18);
    bush3.castShadow = true;
    group.add(bush1, bush2, bush3);

    const berryGeo = pooledGeo(
      pool,
      'res_berry_dot',
      () => new THREE.SphereGeometry(0.095, 7, 7)
    );
    const offsets = [
      [0.2, 0.78, 0.42],
      [-0.25, 0.74, 0.36],
      [0.48, 0.58, 0.38],
      [-0.4, 0.54, -0.35],
      [0.05, 0.88, -0.25],
      [0.32, 0.65, -0.32],
      [-0.12, 0.82, 0.14],
    ];
    offsets.forEach(([ox, oy, oz]) => {
      const berry = new THREE.Mesh(berryGeo, berryMat);
      berry.position.set(ox, oy, oz);
      group.add(berry);
    });
  }

  return {
    group,
    canopyGroup,
    wobble: 0,
    wobbleDirX: 0,
    wobbleDirZ: 0,
    seed: Math.random() * Math.PI * 2,
  };
}

export function createEnemyModel(kind: EnemyKind, textures: ProceduralTextures): EnemyRig {
  const group = new THREE.Group();
  const pool = getModelPool(textures);

  if (kind === 'skeleton') {
    addContactShadow(group, textures, 0.75);
    const boneMat = new THREE.MeshStandardMaterial({
      color: 0xd6ccb6,
      roughness: 0.74,
      metalness: 0.08,
    });
    const ironMat = pooledMat(
      pool,
      'en_skel_iron',
      () => new THREE.MeshStandardMaterial({ color: 0x353d49, roughness: 0.34, metalness: 0.86 })
    );
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const bodyMesh = new THREE.Group();
    bodyMesh.position.set(0, 0.74, 0);
    group.add(bodyMesh);

    const pelvis = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_pelvis', () => new THREE.CylinderGeometry(0.18, 0.14, 0.16, 7)),
      boneMat
    );
    pelvis.castShadow = true;

    const spine = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_spine', () => new THREE.CylinderGeometry(0.05, 0.055, 0.56, 6)),
      boneMat
    );
    spine.position.y = 0.28;

    const ribGeo = pooledGeo(pool, 'en_skel_rib', () => new THREE.TorusGeometry(0.19, 0.032, 5, 10, Math.PI * 1.45));
    for (let r = 0; r < 3; r++) {
      const rib = new THREE.Mesh(ribGeo, boneMat);
      rib.position.set(0, 0.24 + r * 0.11, 0);
      rib.rotation.x = Math.PI / 2;
      rib.rotation.z = -Math.PI * 0.72;
      rib.scale.set(1.0 + r * 0.08, 0.75, 1);
      bodyMesh.add(rib);
    }

    const pauldronGeo = pooledGeo(
      pool,
      'en_skel_pauldron',
      () => new THREE.SphereGeometry(0.15, 7, 6, 0, Math.PI * 2, 0, Math.PI * 0.6)
    );
    for (const s of [-1, 1]) {
      const p = new THREE.Mesh(pauldronGeo, ironMat);
      p.position.set(s * 0.28, 0.52, 0);
      p.rotation.z = -s * 0.38;
      p.castShadow = true;
      bodyMesh.add(p);
    }

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.82, 0.02);
    bodyMesh.add(headGroup);

    const skull = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_skull', () => new THREE.IcosahedronGeometry(0.17, 1)),
      boneMat
    );
    skull.scale.set(0.9, 1.05, 1.0);
    skull.castShadow = true;
    const jaw = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_jaw', () => new THREE.CylinderGeometry(0.11, 0.09, 0.1, 6)),
      boneMat
    );
    jaw.position.set(0, -0.11, 0.05);

    const helm = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_helm', () => new THREE.SphereGeometry(0.195, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.56)),
      ironMat
    );
    helm.position.set(0, 0.05, 0);
    const hornGeo = pooledGeo(pool, 'en_skel_horn', () => new THREE.ConeGeometry(0.036, 0.24, 5));
    for (const s of [-1, 1]) {
      const horn = new THREE.Mesh(hornGeo, boneMat);
      horn.position.set(s * 0.18, 0.17, 0);
      horn.rotation.z = -s * 0.7;
      headGroup.add(horn);
    }

    const eyeGeo = pooledGeo(pool, 'en_skel_eye_geo', () => new THREE.SphereGeometry(0.034, 6, 6));
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.058, 0.0, 0.15);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.058, 0.0, 0.15);
    headGroup.add(skull, jaw, helm, eyeL, eyeR);

    // Left arm with battered round Viking shield
    const leftArm = new THREE.Group();
    leftArm.position.set(-0.29, 0.5, 0);
    const armGeo = pooledGeo(
      pool,
      'en_skel_arm',
      () => new THREE.CylinderGeometry(0.048, 0.04, 0.52, 6)
    );
    const lBone = new THREE.Mesh(armGeo, boneMat);
    lBone.position.set(0, -0.22, 0.08);
    lBone.rotation.x = -0.5;
    const shieldWood = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_shield', () => new THREE.CylinderGeometry(0.34, 0.34, 0.05, 10)),
      pooledMat(pool, 'en_skel_shield_mat', () => new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x4b3526, roughness: 0.88 }))
    );
    shieldWood.rotation.z = Math.PI / 2;
    shieldWood.rotation.y = 0.25;
    shieldWood.position.set(-0.12, -0.26, 0.22);
    const shieldBoss = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_boss', () => new THREE.SphereGeometry(0.09, 7, 6)),
      ironMat
    );
    shieldBoss.position.set(-0.16, -0.26, 0.22);
    leftArm.add(lBone, shieldWood, shieldBoss);

    // Right arm pivoted at shoulder holding beveled broadsword
    const weaponArm = new THREE.Group();
    weaponArm.position.set(0.29, 0.5, 0);
    const rBone = new THREE.Mesh(armGeo, boneMat);
    rBone.position.set(0, -0.22, 0.12);
    rBone.rotation.x = -0.65;

    const sword = new THREE.Group();
    sword.position.set(0, -0.38, 0.28);
    sword.rotation.x = 0.35;
    const bladeGeo = pooledGeo(pool, 'en_skel_blade', () => {
      const s = new THREE.Shape();
      s.moveTo(-0.045, 0);
      s.lineTo(0.045, 0);
      s.lineTo(0.032, 0.62);
      s.lineTo(0, 0.78);
      s.lineTo(-0.032, 0.62);
      s.closePath();
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
      g.rotateX(Math.PI / 2);
      return g;
    });
    const bladeMesh = new THREE.Mesh(bladeGeo, ironMat);
    bladeMesh.castShadow = true;
    const guard = new THREE.Mesh(
      pooledGeo(pool, 'en_skel_guard', () => new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6)),
      ironMat
    );
    guard.rotation.z = Math.PI / 2;
    sword.add(bladeMesh, guard);
    weaponArm.add(rBone, sword);

    bodyMesh.add(pelvis, spine, leftArm, weaponArm);

    // Hip-pivoted skeletal legs
    const legGeo = pooledGeo(
      pool,
      'en_skel_leg',
      () => {
        const g = new THREE.CylinderGeometry(0.055, 0.042, 0.72, 6);
        g.translate(0, -0.36, 0);
        return g;
      }
    );
    const legs: THREE.Object3D[] = [];
    for (const lx of [-0.13, 0.13]) {
      const leg = new THREE.Mesh(legGeo, boneMat);
      leg.position.set(lx, 0.72, 0);
      leg.castShadow = true;
      legs.push(leg);
      group.add(leg);
    }

    return {
      group,
      legs,
      bodyMesh,
      headGroup,
      weaponArm,
      furMat: boneMat,
      eyeGlowMats: [eyeMat],
      hitFlash: 0,
      lastAttackAt: 0,
    };
  }

  if (kind === 'spirit') {
    addContactShadow(group, textures, 0.85);
    const cloakMat = new THREE.MeshStandardMaterial({
      color: 0x161a2b,
      emissive: 0x0d2138,
      emissiveIntensity: 0.65,
      flatShading: true,
      roughness: 0.78,
      metalness: 0.15,
    });
    const wispMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });

    const bodyMesh = new THREE.Mesh(
      pooledGeo(pool, 'en_spirit_body', () => createScallopedConeGeo(0.5, 1.52, 9, 3, 2.4, 0.16)),
      cloakMat
    );
    bodyMesh.position.set(0, 0.96, 0);
    bodyMesh.castShadow = true;

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.66, 0.05);
    const cowl = new THREE.Mesh(
      pooledGeo(pool, 'en_spirit_cowl', () => new THREE.IcosahedronGeometry(0.24, 1)),
      cloakMat
    );
    cowl.scale.set(0.95, 1.15, 1.08);
    const hornGeo = pooledGeo(pool, 'en_spirit_horn', () => new THREE.ConeGeometry(0.045, 0.28, 5));
    for (const s of [-1, 1]) {
      const h = new THREE.Mesh(hornGeo, cloakMat);
      h.position.set(s * 0.16, 0.22, -0.02);
      h.rotation.z = -s * 0.45;
      h.rotation.x = -0.25;
      headGroup.add(h);
    }

    const eyeGeo = pooledGeo(pool, 'en_spirit_eye', () => new THREE.SphereGeometry(0.042, 6, 6));
    const eyeL = new THREE.Mesh(eyeGeo, wispMat);
    eyeL.position.set(-0.072, 0.01, 0.22);
    const eyeR = new THREE.Mesh(eyeGeo, wispMat);
    eyeR.position.set(0.072, 0.01, 0.22);
    headGroup.add(cowl, eyeL, eyeR);

    // Clawed spectral arms
    const weaponArm = new THREE.Group();
    weaponArm.position.set(0, 1.32, 0.12);
    const clawGeo = pooledGeo(pool, 'en_spirit_claw', () => new THREE.ConeGeometry(0.045, 0.42, 5));
    for (const s of [-1, 1]) {
      const cl = new THREE.Mesh(clawGeo, cloakMat);
      cl.position.set(s * 0.34, -0.06, 0.22);
      cl.rotation.x = Math.PI * 0.42;
      cl.rotation.z = -s * 0.25;
      weaponArm.add(cl);
    }

    const orbGeo = pooledGeo(pool, 'en_spirit_orb', () => new THREE.OctahedronGeometry(0.11, 0));
    const legs: THREE.Object3D[] = [];
    for (const side of [-1, 1]) {
      const orb = new THREE.Mesh(orbGeo, wispMat);
      orb.position.set(side * 0.44, 1.15, 0.12);
      legs.push(orb);
      group.add(orb);
    }

    group.add(bodyMesh, headGroup, weaponArm);
    return {
      group,
      legs,
      bodyMesh,
      headGroup,
      weaponArm,
      furMat: cloakMat,
      eyeGlowMats: [wispMat],
      hitFlash: 0,
      lastAttackAt: 0,
    };
  }

  // Sculpted Organic Stylized Low-Poly Wolf / Alpha (zero boxy primitives!)
  const isAlpha = kind === 'alpha';
  const scale = isAlpha ? 1.45 : 1.0;
  addContactShadow(group, textures, isAlpha ? 1.2 : 0.85);

  const furMat = new THREE.MeshStandardMaterial({
    color: isAlpha ? 0x201528 : 0x2a333e,
    flatShading: true,
    roughness: 0.84,
    metalness: 0.06,
  });
  const spineMat = pooledMat(
    pool,
    isAlpha ? 'en_alpha_spine' : 'en_wolf_spine',
    () =>
      new THREE.MeshStandardMaterial({
        color: isAlpha ? 0x7d293e : 0x455261,
        flatShading: true,
        roughness: 0.44,
        metalness: 0.28,
      })
  );
  const fangMat = pooledMat(
    pool,
    'en_wolf_fang',
    () => new THREE.MeshStandardMaterial({ color: 0xe8e2d5, roughness: 0.4 })
  );
  const eyeMat = new THREE.MeshBasicMaterial({
    color: isAlpha ? 0xff3b30 : 0xffaa22,
  });

  // Tapered organic body (broad ribcage -> lean waist -> muscular haunches)
  const bodyGroup = new THREE.Group();
  bodyGroup.position.set(0, 0.62, 0);
  group.add(bodyGroup);

  const torsoGeo = pooledGeo(pool, 'en_wolf_torso_sculpt', () => {
    const pts = [
      new THREE.Vector2(0.01, -0.62),
      new THREE.Vector2(0.24, -0.45),
      new THREE.Vector2(0.22, -0.1),
      new THREE.Vector2(0.3, 0.22),
      new THREE.Vector2(0.32, 0.44),
      new THREE.Vector2(0.18, 0.62),
      new THREE.Vector2(0.01, 0.66),
    ];
    const g = new THREE.LatheGeometry(pts, 8);
    g.rotateX(Math.PI / 2);
    g.scale(0.95, 0.92, 1.05);
    g.computeVertexNormals();
    return g;
  });
  const torsoMesh = new THREE.Mesh(torsoGeo, furMat);
  torsoMesh.castShadow = true;
  bodyGroup.add(torsoMesh);

  // Thick shoulder ruff / mane
  const ruffGeo = pooledGeo(pool, 'en_wolf_ruff', () => {
    const g = new THREE.ConeGeometry(0.37, 0.56, 7);
    g.rotateX(-Math.PI / 2.3);
    return g;
  });
  const ruff = new THREE.Mesh(ruffGeo, spineMat);
  ruff.position.set(0, 0.08, 0.36);
  ruff.castShadow = true;
  bodyGroup.add(ruff);

  // Dorsal spine ridges along back
  const spikeGeo = pooledGeo(pool, 'en_wolf_spike', () => new THREE.ConeGeometry(0.068, 0.28, 4));
  for (let i = 0; i < 4; i++) {
    const spike = new THREE.Mesh(spikeGeo, spineMat);
    spike.position.set(0, 0.28 - i * 0.015, 0.36 - i * 0.25);
    spike.rotation.x = -0.42;
    bodyGroup.add(spike);
  }

  // Sculpted angular wolf head + elongated snout + bared fangs + glowing eyes
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.24, 0.56);
  bodyGroup.add(headGroup);

  const craniumGeo = pooledGeo(pool, 'en_wolf_cranium', () => {
    const g = new THREE.IcosahedronGeometry(0.24, 0);
    g.scale(0.95, 0.85, 1.15);
    return g;
  });
  const headMesh = new THREE.Mesh(craniumGeo, furMat);
  headMesh.position.set(0, 0.02, 0.1);
  headMesh.castShadow = true;

  const snoutGeo = pooledGeo(pool, 'en_wolf_snout_cone', () => {
    const g = new THREE.CylinderGeometry(0.065, 0.14, 0.34, 6);
    g.rotateX(Math.PI / 2);
    g.scale(1.0, 0.82, 1.0);
    return g;
  });
  const snout = new THREE.Mesh(snoutGeo, furMat);
  snout.position.set(0, -0.04, 0.36);
  snout.castShadow = true;

  const jawGeo = pooledGeo(pool, 'en_wolf_jaw', () => {
    const g = new THREE.CylinderGeometry(0.05, 0.1, 0.26, 5);
    g.rotateX(Math.PI / 2);
    g.scale(0.95, 0.55, 1.0);
    return g;
  });
  const jaw = new THREE.Mesh(jawGeo, furMat);
  jaw.position.set(0, -0.12, 0.33);
  jaw.rotation.x = 0.14;

  const fangGeo = pooledGeo(pool, 'en_wolf_fang_geo', () => new THREE.ConeGeometry(0.018, 0.08, 4));
  for (const s of [-1, 1]) {
    const fang = new THREE.Mesh(fangGeo, fangMat);
    fang.position.set(s * 0.055, -0.09, 0.46);
    fang.rotation.x = Math.PI;
    headGroup.add(fang);
  }

  const eyeGeo = pooledGeo(pool, 'en_wolf_eye_geo', () => new THREE.SphereGeometry(0.045, 6, 6));
  const eyeHaloGeo = pooledGeo(pool, 'en_wolf_eye_halo', () => new THREE.SphereGeometry(0.075, 6, 6));
  const eyeGlowMat = new THREE.MeshBasicMaterial({
    color: isAlpha ? 0xff3b30 : 0xff9a1e,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  for (const s of [-1, 1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(s * 0.105, 0.065, 0.26);
    const halo = new THREE.Mesh(eyeHaloGeo, eyeGlowMat);
    halo.position.copy(eye.position);
    headGroup.add(eye, halo);
  }

  const earGeo = pooledGeo(pool, 'en_wolf_ear', () => new THREE.ConeGeometry(0.078, 0.28, 4));
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, spineMat);
    ear.position.set(s * 0.13, 0.22, 0.04);
    ear.rotation.z = -s * 0.22;
    ear.rotation.x = -0.18;
    headGroup.add(ear);
  }
  headGroup.add(headMesh, snout, jaw);

  // Bushy sculpted tail pivoted at rump
  const tailGeo = pooledGeo(pool, 'en_wolf_tail', () => {
    const g = new THREE.ConeGeometry(0.11, 0.62, 6);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -0.28);
    return g;
  });
  const tailMesh = new THREE.Mesh(tailGeo, furMat);
  tailMesh.position.set(0, 0.06, -0.56);
  tailMesh.rotation.x = -0.35;
  bodyGroup.add(tailMesh);

  // 4 shoulder/hip-pivoted articulated legs with angled paws & claws
  const thighGeo = pooledGeo(pool, 'en_wolf_thigh', () => {
    const g = new THREE.CylinderGeometry(0.095, 0.065, 0.32, 6);
    g.translate(0, -0.16, 0);
    return g;
  });
  const shinGeo = pooledGeo(pool, 'en_wolf_shin', () => {
    const g = new THREE.CylinderGeometry(0.06, 0.05, 0.28, 6);
    g.translate(0, -0.38, -0.02);
    return g;
  });
  const pawGeo = pooledGeo(pool, 'en_wolf_paw', () => {
    const g = new THREE.SphereGeometry(0.068, 6, 5);
    g.scale(1.0, 0.65, 1.45);
    g.translate(0, -0.5, 0.04);
    return g;
  });
  const clawGeo = pooledGeo(pool, 'en_wolf_claw', () => {
    const g = new THREE.ConeGeometry(0.016, 0.075, 4);
    g.rotateX(Math.PI / 2);
    g.translate(0, -0.51, 0.14);
    return g;
  });

  const legs: THREE.Object3D[] = [];
  const legOffsets = [
    [-0.22, 0.54, 0.38],
    [0.22, 0.54, 0.38],
    [-0.2, 0.54, -0.4],
    [0.2, 0.54, -0.4],
  ];
  for (const [lx, ly, lz] of legOffsets) {
    const legPivot = new THREE.Group();
    legPivot.position.set(lx, ly, lz);
    const thigh = new THREE.Mesh(thighGeo, furMat);
    thigh.castShadow = true;
    const shin = new THREE.Mesh(shinGeo, furMat);
    shin.castShadow = true;
    const paw = new THREE.Mesh(pawGeo, spineMat);
    const claw = new THREE.Mesh(clawGeo, fangMat);
    legPivot.add(thigh, shin, paw, claw);
    legs.push(legPivot);
    group.add(legPivot);
  }

  group.scale.setScalar(scale);
  return {
    group,
    legs,
    bodyMesh: bodyGroup,
    headGroup,
    tailMesh,
    furMat,
    eyeGlowMats: [eyeMat, eyeGlowMat],
    hitFlash: 0,
    lastAttackAt: 0,
  };
}

export function createStructureModel(
  kind: StructureKind,
  textures: ProceduralTextures,
  isGhost = false
): THREE.Group {
  const group = new THREE.Group();
  const pool = getModelPool(textures);
  const gTag = isGhost ? '_ghost' : '_solid';

  const woodMat = pooledMat(pool, `str_wood${gTag}`, () => {
    const m = new THREE.MeshStandardMaterial({
      map: textures.barkMap,
      normalMap: textures.barkNormalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: textures.barkRoughnessMap,
      color: 0x8a6442,
      roughness: 0.88,
      metalness: 0.04,
    });
    if (isGhost) {
      m.transparent = true;
      m.opacity = 0.55;
    }
    return m;
  });
  const stoneMat = pooledMat(pool, `str_stone${gTag}`, () => {
    const m = new THREE.MeshStandardMaterial({
      map: textures.stoneMap,
      normalMap: textures.stoneNormalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: textures.stoneRoughnessMap,
      color: 0x767e88,
      roughness: 0.84,
      metalness: 0.1,
    });
    if (isGhost) {
      m.transparent = true;
      m.opacity = 0.55;
    }
    return m;
  });
  const ironMat = pooledMat(pool, `str_iron${gTag}`, () => {
    const m = new THREE.MeshStandardMaterial({
      color: 0x2c323b,
      roughness: 0.28,
      metalness: 0.85,
    });
    if (isGhost) {
      m.transparent = true;
      m.opacity = 0.55;
    }
    return m;
  });

  if (kind === 'wall') {
    if (!isGhost) addContactShadow(group, textures, 1.3);
    const postGeo = pooledGeo(
      pool,
      'str_wall_post',
      () => new THREE.CylinderGeometry(0.16, 0.19, 1.85, 7)
    );
    const tipGeo = pooledGeo(
      pool,
      'str_wall_tip',
      () => new THREE.ConeGeometry(0.16, 0.44, 7)
    );
    for (let i = -2; i <= 2; i++) {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(i * 0.36, 0.92, 0);
      post.castShadow = !isGhost;
      post.receiveShadow = !isGhost;
      const tip = new THREE.Mesh(tipGeo, woodMat);
      tip.position.set(i * 0.36, 2.06, 0);
      tip.castShadow = !isGhost;
      group.add(post, tip);
    }
    const beam = new THREE.Mesh(
      pooledGeo(pool, 'str_wall_beam', () => {
        const g = new THREE.CylinderGeometry(0.075, 0.085, 1.92, 6);
        g.rotateZ(Math.PI / 2);
        return g;
      }),
      woodMat
    );
    beam.position.set(0, 1.08, 0.14);
    group.add(beam);
  } else if (kind === 'tower') {
    if (!isGhost) addContactShadow(group, textures, 1.4);
    const plinth = new THREE.Mesh(
      pooledGeo(pool, 'str_tower_plinth', () => new THREE.CylinderGeometry(0.95, 1.15, 0.6, 8)),
      stoneMat
    );
    plinth.position.y = 0.3;
    plinth.castShadow = !isGhost;
    group.add(plinth);

    const strutGeo = pooledGeo(
      pool,
      'str_tower_strut',
      () => new THREE.CylinderGeometry(0.08, 0.11, 2.5, 6)
    );
    for (const [sx, sz] of [
      [-0.45, -0.45],
      [0.45, -0.45],
      [-0.45, 0.45],
      [0.45, 0.45],
    ]) {
      const strut = new THREE.Mesh(strutGeo, woodMat);
      strut.position.set(sx, 1.6, sz);
      strut.castShadow = !isGhost;
      group.add(strut);
    }

    const platform = new THREE.Mesh(
      pooledGeo(pool, 'str_tower_plat', () => new THREE.CylinderGeometry(0.82, 0.72, 0.22, 8)),
      woodMat
    );
    platform.position.y = 2.85;
    group.add(platform);

    const brazier = new THREE.Mesh(
      pooledGeo(pool, 'str_tower_brazier', () => new THREE.CylinderGeometry(0.45, 0.25, 0.38, 8)),
      ironMat
    );
    brazier.position.y = 3.15;
    group.add(brazier);

    const crystalMat = pooledMat(
      pool,
      `str_tower_crys_mat${gTag}`,
      () =>
        new THREE.MeshBasicMaterial({
          color: 0xff8c2b,
          transparent: isGhost,
          opacity: isGhost ? 0.6 : 1,
        })
    );
    const crystal = new THREE.Mesh(
      pooledGeo(pool, 'str_tower_crys', () => new THREE.OctahedronGeometry(0.32, 0)),
      crystalMat
    );
    crystal.position.y = 3.65;
    group.add(crystal);
  } else {
    if (!isGhost) addContactShadow(group, textures, 1.55);
    const canvasMat = pooledMat(pool, `str_tent_canvas${gTag}`, () => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xc2b294,
        normalMap: textures.fabricNormalMap,
        normalScale: new THREE.Vector2(0.8, 0.8),
        roughness: 0.88,
        metalness: 0.02,
      });
      if (isGhost) {
        m.transparent = true;
        m.opacity = 0.55;
      }
      return m;
    });
    const roof = new THREE.Mesh(
      pooledGeo(pool, 'str_tent_roof', () => new THREE.ConeGeometry(1.45, 1.85, 4)),
      canvasMat
    );
    roof.position.y = 0.95;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = !isGhost;
    roof.receiveShadow = !isGhost;
    group.add(roof);

    const ridge = new THREE.Mesh(
      pooledGeo(pool, 'str_tent_ridge', () => new THREE.CylinderGeometry(0.07, 0.07, 2.2, 6)),
      woodMat
    );
    ridge.position.y = 1.1;
    group.add(ridge);

    const lanternMat = pooledMat(
      pool,
      `str_tent_lantern_mat${gTag}`,
      () =>
        new THREE.MeshBasicMaterial({
          color: 0x76e09e,
          transparent: isGhost,
          opacity: isGhost ? 0.6 : 1,
        })
    );
    const lantern = new THREE.Mesh(
      pooledGeo(pool, 'str_tent_lantern', () => new THREE.SphereGeometry(0.16, 8, 8)),
      lanternMat
    );
    lantern.position.set(0, 0.9, 0.85);
    group.add(lantern);
  }

  return group;
}

export function createFirstPersonViewModel(
  slot: number,
  textures: ProceduralTextures
): FirstPersonViewModelRig {
  const group = new THREE.Group();

  const sleeveColor = PLAYER_COLORS[slot % PLAYER_COLORS.length];
  const sleeveMat = new THREE.MeshStandardMaterial({
    color: sleeveColor,
    normalMap: textures.fabricNormalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.82,
    metalness: 0.04,
  });
  const furCuffMat = new THREE.MeshStandardMaterial({
    color: 0xd6cfc2,
    normalMap: textures.fabricNormalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughness: 0.9,
    metalness: 0.02,
  });
  const leatherMat = new THREE.MeshStandardMaterial({
    color: 0x4b3322,
    normalMap: textures.leatherNormalMap,
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughness: 0.66,
    metalness: 0.12,
  });
  const steelMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5e1,
    roughness: 0.2,
    metalness: 0.92,
  });

  // Left arm/hand (support / bow brace / lantern counter-balance)
  const leftHandGroup = new THREE.Group();
  leftHandGroup.position.set(-0.34, -0.32, -0.48);

  const lSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.44, 10), sleeveMat);
  lSleeve.rotation.x = Math.PI / 2.25;
  lSleeve.rotation.z = -0.22;
  lSleeve.position.set(-0.06, -0.06, 0.18);

  const lCuff = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.022, 8, 14), furCuffMat);
  lCuff.position.set(-0.01, -0.01, 0.02);
  lCuff.rotation.y = -0.2;

  const lGlove = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 10), leatherMat);
  lGlove.scale.set(1.0, 0.85, 1.25);
  lGlove.position.set(0.01, 0.01, -0.04);

  leftHandGroup.add(lSleeve, lCuff, lGlove);
  group.add(leftHandGroup);

  // Right arm/hand + active weapon (Axe or Bow)
  const rightHandGroup = new THREE.Group();
  rightHandGroup.position.set(0.36, -0.3, -0.52);

  const rSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.088, 0.44, 10), sleeveMat);
  rSleeve.rotation.x = Math.PI / 2.25;
  rSleeve.rotation.z = 0.22;
  rSleeve.position.set(0.07, -0.06, 0.2);

  const rCuff = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.022, 8, 14), furCuffMat);
  rCuff.position.set(0.01, -0.01, 0.04);
  rCuff.rotation.y = 0.2;

  const rGlove = new THREE.Mesh(new THREE.SphereGeometry(0.064, 10, 10), leatherMat);
  rGlove.scale.set(1.0, 0.88, 1.25);
  rGlove.position.set(0, 0.01, -0.02);

  rightHandGroup.add(rSleeve, rCuff, rGlove);

  // First-person bearded axe
  const axeMesh = new THREE.Group();
  axeMesh.position.set(-0.02, 0.04, -0.06);
  axeMesh.rotation.set(-0.28, 0.22, 0.14);

  const handle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.028, 0.68, 8),
    new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x7b5638, roughness: 0.85 })
  );
  handle.position.set(0, 0.18, 0);

  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.029, 0.029, 0.16, 8), leatherMat);
  grip.position.set(0, -0.02, 0);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.08, 8), leatherMat);
  collar.position.set(0, 0.44, 0);

  const blade = new THREE.Mesh(createExtrudedAxeBladeGeo(0.76), steelMat);
  blade.rotation.y = Math.PI / 2;
  blade.position.set(0, 0.46, 0.01);

  axeMesh.add(handle, grip, collar, blade);
  rightHandGroup.add(axeMesh);

  // First-person recurved bow + nocked arrow
  const bowMesh = new THREE.Group();
  bowMesh.position.set(-0.18, 0.08, -0.12);
  bowMesh.rotation.set(0.05, 0.15, 0.26);

  const bowArc = new THREE.Mesh(
    new THREE.TorusGeometry(0.36, 0.024, 8, 18, Math.PI * 0.92),
    new THREE.MeshStandardMaterial({ color: 0x875c34, roughness: 0.72 })
  );
  bowArc.rotation.y = Math.PI / 2;
  bowArc.rotation.z = -Math.PI * 0.46;

  const bowGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.14, 8), leatherMat);
  bowGrip.position.set(0, 0, 0.35);

  const bowString = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.005, 0.68, 5),
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0 })
  );
  bowString.position.set(0, 0, 0.02);

  const arrowShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.01, 0.01, 0.62, 6),
    new THREE.MeshStandardMaterial({ color: 0xc29a6b, roughness: 0.8 })
  );
  arrowShaft.rotation.x = Math.PI / 2;
  arrowShaft.position.set(0, 0.02, -0.06);

  const arrowHead = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.08, 4), steelMat);
  arrowHead.rotation.x = -Math.PI / 2;
  arrowHead.position.set(0, 0.02, -0.39);

  bowMesh.add(bowArc, bowGrip, bowString, arrowShaft, arrowHead);
  bowMesh.visible = false;
  rightHandGroup.add(bowMesh);

  // First-person Torch with flickering flame & light
  const torchMesh = new THREE.Group();
  torchMesh.position.set(-0.02, 0.03, -0.08);
  torchMesh.rotation.set(-0.24, 0.12, 0.08);
  const tShaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.024, 0.028, 0.56, 8),
    new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x5c3c24, roughness: 0.9 })
  );
  tShaft.position.y = 0.14;
  const tCage = new THREE.Mesh(
    new THREE.CylinderGeometry(0.062, 0.044, 0.13, 8),
    new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.35, metalness: 0.85 })
  );
  tCage.position.y = 0.42;
  const tCoal = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 8, 8),
    new THREE.MeshStandardMaterial({ color: 0x3b1808, emissive: 0xff5a1a, emissiveIntensity: 2.2 })
  );
  tCoal.position.y = 0.48;
  const torchFlame = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.22, 7),
    new THREE.MeshBasicMaterial({ color: 0xff9a2e, transparent: true, opacity: 0.92 })
  );
  torchFlame.position.y = 0.58;
  const torchLight = new THREE.PointLight(0xff842b, 0, 17, 1.4);
  torchLight.position.set(0, 0.65, -0.05);
  torchMesh.add(tShaft, tCage, tCoal, torchFlame, torchLight);
  torchMesh.visible = false;
  rightHandGroup.add(torchMesh);

  // First-person Healing Salve / Berry Jar
  const salveMesh = new THREE.Group();
  salveMesh.position.set(-0.04, 0.05, -0.08);
  salveMesh.rotation.set(0.18, -0.25, 0.08);
  const fpJar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.065, 0.072, 0.13, 10),
    new THREE.MeshStandardMaterial({ color: 0x2c6e49, roughness: 0.35, metalness: 0.12 })
  );
  const fpHerbBand = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.04, 10),
    new THREE.MeshStandardMaterial({ color: 0x6ee7b7, emissive: 0x104731, emissiveIntensity: 0.6 })
  );
  const fpLid = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.032, 10),
    new THREE.MeshStandardMaterial({ color: 0x8b623f, roughness: 0.8 })
  );
  fpLid.position.y = 0.08;
  salveMesh.add(fpJar, fpHerbBand, fpLid);
  salveMesh.visible = false;
  rightHandGroup.add(salveMesh);

  // First-person Structure Builder Kit (Mallet + Rolled Blueprint)
  const kitMesh = new THREE.Group();
  kitMesh.position.set(-0.02, 0.04, -0.08);
  kitMesh.rotation.set(-0.26, 0.18, 0.12);
  const fpMalletHandle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 0.024, 0.48, 8),
    new THREE.MeshStandardMaterial({ map: textures.barkMap, color: 0x7b5638, roughness: 0.85 })
  );
  fpMalletHandle.position.y = 0.14;
  const fpMalletHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.058, 0.2, 10),
    new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.78 })
  );
  fpMalletHead.rotation.z = Math.PI / 2;
  fpMalletHead.position.y = 0.38;
  const fpScroll = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.03, 0.22, 8),
    new THREE.MeshStandardMaterial({ color: 0xd6c7a1, roughness: 0.9 })
  );
  fpScroll.rotation.set(0.2, 0, Math.PI / 3);
  fpScroll.position.set(-0.07, 0.12, -0.03);
  kitMesh.add(fpMalletHandle, fpMalletHead, fpScroll);
  kitMesh.visible = false;
  rightHandGroup.add(kitMesh);

  // First-person held material/resource prop (tied firewood logs, faceted stone, or rune shard)
  const resourceMesh = new THREE.Group();
  resourceMesh.position.set(-0.03, 0.04, -0.08);

  const resLogMesh = new THREE.Group();
  const fpLogMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    color: 0x7c5335,
    roughness: 0.88,
  });
  const fpLogGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.22, 6);
  fpLogGeo.rotateX(Math.PI / 2);
  for (const [lx, ly] of [
    [-0.03, 0],
    [0.03, 0],
    [0, 0.046],
  ]) {
    const l = new THREE.Mesh(fpLogGeo, fpLogMat);
    l.position.set(lx, ly, -0.01);
    resLogMesh.add(l);
  }
  const fpRope = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.01, 5, 10), leatherMat);
  fpRope.position.set(0, 0.015, -0.01);
  resLogMesh.add(fpRope);
  resourceMesh.add(resLogMesh);

  const resStoneMesh = new THREE.Group();
  const fpStoneRock = new THREE.Mesh(
    createFacetedBoulderGeo(0.082, 0, 3.1, true),
    new THREE.MeshStandardMaterial({
      map: textures.stoneMap,
      vertexColors: true,
      flatShading: true,
      roughness: 0.84,
      metalness: 0.08,
    })
  );
  fpStoneRock.scale.set(1.15, 0.85, 1.0);
  resStoneMesh.add(fpStoneRock);
  resStoneMesh.visible = false;
  resourceMesh.add(resStoneMesh);

  const resOrbMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.072, 0),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x1e4e6e,
      emissiveIntensity: 0.45,
      flatShading: true,
      roughness: 0.35,
      metalness: 0.55,
    })
  );
  resOrbMesh.visible = false;
  resourceMesh.add(resOrbMesh);

  resourceMesh.visible = false;
  rightHandGroup.add(resourceMesh);

  group.add(rightHandGroup);

  group.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      obj.castShadow = false;
      obj.receiveShadow = true;
    }
  });

  return {
    group,
    leftHandGroup,
    rightHandGroup,
    axeMesh,
    bowMesh,
    torchMesh,
    torchFlame,
    torchLight,
    salveMesh,
    kitMesh,
    resourceMesh,
    resLogMesh,
    resStoneMesh,
    resOrbMesh,
  };
}

export function createLandmarkModel(
  kind: LandmarkKind,
  textures: ProceduralTextures
): THREE.Group {
  const group = new THREE.Group();
  const pool = getModelPool(textures);

  const stoneMat = pooledMat(
    pool,
    'lm_stone',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.stoneMap,
        normalMap: textures.stoneNormalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
        roughnessMap: textures.stoneRoughnessMap,
        color: 0x626b74,
        roughness: 0.86,
        metalness: 0.08,
      })
  );
  const mossMat = pooledMat(
    pool,
    'lm_moss',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.foliageMap,
        normalMap: textures.terrainNormalMap,
        color: 0x4a6642,
        roughness: 0.92,
      })
  );

  if (kind === 'ruin') {
    addContactShadow(group, textures, 3.2);

    const slab = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_slab', () => new THREE.CylinderGeometry(2.6, 2.8, 0.22, 8)),
      stoneMat
    );
    slab.position.y = 0.06;
    slab.receiveShadow = true;
    group.add(slab);

    const p1 = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_p1', () => new THREE.CylinderGeometry(0.28, 0.36, 3.2, 6)),
      stoneMat
    );
    p1.position.set(-1.3, 1.6, -0.5);
    p1.rotation.z = 0.04;
    p1.castShadow = true;
    p1.receiveShadow = true;

    const p2 = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_p2', () => new THREE.CylinderGeometry(0.28, 0.36, 2.8, 6)),
      stoneMat
    );
    p2.position.set(1.25, 1.4, -0.4);
    p2.rotation.z = -0.07;
    p2.castShadow = true;
    p2.receiveShadow = true;

    const lintel = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_lintel', () => new THREE.CylinderGeometry(0.32, 0.36, 3.3, 6)),
      stoneMat
    );
    lintel.rotation.z = Math.PI / 2 - 0.14;
    lintel.position.set(-0.05, 3.05, -0.45);
    lintel.castShadow = true;

    const brokenPillar = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_broken', () => new THREE.CylinderGeometry(0.27, 0.32, 1.4, 6)),
      stoneMat
    );
    brokenPillar.position.set(0.75, 0.65, 1.35);
    brokenPillar.rotation.set(0.25, 0.4, -0.18);
    brokenPillar.castShadow = true;

    const runeMat = pooledMat(
      pool,
      'lm_ruin_rune_mat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x5c8aa8,
          emissive: 0x1e4058,
          emissiveIntensity: 0.55,
          roughness: 0.35,
          metalness: 0.3,
        })
    );
    const monolith = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_mono', () => new THREE.CylinderGeometry(0.22, 0.42, 2.1, 5)),
      stoneMat
    );
    monolith.position.set(-0.2, 1.05, 0.85);
    monolith.castShadow = true;

    const runeBand = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_band', () => new THREE.BoxGeometry(0.46, 0.65, 0.14)),
      runeMat
    );
    runeBand.position.set(-0.2, 1.15, 1.08);

    const mossCap = new THREE.Mesh(
      pooledGeo(pool, 'lm_ruin_cap', () => new THREE.DodecahedronGeometry(0.65, 0)),
      mossMat
    );
    mossCap.position.set(-1.3, 3.25, -0.5);
    mossCap.scale.set(1.1, 0.35, 1.0);

    group.add(p1, p2, lintel, brokenPillar, monolith, runeBand, mossCap);
  } else if (kind === 'dungeon') {
    addContactShadow(group, textures, 4.4);

    const cryptWallMat = pooledMat(
      pool,
      'lm_dng_crypt_wall',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.dungeonWallMap,
          normalMap: textures.dungeonWallNormalMap,
          normalScale: new THREE.Vector2(1.3, 1.3),
          roughnessMap: textures.dungeonWallRoughnessMap,
          color: 0x6f7a87,
          roughness: 0.9,
          metalness: 0.1,
        })
    );
    const cryptSlabMat = pooledMat(
      pool,
      'lm_dng_crypt_slab',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.dungeonFloorMap,
          normalMap: textures.dungeonFloorNormalMap,
          normalScale: new THREE.Vector2(1.25, 1.25),
          roughnessMap: textures.dungeonFloorRoughnessMap,
          color: 0x667280,
          roughness: 0.85,
          metalness: 0.14,
        })
    );
    const rootWoodMat = pooledMat(
      pool,
      'lm_dng_root_wood',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.barkMap,
          normalMap: textures.barkNormalMap,
          roughnessMap: textures.barkRoughnessMap,
          color: 0x4b382a,
          roughness: 0.92,
        })
    );
    const ironMat = pooledMat(
      pool,
      'lm_dng_iron',
      () =>
        new THREE.MeshStandardMaterial({
          normalMap: textures.dungeonMetalNormalMap,
          color: 0x2a3038,
          roughness: 0.36,
          metalness: 0.86,
        })
    );
    const runeMat = pooledMat(
      pool,
      'lm_dng_rune_mat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0ea5e9,
          emissiveIntensity: 1.9,
          roughness: 0.22,
          metalness: 0.2,
        })
    );
    const emberMat = pooledMat(
      pool,
      'lm_dng_ember_mat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xfdba74,
          emissive: 0xea580c,
          emissiveIntensity: 2.0,
          roughness: 0.5,
        })
    );

    // Sculpted cliff barrow rockwork cradling the crypt
    const backCrown = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_cliff_back', () => createFacetedBoulderGeo(2.85, 1, 7.1, true)),
      pooledMat(
        pool,
        'lm_dng_cliff_mat',
        () =>
          new THREE.MeshStandardMaterial({
            map: textures.stoneMap,
            normalMap: textures.stoneNormalMap,
            vertexColors: true,
            flatShading: true,
            roughness: 0.9,
            metalness: 0.06,
          })
      )
    );
    backCrown.position.set(0, 1.45, -1.7);
    backCrown.scale.set(1.45, 0.92, 1.05);
    backCrown.castShadow = true;
    backCrown.receiveShadow = true;

    const cliffL = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_cliff_l', () => createFacetedBoulderGeo(1.75, 1, 3.4, true)),
      backCrown.material
    );
    cliffL.position.set(-2.45, 1.05, -0.55);
    cliffL.scale.set(1.0, 1.15, 1.25);
    cliffL.rotation.set(0.1, 0.4, -0.14);
    cliffL.castShadow = true;
    cliffL.receiveShadow = true;

    const cliffR = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_cliff_r', () => createFacetedBoulderGeo(1.65, 1, 9.2, true)),
      backCrown.material
    );
    cliffR.position.set(2.45, 0.98, -0.55);
    cliffR.scale.set(1.02, 1.08, 1.22);
    cliffR.rotation.set(-0.08, -0.35, 0.16);
    cliffR.castShadow = true;
    cliffR.receiveShadow = true;

    const mossCap = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_moss_crown', () => createFacetedBoulderGeo(1.9, 1, 4.9, false)),
      mossMat
    );
    mossCap.position.set(-0.2, 2.95, -1.2);
    mossCap.scale.set(1.55, 0.34, 1.15);
    mossCap.receiveShadow = true;

    // Gnarled roots draping over the crypt roof
    const root1 = new THREE.Mesh(
      pooledGeo(
        pool,
        'lm_dng_root1',
        () =>
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(-2.6, 0.1, -0.2),
              new THREE.Vector3(-2.1, 1.9, -0.5),
              new THREE.Vector3(-1.3, 3.25, -0.15),
              new THREE.Vector3(-0.35, 3.5, 0.35),
            ]),
            14,
            0.13,
            6,
            false
          )
      ),
      rootWoodMat
    );
    root1.castShadow = true;
    const root2 = new THREE.Mesh(
      pooledGeo(
        pool,
        'lm_dng_root2',
        () =>
          new THREE.TubeGeometry(
            new THREE.CatmullRomCurve3([
              new THREE.Vector3(2.55, 0.1, -0.4),
              new THREE.Vector3(1.95, 2.1, -0.6),
              new THREE.Vector3(0.95, 3.35, -0.05),
              new THREE.Vector3(0.15, 3.48, 0.52),
            ]),
            14,
            0.11,
            6,
            false
          )
      ),
      rootWoodMat
    );
    root2.castShadow = true;

    // Carved portal jambs, plinths, and segmented voussoir stone arch
    const plinthGeo = pooledGeo(
      pool,
      'lm_dng_plinth',
      () => new THREE.BoxGeometry(1.05, 0.42, 1.55)
    );
    const jambGeo = pooledGeo(
      pool,
      'lm_dng_jamb',
      () => new THREE.CylinderGeometry(0.42, 0.48, 2.35, 8)
    );
    const impostGeo = pooledGeo(
      pool,
      'lm_dng_impost',
      () => new THREE.BoxGeometry(0.98, 0.28, 1.48)
    );
    for (const sx of [-1.42, 1.42]) {
      const pl = new THREE.Mesh(plinthGeo, cryptSlabMat);
      pl.position.set(sx, 0.21, 0.45);
      pl.castShadow = true;
      pl.receiveShadow = true;
      const jm = new THREE.Mesh(jambGeo, cryptWallMat);
      jm.position.set(sx, 1.58, 0.45);
      jm.castShadow = true;
      jm.receiveShadow = true;
      const imp = new THREE.Mesh(impostGeo, cryptSlabMat);
      imp.position.set(sx, 2.86, 0.45);
      imp.castShadow = true;
      group.add(pl, jm, imp);
    }

    const voussoirGeo = pooledGeo(
      pool,
      'lm_dng_voussoir',
      () => new THREE.BoxGeometry(0.54, 0.48, 1.42)
    );
    for (let a = 0; a < 7; a++) {
      const t = a / 6;
      const ang = (t - 0.5) * Math.PI * 0.84;
      const rArch = 1.42;
      const vx = Math.sin(ang) * rArch;
      const vy = 2.65 + Math.cos(ang) * 0.85;
      const stone = new THREE.Mesh(voussoirGeo, a === 3 ? cryptSlabMat : cryptWallMat);
      stone.position.set(vx, vy, 0.46);
      stone.rotation.z = -ang;
      if (a === 3) stone.scale.set(1.12, 1.24, 1.08);
      stone.castShadow = true;
      stone.receiveShadow = true;
      group.add(stone);
    }

    // Glowing rune keystone & cold abyss portal interior
    const keystoneCrystal = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_key_crys', () => new THREE.OctahedronGeometry(0.22, 0)),
      runeMat
    );
    keystoneCrystal.position.set(0, 3.5, 1.2);
    keystoneCrystal.scale.set(0.85, 1.35, 0.6);

    const voidBacking = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_void', () => new THREE.PlaneGeometry(2.1, 2.95)),
      pooledMat(pool, 'lm_dng_void_mat', () => new THREE.MeshBasicMaterial({ color: 0x030509 }))
    );
    voidBacking.position.set(0, 1.45, -0.08);

    const mistVeil = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_mist', () => new THREE.PlaneGeometry(1.92, 2.65)),
      pooledMat(
        pool,
        'lm_dng_mist_mat',
        () =>
          new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.16,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
      )
    );
    mistVeil.position.set(0, 1.4, 0.08);

    // Descending slate stairwell steps
    const stepGeo = pooledGeo(
      pool,
      'lm_dng_step',
      () => new THREE.BoxGeometry(2.35, 0.18, 0.56)
    );
    for (let i = 0; i < 4; i++) {
      const step = new THREE.Mesh(stepGeo, cryptSlabMat);
      step.position.set(0, 0.06 + (3 - i) * 0.03, 1.72 - i * 0.44);
      step.scale.set(1 - i * 0.04, 1, 1);
      step.receiveShadow = true;
      group.add(step);
    }

    // Twin flanking forged iron braziers
    const brazStemGeo = pooledGeo(
      pool,
      'lm_dng_braz_stem',
      () => new THREE.CylinderGeometry(0.08, 0.16, 1.15, 6)
    );
    const brazBowlGeo = pooledGeo(
      pool,
      'lm_dng_braz_bowl',
      () => new THREE.CylinderGeometry(0.32, 0.14, 0.24, 8)
    );
    const brazCoalGeo = pooledGeo(
      pool,
      'lm_dng_braz_coal',
      () => new THREE.DodecahedronGeometry(0.18, 0)
    );
    for (const bx of [-1.72, 1.72]) {
      const stem = new THREE.Mesh(brazStemGeo, ironMat);
      stem.position.set(bx, 0.58, 1.48);
      stem.castShadow = true;
      const bowl = new THREE.Mesh(brazBowlGeo, ironMat);
      bowl.position.set(bx, 1.22, 1.48);
      const coal = new THREE.Mesh(brazCoalGeo, emberMat);
      coal.position.set(bx, 1.32, 1.48);
      coal.scale.set(1.1, 0.65, 1.1);
      group.add(stem, bowl, coal);
    }

    // Tilted runic monolith beside the entrance
    const stele = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_stele', () => new THREE.CylinderGeometry(0.18, 0.34, 1.85, 5)),
      cryptWallMat
    );
    stele.position.set(2.35, 0.9, 1.1);
    stele.rotation.set(0.06, -0.3, -0.09);
    stele.castShadow = true;
    const steleRune = new THREE.Mesh(
      pooledGeo(pool, 'lm_dng_stele_rune', () => new THREE.BoxGeometry(0.1, 0.72, 0.12)),
      runeMat
    );
    steleRune.position.set(2.26, 1.0, 1.32);
    steleRune.rotation.copy(stele.rotation);

    const cryptGlow = new THREE.PointLight(0x38bdf8, 7.5, 14, 1.5);
    cryptGlow.position.set(0, 2.35, 1.45);

    group.add(
      backCrown,
      cliffL,
      cliffR,
      mossCap,
      root1,
      root2,
      keystoneCrystal,
      voidBacking,
      mistVeil,
      stele,
      steleRune,
      cryptGlow
    );
  } else {
    addContactShadow(group, textures, 3.4);

    const charWoodMat = pooledMat(
      pool,
      'lm_camp_wood',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.barkMap,
          color: 0x35241a,
          roughness: 0.92,
        })
    );
    const ironMat = pooledMat(
      pool,
      'lm_camp_iron',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x262a30,
          roughness: 0.35,
          metalness: 0.85,
        })
    );
    const clothMat = pooledMat(
      pool,
      'lm_camp_cloth',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x6b2626,
          roughness: 0.92,
          side: THREE.DoubleSide,
        })
    );

    const ash = new THREE.Mesh(
      pooledGeo(pool, 'lm_camp_ash', () => new THREE.CylinderGeometry(1.15, 1.25, 0.1, 10)),
      pooledMat(
        pool,
        'lm_camp_ash_mat',
        () => new THREE.MeshStandardMaterial({ color: 0x241d18, roughness: 0.96 })
      )
    );
    ash.position.y = 0.04;
    group.add(ash);

    const emberCore = new THREE.Mesh(
      pooledGeo(pool, 'lm_camp_ember', () => new THREE.DodecahedronGeometry(0.32, 0)),
      pooledMat(
        pool,
        'lm_camp_ember_mat',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0x4a1608,
            emissive: 0xd94b16,
            emissiveIntensity: 1.4,
            roughness: 0.8,
          })
      )
    );
    emberCore.position.y = 0.16;
    group.add(emberCore);

    const stakeGeo = pooledGeo(
      pool,
      'lm_camp_stake',
      () => new THREE.ConeGeometry(0.16, 1.85, 6)
    );
    for (let i = 0; i < 6; i++) {
      const a = -1.1 + i * 0.44;
      const r = 2.35;
      const stake = new THREE.Mesh(stakeGeo, charWoodMat);
      stake.position.set(Math.cos(a) * r, 0.82, Math.sin(a) * r);
      stake.rotation.z = -Math.cos(a) * 0.28;
      stake.rotation.x = Math.sin(a) * 0.28;
      stake.castShadow = true;
      group.add(stake);
    }

    const pole = new THREE.Mesh(
      pooledGeo(pool, 'lm_camp_pole', () => new THREE.CylinderGeometry(0.08, 0.12, 3.2, 6)),
      charWoodMat
    );
    pole.position.set(-1.3, 1.55, -1.1);
    pole.castShadow = true;
    const crossBar = new THREE.Mesh(
      pooledGeo(pool, 'lm_camp_bar', () => new THREE.CylinderGeometry(0.05, 0.05, 1.0, 5)),
      ironMat
    );
    crossBar.rotation.z = Math.PI / 2;
    crossBar.position.set(-1.3, 2.75, -1.1);
    const banner = new THREE.Mesh(
      pooledGeo(pool, 'lm_camp_banner', () => new THREE.PlaneGeometry(0.75, 1.35)),
      clothMat
    );
    banner.position.set(-1.3, 2.05, -1.04);
    banner.rotation.y = 0.25;
    group.add(pole, crossBar, banner);
  }

  return group;
}

function subtractWallCutouts(
  start: number,
  end: number,
  cutouts: [number, number][]
): [number, number][] {
  let segs: [number, number][] = [[start, end]];
  for (const [cs, ce] of cutouts) {
    const next: [number, number][] = [];
    for (const [ss, se] of segs) {
      if (ce <= ss + 0.05 || cs >= se - 0.05) {
        next.push([ss, se]);
      } else {
        if (cs > ss + 0.05) next.push([ss, cs]);
        if (ce < se - 0.05) next.push([ce, se]);
      }
    }
    segs = next;
  }
  return segs;
}

/**
 * Scales BoxGeometry UVs proportionally to world meters per tile so masonry
 * blocks and floor flagstones never stretch across varying room/corridor sizes.
 */
function createWorldScaledBoxGeo(
  w: number,
  h: number,
  d: number,
  metersPerTile = 2.6
): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    if (ny > 0.5) {
      uv.setXY(i, (x + w * 0.5) / metersPerTile, (z + d * 0.5) / metersPerTile);
    } else if (nx > 0.5) {
      uv.setXY(i, (z + d * 0.5) / metersPerTile, (y + h * 0.5) / metersPerTile);
    } else {
      uv.setXY(i, (x + w * 0.5) / metersPerTile, (y + h * 0.5) / metersPerTile);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export function createDungeonShell(
  rooms: DungeonRoomRect[],
  textures: ProceduralTextures
): { group: THREE.Group; ceilingGroup: THREE.Group } {
  const group = new THREE.Group();
  const ceilingGroup = new THREE.Group();
  group.add(ceilingGroup);

  const pool = getModelPool(textures);

  const floorMat = pooledMat(
    pool,
    'dng_shell_floor',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonFloorMap,
        normalMap: textures.dungeonFloorNormalMap,
        normalScale: new THREE.Vector2(1.35, 1.35),
        roughnessMap: textures.dungeonFloorRoughnessMap,
        color: 0x8d99a8,
        roughness: 0.9,
        metalness: 0.14,
      })
  );
  const wallMat = pooledMat(
    pool,
    'dng_shell_wall',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonWallMap,
        normalMap: textures.dungeonWallNormalMap,
        normalScale: new THREE.Vector2(1.4, 1.4),
        roughnessMap: textures.dungeonWallRoughnessMap,
        color: 0x8792a1,
        roughness: 0.94,
        metalness: 0.08,
      })
  );
  const trimMat = pooledMat(
    pool,
    'dng_shell_trim',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonFloorMap,
        normalMap: textures.dungeonFloorNormalMap,
        normalScale: new THREE.Vector2(1.0, 1.0),
        roughnessMap: textures.dungeonFloorRoughnessMap,
        color: 0x3b4452,
        roughness: 0.78,
        metalness: 0.22,
      })
  );
  const bronzeMat = pooledMat(
    pool,
    'dng_shell_bronze',
    () =>
      new THREE.MeshStandardMaterial({
        normalMap: textures.dungeonMetalNormalMap,
        color: 0x9b7438,
        roughness: 0.34,
        metalness: 0.85,
      })
  );
  const timberMat = pooledMat(
    pool,
    'dng_shell_timber',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.barkMap,
        normalMap: textures.barkNormalMap,
        roughnessMap: textures.barkRoughnessMap,
        color: 0x452f20,
        roughness: 0.9,
      })
  );
  const medallionMat = pooledMat(
    pool,
    'dng_shell_medallion',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonRuneMap,
        normalMap: textures.dungeonFloorNormalMap,
        emissiveMap: textures.dungeonRuneMap,
        emissive: new THREE.Color(0x0ea5e9),
        emissiveIntensity: 0.24,
        roughness: 0.64,
        metalness: 0.28,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
  );

  const WALL_H = 4.4;
  const WALL_T = 0.52;

  const colPlinthGeo = pooledGeo(
    pool,
    'dng_col_plinth',
    () => new THREE.BoxGeometry(0.84, 0.36, 0.84)
  );
  const colShaftGeo = pooledGeo(
    pool,
    'dng_col_shaft',
    () => new THREE.CylinderGeometry(0.31, 0.35, WALL_H - 0.72, 8)
  );
  const colRingGeo = pooledGeo(
    pool,
    'dng_col_ring',
    () => new THREE.TorusGeometry(0.34, 0.045, 6, 12)
  );
  const colCapGeo = pooledGeo(
    pool,
    'dng_col_cap',
    () => new THREE.CylinderGeometry(0.46, 0.32, 0.38, 8)
  );
  const pilasterPlinthGeo = pooledGeo(
    pool,
    'dng_pil_plinth',
    () => new THREE.BoxGeometry(0.42, 0.52, 0.42)
  );
  const pilasterShaftGeo = pooledGeo(
    pool,
    'dng_pil_shaft',
    () => new THREE.BoxGeometry(0.32, WALL_H - 0.72, 0.32)
  );
  const pilasterCapGeo = pooledGeo(
    pool,
    'dng_pil_cap',
    () => new THREE.BoxGeometry(0.44, 0.28, 0.44)
  );

  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    const minX = r.x - r.w / 2;
    const maxX = r.x + r.w / 2;
    const minZ = r.z - r.d / 2;
    const maxZ = r.z + r.d / 2;

    // World-scaled flagstone floor
    const floor = new THREE.Mesh(createWorldScaledBoxGeo(r.w, 0.28, r.d, 2.7), floorMat);
    floor.position.set(r.x, -0.14, r.z);
    floor.receiveShadow = true;
    group.add(floor);

    // Carved floor rune medallions inside chambers
    if (r.kind !== 'corridor') {
      const medR = r.kind === 'entry' ? 2.1 : r.kind === 'hall' ? 2.85 : 3.2;
      const medallion = new THREE.Mesh(new THREE.CircleGeometry(medR, 28), medallionMat);
      medallion.rotation.x = -Math.PI / 2;
      medallion.position.set(r.x, 0.008, r.z);
      medallion.receiveShadow = true;
      group.add(medallion);

      const medRing = new THREE.Mesh(
        new THREE.RingGeometry(medR - 0.08, medR + 0.12, 28),
        trimMat
      );
      medRing.rotation.x = -Math.PI / 2;
      medRing.position.set(r.x, 0.012, r.z);
      group.add(medRing);
    }

    // Raised low altar dais under the final vault treasure chest
    if (r.kind === 'vault') {
      const dais = new THREE.Mesh(createWorldScaledBoxGeo(3.4, 0.08, 2.5, 1.8), trimMat);
      dais.position.set(r.x, 0.04, r.z - 4.6);
      dais.receiveShadow = true;
      const daisTrim = new THREE.Mesh(new THREE.BoxGeometry(3.48, 0.03, 2.58), bronzeMat);
      daisTrim.position.set(r.x, 0.085, r.z - 4.6);
      group.add(dais, daisTrim);
    }

    // Vaulted ceiling + transverse stone arch ribs + timber rafters (hidden in 3rd-person)
    const ceil = new THREE.Mesh(
      createWorldScaledBoxGeo(r.w + 0.6, 0.34, r.d + 0.6, 3.0),
      trimMat
    );
    ceil.position.set(r.x, WALL_H + 0.17, r.z);
    ceilingGroup.add(ceil);

    const spanCount = Math.max(2, Math.floor(r.d / 3.4));
    for (let b = 0; b < spanCount; b++) {
      const bz = minZ + ((b + 0.5) / spanCount) * r.d;
      const beam = new THREE.Mesh(new THREE.BoxGeometry(r.w - 0.2, 0.24, 0.26), timberMat);
      beam.position.set(r.x, WALL_H - 0.12, bz);
      ceilingGroup.add(beam);

      // Transverse stone rib arch on alternating spans
      if (b % 2 === 0 || r.kind === 'corridor') {
        const archHalfW = r.w * 0.46;
        const archSegCount = 5;
        for (let s = 0; s < archSegCount; s++) {
          const t = (s + 0.5) / archSegCount - 0.5;
          const ang = t * Math.PI * 0.72;
          const ax = r.x + Math.sin(ang) * archHalfW;
          const ay = WALL_H - 0.65 + Math.cos(ang) * 0.62;
          const rib = new THREE.Mesh(
            new THREE.BoxGeometry((r.w / archSegCount) * 0.92, 0.26, 0.34),
            trimMat
          );
          rib.position.set(ax, ay, bz);
          rib.rotation.z = -ang * 0.55;
          ceilingGroup.add(rib);
        }
      }
    }

    // North & South Walls (carved where connected to adjacent rooms)
    for (const wz of [minZ, maxZ]) {
      const cutouts: [number, number][] = [];
      for (let j = 0; j < rooms.length; j++) {
        if (i === j) continue;
        const o = rooms[j];
        if (wz >= o.z - o.d / 2 - 0.15 && wz <= o.z + o.d / 2 + 0.15) {
          cutouts.push([o.x - o.w / 2 + 0.04, o.x + o.w / 2 - 0.04]);
        }
      }
      for (const [sx, ex] of subtractWallCutouts(minX, maxX, cutouts)) {
        const len = ex - sx;
        if (len < 0.15) continue;
        const cx = (sx + ex) / 2;

        const wall = new THREE.Mesh(createWorldScaledBoxGeo(len, WALL_H, WALL_T, 2.5), wallMat);
        wall.position.set(cx, WALL_H / 2, wz);
        wall.castShadow = true;
        wall.receiveShadow = true;

        const plinth = new THREE.Mesh(
          createWorldScaledBoxGeo(len, 0.5, WALL_T + 0.16, 2.2),
          trimMat
        );
        plinth.position.set(cx, 0.25, wz);
        plinth.receiveShadow = true;

        const cornice = new THREE.Mesh(
          createWorldScaledBoxGeo(len, 0.34, WALL_T + 0.18, 2.2),
          trimMat
        );
        cornice.position.set(cx, WALL_H - 0.17, wz);

        group.add(wall, plinth, cornice);

        // Wall buttresses along long masonry runs
        if (len >= 4.0) {
          const pilCount = Math.floor(len / 3.8);
          for (let p = 1; p <= pilCount; p++) {
            const px = sx + (p / (pilCount + 1)) * len;
            const offsetZ = wz < r.z ? wz + WALL_T * 0.5 + 0.06 : wz - WALL_T * 0.5 - 0.06;
            const pFoot = new THREE.Mesh(pilasterPlinthGeo, trimMat);
            pFoot.position.set(px, 0.26, offsetZ);
            const pShaft = new THREE.Mesh(pilasterShaftGeo, wallMat);
            pShaft.position.set(px, WALL_H * 0.5, offsetZ);
            pShaft.castShadow = true;
            pShaft.receiveShadow = true;
            const pCap = new THREE.Mesh(pilasterCapGeo, trimMat);
            pCap.position.set(px, WALL_H - 0.18, offsetZ);
            group.add(pFoot, pShaft, pCap);
          }
        }
      }
    }

    // West & East Walls (carved where connected to adjacent rooms)
    for (const wx of [minX, maxX]) {
      const cutouts: [number, number][] = [];
      for (let j = 0; j < rooms.length; j++) {
        if (i === j) continue;
        const o = rooms[j];
        if (wx >= o.x - o.w / 2 - 0.15 && wx <= o.x + o.w / 2 + 0.15) {
          cutouts.push([o.z - o.d / 2 + 0.04, o.z + o.d / 2 - 0.04]);
        }
      }
      for (const [sz, ez] of subtractWallCutouts(minZ, maxZ, cutouts)) {
        const len = ez - sz;
        if (len < 0.15) continue;
        const cz = (sz + ez) / 2;

        const wall = new THREE.Mesh(createWorldScaledBoxGeo(WALL_T, WALL_H, len, 2.5), wallMat);
        wall.position.set(wx, WALL_H / 2, cz);
        wall.castShadow = true;
        wall.receiveShadow = true;

        const plinth = new THREE.Mesh(
          createWorldScaledBoxGeo(WALL_T + 0.16, 0.5, len, 2.2),
          trimMat
        );
        plinth.position.set(wx, 0.25, cz);
        plinth.receiveShadow = true;

        const cornice = new THREE.Mesh(
          createWorldScaledBoxGeo(WALL_T + 0.18, 0.34, len, 2.2),
          trimMat
        );
        cornice.position.set(wx, WALL_H - 0.17, cz);

        group.add(wall, plinth, cornice);

        if (len >= 4.0) {
          const pilCount = Math.floor(len / 3.8);
          for (let p = 1; p <= pilCount; p++) {
            const pz = sz + (p / (pilCount + 1)) * len;
            const offsetX = wx < r.x ? wx + WALL_T * 0.5 + 0.06 : wx - WALL_T * 0.5 - 0.06;
            const pFoot = new THREE.Mesh(pilasterPlinthGeo, trimMat);
            pFoot.position.set(offsetX, 0.26, pz);
            const pShaft = new THREE.Mesh(pilasterShaftGeo, wallMat);
            pShaft.position.set(offsetX, WALL_H * 0.5, pz);
            pShaft.castShadow = true;
            pShaft.receiveShadow = true;
            const pCap = new THREE.Mesh(pilasterCapGeo, trimMat);
            pCap.position.set(offsetX, WALL_H - 0.18, pz);
            group.add(pFoot, pShaft, pCap);
          }
        }
      }
    }

    // Ornate octagonal stone columns in chamber corners
    if (r.kind !== 'corridor') {
      for (const [px, pz] of [
        [minX + 0.44, minZ + 0.44],
        [maxX - 0.44, minZ + 0.44],
        [minX + 0.44, maxZ - 0.44],
        [maxX - 0.44, maxZ - 0.44],
      ]) {
        const cBase = new THREE.Mesh(colPlinthGeo, trimMat);
        cBase.position.set(px, 0.18, pz);
        cBase.receiveShadow = true;

        const cShaft = new THREE.Mesh(colShaftGeo, wallMat);
        cShaft.position.set(px, WALL_H / 2, pz);
        cShaft.castShadow = true;
        cShaft.receiveShadow = true;

        const cRing = new THREE.Mesh(colRingGeo, bronzeMat);
        cRing.rotation.x = Math.PI / 2;
        cRing.position.set(px, WALL_H - 0.52, pz);

        const cCap = new THREE.Mesh(colCapGeo, trimMat);
        cCap.position.set(px, WALL_H - 0.22, pz);
        group.add(cBase, cShaft, cRing, cCap);
      }
    }
  }

  return { group, ceilingGroup };
}

export function createDungeonPropModel(
  kind: DungeonPropKind,
  textures: ProceduralTextures
): DungeonPropRig {
  const group = new THREE.Group();
  const pool = getModelPool(textures);

  const woodMat = pooledMat(
    pool,
    'dng_wood',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.barkMap,
        normalMap: textures.barkNormalMap,
        roughnessMap: textures.barkRoughnessMap,
        color: 0x6f4d32,
        roughness: 0.84,
      })
  );
  const darkWoodMat = pooledMat(
    pool,
    'dng_dark_wood',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.barkMap,
        normalMap: textures.barkNormalMap,
        color: 0x452f1e,
        roughness: 0.9,
      })
  );
  const ironMat = pooledMat(
    pool,
    'dng_iron',
    () =>
      new THREE.MeshStandardMaterial({
        normalMap: textures.dungeonMetalNormalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        color: 0x2d343e,
        roughness: 0.34,
        metalness: 0.88,
      })
  );
  const bronzeMat = pooledMat(
    pool,
    'dng_bronze',
    () =>
      new THREE.MeshStandardMaterial({
        normalMap: textures.dungeonMetalNormalMap,
        color: 0xc2933c,
        roughness: 0.3,
        metalness: 0.86,
      })
  );
  const stoneMat = pooledMat(
    pool,
    'dng_stone',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonWallMap,
        normalMap: textures.dungeonWallNormalMap,
        normalScale: new THREE.Vector2(1.25, 1.25),
        roughnessMap: textures.dungeonWallRoughnessMap,
        color: 0x76818f,
        roughness: 0.88,
        metalness: 0.1,
      })
  );
  const darkStoneMat = pooledMat(
    pool,
    'dng_dark_stone',
    () =>
      new THREE.MeshStandardMaterial({
        map: textures.dungeonFloorMap,
        normalMap: textures.dungeonFloorNormalMap,
        roughnessMap: textures.dungeonFloorRoughnessMap,
        color: 0x4b5563,
        roughness: 0.82,
        metalness: 0.16,
      })
  );

  if (kind === 'crate') {
    addContactShadow(group, textures, 1.0);
    // Slatted framed wooden crate with diagonal cross-braces & iron corner straps
    const innerCore = new THREE.Mesh(
      pooledGeo(pool, 'dng_crate_core', () => new THREE.BoxGeometry(0.88, 0.86, 0.88)),
      darkWoodMat
    );
    innerCore.position.y = 0.45;
    innerCore.castShadow = true;
    innerCore.receiveShadow = true;
    group.add(innerCore);

    const postGeo = pooledGeo(
      pool,
      'dng_crate_post',
      () => new THREE.BoxGeometry(0.12, 0.94, 0.12)
    );
    for (const [px, pz] of [
      [-0.43, -0.43],
      [0.43, -0.43],
      [-0.43, 0.43],
      [0.43, 0.43],
    ]) {
      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.set(px, 0.47, pz);
      post.castShadow = true;
      group.add(post);
    }

    const railGeo = pooledGeo(
      pool,
      'dng_crate_rail',
      () => new THREE.BoxGeometry(0.98, 0.11, 0.98)
    );
    const botRail = new THREE.Mesh(railGeo, woodMat);
    botRail.position.y = 0.08;
    const topRail = new THREE.Mesh(railGeo, woodMat);
    topRail.position.y = 0.88;
    const midBand = new THREE.Mesh(
      pooledGeo(pool, 'dng_crate_band', () => new THREE.BoxGeometry(1.01, 0.08, 1.01)),
      ironMat
    );
    midBand.position.y = 0.48;
    group.add(botRail, topRail, midBand);

    const diagGeo = pooledGeo(
      pool,
      'dng_crate_diag',
      () => new THREE.BoxGeometry(0.92, 0.09, 0.05)
    );
    for (const [dz, rotY] of [
      [0.46, 0],
      [-0.46, 0],
      [0, Math.PI / 2],
      [0, -Math.PI / 2],
    ]) {
      const diag = new THREE.Mesh(diagGeo, woodMat);
      if (rotY === 0) {
        diag.position.set(0, 0.48, dz);
      } else {
        diag.position.set(dz === 0 ? (rotY > 0 ? 0.46 : -0.46) : 0, 0.48, 0);
        diag.rotation.y = rotY;
      }
      diag.rotation.z = 0.78;
      group.add(diag);
    }

    // Companion small iron-hooped keg tucked beside the crate
    const keg = new THREE.Mesh(
      pooledGeo(pool, 'dng_crate_keg', () => new THREE.CylinderGeometry(0.2, 0.22, 0.48, 8)),
      woodMat
    );
    keg.position.set(0.64, 0.24, 0.28);
    keg.castShadow = true;
    const hoop = new THREE.Mesh(
      pooledGeo(pool, 'dng_crate_hoop', () => new THREE.TorusGeometry(0.215, 0.022, 5, 10)),
      ironMat
    );
    hoop.rotation.x = Math.PI / 2;
    hoop.position.set(0.64, 0.34, 0.28);
    group.add(keg, hoop);
    return { group };
  }

  if (kind === 'spike_trap') {
    // Sunken stone collar frame + forged iron floor grate
    const rimBarH = pooledGeo(
      pool,
      'dng_trap_rim_h',
      () => new THREE.BoxGeometry(2.04, 0.1, 0.22)
    );
    const rimBarV = pooledGeo(
      pool,
      'dng_trap_rim_v',
      () => new THREE.BoxGeometry(0.22, 0.1, 1.6)
    );
    const rimN = new THREE.Mesh(rimBarH, darkStoneMat);
    rimN.position.set(0, 0.05, -0.91);
    const rimS = new THREE.Mesh(rimBarH, darkStoneMat);
    rimS.position.set(0, 0.05, 0.91);
    const rimW = new THREE.Mesh(rimBarV, darkStoneMat);
    rimW.position.set(-0.91, 0.05, 0);
    const rimE = new THREE.Mesh(rimBarV, darkStoneMat);
    rimE.position.set(0.91, 0.05, 0);
    group.add(rimN, rimS, rimW, rimE);

    const pitFloor = new THREE.Mesh(
      pooledGeo(pool, 'dng_trap_pit', () => new THREE.BoxGeometry(1.66, 0.04, 1.66)),
      pooledMat(
        pool,
        'dng_trap_pit_mat',
        () => new THREE.MeshStandardMaterial({ color: 0x0b0e12, roughness: 0.95 })
      )
    );
    pitFloor.position.y = 0.02;
    pitFloor.receiveShadow = true;
    group.add(pitFloor);

    const grateBarGeo = pooledGeo(
      pool,
      'dng_trap_grate',
      () => new THREE.BoxGeometry(1.64, 0.035, 0.045)
    );
    for (const offset of [-0.6, -0.3, 0, 0.3, 0.6]) {
      const gx = new THREE.Mesh(grateBarGeo, ironMat);
      gx.position.set(0, 0.065, offset);
      const gz = new THREE.Mesh(grateBarGeo, ironMat);
      gz.rotation.y = Math.PI / 2;
      gz.position.set(offset, 0.065, 0);
      group.add(gx, gz);
    }

    const spikesGroup = new THREE.Group();
    spikesGroup.position.y = -0.52;
    const steelMat = pooledMat(
      pool,
      'dng_trap_steel',
      () =>
        new THREE.MeshStandardMaterial({
          normalMap: textures.dungeonMetalNormalMap,
          color: 0xcbd5e1,
          roughness: 0.22,
          metalness: 0.92,
        })
    );
    const spearGeo = pooledGeo(
      pool,
      'dng_trap_spike',
      () => new THREE.ConeGeometry(0.085, 0.72, 6)
    );
    const collarGeo = pooledGeo(
      pool,
      'dng_trap_collar',
      () => new THREE.CylinderGeometry(0.11, 0.11, 0.08, 6)
    );
    for (const sx of [-0.45, 0, 0.45]) {
      for (const sz of [-0.45, 0, 0.45]) {
        const spike = new THREE.Mesh(spearGeo, steelMat);
        spike.position.set(sx, 0.36, sz);
        spike.castShadow = true;
        const collar = new THREE.Mesh(collarGeo, ironMat);
        collar.position.set(sx, 0.08, sz);
        spikesGroup.add(spike, collar);
      }
    }
    group.add(spikesGroup);
    return { group, spikesGroup };
  }

  if (kind === 'arrow_trap') {
    // Sculpted Horned Stone Sentinel Dispenser with bronze crossbow rail
    const plinth = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_plinth', () => new THREE.BoxGeometry(0.92, 0.28, 0.92)),
      darkStoneMat
    );
    plinth.position.y = 0.14;
    plinth.receiveShadow = true;

    const pillar = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_pillar', () => new THREE.CylinderGeometry(0.36, 0.44, 1.56, 6)),
      stoneMat
    );
    pillar.position.y = 1.06;
    pillar.castShadow = true;
    pillar.receiveShadow = true;

    const crown = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_crown', () => new THREE.BoxGeometry(0.84, 0.24, 0.78)),
      darkStoneMat
    );
    crown.position.y = 1.88;
    crown.castShadow = true;

    const hornGeo = pooledGeo(
      pool,
      'dng_atrap_horn',
      () => new THREE.ConeGeometry(0.1, 0.38, 5)
    );
    for (const hx of [-0.32, 0.32]) {
      const horn = new THREE.Mesh(hornGeo, ironMat);
      horn.position.set(hx, 2.08, 0.14);
      horn.rotation.z = hx < 0 ? 0.38 : -0.38;
      horn.rotation.x = 0.25;
      group.add(horn);
    }

    const mouthFrame = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_mouth', () => new THREE.BoxGeometry(0.46, 0.38, 0.24)),
      ironMat
    );
    mouthFrame.position.set(0, 1.18, 0.33);

    const bowArm = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_bow', () => new THREE.BoxGeometry(0.74, 0.08, 0.08)),
      bronzeMat
    );
    bowArm.position.set(0, 1.18, 0.43);

    const loadedBolt = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_bolt', () => new THREE.ConeGeometry(0.04, 0.24, 5)),
      ironMat
    );
    loadedBolt.rotation.x = Math.PI / 2;
    loadedBolt.position.set(0, 1.18, 0.5);

    const slitGlow = new THREE.Mesh(
      pooledGeo(pool, 'dng_atrap_slit', () => new THREE.OctahedronGeometry(0.11, 0)),
      pooledMat(
        pool,
        'dng_atrap_slit_mat',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xf87171,
            emissive: 0xef4444,
            emissiveIntensity: 2.0,
            roughness: 0.2,
          })
      )
    );
    slitGlow.position.set(0, 1.54, 0.4);
    slitGlow.scale.set(1.2, 0.7, 0.6);

    group.add(plinth, pillar, crown, mouthFrame, bowArm, loadedBolt, slitGlow);
    return { group };
  }

  if (kind === 'door') {
    // Monumental Carved Stone Archway + Spiked Forged Iron Portcullis
    const postPlinthGeo = pooledGeo(
      pool,
      'dng_door_plinth',
      () => new THREE.BoxGeometry(0.76, 0.38, 0.86)
    );
    const postGeo = pooledGeo(
      pool,
      'dng_door_post',
      () => new THREE.CylinderGeometry(0.3, 0.34, 3.15, 8)
    );
    const capGeo = pooledGeo(
      pool,
      'dng_door_cap',
      () => new THREE.BoxGeometry(0.76, 0.28, 0.82)
    );
    for (const sx of [-1.92, 1.92]) {
      const pp = new THREE.Mesh(postPlinthGeo, darkStoneMat);
      pp.position.set(sx, 0.19, 0);
      const pst = new THREE.Mesh(postGeo, stoneMat);
      pst.position.set(sx, 1.94, 0);
      pst.castShadow = true;
      const cap = new THREE.Mesh(capGeo, darkStoneMat);
      cap.position.set(sx, 3.62, 0);
      group.add(pp, pst, cap);
    }

    const archBlockGeo = pooledGeo(
      pool,
      'dng_door_arch',
      () => new THREE.BoxGeometry(0.86, 0.48, 0.76)
    );
    for (let a = 0; a < 5; a++) {
      const t = (a / 4 - 0.5) * Math.PI * 0.65;
      const ab = new THREE.Mesh(archBlockGeo, a === 2 ? darkStoneMat : stoneMat);
      ab.position.set(Math.sin(t) * 1.9, 3.6 + Math.cos(t) * 0.55, 0);
      ab.rotation.z = -t * 0.75;
      if (a === 2) ab.scale.set(1.15, 1.25, 1.08);
      ab.castShadow = true;
      group.add(ab);
    }

    const gateGroup = new THREE.Group();
    const hBarGeo = pooledGeo(
      pool,
      'dng_door_hbar',
      () => new THREE.BoxGeometry(3.45, 0.18, 0.2)
    );
    for (const gy of [0.55, 1.85, 3.15]) {
      const hBar = new THREE.Mesh(hBarGeo, ironMat);
      hBar.position.y = gy;
      gateGroup.add(hBar);
    }

    const vBarGeo = pooledGeo(
      pool,
      'dng_door_vbar',
      () => new THREE.CylinderGeometry(0.058, 0.058, 3.25, 6)
    );
    const spearTipGeo = pooledGeo(
      pool,
      'dng_door_tip',
      () => new THREE.ConeGeometry(0.095, 0.28, 4)
    );
    for (let x = -1.44; x <= 1.45; x += 0.48) {
      const bar = new THREE.Mesh(vBarGeo, ironMat);
      bar.position.set(x, 1.82, 0);
      bar.castShadow = true;
      const tip = new THREE.Mesh(spearTipGeo, ironMat);
      tip.rotation.x = Math.PI;
      tip.position.set(x, 0.16, 0);
      gateGroup.add(bar, tip);
    }

    // Ornate Gilded Bronze Rune Lock Seal at center
    const sealRing = new THREE.Mesh(
      pooledGeo(pool, 'dng_door_seal', () => new THREE.TorusGeometry(0.32, 0.06, 6, 12)),
      bronzeMat
    );
    sealRing.position.set(0, 1.85, 0.12);
    const sealRingBack = new THREE.Mesh(
      pooledGeo(pool, 'dng_door_seal', () => new THREE.TorusGeometry(0.32, 0.06, 6, 12)),
      bronzeMat
    );
    sealRingBack.position.set(0, 1.85, -0.12);

    const lockCore = new THREE.Mesh(
      pooledGeo(pool, 'dng_door_core', () => new THREE.OctahedronGeometry(0.18, 0)),
      pooledMat(
        pool,
        'dng_door_core_mat',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xfbbf24,
            emissive: 0xd97706,
            emissiveIntensity: 1.4,
            roughness: 0.22,
            metalness: 0.6,
          })
      )
    );
    lockCore.position.set(0, 1.85, 0);
    lockCore.scale.set(1, 1.2, 1.5);
    gateGroup.add(sealRing, sealRingBack, lockCore);

    group.add(gateGroup);
    return { group, gateGroup };
  }

  if (kind === 'chest') {
    addContactShadow(group, textures, 1.55);

    const goldMat = pooledMat(
      pool,
      'dng_chest_gold',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0xfacc15,
          emissive: 0x854d0e,
          emissiveIntensity: 0.65,
          roughness: 0.22,
          metalness: 0.9,
        })
    );
    const velvetMat = pooledMat(
      pool,
      'dng_chest_velvet',
      () =>
        new THREE.MeshStandardMaterial({
          map: textures.fabricNormalMap,
          color: 0x5b1620,
          roughness: 0.92,
        })
    );
    const gemMat = pooledMat(
      pool,
      'dng_chest_gem',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 1.6,
          roughness: 0.15,
          metalness: 0.3,
        })
    );

    // Oak chest walls forming a hollow cavity so treasure glows inside when opened
    const chestBottom = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_bot', () => new THREE.BoxGeometry(1.56, 0.18, 1.0)),
      woodMat
    );
    chestBottom.position.y = 0.09;
    chestBottom.castShadow = true;
    chestBottom.receiveShadow = true;

    const wallFBGeo = pooledGeo(
      pool,
      'dng_chest_wfb',
      () => new THREE.BoxGeometry(1.56, 0.56, 0.12)
    );
    const wallF = new THREE.Mesh(wallFBGeo, woodMat);
    wallF.position.set(0, 0.45, 0.44);
    wallF.castShadow = true;
    const wallB = new THREE.Mesh(wallFBGeo, woodMat);
    wallB.position.set(0, 0.45, -0.44);
    wallB.castShadow = true;

    const wallLRGeo = pooledGeo(
      pool,
      'dng_chest_wlr',
      () => new THREE.BoxGeometry(0.12, 0.56, 0.78)
    );
    const wallL = new THREE.Mesh(wallLRGeo, woodMat);
    wallL.position.set(-0.72, 0.45, 0);
    wallL.castShadow = true;
    const wallR = new THREE.Mesh(wallLRGeo, woodMat);
    wallR.position.set(0.72, 0.45, 0);
    wallR.castShadow = true;

    // Crimson velvet liner & glittering coins/gems inside chest
    const velvet = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_liner', () => new THREE.BoxGeometry(1.3, 0.14, 0.74)),
      velvetMat
    );
    velvet.position.y = 0.25;

    const goldMound = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_mound', () => new THREE.DodecahedronGeometry(0.32, 1)),
      goldMat
    );
    goldMound.position.set(0, 0.36, 0);
    goldMound.scale.set(1.75, 0.52, 0.95);

    const relicGem = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_relic', () => new THREE.OctahedronGeometry(0.15, 0)),
      gemMat
    );
    relicGem.position.set(0.18, 0.52, 0.05);
    const relicGem2 = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_relic2', () => new THREE.OctahedronGeometry(0.11, 0)),
      gemMat
    );
    relicGem2.position.set(-0.32, 0.46, -0.06);

    // Gilded bronze corner straps & side ring handles
    const strapGeo = pooledGeo(
      pool,
      'dng_chest_strap',
      () => new THREE.BoxGeometry(0.14, 0.75, 1.06)
    );
    for (const bx of [-0.54, 0.54]) {
      const strap = new THREE.Mesh(strapGeo, bronzeMat);
      strap.position.set(bx, 0.38, 0);
      group.add(strap);
    }
    const handleGeo = pooledGeo(
      pool,
      'dng_chest_handle',
      () => new THREE.TorusGeometry(0.12, 0.025, 6, 12)
    );
    for (const hx of [-0.81, 0.81]) {
      const handle = new THREE.Mesh(handleGeo, bronzeMat);
      handle.rotation.y = Math.PI / 2;
      handle.position.set(hx, 0.44, 0);
      group.add(handle);
    }

    // Vaulted curved barrel lid hinged cleanly at the rear edge
    const lidGroup = new THREE.Group();
    lidGroup.position.set(0, 0.72, -0.5);

    const lidVault = new THREE.Mesh(
      pooledGeo(
        pool,
        'dng_chest_vault',
        () => new THREE.CylinderGeometry(0.51, 0.51, 1.56, 12, 1, false, 0, Math.PI)
      ),
      woodMat
    );
    lidVault.rotation.z = Math.PI / 2;
    lidVault.rotation.y = Math.PI / 2;
    lidVault.position.set(0, 0, 0.5);
    lidVault.scale.set(1, 1, 0.62);
    lidVault.castShadow = true;

    const lidBandGeo = pooledGeo(
      pool,
      'dng_chest_lband',
      () => new THREE.CylinderGeometry(0.535, 0.535, 0.14, 12, 1, false, 0, Math.PI)
    );
    for (const bx of [-0.54, 0.54]) {
      const lb = new THREE.Mesh(lidBandGeo, bronzeMat);
      lb.rotation.z = Math.PI / 2;
      lb.rotation.y = Math.PI / 2;
      lb.position.set(bx, 0, 0.5);
      lb.scale.set(1, 1, 0.62);
      lidGroup.add(lb);
    }

    const claspPlate = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_cplate', () => new THREE.BoxGeometry(0.24, 0.24, 0.08)),
      bronzeMat
    );
    claspPlate.position.set(0, 0.04, 1.01);
    const claspJewel = new THREE.Mesh(
      pooledGeo(pool, 'dng_chest_clasp', () => new THREE.OctahedronGeometry(0.09, 0)),
      gemMat
    );
    claspJewel.position.set(0, 0.04, 1.06);
    lidGroup.add(lidVault, claspPlate, claspJewel);

    const chestGlow = new THREE.PointLight(0xfbbf24, 6.5, 10, 1.5);
    chestGlow.position.set(0, 1.25, 0.25);

    group.add(
      chestBottom,
      wallF,
      wallB,
      wallL,
      wallR,
      velvet,
      goldMound,
      relicGem,
      relicGem2,
      lidGroup,
      chestGlow
    );
    return { group, lidGroup };
  }

  if (kind === 'torch') {
    // Ornate Wrought-Iron Wall Sconce with Brazier Basket & Layered Flame
    const wallPlate = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_plate', () => new THREE.CylinderGeometry(0.16, 0.08, 0.42, 6)),
      ironMat
    );
    wallPlate.position.set(0, 2.08, 0.04);
    wallPlate.scale.set(1.0, 1.0, 0.35);

    const arm = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_arm', () => new THREE.CylinderGeometry(0.035, 0.045, 0.42, 6)),
      ironMat
    );
    arm.position.set(0, 2.08, 0.2);
    arm.rotation.x = Math.PI / 3;

    const stick = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_st', () => new THREE.CylinderGeometry(0.048, 0.038, 0.62, 6)),
      darkWoodMat
    );
    stick.position.set(0, 2.22, 0.32);
    stick.rotation.x = 0.28;

    const basketRing = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_ring', () => new THREE.TorusGeometry(0.14, 0.024, 5, 8)),
      ironMat
    );
    basketRing.rotation.x = Math.PI / 2 - 0.25;
    basketRing.position.set(0, 2.48, 0.41);

    const coalGlow = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_coal', () => new THREE.DodecahedronGeometry(0.095, 0)),
      pooledMat(
        pool,
        'dng_torch_coal_mat',
        () =>
          new THREE.MeshStandardMaterial({
            color: 0xf97316,
            emissive: 0xea580c,
            emissiveIntensity: 2.2,
            roughness: 0.6,
          })
      )
    );
    coalGlow.position.set(0, 2.5, 0.41);

    const flameMesh = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_fl', () => new THREE.ConeGeometry(0.14, 0.38, 6)),
      pooledMat(
        pool,
        'dng_torch_fl_mat',
        () =>
          new THREE.MeshBasicMaterial({
            color: 0xffa63d,
            transparent: true,
            opacity: 0.9,
          })
      )
    );
    flameMesh.position.set(0, 2.68, 0.43);

    const innerFlame = new THREE.Mesh(
      pooledGeo(pool, 'dng_torch_ifl', () => new THREE.ConeGeometry(0.075, 0.22, 5)),
      pooledMat(pool, 'dng_torch_ifl_mat', () => new THREE.MeshBasicMaterial({ color: 0xfff3c4 }))
    );
    innerFlame.position.set(0, -0.04, 0);
    flameMesh.add(innerFlame);

    const torchLight = new THREE.PointLight(0xff8a30, 15, 18, 1.35);
    torchLight.position.set(0, 2.74, 0.56);

    group.add(wallPlate, arm, stick, basketRing, coalGlow, flameMesh, torchLight);
    return { group, flameMesh, torchLight };
  }

  // Monumental Ascension Exit Portal Archway
  addContactShadow(group, textures, 2.2);
  const archPlinthGeo = pooledGeo(
    pool,
    'dng_exit_plinth',
    () => new THREE.BoxGeometry(0.75, 0.35, 0.85)
  );
  const archPostGeo = pooledGeo(
    pool,
    'dng_exit_post',
    () => new THREE.CylinderGeometry(0.28, 0.34, 2.55, 8)
  );
  for (const sx of [-1.22, 1.22]) {
    const pl = new THREE.Mesh(archPlinthGeo, darkStoneMat);
    pl.position.set(sx, 0.17, 0.5);
    const pst = new THREE.Mesh(archPostGeo, stoneMat);
    pst.position.set(sx, 1.56, 0.5);
    pst.castShadow = true;
    group.add(pl, pst);
  }

  const exitArchGeo = pooledGeo(
    pool,
    'dng_exit_arch',
    () => new THREE.BoxGeometry(0.68, 0.44, 0.78)
  );
  for (let a = 0; a < 5; a++) {
    const t = (a / 4 - 0.5) * Math.PI * 0.72;
    const ab = new THREE.Mesh(exitArchGeo, a === 2 ? darkStoneMat : stoneMat);
    ab.position.set(Math.sin(t) * 1.25, 2.86 + Math.cos(t) * 0.56, 0.5);
    ab.rotation.z = -t * 0.8;
    ab.castShadow = true;
    group.add(ab);
  }

  const keystoneRune = new THREE.Mesh(
    pooledGeo(pool, 'dng_exit_key', () => new THREE.OctahedronGeometry(0.18, 0)),
    pooledMat(
      pool,
      'dng_exit_key_mat',
      () =>
        new THREE.MeshStandardMaterial({
          color: 0x7dd3fc,
          emissive: 0x38bdf8,
          emissiveIntensity: 2.0,
          roughness: 0.2,
        })
    )
  );
  keystoneRune.position.set(0, 3.45, 0.92);

  const stepGeo = pooledGeo(
    pool,
    'dng_exit_step',
    () => new THREE.BoxGeometry(2.05, 0.16, 0.46)
  );
  for (let i = 0; i < 4; i++) {
    const step = new THREE.Mesh(stepGeo, darkStoneMat);
    step.position.set(0, 0.08 + i * 0.16, -0.5 + i * 0.36);
    step.scale.set(1 - i * 0.05, 1, 1);
    step.receiveShadow = true;
    group.add(step);
  }

  const portalDisc = new THREE.Mesh(
    pooledGeo(pool, 'dng_exit_portal', () => new THREE.CircleGeometry(1.12, 24)),
    pooledMat(
      pool,
      'dng_exit_portal_mat',
      () =>
        new THREE.MeshBasicMaterial({
          map: textures.dungeonRuneMap,
          color: 0xbae6fd,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
    )
  );
  portalDisc.position.set(0, 1.72, 0.52);
  portalDisc.scale.set(0.86, 1.22, 1);

  const portalRim = new THREE.Mesh(
    pooledGeo(pool, 'dng_exit_rim', () => new THREE.TorusGeometry(1.06, 0.05, 6, 24)),
    bronzeMat
  );
  portalRim.position.set(0, 1.72, 0.52);
  portalRim.scale.set(0.88, 1.24, 1);

  const exitLight = new THREE.PointLight(0x7dd3fc, 12, 14, 1.4);
  exitLight.position.set(0, 2.0, 0.1);

  group.add(keystoneRune, portalDisc, portalRim, exitLight);
  return { group, portalDisc };
}
