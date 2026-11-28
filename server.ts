import express from 'express';
import { createServer as createHttpServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server as SocketIOServer } from 'socket.io';
import {
  CHUNK_SIZE,
  CRAFT_RECIPES,
  DAY_DURATION,
  HEARTH_FUEL_COST_WOOD,
  HEARTH_RADIUS,
  HOTBAR_SIZE,
  INVENTORY_SIZE,
  ITEMS,
  MAP_CELL_SIZE,
  MAP_REVEAL_RADIUS,
  MAX_PLAYERS_PER_ROOM,
  NIGHT_DURATION,
  STRUCTURE_COSTS,
  addItemToInventory,
  chunkBiome,
  clampToDungeonRooms,
  consumeItemFromInventory,
  countItemInInventory,
  createEmptyInventory,
  deriveToolModeFromItem,
  pathWeightAt,
  stepPlayerMovement,
  type ChatMessage,
  type CompactPlayerState,
  type DungeonInstanceState,
  type DungeonPropState,
  type DungeonRoomRect,
  type EnemyKind,
  type EnemyState,
  type GameDeltaSnapshot,
  type GameEvent,
  type GameSnapshot,
  type ItemId,
  type LandmarkState,
  type PhaseType,
  type PingState,
  type PlayerState,
  type ProjectileState,
  type ResourceKind,
  type ResourceNodeState,
  type RoomSummary,
  type StructureKind,
  type StructureState,
  type ToolMode,
  type WaypointKind,
  type WaypointState,
} from './src/shared/gameTypes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const r2 = (n: number) => Math.round(n * 100) / 100;

interface PlayerInputState {
  moveX: number;
  moveZ: number;
  rotY: number;
  sprint: boolean;
  seq: number;
  lastActionAt: number;
}

interface ClientSyncState {
  needsFullSync: boolean;
  sentResources: Map<string, { hp: number; respawnAt: number }>;
  sentLandmarks: Set<string>;
  sentExploredCount: number;
  structuresVer: number;
  dungeonsVer: number;
  waypointsVer: number;
  pingsVer: number;
  invVer: number;
  lastSentAt: number;
}

interface DisconnectedEntry {
  player: PlayerState;
  expiresAt: number;
}

interface RoomState {
  id: string;
  dayCount: number;
  phase: PhaseType;
  phaseTimeLeft: number;
  phaseDuration: number;
  hearthHp: number;
  hearthMaxHp: number;
  hearthFuel: number;
  players: Map<string, PlayerState>;
  inputs: Map<string, PlayerInputState>;
  disconnectedPlayers: Map<string, DisconnectedEntry>;
  generatedChunks: Set<string>;
  exploredCells: Set<string>;
  exploredCellsOrder: string[];
  resources: ResourceNodeState[];
  structures: StructureState[];
  landmarks: LandmarkState[];
  dungeons: Map<string, DungeonInstanceState>;
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  pings: PingState[];
  waypoints: WaypointState[];
  events: GameEvent[];
  structuresVer: number;
  dungeonsVer: number;
  waypointsVer: number;
  pingsVer: number;
  totalKills: number;
  startedAt: number;
  spawnTimer: number;
  enemiesRemainingToSpawn: number;
  emptySince: number | null;
}

const rooms = new Map<string, RoomState>();
const clientSyncs = new Map<string, ClientSyncState>();
const invVersions = new WeakMap<PlayerState, number>();
let idCounter = 1;
const nextId = (prefix: string) => `${prefix}_${idCounter++}`;

function createFreshClientSync(): ClientSyncState {
  return {
    needsFullSync: true,
    sentResources: new Map(),
    sentLandmarks: new Set(),
    sentExploredCount: 0,
    structuresVer: -1,
    dungeonsVer: -1,
    waypointsVer: -1,
    pingsVer: -1,
    invVer: -1,
    lastSentAt: 0,
  };
}

function initStarterInventory(player: PlayerState) {
  const inv = createEmptyInventory();
  inv[0] = { itemId: 'stone_axe', count: 1 };
  inv[1] = { itemId: 'torch', count: 1 };
  inv[2] = { itemId: 'berry', count: 2 };
  inv[6] = { itemId: 'wood', count: 6 };
  inv[7] = { itemId: 'stone', count: 4 };
  inv[8] = { itemId: 'arrow', count: 8 };
  player.inventory = inv;
  player.activeSlot = 0;
  syncPlayerInventoryMeta(player);
}

function syncPlayerInventoryMeta(player: PlayerState) {
  player.activeSlot = Math.max(0, Math.min(HOTBAR_SIZE - 1, player.activeSlot));
  const held = player.inventory[player.activeSlot] ?? null;
  player.equippedItem = held ? held.itemId : null;
  player.tool = deriveToolModeFromItem(player.equippedItem);
  player.wood = countItemInInventory(player.inventory, 'wood');
  player.stone = countItemInInventory(player.inventory, 'stone');
  player.berries = countItemInInventory(player.inventory, 'berry');
  invVersions.set(player, (invVersions.get(player) ?? 0) + 1);
}

function awardEnemyLoot(room: RoomState, owner: PlayerState | undefined, en: EnemyState) {
  if (!owner) return;
  if (en.kind === 'skeleton') {
    addItemToInventory(owner.inventory, 'iron_scrap', 1);
    addItemToInventory(owner.inventory, 'arrow', 3);
    const needKey = en.dungeonId && countItemInInventory(owner.inventory, 'dungeon_key') === 0;
    if (needKey || Math.random() < 0.65) {
      addItemToInventory(owner.inventory, 'dungeon_key', 1);
      syncPlayerInventoryMeta(owner);
      room.events.push({
        type: 'harvest',
        x: en.x,
        z: en.z,
        label: '+Ключ склепу +Залізо',
        dungeonId: en.dungeonId ?? null,
      });
      return;
    }
    syncPlayerInventoryMeta(owner);
    room.events.push({
      type: 'harvest',
      x: en.x,
      z: en.z,
      label: '+1 Залізо +3 Стріли',
      dungeonId: en.dungeonId ?? null,
    });
    return;
  }

  if (en.kind === 'spirit') {
    addItemToInventory(owner.inventory, 'ancient_rune', 1);
    if (en.maxHp >= 110) {
      addItemToInventory(owner.inventory, 'ember_heart', 1);
      syncPlayerInventoryMeta(owner);
      room.events.push({
        type: 'harvest',
        x: en.x,
        z: en.z,
        label: '+Давня руна +Серце ватри',
        dungeonId: en.dungeonId ?? null,
      });
      return;
    }
    syncPlayerInventoryMeta(owner);
    room.events.push({
      type: 'harvest',
      x: en.x,
      z: en.z,
      label: '+1 Давня руна',
      dungeonId: en.dungeonId ?? null,
    });
    return;
  }

  const isAlpha = en.kind === 'alpha';
  const peltCount = isAlpha ? 2 : 1;
  const fangCount = isAlpha ? 2 : 1;
  addItemToInventory(owner.inventory, 'wolf_pelt', peltCount);
  addItemToInventory(owner.inventory, 'fang', fangCount);
  if (isAlpha) {
    addItemToInventory(owner.inventory, 'ancient_rune', 1);
  }
  syncPlayerInventoryMeta(owner);
  room.events.push({
    type: 'harvest',
    x: en.x,
    z: en.z,
    label: isAlpha ? '+2 Шкура +2 Ікло +Руна' : '+1 Шкура +1 Ікло',
  });
}

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? randomRoomCode() : code;
}

function makeServerChunkRng(cx: number, cz: number): () => number {
  let seed = (Math.imul(cx, 374761393) ^ Math.imul(cz, 668265263) ^ 0x517cc1b7) >>> 0;
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ensureChunkGenerated(room: RoomState, cx: number, cz: number) {
  const key = `${cx},${cz}`;
  if (room.generatedChunks.has(key)) return;
  room.generatedChunks.add(key);

  const rng = makeServerChunkRng(cx, cz);
  const biome = chunkBiome(cx, cz);
  const originX = cx * CHUNK_SIZE;
  const originZ = cz * CHUNK_SIZE;
  const half = CHUNK_SIZE * 0.46;

  // Generate Landmark for distant crypts ('dungeon'), meadow_ruins, or hostile_camp chunks
  let landmarkX = originX;
  let landmarkZ = originZ;
  let hasLandmark = false;
  const chunkDist = Math.hypot(originX, originZ);
  const spawnGuaranteedCrypt = cx === 1 && cz === 1;
  const spawnDungeonEntrance =
    spawnGuaranteedCrypt ||
    (chunkDist >= 38 && biome !== 'hostile_camp' && rng() < (biome === 'rocky_highland' ? 0.34 : 0.22));

  if (spawnDungeonEntrance) {
    hasLandmark = true;
    landmarkX = originX + (rng() - 0.5) * 6;
    landmarkZ = originZ + (rng() - 0.5) * 6;
    room.landmarks.push({
      id: nextId('dng'),
      kind: 'dungeon',
      x: landmarkX,
      z: landmarkZ,
      rotY: rng() * Math.PI * 2,
      scale: 1.0,
    });
  } else if (biome === 'meadow_ruins' || biome === 'hostile_camp') {
    hasLandmark = true;
    landmarkX = originX + (rng() - 0.5) * 8;
    landmarkZ = originZ + (rng() - 0.5) * 8;
    room.landmarks.push({
      id: nextId('lm'),
      kind: biome === 'meadow_ruins' ? 'ruin' : 'camp',
      x: landmarkX,
      z: landmarkZ,
      rotY: rng() * Math.PI * 2,
      scale: 0.95 + rng() * 0.2,
    });

    // Spawn lootable relic cache next to ruin/camp landmark
    const ra = rng() * Math.PI * 2;
    room.resources.push({
      id: nextId('res'),
      kind: 'relic',
      x: landmarkX + Math.cos(ra) * 2.4,
      z: landmarkZ + Math.sin(ra) * 2.4,
      hp: 40,
      maxHp: 40,
      scale: 1.0,
      respawnAt: 0,
    });
  }

  const tryPlaceChunkNode = (kind: ResourceKind, minGap: number) => {
    for (let attempt = 0; attempt < 24; attempt++) {
      const x = originX + (rng() - 0.5) * 2 * half;
      const z = originZ + (rng() - 0.5) * 2 * half;
      // Keep central bonfire clearing open
      if (Math.hypot(x, z) < 7.2) continue;
      if (pathWeightAt(x, z) > 0.42) continue;
      if (hasLandmark && Math.hypot(x - landmarkX, z - landmarkZ) < 5.0) {
        continue;
      }
      const tooClose = room.resources.some(
        (n) => Math.abs(n.x - x) < minGap && Math.abs(n.z - z) < minGap && Math.hypot(n.x - x, n.z - z) < minGap
      );
      if (!tooClose) {
        const maxHp = kind === 'tree' ? 60 : kind === 'rock' ? 75 : 30;
        room.resources.push({
          id: nextId('res'),
          kind,
          x,
          z,
          hp: maxHp,
          maxHp,
          scale: 0.88 + rng() * 0.3,
          respawnAt: 0,
        });
        return;
      }
    }
  };

  let trees = 7;
  let rocks = 3;
  let berries = 2;
  if (biome === 'clearing') {
    trees = 5;
    rocks = 3;
    berries = 4;
  } else if (biome === 'pine_forest') {
    trees = 9;
    rocks = 2;
    berries = 3;
  } else if (biome === 'rocky_highland') {
    trees = 3;
    rocks = 7;
    berries = 1;
  } else if (biome === 'meadow_ruins') {
    trees = 4;
    rocks = 4;
    berries = 4;
  } else if (biome === 'hostile_camp') {
    trees = 4;
    rocks = 4;
    berries = 2;
  }

  for (let i = 0; i < trees; i++) tryPlaceChunkNode('tree', 4.0);
  for (let i = 0; i < rocks; i++) tryPlaceChunkNode('rock', 4.2);
  for (let i = 0; i < berries; i++) tryPlaceChunkNode('berry', 3.6);
}

function revealAreaAt(room: RoomState, x: number, z: number, radius: number) {
  const minGx = Math.floor((x - radius) / MAP_CELL_SIZE);
  const maxGx = Math.floor((x + radius) / MAP_CELL_SIZE);
  const minGz = Math.floor((z - radius) / MAP_CELL_SIZE);
  const maxGz = Math.floor((z + radius) / MAP_CELL_SIZE);
  for (let gx = minGx; gx <= maxGx; gx++) {
    const cx = (gx + 0.5) * MAP_CELL_SIZE;
    for (let gz = minGz; gz <= maxGz; gz++) {
      const cz = (gz + 0.5) * MAP_CELL_SIZE;
      if (Math.hypot(cx - x, cz - z) <= radius) {
        const key = `${gx},${gz}`;
        if (!room.exploredCells.has(key)) {
          room.exploredCells.add(key);
          room.exploredCellsOrder.push(key);
        }
      }
    }
  }
}

function isPointExplored(room: RoomState, x: number, z: number): boolean {
  const gx = Math.floor(x / MAP_CELL_SIZE);
  const gz = Math.floor(z / MAP_CELL_SIZE);
  if (room.exploredCells.has(`${gx},${gz}`)) return true;
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (room.exploredCells.has(`${gx + dx},${gz + dz}`)) return true;
    }
  }
  return false;
}

