import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import {
  PLAYER_COLORS,
  groundHeightAt,
  isDuskPhase,
  stepPlayerMovement,
  type CameraPreset,
  type GameEvent,
  type GameSnapshot,
  type GraphicsQuality,
  type StructureKind,
  type ToolMode,
} from '../shared/gameTypes';
import { soundEngine } from './audio';
import { createRichEnvironment } from './environment';
import {
  createDungeonPropModel,
  createDungeonShell,
  createEnemyModel,
  createFirstPersonViewModel,
  createHearthModel,
  createInstancedResourcePool,
  createLandmarkModel,
  createPlayerModel,
  createStructureModel,
  disposeModelPool,
  type DungeonPropRig,
  type EnemyRig,
  type FirstPersonViewModelRig,
  type PlayerRig,
} from './models';
import { ParticleSystem } from './particles';
import { createProceduralTextures } from './textures';

interface SurvivalSceneProps {
  snapshotRef: React.MutableRefObject<GameSnapshot | null>;
  eventsQueueRef: React.MutableRefObject<GameEvent[]>;
  localPlayerId: string;
  activeTool: ToolMode;
  cameraPreset: CameraPreset;
  graphicsQuality: GraphicsQuality;
  inGame: boolean;
  inventoryOpen: boolean;
  onInput: (input: {
    moveX: number;
    moveZ: number;
    rotY: number;
    sprint: boolean;
    tool: ToolMode;
    seq?: number;
  }) => void;
  onAction: (aimX: number, aimZ: number, mode?: 'axe' | 'bow') => void;
  onBuild: (kind: StructureKind, x: number, z: number, rotY: number) => void;
  onPing: (x: number, z: number) => void;
  onStoke: () => void;
  onEat: () => void;
  onSelectSlot: (slot: number) => void;
  onUseSlot: (slot?: number) => void;
  onPointerLockChange: (locked: boolean) => void;
}

// Pre-allocated module-scope helpers for zero GC in render loop
const _vec3 = new THREE.Vector3();
const _camForward = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _camTarget = new THREE.Vector3();
const _camLookAt = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _mouseNdc = new THREE.Vector2(0, 0);
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _planeNormal = new THREE.Vector3(0, 1, 0);
const _hitPoint = new THREE.Vector3();
const _daySky = new THREE.Color(0x6b8294);
const _duskSky = new THREE.Color(0x8a4e38);
const _nightSky = new THREE.Color(0x060b14);
const _dungeonBg = new THREE.Color(0x05070c);
const _daySun = new THREE.Color(0xffdfb4);
const _duskSun = new THREE.Color(0xff8442);
const _moonLight = new THREE.Color(0x7094cc);
const _tmpColor = new THREE.Color();
const _sunDir = new THREE.Vector3(0.58, 0.54, 0.42).normalize();
const _resDummy = new THREE.Object3D();

