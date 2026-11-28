import * as THREE from 'three';
import { groundHeightAt, type GraphicsQuality } from '../shared/gameTypes';
import type { ProceduralTextures } from './textures';

interface SparkItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  r: number;
  g: number;
  b: number;
}

interface SmokeItem {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  ry: number;
  age: number;
  life: number;
}

interface ChipItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  angX: number;
  angY: number;
  baseScale: number;
  age: number;
  life: number;
  colorHex: number;
}

interface FootprintItem {
  active: boolean;
  x: number;
  y: number;
  z: number;
  rotY: number;
  age: number;
  life: number;
}

interface FlamePtItem {
  x: number;
  y: number;
  z: number;
  vy: number;
  swirlR: number;
  swirlSpeed: number;
  phase: number;
  age: number;
  life: number;
}

const MAX_MOTES = 96;
const MAX_FOG = 46;
const MAX_SPARKS = 56;
const MAX_SMOKE = 24;
const MAX_FLAME_PTS = 28;
const MAX_CHIPS = 84;
const MAX_FOOTPRINTS = 44;

const _dummy = new THREE.Object3D();
const _color = new THREE.Color();

function wrapCoord(v: number, center: number, span: number): number {
  const half = span * 0.5;
  let rel = (v - center) % span;
  if (rel > half) rel -= span;
  if (rel < -half) rel += span;
  return center + rel;
}

export class ParticleSystem {
  public readonly group = new THREE.Group();

  // Ambient fireflies / dust motes (streamed around player)
  private motesGeo: THREE.BufferGeometry;
  private motesPts: THREE.Points;
  private motesMat: THREE.PointsMaterial;
  private motesOffset: Float32Array;
  private motesPhase: Float32Array;

  // Low-lying atmospheric mist wisps (streamed around player)
  private fogGeo: THREE.BufferGeometry;
  private fogPts: THREE.Points;
  private fogMat: THREE.PointsMaterial;
  private fogOffset: Float32Array;
  private fogPhase: Float32Array;

  // Instanced Bonfire floating embers
  private sparkGeo: THREE.BufferGeometry;
  private sparkMat: THREE.MeshBasicMaterial;
  private sparkInst: THREE.InstancedMesh;
  private sparks: SparkItem[] = [];
  private sparkTimer = 0;

  // Instanced Bonfire rising smoke
  private smokeGeo: THREE.BufferGeometry;
  private smokeMat: THREE.MeshLambertMaterial;
  private smokeInst: THREE.InstancedMesh;
  private smokePuffs: SmokeItem[] = [];

  // Instanced Bonfire animated rising flame tongues
  private flameGeo: THREE.BufferGeometry;
  private flameMat: THREE.MeshBasicMaterial;
  private flameInst: THREE.InstancedMesh;
  private flamePts: FlamePtItem[] = [];

  // Instanced Impact chips (wood chips, stone shards, combat sparks)
  private chipGeo: THREE.BufferGeometry;
  private chipMat: THREE.MeshLambertMaterial;
  private chipInst: THREE.InstancedMesh;
  private chips: ChipItem[] = [];
  private chipCursor = 0;

  // Instanced Boot footprints
  private fpGeo: THREE.BufferGeometry;
  private fpMat: THREE.MeshBasicMaterial;
  private fpInst: THREE.InstancedMesh;
  private footprints: FootprintItem[] = [];
  private fpCursor = 0;