function seedStarterChunks(room: RoomState) {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      ensureChunkGenerated(room, dx, dz);
    }
  }
  // Reveal only the immediate Bonfire clearing at start (everything beyond is shrouded in dark fog)
  revealAreaAt(room, 0, 0, MAP_REVEAL_RADIUS);
}

function ensureDungeonInstance(
  room: RoomState,
  landmark: LandmarkState
): DungeonInstanceState {
  const existing = room.dungeons.get(landmark.id);
  if (existing) return existing;

  // Deterministic RNG seeded by entrance coordinates
  const cx = Math.round(landmark.x);
  const cz = Math.round(landmark.z);
  const rng = makeServerChunkRng(cx, cz);

  const hallX = rng() < 0.5 ? -1.2 : 1.2;
  const vaultX = hallX + (rng() < 0.5 ? -1.0 : 1.0);

  const roomsRects: DungeonRoomRect[] = [
    { x: 0, z: 0, w: 10, d: 10, kind: 'entry' },
    { x: 0, z: -10, w: 4.2, d: 10.6, kind: 'corridor' },
    { x: hallX, z: -21, w: 14, d: 12, kind: 'hall' },
    { x: vaultX, z: -32, w: 4.2, d: 10.6, kind: 'corridor' },
    { x: vaultX, z: -44, w: 14, d: 14, kind: 'vault' },
  ];

  const props: DungeonPropState[] = [
    // Exit portal in entry room
    {
      id: nextId('dp'),
      kind: 'exit',
      x: 0,
      z: 3.6,
      rotY: 0,
      hp: 999,
      maxHp: 999,
      active: true,
      triggeredAt: 0,
    },
    // Entry torches & destructible crates
    { id: nextId('dp'), kind: 'torch', x: -4.4, z: -1.2, rotY: Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'torch', x: 4.4, z: -1.2, rotY: -Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: -3.4, z: -2.8, rotY: 0.2, hp: 28, maxHp: 28, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: 3.3, z: 2.1, rotY: -0.3, hp: 28, maxHp: 28, active: true, triggeredAt: 0 },

    // Corridor 1 traps (spike + wall arrow launcher)
    { id: nextId('dp'), kind: 'spike_trap', x: 0, z: -8.2, rotY: 0, hp: 999, maxHp: 999, active: false, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'arrow_trap', x: -1.85, z: -12.0, rotY: Math.PI / 2, hp: 999, maxHp: 999, active: true, triggeredAt: 0 },

    // Hall torches, crates & locked gate
    { id: nextId('dp'), kind: 'torch', x: hallX - 6.4, z: -20.5, rotY: Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'torch', x: hallX + 6.4, z: -20.5, rotY: -Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: hallX - 5.1, z: -24.5, rotY: 0.4, hp: 28, maxHp: 28, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: hallX + 5.1, z: -17.5, rotY: -0.2, hp: 28, maxHp: 28, active: true, triggeredAt: 0 },
    {
      id: nextId('dp'),
      kind: 'door',
      x: vaultX,
      z: -27.2,
      rotY: 0,
      hp: 150,
      maxHp: 150,
      active: true,
      locked: true,
      triggeredAt: 0,
    },

    // Corridor 2 traps
    { id: nextId('dp'), kind: 'spike_trap', x: vaultX, z: -30.5, rotY: 0, hp: 999, maxHp: 999, active: false, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'arrow_trap', x: vaultX + 1.85, z: -32.2, rotY: -Math.PI / 2, hp: 999, maxHp: 999, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'spike_trap', x: vaultX, z: -34.2, rotY: 0, hp: 999, maxHp: 999, active: false, triggeredAt: 0 },

    // Final Treasure Vault torches, crates & Treasure Chest
    { id: nextId('dp'), kind: 'torch', x: vaultX - 6.4, z: -42.0, rotY: Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'torch', x: vaultX + 6.4, z: -42.0, rotY: -Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'torch', x: vaultX - 6.4, z: -47.5, rotY: Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'torch', x: vaultX + 6.4, z: -47.5, rotY: -Math.PI / 2, hp: 1, maxHp: 1, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: vaultX - 5.2, z: -49.0, rotY: 0.1, hp: 32, maxHp: 32, active: true, triggeredAt: 0 },
    { id: nextId('dp'), kind: 'crate', x: vaultX + 5.2, z: -49.0, rotY: -0.25, hp: 32, maxHp: 32, active: true, triggeredAt: 0 },
    {
      id: nextId('dp'),
      kind: 'chest',
      x: vaultX,
      z: -48.6,
      rotY: 0,
      hp: 999,
      maxHp: 999,
      active: true,
      opened: false,
      triggeredAt: 0,
    },
  ];

  // Spawn Guardians inside Hall & Vault
  room.enemies.push(
    {
      id: nextId('en'),
      kind: 'skeleton',
      x: hallX - 2.6,
      z: -21.0,
      rotY: 0,
      hp: 85,
      maxHp: 85,
      targetType: 'player',
      attackAt: 0,
      dungeonId: landmark.id,
    },
    {
      id: nextId('en'),
      kind: 'spirit',
      x: hallX + 3.0,
      z: -23.0,
      rotY: 0,
      hp: 75,
      maxHp: 75,
      targetType: 'player',
      attackAt: 0,
      dungeonId: landmark.id,
    },
    {
      id: nextId('en'),
      kind: 'skeleton',
      x: vaultX - 2.8,
      z: -42.5,
      rotY: 0,
      hp: 95,
      maxHp: 95,
      targetType: 'player',
      attackAt: 0,
      dungeonId: landmark.id,
    },
    {
      id: nextId('en'),
      kind: 'spirit',
      x: vaultX + 2.4,
      z: -45.5,
      rotY: 0,
      hp: 130,
      maxHp: 130,
      targetType: 'player',
      attackAt: 0,
      dungeonId: landmark.id,
    }
  );

  const instance: DungeonInstanceState = {
    id: landmark.id,
    name: rng() < 0.5 ? 'Забутий Склеп' : 'Печера Тіней',
    entranceX: landmark.x,
    entranceZ: landmark.z,
    rooms: roomsRects,
    props,
  };
  room.dungeons.set(landmark.id, instance);
  room.dungeonsVer += 1;
  return instance;
}

function ensureChunksAroundPlayers(room: RoomState) {
  for (const player of room.players.values()) {
    if (player.dungeonId) continue;
    const pcx = Math.round(player.x / CHUNK_SIZE);
    const pcz = Math.round(player.z / CHUNK_SIZE);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        ensureChunkGenerated(room, pcx + dx, pcz + dz);
      }
    }
    revealAreaAt(room, player.x, player.z, MAP_REVEAL_RADIUS);
  }
}

function createRoom(roomId: string): RoomState {
  const room: RoomState = {
    id: roomId,
    dayCount: 1,
    phase: 'day',
    phaseTimeLeft: DAY_DURATION,
    phaseDuration: DAY_DURATION,
    hearthHp: 300,
    hearthMaxHp: 300,
    hearthFuel: 85,
    players: new Map(),
    inputs: new Map(),
    disconnectedPlayers: new Map(),
    generatedChunks: new Set(),
    exploredCells: new Set(),
    exploredCellsOrder: [],
    resources: [],
    structures: [],
    landmarks: [],
    dungeons: new Map(),
    enemies: [],
    projectiles: [],
    pings: [],
    waypoints: [],
    events: [],
    structuresVer: 1,
    dungeonsVer: 1,
    waypointsVer: 1,
    pingsVer: 1,
    totalKills: 0,
    startedAt: Date.now(),
    spawnTimer: 0,
    enemiesRemainingToSpawn: 0,
    emptySince: Date.now(),
  };
  seedStarterChunks(room);
  rooms.set(roomId, room);
  return room;
}