const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uNightBlend: { value: 0 },
    uDuskBlend: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uNightBlend;
    uniform float uDuskBlend;
    varying vec2 vUv;

    float randGrain(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime * 11.7) * 43758.5453);
    }

    void main() {
      vec2 delta = vUv - 0.5;
      float r2 = dot(delta, delta);

      // Subtle 35mm lens edge chromatic dispersion (center stays razor sharp)
      vec2 caShift = delta * r2 * 0.0022;
      float r = texture2D(tDiffuse, vUv + caShift).r;
      vec4 center = texture2D(tDiffuse, vUv);
      float b = texture2D(tDiffuse, vUv - caShift).b;
      vec3 col = max(vec3(r, center.g, b), vec3(0.0));

      // Gentle vibrance boost preserving skin & foliage balance
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(luma), col, 1.13);

      // RAGE/GTA-style split-tone: cool slate shadows + warm golden highlights
      float shadowWeight = 1.0 - smoothstep(0.0, 0.38, luma);
      float highWeight = smoothstep(0.25, 1.15, luma);
      vec3 coolShadow = mix(vec3(0.012, 0.022, 0.038), vec3(0.008, 0.016, 0.034), uNightBlend);
      vec3 warmHighlight = mix(vec3(1.04, 1.01, 0.96), vec3(1.10, 0.98, 0.88), uDuskBlend);
      warmHighlight = mix(warmHighlight, vec3(0.95, 0.99, 1.05), uNightBlend);
      col += coolShadow * shadowWeight * 0.45;
      col *= mix(vec3(1.0), warmHighlight, highWeight * 0.65);

      // Filmic subtle contrast + micro grain + soft natural vignette
      float vignette = smoothstep(0.88, 0.24, length(delta));
      col *= mix(0.62, 1.0, vignette);
      float grain = (randGrain(vUv * 512.0) - 0.5) * 0.014;
      col = max(col + grain * (0.35 + 0.65 * shadowWeight), vec3(0.0));

      gl_FragColor = vec4(col, center.a);
    }
  `,
};

function createOutdoorEnvironmentTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();

  const skySphere = new THREE.Mesh(
    new THREE.SphereGeometry(20, 24, 14),
    new THREE.MeshBasicMaterial({ color: 0x4b749f, side: THREE.BackSide })
  );
  const horizonBand = new THREE.Mesh(
    new THREE.CylinderGeometry(18, 18, 8, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xe6b888, side: THREE.BackSide })
  );
  horizonBand.position.y = -1;
  const groundDisc = new THREE.Mesh(
    new THREE.CircleGeometry(19, 24),
    new THREE.MeshBasicMaterial({ color: 0x262f21, side: THREE.DoubleSide })
  );
  groundDisc.rotation.x = -Math.PI / 2;
  groundDisc.position.y = -5;
  const sunBounce = new THREE.Mesh(
    new THREE.SphereGeometry(3.2, 12, 12),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(4.2, 3.3, 2.2) })
  );
  sunBounce.position.set(11, 8, 8);

  envScene.add(skySphere, horizonBand, groundDisc, sunBounce);
  const tex = pmrem.fromScene(envScene, 0.04).texture;

  envScene.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      const m = o as THREE.Mesh;
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
  });
  pmrem.dispose();
  return tex;
}

interface FloatingPopup {
  id: number;
  x: number;
  y: number;
  z: number;
  text: string;
  color: string;
  bornAt: number;
}

export const SurvivalScene: React.FC<SurvivalSceneProps> = ({
  snapshotRef,
  eventsQueueRef,
  localPlayerId,
  activeTool,
  cameraPreset,
  graphicsQuality,
  inGame,
  inventoryOpen,
  onInput,
  onAction,
  onBuild,
  onPing,
  onStoke,
  onEat,
  onSelectSlot,
  onUseSlot,
  onPointerLockChange,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const labelsLayerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({
    localPlayerId,
    activeTool,
    cameraPreset,
    graphicsQuality,
    inGame,
    inventoryOpen,
    onInput,
    onAction,
    onBuild,
    onPing,
    onStoke,
    onEat,
    onSelectSlot,
    onUseSlot,
    onPointerLockChange,
  });
  propsRef.current = {
    localPlayerId,
    activeTool,
    cameraPreset,
    graphicsQuality,
    inGame,
    inventoryOpen,
    onInput,
    onAction,
    onBuild,
    onPing,
    onStoke,
    onEat,
    onSelectSlot,
    onUseSlot,
    onPointerLockChange,
  };

  useEffect(() => {
    if (inventoryOpen && document.pointerLockElement) {
      document.exitPointerLock?.();
    }
  }, [inventoryOpen]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // 1. Software WebGL detection
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    // 2. Scene, Camera & Custom Golden-Hour Outdoor IBL Environment
    const scene = new THREE.Scene();
    scene.background = _daySky.clone();
    scene.fog = new THREE.FogExp2(_daySky.getHex(), 0.017);

    const envTex = createOutdoorEnvironmentTexture(renderer);
    scene.environment = envTex;
    scene.environmentIntensity = 0.92;

    const camera = new THREE.PerspectiveCamera(
      66,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.08,
      140
    );
    camera.rotation.order = 'YXZ';
    camera.position.set(0, 6.5, 11.5);
    _camLookAt.set(0, 1.1, 0);
    camera.lookAt(_camLookAt);
    scene.add(camera);

    // 3. Optimized Outdoor Lighting Rig (1024px Soft Shadows with Tight Frustum around Player)
    const hemiLight = new THREE.HemisphereLight(0x8cb3d6, 0x2c3624, 0.62);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffdfb4, 1.55);
    sunLight.position.set(24, 20, 14);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.radius = 2.2;
    sunLight.shadow.camera.near = 3;
    sunLight.shadow.camera.far = 72;
    sunLight.shadow.camera.left = -17;
    sunLight.shadow.camera.right = 17;
    sunLight.shadow.camera.top = 17;
    sunLight.shadow.camera.bottom = -17;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);

    const rimLight = new THREE.DirectionalLight(0x6c8db8, 0.34);
    rimLight.position.set(-20, 16, -24);
    scene.add(rimLight);

    const playerEmberLight = new THREE.PointLight(0xd98a4a, 0, 8.5, 1.7);
    scene.add(playerEmberLight);

    // GPU-only Cinematic Post-Processing (toggled cleanly by GraphicsQuality)
    let composer: EffectComposer | null = null;
    let bloomPass: UnrealBloomPass | null = null;
    let gradePass: ShaderPass | null = null;
    if (!isSoftwareGl) {
      const initW = container.clientWidth || window.innerWidth;
      const initH = container.clientHeight || window.innerHeight;
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.floor(initW * 0.5)), Math.max(1, Math.floor(initH * 0.5))),
        0.34,
        0.62,
        0.8
      );
      composer.addPass(bloomPass);
      gradePass = new ShaderPass(CinematicGradeShader);
      composer.addPass(gradePass);
      composer.addPass(new OutputPass());
    }

    // 4. Procedural Textures, Rich Environment, Hearth, ParticleSystem, Instanced Resources
    const textures = createProceduralTextures(renderer.capabilities.getMaxAnisotropy());
    const richEnv = createRichEnvironment(textures);
    scene.add(richEnv.group);

    const instancedResources = createInstancedResourcePool(textures);
    scene.add(instancedResources.group);

    const hearthRig = createHearthModel(textures);
    hearthRig.group.position.set(0, groundHeightAt(0, 0), 0);
    scene.add(hearthRig.group);

    const particles = new ParticleSystem(textures);
    scene.add(particles.group);

    // Build preview ghosts (pre-indexed tuple array avoids Object.entries GC in tick)
    const buildGhosts: Record<StructureKind, THREE.Group> = {
      wall: createStructureModel('wall', textures, true),
      tower: createStructureModel('tower', textures, true),
      tent: createStructureModel('tent', textures, true),
    };
    const ghostEntries: Array<[StructureKind, THREE.Group]> = [
      ['wall', buildGhosts.wall],
      ['tower', buildGhosts.tower],
      ['tent', buildGhosts.tent],
    ];
    for (let i = 0; i < ghostEntries.length; i++) {
      ghostEntries[i][1].visible = false;
      scene.add(ghostEntries[i][1]);
    }

    // Dynamic entity pools, Dungeon interior container & First-person viewmodel
    let fpViewModel: FirstPersonViewModelRig | null = null;
    let fpViewModelSlot = -1;
    let activeDungeonId: string | null = null;
    const dungeonGroup = new THREE.Group();
    dungeonGroup.visible = false;
    scene.add(dungeonGroup);
    let dungeonShellCeiling: THREE.Group | null = null;
    const dungeonPropRigs = new Map<string, DungeonPropRig>();

    const playerRigs = new Map<string, PlayerRig>();
    const playerNameEls = new Map<
      string,
      { el: HTMLDivElement; text: string; border: string; visible: boolean; lastTransform: string }
    >();
    const resWobbleMap = new Map<string, { wobble: number; dx: number; dz: number }>();
    const structureMeshes = new Map<string, THREE.Group>();
    const landmarkMeshes = new Map<string, THREE.Group>();
    const enemyRigs = new Map<string, EnemyRig>();
    const projectileMeshes = new Map<string, THREE.Mesh>();
    const pingMeshes = new Map<string, THREE.Group>();
    const popups: FloatingPopup[] = [];
    const popupEls = new Map<
      number,
      { el: HTMLDivElement; lastTransform: string; lastOpacity: string }
    >();

    // Pre-allocated sets & shared projectile resources to avoid GC churn
    const activeStructIds = new Set<string>();
    const activeLandmarkIds = new Set<string>();
    const activePlayerIds = new Set<string>();
    const activeEnemyIds = new Set<string>();
    const activeProjIds = new Set<string>();
    const activePingIds = new Set<string>();

    let appliedQuality: GraphicsQuality | null = null;
    const applyGraphicsQuality = (q: GraphicsQuality) => {
      appliedQuality = q;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const dprCap = isSoftwareGl ? 1 : q === 'low' ? 1 : q === 'medium' ? 1.25 : 1.5;
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, dprCap));
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (bloomPass) {
        bloomPass.enabled = q === 'high';
        bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
      const shadowsOn = !isSoftwareGl && q !== 'low';
      renderer.shadowMap.enabled = shadowsOn;
      renderer.shadowMap.needsUpdate = shadowsOn;
      sunLight.castShadow = shadowsOn;
      instancedResources.setTreeNearShadows(shadowsOn);
      camera.far = q === 'low' ? 85 : q === 'medium' ? 125 : 165;
      camera.updateProjectionMatrix();
    };
    applyGraphicsQuality(propsRef.current.graphicsQuality);
    const orbGeo = new THREE.SphereGeometry(0.18, 8, 8);
    const arrowGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.78, 6);
    arrowGeo.rotateX(Math.PI / 2);
    const projMats = new Map<number, THREE.MeshBasicMaterial>();
    const getProjMat = (hex: number) => {
      let m = projMats.get(hex);
      if (!m) {
        m = new THREE.MeshBasicMaterial({ color: hex });
        projMats.set(hex, m);
      }
      return m;
    };

    let popupIdSeq = 1;
    let lastWaveNotified = '';
    let cameraShake = 0;

    // Client-side prediction & lag-compensation state
    let prevSnapObj: GameSnapshot | null = null;
    let lastSnapReceivedAt = performance.now();
    let predInitialized = false;
    let predX = 0;
    let predZ = 0;
    let predVx = 0;
    let predVz = 0;
    let predDungeonId: string | null = null;
    let inputSeq = 0;
    let lastAckProcessed = 0;
    const predHistory: { seq: number; x: number; z: number }[] = [];
    let lastSentMoveX = 0;
    let lastSentMoveZ = 0;
    let lastSentRotY = 0;
    let lastSentSprint = false;
    let lastSentTool: ToolMode = 'axe';
    let localSwingAt = 0;

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // 5. Input & First-Person Look State
    const keys: Record<string, boolean> = {};
    const aimWorld = { x: 0, z: 4 };
    let isPointerInside = false;
    let isPointerLocked = false;
    let fpInitialized = false;
    let fpYaw = 0;
    let fpPitch = -0.14;
    let swayYaw = 0;
    let swayPitch = 0;
    let fpStepPhase = 0;
    let dragLookActive = false;
    let dragButton = -1;
    let dragStartX = 0;
    let dragStartY = 0;
    let dragLastX = 0;
    let dragLastY = 0;
    let dragDistance = 0;

    const getFirstPersonVectors = () => {
      const fwdX = -Math.sin(fpYaw);
      const fwdZ = -Math.cos(fpYaw);
      const rightX = Math.cos(fpYaw);
      const rightZ = -Math.sin(fpYaw);
      const rotY = Math.atan2(fwdX, fwdZ);
      return { fwdX, fwdZ, rightX, rightZ, rotY };
    };

    const updateAimFromCenterRay = () => {
      const snap = snapshotRef.current;
      const me = snap?.players.find((p) => p.id === propsRef.current.localPlayerId);
      const { fwdX, fwdZ } = getFirstPersonVectors();
      if (!me) {
        aimWorld.x = fwdX * 4.5;
        aimWorld.z = fwdZ * 4.5;
        return;
      }

      const refX = predInitialized ? predX : me.x;
      const refZ = predInitialized ? predZ : me.z;
      const baseY = activeDungeonId ? 0 : groundHeightAt(refX, refZ);
      _groundPlane.set(_planeNormal, -baseY);
      _mouseNdc.set(0, 0);
      _raycaster.setFromCamera(_mouseNdc, camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _hitPoint)) {
        const dx = _hitPoint.x - refX;
        const dz = _hitPoint.z - refZ;
        const d = Math.hypot(dx, dz);
        if (d >= 1.8 && d <= 7.8) {
          aimWorld.x = _hitPoint.x;
          aimWorld.z = _hitPoint.z;
          return;
        }
      }
      const fallbackDist = fpPitch < -0.55 ? 2.8 : 4.6;
      aimWorld.x = refX + fwdX * fallbackDist;
      aimWorld.z = refZ + fwdZ * fallbackDist;
    };

    const updateAimFromMouse = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _mouseNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      _mouseNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      _groundPlane.set(_planeNormal, 0);
      _raycaster.setFromCamera(_mouseNdc, camera);
      if (_raycaster.ray.intersectPlane(_groundPlane, _hitPoint)) {
        aimWorld.x = _hitPoint.x;
        aimWorld.z = _hitPoint.z;
      }
    };

    const getLocalAimDir = () => {
      if (propsRef.current.cameraPreset === 'firstperson') {
        const { fwdX, fwdZ, rotY } = getFirstPersonVectors();
        return { dx: fwdX, dz: fwdZ, rotY };
      }
      const snap = snapshotRef.current;
      const me = snap?.players.find((p) => p.id === propsRef.current.localPlayerId);
      if (!me) return { dx: 0, dz: 1, rotY: 0 };
      const refX = predInitialized ? predX : me.x;
      const refZ = predInitialized ? predZ : me.z;
      const dx = aimWorld.x - refX;
      const dz = aimWorld.z - refZ;
      const rotY = Math.hypot(dx, dz) > 0.15 ? Math.atan2(dx, dz) : me.rotY;
      return { dx, dz, rotY };
    };

    const triggerPrimaryAction = () => {
      const snap = snapshotRef.current;
      const me = snap?.players.find((p) => p.id === propsRef.current.localPlayerId);
      const equipped = me?.equippedItem ?? null;
      const { dx, dz, rotY } = getLocalAimDir();

      if (equipped === 'wall_kit' || equipped === 'tower_kit' || equipped === 'tent_kit') {
        if (propsRef.current.cameraPreset === 'firstperson') {
          updateAimFromCenterRay();
        }
        const kind: StructureKind =
          equipped === 'wall_kit' ? 'wall' : equipped === 'tower_kit' ? 'tower' : 'tent';
        propsRef.current.onBuild(kind, aimWorld.x, aimWorld.z, rotY);
      } else if (
        equipped === 'berry' ||
        equipped === 'healing_salve' ||
        equipped === 'ember_heart'
      ) {
        propsRef.current.onUseSlot(me?.activeSlot);
      } else if (equipped === 'hunting_bow' || propsRef.current.activeTool === 'bow') {
        const nowMs = Date.now();
        if (nowMs - localSwingAt >= 430) localSwingAt = nowMs;
        propsRef.current.onAction(dx, dz, 'bow');
      } else {
        const nowMs = Date.now();
        if (nowMs - localSwingAt >= 360) localSwingAt = nowMs;
        propsRef.current.onAction(dx, dz, 'axe');
      }
    };

    const onPointerLockChangeEvent = () => {
      const locked = document.pointerLockElement === renderer.domElement;
      isPointerLocked = locked;
      propsRef.current.onPointerLockChange(locked);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
      }
      if (propsRef.current.inventoryOpen) {
        return;
      }
      keys[e.code] = true;

      if (e.code === 'Digit1') propsRef.current.onSelectSlot(0);
      else if (e.code === 'Digit2') propsRef.current.onSelectSlot(1);
      else if (e.code === 'Digit3') propsRef.current.onSelectSlot(2);
      else if (e.code === 'Digit4') propsRef.current.onSelectSlot(3);
      else if (e.code === 'Digit5') propsRef.current.onSelectSlot(4);
      else if (e.code === 'Digit6') propsRef.current.onSelectSlot(5);
      else if (e.code === 'KeyF') propsRef.current.onStoke();
      else if (e.code === 'KeyE') propsRef.current.onEat();
      else if (e.code === 'KeyP') {
        if (propsRef.current.cameraPreset === 'firstperson') {
          updateAimFromCenterRay();
        }
        propsRef.current.onPing(aimWorld.x, aimWorld.z);
      } else if (e.code === 'Space') {
        e.preventDefault();
        triggerPrimaryAction();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.inventoryOpen) return;
      isPointerInside = true;
      if (propsRef.current.cameraPreset === 'firstperson') {
        if (isPointerLocked) {
          const sens = 0.0023;
          fpYaw -= e.movementX * sens;
          fpPitch = Math.max(-1.22, Math.min(1.15, fpPitch - e.movementY * sens));
          swayYaw = THREE.MathUtils.clamp(swayYaw - e.movementX * 0.0007, -0.06, 0.06);
          swayPitch = THREE.MathUtils.clamp(swayPitch - e.movementY * 0.0007, -0.05, 0.05);
        } else if (dragLookActive) {
          const dx = e.clientX - dragLastX;
          const dy = e.clientY - dragLastY;
          dragLastX = e.clientX;
          dragLastY = e.clientY;
          dragDistance += Math.hypot(dx, dy);
          fpYaw -= dx * 0.0046;
          fpPitch = Math.max(-1.22, Math.min(1.15, fpPitch - dy * 0.004));
          swayYaw = THREE.MathUtils.clamp(swayYaw - dx * 0.0012, -0.06, 0.06);
          swayPitch = THREE.MathUtils.clamp(swayPitch - dy * 0.0012, -0.05, 0.05);
        }
      } else {
        updateAimFromMouse(e.clientX, e.clientY);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.inventoryOpen || !propsRef.current.inGame) return;
      if (propsRef.current.cameraPreset === 'firstperson') {
        if (isPointerLocked) {
          if (e.button === 2) {
            const { dx, dz } = getLocalAimDir();
            propsRef.current.onAction(dx, dz, 'bow');
          } else if (e.button === 0) {
            triggerPrimaryAction();
          }
          return;
        }

        // Attempt pointer lock on left-click in 1st-person mode, plus support drag-to-look fallback
        if (e.button === 0) {
          try {
            renderer.domElement.requestPointerLock?.();
          } catch {
            // Pointer lock may be blocked in certain sandboxed iframes; drag-look handles it
          }
        }
        dragLookActive = true;
        dragButton = e.button;
        dragStartX = e.clientX;
        dragStartY = e.clientY;
        dragLastX = e.clientX;
        dragLastY = e.clientY;
        dragDistance = 0;
        return;
      }

      updateAimFromMouse(e.clientX, e.clientY);
      const { dx } = getLocalAimDir();
      if (e.button === 2) {
        const { dz } = getLocalAimDir();
        propsRef.current.onAction(dx, dz, 'bow');
        return;
      }
      if (e.button === 0) {
        triggerPrimaryAction();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragLookActive) return;
      const wasQuickClick = dragDistance < 6 && Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) < 6;
      const btn = dragButton;
      dragLookActive = false;
      dragButton = -1;

      if (propsRef.current.cameraPreset === 'firstperson' && !isPointerLocked && wasQuickClick && propsRef.current.inGame) {
        if (btn === 2) {
          const { dx, dz } = getLocalAimDir();
          propsRef.current.onAction(dx, dz, 'bow');
        } else if (btn === 0) {
          triggerPrimaryAction();
        }
      }
    };

    const onContextMenu = (e: MouseEvent) => e.preventDefault();

    document.addEventListener('pointerlockchange', onPointerLockChangeEvent);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (composer) composer.setSize(w, h);
      if (bloomPass) {
        bloomPass.resolution.set(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)));
      }
    };
    window.addEventListener('resize', onResize);

    // 6. Main Game & Render Loop
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let lastInputSent = 0;
    let nightBlend = 0;
    let duskBlend = 0;
    let dynamicZoomOffset = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const delta = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      const elapsed = now * 0.001;

      const snap = snapshotRef.current;
      if (snap !== prevSnapObj) {
        prevSnapObj = snap;
        lastSnapReceivedAt = now;
      }
      const snapReceivedNew = lastSnapReceivedAt === now;
      const extSec = Math.min(0.22, Math.max(0, (now - lastSnapReceivedAt) / 1000));

      const {
        localPlayerId: myId,
        activeTool: curTool,
        cameraPreset: preset,
        graphicsQuality: curQuality,
        inGame: isPlaying,
      } = propsRef.current;
      const isFirstPerson = preset === 'firstperson';
      if (curQuality !== appliedQuality) {
        applyGraphicsQuality(curQuality);
      }

      // Track dimension transitions (Overworld <-> Dungeon Instance)
      const localPlayerNow = snap?.players.find((p) => p.id === myId);
      const nextDungeonId = localPlayerNow?.dungeonId ?? null;
      if (nextDungeonId !== activeDungeonId) {
        activeDungeonId = nextDungeonId;
        dungeonGroup.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const m = obj as THREE.Mesh;
            if (m.geometry && !m.geometry.userData.pooled) m.geometry.dispose();
            if (Array.isArray(m.material)) {
              for (const mat of m.material) {
                if (mat && !mat.userData.pooled) mat.dispose();
              }
            } else if (m.material && !m.material.userData.pooled) {
              m.material.dispose();
            }
          }
        });
        while (dungeonGroup.children.length > 0) {
          dungeonGroup.remove(dungeonGroup.children[0]);
        }
        dungeonPropRigs.clear();
        dungeonShellCeiling = null;
        for (let i = 0; i < popups.length; i++) {
          popupEls.get(popups[i].id)?.el.remove();
        }
        popups.length = 0;
        popupEls.clear();
      }
      if (activeDungeonId && dungeonGroup.children.length === 0 && snap) {
        const dungeon = snap.dungeons.find((d) => d.id === activeDungeonId);
        if (dungeon) {
          const shell = createDungeonShell(dungeon.rooms, textures);
          dungeonShellCeiling = shell.ceilingGroup;
          dungeonGroup.add(shell.group);
          for (const prop of dungeon.props) {
            const pRig = createDungeonPropModel(prop.kind, textures);
            pRig.group.position.set(prop.x, 0, prop.z);
            pRig.group.rotation.y = prop.rotY;
            dungeonPropRigs.set(prop.id, pRig);
            dungeonGroup.add(pRig.group);
          }
        }
      }
      const inDungeon = Boolean(activeDungeonId);
      const getFloorY = (x: number, z: number) => (inDungeon ? 0 : groundHeightAt(x, z));

      // Flush incoming game events (audio + particles + tree wobble + camera shake + popups)
      while (eventsQueueRef.current.length > 0) {
        const ev = eventsQueueRef.current.shift()!;
        if ((ev.dungeonId ?? null) !== activeDungeonId) {
          continue;
        }
        const evY = getFloorY(ev.x, ev.z) + 0.9;

        if (ev.type === 'harvest') {
          soundEngine.playChop();
          cameraShake = Math.min(0.22, cameraShake + 0.085);

          let closestResId: string | null = null;
          let minDist = 2.0;
          if (snap && !inDungeon) {
            for (const r of snap.resources) {
              const d = Math.hypot(r.x - ev.x, r.z - ev.z);
              if (d < minDist) {
                minDist = d;
                closestResId = r.id;
              }
            }
            const resObj = snap.resources.find((r) => r.id === closestResId);
            if (resObj?.kind === 'tree') {
              particles.spawnBurst(ev.x, evY + 0.4, ev.z, 0xc48b52, 11);
              particles.spawnBurst(ev.x, evY + 1.2, ev.z, 0x3b6e44, 5);
            } else if (resObj?.kind === 'rock') {
              particles.spawnBurst(ev.x, evY, ev.z, 0x8ea4b5, 8);
              particles.spawnBurst(ev.x, evY + 0.2, ev.z, 0x76c4e0, 4);
            } else {
              particles.spawnBurst(ev.x, evY - 0.2, ev.z, 0xe03a4b, 7);
            }
          } else {
            particles.spawnBurst(ev.x, evY, ev.z, 0xc48b52, 10);
          }
          if (closestResId) {
            resWobbleMap.set(closestResId, {
              wobble: 1.0,
              dx: (Math.random() - 0.5) * 2,
              dz: (Math.random() - 0.5) * 2,
            });
          }
        } else if (ev.type === 'shoot') {
          soundEngine.playShoot();
        } else if (ev.type === 'hit') {
          soundEngine.playHit();
          cameraShake = Math.min(0.3, cameraShake + 0.13);
          particles.spawnBurst(ev.x, evY, ev.z, 0xfbbf24, 9);
          if (snap) {
            for (const en of snap.enemies) {
              if ((en.dungeonId ?? null) !== activeDungeonId) continue;
              if (Math.hypot(en.x - ev.x, en.z - ev.z) < 1.6) {
                const er = enemyRigs.get(en.id);
                if (er) er.hitFlash = 1.0;
              }
            }
          }
        } else if (ev.type === 'hurt') {
          soundEngine.playHit();
          cameraShake = Math.min(0.36, cameraShake + 0.17);
          particles.spawnBurst(ev.x, evY, ev.z, 0xef4444, 8);
        } else if (ev.type === 'stoke') {
          soundEngine.playStoke();
          particles.spawnBurst(0, 1.1, 0, 0xff9f2e, 14);
        } else if (ev.type === 'build') {
          soundEngine.playBuild();
          particles.spawnBurst(ev.x, evY - 0.3, ev.z, 0xb89668, 12);
        } else if (ev.type === 'craft') {
          soundEngine.playCraft();
          particles.spawnBurst(ev.x, evY + 0.1, ev.z, 0xfbbf24, 10);
        } else if (ev.type === 'heal') {
          soundEngine.playConsume();
          particles.spawnBurst(ev.x, evY + 0.1, ev.z, 0x34d399, 10);
        } else if (ev.type === 'revive') {
          soundEngine.playRevive();
          particles.spawnBurst(ev.x, evY, ev.z, 0x34d399, 14);
        } else if (ev.type === 'wave' && ev.label && ev.label !== lastWaveNotified) {
          lastWaveNotified = ev.label;
          if (ev.label.startsWith('Ніч')) {
            soundEngine.playNightFall();
          } else if (ev.label.startsWith('Світанок')) {
            soundEngine.playDawn();
          } else {
            soundEngine.playWaveHorn();
          }
        }

        if (ev.label) {
          const color =
            ev.type === 'hurt'
              ? '#f87171'
              : ev.type === 'harvest'
                ? '#bef264'
                : ev.type === 'heal' || ev.type === 'revive'
                  ? '#34d399'
                  : '#fbbf24';
          popups.push({
            id: popupIdSeq++,
            x: ev.x,
            y: getFloorY(ev.x, ev.z) + 1.9,
            z: ev.z,
            text: ev.label,
            color,
            bornAt: now,
          });
        }
      }

      const invOpen = propsRef.current.inventoryOpen;

      // Keyboard turning in 1st-person mode (Arrows)
      if (isFirstPerson && isPlaying && !invOpen) {
        if (keys['ArrowLeft']) fpYaw += 2.2 * delta;
        if (keys['ArrowRight']) fpYaw -= 2.2 * delta;
        if (keys['ArrowUp']) fpPitch = Math.min(1.15, fpPitch + 1.5 * delta);
        if (keys['ArrowDown']) fpPitch = Math.max(-1.22, fpPitch - 1.5 * delta);
      }

      // Compute movement vector (camera-relative in 1st-person, world-relative in 3rd-person)
      let moveX = 0;
      let moveZ = 0;
      if (!invOpen) {
        if (isFirstPerson) {
          const fwdInput = (keys['KeyW'] ? 1 : 0) - (keys['KeyS'] ? 1 : 0);
          const strafeInput = (keys['KeyD'] ? 1 : 0) - (keys['KeyA'] ? 1 : 0);
          if (fwdInput !== 0 || strafeInput !== 0) {
            const { fwdX, fwdZ, rightX, rightZ } = getFirstPersonVectors();
            moveX = fwdX * fwdInput + rightX * strafeInput;
            moveZ = fwdZ * fwdInput + rightZ * strafeInput;
            const len = Math.hypot(moveX, moveZ);
            if (len > 1) {
              moveX /= len;
              moveZ /= len;
            }
          }
        } else {
          if (keys['KeyW'] || keys['ArrowUp']) moveZ -= 1;
          if (keys['KeyS'] || keys['ArrowDown']) moveZ += 1;
          if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
          if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;
        }
      }

      // Client-side local movement prediction & server reconciliation (0ms local response even at high ping)
      const sprint = Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
      const meForPred = snap?.players.find((p) => p.id === myId);
      if (isPlaying && meForPred) {
        const serverDim = meForPred.dungeonId ?? null;
        if (
          !predInitialized ||
          predDungeonId !== serverDim ||
          meForPred.downed ||
          Math.hypot(meForPred.x - predX, meForPred.z - predZ) > 6.5
        ) {
          predX = meForPred.x;
          predZ = meForPred.z;
          predVx = 0;
          predVz = 0;
          predDungeonId = serverDim;
          predInitialized = true;
          predHistory.length = 0;
          lastAckProcessed = meForPred.ackSeq ?? 0;
        } else {
          if (!invOpen) {
            const activeDng = serverDim
              ? snap?.dungeons.find((d) => d.id === serverDim)
              : undefined;
            const stepped = stepPlayerMovement(
              predX,
              predZ,
              moveX,
              moveZ,
              sprint,
              meForPred.hunger,
              delta,
              activeDng,
              snap?.resources ?? [],
              snap?.structures ?? []
            );
            predX = stepped.x;
            predZ = stepped.z;
            predVx = stepped.vx;
            predVz = stepped.vz;
          } else {
            predVx = 0;
            predVz = 0;
          }

          // Reconcile against authoritative server position for ackSeq
          const ackSeq = meForPred.ackSeq ?? 0;
          if (snapReceivedNew && ackSeq > lastAckProcessed) {
            lastAckProcessed = ackSeq;
            const matchIdx = predHistory.findIndex((h) => h.seq === ackSeq);
            if (matchIdx !== -1) {
              const hist = predHistory[matchIdx];
              const errX = meForPred.x - hist.x;
              const errZ = meForPred.z - hist.z;
              const errDist = Math.hypot(errX, errZ);
              if (errDist > 3.8) {
                predX = meForPred.x;
                predZ = meForPred.z;
              } else if (errDist > 0.16) {
                predX += errX * 0.35;
                predZ += errZ * 0.35;
              }
            }
            while (predHistory.length > 0 && predHistory[0].seq <= ackSeq) {
              predHistory.shift();
            }
          } else if (
            Math.hypot(moveX, moveZ) < 0.05 &&
            Math.hypot(meForPred.vx, meForPred.vz) < 0.05
          ) {
            // Gentle rest sync when both client & server are idle
            const restDist = Math.hypot(meForPred.x - predX, meForPred.z - predZ);
            if (restDist > 0.12) {
              predX = THREE.MathUtils.damp(predX, meForPred.x, 6, delta);
              predZ = THREE.MathUtils.damp(predZ, meForPred.z, 6, delta);
            }
          }
        }
      } else {
        predInitialized = false;
        predHistory.length = 0;
        lastAckProcessed = 0;
      }

      // Event-driven + adaptive player:input emission (instant on key change, 20Hz while active, 2Hz idle keepalive)
      if (isPlaying) {
        let rotY = meForPred?.rotY ?? 0;
        if (isFirstPerson) {
          rotY = getFirstPersonVectors().rotY;
        } else if (isPointerInside && meForPred) {
          const refX = predInitialized ? predX : meForPred.x;
          const refZ = predInitialized ? predZ : meForPred.z;
          const dx = aimWorld.x - refX;
          const dz = aimWorld.z - refZ;
          if (Math.hypot(dx, dz) > 0.2) rotY = Math.atan2(dx, dz);
        } else if (Math.hypot(moveX, moveZ) > 0.1) {
          rotY = Math.atan2(moveX, moveZ);
        }

        const motionChanged =
          Math.abs(moveX - lastSentMoveX) > 0.02 ||
          Math.abs(moveZ - lastSentMoveZ) > 0.02 ||
          sprint !== lastSentSprint ||
          curTool !== lastSentTool;
        const rotDelta = Math.abs(
          Math.atan2(Math.sin(rotY - lastSentRotY), Math.cos(rotY - lastSentRotY))
        );
        const isActivelyMoving = Math.hypot(moveX, moveZ) > 0.05;
        const shouldSend =
          motionChanged ||
          ((isActivelyMoving || rotDelta > 0.025) && now - lastInputSent > 48) ||
          now - lastInputSent > 450;

        if (shouldSend) {
          lastInputSent = now;
          lastSentMoveX = moveX;
          lastSentMoveZ = moveZ;
          lastSentRotY = rotY;
          lastSentSprint = sprint;
          lastSentTool = curTool;
          inputSeq += 1;
          if (predInitialized) {
            predHistory.push({ seq: inputSeq, x: predX, z: predZ });
            if (predHistory.length > 64) predHistory.shift();
          }
          propsRef.current.onInput({
            moveX,
            moveZ,
            rotY,
            sprint,
            tool: curTool,
            seq: inputSeq,
          });
        }
      }

      // Day / Dusk / Night / Dungeon Lighting Shift & Sun Arc
      const isNight = snap?.phase === 'night';
      const isDusk = Boolean(
        snap && isDuskPhase(snap.phase, snap.phaseTimeLeft, snap.phaseDuration)
      );

      nightBlend = THREE.MathUtils.damp(nightBlend, isNight ? 1 : 0, 1.2, delta);
      duskBlend = THREE.MathUtils.damp(duskBlend, isDusk ? 1 : 0, 1.5, delta);

      const fuelRatio = snap ? Math.max(0.15, snap.hearthFuel / 100) : 0.85;
      const flicker = 1 + Math.sin(elapsed * 11.3) * 0.11 + Math.cos(elapsed * 17.7) * 0.08;

      _sunDir
        .set(
          24 + duskBlend * 12,
          THREE.MathUtils.lerp(18.5, 7.5, duskBlend),
          14 - duskBlend * 6
        )
        .normalize();

      if (inDungeon) {
        (scene.background as THREE.Color).copy(_dungeonBg);
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(_dungeonBg);
          scene.fog.density = 0.036;
        }
        scene.environmentIntensity = 0.44;
        renderer.toneMappingExposure = 1.22;
        sunLight.color.setHex(0x7c97bd);
        sunLight.intensity = 0.26;
        hemiLight.intensity = 0.36;
        rimLight.intensity = 0.24;
      } else {
        _tmpColor.copy(_daySky).lerp(_duskSky, duskBlend).lerp(_nightSky, nightBlend);
        (scene.background as THREE.Color).copy(_tmpColor);
        const fogDay = curQuality === 'low' ? 0.022 : curQuality === 'medium' ? 0.0185 : 0.017;
        const fogNight = curQuality === 'low' ? 0.044 : curQuality === 'medium' ? 0.038 : 0.036;
        if (scene.fog instanceof THREE.FogExp2) {
          scene.fog.color.copy(_tmpColor);
          scene.fog.density = THREE.MathUtils.lerp(fogDay, fogNight, nightBlend);
        }

        scene.environmentIntensity = THREE.MathUtils.lerp(0.95, 0.36, nightBlend);
        renderer.toneMappingExposure =
          1.12 + duskBlend * 0.06 + nightBlend * 0.08;

        sunLight.color.copy(_daySun).lerp(_duskSun, duskBlend).lerp(_moonLight, nightBlend);
        sunLight.intensity = THREE.MathUtils.lerp(1.58, 0.34, nightBlend);
        hemiLight.intensity = THREE.MathUtils.lerp(0.64, 0.18, nightBlend);
        rimLight.intensity = THREE.MathUtils.lerp(0.36, 0.16, nightBlend);
      }

      if (gradePass) {
        gradePass.uniforms.uTime.value = elapsed;
        gradePass.uniforms.uNightBlend.value = nightBlend;
        gradePass.uniforms.uDuskBlend.value = duskBlend;
      }

      // Toggle Overworld vs Isolated Dungeon Container Visibility
      dungeonGroup.visible = inDungeon;
      if (dungeonShellCeiling) {
        dungeonShellCeiling.visible = isFirstPerson;
      }
      richEnv.group.visible = !inDungeon;
      instancedResources.group.visible = !inDungeon;
      hearthRig.group.visible = !inDungeon;

      // Update Hearth Flames (Turbulent Shader + Light + Ground Glow Pool)
      hearthRig.light.intensity = inDungeon
        ? 0
        : (32 + 38 * fuelRatio) * flicker * (1 + nightBlend * 0.55);
      hearthRig.light.distance = 30 + 22 * fuelRatio;
      for (let idx = 0; idx < hearthRig.flames.length; idx++) {
        const f = hearthRig.flames[idx];
        const s = fuelRatio * (0.88 + Math.sin(elapsed * (9 + idx * 3) + idx) * 0.14);
        f.scale.set(0.78 + fuelRatio * 0.34, Math.max(0.24, s), 0.78 + fuelRatio * 0.34);
        const fMat = f.material as THREE.ShaderMaterial;
        if (fMat.uniforms?.uTime) {
          fMat.uniforms.uTime.value = elapsed;
        }
      }
      const glowScale = (0.88 + fuelRatio * 0.45) * (0.95 + flicker * 0.05);
      hearthRig.groundGlow.scale.setScalar(glowScale);
      (hearthRig.groundGlow.material as THREE.MeshBasicMaterial).opacity =
        (0.48 + nightBlend * 0.48) * fuelRatio;

      // Stream Chunks, Sky Dome, Mist, Fireflies & Wind Shaders around local player
      const localPlayer = snap?.players.find((p) => p.id === myId);
      const localPx = predInitialized ? predX : localPlayer ? localPlayer.x : 0;
      const localPz = predInitialized ? predZ : localPlayer ? localPlayer.z : 0;
      playerEmberLight.position.set(localPx, getFloorY(localPx, localPz) + 1.5, localPz);
      playerEmberLight.intensity = isPlaying
        ? (inDungeon ? 2.2 : nightBlend * 1.25) * flicker
        : 0;

      richEnv.update(elapsed, nightBlend, duskBlend, localPx, localPz, _sunDir, inDungeon, curQuality);
      instancedResources.updateTime(elapsed);
      particles.update(
        delta,
        elapsed,
        nightBlend,
        fuelRatio,
        localPx,
        localPz,
        inDungeon,
        curQuality
      );

      // Decay camera shake & viewmodel inertia sway
      cameraShake = THREE.MathUtils.damp(cameraShake, 0, 11, delta);
      swayYaw = THREE.MathUtils.damp(swayYaw, 0, 10, delta);
      swayPitch = THREE.MathUtils.damp(swayPitch, 0, 10, delta);

      // Lobby preview orbit when not in active game
      if (!isPlaying || !snap) {
        fpInitialized = false;
        if (fpViewModel) fpViewModel.group.visible = false;
        const orbitAngle = elapsed * 0.16;
        camera.fov = THREE.MathUtils.damp(camera.fov, 48, 5, delta);
        camera.updateProjectionMatrix();
        camera.position.set(Math.sin(orbitAngle) * 14, 7.2, Math.cos(orbitAngle) * 14);
        _camLookAt.set(0, 1.3, 0);
        camera.lookAt(_camLookAt);
      }

      if (snap) {
        const resCullDist = curQuality === 'low' ? 34 : curQuality === 'medium' ? 44 : 56;
        const structCullDist = curQuality === 'low' ? 42 : curQuality === 'medium' ? 54 : 66;
        const lmCullDist = curQuality === 'low' ? 48 : curQuality === 'medium' ? 60 : 72;
        const RES_CULL_SQ = resCullDist * resCullDist;
        const NEAR_SHADOW_SQ = 22 * 22;
        const STRUCT_CULL_SQ = structCullDist * structCullDist;
        const LANDMARK_CULL_SQ = lmCullDist * lmCullDist;

        // Sync Resources via InstancedMesh (12 draw calls max instead of ~1,000+)
        let nearTreeCount = 0;
        let farTreeCount = 0;
        let rockCount = 0;
        let berryCount = 0;
        let relicCount = 0;
        const shadowsActive = renderer.shadowMap.enabled;

        if (!inDungeon) {
          for (let i = 0; i < snap.resources.length; i++) {
            const res = snap.resources[i];
            if (res.respawnAt !== 0) continue;
            const rdx = res.x - localPx;
            const rdz = res.z - localPz;
            const distSq = rdx * rdx + rdz * rdz;
            if (distSq > RES_CULL_SQ) continue;

            _resDummy.position.set(res.x, groundHeightAt(res.x, res.z), res.z);
            const baseYaw = (res.x * 1.7 + res.z) % (Math.PI * 2);
            const wob = resWobbleMap.get(res.id);
            if (wob) {
              wob.wobble = THREE.MathUtils.damp(wob.wobble, 0, 9, delta);
              if (wob.wobble <= 0.01) {
                resWobbleMap.delete(res.id);
                _resDummy.rotation.set(0, baseYaw, 0);
                _resDummy.scale.setScalar(res.scale);
              } else {
                const osc = Math.sin(elapsed * 42) * wob.wobble * 0.14;
                const squash = 1 + Math.sin(elapsed * 32) * wob.wobble * 0.06;
                _resDummy.rotation.set(osc * wob.dz, baseYaw, osc * wob.dx);
                _resDummy.scale.set(
                  res.scale * squash,
                  res.scale * (2 - squash),
                  res.scale * squash
                );
              }
            } else {
              _resDummy.rotation.set(0, baseYaw, 0);
              _resDummy.scale.setScalar(res.scale);
            }
            _resDummy.updateMatrix();

            if (res.kind === 'tree') {
              const h1 = Math.abs(Math.sin(res.x * 12.9898 + res.z * 78.233) * 43758.5453) % 1;
              const h2 = Math.abs(Math.sin(res.x * 39.346 + res.z * 11.135) * 24634.6345) % 1;
              _tmpColor.setHSL(0.32 + (h1 - 0.5) * 0.08, 0.28 + h2 * 0.18, 0.58 + h1 * 0.28);
              if (shadowsActive && distSq <= NEAR_SHADOW_SQ && nearTreeCount < 64) {
                instancedResources.treeTrunkNear.setMatrixAt(nearTreeCount, _resDummy.matrix);
                instancedResources.treeCanopyNear.setMatrixAt(nearTreeCount, _resDummy.matrix);
                instancedResources.treeCanopyNear.setColorAt(nearTreeCount, _tmpColor);
                nearTreeCount++;
              } else if (farTreeCount < 256) {
                instancedResources.treeTrunkFar.setMatrixAt(farTreeCount, _resDummy.matrix);
                instancedResources.treeCanopyFar.setMatrixAt(farTreeCount, _resDummy.matrix);
                instancedResources.treeCanopyFar.setColorAt(farTreeCount, _tmpColor);
                farTreeCount++;
              }
            } else if (res.kind === 'rock') {
              if (rockCount < 160) {
                const rh = Math.abs(Math.sin(res.x * 17.31 + res.z * 53.17) * 19384.12) % 1;
                const shade = 0.8 + rh * 0.25;
                _tmpColor.setRGB(shade, shade * 1.01, shade * 1.04);
                instancedResources.rockStone.setMatrixAt(rockCount, _resDummy.matrix);
                instancedResources.rockStone.setColorAt(rockCount, _tmpColor);
                instancedResources.rockMoss.setMatrixAt(rockCount, _resDummy.matrix);
                instancedResources.rockOre.setMatrixAt(rockCount, _resDummy.matrix);
                rockCount++;
              }
            } else if (res.kind === 'berry') {
              if (berryCount < 160) {
                instancedResources.berryLeaf.setMatrixAt(berryCount, _resDummy.matrix);
                instancedResources.berryFruit.setMatrixAt(berryCount, _resDummy.matrix);
                berryCount++;
              }
            } else if (relicCount < 64) {
              instancedResources.relicWood.setMatrixAt(relicCount, _resDummy.matrix);
              instancedResources.relicIron.setMatrixAt(relicCount, _resDummy.matrix);
              instancedResources.relicRune.setMatrixAt(relicCount, _resDummy.matrix);
              relicCount++;
            }
          }
        }

        instancedResources.treeTrunkNear.count = nearTreeCount;
        instancedResources.treeCanopyNear.count = nearTreeCount;
        instancedResources.treeTrunkNear.visible = nearTreeCount > 0;
        instancedResources.treeCanopyNear.visible = nearTreeCount > 0;
        if (nearTreeCount > 0) {
          instancedResources.treeTrunkNear.instanceMatrix.needsUpdate = true;
          instancedResources.treeCanopyNear.instanceMatrix.needsUpdate = true;
          if (instancedResources.treeCanopyNear.instanceColor) {
            instancedResources.treeCanopyNear.instanceColor.needsUpdate = true;
          }
        }

        instancedResources.treeTrunkFar.count = farTreeCount;
        instancedResources.treeCanopyFar.count = farTreeCount;
        instancedResources.treeTrunkFar.visible = farTreeCount > 0;
        instancedResources.treeCanopyFar.visible = farTreeCount > 0;
        if (farTreeCount > 0) {
          instancedResources.treeTrunkFar.instanceMatrix.needsUpdate = true;
          instancedResources.treeCanopyFar.instanceMatrix.needsUpdate = true;
          if (instancedResources.treeCanopyFar.instanceColor) {
            instancedResources.treeCanopyFar.instanceColor.needsUpdate = true;
          }
        }

        instancedResources.rockStone.count = rockCount;
        instancedResources.rockMoss.count = rockCount;
        instancedResources.rockOre.count = rockCount;
        instancedResources.rockStone.visible = rockCount > 0;
        instancedResources.rockMoss.visible = rockCount > 0;
        instancedResources.rockOre.visible = rockCount > 0;
        if (rockCount > 0) {
          instancedResources.rockStone.instanceMatrix.needsUpdate = true;
          if (instancedResources.rockStone.instanceColor) {
            instancedResources.rockStone.instanceColor.needsUpdate = true;
          }
          instancedResources.rockMoss.instanceMatrix.needsUpdate = true;
          instancedResources.rockOre.instanceMatrix.needsUpdate = true;
        }

        instancedResources.berryLeaf.count = berryCount;
        instancedResources.berryFruit.count = berryCount;
        instancedResources.berryLeaf.visible = berryCount > 0;
        instancedResources.berryFruit.visible = berryCount > 0;
        if (berryCount > 0) {
          instancedResources.berryLeaf.instanceMatrix.needsUpdate = true;
          instancedResources.berryFruit.instanceMatrix.needsUpdate = true;
        }

        instancedResources.relicWood.count = relicCount;
        instancedResources.relicIron.count = relicCount;
        instancedResources.relicRune.count = relicCount;
        instancedResources.relicWood.visible = relicCount > 0;
        instancedResources.relicIron.visible = relicCount > 0;
        instancedResources.relicRune.visible = relicCount > 0;
        if (relicCount > 0) {
          instancedResources.relicWood.instanceMatrix.needsUpdate = true;
          instancedResources.relicIron.instanceMatrix.needsUpdate = true;
          instancedResources.relicRune.instanceMatrix.needsUpdate = true;
        }

        // Sync Structures (Distance Culled)
        activeStructIds.clear();
        for (const st of snap.structures) {
          activeStructIds.add(st.id);
          let mesh = structureMeshes.get(st.id);
          if (!mesh) {
            mesh = createStructureModel(st.kind, textures, false);
            mesh.position.set(st.x, groundHeightAt(st.x, st.z), st.z);
            mesh.rotation.y = st.rotY;
            structureMeshes.set(st.id, mesh);
            scene.add(mesh);
          }
          const sdx = st.x - localPx;
          const sdz = st.z - localPz;
          mesh.visible = !inDungeon && sdx * sdx + sdz * sdz <= STRUCT_CULL_SQ;
        }
        for (const [id, mesh] of structureMeshes.entries()) {
          if (!activeStructIds.has(id)) {
            scene.remove(mesh);
            structureMeshes.delete(id);
          }
        }

        // Sync Procedural Landmarks (Dungeon Entrances, Abandoned Ruins & Hostile Camps)
        activeLandmarkIds.clear();
        for (const lm of snap.landmarks) {
          activeLandmarkIds.add(lm.id);
          let mesh = landmarkMeshes.get(lm.id);
          if (!mesh) {
            mesh = createLandmarkModel(lm.kind, textures);
            mesh.position.set(lm.x, groundHeightAt(lm.x, lm.z), lm.z);
            mesh.rotation.y = lm.rotY;
            mesh.scale.setScalar(lm.scale);
            landmarkMeshes.set(lm.id, mesh);
            scene.add(mesh);
          }
          const ldx = lm.x - localPx;
          const ldz = lm.z - localPz;
          mesh.visible = !inDungeon && ldx * ldx + ldz * ldz <= LANDMARK_CULL_SQ;
        }
        for (const [id, mesh] of landmarkMeshes.entries()) {
          if (!activeLandmarkIds.has(id)) {
            scene.remove(mesh);
            landmarkMeshes.delete(id);
          }
        }

        // Animate Active Dungeon Interior Props (Traps, Gates, Chests, Crates, Wall Torches)
        if (inDungeon) {
          const dungeon = snap.dungeons.find((d) => d.id === activeDungeonId);
          if (dungeon) {
            for (const prop of dungeon.props) {
              const pRig = dungeonPropRigs.get(prop.id);
              if (!pRig) continue;
              if (prop.kind === 'crate') {
                pRig.group.visible = prop.active;
              } else if (prop.kind === 'door' && pRig.gateGroup) {
                pRig.gateGroup.visible = prop.active;
              } else if (prop.kind === 'spike_trap' && pRig.spikesGroup) {
                const targetSpikeY = prop.active ? 0.0 : -0.52;
                pRig.spikesGroup.position.y = THREE.MathUtils.damp(
                  pRig.spikesGroup.position.y,
                  targetSpikeY,
                  18,
                  delta
                );
              } else if (prop.kind === 'chest' && pRig.lidGroup) {
                const targetRotX = prop.opened ? -1.35 : 0;
                pRig.lidGroup.rotation.x = THREE.MathUtils.damp(
                  pRig.lidGroup.rotation.x,
                  targetRotX,
                  8,
                  delta
                );
              } else if (prop.kind === 'torch') {
                if (pRig.torchLight) pRig.torchLight.intensity = 14.5 * flicker;
                if (pRig.flameMesh) {
                  pRig.flameMesh.scale.set(
                    0.9 + Math.sin(elapsed * 14 + prop.x) * 0.14,
                    0.9 + Math.cos(elapsed * 18 + prop.z) * 0.22,
                    0.9 + Math.sin(elapsed * 14 + prop.x) * 0.14
                  );
                }
              } else if (prop.kind === 'exit' && pRig.portalDisc) {
                pRig.portalDisc.rotation.z = elapsed * 0.45;
              }
            }
          }
        }

        // Sync Players
        activePlayerIds.clear();
        for (const pl of snap.players) {
          activePlayerIds.add(pl.id);
          let rig = playerRigs.get(pl.id);
          if (!rig) {
            rig = createPlayerModel(pl.slot, textures);
            rig.group.position.set(pl.x, getFloorY(pl.x, pl.z), pl.z);
            rig.prevX = pl.x;
            rig.prevZ = pl.z;
            playerRigs.set(pl.id, rig);
            scene.add(rig.group);
          }

          const isLocal = pl.id === myId && isPlaying;
          const sameDimension = (pl.dungeonId ?? null) === activeDungeonId;

          if (isLocal && predInitialized) {
            const targetY = getFloorY(predX, predZ);
            rig.group.position.set(predX, targetY, predZ);
          } else {
            // Dead-reckon remote players smoothly across delayed network packets
            const targetX = pl.x + pl.vx * extSec;
            const targetZ = pl.z + pl.vz * extSec;
            const targetY = getFloorY(targetX, targetZ);
            if (Math.hypot(targetX - rig.group.position.x, targetZ - rig.group.position.z) > 7.5) {
              rig.group.position.set(targetX, targetY, targetZ);
            } else {
              rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, targetX, 13, delta);
              rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, targetZ, 13, delta);
              rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, targetY, 13, delta);
            }
          }

          // Spawn footprints along travel distance
          const movedDist = Math.hypot(
            rig.group.position.x - rig.prevX,
            rig.group.position.z - rig.prevZ
          );
          if (sameDimension && !pl.downed && movedDist > 0.01) {
            rig.stepAccum += movedDist;
            rig.prevX = rig.group.position.x;
            rig.prevZ = rig.group.position.z;
            if (rig.stepAccum > 0.85) {
              rig.stepAccum = 0;
              rig.lastStepLeft = !rig.lastStepLeft;
              particles.spawnFootprint(
                rig.group.position.x,
                rig.group.position.z,
                rig.group.rotation.y,
                rig.lastStepLeft,
                inDungeon
              );
            }
          }

          // Smooth shortest-angle yaw rotation (instant for local predicted look)
          if (isLocal && isFirstPerson) {
            rig.group.rotation.y = getFirstPersonVectors().rotY;
          } else {
            let diff = pl.rotY - rig.group.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            rig.group.rotation.y += diff * Math.min(1, delta * 15);
          }

          // Equipped item hand visuals (both 3rd-person & teammates)
          const eq = pl.equippedItem;
          const isKit = eq === 'wall_kit' || eq === 'tower_kit' || eq === 'tent_kit';
          const isSalve = eq === 'healing_salve' || eq === 'berry' || eq === 'ember_heart';
          const isTorch = eq === 'torch';
          const isBow = eq === 'hunting_bow';
          const isAxe = eq === 'stone_axe' || eq === 'runic_axe';
          const isRes = Boolean(eq && !isKit && !isSalve && !isTorch && !isBow && !isAxe);

          rig.axeMesh.visible = isAxe;
          rig.bowMesh.visible = isBow;
          rig.torchMesh.visible = isTorch;
          rig.salveMesh.visible = isSalve;
          rig.kitMesh.visible = isKit;
          rig.resourceMesh.visible = isRes;
          if (isRes) {
            rig.resLogMesh.visible = eq === 'wood';
            rig.resStoneMesh.visible = eq === 'stone' || eq === 'iron_scrap';
            rig.resOrbMesh.visible = eq !== 'wood' && eq !== 'stone' && eq !== 'iron_scrap';
          }

          const hideThirdPersonBody = isFirstPerson && isLocal;
          if (sameDimension && isTorch && !pl.downed && !hideThirdPersonBody) {
            rig.torchLight.intensity = (16 + nightBlend * 12) * flicker;
            rig.torchFlame.scale.set(
              0.9 + Math.sin(elapsed * 14) * 0.12,
              0.9 + Math.cos(elapsed * 18) * 0.22,
              0.9 + Math.sin(elapsed * 14) * 0.12
            );
          } else {
            rig.torchLight.intensity = 0;
          }

          const effectiveSwingAt = isLocal ? Math.max(pl.swingAt, localSwingAt) : pl.swingAt;
          const swingElapsed = (Date.now() - effectiveSwingAt) / 1000;
          const isSwinging = swingElapsed >= 0 && swingElapsed < 0.28;

          const activeVx = isLocal && predInitialized ? predVx : pl.vx;
          const activeVz = isLocal && predInitialized ? predVz : pl.vz;

          if (pl.downed) {
            rig.group.rotation.z = THREE.MathUtils.damp(rig.group.rotation.z, Math.PI / 2, 10, delta);
            rig.bodyGroup.position.y = 0;
            (rig.slashArc.material as THREE.MeshBasicMaterial).opacity = 0;
          } else {
            rig.group.rotation.z = THREE.MathUtils.damp(rig.group.rotation.z, 0, 10, delta);
            const speed = Math.hypot(activeVx, activeVz);
            const isMoving = speed > 0.45;
            const walkFreq = speed > 7.2 ? 15 : 11.5;

            if (isMoving) {
              const phase = elapsed * walkFreq;
              const stride = Math.sin(phase) * 0.62;
              const bob = Math.abs(Math.sin(phase)) * 0.11;
              rig.bodyGroup.position.y = THREE.MathUtils.damp(rig.bodyGroup.position.y, bob, 18, delta);
              rig.torsoGroup.rotation.x = THREE.MathUtils.damp(rig.torsoGroup.rotation.x, 0.14, 10, delta);
              rig.torsoGroup.rotation.y = Math.cos(phase) * 0.08;
              rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, stride, 16, delta);
              rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, -stride, 16, delta);
              rig.leftArm.rotation.x = THREE.MathUtils.damp(rig.leftArm.rotation.x, -stride * 0.72, 16, delta);
            } else {
              const breath = Math.sin(elapsed * 2.4 + pl.slot) * 0.03;
              rig.bodyGroup.position.y = THREE.MathUtils.damp(rig.bodyGroup.position.y, breath, 8, delta);
              rig.torsoGroup.scale.y = 1 + Math.sin(elapsed * 2.4 + pl.slot) * 0.025;
              rig.torsoGroup.rotation.x = THREE.MathUtils.damp(rig.torsoGroup.rotation.x, 0, 10, delta);
              rig.torsoGroup.rotation.y = THREE.MathUtils.damp(rig.torsoGroup.rotation.y, 0, 10, delta);
              rig.leftLeg.rotation.x = THREE.MathUtils.damp(rig.leftLeg.rotation.x, 0, 12, delta);
              rig.rightLeg.rotation.x = THREE.MathUtils.damp(rig.rightLeg.rotation.x, 0, 12, delta);
              rig.leftArm.rotation.x = THREE.MathUtils.damp(
                rig.leftArm.rotation.x,
                Math.sin(elapsed * 2.4 + pl.slot) * 0.05,
                8,
                delta
              );
            }

            if (isSwinging) {
              const p = swingElapsed / 0.28;
              if (pl.tool === 'bow') {
                rig.rightArm.rotation.x = -Math.PI / 2.2;
                (rig.slashArc.material as THREE.MeshBasicMaterial).opacity = 0;
              } else {
                rig.rightArm.rotation.x = -Math.sin(p * Math.PI) * 1.85;
                rig.torsoGroup.rotation.y += Math.sin(p * Math.PI) * 0.35;
                (rig.slashArc.material as THREE.MeshBasicMaterial).opacity =
                  Math.sin(p * Math.PI) * 0.65;
                rig.slashArc.rotation.y = Math.PI / 2 - p * 1.1;
              }
            } else {
              const idleArm = isMoving ? Math.sin(elapsed * walkFreq) * 0.45 : 0.05;
              rig.rightArm.rotation.x = THREE.MathUtils.damp(rig.rightArm.rotation.x, idleArm, 14, delta);
              (rig.slashArc.material as THREE.MeshBasicMaterial).opacity = 0;
            }
          }

          // Hide 3rd-person body mesh of local player when in 1st-person or in different dimension
          rig.group.visible = sameDimension && !hideThirdPersonBody;

          // Local Player Camera, Viewmodel & Shadow Tracking
          if (isLocal) {
            if (!fpInitialized) {
              fpInitialized = true;
              fpYaw = pl.rotY + Math.PI;
              fpPitch = -0.14;
            }

            // Lazy-init or sync color slot of 1st-person viewmodel
            if (!fpViewModel || fpViewModelSlot !== pl.slot) {
              if (fpViewModel) camera.remove(fpViewModel.group);
              fpViewModel = createFirstPersonViewModel(pl.slot, textures);
              fpViewModelSlot = pl.slot;
              camera.add(fpViewModel.group);
            }

            const speed = Math.hypot(activeVx, activeVz);
            const isMoving = speed > 0.45 && !pl.downed;
            const walkFreq = speed > 7.2 ? 12.5 : 9.2;

            if (isFirstPerson) {
              if (isMoving) {
                fpStepPhase += delta * walkFreq;
              }
              const headBobY = isMoving ? Math.abs(Math.sin(fpStepPhase)) * 0.065 : Math.sin(elapsed * 2.1) * 0.012;
              const headBobX = isMoving ? Math.cos(fpStepPhase * 0.5) * 0.03 : 0;
              const eyeHeight = pl.downed ? 0.48 : 1.58;
              const roll = pl.downed ? 0.28 : 0;

              const shakeX = (Math.random() - 0.5) * cameraShake * 0.45;
              const shakeY = (Math.random() - 0.5) * cameraShake * 0.45;

              const targetFov = speed > 7.2 ? 71 : isSwinging ? 64 : 66;
              if (Math.abs(camera.fov - targetFov) > 0.03) {
                camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, delta);
                camera.updateProjectionMatrix();
              }

              const { rightX, rightZ } = getFirstPersonVectors();
              camera.position.set(
                rig.group.position.x + rightX * headBobX + shakeX,
                rig.group.position.y + eyeHeight + headBobY + shakeY,
                rig.group.position.z + rightZ * headBobX
              );
              camera.rotation.set(fpPitch + shakeY * 0.25, fpYaw, roll, 'YXZ');

              // Animate 1st-person hands & equipped item
              fpViewModel.group.visible = !pl.downed;
              if (!pl.downed) {
                const eq = pl.equippedItem;
                const usingBow = eq === 'hunting_bow';
                const usingTorch = eq === 'torch';
                const usingSalve = eq === 'healing_salve' || eq === 'berry' || eq === 'ember_heart';
                const usingKit = eq === 'wall_kit' || eq === 'tower_kit' || eq === 'tent_kit';
                const usingAxe = eq === 'stone_axe' || eq === 'runic_axe';
                const usingRes = Boolean(
                  eq && !usingBow && !usingTorch && !usingSalve && !usingKit && !usingAxe
                );

                fpViewModel.axeMesh.visible = usingAxe;
                fpViewModel.bowMesh.visible = usingBow;
                fpViewModel.torchMesh.visible = usingTorch;
                fpViewModel.salveMesh.visible = usingSalve;
                fpViewModel.kitMesh.visible = usingKit;
                fpViewModel.resourceMesh.visible = usingRes;
                if (usingRes) {
                  fpViewModel.resLogMesh.visible = eq === 'wood';
                  fpViewModel.resStoneMesh.visible = eq === 'stone' || eq === 'iron_scrap';
                  fpViewModel.resOrbMesh.visible = eq !== 'wood' && eq !== 'stone' && eq !== 'iron_scrap';
                }

                if (usingTorch) {
                  fpViewModel.torchLight.intensity = (17 + nightBlend * 14) * flicker;
                  fpViewModel.torchFlame.scale.set(
                    0.9 + Math.sin(elapsed * 15) * 0.14,
                    0.9 + Math.cos(elapsed * 19) * 0.24,
                    0.9 + Math.sin(elapsed * 15) * 0.14
                  );
                } else {
                  fpViewModel.torchLight.intensity = 0;
                }

                const bobSin = isMoving ? Math.sin(fpStepPhase) : Math.sin(elapsed * 2.1) * 0.22;
                const bobCos = isMoving ? Math.cos(fpStepPhase * 0.5) : Math.cos(elapsed * 1.6) * 0.15;

                // Left hand placement (bracing bow vs idle counter-balance)
                const targetLX = usingBow ? -0.18 : -0.34;
                const targetLY = usingBow ? -0.22 : -0.32;
                const targetLZ = usingBow ? -0.58 : -0.48;
                fpViewModel.leftHandGroup.position.x = THREE.MathUtils.damp(
                  fpViewModel.leftHandGroup.position.x,
                  targetLX + bobCos * 0.015 + swayYaw * 0.35,
                  14,
                  delta
                );
                fpViewModel.leftHandGroup.position.y = THREE.MathUtils.damp(
                  fpViewModel.leftHandGroup.position.y,
                  targetLY + Math.abs(bobSin) * 0.018 + swayPitch * 0.35,
                  14,
                  delta
                );
                fpViewModel.leftHandGroup.position.z = THREE.MathUtils.damp(
                  fpViewModel.leftHandGroup.position.z,
                  targetLZ,
                  14,
                  delta
                );

                // Right hand placement + axe chop / bow shoot swing
                let swingRx = 0;
                let swingRy = 0;
                let swingRz = 0;
                let swingPz = 0;
                let swingPx = 0;
                if (isSwinging) {
                  const p = swingElapsed / 0.28;
                  if (usingBow) {
                    const recoil = Math.sin(p * Math.PI);
                    swingPz = recoil * 0.1;
                    swingRx = recoil * 0.14;
                  } else {
                    // Snappy windup then diagonal forward chop
                    const arc = Math.sin(p * Math.PI);
                    swingRx = p < 0.28 ? 0.35 * (p / 0.28) : -arc * 1.15;
                    swingRy = arc * 0.42;
                    swingRz = arc * 0.35;
                    swingPz = -arc * 0.18;
                    swingPx = -arc * 0.12;
                  }
                }

                const baseRX = usingBow ? 0.16 : 0.36;
                const baseRY = usingBow ? -0.22 : -0.3;
                const baseRZ = usingBow ? -0.5 : -0.52;

                fpViewModel.rightHandGroup.position.x = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.position.x,
                  baseRX + bobCos * 0.018 + swayYaw * 0.45 + swingPx,
                  18,
                  delta
                );
                fpViewModel.rightHandGroup.position.y = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.position.y,
                  baseRY + Math.abs(bobSin) * 0.02 + swayPitch * 0.45,
                  18,
                  delta
                );
                fpViewModel.rightHandGroup.position.z = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.position.z,
                  baseRZ + swingPz,
                  18,
                  delta
                );
                fpViewModel.rightHandGroup.rotation.x = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.rotation.x,
                  swingRx + swayPitch * 0.6,
                  20,
                  delta
                );
                fpViewModel.rightHandGroup.rotation.y = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.rotation.y,
                  swingRy + swayYaw * 0.6,
                  20,
                  delta
                );
                fpViewModel.rightHandGroup.rotation.z = THREE.MathUtils.damp(
                  fpViewModel.rightHandGroup.rotation.z,
                  swingRz,
                  20,
                  delta
                );
              }

              // Update center-screen raycast for building preview
              if (curTool.startsWith('build_')) {
                updateAimFromCenterRay();
              }
            } else {
              // 3rd-person Tactical / Close Camera
              fpViewModel.group.visible = false;
              if (Math.abs(camera.fov - 46) > 0.03) {
                camera.fov = THREE.MathUtils.damp(camera.fov, 46, 6, delta);
                camera.updateProjectionMatrix();
              }

              const targetZoom = speed > 7.2 ? 1.4 : isSwinging ? -0.9 : 0;
              dynamicZoomOffset = THREE.MathUtils.damp(dynamicZoomOffset, targetZoom, 4.5, delta);

              const baseDist = preset === 'close' ? 11.2 : 17.2;
              const baseHeight = preset === 'close' ? 9.2 : 14.2;
              const camDist = baseDist + dynamicZoomOffset;
              const camHeight = baseHeight + dynamicZoomOffset * 0.65;

              const shakeX = (Math.random() - 0.5) * cameraShake;
              const shakeY = (Math.random() - 0.5) * cameraShake;

              _camDesired.set(
                rig.group.position.x + shakeX,
                rig.group.position.y + camHeight + shakeY,
                rig.group.position.z + camDist
              );
              camera.position.x = THREE.MathUtils.damp(camera.position.x, _camDesired.x, 7.5, delta);
              camera.position.y = THREE.MathUtils.damp(camera.position.y, _camDesired.y, 7.5, delta);
              camera.position.z = THREE.MathUtils.damp(camera.position.z, _camDesired.z, 7.5, delta);

              _camTarget.set(
                rig.group.position.x,
                rig.group.position.y + 1.15,
                rig.group.position.z
              );
              _camLookAt.x = THREE.MathUtils.damp(_camLookAt.x, _camTarget.x, 9, delta);
              _camLookAt.y = THREE.MathUtils.damp(_camLookAt.y, _camTarget.y, 9, delta);
              _camLookAt.z = THREE.MathUtils.damp(_camLookAt.z, _camTarget.z, 9, delta);
              camera.lookAt(_camLookAt);
            }

            // Keep shadow frustum centered on player with slanting golden-hour sun arc
            const snapX = Math.round(rig.group.position.x);
            const snapZ = Math.round(rig.group.position.z);
            sunLight.target.position.set(snapX, 0, snapZ);
            sunLight.position.set(
              snapX + _sunDir.x * 34,
              _sunDir.y * 34,
              snapZ + _sunDir.z * 34
            );

            // Build ghost preview (overworld only, zero GC loop)
            const eqBuildKind =
              pl.equippedItem === 'wall_kit'
                ? 'wall'
                : pl.equippedItem === 'tower_kit'
                  ? 'tower'
                  : pl.equippedItem === 'tent_kit'
                    ? 'tent'
                    : null;
            for (let gi = 0; gi < ghostEntries.length; gi++) {
              const k = ghostEntries[gi][0];
              const ghost = ghostEntries[gi][1];
              const match = !inDungeon && (eqBuildKind === k || curTool === `build_${k}`);
              ghost.visible = match && !pl.downed;
              if (match) {
                const gx = aimWorld.x;
                const gz = aimWorld.z;
                ghost.position.set(gx, groundHeightAt(gx, gz), gz);
                ghost.rotation.y = Math.atan2(gx - pl.x, gz - pl.z);
              }
            }
          }
        }
        for (const [id, rig] of playerRigs.entries()) {
          if (!activePlayerIds.has(id)) {
            scene.remove(rig.group);
            playerRigs.delete(id);
          }
        }

        // Sync Enemies + Dead-Reckoning + Idle/Walk/Attack Animations + Dawn Burn
        activeEnemyIds.clear();
        const isOverworldDay = !inDungeon && snap.phase === 'day';
        for (const en of snap.enemies) {
          if ((en.dungeonId ?? null) !== activeDungeonId) continue;
          activeEnemyIds.add(en.id);
          let rig = enemyRigs.get(en.id);
          if (!rig) {
            rig = createEnemyModel(en.kind, textures);
            rig.group.position.set(en.x, getFloorY(en.x, en.z), en.z);
            enemyRigs.set(en.id, rig);
            scene.add(rig.group);
          }
          const targetEx = en.x + (en.vx ?? 0) * extSec;
          const targetEz = en.z + (en.vz ?? 0) * extSec;
          const ty = getFloorY(targetEx, targetEz);
          if (Math.hypot(targetEx - rig.group.position.x, targetEz - rig.group.position.z) > 7.5) {
            rig.group.position.set(targetEx, ty, targetEz);
          } else {
            rig.group.position.x = THREE.MathUtils.damp(rig.group.position.x, targetEx, 12, delta);
            rig.group.position.z = THREE.MathUtils.damp(rig.group.position.z, targetEz, 12, delta);
            rig.group.position.y = THREE.MathUtils.damp(rig.group.position.y, ty, 12, delta);
          }
          rig.group.rotation.y = en.rotY;

          if (en.attackAt > rig.lastAttackAt) {
            rig.lastAttackAt = en.attackAt;
          }
          const atkAge = (Date.now() - rig.lastAttackAt) / 1000;
          const isAttacking = rig.lastAttackAt > 0 && atkAge >= 0 && atkAge < 0.36;
          const atkWave = isAttacking ? Math.sin((atkAge / 0.36) * Math.PI) : 0;

          const eSpeed = Math.hypot(en.vx ?? 0, en.vz ?? 0);
          const moveAmp = Math.min(1, eSpeed / 3.8);
          const seedPhase = en.x * 0.7 + en.z * 0.5;

          if (en.kind === 'spirit') {
            rig.bodyMesh.position.y = 0.98 + Math.sin(elapsed * 3.4 + seedPhase) * 0.14;
            if (rig.headGroup) {
              rig.headGroup.position.y = 1.66 + Math.sin(elapsed * 3.4 + seedPhase) * 0.14;
              rig.headGroup.rotation.y = Math.sin(elapsed * 2.1 + seedPhase) * 0.15;
            }
            if (rig.weaponArm) {
              rig.weaponArm.rotation.x = -atkWave * 0.85 + Math.sin(elapsed * 2.8) * 0.08;
            }
            for (let i = 0; i < rig.legs.length; i++) {
              const orb = rig.legs[i];
              const orbitA = elapsed * 2.6 + i * Math.PI;
              orb.position.set(
                Math.cos(orbitA) * 0.52,
                1.15 + Math.sin(elapsed * 4 + i) * 0.14,
                Math.sin(orbitA) * 0.52
              );
              orb.rotation.y = elapsed * 3;
            }
          } else if (en.kind === 'skeleton') {
            const stride = Math.sin(elapsed * 11 + seedPhase) * 0.58 * moveAmp;
            for (let i = 0; i < rig.legs.length; i++) {
              rig.legs[i].rotation.x = i % 2 === 0 ? stride : -stride;
            }
            rig.bodyMesh.position.y = 0.74 + Math.abs(stride) * 0.06 + Math.sin(elapsed * 2.5 + seedPhase) * 0.02;
            rig.bodyMesh.rotation.x = 0.08 * moveAmp + atkWave * 0.24;
            if (rig.headGroup) {
              rig.headGroup.rotation.y = Math.sin(elapsed * 1.9 + seedPhase) * 0.12;
            }
            if (rig.weaponArm) {
              rig.weaponArm.rotation.x = isAttacking
                ? -atkWave * 1.85
                : -0.22 + Math.sin(elapsed * 11 + seedPhase) * 0.35 * moveAmp;
            }
          } else {
            // Wolf / Alpha articulated gallop, idle prowl, tail wag & bite lunge
            const gallop = Math.sin(elapsed * 14.5 + seedPhase) * 0.62 * moveAmp;
            const gallopBack = Math.sin(elapsed * 14.5 + seedPhase + 0.7) * 0.62 * moveAmp;
            if (rig.legs.length >= 4) {
              rig.legs[0].rotation.x = gallop;
              rig.legs[1].rotation.x = -gallop;
              rig.legs[2].rotation.x = -gallopBack;
              rig.legs[3].rotation.x = gallopBack;
            }
            rig.bodyMesh.position.y =
              0.62 + Math.abs(Math.sin(elapsed * 14.5 + seedPhase)) * 0.08 * moveAmp + Math.sin(elapsed * 3.2 + seedPhase) * 0.02;
            rig.bodyMesh.position.z = atkWave * 0.28;
            rig.bodyMesh.rotation.x = atkWave * 0.18;
            if (rig.headGroup) {
              rig.headGroup.rotation.x = atkWave * 0.42 + Math.sin(elapsed * 2.2 + seedPhase) * 0.06;
              rig.headGroup.rotation.y = Math.sin(elapsed * 1.6 + seedPhase) * 0.14 * (1 - moveAmp * 0.5);
            }
            if (rig.tailMesh) {
              rig.tailMesh.rotation.y = Math.sin(elapsed * (4 + moveAmp * 8) + seedPhase) * 0.28;
            }
          }

          if (rig.eyeGlowMats) {
            for (let i = 0; i < rig.eyeGlowMats.length; i++) {
              const em = rig.eyeGlowMats[i];
              if (em.transparent) {
                em.opacity = (0.28 + nightBlend * 0.32) * (0.85 + Math.sin(elapsed * 6 + seedPhase) * 0.15);
              }
            }
          }

          const baseScale = en.kind === 'alpha' ? 1.45 : 1.0;
          if (isOverworldDay) {
            const dissolveRatio = Math.max(0.18, en.hp / en.maxHp);
            rig.group.scale.setScalar(baseScale * dissolveRatio);
            rig.furMat.emissive.setHex(0xff8c2b);
            rig.furMat.emissiveIntensity = 1.15;
            if (Math.random() < delta * 6.5) {
              particles.spawnSunlightDissolve(
                rig.group.position.x,
                rig.group.position.y,
                rig.group.position.z
              );
            }
          } else {
            rig.group.scale.setScalar(baseScale);
            if (rig.hitFlash > 0.01) {
              rig.hitFlash = THREE.MathUtils.damp(rig.hitFlash, 0, 12, delta);
              rig.furMat.emissive.setHex(0xff5a28);
              rig.furMat.emissiveIntensity = rig.hitFlash * 1.2;
            } else {
              rig.furMat.emissiveIntensity = en.kind === 'spirit' ? 0.65 : 0;
            }
          }
        }
        for (const [id, rig] of enemyRigs.entries()) {
          if (!activeEnemyIds.has(id)) {
            scene.remove(rig.group);
            rig.furMat.dispose();
            rig.eyeGlowMats?.forEach((m) => m.dispose());
            enemyRigs.delete(id);
          }
        }

        // Sync Projectiles (client-integrated flight between packets + gentle correction)
        activeProjIds.clear();
        for (const prj of snap.projectiles) {
          if ((prj.dungeonId ?? null) !== activeDungeonId) continue;
          activeProjIds.add(prj.id);
          const targetPx = prj.x + prj.vx * extSec;
          const targetPz = prj.z + prj.vz * extSec;
          let mesh = projectileMeshes.get(prj.id);
          if (!mesh) {
            const isOrb = prj.from === 'tower' || prj.from === 'enemy';
            const colorHex =
              prj.from === 'tower'
                ? 0xff7b24
                : prj.from === 'enemy'
                  ? 0x38bdf8
                  : prj.from === 'trap'
                    ? 0xf87171
                    : 0xffe28a;
            mesh = new THREE.Mesh(isOrb ? orbGeo : arrowGeo, getProjMat(colorHex));
            mesh.position.set(targetPx, getFloorY(targetPx, targetPz) + 1.2, targetPz);
            mesh.rotation.y = Math.atan2(prj.vx, prj.vz);
            projectileMeshes.set(prj.id, mesh);
            scene.add(mesh);
          } else {
            mesh.position.x += prj.vx * delta;
            mesh.position.z += prj.vz * delta;
            mesh.position.x = THREE.MathUtils.damp(mesh.position.x, targetPx, 10, delta);
            mesh.position.z = THREE.MathUtils.damp(mesh.position.z, targetPz, 10, delta);
            mesh.position.y = getFloorY(mesh.position.x, mesh.position.z) + 1.2;
          }
        }
        for (const [id, mesh] of projectileMeshes.entries()) {
          if (!activeProjIds.has(id)) {
            scene.remove(mesh);
            projectileMeshes.delete(id);
          }
        }

        // Sync Pings
        activePingIds.clear();
        for (const pg of snap.pings) {
          activePingIds.add(pg.id);
          let grp = pingMeshes.get(pg.id);
          if (!grp) {
            grp = new THREE.Group();
            const beamMat = new THREE.MeshBasicMaterial({
              color: PLAYER_COLORS[pg.slot % PLAYER_COLORS.length],
              transparent: true,
              opacity: 0.55,
            });
            const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.32, 6, 8), beamMat);
            beam.position.y = 3;
            const ring = new THREE.Mesh(new THREE.RingGeometry(0.65, 0.85, 20), beamMat);
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.06;
            grp.add(beam, ring);
            grp.position.set(pg.x, groundHeightAt(pg.x, pg.z), pg.z);
            pingMeshes.set(pg.id, grp);
            scene.add(grp);
          }
          grp.visible = !inDungeon;
          grp.rotation.y = elapsed * 2.2;
        }
        for (const [id, grp] of pingMeshes.entries()) {
          if (!activePingIds.has(id)) {
            scene.remove(grp);
            grp.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const m = obj as THREE.Mesh;
                m.geometry?.dispose();
                if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
                else m.material?.dispose();
              }
            });
            pingMeshes.delete(id);
          }
        }

        // Update 2D projected DOM nameplates & popups (cached strings skip redundant DOM mutations)
        const labelsLayer = labelsLayerRef.current;
        if (labelsLayer) {
          const w = renderer.domElement.clientWidth;
          const h = renderer.domElement.clientHeight;
          camera.getWorldDirection(_camForward);

          for (const pl of snap.players) {
            let entry = playerNameEls.get(pl.id);
            if (!entry) {
              const el = document.createElement('div');
              el.className =
                'absolute left-0 top-0 pointer-events-none px-2 py-0.5 text-[11px] font-medium whitespace-nowrap rounded-sm bg-[#141614]/92 border border-white/15 text-slate-100';
              labelsLayer.appendChild(el);
              entry = { el, text: '', border: '', visible: false, lastTransform: '' };
              playerNameEls.set(pl.id, entry);
            }

            if ((pl.dungeonId ?? null) !== activeDungeonId || (isFirstPerson && pl.id === myId)) {
              if (entry.visible) {
                entry.el.style.display = 'none';
                entry.visible = false;
              }
              continue;
            }

            const rig = playerRigs.get(pl.id);
            if (rig) {
              const dx = rig.group.position.x - camera.position.x;
              const dz = rig.group.position.z - camera.position.z;
              if (dx * dx + dz * dz > 44 * 44) {
                if (entry.visible) {
                  entry.el.style.display = 'none';
                  entry.visible = false;
                }
                continue;
              }

              _vec3.copy(rig.group.position);
              _vec3.y += 2.3;
              const inFront =
                (_vec3.x - camera.position.x) * _camForward.x +
                  (_vec3.y - camera.position.y) * _camForward.y +
                  (_vec3.z - camera.position.z) * _camForward.z >
                0.2;
              _vec3.project(camera);
              if (inFront && _vec3.z < 1) {
                const sx = Math.round((_vec3.x + 1) * 0.5 * w);
                const sy = Math.round((-_vec3.y + 1) * 0.5 * h);
                if (!entry.visible) {
                  entry.el.style.display = 'block';
                  entry.visible = true;
                }
                const nextTransform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -100%)`;
                if (entry.lastTransform !== nextTransform) {
                  entry.lastTransform = nextTransform;
                  entry.el.style.transform = nextTransform;
                }
                const statusSuffix = pl.downed
                  ? ` · Поранений (${Math.round(pl.reviveProgress * 100)}%)`
                  : ` · ${Math.round(pl.hp)} HP`;
                const nextText = `${pl.name}${statusSuffix}`;
                if (entry.text !== nextText) {
                  entry.text = nextText;
                  entry.el.textContent = nextText;
                }
                const nextBorder = pl.downed
                  ? 'rgba(205,65,43,0.85)'
                  : PLAYER_COLORS[pl.slot % PLAYER_COLORS.length];
                if (entry.border !== nextBorder) {
                  entry.border = nextBorder;
                  entry.el.style.borderColor = nextBorder;
                }
              } else if (entry.visible) {
                entry.el.style.display = 'none';
                entry.visible = false;
              }
            }
          }
          for (const [id, entry] of playerNameEls.entries()) {
            if (!activePlayerIds.has(id)) {
              entry.el.remove();
              playerNameEls.delete(id);
            }
          }

          // Floating damage & resource pickup numbers with pop-in scale
          for (let i = popups.length - 1; i >= 0; i--) {
            const p = popups[i];
            const age = (now - p.bornAt) / 1000;
            if (age > 1.2) {
              const pEntry = popupEls.get(p.id);
              if (pEntry) {
                pEntry.el.remove();
                popupEls.delete(p.id);
              }
              popups.splice(i, 1);
              continue;
            }
            let pEntry = popupEls.get(p.id);
            if (!pEntry) {
              const el = document.createElement('div');
              el.className =
                'absolute left-0 top-0 pointer-events-none text-sm font-bold font-mono-tabular whitespace-nowrap drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]';
              el.textContent = p.text;
              el.style.color = p.color;
              labelsLayer.appendChild(el);
              pEntry = { el, lastTransform: '', lastOpacity: '' };
              popupEls.set(p.id, pEntry);
            }
            const arcY = p.y + age * 1.55;
            _vec3.set(p.x, arcY, p.z);
            const inFront =
              (_vec3.x - camera.position.x) * _camForward.x +
                (_vec3.y - camera.position.y) * _camForward.y +
                (_vec3.z - camera.position.z) * _camForward.z >
              0.2;
            _vec3.project(camera);
            if (inFront && _vec3.z < 1) {
              const sx = Math.round((_vec3.x + 1) * 0.5 * w);
              const sy = Math.round((-_vec3.y + 1) * 0.5 * h);
              const popScale = age < 0.14 ? 0.7 + (age / 0.14) * 0.45 : 1.15 - age * 0.2;
              pEntry.el.style.display = 'block';
              const nextOp = Math.max(0, 1 - Math.pow(age / 1.2, 2)).toFixed(2);
              if (pEntry.lastOpacity !== nextOp) {
                pEntry.lastOpacity = nextOp;
                pEntry.el.style.opacity = nextOp;
              }
              const nextTf = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%) scale(${popScale.toFixed(2)})`;
              if (pEntry.lastTransform !== nextTf) {
                pEntry.lastTransform = nextTf;
                pEntry.el.style.transform = nextTf;
              }
            } else {
              pEntry.el.style.display = 'none';
            }
          }
        }
      }

      if (composer && !isSoftwareGl && curQuality !== 'low') {
        composer.render();
      } else {
        renderer.render(scene, camera);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    if (isSoftwareGl) {
      afterDraw(tick);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      if (document.pointerLockElement === renderer.domElement) {
        document.exitPointerLock?.();
      }

      document.removeEventListener('pointerlockchange', onPointerLockChangeEvent);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);

      playerNameEls.forEach((entry) => entry.el.remove());
      popupEls.forEach((entry) => entry.el.remove());

      orbGeo.dispose();
      arrowGeo.dispose();
      projMats.forEach((m) => m.dispose());
      projMats.clear();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });

      disposeModelPool(textures);
      instancedResources.dispose();
      particles.dispose();
      if (composer) composer.dispose();
      richEnv.dispose();
      envTex.dispose();
      textures.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [snapshotRef, eventsQueueRef]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0e1318]">
      <div ref={mountRef} className="w-full h-full" />
      <div ref={labelsLayerRef} className="absolute inset-0 pointer-events-none overflow-hidden z-10" />
      {contextLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0e1318]/90 text-slate-200 text-sm">
          Відновлення 3D-рендерингу...
        </div>
      )}
    </div>
  );
};