  constructor(textures: ProceduralTextures) {
    // 1. Floating Fireflies / Dust Motes (wrapping around player)
    const motePos = new Float32Array(MAX_MOTES * 3);
    this.motesOffset = new Float32Array(MAX_MOTES * 3);
    this.motesPhase = new Float32Array(MAX_MOTES);

    for (let i = 0; i < MAX_MOTES; i++) {
      const ox = (Math.random() - 0.5) * 38;
      const oy = 0.7 + Math.random() * 3.0;
      const oz = (Math.random() - 0.5) * 38;
      this.motesOffset[i * 3] = ox;
      this.motesOffset[i * 3 + 1] = oy;
      this.motesOffset[i * 3 + 2] = oz;
      motePos[i * 3] = ox;
      motePos[i * 3 + 1] = oy;
      motePos[i * 3 + 2] = oz;
      this.motesPhase[i] = Math.random() * Math.PI * 2;
    }

    this.motesGeo = new THREE.BufferGeometry();
    this.motesGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    this.motesMat = new THREE.PointsMaterial({
      map: textures.softParticleMap,
      color: 0xd7e89e,
      size: 0.28,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.motesPts = new THREE.Points(this.motesGeo, this.motesMat);
    this.motesPts.frustumCulled = false;
    this.group.add(this.motesPts);

    // 2. Subtle Drifting Forest Mist Particles
    const fogPos = new Float32Array(MAX_FOG * 3);
    this.fogOffset = new Float32Array(MAX_FOG * 3);
    this.fogPhase = new Float32Array(MAX_FOG);
    for (let i = 0; i < MAX_FOG; i++) {
      const ox = (Math.random() - 0.5) * 44;
      const oy = 0.7 + Math.random() * 2.2;
      const oz = (Math.random() - 0.5) * 44;
      this.fogOffset[i * 3] = ox;
      this.fogOffset[i * 3 + 1] = oy;
      this.fogOffset[i * 3 + 2] = oz;
      fogPos[i * 3] = ox;
      fogPos[i * 3 + 1] = oy;
      fogPos[i * 3 + 2] = oz;
      this.fogPhase[i] = Math.random() * Math.PI * 2;
    }
    this.fogGeo = new THREE.BufferGeometry();
    this.fogGeo.setAttribute('position', new THREE.BufferAttribute(fogPos, 3));
    this.fogMat = new THREE.PointsMaterial({
      map: textures.softParticleMap,
      color: 0x8ea4b0,
      size: 4.8,
      transparent: true,
      opacity: 0.11,
      depthWrite: false,
    });
    this.fogPts = new THREE.Points(this.fogGeo, this.fogMat);
    this.fogPts.frustumCulled = false;
    this.group.add(this.fogPts);

    // 3. Instanced Bonfire Floating Embers Pool (1 draw call)
    this.sparkGeo = new THREE.OctahedronGeometry(0.052, 0);
    this.sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(this.sparkGeo, this.sparkMat, MAX_SPARKS);
    this.sparkInst.frustumCulled = false;
    this.sparkInst.castShadow = false;
    this.sparkInst.receiveShadow = false;
    this.sparkInst.count = 0;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const r = i % 3 === 0 ? 1.9 : i % 2 === 0 ? 1.7 : 1.4;
      const g = i % 3 === 0 ? 1.25 : i % 2 === 0 ? 0.72 : 0.36;
      const b = i % 3 === 0 ? 0.35 : i % 2 === 0 ? 0.14 : 0.06;
      _color.setRGB(r, g, b);
      this.sparkInst.setColorAt(i, _color);
      this.sparks.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        r,
        g,
        b,
      });
    }
    this.group.add(this.sparkInst);

    // 4. Instanced Bonfire Smoke Puffs Pool (1 draw call)
    this.smokeGeo = new THREE.DodecahedronGeometry(0.36, 0);
    this.smokeMat = new THREE.MeshLambertMaterial({
      color: 0x767f8a,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    this.smokeInst = new THREE.InstancedMesh(this.smokeGeo, this.smokeMat, MAX_SMOKE);
    this.smokeInst.frustumCulled = false;
    this.smokeInst.castShadow = false;
    this.smokeInst.receiveShadow = false;
    for (let i = 0; i < MAX_SMOKE; i++) {
      const t = i / MAX_SMOKE;
      this.smokePuffs.push({
        x: (Math.random() - 0.5) * 0.45,
        y: 1.6 + t * 5.6,
        z: (Math.random() - 0.5) * 0.45,
        vx: 0.28 + Math.random() * 0.16,
        vy: 1.15 + Math.random() * 0.4,
        vz: -0.15 + (Math.random() - 0.5) * 0.2,
        ry: Math.random() * Math.PI * 2,
        age: t * 4.0,
        life: 4.0,
      });
    }
    this.group.add(this.smokeInst);

    // 4b. Instanced Bonfire Rising Flame Tongues Pool (1 draw call)
    this.flameGeo = new THREE.ConeGeometry(0.11, 0.28, 5);
    this.flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.flameInst = new THREE.InstancedMesh(this.flameGeo, this.flameMat, MAX_FLAME_PTS);
    this.flameInst.frustumCulled = false;
    this.flameInst.castShadow = false;
    this.flameInst.receiveShadow = false;
    for (let i = 0; i < MAX_FLAME_PTS; i++) {
      const life = 0.52 + Math.random() * 0.42;
      _color.setRGB(1.6, 0.85, 0.22);
      this.flameInst.setColorAt(i, _color);
      this.flamePts.push({
        x: (Math.random() - 0.5) * 0.42,
        y: 0.35 + (i / MAX_FLAME_PTS) * 1.15,
        z: (Math.random() - 0.5) * 0.42,
        vy: 1.45 + Math.random() * 0.9,
        swirlR: 0.08 + Math.random() * 0.18,
        swirlSpeed: (Math.random() < 0.5 ? -1 : 1) * (3.2 + Math.random() * 2.5),
        phase: Math.random() * Math.PI * 2,
        age: (i / MAX_FLAME_PTS) * life,
        life,
      });
    }
    this.group.add(this.flameInst);

    // 5. Instanced Impact Burst Chips Pool (1 draw call)
    this.chipGeo = new THREE.BoxGeometry(0.11, 0.05, 0.17);
    this.chipMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
    });
    this.chipInst = new THREE.InstancedMesh(this.chipGeo, this.chipMat, MAX_CHIPS);
    this.chipInst.frustumCulled = false;
    this.chipInst.castShadow = false;
    this.chipInst.receiveShadow = false;
    this.chipInst.count = 0;
    _color.setHex(0xc28a52);
    for (let i = 0; i < MAX_CHIPS; i++) {
      this.chipInst.setColorAt(i, _color);
      this.chips.push({
        active: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        angX: 0,
        angY: 0,
        baseScale: 1,
        age: 0,
        life: 0.7,
        colorHex: 0xc28a52,
      });
    }
    this.group.add(this.chipInst);