function resetRoom(room: RoomState) {
  room.dayCount = 1;
  room.phase = 'day';
  room.phaseTimeLeft = DAY_DURATION;
  room.phaseDuration = DAY_DURATION;
  room.hearthHp = 300;
  room.hearthMaxHp = 300;
  room.hearthFuel = 85;
  room.disconnectedPlayers.clear();
  room.generatedChunks.clear();
  room.exploredCells.clear();
  room.exploredCellsOrder = [];
  room.resources = [];
  room.structures = [];
  room.landmarks = [];
  room.dungeons.clear();
  room.enemies = [];
  room.projectiles = [];
  room.pings = [];
  room.waypoints = [];
  room.events = [];
  room.structuresVer += 1;
  room.dungeonsVer += 1;
  room.waypointsVer += 1;
  room.pingsVer += 1;
  room.totalKills = 0;
  room.startedAt = Date.now();
  room.spawnTimer = 0;
  room.enemiesRemainingToSpawn = 0;
  seedStarterChunks(room);

  let slotIdx = 0;
  for (const player of room.players.values()) {
    const angle = (slotIdx / Math.max(1, room.players.size)) * Math.PI * 2;
    player.x = Math.cos(angle) * 4.5;
    player.z = Math.sin(angle) * 4.5;
    player.vx = 0;
    player.vz = 0;
    player.hp = player.maxHp;
    player.hunger = player.maxHunger;
    player.dungeonId = null;
    initStarterInventory(player);
    player.downed = false;
    player.downTimer = 0;
    player.reviveProgress = 0;
    player.kills = 0;
    const sync = clientSyncs.get(player.id);
    if (sync) sync.needsFullSync = true;
    slotIdx++;
  }
}

function compactPlayer(p: PlayerState, includeInv: boolean): CompactPlayerState {
  return {
    id: p.id,
    name: p.name,
    slot: p.slot,
    x: r2(p.x),
    z: r2(p.z),
    rotY: r2(p.rotY),
    vx: r2(p.vx),
    vz: r2(p.vz),
    hp: r2(p.hp),
    maxHp: p.maxHp,
    hunger: r2(p.hunger),
    maxHunger: p.maxHunger,
    wood: p.wood,
    stone: p.stone,
    berries: p.berries,
    inventory: includeInv ? p.inventory : undefined,
    activeSlot: p.activeSlot,
    equippedItem: p.equippedItem,
    dungeonId: p.dungeonId,
    downed: p.downed,
    downTimer: r2(p.downTimer),
    reviveProgress: r2(p.reviveProgress),
    swingAt: p.swingAt,
    tool: p.tool,
    kills: p.kills,
    ackSeq: p.ackSeq,
  };
}

function compactEnemy(en: EnemyState): EnemyState {
  return {
    id: en.id,
    kind: en.kind,
    x: r2(en.x),
    z: r2(en.z),
    vx: en.vx ? r2(en.vx) : 0,
    vz: en.vz ? r2(en.vz) : 0,
    rotY: r2(en.rotY),
    hp: Math.round(en.hp),
    maxHp: en.maxHp,
    targetType: en.targetType,
    attackAt: en.attackAt,
    dungeonId: en.dungeonId ?? null,
  };
}

function compactProjectile(prj: ProjectileState): ProjectileState {
  return {
    id: prj.id,
    from: prj.from,
    ownerId: prj.ownerId,
    x: r2(prj.x),
    z: r2(prj.z),
    vx: r2(prj.vx),
    vz: r2(prj.vz),
    damage: prj.damage,
    ttl: r2(prj.ttl),
    dungeonId: prj.dungeonId ?? null,
  };
}

function createFullSnapshotForClient(
  room: RoomState,
  targetSocketId: string,
  sync: ClientSyncState,
  now: number
): GameSnapshot {
  const playersArr = Array.from(room.players.values());
  const isNearActiveArea = (x: number, z: number, maxDist: number) => {
    if (Math.hypot(x, z) < 42) return true;
    for (const pl of playersArr) {
      if (!pl.dungeonId && Math.abs(pl.x - x) < maxDist && Math.abs(pl.z - z) < maxDist) {
        return true;
      }
    }
    return false;
  };

  const activeDungeonIds = new Set(
    playersArr.map((p) => p.dungeonId).filter((id): id is string => Boolean(id))
  );

  const nearbyResources = room.resources.filter((r) => isNearActiveArea(r.x, r.z, 76));
  const visibleLandmarks = room.landmarks.filter(
    (lm) => isNearActiveArea(lm.x, lm.z, 86) || isPointExplored(room, lm.x, lm.z)
  );

  sync.sentResources.clear();
  for (const r of nearbyResources) {
    sync.sentResources.set(r.id, { hp: r.hp, respawnAt: r.respawnAt });
  }
  sync.sentLandmarks.clear();
  for (const lm of visibleLandmarks) {
    sync.sentLandmarks.add(lm.id);
  }
  sync.sentExploredCount = room.exploredCellsOrder.length;
  sync.structuresVer = room.structuresVer;
  sync.dungeonsVer = room.dungeonsVer;
  sync.waypointsVer = room.waypointsVer;
  sync.pingsVer = room.pingsVer;
  const selfPlayer = room.players.get(targetSocketId);
  sync.invVer = selfPlayer ? (invVersions.get(selfPlayer) ?? 0) : 0;
  sync.needsFullSync = false;
  sync.lastSentAt = now;

  return {
    roomId: room.id,
    dayCount: room.dayCount,
    phase: room.phase,
    phaseTimeLeft: r2(Math.max(0, room.phaseTimeLeft)),
    phaseDuration: room.phaseDuration,
    hearthHp: Math.max(0, Math.round(room.hearthHp)),
    hearthMaxHp: room.hearthMaxHp,
    hearthFuel: Math.max(0, Math.round(room.hearthFuel)),
    players: playersArr.map((p) =>
      compactPlayer(p, p.id === targetSocketId) as PlayerState
    ),
    resources: nearbyResources,
    structures: room.structures,
    landmarks: visibleLandmarks,
    dungeons: Array.from(room.dungeons.values()).filter((d) => activeDungeonIds.has(d.id)),
    enemies: room.enemies.map(compactEnemy),
    projectiles: room.projectiles.map(compactProjectile),
    pings: room.pings,
    waypoints: room.waypoints,
    exploredCells: room.exploredCellsOrder,
    totalKills: room.totalKills,
    startedAt: room.startedAt,
    serverTime: now,
  };
}

function createDeltaForClient(
  room: RoomState,
  targetSocketId: string,
  sync: ClientSyncState,
  now: number
): GameDeltaSnapshot {
  const playersArr = Array.from(room.players.values());
  const isNearActiveArea = (x: number, z: number, maxDist: number) => {
    if (Math.hypot(x, z) < 42) return true;
    for (const pl of playersArr) {
      if (!pl.dungeonId && Math.abs(pl.x - x) < maxDist && Math.abs(pl.z - z) < maxDist) {
        return true;
      }
    }
    return false;
  };

  // Resources delta with 74m enter / 88m exit hysteresis
  const resourcesUpsert: ResourceNodeState[] = [];
  const keepIds = new Set<string>();
  for (const r of room.resources) {
    const alreadySent = sync.sentResources.get(r.id);
    const inEnterRange = isNearActiveArea(r.x, r.z, 74);
    const inKeepRange = alreadySent ? isNearActiveArea(r.x, r.z, 88) : false;
    if (inEnterRange || inKeepRange) {
      keepIds.add(r.id);
      if (!alreadySent || alreadySent.hp !== r.hp || alreadySent.respawnAt !== r.respawnAt) {
        resourcesUpsert.push(r);
        sync.sentResources.set(r.id, { hp: r.hp, respawnAt: r.respawnAt });
      }
    }
  }
  const resourcesRemoved: string[] = [];
  for (const id of sync.sentResources.keys()) {
    if (!keepIds.has(id)) {
      resourcesRemoved.push(id);
      sync.sentResources.delete(id);
    }
  }

  // Landmarks added delta
  const landmarksAdded: LandmarkState[] = [];
  for (const lm of room.landmarks) {
    if (sync.sentLandmarks.has(lm.id)) continue;
    if (isNearActiveArea(lm.x, lm.z, 86) || isPointExplored(room, lm.x, lm.z)) {
      landmarksAdded.push(lm);
      sync.sentLandmarks.add(lm.id);
    }
  }

  // Explored fog-of-war delta
  let exploredAdded: string[] | undefined;
  if (sync.sentExploredCount < room.exploredCellsOrder.length) {
    exploredAdded = room.exploredCellsOrder.slice(sync.sentExploredCount);
    sync.sentExploredCount = room.exploredCellsOrder.length;
  }

  // Version-gated infrequent fields
  let structures: StructureState[] | undefined;
  if (sync.structuresVer !== room.structuresVer) {
    structures = room.structures;
    sync.structuresVer = room.structuresVer;
  }

  let dungeons: DungeonInstanceState[] | undefined;
  if (sync.dungeonsVer !== room.dungeonsVer) {
    const activeDungeonIds = new Set(
      playersArr.map((p) => p.dungeonId).filter((id): id is string => Boolean(id))
    );
    dungeons = Array.from(room.dungeons.values()).filter((d) => activeDungeonIds.has(d.id));
    sync.dungeonsVer = room.dungeonsVer;
  }

  let waypoints: WaypointState[] | undefined;
  if (sync.waypointsVer !== room.waypointsVer) {
    waypoints = room.waypoints;
    sync.waypointsVer = room.waypointsVer;
  }

  let pings: PingState[] | undefined;
  if (sync.pingsVer !== room.pingsVer) {
    pings = room.pings;
    sync.pingsVer = room.pingsVer;
  }

  const selfPlayer = room.players.get(targetSocketId);
  const curInvVer = selfPlayer ? (invVersions.get(selfPlayer) ?? 0) : 0;
  const sendSelfInv = curInvVer !== sync.invVer;
  sync.invVer = curInvVer;
  sync.lastSentAt = now;

  return {
    roomId: room.id,
    dayCount: room.dayCount,
    phase: room.phase,
    phaseTimeLeft: r2(Math.max(0, room.phaseTimeLeft)),
    phaseDuration: room.phaseDuration,
    hearthHp: Math.max(0, Math.round(room.hearthHp)),
    hearthMaxHp: room.hearthMaxHp,
    hearthFuel: Math.max(0, Math.round(room.hearthFuel)),
    players: playersArr.map((p) => compactPlayer(p, p.id === targetSocketId && sendSelfInv)),
    resourcesUpsert: resourcesUpsert.length > 0 ? resourcesUpsert : undefined,
    resourcesRemoved: resourcesRemoved.length > 0 ? resourcesRemoved : undefined,
    structures,
    landmarksAdded: landmarksAdded.length > 0 ? landmarksAdded : undefined,
    dungeons,
    enemies: room.enemies.map(compactEnemy),
    projectiles: room.projectiles.map(compactProjectile),
    pings,
    waypoints,
    exploredAdded,
    totalKills: room.totalKills,
    startedAt: room.startedAt,
    serverTime: now,
  };
}

