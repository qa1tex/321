import * as THREE from 'three';
import {
  CHUNK_SIZE,
  biomeAt,
  chunkBiome,
  fbm2,
  groundHeightAt,
  pathWeightAt,
  type GraphicsQuality,
} from '../shared/gameTypes';
import type { ProceduralTextures } from './textures';
import {
  createFacetedBoulderGeo,
  createOrganicPineCanopyGeo,
  createOrganicPineTrunkGeo,
} from './models';

export interface RichEnvironment {
  group: THREE.Group;
  update: (
    elapsed: number,
    nightBlend: number,
    duskBlend?: number,
    playerX?: number,
    playerZ?: number,
    sunDir?: THREE.Vector3,
    inDungeon?: boolean,
    quality?: GraphicsQuality
  ) => void;
  dispose: () => void;
}

function makeChunkRng(cx: number, cz: number): () => number {
  let seed = (Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263) ^ 0x9e3779b9) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const bladeCount = 6;

  for (let i = 0; i < bladeCount; i++) {
    const a = (i / bladeCount) * Math.PI * 2 + (i % 2) * 0.28;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rx = -sa;
    const rz = ca;

    const baseOff = 0.045;
    const w0 = 0.052;
    const w1 = 0.032;
    const h1 = 0.23 + (i % 2) * 0.05;
    const h2 = 0.44 + (i % 3) * 0.065;
    const bend1 = 0.055;
    const bend2 = 0.19 + (i % 2) * 0.05;

    const cx0 = ca * baseOff;
    const cz0 = sa * baseOff;
    const cx1 = cx0 + ca * bend1;
    const cz1 = cz0 + sa * bend1;
    const cx2 = cx0 + ca * bend2;
    const cz2 = cz0 + sa * bend2;

    // Lower quad (2 triangles)
    const p0x = cx0 - rx * w0, p0z = cz0 - rz * w0;
    const p1x = cx0 + rx * w0, p1z = cz0 + rz * w0;
    const p2x = cx1 - rx * w1, p2z = cz1 - rz * w1;
    const p3x = cx1 + rx * w1, p3z = cz1 + rz * w1;

    const nx = ca * 0.25;
    const ny = 0.94;
    const nz = sa * 0.25;

    // Tri 1: p0, p1, p2
    positions.push(p0x, 0, p0z, p1x, 0, p1z, p2x, h1, p2z);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(0.56, 0.62, 0.44, 0.56, 0.62, 0.44, 0.84, 0.9, 0.72);

    // Tri 2: p1, p3, p2
    positions.push(p1x, 0, p1z, p3x, h1, p3z, p2x, h1, p2z);
    normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    colors.push(0.56, 0.62, 0.44, 0.84, 0.9, 0.72, 0.84, 0.9, 0.72);

    // Upper curved tip triangle: p2, p3, tip
    positions.push(p2x, h1, p2z, p3x, h1, p3z, cx2, h2, cz2);
    normals.push(nx, ny, nz, nx, ny, nz, ca * 0.45, 0.88, sa * 0.45);
    colors.push(0.84, 0.9, 0.72, 0.84, 0.9, 0.72, 1.0, 1.0, 0.88);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeBoundingSphere();
  return geo;
}

function createFernGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  for (let f = 0; f < 6; f++) {
    const fa = (f / 6) * Math.PI * 2 + 0.2;
    const ca = Math.cos(fa);
    const sa = Math.sin(fa);
    const len = 0.74;
    const wid = 0.16;
    const midY = 0.22;
    const tipY = 0.18;
    // Two-segment arching frond per leaf
    positions.push(-wid * sa, 0.03, wid * ca, wid * sa, 0.03, -wid * ca, ca * len * 0.55 - wid * 0.4 * sa, midY, sa * len * 0.55 + wid * 0.4 * ca);
    normals.push(0, 1, 0, 0, 1, 0, ca * 0.18, 0.98, sa * 0.18);
    positions.push(wid * sa, 0.03, -wid * ca, ca * len * 0.55 + wid * 0.4 * sa, midY, sa * len * 0.55 - wid * 0.4 * ca, ca * len * 0.55 - wid * 0.4 * sa, midY, sa * len * 0.55 + wid * 0.4 * ca);
    normals.push(0, 1, 0, ca * 0.18, 0.98, sa * 0.18, ca * 0.18, 0.98, sa * 0.18);
    positions.push(ca * len * 0.55 - wid * 0.4 * sa, midY, sa * len * 0.55 + wid * 0.4 * ca, ca * len * 0.55 + wid * 0.4 * sa, midY, sa * len * 0.55 - wid * 0.4 * ca, ca * len, tipY, sa * len);
    normals.push(ca * 0.18, 0.98, sa * 0.18, ca * 0.18, 0.98, sa * 0.18, ca * 0.32, 0.94, sa * 0.32);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.computeBoundingSphere();
  return geo;
}