    // 6. Instanced Footprints Pool (1 draw call)
    this.fpGeo = new THREE.PlaneGeometry(0.32, 0.46);
    this.fpGeo.rotateX(-Math.PI / 2);
    this.fpMat = new THREE.MeshBasicMaterial({
      map: textures.footprintMap,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.fpInst = new THREE.InstancedMesh(this.fpGeo, this.fpMat, MAX_FOOTPRINTS);
    this.fpInst.frustumCulled = false;
    this.fpInst.castShadow = false;
    this.fpInst.receiveShadow = false;
    this.fpInst.count = 0;
    for (let i = 0; i < MAX_FOOTPRINTS; i++) {
      this.footprints.push({ active: false, x: 0, y: 0, z: 0, rotY: 0, age: 0, life: 4.2 });
    }
    this.group.add(this.fpInst);
  }

  public spawnBurst(x: number, y: number, z: number, colorHex: number, count = 10) {
    for (let i = 0; i < count; i++) {
      const c = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % MAX_CHIPS;
      c.active = true;
      c.x = x + (Math.random() - 0.5) * 0.4;
      c.y = y + Math.random() * 0.5;
      c.z = z + (Math.random() - 0.5) * 0.4;
      const a = Math.random() * Math.PI * 2;
      const spd = 2.2 + Math.random() * 3.8;
      c.vx = Math.cos(a) * spd;
      c.vy = 2.6 + Math.random() * 3.4;
      c.vz = Math.sin(a) * spd;
      c.rx = (Math.random() - 0.5) * 14;
      c.ry = (Math.random() - 0.5) * 14;
      c.angX = 0;
      c.angY = 0;
      c.baseScale = 0.8 + Math.random() * 0.6;
      c.age = 0;
      c.life = 0.55 + Math.random() * 0.35;
      c.colorHex = colorHex;
    }
  }

  public spawnSunlightDissolve(x: number, y: number, z: number) {
    for (let i = 0; i < 4; i++) {
      const c = this.chips[this.chipCursor];
      this.chipCursor = (this.chipCursor + 1) % MAX_CHIPS;
      c.active = true;
      c.x = x + (Math.random() - 0.5) * 0.8;
      c.y = y + 0.3 + Math.random() * 0.65;
      c.z = z + (Math.random() - 0.5) * 0.8;
      const a = Math.random() * Math.PI * 2;
      c.vx = Math.cos(a) * (0.6 + Math.random() * 1.1);
      c.vy = 2.4 + Math.random() * 2.2;
      c.vz = Math.sin(a) * (0.6 + Math.random() * 1.1);
      c.rx = (Math.random() - 0.5) * 10;
      c.ry = (Math.random() - 0.5) * 10;
      c.angX = 0;
      c.angY = 0;
      c.baseScale = 0.55 + Math.random() * 0.55;
      c.age = 0;
      c.life = 0.48 + Math.random() * 0.35;
      c.colorHex = i % 2 === 0 ? 0xffb347 : 0xff5e28;
    }
  }

  public spawnFootprint(
    x: number,
    z: number,
    rotY: number,
    isLeft: boolean,
    inDungeon = false
  ) {
    const fp = this.footprints[this.fpCursor];
    this.fpCursor = (this.fpCursor + 1) % MAX_FOOTPRINTS;

    const sideOffset = isLeft ? -0.15 : 0.15;
    const fx = x + Math.cos(rotY) * sideOffset;
    const fz = z - Math.sin(rotY) * sideOffset;
    const fy = (inDungeon ? 0 : groundHeightAt(fx, fz)) + 0.035;

    fp.active = true;
    fp.x = fx;
    fp.y = fy;
    fp.z = fz;
    fp.rotY = rotY;
    fp.age = 0;
    fp.life = 4.2;
  }

  public update(
    delta: number,
    elapsed: number,
    nightBlend: number,
    fuelRatio: number,
    playerX = 0,
    playerZ = 0,
    inDungeon = false,
    quality: GraphicsQuality = 'high'
  ) {
    const moteBudget = quality === 'low' ? 32 : quality === 'medium' ? 64 : MAX_MOTES;
    const fogBudget = quality === 'low' ? 0 : quality === 'medium' ? 28 : MAX_FOG;
    const sparkBudget = quality === 'low' ? 24 : quality === 'medium' ? 36 : MAX_SPARKS;
    const smokeBudget = quality === 'low' ? 10 : quality === 'medium' ? 16 : MAX_SMOKE;

    // 1. Update Fireflies / Dust Motes wrapping around player
    this.motesGeo.setDrawRange(0, moteBudget);
    const pos = this.motesGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < moteBudget; i++) {
      const ph = this.motesPhase[i];
      const wx = wrapCoord(this.motesOffset[i * 3] + Math.sin(elapsed * 0.45 + ph) * 1.4, playerX, 38);
      const wz = wrapCoord(this.motesOffset[i * 3 + 2] + Math.cos(elapsed * 0.4 + ph) * 1.4, playerZ, 38);
      const baseH = inDungeon ? 0 : groundHeightAt(wx, wz);
      const wy = baseH + this.motesOffset[i * 3 + 1] + Math.sin(elapsed * 1.4 + ph) * 0.35;
      pos.setXYZ(i, wx, wy, wz);
    }
    pos.needsUpdate = true;

    this.motesMat.color.setHex(inDungeon ? 0x67b8d6 : nightBlend > 0.45 ? 0xd2f578 : 0xffe49e);
    this.motesMat.size = inDungeon ? 0.18 : THREE.MathUtils.lerp(0.24, 0.44, nightBlend);
    this.motesMat.opacity =
      (inDungeon ? 0.25 : THREE.MathUtils.lerp(0.34, 0.78, nightBlend)) *
      (0.85 + Math.sin(elapsed * 3.0) * 0.15);

    // 2. Update Drifting Forest Mist Wisps wrapping around player
    this.fogPts.visible = fogBudget > 0;
    if (fogBudget > 0) {
      this.fogGeo.setDrawRange(0, fogBudget);
      const fPos = this.fogGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < fogBudget; i++) {
        const ph = this.fogPhase[i];
        const wx = wrapCoord(this.fogOffset[i * 3] + elapsed * 0.55 + Math.sin(ph) * 2, playerX, 44);
        const wz = wrapCoord(this.fogOffset[i * 3 + 2] + elapsed * 0.25 + Math.cos(ph) * 2, playerZ, 44);
        const baseH = inDungeon ? 0 : groundHeightAt(wx, wz);
        const wy = baseH + this.fogOffset[i * 3 + 1];
        fPos.setXYZ(i, wx, wy, wz);
      }
      fPos.needsUpdate = true;
      this.fogMat.color.setHex(inDungeon ? 0x16202b : nightBlend > 0.5 ? 0x1e2c3b : 0x7f939e);
      this.fogMat.opacity = inDungeon ? 0.08 : THREE.MathUtils.lerp(0.09, 0.14, nightBlend);
    }