function emitRoomStateToClients(room: RoomState, now: number, io: SocketIOServer, forceAll = false) {
  const hasDynamicAction =
    room.projectiles.length > 0 ||
    room.enemies.length > 0 ||
    room.pings.length > 0 ||
    room.events.length > 0 ||
    room.phase === 'gameover';

  let anyPlayerMoving = false;
  if (!hasDynamicAction) {
    for (const p of room.players.values()) {
      if (Math.abs(p.vx) > 0.05 || Math.abs(p.vz) > 0.05 || now - p.swingAt < 450) {
        anyPlayerMoving = true;
        break;
      }
    }
  }

  const targetCadenceMs = hasDynamicAction || anyPlayerMoving ? 62 : 220;

  for (const socketId of room.players.keys()) {
    const sock = io.sockets.sockets.get(socketId);
    if (!sock) continue;
    let sync = clientSyncs.get(socketId);
    if (!sync) {
      sync = createFreshClientSync();
      clientSyncs.set(socketId, sync);
    }

    const dirtyForClient =
      sync.needsFullSync ||
      forceAll ||
      sync.structuresVer !== room.structuresVer ||
      sync.dungeonsVer !== room.dungeonsVer ||
      sync.waypointsVer !== room.waypointsVer ||
      sync.pingsVer !== room.pingsVer;

    if (!dirtyForClient && now - sync.lastSentAt < targetCadenceMs) {
      continue;
    }

    // Bufferbloat guard: skip intermediate frames if slow TCP socket is backed up
    const rawTransportSocket = (
      sock.conn as unknown as { transport?: { socket?: { bufferedAmount?: number } } }
    )?.transport?.socket;
    if (!sync.needsFullSync && rawTransportSocket && (rawTransportSocket.bufferedAmount ?? 0) > 16384) {
      continue;
    }

    if (sync.needsFullSync) {
      sock.emit('game:state', createFullSnapshotForClient(room, socketId, sync, now));
    } else {
      sock.emit('game:delta', createDeltaForClient(room, socketId, sync, now));
    }
  }
}

function findAvailableSlot(room: RoomState): number {
  const used = new Set(Array.from(room.players.values()).map((p) => p.slot));
  for (let i = 0; i < MAX_PLAYERS_PER_ROOM; i++) {
    if (!used.has(i)) return i;
  }
  return 0;
}

function useConsumableItem(
  room: RoomState,
  player: PlayerState,
  itemId: ItemId
): boolean {
  const def = ITEMS[itemId];
  if (!def || def.category !== 'consumable') return false;
  if (!consumeItemFromInventory(player.inventory, itemId, 1)) return false;

  if (itemId === 'ember_heart') {
    room.hearthMaxHp += 45;
    room.hearthHp = Math.min(room.hearthMaxHp, room.hearthHp + 60);
    room.hearthFuel = Math.min(100, room.hearthFuel + 50);
    player.hp = Math.min(player.maxHp, player.hp + 40);
    player.hunger = Math.min(player.maxHunger, player.hunger + 20);
    syncPlayerInventoryMeta(player);
    room.events.push({
      type: 'stoke',
      x: player.x,
      z: player.z,
      label: 'Ватра посилена (+45 Макс. HP)!',
      dungeonId: player.dungeonId,
    });
    return true;
  }

  const hpGain = def.healHp ?? 24;
  const hungerGain = def.healHunger ?? 25;
  player.hp = Math.min(player.maxHp, player.hp + hpGain);
  player.hunger = Math.min(player.maxHunger, player.hunger + hungerGain);
  syncPlayerInventoryMeta(player);
  room.events.push({
    type: 'heal',
    x: player.x,
    z: player.z,
    label: `+${hpGain} HP`,
    dungeonId: player.dungeonId,
  });
  return true;
}