interface TerrainChunk {
  key: string;
  cx: number;
  cz: number;
  group: THREE.Group;
  terrainGeo: THREE.BufferGeometry;
  grassInst: THREE.InstancedMesh;
  maxGrassCount: number;
  fernInst: THREE.InstancedMesh;
  maxFernCount: number;
  pineTrunks: THREE.InstancedMesh | null;
  pineCrowns: THREE.InstancedMesh | null;
  maxPineCount: number;
}

const TERRAIN_SEGS = 16;

const _defaultSunDir = new THREE.Vector3(0.58, 0.54, 0.42).normalize();
const _rayTargetColorDay = new THREE.Color(0xffe1ae);
const _rayTargetColorDusk = new THREE.Color(0xff9b54);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _rayQuat = new THREE.Quaternion();

export function createRichEnvironment(textures: ProceduralTextures): RichEnvironment {
  const group = new THREE.Group();
  const windUniform = { value: 0 };
  const sunDirUniform = { value: _defaultSunDir.clone() };
  const nightUniform = { value: 0 };
  const duskUniform = { value: 0 };

  // ---------------------------------------------------------------------------
  // 1. Physical Atmospheric Scattering Sky Dome + Volumetric FBM Clouds + Stars
  // ---------------------------------------------------------------------------
  const skyGeo = new THREE.SphereGeometry(176, 36, 22);
  const skyMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: sunDirUniform,
      uTime: windUniform,
      uNightBlend: nightUniform,
      uDuskBlend: duskUniform,
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform float uTime;
      uniform float uNightBlend;
      uniform float uDuskBlend;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.03 + vec2(17.1, 31.7);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.1, 1.0);
        float horizon = pow(1.0 - max(h, 0.0), 3.6);

        // Day Rayleigh + golden coastal horizon
        vec3 dayZenith = vec3(0.14, 0.30, 0.52);
        vec3 dayHorizon = vec3(0.60, 0.69, 0.76);
        vec3 skyDay = mix(dayZenith, dayHorizon, horizon);

        // Dusk warm cinematic twilight (Vice/RAGE sunset gradient)
        vec3 duskZenith = vec3(0.11, 0.14, 0.28);
        vec3 duskHorizon = vec3(0.92, 0.43, 0.24);
        vec3 skyDusk = mix(duskZenith, duskHorizon, pow(1.0 - max(h, 0.0), 2.4));

        // Night deep sapphire/obsidian sky
        vec3 nightZenith = vec3(0.008, 0.015, 0.036);
        vec3 nightHorizon = vec3(0.032, 0.055, 0.095);
        vec3 skyNight = mix(nightZenith, nightHorizon, horizon);

        vec3 sky = mix(skyDay, skyDusk, uDuskBlend);
        sky = mix(sky, skyNight, uNightBlend);

        // Sun Mie scattering & glowing disc
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        float sunGlow = pow(sunCos, 9.0) * 0.48 + pow(sunCos, 64.0) * 0.72;
        float sunDisc = smoothstep(0.9985, 0.9995, sunCos) * 3.4;
        vec3 sunHue = mix(vec3(1.0, 0.88, 0.66), vec3(1.0, 0.56, 0.24), uDuskBlend);
        sky += sunHue * (sunGlow + sunDisc) * (1.0 - uNightBlend);

        // Cool moonlight glow at night
        vec3 moonDir = normalize(vec3(-0.45, 0.52, -0.58));
        float moonCos = max(dot(dir, moonDir), 0.0);
        float moonDisc = smoothstep(0.9982, 0.9994, moonCos) * 1.35;
        float moonHalo = pow(moonCos, 22.0) * 0.28;
        sky += vec3(0.56, 0.72, 0.98) * (moonDisc + moonHalo) * uNightBlend;

        // Volumetric-look layered cloud deck overhead
        if (dir.y > 0.03) {
          vec2 cloudUv = dir.xz / (dir.y + 0.22);
          float c1 = fbm(cloudUv * 1.1 + vec2(uTime * 0.012, uTime * 0.005));
          float c2 = fbm(cloudUv * 2.4 - vec2(uTime * 0.018, uTime * 0.009));
          float density = smoothstep(0.46, 0.79, c1 * 0.7 + c2 * 0.35);
          float fadeHoriz = smoothstep(0.03, 0.24, dir.y);
          float sunEdge = pow(sunCos, 4.0);

          vec3 cloudLitDay = mix(vec3(0.76, 0.80, 0.86), vec3(1.0, 0.92, 0.78), sunEdge);
          vec3 cloudLitDusk = mix(vec3(0.32, 0.23, 0.28), vec3(1.0, 0.58, 0.32), sunEdge * 0.9 + 0.2);
          vec3 cloudLitNight = vec3(0.05, 0.075, 0.12);

          vec3 cloudCol = mix(cloudLitDay, cloudLitDusk, uDuskBlend);
          cloudCol = mix(cloudCol, cloudLitNight, uNightBlend);
          sky = mix(sky, cloudCol, density * fadeHoriz * 0.68);
        }

        // Crisp twinkling stars at night
        if (uNightBlend > 0.05 && dir.y > 0.05) {
          vec2 starCell = floor(dir.xz / (dir.y + 0.5) * 140.0);
          float s = hash(starCell);
          if (s > 0.991) {
            float twinkle = 0.65 + 0.35 * sin(uTime * 3.0 + s * 62.0);
            sky += vec3(0.8, 0.88, 1.0) * twinkle * uNightBlend * smoothstep(0.05, 0.35, dir.y) * 0.75;
          }
        }

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;
  skyMesh.renderOrder = -10;
  group.add(skyMesh);

  // ---------------------------------------------------------------------------
  // 2. Terrain PBR Material with World-Space Slope Blending, Wet Puddles & Micro-Detail
  // ---------------------------------------------------------------------------
  const cAsh = new THREE.Color('#42382f');
  const cDirt = new THREE.Color('#5c4b3b');
  const cGrassMoody = new THREE.Color('#3b5134');
  const cGrassDeep = new THREE.Color('#233423');
  const cMoss = new THREE.Color('#4f6338');
  const cSlateRock = new THREE.Color('#464e56');
  const cCharred = new THREE.Color('#2c2420');
  const tmp = new THREE.Color();
  const dirtTmp = new THREE.Color();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: textures.terrainMap,
    normalMap: textures.terrainNormalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: textures.terrainRoughnessMap,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.03,
  });
  terrainMat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      `varying vec3 vWorldPos;\nvarying vec3 vWorldNormal;\n` +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
         vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`
      );

    shader.fragmentShader =
      `varying vec3 vWorldPos;
       varying vec3 vWorldNormal;
       float tHash(vec2 p) {
         return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
       }
       float tNoise(vec2 p) {
         vec2 i = floor(p);
         vec2 f = fract(p);
         vec2 u = f * f * (3.0 - 2.0 * f);
         return mix(
           mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x),
           mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x),
           u.y
         );
       }
       float computePuddleMask(vec3 wp) {
         float n1 = tNoise(wp.xz * 0.14 + vec2(3.7, -8.2));
         float n2 = tNoise(wp.xz * 0.36 - vec2(1.4, 5.1));
         float lowBasin = smoothstep(0.32, -0.18, wp.y);
         float flatArea = smoothstep(0.92, 0.985, vWorldNormal.y);
         float centerClear = smoothstep(3.2, 5.8, length(wp.xz));
         return smoothstep(0.64, 0.78, n1 * 0.68 + n2 * 0.32) * lowBasin * flatArea * centerClear;
       }\n` +
      shader.fragmentShader
        .replace(
          'void main() {',
          `void main() {\n  float _cachedPuddleMask = 0.0;`
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
           float macroVar = tNoise(vWorldPos.xz * 0.09) * 0.22 - 0.10;
           float canopyDapple = sin(vWorldPos.x * 0.42 + vWorldPos.z * 0.31) * cos(vWorldPos.z * 0.47 - vWorldPos.x * 0.23);
           diffuseColor.rgb *= (1.0 + macroVar + canopyDapple * 0.08);

           // Exposed striated granite rock on steeper terrain slopes
           float slopeRock = smoothstep(0.89, 0.74, vWorldNormal.y);
           vec3 graniteTint = vec3(0.30, 0.33, 0.36) * (0.82 + tNoise(vWorldPos.xz * 0.65) * 0.36);
           diffuseColor.rgb = mix(diffuseColor.rgb, graniteTint, slopeRock * 0.78);

           // Wet soil absorption darkening around rain puddles (cached once per fragment)
           _cachedPuddleMask = computePuddleMask(vWorldPos);
           diffuseColor.rgb *= mix(1.0, 0.42, _cachedPuddleMask);`
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
           roughnessFactor = mix(roughnessFactor, 0.11, _cachedPuddleMask);`
        );
  };

  // ---------------------------------------------------------------------------
  // 3. Subsurface-Lit Instanced Foliage & Multi-Tier Pines
  // ---------------------------------------------------------------------------
  const grassGeo = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uSunDir = sunDirUniform;
    shader.uniforms.uNightBlend = nightUniform;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vViewVec;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 instWorld = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float tipFactor = clamp(position.y / 0.52, 0.0, 1.0);
         float gust = sin(uTime * 2.1 + instWorld.x * 0.32 + instWorld.z * 0.25) * 0.15
                    + cos(uTime * 3.5 + instWorld.z * 0.55) * 0.05;
         transformed.x += gust * tipFactor * tipFactor;
         transformed.z += gust * 0.55 * tipFactor * tipFactor;`
      ).replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vViewVec = normalize((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz - cameraPosition);`
      );
    shader.fragmentShader =
      `uniform vec3 uSunDir;\nuniform float uNightBlend;\nvarying vec3 vViewVec;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float sss = pow(max(dot(normalize(vViewVec), normalize(uSunDir)), 0.0), 3.0) * (1.0 - uNightBlend);
         totalEmissiveRadiance += diffuseColor.rgb * vec3(0.65, 0.52, 0.18) * sss * 0.55;`
      );
  };

  const fernGeo = createFernGeometry();
  const fernMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.74,
    side: THREE.DoubleSide,
  });
  fernMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uSunDir = sunDirUniform;
    shader.uniforms.uNightBlend = nightUniform;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vViewVec;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 fw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float tipF = clamp(length(position.xz) / 0.72, 0.0, 1.0);
         transformed.y += sin(uTime * 1.8 + fw.x * 0.35 + fw.z * 0.3) * 0.065 * tipF;
         transformed.x += cos(uTime * 1.5 + fw.z * 0.38) * 0.055 * tipF;`
      ).replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vViewVec = normalize((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz - cameraPosition);`
      );
    shader.fragmentShader =
      `uniform vec3 uSunDir;\nuniform float uNightBlend;\nvarying vec3 vViewVec;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float sss = pow(max(dot(normalize(vViewVec), normalize(uSunDir)), 0.0), 3.0) * (1.0 - uNightBlend);
         totalEmissiveRadiance += diffuseColor.rgb * vec3(0.58, 0.54, 0.2) * sss * 0.5;`
      );
  };

  const pebbleGeo = createFacetedBoulderGeo(0.18, 0, 4.2, true);
  const pebbleMat = new THREE.MeshStandardMaterial({
    map: textures.stoneMap,
    normalMap: textures.stoneNormalMap,
    normalScale: new THREE.Vector2(0.95, 0.95),
    roughnessMap: textures.stoneRoughnessMap,
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.85,
    metalness: 0.08,
  });

  const fallenLogGeo = new THREE.CylinderGeometry(0.14, 0.21, 2.35, 7);
  fallenLogGeo.rotateZ(Math.PI / 2);
  const fallenLogMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: textures.barkRoughnessMap,
    color: 0x563f2e,
    roughness: 0.94,
    metalness: 0.02,
  });

  const needleGeo = new THREE.BoxGeometry(0.22, 0.015, 0.036);
  const needleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
  });

  // Tall wind-swaying organic multi-tier background pines per chunk
  const pineTrunkGeo = createOrganicPineTrunkGeo(1.38);
  const pineTrunkMat = new THREE.MeshStandardMaterial({
    map: textures.barkMap,
    normalMap: textures.barkNormalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.barkRoughnessMap,
    color: 0x5c4637,
    roughness: 0.94,
  });

  const pineCrownGeo = createOrganicPineCanopyGeo(1.38);
  const pineCrownMat = new THREE.MeshStandardMaterial({
    map: textures.foliageMap,
    normalMap: textures.foliageNormalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    color: 0xffffff,
    vertexColors: true,
    flatShading: true,
    roughness: 0.82,
    metalness: 0.02,
  });
  pineCrownMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = windUniform;
    shader.uniforms.uSunDir = sunDirUniform;
    shader.uniforms.uNightBlend = nightUniform;
    shader.vertexShader =
      `uniform float uTime;\nvarying vec3 vViewVec;\n` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         vec4 cw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
         float hFactor = clamp((position.y - 2.0) / 6.2, 0.0, 1.0);
         float sway = sin(uTime * 1.25 + cw.x * 0.14 + cw.z * 0.12) * 0.26;
         transformed.x += sway * hFactor;
         transformed.z += sway * 0.5 * hFactor;`
      ).replace(
        '#include <project_vertex>',
        `#include <project_vertex>
         vViewVec = normalize((modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz - cameraPosition);`
      );
    shader.fragmentShader =
      `uniform vec3 uSunDir;\nuniform float uNightBlend;\nvarying vec3 vViewVec;\n` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float sss = pow(max(dot(normalize(vViewVec), normalize(uSunDir)), 0.0), 3.4) * (1.0 - uNightBlend);
         totalEmissiveRadiance += diffuseColor.rgb * vec3(0.5, 0.45, 0.18) * sss * 0.42;`
      );
  };

  // ---------------------------------------------------------------------------
  // 4. Volumetric Golden-Hour Sun Shafts
  // ---------------------------------------------------------------------------
  const rayUniform = { value: 0.12 };
  const rayColorUniform = { value: new THREE.Color(0xffe1ae) };
  const godRayGeo = new THREE.CylinderGeometry(0.9, 4.9, 32, 12, 1, true);
  const godRayMat = new THREE.ShaderMaterial({
    uniforms: {
      uOpacity: rayUniform,
      uColor: rayColorUniform,
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uOpacity;
      uniform vec3 uColor;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        float edgeFade = pow(abs(dot(normalize(vNormalView), normalize(vViewPos))), 2.1);
        float verticalFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
        float alpha = edgeFade * verticalFade * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const godRaysGroup = new THREE.Group();
  const rayOffsets = [
    [-11, 10, -9],
    [9, 10, -13],
    [15, 10, 4],
    [-14, 10, 8],
    [3, 10, 14],
  ];
  const rayMeshes: THREE.Mesh[] = [];
  _rayQuat.setFromUnitVectors(_upAxis, _defaultSunDir);
  rayOffsets.forEach(([rx, ry, rz]) => {
    const ray = new THREE.Mesh(godRayGeo, godRayMat);
    ray.position.set(rx, ry, rz);
    ray.quaternion.copy(_rayQuat);
    rayMeshes.push(ray);
    godRaysGroup.add(ray);
  });
  group.add(godRaysGroup);

  const chunks = new Map<string, TerrainChunk>();
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  let currentQuality: GraphicsQuality = 'high';
  const missingChunks: Array<{ cx: number; cz: number; dist: number }> = [];

  const applyChunkQuality = (ch: TerrainChunk, q: GraphicsQuality) => {
    const grassScale = q === 'low' ? 0.25 : q === 'medium' ? 0.6 : 1.0;
    const fernScale = q === 'low' ? 0.25 : q === 'medium' ? 0.6 : 1.0;
    const pineScale = q === 'low' ? 0.55 : q === 'medium' ? 0.85 : 1.0;

    ch.grassInst.count = Math.floor(ch.maxGrassCount * grassScale);
    ch.grassInst.visible = ch.grassInst.count > 0;

    ch.fernInst.count = Math.floor(ch.maxFernCount * fernScale);
    ch.fernInst.visible = ch.fernInst.count > 0;

    if (ch.pineTrunks && ch.pineCrowns) {
      const pc = Math.floor(ch.maxPineCount * pineScale);
      ch.pineTrunks.count = pc;
      ch.pineCrowns.count = pc;
      ch.pineTrunks.visible = pc > 0;
      ch.pineCrowns.visible = pc > 0;
    }
  };

  const buildChunk = (cx: number, cz: number): TerrainChunk => {
    const key = `${cx},${cz}`;
    const chunkGroup = new THREE.Group();
    const originX = cx * CHUNK_SIZE;
    const originZ = cz * CHUNK_SIZE;
    const rng = makeChunkRng(cx, cz);
    const biome = chunkBiome(cx, cz);

    // 1. Seamless Chunk Terrain Tile (World-space UVs + analytical normals across edges)
    const terrainGeo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, TERRAIN_SEGS, TERRAIN_SEGS);
    terrainGeo.rotateX(-Math.PI / 2);

    const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
    const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
    const uvAttr = terrainGeo.attributes.uv as THREE.BufferAttribute;
    const colors = new Float32Array(posAttr.count * 3);
    const eps = 0.35;

    for (let i = 0; i < posAttr.count; i++) {
      const wx = originX + posAttr.getX(i);
      const wz = originZ + posAttr.getZ(i);
      const wy = groundHeightAt(wx, wz);
      posAttr.setXYZ(i, wx, wy, wz);
      uvAttr.setXY(i, wx / 10, wz / 10);

      // Analytical normal across chunk seams
      const hL = groundHeightAt(wx - eps, wz);
      const hR = groundHeightAt(wx + eps, wz);
      const hD = groundHeightAt(wx, wz - eps);
      const hU = groundHeightAt(wx, wz + eps);
      const nx = hL - hR;
      const ny = 2 * eps;
      const nz = hD - hU;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      normAttr.setXYZ(i, nx * invLen, ny * invLen, nz * invLen);

      const b = biomeAt(wx, wz);
      const n = fbm2(wx * 0.08 + 10, wz * 0.08 + 10);
      const patch = fbm2(wx * 0.21 - 4, wz * 0.21 + 7);

      tmp.copy(cGrassDeep).lerp(cGrassMoody, n);
      if (patch > 0.54) {
        tmp.lerp(cMoss, (patch - 0.54) * 1.4);
      }

      if (b === 'rocky_highland') {
        tmp.lerp(cSlateRock, 0.45 + n * 0.35);
      } else if (b === 'hostile_camp') {
        tmp.lerp(cCharred, 0.35);
      }

      const pathW = pathWeightAt(wx, wz);
      if (pathW > 0.02) {
        const dist = Math.hypot(wx, wz);
        dirtTmp.copy(cDirt).lerp(cAsh, Math.max(0, 1 - dist / 5.0));
        tmp.lerp(dirtTmp, Math.min(1, pathW * 0.92));
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    terrainGeo.computeBoundingSphere();

    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    chunkGroup.add(terrainMesh);

    const half = CHUNK_SIZE * 0.48;

    // 2. Per-Chunk Wind-Swaying Grass Tufts (no shadow casting/receiving for performance)
    const maxGrass = biome === 'rocky_highland' ? 32 : biome === 'clearing' ? 84 : 64;
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, maxGrass);
    grassInst.castShadow = false;
    grassInst.receiveShadow = false;
    let gCount = 0;
    for (let i = 0; i < maxGrass * 2 && gCount < maxGrass; i++) {
      const wx = originX + (rng() - 0.5) * 2 * half;
      const wz = originZ + (rng() - 0.5) * 2 * half;
      if (Math.hypot(wx, wz) < 3.6 || pathWeightAt(wx, wz) > 0.36) continue;
      dummy.position.set(wx, groundHeightAt(wx, wz), wz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      const s = 0.72 + rng() * 0.7;
      dummy.scale.set(s, s * (0.85 + rng() * 0.48), s);
      dummy.updateMatrix();
      grassInst.setMatrixAt(gCount, dummy.matrix);
      tint.setHSL(0.28 + (rng() - 0.5) * 0.05, 0.3 + rng() * 0.14, 0.24 + rng() * 0.11);
      grassInst.setColorAt(gCount, tint);
      gCount++;
    }
    grassInst.count = gCount;
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    chunkGroup.add(grassInst);

    // 3. Per-Chunk Forest Ferns
    const maxFerns = biome === 'rocky_highland' ? 6 : 16;
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, maxFerns);
    fernInst.castShadow = false;
    fernInst.receiveShadow = false;
    let fCount = 0;
    for (let i = 0; i < maxFerns * 2 && fCount < maxFerns; i++) {
      const wx = originX + (rng() - 0.5) * 2 * half;
      const wz = originZ + (rng() - 0.5) * 2 * half;
      if (Math.hypot(wx, wz) < 5.5 || pathWeightAt(wx, wz) > 0.25) continue;
      dummy.position.set(wx, groundHeightAt(wx, wz), wz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.setScalar(0.75 + rng() * 0.75);
      dummy.updateMatrix();
      fernInst.setMatrixAt(fCount, dummy.matrix);
      tint.setHSL(0.3 + (rng() - 0.5) * 0.04, 0.32, 0.22 + rng() * 0.1);
      fernInst.setColorAt(fCount, tint);
      fCount++;
    }
    fernInst.count = fCount;
    fernInst.instanceMatrix.needsUpdate = true;
    if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
    fernInst.computeBoundingSphere();
    chunkGroup.add(fernInst);

    // 4. Per-Chunk Pebbles & Slate Stones
    const maxPebbles = biome === 'rocky_highland' || biome === 'meadow_ruins' ? 18 : 9;
    const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, maxPebbles);
    pebbleInst.castShadow = false;
    pebbleInst.receiveShadow = false;
    for (let i = 0; i < maxPebbles; i++) {
      const wx = originX + (rng() - 0.5) * 2 * half;
      const wz = originZ + (rng() - 0.5) * 2 * half;
      dummy.position.set(wx, groundHeightAt(wx, wz) + 0.03, wz);
      dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
      dummy.scale.set(0.7 + rng() * 0.95, 0.45 + rng() * 0.4, 0.7 + rng() * 0.95);
      dummy.updateMatrix();
      pebbleInst.setMatrixAt(i, dummy.matrix);
      const shade = 0.58 + rng() * 0.3;
      tint.setRGB(shade, shade, shade * 1.03);
      pebbleInst.setColorAt(i, tint);
    }
    pebbleInst.instanceMatrix.needsUpdate = true;
    if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
    pebbleInst.computeBoundingSphere();
    chunkGroup.add(pebbleInst);

    // 5. Fallen Pine Needles
    const maxNeedles = biome === 'pine_forest' ? 22 : 10;
    const needleInst = new THREE.InstancedMesh(needleGeo, needleMat, maxNeedles);
    needleInst.castShadow = false;
    needleInst.receiveShadow = false;
    for (let i = 0; i < maxNeedles; i++) {
      const wx = originX + (rng() - 0.5) * 2 * half;
      const wz = originZ + (rng() - 0.5) * 2 * half;
      dummy.position.set(wx, groundHeightAt(wx, wz) + 0.015, wz);
      dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      dummy.scale.set(0.7 + rng() * 1.1, 1, 0.8 + rng() * 0.8);
      dummy.updateMatrix();
      needleInst.setMatrixAt(i, dummy.matrix);
      tint.setHSL(0.07 + (rng() - 0.5) * 0.02, 0.38, 0.2 + rng() * 0.08);
      needleInst.setColorAt(i, tint);
    }
    needleInst.instanceMatrix.needsUpdate = true;
    if (needleInst.instanceColor) needleInst.instanceColor.needsUpdate = true;
    needleInst.computeBoundingSphere();
    chunkGroup.add(needleInst);

    // 6. Fallen Weathered Timber Logs
    const maxLogs = biome === 'pine_forest' || biome === 'clearing' || biome === 'meadow_ruins' ? 3 : 1;
    const logInst = new THREE.InstancedMesh(fallenLogGeo, fallenLogMat, maxLogs);
    logInst.castShadow = false;
    logInst.receiveShadow = true;
    let lCount = 0;
    for (let i = 0; i < maxLogs * 2 && lCount < maxLogs; i++) {
      const wx = originX + (rng() - 0.5) * 2 * half;
      const wz = originZ + (rng() - 0.5) * 2 * half;
      if (Math.hypot(wx, wz) < 8.5 || pathWeightAt(wx, wz) > 0.3) continue;
      dummy.position.set(wx, groundHeightAt(wx, wz) + 0.11, wz);
      dummy.rotation.set((rng() - 0.5) * 0.08, rng() * Math.PI * 2, (rng() - 0.5) * 0.06);
      const ls = 0.78 + rng() * 0.48;
      dummy.scale.set(ls, ls * 0.88, ls * 0.92);
      dummy.updateMatrix();
      logInst.setMatrixAt(lCount, dummy.matrix);
      const bShade = 0.82 + rng() * 0.28;
      tint.setRGB(bShade, bShade * 0.96, bShade * 0.92);
      logInst.setColorAt(lCount, tint);
      lCount++;
    }
    if (lCount > 0) {
      logInst.count = lCount;
      logInst.instanceMatrix.needsUpdate = true;
      if (logInst.instanceColor) logInst.instanceColor.needsUpdate = true;
      logInst.computeBoundingSphere();
      chunkGroup.add(logInst);
    } else {
      logInst.dispose();
    }

    // 7. Tall Atmospheric Organic Multi-Tier Background Pines
    const maxPines =
      biome === 'pine_forest' ? 14 : biome === 'clearing' ? 3 : biome === 'rocky_highland' ? 4 : 6;
    let pineTrunks: THREE.InstancedMesh | null = null;
    let pineCrowns: THREE.InstancedMesh | null = null;
    let pCount = 0;
    if (maxPines > 0) {
      const trunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, maxPines);
      const crowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, maxPines);
      trunks.castShadow = false;
      trunks.receiveShadow = false;
      crowns.castShadow = false;
      crowns.receiveShadow = false;
      for (let i = 0; i < maxPines * 3 && pCount < maxPines; i++) {
        const wx = originX + (rng() - 0.5) * 2 * half;
        const wz = originZ + (rng() - 0.5) * 2 * half;
        if (Math.hypot(wx, wz) < 15.5 || pathWeightAt(wx, wz) > 0.25) continue;
        if (
          (biome === 'meadow_ruins' || biome === 'hostile_camp') &&
          Math.hypot(wx - originX, wz - originZ) < 6.5
        ) {
          continue;
        }
        dummy.position.set(wx, groundHeightAt(wx, wz), wz);
        dummy.rotation.set(0, rng() * Math.PI * 2, 0);
        const s = 0.88 + rng() * 0.58;
        dummy.scale.set(s * (0.94 + rng() * 0.12), s * (0.92 + rng() * 0.16), s * (0.94 + rng() * 0.12));
        dummy.updateMatrix();
        trunks.setMatrixAt(pCount, dummy.matrix);
        crowns.setMatrixAt(pCount, dummy.matrix);
        // Varied forest green, spruce, and mossy-pine hues multiplied cleanly with canopy vertex colors
        tint.setHSL(0.32 + (rng() - 0.5) * 0.08, 0.28 + rng() * 0.18, 0.56 + rng() * 0.26);
        crowns.setColorAt(pCount, tint);
        pCount++;
      }
      if (pCount > 0) {
        trunks.count = pCount;
        crowns.count = pCount;
        trunks.instanceMatrix.needsUpdate = true;
        crowns.instanceMatrix.needsUpdate = true;
        if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
        trunks.computeBoundingSphere();
        crowns.computeBoundingSphere();
        chunkGroup.add(trunks, crowns);
        pineTrunks = trunks;
        pineCrowns = crowns;
      } else {
        trunks.dispose();
        crowns.dispose();
      }
    }

    const chunk: TerrainChunk = {
      key,
      cx,
      cz,
      group: chunkGroup,
      terrainGeo,
      grassInst,
      maxGrassCount: gCount,
      fernInst,
      maxFernCount: fCount,
      pineTrunks,
      pineCrowns,
      maxPineCount: pCount,
    };
    applyChunkQuality(chunk, currentQuality);
    group.add(chunkGroup);
    return chunk;
  };

  const destroyChunk = (chunk: TerrainChunk) => {
    group.remove(chunk.group);
    chunk.terrainGeo.dispose();
    chunk.group.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        (obj as THREE.InstancedMesh).dispose();
      }
    });
  };

  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const c = buildChunk(dx, dz);
      chunks.set(c.key, c);
    }
  }

  return {
    group,
    update: (
      elapsed: number,
      nightBlend: number,
      duskBlend = 0,
      playerX = 0,
      playerZ = 0,
      sunDir = _defaultSunDir,
      inDungeon = false,
      quality: GraphicsQuality = 'high'
    ) => {
      if (quality !== currentQuality) {
        currentQuality = quality;
        for (const ch of chunks.values()) {
          applyChunkQuality(ch, quality);
        }
      }

      windUniform.value = elapsed;
      nightUniform.value = nightBlend;
      duskUniform.value = duskBlend;
      sunDirUniform.value.copy(sunDir).normalize();

      skyMesh.visible = !inDungeon;
      skyMesh.position.set(playerX, 0, playerZ);

      const showRays = !inDungeon && quality !== 'low';
      godRaysGroup.visible = showRays;
      if (showRays) {
        const rayStrength = quality === 'medium' ? 0.65 : 1.0;
        rayUniform.value = Math.max(
          0,
          (1 - nightBlend) *
            (0.11 + duskBlend * 0.05 + Math.sin(elapsed * 0.4) * 0.015) *
            rayStrength
        );
        rayColorUniform.value.copy(_rayTargetColorDay).lerp(_rayTargetColorDusk, duskBlend);
        _rayQuat.setFromUnitVectors(_upAxis, sunDirUniform.value);
        for (let i = 0; i < rayMeshes.length; i++) {
          rayMeshes[i].quaternion.copy(_rayQuat);
        }
      }

      const pcx = Math.round(playerX / CHUNK_SIZE);
      const pcz = Math.round(playerZ / CHUNK_SIZE);
      if (showRays) {
        godRaysGroup.position.set(pcx * CHUNK_SIZE, 0, pcz * CHUNK_SIZE);
      }

      const loadRadius = quality === 'low' ? 1 : 2;
      const unloadRadius = quality === 'low' ? 2 : 3;

      for (const [key, ch] of chunks.entries()) {
        if (Math.max(Math.abs(ch.cx - pcx), Math.abs(ch.cz - pcz)) > unloadRadius) {
          destroyChunk(ch);
          chunks.delete(key);
        }
      }

      missingChunks.length = 0;
      for (let dx = -loadRadius; dx <= loadRadius; dx++) {
        for (let dz = -loadRadius; dz <= loadRadius; dz++) {
          const cx = pcx + dx;
          const cz = pcz + dz;
          const key = `${cx},${cz}`;
          if (!chunks.has(key)) {
            missingChunks.push({ cx, cz, dist: dx * dx + dz * dz });
          }
        }
      }
      if (missingChunks.length > 0) {
        missingChunks.sort((a, b) => a.dist - b.dist);
        const budget = Math.min(missingChunks.length, chunks.size <= 9 ? 16 : 2);
        for (let i = 0; i < budget; i++) {
          const m = missingChunks[i];
          const ch = buildChunk(m.cx, m.cz);
          chunks.set(ch.key, ch);
        }
      }
    },
    dispose: () => {
      for (const ch of chunks.values()) {
        destroyChunk(ch);
      }
      chunks.clear();
      skyGeo.dispose();
      skyMat.dispose();
      terrainMat.dispose();
      grassGeo.dispose();
      grassMat.dispose();
      fernGeo.dispose();
      fernMat.dispose();
      pebbleGeo.dispose();
      pebbleMat.dispose();
      fallenLogGeo.dispose();
      fallenLogMat.dispose();
      needleGeo.dispose();
      needleMat.dispose();
      pineTrunkGeo.dispose();
      pineTrunkMat.dispose();
      pineCrownGeo.dispose();
      pineCrownMat.dispose();
      godRayGeo.dispose();
      godRayMat.dispose();
    },
  };
}