    // Distance-cull bonfire sparks & smoke when in dungeon or far from camp (0, 0)
    const nearHearth = !inDungeon && playerX * playerX + playerZ * playerZ <= 48 * 48;

    // 3. Spawn & update Instanced Bonfire Floating Embers
    this.sparkInst.visible = nearHearth;
    if (nearHearth) {
      this.sparkTimer += delta;
      const sparkInterval = Math.max(0.035, 0.11 - fuelRatio * 0.06);
      if (this.sparkTimer >= sparkInterval) {
        this.sparkTimer = 0;
        for (let i = 0; i < sparkBudget; i++) {
          const sp = this.sparks[i];
          if (!sp.active) {
            sp.active = true;
            sp.age = 0;
            sp.life = 1.15 + Math.random() * 1.1;
            sp.x = (Math.random() - 0.5) * 1.1;
            sp.y = 0.55 + Math.random() * 0.45;
            sp.z = (Math.random() - 0.5) * 1.1;
            sp.vx = (Math.random() - 0.5) * 1.0 + 0.25;
            sp.vy = 2.0 + Math.random() * 2.1 * fuelRatio;
            sp.vz = (Math.random() - 0.5) * 1.0;
            break;
          }
        }
      }

      let activeSparkCount = 0;
      for (let i = 0; i < sparkBudget; i++) {
        const sp = this.sparks[i];
        if (!sp.active) continue;
        sp.age += delta;
        if (sp.age >= sp.life) {
          sp.active = false;
          continue;
        }
        sp.vx += Math.sin(elapsed * 6 + sp.y * 2) * 1.05 * delta;
        sp.x += sp.vx * delta;
        sp.y += sp.vy * delta;
        sp.z += sp.vz * delta;
        const t = 1 - sp.age / sp.life;
        _dummy.position.set(sp.x, sp.y, sp.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.setScalar(0.65 + t * 0.65);
        _dummy.updateMatrix();
        this.sparkInst.setMatrixAt(activeSparkCount, _dummy.matrix);
        _color.setRGB(sp.r * t, sp.g * t, sp.b * t);
        this.sparkInst.setColorAt(activeSparkCount, _color);
        activeSparkCount++;
      }
      this.sparkInst.count = activeSparkCount;
      if (activeSparkCount > 0) {
        this.sparkInst.instanceMatrix.needsUpdate = true;
        if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
      }
    }

    // 4. Update Instanced Bonfire Smoke Puffs
    this.smokeInst.visible = nearHearth;
    if (nearHearth) {
      this.smokeMat.opacity = 0.16 * Math.max(0.25, fuelRatio);
      for (let i = 0; i < smokeBudget; i++) {
        const sm = this.smokePuffs[i];
        sm.age += delta;
        if (sm.age >= sm.life) {
          sm.age = 0;
          sm.x = (Math.random() - 0.5) * 0.45;
          sm.y = 1.55;
          sm.z = (Math.random() - 0.5) * 0.45;
          sm.vx = 0.35 + Math.random() * 0.22;
          sm.vy = 1.2 + Math.random() * 0.35;
          sm.vz = -0.15 + (Math.random() - 0.5) * 0.25;
        }
        const p = sm.age / sm.life;
        sm.x += sm.vx * delta;
        sm.y += sm.vy * delta;
        sm.z += sm.vz * delta;
        sm.ry += delta * 0.6;
        const scale = (0.55 + p * 1.85) * Math.sin(p * Math.PI);
        _dummy.position.set(sm.x, sm.y, sm.z);
        _dummy.rotation.set(0, sm.ry, 0);
        _dummy.scale.setScalar(Math.max(0.02, scale));
        _dummy.updateMatrix();
        this.smokeInst.setMatrixAt(i, _dummy.matrix);
      }
      this.smokeInst.count = smokeBudget;
      this.smokeInst.instanceMatrix.needsUpdate = true;
    }

    // 4b. Update Instanced Bonfire Flame Tongue Particles
    const flameBudget = quality === 'low' ? 12 : quality === 'medium' ? 20 : MAX_FLAME_PTS;
    this.flameInst.visible = nearHearth && fuelRatio > 0.05;
    if (this.flameInst.visible) {
      for (let i = 0; i < flameBudget; i++) {
        const fl = this.flamePts[i];
        fl.age += delta;
        if (fl.age >= fl.life) {
          fl.age = 0;
          fl.x = (Math.random() - 0.5) * 0.44;
          fl.y = 0.36 + Math.random() * 0.14;
          fl.z = (Math.random() - 0.5) * 0.44;
          fl.vy = (1.45 + Math.random() * 0.95) * (0.65 + fuelRatio * 0.55);
          fl.phase = Math.random() * Math.PI * 2;
        }
        const p = fl.age / fl.life;
        const swirl = fl.phase + fl.age * fl.swirlSpeed;
        const px = fl.x * (1 - p * 0.7) + Math.cos(swirl) * fl.swirlR * p;
        const py = fl.y + fl.vy * fl.age;
        const pz = fl.z * (1 - p * 0.7) + Math.sin(swirl) * fl.swirlR * p;
        const s = Math.max(0.05, Math.sin(p * Math.PI) * (0.7 + fuelRatio * 0.55));
        _dummy.position.set(px, py, pz);
        _dummy.rotation.set(Math.sin(swirl) * 0.25, swirl, Math.cos(swirl) * 0.25);
        _dummy.scale.set(s * 0.85, s * 1.35, s * 0.85);
        _dummy.updateMatrix();
        this.flameInst.setMatrixAt(i, _dummy.matrix);
        // Shift hot gold-orange core to deep ember red near tip
        _color.setRGB(1.65 * (1 - p * 0.4), (1.15 - p * 0.85) * (1 - p * 0.2), 0.28 * (1 - p));
        this.flameInst.setColorAt(i, _color);
      }
      this.flameInst.count = flameBudget;
      this.flameInst.instanceMatrix.needsUpdate = true;
      if (this.flameInst.instanceColor) this.flameInst.instanceColor.needsUpdate = true;
    }

    // 5. Update Instanced Impact Burst Chips
    let activeChipCount = 0;
    for (let i = 0; i < MAX_CHIPS; i++) {
      const c = this.chips[i];
      if (!c.active) continue;
      c.age += delta;
      if (c.age >= c.life) {
        c.active = false;
        continue;
      }
      c.vy -= 15 * delta;
      c.x += c.vx * delta;
      c.y += c.vy * delta;
      c.z += c.vz * delta;
      const gy = (inDungeon ? 0 : groundHeightAt(c.x, c.z)) + 0.04;
      if (c.y < gy) {
        c.y = gy;
        c.vy = Math.abs(c.vy) * 0.32;
        c.vx *= 0.6;
        c.vz *= 0.6;
      }
      c.angX += c.rx * delta;
      c.angY += c.ry * delta;
      const shrink = 1 - Math.pow(c.age / c.life, 2);
      _dummy.position.set(c.x, c.y, c.z);
      _dummy.rotation.set(c.angX, c.angY, 0);
      _dummy.scale.setScalar(Math.max(0.05, shrink * c.baseScale));
      _dummy.updateMatrix();
      this.chipInst.setMatrixAt(activeChipCount, _dummy.matrix);
      _color.setHex(c.colorHex);
      this.chipInst.setColorAt(activeChipCount, _color);
      activeChipCount++;
    }
    this.chipInst.count = activeChipCount;
    this.chipInst.visible = activeChipCount > 0;
    if (activeChipCount > 0) {
      this.chipInst.instanceMatrix.needsUpdate = true;
      if (this.chipInst.instanceColor) this.chipInst.instanceColor.needsUpdate = true;
    }

    // 6. Update Instanced Footprints (skipped on Low)
    const showFootprints = quality !== 'low';
    if (!showFootprints) {
      this.fpInst.visible = false;
      this.fpInst.count = 0;
    } else {
      let activeFpCount = 0;
      for (let i = 0; i < MAX_FOOTPRINTS; i++) {
        const fp = this.footprints[i];
        if (!fp.active) continue;
        fp.age += delta;
        if (fp.age >= fp.life) {
          fp.active = false;
          continue;
        }
        const fade = 1 - fp.age / fp.life;
        _dummy.position.set(fp.x, fp.y, fp.z);
        _dummy.rotation.set(0, fp.rotY, 0);
        _dummy.scale.setScalar(0.65 + fade * 0.35);
        _dummy.updateMatrix();
        this.fpInst.setMatrixAt(activeFpCount, _dummy.matrix);
        activeFpCount++;
      }
      this.fpInst.count = activeFpCount;
      this.fpInst.visible = activeFpCount > 0;
      if (activeFpCount > 0) {
        this.fpInst.instanceMatrix.needsUpdate = true;
      }
    }
  }

  public dispose() {
    this.motesGeo.dispose();
    this.motesMat.dispose();
    this.fogGeo.dispose();
    this.fogMat.dispose();
    this.sparkGeo.dispose();
    this.sparkMat.dispose();
    this.sparkInst.dispose();
    this.smokeGeo.dispose();
    this.smokeMat.dispose();
    this.smokeInst.dispose();
    this.flameGeo.dispose();
    this.flameMat.dispose();
    this.flameInst.dispose();
    this.chipGeo.dispose();
    this.chipMat.dispose();
    this.chipInst.dispose();
    this.fpGeo.dispose();
    this.fpMat.dispose();
    this.fpInst.dispose();
  }
}