function tickRoom(room: RoomState, dt: number, now: number, io: SocketIOServer) {
  // Prune expired disconnected reconnect slots
  for (const [cid, entry] of room.disconnectedPlayers.entries()) {
    if (now > entry.expiresAt) {
      room.disconnectedPlayers.delete(cid);
    }
  }

  if (room.players.size === 0) {
    const keepAliveUntil = room.disconnectedPlayers.size > 0 ? 90_000 : 60_000;
    if (room.emptySince && now - room.emptySince > keepAliveUntil) {
      rooms.delete(room.id);
    }
    return;
  }
  room.emptySince = null;

  if (room.phase === 'gameover') {
    return;
  }

  // Stream procedural chunks around exploring players
  ensureChunksAroundPlayers(room);

  // Expire old pings
  const prevPingsLen = room.pings.length;
  room.pings = room.pings.filter((p) => p.expiresAt > now);
  if (room.pings.length !== prevPingsLen) {
    room.pingsVer += 1;
  }

  // Respawn depleted resources
  for (const res of room.resources) {
    if (res.respawnAt > 0 && now >= res.respawnAt) {
      res.respawnAt = 0;
      res.hp = res.maxHp;
    }
  }

  // Phase timer & Hearth fuel burn
  room.phaseTimeLeft -= dt;
  const fuelDrain = room.phase === 'night' ? 0.55 : 0.22;
  room.hearthFuel = Math.max(0, room.hearthFuel - fuelDrain * dt);

  if (room.phase === 'day' && room.phaseTimeLeft <= 0) {
    room.phase = 'night';
    room.phaseDuration = NIGHT_DURATION;
    room.phaseTimeLeft = NIGHT_DURATION;
    const playerFactor = Math.max(1, room.players.size * 0.75);
    room.enemiesRemainingToSpawn = Math.round((4 + room.dayCount * 3) * playerFactor);
    room.spawnTimer = 0.8;
    room.events.push({
      type: 'wave',
      x: 0,
      z: 0,
      label: `Ніч ${room.dayCount}: Тіні виходять на полювання!`,
    });
  } else if (room.phase === 'night' && room.phaseTimeLeft <= 0) {
    room.phase = 'day';
    room.dayCount += 1;
    room.enemiesRemainingToSpawn = 0;
    room.phaseDuration = DAY_DURATION;
    room.phaseTimeLeft = DAY_DURATION;
    room.events.push({
      type: 'wave',
      x: 0,
      z: 0,
      label: `Світанок! День ${room.dayCount}`,
    });
  }

  // Spawn enemies strictly during night, outside camera view and beyond bonfire safe radius
  if (room.phase === 'night' && room.enemiesRemainingToSpawn > 0) {
    room.spawnTimer -= dt;
    if (room.spawnTimer <= 0) {
      const aliveOverworld = Array.from(room.players.values()).filter(
        (p) => !p.downed && !p.dungeonId
      );
      const anchor =
        aliveOverworld.length > 0 && Math.random() < 0.72
          ? aliveOverworld[Math.floor(Math.random() * aliveOverworld.length)]
          : null;
      const anchorX = anchor ? anchor.x : 0;
      const anchorZ = anchor ? anchor.z : 0;
      const anchorFwdX = anchor ? Math.sin(anchor.rotY) : 0;
      const anchorFwdZ = anchor ? Math.cos(anchor.rotY) : 1;

      let chosenX = 0;
      let chosenZ = 0;
      let foundSafe = false;

      for (let attempt = 0; attempt < 18; attempt++) {
        // Bias behind player's forward look direction so mobs emerge from darkness outside view
        const baseBackAngle = anchor ? Math.atan2(-anchorFwdZ, -anchorFwdX) : Math.random() * Math.PI * 2;
        const spread = anchor ? (Math.random() - 0.5) * Math.PI * 1.4 : Math.random() * Math.PI * 2;
        const angle = baseBackAngle + spread;
        const spawnR = 26 + Math.random() * 11;
        const cx = anchorX + Math.cos(angle) * spawnR;
        const cz = anchorZ + Math.sin(angle) * spawnR;

        // Must stay outside safe bonfire perimeter (24m)
        if (Math.hypot(cx, cz) < 24) continue;

        // Must stay outside immediate view/proximity of all alive overworld players (>= 22m)
        let tooCloseToPlayer = false;
        for (let pi = 0; pi < aliveOverworld.length; pi++) {
          const pl = aliveOverworld[pi];
          const dxp = cx - pl.x;
          const dzp = cz - pl.z;
          const distP = Math.hypot(dxp, dzp);
          if (distP < 22) {
            tooCloseToPlayer = true;
            break;
          }
          // Avoid spawning directly inside front camera cone unless >= 31m away
          if (distP < 31) {
            const pFwdX = Math.sin(pl.rotY);
            const pFwdZ = Math.cos(pl.rotY);
            const dot = (dxp * pFwdX + dzp * pFwdZ) / distP;
            if (dot > 0.32) {
              tooCloseToPlayer = true;
              break;
            }
          }
        }
        if (tooCloseToPlayer) continue;

        chosenX = cx;
        chosenZ = cz;
        foundSafe = true;
        break;
      }

      if (foundSafe) {
        room.enemiesRemainingToSpawn -= 1;
        const interval = Math.max(0.95, 3.0 - room.dayCount * 0.25);
        room.spawnTimer = interval;

        const isAlpha: EnemyKind =
          room.dayCount >= 2 && Math.random() < Math.min(0.45, 0.14 * room.dayCount)
            ? 'alpha'
            : 'wolf';
        const maxHp = isAlpha === 'alpha' ? 125 + room.dayCount * 22 : 52 + room.dayCount * 10;

        room.enemies.push({
          id: nextId('en'),
          kind: isAlpha,
          x: chosenX,
          z: chosenZ,
          rotY: Math.atan2(anchorX - chosenX, anchorZ - chosenZ),
          hp: maxHp,
          maxHp,
          targetType:
            Math.random() < 0.35 && Math.hypot(anchorX, anchorZ) < 25 ? 'hearth' : 'player',
          attackAt: 0,
          dungeonId: null,
        });
      } else {
        room.spawnTimer = 0.5;
      }
    }
  }

  // Update players
  const playersArr = Array.from(room.players.values());
  for (const player of playersArr) {
    const input = room.inputs.get(player.id);

    if (player.downed) {
      player.vx = 0;
      player.vz = 0;
      player.downTimer -= dt;

      // Check proximity revive from any alive teammate
      const helper = playersArr.find(
        (other) =>
          other.id !== player.id &&
          !other.downed &&
          Math.hypot(other.x - player.x, other.z - player.z) < 2.8
      );
      if (helper) {
        player.reviveProgress = Math.min(1, player.reviveProgress + dt * 0.45);
        if (player.reviveProgress >= 1) {
          player.downed = false;
          player.hp = Math.round(player.maxHp * 0.55);
          player.reviveProgress = 0;
          player.downTimer = 0;
          room.events.push({
            type: 'revive',
            x: player.x,
            z: player.z,
            label: `${helper.name} підняв ${player.name}!`,
          });
        }
      } else {
        player.reviveProgress = Math.max(0, player.reviveProgress - dt * 0.15);
      }
      continue;
    }

    // Movement & Collision (identical solver to client-side prediction)
    const activeDungeon = player.dungeonId ? room.dungeons.get(player.dungeonId) : undefined;
    if (input) {
      const stepped = stepPlayerMovement(
        player.x,
        player.z,
        input.moveX,
        input.moveZ,
        input.sprint,
        player.hunger,
        dt,
        activeDungeon,
        room.resources,
        room.structures
      );
      player.x = stepped.x;
      player.z = stepped.z;
      player.vx = stepped.vx;
      player.vz = stepped.vz;
      player.rotY = input.rotY;
      player.ackSeq = input.seq;
      if (input.sprint && Math.hypot(input.moveX, input.moveZ) > 0.05) {
        player.hunger = Math.max(0, player.hunger - 1.4 * dt);
      }
    }

    if (player.dungeonId) {
      player.hunger = Math.max(0, player.hunger - 0.28 * dt);
      if (player.hunger <= 0) {
        player.hp -= 1.0 * dt;
      }
    } else {
      // Hunger & Hearth warmth/cold
      player.hunger = Math.max(0, player.hunger - 0.32 * dt);
      const distToHearth = Math.hypot(player.x, player.z);
      if (room.hearthFuel > 15 && distToHearth < 7.2) {
        player.hp = Math.min(player.maxHp, player.hp + 2.2 * dt);
      }
      if (room.phase === 'night' && room.hearthFuel <= 0 && distToHearth > 5.5) {
        const hasTorch = player.equippedItem === 'torch';
        if (!hasTorch) {
          player.hp -= 1.8 * dt;
        }
      }
      if (player.hunger <= 0) {
        player.hp -= 1.2 * dt;
      }

      // Healing tents
      for (const st of room.structures) {
        if (st.kind === 'tent' && Math.hypot(player.x - st.x, player.z - st.z) < 5.5) {
          player.hp = Math.min(player.maxHp, player.hp + 4.5 * dt);
        }
      }
    }

    if (player.hp <= 0) {
      player.hp = 0;
      player.downed = true;
      player.downTimer = 30;
      player.reviveProgress = 0;
    }
  }

  // Update active dungeon traps (Spike & Arrow traps)
  for (const dungeon of room.dungeons.values()) {
    const playersInside = playersArr.filter((p) => p.dungeonId === dungeon.id && !p.downed);
    if (playersInside.length === 0) continue;

    for (const prop of dungeon.props) {
      if (prop.kind === 'spike_trap') {
        const phaseMs = (now + Math.abs(Math.round(prop.z * 210))) % 2600;
        const nextActive = phaseMs < 1050;
        if (prop.active !== nextActive) {
          prop.active = nextActive;
          room.dungeonsVer += 1;
        }
        if (prop.active && now - prop.triggeredAt > 900) {
          for (const pl of playersInside) {
            if (Math.hypot(pl.x - prop.x, pl.z - prop.z) < 1.25) {
              prop.triggeredAt = now;
              pl.hp = Math.max(0, pl.hp - 15);
              room.events.push({
                type: 'hurt',
                x: pl.x,
                z: pl.z,
                label: 'Шипи -15',
                dungeonId: dungeon.id,
              });
              if (pl.hp <= 0) {
                pl.downed = true;
                pl.downTimer = 30;
                pl.reviveProgress = 0;
              }
            }
          }
        }
      } else if (prop.kind === 'arrow_trap') {
        if (now - prop.triggeredAt > 2100) {
          prop.triggeredAt = now;
          const dirX = Math.sin(prop.rotY);
          const dirZ = Math.cos(prop.rotY);
          const speed = 13;
          room.projectiles.push({
            id: nextId('prj'),
            from: 'trap',
            ownerId: dungeon.id,
            x: prop.x + dirX * 0.4,
            z: prop.z + dirZ * 0.4,
            vx: dirX * speed,
            vz: dirZ * speed,
            damage: 14,
            ttl: 0.38,
            dungeonId: dungeon.id,
          });
        }
      }
    }
  }

  // Tower AI: fire ember bolts at closest overworld enemy
  for (const st of room.structures) {
    if (st.kind !== 'tower') continue;
    if (now - st.lastFireAt < 1300) continue;

    let closestEnemy: EnemyState | null = null;
    let bestDist = 14.5;
    for (const en of room.enemies) {
      if (en.dungeonId) continue;
      const d = Math.hypot(en.x - st.x, en.z - st.z);
      if (d < bestDist) {
        bestDist = d;
        closestEnemy = en;
      }
    }
    if (closestEnemy) {
      st.lastFireAt = now;
      const dx = closestEnemy.x - st.x;
      const dz = closestEnemy.z - st.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const speed = 19;
      room.projectiles.push({
        id: nextId('prj'),
        from: 'tower',
        ownerId: st.ownerId,
        x: st.x,
        z: st.z,
        vx: (dx / len) * speed,
        vz: (dz / len) * speed,
        damage: 24,
        ttl: 1.1,
        dungeonId: null,
      });
      room.events.push({ type: 'shoot', x: st.x, z: st.z, dungeonId: null });
    }
  }

  // Update projectiles (isolated by dungeonId)
  const survivingProjectiles: ProjectileState[] = [];
  for (const p of room.projectiles) {
    p.x += p.vx * dt;
    p.z += p.vz * dt;
    p.ttl -= dt;
    if (p.ttl <= 0) {
      continue;
    }

    const pDungeon = p.dungeonId ?? null;

    if (p.from === 'enemy' || p.from === 'trap') {
      let hitPlayer: PlayerState | null = null;
      for (const pl of playersArr) {
        if ((pl.dungeonId ?? null) !== pDungeon || pl.downed) continue;
        if (Math.hypot(pl.x - p.x, pl.z - p.z) <= 0.75) {
          hitPlayer = pl;
          break;
        }
      }
      if (hitPlayer) {
        hitPlayer.hp = Math.max(0, hitPlayer.hp - p.damage);
        room.events.push({
          type: 'hurt',
          x: hitPlayer.x,
          z: hitPlayer.z,
          label: `-${p.damage}`,
          dungeonId: pDungeon,
        });
        if (hitPlayer.hp <= 0) {
          hitPlayer.downed = true;
          hitPlayer.downTimer = 30;
          hitPlayer.reviveProgress = 0;
        }
        continue;
      }
      survivingProjectiles.push(p);
      continue;
    }

    let hitEnemy: EnemyState | null = null;
    for (const en of room.enemies) {
      if ((en.dungeonId ?? null) !== pDungeon) continue;
      const hitRad = en.kind === 'alpha' ? 1.25 : 0.95;
      if (Math.hypot(en.x - p.x, en.z - p.z) <= hitRad) {
        hitEnemy = en;
        break;
      }
    }

    if (hitEnemy) {
      hitEnemy.hp -= p.damage;
      room.events.push({
        type: 'hit',
        x: hitEnemy.x,
        z: hitEnemy.z,
        label: `-${p.damage}`,
        dungeonId: pDungeon,
      });
      if (hitEnemy.hp <= 0) {
        room.totalKills += 1;
        const owner = room.players.get(p.ownerId);
        if (owner) owner.kills += 1;
        awardEnemyLoot(room, owner, hitEnemy);
      }
      continue;
    }

    survivingProjectiles.push(p);
  }
  room.projectiles = survivingProjectiles;

  // Update enemies (Overworld & Dungeon AI isolated by dungeonId)
  room.enemies = room.enemies.filter((e) => e.hp > 0);
  const alivePlayers = playersArr.filter((p) => !p.downed);

  for (const en of room.enemies) {
    const enDungeon = en.dungeonId ?? null;

    if (enDungeon) {
      const dungeon = room.dungeons.get(enDungeon);
      const playersInDng = alivePlayers.filter((p) => p.dungeonId === enDungeon);
      if (!dungeon || playersInDng.length === 0) {
        en.vx = 0;
        en.vz = 0;
        continue;
      }

      let targetPlayer: PlayerState | null = null;
      let bestDist = 14.5;
      for (const pl of playersInDng) {
        const d = Math.hypot(pl.x - en.x, pl.z - en.z);
        if (d < bestDist) {
          bestDist = d;
          targetPlayer = pl;
        }
      }

      if (!targetPlayer) {
        // Gentle patrol motion inside chamber
        const patrolAngle = now * 0.001 + en.x;
        const px = en.x + Math.cos(patrolAngle) * 1.1 * dt;
        const pz = en.z + Math.sin(patrolAngle) * 1.1 * dt;
        const clamped = clampToDungeonRooms(dungeon.rooms, px, pz, 0.7);
        en.vx = dt > 0 ? (clamped.x - en.x) / dt : 0;
        en.vz = dt > 0 ? (clamped.z - en.z) / dt : 0;
        en.rotY = Math.atan2(clamped.x - en.x, clamped.z - en.z);
        en.x = clamped.x;
        en.z = clamped.z;
        continue;
      }

      const dx = targetPlayer.x - en.x;
      const dz = targetPlayer.z - en.z;
      const dist = Math.hypot(dx, dz);
      en.rotY = Math.atan2(dx, dz);
      en.vx = 0;
      en.vz = 0;

      if (en.kind === 'spirit') {
        // Shadowy spirit fires dark bolts at range and glides closer if > 6.5m
        if (dist > 6.5) {
          const nextPos = clampToDungeonRooms(
            dungeon.rooms,
            en.x + (dx / dist) * 3.1 * dt,
            en.z + (dz / dist) * 3.1 * dt,
            0.7
          );
          en.vx = dt > 0 ? (nextPos.x - en.x) / dt : 0;
          en.vz = dt > 0 ? (nextPos.z - en.z) / dt : 0;
          en.x = nextPos.x;
          en.z = nextPos.z;
        }
        if (now - en.attackAt > 1850 && dist <= 13) {
          en.attackAt = now;
          const speed = 13.5;
          room.projectiles.push({
            id: nextId('prj'),
            from: 'enemy',
            ownerId: en.id,
            x: en.x + (dx / Math.max(0.01, dist)) * 0.7,
            z: en.z + (dz / Math.max(0.01, dist)) * 0.7,
            vx: (dx / Math.max(0.01, dist)) * speed,
            vz: (dz / Math.max(0.01, dist)) * speed,
            damage: en.maxHp >= 110 ? 18 : 13,
            ttl: 1.0,
            dungeonId: enDungeon,
          });
          room.events.push({ type: 'shoot', x: en.x, z: en.z, dungeonId: enDungeon });
        }
      } else {
        // Skeleton melee warrior
        if (dist > 1.55) {
          const nextPos = clampToDungeonRooms(
            dungeon.rooms,
            en.x + (dx / dist) * 3.6 * dt,
            en.z + (dz / dist) * 3.6 * dt,
            0.7
          );
          for (const prop of dungeon.props) {
            if (prop.kind === 'door' && prop.active && Math.abs(nextPos.z - prop.z) < 0.8 && Math.abs(nextPos.x - prop.x) < 2.2) {
              nextPos.z = en.z;
            }
          }
          en.vx = dt > 0 ? (nextPos.x - en.x) / dt : 0;
          en.vz = dt > 0 ? (nextPos.z - en.z) / dt : 0;
          en.x = nextPos.x;
          en.z = nextPos.z;
        } else if (now - en.attackAt > 1100) {
          en.attackAt = now;
          const dmg = 16;
          targetPlayer.hp = Math.max(0, targetPlayer.hp - dmg);
          room.events.push({
            type: 'hurt',
            x: targetPlayer.x,
            z: targetPlayer.z,
            label: `-${dmg}`,
            dungeonId: enDungeon,
          });
          if (targetPlayer.hp <= 0) {
            targetPlayer.downed = true;
            targetPlayer.downTimer = 30;
            targetPlayer.reviveProgress = 0;
          }
        }
      }
      continue;
    }

    // Overworld Night Mob AI (burn/retreat cleanly in daylight)
    if (room.phase === 'day') {
      en.hp -= Math.max(24, en.maxHp * 0.55) * dt;
      // Retreat away from the bonfire and nearest player while dissolving in sunlight
      let fleeFromX = 0;
      let fleeFromZ = 0;
      let nearestD = Math.hypot(en.x, en.z);
      for (let pi = 0; pi < alivePlayers.length; pi++) {
        const pl = alivePlayers[pi];
        if (pl.dungeonId) continue;
        const dp = Math.hypot(en.x - pl.x, en.z - pl.z);
        if (dp < nearestD) {
          nearestD = dp;
          fleeFromX = pl.x;
          fleeFromZ = pl.z;
        }
      }
      const rx = en.x - fleeFromX;
      const rz = en.z - fleeFromZ;
      const rLen = Math.max(0.01, Math.hypot(rx, rz));
      en.vx = (rx / rLen) * 4.4;
      en.vz = (rz / rLen) * 4.4;
      en.x += en.vx * dt;
      en.z += en.vz * dt;
      en.rotY = Math.atan2(en.vx, en.vz);
      continue;
    }

    if (en.targetType !== 'hearth') {
      let anyPlayerNear = false;
      for (let pi = 0; pi < alivePlayers.length; pi++) {
        const pl = alivePlayers[pi];
        if (pl.dungeonId) continue;
        const dxp = pl.x - en.x;
        const dzp = pl.z - en.z;
        if (dxp * dxp + dzp * dzp <= 3844) {
          anyPlayerNear = true;
          break;
        }
      }
      if (!anyPlayerNear) {
        en.vx = 0;
        en.vz = 0;
        continue;
      }
    }

    const dayAggroBonus = Math.min(0.45, Math.max(0, room.dayCount - 1) * 0.08);
    let targetX = 0;
    let targetZ = 0;
    let targetKind: 'hearth' | 'player' | 'structure' = 'hearth';
    let targetPlayer: PlayerState | null = null;
    let targetStruct: StructureState | null = null;

    let bestPlayerDist = (en.targetType === 'player' ? 42 : 14) * (1 + dayAggroBonus * 0.5);
    for (const pl of alivePlayers) {
      if (pl.dungeonId) continue;
      const d = Math.hypot(pl.x - en.x, pl.z - en.z);
      if (d < bestPlayerDist) {
        bestPlayerDist = d;
        targetPlayer = pl;
      }
    }

    if (targetPlayer) {
      targetX = targetPlayer.x;
      targetZ = targetPlayer.z;
      targetKind = 'player';
    }

    for (const st of room.structures) {
      const d = Math.hypot(st.x - en.x, st.z - en.z);
      if (d < 2.2) {
        targetStruct = st;
        targetX = st.x;
        targetZ = st.z;
        targetKind = 'structure';
        break;
      }
    }

    const dx = targetX - en.x;
    const dz = targetZ - en.z;
    const dist = Math.hypot(dx, dz);
    en.rotY = Math.atan2(dx, dz);

    const stopDist = targetKind === 'hearth' ? HEARTH_RADIUS + 0.65 : 1.55;
    const baseSpeed = en.kind === 'alpha' ? 3.65 : 4.7;
    const moveSpeed = baseSpeed * (1 + Math.min(0.28, Math.max(0, room.dayCount - 1) * 0.05));

    if (dist > stopDist) {
      en.vx = (dx / dist) * moveSpeed;
      en.vz = (dz / dist) * moveSpeed;
      en.x += en.vx * dt;
      en.z += en.vz * dt;
    } else {
      en.vx = 0;
      en.vz = 0;
      const atkCooldown = Math.max(
        680,
        (en.kind === 'alpha' ? 1250 : 950) - Math.max(0, room.dayCount - 1) * 45
      );
      if (now - en.attackAt > atkCooldown) {
        en.attackAt = now;
        const baseDmg = en.kind === 'alpha' ? 18 : 10;
        const dmg = Math.round(baseDmg * (1 + dayAggroBonus));
        if (targetKind === 'structure' && targetStruct) {
          targetStruct.hp -= dmg;
          room.structuresVer += 1;
          room.events.push({ type: 'hit', x: targetStruct.x, z: targetStruct.z });
        } else if (targetKind === 'player' && targetPlayer) {
          targetPlayer.hp = Math.max(0, targetPlayer.hp - dmg);
          room.events.push({ type: 'hurt', x: targetPlayer.x, z: targetPlayer.z, label: `-${dmg}` });
          if (targetPlayer.hp <= 0) {
            targetPlayer.downed = true;
            targetPlayer.downTimer = 30;
            targetPlayer.reviveProgress = 0;
          }
        } else {
          room.hearthHp = Math.max(0, room.hearthHp - dmg);
          room.events.push({ type: 'hurt', x: 0, z: 0, label: `Ватра -${dmg}` });
        }
      }
    }
  }

  // Clean up any enemies dissolved by sunlight immediately
  room.enemies = room.enemies.filter((e) => e.hp > 0);

  // Remove destroyed structures
  const prevStructLen = room.structures.length;
  room.structures = room.structures.filter((s) => s.hp > 0);
  if (room.structures.length !== prevStructLen) {
    room.structuresVer += 1;
  }

  // Check Game Over
  const anyAliveOrRevivable = playersArr.some((p) => !p.downed || p.downTimer > 0);
  if (room.hearthHp <= 0 || !anyAliveOrRevivable) {
    room.phase = 'gameover';
  }

  // Adaptive congestion-aware delta broadcast + events
  emitRoomStateToClients(room, now, io);
  if (room.events.length > 0) {
    io.to(room.id).emit('game:events', room.events);
    room.events = [];
  }
}

async function startServer() {
  const app = express();
  const httpServer = createHttpServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
    perMessageDeflate: { threshold: 1024 },
    pingInterval: 10000,
    pingTimeout: 25000,
  });

  app.use(express.json());

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = Array.from(rooms.values())
      .filter((r) => r.players.size > 0 && r.players.size < MAX_PLAYERS_PER_ROOM)
      .map((r) => ({
        roomId: r.id,
        playerCount: r.players.size,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        dayCount: r.dayCount,
        phase: r.phase,
      }));
    res.json({ rooms: list });
  });

  io.on('connection', (socket) => {
    let currentRoomId: string | null = null;
    let currentClientId: string | null = null;

    const leaveCurrentRoom = (preserveForReconnect = false) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (room) {
        const leavingPlayer = room.players.get(socket.id);
        if (preserveForReconnect && leavingPlayer && currentClientId && room.phase !== 'gameover') {
          leavingPlayer.vx = 0;
          leavingPlayer.vz = 0;
          room.disconnectedPlayers.set(currentClientId, {
            player: leavingPlayer,
            expiresAt: Date.now() + 60_000,
          });
        }
        room.players.delete(socket.id);
        room.inputs.delete(socket.id);
        clientSyncs.delete(socket.id);
        if (room.players.size === 0) {
          room.emptySince = Date.now();
        }
        emitRoomStateToClients(room, Date.now(), io, true);
      }
      socket.leave(currentRoomId);
      currentRoomId = null;
    };

    socket.on(
      'room:join',
      (
        payload: { roomId?: string; playerName?: string; clientId?: string },
        ack?: (res: { ok: boolean; roomId?: string; playerId?: string; error?: string }) => void
      ) => {
        leaveCurrentRoom(false);

        const requestedCode = (payload?.roomId || '').trim().toUpperCase().slice(0, 8);
        const roomId = requestedCode || randomRoomCode();
        let room = rooms.get(roomId);
        if (!room) {
          room = createRoom(roomId);
        }

        const clientKey = (payload?.clientId || '').trim().slice(0, 48);
        const restored = clientKey ? room.disconnectedPlayers.get(clientKey) : undefined;
        if (restored) {
          room.disconnectedPlayers.delete(clientKey);
        }

        if (!restored && room.players.size >= MAX_PLAYERS_PER_ROOM) {
          ack?.({ ok: false, error: 'Кімната заповнена (макс. 4 гравці)' });
          return;
        }

        const slot = restored ? restored.player.slot : findAvailableSlot(room);
        const cleanName =
          (payload?.playerName || '').trim().slice(0, 16) ||
          restored?.player.name ||
          `Мандрівник ${slot + 1}`;
        const angle = (slot / MAX_PLAYERS_PER_ROOM) * Math.PI * 2;

        const player: PlayerState = restored
          ? {
              ...restored.player,
              id: socket.id,
              name: cleanName,
              vx: 0,
              vz: 0,
              ackSeq: 0,
            }
          : {
              id: socket.id,
              name: cleanName,
              slot,
              x: Math.cos(angle) * 4.5,
              z: Math.sin(angle) * 4.5,
              rotY: angle + Math.PI,
              vx: 0,
              vz: 0,
              hp: 100,
              maxHp: 100,
              hunger: 100,
              maxHunger: 100,
              wood: 6,
              stone: 4,
              berries: 2,
              inventory: createEmptyInventory(),
              activeSlot: 0,
              equippedItem: 'stone_axe',
              dungeonId: null,
              downed: false,
              downTimer: 0,
              reviveProgress: 0,
              swingAt: 0,
              tool: 'axe',
              kills: 0,
              ackSeq: 0,
            };

        if (!restored) {
          initStarterInventory(player);
        } else {
          syncPlayerInventoryMeta(player);
        }

        room.players.set(socket.id, player);
        room.inputs.set(socket.id, {
          moveX: 0,
          moveZ: 0,
          rotY: player.rotY,
          sprint: false,
          seq: 0,
          lastActionAt: 0,
        });
        clientSyncs.set(socket.id, createFreshClientSync());
        room.emptySince = null;

        currentRoomId = roomId;
        currentClientId = clientKey || null;
        socket.join(roomId);
        ack?.({ ok: true, roomId, playerId: socket.id });
        emitRoomStateToClients(room, Date.now(), io, true);
        if (!restored) {
          io.to(roomId).emit('chat:msg', {
            id: nextId('msg'),
            sender: 'Ватра',
            slot: 0,
            text: `${cleanName} приєднався до табору`,
            ts: Date.now(),
          } satisfies ChatMessage);
        }
      }
    );

    socket.on(
      'player:input',
      (data: { moveX: number; moveZ: number; rotY: number; sprint: boolean; tool?: ToolMode; seq?: number }) => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (!room) return;
        const player = room.players.get(socket.id);
        const input = room.inputs.get(socket.id);
        if (!player || !input) return;

        input.moveX = Math.max(-1, Math.min(1, Number(data.moveX) || 0));
        input.moveZ = Math.max(-1, Math.min(1, Number(data.moveZ) || 0));
        input.rotY = Number.isFinite(data.rotY) ? data.rotY : input.rotY;
        input.sprint = Boolean(data.sprint);
        if (typeof data.seq === 'number' && Number.isFinite(data.seq)) {
          input.seq = Math.max(input.seq, Math.floor(data.seq));
        }
        if (data.tool) {
          player.tool = data.tool;
        }
      }
    );

    socket.on('inventory:selectSlot', (data: { slot: number }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;

      const idx = Math.floor(Number(data?.slot));
      if (!Number.isInteger(idx) || idx < 0 || idx >= HOTBAR_SIZE) return;
      player.activeSlot = idx;
      syncPlayerInventoryMeta(player);
    });

    socket.on('inventory:move', (data: { fromSlot: number; toSlot: number }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;

      const fromIdx = Math.floor(Number(data?.fromSlot));
      const toIdx = Math.floor(Number(data?.toSlot));
      if (
        !Number.isInteger(fromIdx) ||
        !Number.isInteger(toIdx) ||
        fromIdx < 0 ||
        fromIdx >= INVENTORY_SIZE ||
        toIdx < 0 ||
        toIdx >= INVENTORY_SIZE ||
        fromIdx === toIdx
      ) {
        return;
      }

      const src = player.inventory[fromIdx];
      const dst = player.inventory[toIdx];
      if (!src) return;

      if (dst && dst.itemId === src.itemId) {
        const maxStack = ITEMS[src.itemId].maxStack;
        if (dst.count < maxStack) {
          const moveCount = Math.min(src.count, maxStack - dst.count);
          dst.count += moveCount;
          src.count -= moveCount;
          if (src.count <= 0) {
            player.inventory[fromIdx] = null;
          }
          syncPlayerInventoryMeta(player);
          return;
        }
      }

      player.inventory[toIdx] = src;
      player.inventory[fromIdx] = dst ?? null;
      syncPlayerInventoryMeta(player);
    });

    socket.on('inventory:craft', (data: { recipeId: string }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      if (!player || player.downed) return;

      const recipe = CRAFT_RECIPES.find((r) => r.id === data?.recipeId);
      if (!recipe) return;

      const hasAll = recipe.ingredients.every(
        (ing) => countItemInInventory(player.inventory, ing.itemId) >= ing.count
      );
      if (!hasAll) return;

      // Consume ingredients
      for (const ing of recipe.ingredients) {
        consumeItemFromInventory(player.inventory, ing.itemId, ing.count);
      }

      const added = addItemToInventory(player.inventory, recipe.outputItemId, recipe.outputCount);
      if (added <= 0) {
        // Refund if completely full
        for (const ing of recipe.ingredients) {
          addItemToInventory(player.inventory, ing.itemId, ing.count);
        }
        room.events.push({
          type: 'hurt',
          x: player.x,
          z: player.z,
          label: 'Немає місця!',
        });
        return;
      }

      syncPlayerInventoryMeta(player);
      const outDef = ITEMS[recipe.outputItemId];
      room.events.push({
        type: 'craft',
        x: player.x,
        z: player.z,
        label: `+${added} ${outDef.shortName}`,
      });
    });

    socket.on('inventory:use', (data?: { slot?: number }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      if (!player || player.downed) return;

      const slotIdx =
        typeof data?.slot === 'number' && Number.isInteger(data.slot)
          ? data.slot
          : player.activeSlot;

      if (slotIdx >= 0 && slotIdx < INVENTORY_SIZE) {
        const slotItem = player.inventory[slotIdx];
        if (slotItem) {
          const def = ITEMS[slotItem.itemId];
          if (def.category === 'consumable') {
            useConsumableItem(room, player, slotItem.itemId);
            return;
          }
          // If clicked on a tool/weapon/kit in hotbar, equip it
          if (slotIdx < HOTBAR_SIZE) {
            player.activeSlot = slotIdx;
            syncPlayerInventoryMeta(player);
            return;
          }
        }
      }

      // Fallback quick heal: prefer Healing Salve then Berry
      if (!useConsumableItem(room, player, 'healing_salve')) {
        useConsumableItem(room, player, 'berry');
      }
    });

    socket.on('player:action', (data: { aimX: number; aimZ: number; mode?: 'axe' | 'bow' }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      const input = room.inputs.get(socket.id);
      if (!player || !input || player.downed) return;

      const now = Date.now();
      const heldItem = player.equippedItem;

      // If holding a consumable on left-click, consume it
      if (heldItem && ITEMS[heldItem]?.category === 'consumable' && data?.mode !== 'bow') {
        if (now - input.lastActionAt < 350) return;
        input.lastActionAt = now;
        useConsumableItem(room, player, heldItem);
        return;
      }

      const wantsBow = data?.mode === 'bow' || heldItem === 'hunting_bow';
      const cooldown = wantsBow ? 440 : 370;
      if (now - input.lastActionAt < cooldown) return;
      input.lastActionAt = now;
      player.swingAt = now;

      const dxAim = Number(data?.aimX ?? Math.sin(player.rotY));
      const dzAim = Number(data?.aimZ ?? Math.cos(player.rotY));
      const aimLen = Math.max(0.001, Math.hypot(dxAim, dzAim));
      const dirX = dxAim / aimLen;
      const dirZ = dzAim / aimLen;
      player.rotY = Math.atan2(dirX, dirZ);

      if (wantsBow) {
        const hasBow = countItemInInventory(player.inventory, 'hunting_bow') > 0;
        if (!hasBow) {
          room.events.push({
            type: 'hurt',
            x: player.x,
            z: player.z,
            label: 'Скрафтіть лук (I)',
          });
          return;
        }
        if (!consumeItemFromInventory(player.inventory, 'arrow', 1)) {
          room.events.push({
            type: 'hurt',
            x: player.x,
            z: player.z,
            label: 'Немає стріл!',
          });
          return;
        }
        syncPlayerInventoryMeta(player);

        const speed = 24;
        room.projectiles.push({
          id: nextId('prj'),
          from: 'player',
          ownerId: player.id,
          x: player.x + dirX * 0.7,
          z: player.z + dirZ * 0.7,
          vx: dirX * speed,
          vz: dirZ * speed,
          damage: 28,
          ttl: 1.05,
          dungeonId: player.dungeonId ?? null,
        });
        room.events.push({
          type: 'shoot',
          x: player.x,
          z: player.z,
          dungeonId: player.dungeonId ?? null,
        });
        return;
      }

      // Melee / Harvest (damage scales with equipped item)
      const meleeDamage =
        heldItem === 'runic_axe'
          ? 48
          : heldItem === 'stone_axe'
            ? 30
            : heldItem === 'torch'
              ? 22
              : 16;

      let hitSomething = false;
      for (const en of room.enemies) {
        if ((en.dungeonId ?? null) !== (player.dungeonId ?? null)) continue;
        const ex = en.x - player.x;
        const ez = en.z - player.z;
        const d = Math.hypot(ex, ez);
        if (d <= 3.35) {
          const dot = d < 0.4 ? 1 : (ex * dirX + ez * dirZ) / d;
          if (dot > 0.1) {
            en.hp -= meleeDamage;
            hitSomething = true;
            room.events.push({
              type: 'hit',
              x: en.x,
              z: en.z,
              label: `-${meleeDamage}`,
              dungeonId: player.dungeonId ?? null,
            });
            if (en.hp <= 0) {
              room.totalKills += 1;
              player.kills += 1;
              awardEnemyLoot(room, player, en);
            }
          }
        }
      }
      if (hitSomething) return;

      // Inside Dungeon: allow smashing destructible wooden crates!
      if (player.dungeonId) {
        const dungeon = room.dungeons.get(player.dungeonId);
        if (dungeon) {
          for (const prop of dungeon.props) {
            if (prop.kind !== 'crate' || !prop.active) continue;
            if (Math.hypot(prop.x - player.x, prop.z - player.z) <= 3.2) {
              prop.hp -= meleeDamage;
              room.dungeonsVer += 1;
              room.events.push({
                type: 'harvest',
                x: prop.x,
                z: prop.z,
                label: 'Тріск!',
                dungeonId: dungeon.id,
              });
              if (prop.hp <= 0) {
                prop.active = false;
                addItemToInventory(player.inventory, 'wood', 3);
                addItemToInventory(player.inventory, 'arrow', 3);
                if (Math.random() < 0.5) addItemToInventory(player.inventory, 'berry', 2);
                syncPlayerInventoryMeta(player);
                room.events.push({
                  type: 'harvest',
                  x: prop.x,
                  z: prop.z,
                  label: '+3 Дерево +3 Стріли',
                  dungeonId: dungeon.id,
                });
              }
              return;
            }
          }
        }
        return;
      }

      // Harvest closest overworld resource node within 3.25m
      let bestRes: ResourceNodeState | null = null;
      let bestDist = 3.25;
      for (const res of room.resources) {
        if (res.respawnAt > 0) continue;
        const d = Math.hypot(res.x - player.x, res.z - player.z);
        if (d < bestDist) {
          bestDist = d;
          bestRes = res;
        }
      }
      if (bestRes) {
        const harvestPower =
          heldItem === 'runic_axe' ? 34 : heldItem === 'stone_axe' ? 22 : 12;
        bestRes.hp -= harvestPower;

        if (bestRes.kind === 'tree') {
          addItemToInventory(player.inventory, 'wood', 2);
          room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+2 Дерево' });
        } else if (bestRes.kind === 'rock') {
          addItemToInventory(player.inventory, 'stone', 2);
          room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+2 Камінь' });
        } else if (bestRes.kind === 'berry') {
          addItemToInventory(player.inventory, 'berry', 2);
          room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+2 Ягоди' });
        } else if (bestRes.kind === 'relic') {
          addItemToInventory(player.inventory, 'iron_scrap', 1);
          addItemToInventory(player.inventory, 'arrow', 2);
          room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+1 Залізо +2 Стріли' });
        }

        if (bestRes.hp <= 0) {
          if (bestRes.kind === 'tree') {
            addItemToInventory(player.inventory, 'wood', 2);
          } else if (bestRes.kind === 'rock') {
            addItemToInventory(player.inventory, 'stone', 2);
            addItemToInventory(player.inventory, 'iron_scrap', 1);
            room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+1 Залізо' });
          } else if (bestRes.kind === 'relic') {
            addItemToInventory(player.inventory, 'ancient_rune', 1);
            room.events.push({ type: 'harvest', x: bestRes.x, z: bestRes.z, label: '+1 Давня руна!' });
          }
          bestRes.respawnAt = bestRes.kind === 'relic' ? now + 75_000 : now + 26_000;
        }
        syncPlayerInventoryMeta(player);
      }
    });

    socket.on('player:stoke', () => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      if (!player || player.downed || player.dungeonId) return;

      if (Math.hypot(player.x, player.z) > 5.5) return;
      if (!consumeItemFromInventory(player.inventory, 'wood', HEARTH_FUEL_COST_WOOD)) return;

      syncPlayerInventoryMeta(player);
      room.hearthFuel = Math.min(100, room.hearthFuel + 28);
      room.hearthHp = Math.min(room.hearthMaxHp, room.hearthHp + 28);
      room.events.push({ type: 'stoke', x: 0, z: 0, label: 'Ватра розгорілась!' });
    });

    socket.on('player:eat', () => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      if (!player || player.downed) return;

      // Contextual [E] interaction priority: Dungeon Entrance / Exit / Door / Treasure Chest -> otherwise Heal/Eat
      if (!player.dungeonId) {
        const entrance = room.landmarks.find(
          (lm) => lm.kind === 'dungeon' && Math.hypot(lm.x - player.x, lm.z - player.z) <= 3.8
        );
        if (entrance) {
          ensureDungeonInstance(room, entrance);
          player.dungeonId = entrance.id;
          player.x = 0;
          player.z = 1.6;
          player.vx = 0;
          player.vz = 0;
          player.rotY = Math.PI;
          room.dungeonsVer += 1;
          room.events.push({
            type: 'wave',
            x: 0,
            z: 0,
            label: 'Вхід у підземелля',
            dungeonId: entrance.id,
          });
          return;
        }
      } else {
        const dungeon = room.dungeons.get(player.dungeonId);
        if (dungeon) {
          const exitProp = dungeon.props.find(
            (p) => p.kind === 'exit' && Math.hypot(p.x - player.x, p.z - player.z) <= 3.4
          );
          if (exitProp) {
            player.dungeonId = null;
            player.x = dungeon.entranceX + 2.4;
            player.z = dungeon.entranceZ + 2.4;
            player.vx = 0;
            player.vz = 0;
            room.dungeonsVer += 1;
            room.events.push({
              type: 'revive',
              x: player.x,
              z: player.z,
              label: 'Повернення на поверхню',
              dungeonId: null,
            });
            return;
          }

          const doorProp = dungeon.props.find(
            (p) =>
              p.kind === 'door' &&
              p.active &&
              Math.hypot(p.x - player.x, p.z - player.z) <= 3.2
          );
          if (doorProp) {
            const hallEnemiesAlive = room.enemies.some(
              (en) => en.dungeonId === dungeon.id && en.z > -27.5
            );
            if (consumeItemFromInventory(player.inventory, 'dungeon_key', 1) || !hallEnemiesAlive) {
              doorProp.locked = false;
              doorProp.active = false;
              room.dungeonsVer += 1;
              syncPlayerInventoryMeta(player);
              room.events.push({
                type: 'build',
                x: doorProp.x,
                z: doorProp.z,
                label: 'Двері відчинено!',
                dungeonId: dungeon.id,
              });
            } else {
              room.events.push({
                type: 'hurt',
                x: doorProp.x,
                z: doorProp.z,
                label: 'Потрібен Ключ або перемогти варту!',
                dungeonId: dungeon.id,
              });
            }
            return;
          }

          const chestProp = dungeon.props.find(
            (p) =>
              p.kind === 'chest' &&
              !p.opened &&
              Math.hypot(p.x - player.x, p.z - player.z) <= 3.4
          );
          if (chestProp) {
            chestProp.opened = true;
            room.dungeonsVer += 1;
            if (countItemInInventory(player.inventory, 'runic_axe') === 0) {
              addItemToInventory(player.inventory, 'runic_axe', 1);
            }
            addItemToInventory(player.inventory, 'ember_heart', 1);
            addItemToInventory(player.inventory, 'ancient_rune', 2);
            addItemToInventory(player.inventory, 'iron_scrap', 3);
            addItemToInventory(player.inventory, 'arrow', 10);
            syncPlayerInventoryMeta(player);
            room.events.push({
              type: 'craft',
              x: chestProp.x,
              z: chestProp.z,
              label: 'Скарб! +Рунічна сокира +Серце ватри',
              dungeonId: dungeon.id,
            });
            return;
          }
        }
      }

      if (!useConsumableItem(room, player, 'healing_salve')) {
        useConsumableItem(room, player, 'berry');
      }
    });

    socket.on('player:build', (data: { kind: StructureKind; x: number; z: number; rotY: number }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room || room.phase === 'gameover') return;
      const player = room.players.get(socket.id);
      if (!player || player.downed) return;

      const cost = STRUCTURE_COSTS[data.kind];
      if (!cost) return;

      const bx = Number(data.x);
      const bz = Number(data.z);
      if (!Number.isFinite(bx) || !Number.isFinite(bz)) return;
      if (Math.hypot(bx - player.x, bz - player.z) > 8.5) return;
      if (Math.hypot(bx, bz) < HEARTH_RADIUS + 1.5) return;

      const overlaps = room.structures.some((s) => Math.hypot(s.x - bx, s.z - bz) < 2.1);
      if (overlaps) return;

      const kitItemId: ItemId =
        data.kind === 'wall' ? 'wall_kit' : data.kind === 'tower' ? 'tower_kit' : 'tent_kit';

      if (!consumeItemFromInventory(player.inventory, kitItemId, 1)) {
        // Fallback: allow building directly if player carries raw materials
        if (
          countItemInInventory(player.inventory, 'wood') < cost.wood ||
          countItemInInventory(player.inventory, 'stone') < cost.stone
        ) {
          room.events.push({
            type: 'hurt',
            x: player.x,
            z: player.z,
            label: 'Потрібні ресурси або набір!',
          });
          return;
        }
        consumeItemFromInventory(player.inventory, 'wood', cost.wood);
        consumeItemFromInventory(player.inventory, 'stone', cost.stone);
      }

      syncPlayerInventoryMeta(player);
      room.structures.push({
        id: nextId('st'),
        kind: data.kind,
        x: bx,
        z: bz,
        rotY: Number(data.rotY) || 0,
        hp: cost.hp,
        maxHp: cost.hp,
        ownerId: player.id,
        lastFireAt: 0,
      });
      room.structuresVer += 1;
      room.events.push({ type: 'build', x: bx, z: bz, label: cost.label });
    });

    socket.on('player:ping', (data: { x: number; z: number; label?: string }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;
      room.pings.push({
        id: nextId('ping'),
        playerId: player.id,
        playerName: player.name,
        slot: player.slot,
        x: Number(data.x) || player.x,
        z: Number(data.z) || player.z,
        label: (data.label || 'Сюди!').slice(0, 24),
        expiresAt: Date.now() + 6000,
      });
      room.pingsVer += 1;
    });

    socket.on(
      'map:addWaypoint',
      (data: { x: number; z: number; kind?: WaypointKind; label?: string }) => {
        if (!currentRoomId) return;
        const room = rooms.get(currentRoomId);
        if (!room) return;
        const player = room.players.get(socket.id);
        if (!player) return;

        const wx = Number(data?.x);
        const wz = Number(data?.z);
        if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;

        const validKind: WaypointKind =
          data?.kind === 'resource' ||
          data?.kind === 'danger' ||
          data?.kind === 'dungeon' ||
          data?.kind === 'pin'
            ? data.kind
            : 'pin';
        const defaultLabels: Record<WaypointKind, string> = {
          pin: 'Мітка',
          resource: 'Ресурси',
          danger: 'Небезпека',
          dungeon: 'Руїни',
        };
        const label =
          (data?.label || '').trim().slice(0, 20) || defaultLabels[validKind];

        if (room.waypoints.length >= 24) {
          room.waypoints.shift();
        }
        room.waypoints.push({
          id: nextId('wp'),
          playerId: player.id,
          playerName: player.name,
          slot: player.slot,
          kind: validKind,
          x: Math.round(wx * 10) / 10,
          z: Math.round(wz * 10) / 10,
          label,
        });
        room.waypointsVer += 1;
      }
    );

    socket.on('map:removeWaypoint', (data: { id: string }) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const prevLen = room.waypoints.length;
      room.waypoints = room.waypoints.filter((w) => w.id !== data?.id);
      if (room.waypoints.length !== prevLen) {
        room.waypointsVer += 1;
      }
    });

    socket.on('chat:send', (text: string) => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      const player = room.players.get(socket.id);
      if (!player) return;
      const clean = String(text || '').trim().slice(0, 120);
      if (!clean) return;
      io.to(currentRoomId).emit('chat:msg', {
        id: nextId('msg'),
        sender: player.name,
        slot: player.slot,
        text: clean,
        ts: Date.now(),
      } satisfies ChatMessage);
    });

    socket.on('game:restart', () => {
      if (!currentRoomId) return;
      const room = rooms.get(currentRoomId);
      if (!room) return;
      resetRoom(room);
      emitRoomStateToClients(room, Date.now(), io, true);
    });

    socket.on('room:leave', () => {
      leaveCurrentRoom(false);
    });

    socket.on('disconnect', () => {
      leaveCurrentRoom(true);
    });
  });

  // 20Hz authoritative simulation tick
  let lastTick = Date.now();
  setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.1, (now - lastTick) / 1000);
    lastTick = now;
    for (const room of rooms.values()) {
      tickRoom(room, dt, now, io);
    }
  }, 50);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const PORT = 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Vatra Co-op Survival server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
