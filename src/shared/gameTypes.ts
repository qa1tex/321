export type PhaseType = 'day' | 'night' | 'gameover';

export type ResourceKind = 'tree' | 'rock' | 'berry' | 'relic';

export type StructureKind = 'wall' | 'tower' | 'tent';

export type LandmarkKind = 'ruin' | 'camp' | 'dungeon';

export type BiomeKind =
  | 'clearing'
  | 'pine_forest'
  | 'rocky_highland'
  | 'meadow_ruins'
  | 'hostile_camp';

export type EnemyKind = 'wolf' | 'alpha' | 'skeleton' | 'spirit';

export type ToolMode = 'axe' | 'bow' | 'torch' | 'build_wall' | 'build_tower' | 'build_tent';

export type CameraPreset = 'firstperson' | 'tactical' | 'close';

export type GraphicsQuality = 'low' | 'medium' | 'high';

export type ItemCategory =
  | 'tool'
  | 'weapon'
  | 'structure'
  | 'consumable'
  | 'resource'
  | 'ammo';

export type ItemId =
  | 'wood'
  | 'stone'
  | 'berry'
  | 'wolf_pelt'
  | 'fang'
  | 'iron_scrap'
  | 'ancient_rune'
  | 'dungeon_key'
  | 'ember_heart'
  | 'arrow'
  | 'stone_axe'
  | 'runic_axe'
  | 'hunting_bow'
  | 'torch'
  | 'healing_salve'
  | 'wall_kit'
  | 'tower_kit'
  | 'tent_kit';

export type CraftCategory = 'all' | 'tools' | 'weapons' | 'structures' | 'consumables';

export interface ItemDefinition {
  id: ItemId;
  name: string;
  shortName: string;
  desc: string;
  category: ItemCategory;
  categoryLabel: string;
  maxStack: number;
  color: string;
  stats: string[];
  damage?: number;
  healHp?: number;
  healHunger?: number;
  lightRadius?: number;
  structureKind?: StructureKind;
  toolMode?: ToolMode;
}

export interface InventorySlot {
  itemId: ItemId;
  count: number;
}

export interface CraftRecipe {
  id: string;
  category: Exclude<CraftCategory, 'all'>;
  outputItemId: ItemId;
  outputCount: number;
  ingredients: { itemId: ItemId; count: number }[];
}

export const HOTBAR_SIZE = 6;
export const INVENTORY_SIZE = 24; // 0..5 hotbar, 6..23 backpack grid (6x3)

export const ITEMS: Record<ItemId, ItemDefinition> = {
  stone_axe: {
    id: 'stone_axe',
    name: "Кам'яна сокира",
    shortName: 'Сокира',
    desc: 'Надійна північна сокира для рубки дерев, дроблення каменю та ближнього бою.',
    category: 'tool',
    categoryLabel: 'Інструмент',
    maxStack: 1,
    color: '#cbd5e1',
    stats: ['Шкода в бою: 30', 'Збір ресурсів: 22/удар', 'Дальність: 3.3 м'],
    damage: 30,
    toolMode: 'axe',
  },
  hunting_bow: {
    id: 'hunting_bow',
    name: 'Мисливський лук',
    shortName: 'Лук',
    desc: 'Гнучкий тисовий лук для точних пострілів здалеку. Потребує стріл у наплічнику.',
    category: 'weapon',
    categoryLabel: 'Зброя',
    maxStack: 1,
    color: '#fbbf24',
    stats: ['Шкода стріли: 28', 'Швидкість польоту: 24 м/с', 'Боєприпаси: Стріли'],
    damage: 28,
    toolMode: 'bow',
  },
  torch: {
    id: 'torch',
    name: 'Смолоскип',
    shortName: 'Смолоскип',
    desc: 'Просочений смолою факел. Розганяє нічну темряву та обпікає хижаків у бою.',
    category: 'tool',
    categoryLabel: 'Освітлення',
    maxStack: 1,
    color: '#ff8c38',
    stats: ['Радіус світла: 16 м', 'Вогняна шкода: 22', 'Захист від нічної темряви'],
    damage: 22,
    lightRadius: 16,
    toolMode: 'torch',
  },
  arrow: {
    id: 'arrow',
    name: 'Мисливські стріли',
    shortName: 'Стріли',
    desc: 'Загострені стріли з кременевим наконечником для мисливського лука.',
    category: 'ammo',
    categoryLabel: 'Боєприпаси',
    maxStack: 64,
    color: '#fcd34d',
    stats: ['Додаткова пробивна дія', 'Макс. стос: 64'],
  },
  healing_salve: {
    id: 'healing_salve',
    name: 'Цілюща мазь',
    shortName: 'Мазь',
    desc: 'Трав’яний бальзам північних знахарів. Швидко затягує рани та відновлює сили.',
    category: 'consumable',
    categoryLabel: 'Зілля',
    maxStack: 16,
    color: '#34d399',
    stats: ['Здоров’я: +55 HP', 'Ситість: +25%', 'Миттєве застосування'],
    healHp: 55,
    healHunger: 25,
  },
  berry: {
    id: 'berry',
    name: 'Лісові ягоди',
    shortName: 'Ягоди',
    desc: 'Стигла лісова журавлина й брусниця. Втамовує голод та трохи відновлює сили.',
    category: 'consumable',
    categoryLabel: 'Їжа',
    maxStack: 64,
    color: '#fb7185',
    stats: ['Здоров’я: +24 HP', 'Ситість: +38%', 'Інгредієнт для мазі'],
    healHp: 24,
    healHunger: 38,
  },
  wall_kit: {
    id: 'wall_kit',
    name: "Дерев'яний частокіл",
    shortName: 'Частокіл',
    desc: 'Готові загострені колоди для зведення міцного оборонного частоколу.',
    category: 'structure',
    categoryLabel: 'Споруда',
    maxStack: 10,
    color: '#c98a55',
    stats: ['Міцність споруди: 140 HP', 'Блокує вовків і альф'],
    structureKind: 'wall',
    toolMode: 'build_wall',
  },
  tower_kit: {
    id: 'tower_kit',
    name: 'Вежа-смолоскип',
    shortName: 'Вежа',
    desc: 'Автоматична сторожова вежа, що вражає ворогів вогняними зарядами.',
    category: 'structure',
    categoryLabel: 'Споруда',
    maxStack: 10,
    color: '#f59e0b',
    stats: ['Міцність споруди: 110 HP', 'Шкода вогню: 24', 'Радіус: 14.5 м'],
    structureKind: 'tower',
    toolMode: 'build_tower',
  },
  tent_kit: {
    id: 'tent_kit',
    name: 'Намет-лікарня',
    shortName: 'Намет',
    desc: 'Утеплене укриття, яке поступово лікує всіх союзників поблизу.',
    category: 'structure',
    categoryLabel: 'Споруда',
    maxStack: 10,
    color: '#6ee7b7',
    stats: ['Міцність споруди: 120 HP', 'Лікування: +4.5 HP/с', 'Радіус: 5.5 м'],
    structureKind: 'tent',
    toolMode: 'build_tent',
  },
  wood: {
    id: 'wood',
    name: 'Деревина',
    shortName: 'Дерево',
    desc: 'Міцні соснові колоди. Основне паливо для ватри та матеріал для крафту.',
    category: 'resource',
    categoryLabel: 'Матеріал',
    maxStack: 64,
    color: '#d99b56',
    stats: ['Паливо для ватри (F)', 'Базовий ресурс крафту'],
  },
  stone: {
    id: 'stone',
    name: 'Камінь',
    shortName: 'Камінь',
    desc: 'Колотий північний граніт для лез інструментів, наконечників і фундаментів.',
    category: 'resource',
    categoryLabel: 'Матеріал',
    maxStack: 64,
    color: '#94a3b8',
    stats: ['Ресурс для інструментів і веж'],
  },
  wolf_pelt: {
    id: 'wolf_pelt',
    name: 'Вовча шкура',
    shortName: 'Шкура',
    desc: 'Густе хутро північного вовка. Цінується для спорядження й знахарських сумішей.',
    category: 'resource',
    categoryLabel: 'Здобич',
    maxStack: 64,
    color: '#a89f91',
    stats: ['Трофей з хижаків', 'Використовується у крафті'],
  },
  fang: {
    id: 'fang',
    name: 'Ікло хижака',
    shortName: 'Ікло',
    desc: 'Гостре вовче ікло. Ідеально підходить для зазубрених мисливських стріл.',
    category: 'resource',
    categoryLabel: 'Здобич',
    maxStack: 64,
    color: '#e2e8f0',
    stats: ['Трофей з хижаків', 'Крафт бойових стріл'],
  },
  iron_scrap: {
    id: 'iron_scrap',
    name: 'Уламок заліза',
    shortName: 'Залізо',
    desc: 'Рідкісна залізна руда й уламки з давніх руїн та ворожих таборів.',
    category: 'resource',
    categoryLabel: 'Лут руїн',
    maxStack: 64,
    color: '#7dd3fc',
    stats: ['Знахідка в скелях і таборах'],
  },
  ancient_rune: {
    id: 'ancient_rune',
    name: 'Давня руна',
    shortName: 'Руна',
    desc: 'Таємничий різьблений камінь з покинутих руїн. Містить іскру предків.',
    category: 'resource',
    categoryLabel: 'Артефакт',
    maxStack: 32,
    color: '#38bdf8',
    stats: ['Рідкісний артефакт руїн та Альф', 'Посилює крафт мазей та зброї'],
  },
  runic_axe: {
    id: 'runic_axe',
    name: 'Рунічна сокира',
    shortName: 'Рун. сокира',
    desc: 'Викувана в глибинах склепів сокира з рунічним лезом. Розтинає нежить і броню.',
    category: 'weapon',
    categoryLabel: 'Рідкісна зброя',
    maxStack: 1,
    color: '#38bdf8',
    stats: ['Шкода в бою: 48', 'Збір ресурсів: 34/удар', 'Скарб підземель'],
    damage: 48,
    toolMode: 'axe',
  },
  dungeon_key: {
    id: 'dungeon_key',
    name: 'Ключ склепу',
    shortName: 'Ключ',
    desc: 'Важкий залізний ключ, що відмикає замкнені двері в глибинах підземель.',
    category: 'resource',
    categoryLabel: 'Ключ',
    maxStack: 10,
    color: '#fbbf24',
    stats: ['Відмикає двері підземелля (E)'],
  },
  ember_heart: {
    id: 'ember_heart',
    name: 'Серце ватри',
    shortName: 'Серце ватри',
    desc: 'Палаюча серцевина стародавнього вогню. Підсилює максимальну міцність та паливо Ватри.',
    category: 'consumable',
    categoryLabel: 'Посилення Ватри',
    maxStack: 8,
    color: '#ff6b2b',
    stats: ['Вогнище: +45 Макс. HP і +50 палива', 'Гравець: +40 HP', 'Використати (E)'],
    healHp: 40,
    healHunger: 20,
  },
};

export const CRAFT_RECIPES: CraftRecipe[] = [
  {
    id: 'craft_stone_axe',
    category: 'tools',
    outputItemId: 'stone_axe',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 3 },
      { itemId: 'stone', count: 2 },
    ],
  },
  {
    id: 'craft_torch',
    category: 'tools',
    outputItemId: 'torch',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 2 },
      { itemId: 'stone', count: 1 },
    ],
  },
  {
    id: 'craft_hunting_bow',
    category: 'weapons',
    outputItemId: 'hunting_bow',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 4 },
      { itemId: 'stone', count: 2 },
    ],
  },
  {
    id: 'craft_arrows',
    category: 'weapons',
    outputItemId: 'arrow',
    outputCount: 8,
    ingredients: [
      { itemId: 'wood', count: 2 },
      { itemId: 'stone', count: 1 },
    ],
  },
  {
    id: 'craft_fang_arrows',
    category: 'weapons',
    outputItemId: 'arrow',
    outputCount: 14,
    ingredients: [
      { itemId: 'wood', count: 1 },
      { itemId: 'fang', count: 1 },
    ],
  },
  {
    id: 'craft_wall_kit',
    category: 'structures',
    outputItemId: 'wall_kit',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 4 },
      { itemId: 'stone', count: 1 },
    ],
  },
  {
    id: 'craft_tower_kit',
    category: 'structures',
    outputItemId: 'tower_kit',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 6 },
      { itemId: 'stone', count: 4 },
    ],
  },
  {
    id: 'craft_tent_kit',
    category: 'structures',
    outputItemId: 'tent_kit',
    outputCount: 1,
    ingredients: [
      { itemId: 'wood', count: 5 },
      { itemId: 'stone', count: 2 },
    ],
  },
  {
    id: 'craft_healing_salve',
    category: 'consumables',
    outputItemId: 'healing_salve',
    outputCount: 1,
    ingredients: [
      { itemId: 'berry', count: 2 },
      { itemId: 'wood', count: 1 },
    ],
  },
  {
    id: 'craft_rune_salve',
    category: 'consumables',
    outputItemId: 'healing_salve',
    outputCount: 3,
    ingredients: [
      { itemId: 'berry', count: 2 },
      { itemId: 'wolf_pelt', count: 1 },
    ],
  },
];

export function createEmptyInventory(): (InventorySlot | null)[] {
  return Array.from({ length: INVENTORY_SIZE }, () => null);
}

export function countItemInInventory(
  inv: (InventorySlot | null)[],
  itemId: ItemId
): number {
  let total = 0;
  for (const s of inv) {
    if (s && s.itemId === itemId) total += s.count;
  }
  return total;
}

export function addItemToInventory(
  inv: (InventorySlot | null)[],
  itemId: ItemId,
  amount: number
): number {
  let remaining = amount;
  const maxStack = ITEMS[itemId].maxStack;

  // Fill existing stacks first
  for (let i = 0; i < inv.length && remaining > 0; i++) {
    const slot = inv[i];
    if (slot && slot.itemId === itemId && slot.count < maxStack) {
      const add = Math.min(remaining, maxStack - slot.count);
      slot.count += add;
      remaining -= add;
    }
  }

  // Place into empty slots (prefer backpack 6..23 for pure materials/loot, or hotbar 0..5 for tools/weapons/kits/consumables)
  const preferBackpack = ITEMS[itemId].category === 'resource' || ITEMS[itemId].category === 'ammo';
  const order: number[] = [];
  if (preferBackpack) {
    for (let i = HOTBAR_SIZE; i < inv.length; i++) order.push(i);
    for (let i = 0; i < HOTBAR_SIZE; i++) order.push(i);
  } else {
    for (let i = 0; i < inv.length; i++) order.push(i);
  }

  for (const idx of order) {
    if (remaining <= 0) break;
    if (!inv[idx]) {
      const add = Math.min(remaining, maxStack);
      inv[idx] = { itemId, count: add };
      remaining -= add;
    }
  }

  return amount - remaining;
}

export function consumeItemFromInventory(
  inv: (InventorySlot | null)[],
  itemId: ItemId,
  amount: number
): boolean {
  if (countItemInInventory(inv, itemId) < amount) return false;
  let remaining = amount;
  for (let i = inv.length - 1; i >= 0 && remaining > 0; i--) {
    const slot = inv[i];
    if (slot && slot.itemId === itemId) {
      const take = Math.min(remaining, slot.count);
      slot.count -= take;
      remaining -= take;
      if (slot.count <= 0) {
        inv[i] = null;
      }
    }
  }
  return true;
}

export function deriveToolModeFromItem(itemId: ItemId | null): ToolMode {
  if (!itemId) return 'axe';
  return ITEMS[itemId]?.toolMode ?? 'axe';
}

export interface Vec2 {
  x: number;
  z: number;
}

export interface PlayerState {
  id: string;
  name: string;
  slot: number; // 0..3 color slot
  x: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  hunger: number;
  maxHunger: number;
  wood: number;
  stone: number;
  berries: number;
  inventory: (InventorySlot | null)[];
  activeSlot: number; // 0..5
  equippedItem: ItemId | null;
  dungeonId: string | null;
  downed: boolean;
  downTimer: number;
  reviveProgress: number;
  swingAt: number; // timestamp of last melee/bow action
  tool: ToolMode;
  kills: number;
  ackSeq?: number;
}

export interface ResourceNodeState {
  id: string;
  kind: ResourceKind;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  scale: number;
  respawnAt: number; // 0 when active, timestamp when depleted
}

export interface StructureState {
  id: string;
  kind: StructureKind;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  ownerId: string;
  lastFireAt: number;
}

export interface LandmarkState {
  id: string;
  kind: LandmarkKind;
  x: number;
  z: number;
  rotY: number;
  scale: number;
}

export type DungeonPropKind =
  | 'crate'
  | 'spike_trap'
  | 'arrow_trap'
  | 'door'
  | 'chest'
  | 'torch'
  | 'exit';

export interface DungeonRoomRect {
  x: number;
  z: number;
  w: number;
  d: number;
  kind: 'entry' | 'corridor' | 'hall' | 'vault';
}

export interface DungeonPropState {
  id: string;
  kind: DungeonPropKind;
  x: number;
  z: number;
  rotY: number;
  hp: number;
  maxHp: number;
  active: boolean;
  locked?: boolean;
  opened?: boolean;
  triggeredAt: number;
}

export interface DungeonInstanceState {
  id: string;
  name: string;
  entranceX: number;
  entranceZ: number;
  rooms: DungeonRoomRect[];
  props: DungeonPropState[];
}

export interface EnemyState {
  id: string;
  kind: EnemyKind;
  x: number;
  z: number;
  vx?: number;
  vz?: number;
  rotY: number;
  hp: number;
  maxHp: number;
  targetType: 'player' | 'hearth';
  attackAt: number;
  dungeonId?: string | null;
}

export interface ProjectileState {
  id: string;
  from: 'player' | 'tower' | 'enemy' | 'trap';
  ownerId: string;
  x: number;
  z: number;
  vx: number;
  vz: number;
  damage: number;
  ttl: number;
  dungeonId?: string | null;
}

export interface PingState {
  id: string;
  playerId: string;
  playerName: string;
  slot: number;
  x: number;
  z: number;
  label: string;
  expiresAt: number;
}

export type WaypointKind = 'pin' | 'resource' | 'danger' | 'dungeon';

export interface WaypointState {
  id: string;
  playerId: string;
  playerName: string;
  slot: number;
  kind: WaypointKind;
  x: number;
  z: number;
  label: string;
}

export interface ChatMessage {
  id: string;
  sender: string;
  slot: number;
  text: string;
  ts: number;
}

export interface GameSnapshot {
  roomId: string;
  dayCount: number;
  phase: PhaseType;
  phaseTimeLeft: number; // seconds
  phaseDuration: number;
  hearthHp: number;
  hearthMaxHp: number;
  hearthFuel: number; // 0..100
  players: PlayerState[];
  resources: ResourceNodeState[];
  structures: StructureState[];
  landmarks: LandmarkState[];
  dungeons: DungeonInstanceState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  pings: PingState[];
  waypoints: WaypointState[];
  exploredCells: string[];
  totalKills: number;
  startedAt: number;
  serverTime?: number;
}

export interface CompactPlayerState {
  id: string;
  name: string;
  slot: number;
  x: number;
  z: number;
  rotY: number;
  vx: number;
  vz: number;
  hp: number;
  maxHp: number;
  hunger: number;
  maxHunger: number;
  wood: number;
  stone: number;
  berries: number;
  inventory?: (InventorySlot | null)[];
  activeSlot: number;
  equippedItem: ItemId | null;
  dungeonId: string | null;
  downed: boolean;
  downTimer: number;
  reviveProgress: number;
  swingAt: number;
  tool: ToolMode;
  kills: number;
  ackSeq?: number;
}

export interface GameDeltaSnapshot {
  roomId: string;
  dayCount: number;
  phase: PhaseType;
  phaseTimeLeft: number;
  phaseDuration: number;
  hearthHp: number;
  hearthMaxHp: number;
  hearthFuel: number;
  players: CompactPlayerState[];
  resourcesUpsert?: ResourceNodeState[];
  resourcesRemoved?: string[];
  structures?: StructureState[];
  landmarksAdded?: LandmarkState[];
  dungeons?: DungeonInstanceState[];
  enemies: EnemyState[];
  projectiles: ProjectileState[];
  pings?: PingState[];
  waypoints?: WaypointState[];
  exploredAdded?: string[];
  totalKills: number;
  startedAt: number;
  serverTime?: number;
}

export interface RoomSummary {
  roomId: string;
  playerCount: number;
  maxPlayers: number;
  dayCount: number;
  phase: PhaseType;
}

export interface GameEvent {
  type:
    | 'hit'
    | 'harvest'
    | 'build'
    | 'stoke'
    | 'shoot'
    | 'heal'
    | 'revive'
    | 'wave'
    | 'hurt'
    | 'craft';
  x: number;
  z: number;
  label?: string;
  dungeonId?: string | null;
}

export const CHUNK_SIZE = 28;
export const MAP_CELL_SIZE = 10;
export const MAP_REVEAL_RADIUS = 19;
export const HEARTH_RADIUS = 2.1;
export const DAY_DURATION = 600;
export const NIGHT_DURATION = 420;
export const MAX_PLAYERS_PER_ROOM = 4;

export function isDuskPhase(phase: string, phaseTimeLeft: number, phaseDuration: number): boolean {
  return phase === 'day' && phaseTimeLeft < Math.min(45, phaseDuration * 0.15);
}

export const PLAYER_COLORS = [
  '#c9713b', // Weathered Amber / Copper
  '#457b65', // Nordic Pine
  '#4f6f91', // Fjord Slate Blue
  '#9e484d', // Muted Crimson
] as const;

export const STRUCTURE_COSTS: Record<
  StructureKind,
  { wood: number; stone: number; hp: number; label: string; desc: string }
> = {
  wall: {
    wood: 4,
    stone: 1,
    hp: 140,
    label: 'Частокіл',
    desc: 'Блокує ворогів і затримує хвилі',
  },
  tower: {
    wood: 6,
    stone: 4,
    hp: 110,
    label: 'Вежа-смолоскип',
    desc: 'Стріляє вогняними зарядами по ворогах',
  },
  tent: {
    wood: 5,
    stone: 2,
    hp: 120,
    label: 'Намет-лікарня',
    desc: 'Повільно лікує гравців поруч',
  },
};

export const HEARTH_FUEL_COST_WOOD = 2;

export function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

export function noise2(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm2(x: number, z: number): number {
  return (
    noise2(x, z) * 0.58 +
    noise2(x * 2.07 + 13.1, z * 2.07 - 7.3) * 0.28 +
    noise2(x * 4.21 - 5.4, z * 4.21 + 19.2) * 0.14
  );
}

/**
 * Deterministic biome classification across the infinite seamless world.
 */
export function biomeAt(x: number, z: number): BiomeKind {
  const dist = Math.hypot(x, z);
  if (dist < 14) return 'clearing';

  const cx = Math.round(x / CHUNK_SIZE);
  const cz = Math.round(z / CHUNK_SIZE);
  const h = hash2(cx * 17.3 + 4.1, cz * 29.7 - 8.9);

  if (dist > 34 && h > 0.87) return 'hostile_camp';
  if (dist > 24 && h > 0.72) return 'meadow_ruins';

  const ridge = fbm2(x * 0.018 + 31.7, z * 0.018 - 19.4);
  if (ridge > 0.57) return 'rocky_highland';
  return 'pine_forest';
}

export function chunkBiome(cx: number, cz: number): BiomeKind {
  if (cx === 0 && cz === 0) return 'clearing';
  return biomeAt(cx * CHUNK_SIZE, cz * CHUNK_SIZE);
}

/**
 * Deterministic infinite terrain elevation shared between server and 3D client
 * so every tree, boulder, player, landmark, and structure sits flush on the ground.
 */
export function groundHeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  // Keep central bonfire camp smooth & flat within R < 9
  const clearingBlend = Math.max(0, Math.min(1, (dist - 8) / 14));
  const broad =
    (fbm2(x * 0.016 + 7.2, z * 0.016 - 3.8) - 0.5) * 4.8 +
    Math.sin(x * 0.045) * Math.cos(z * 0.045) * 0.85;
  const ridge = Math.max(0, fbm2(x * 0.022 + 31.7, z * 0.022 - 19.4) - 0.56) * 11.5;
  const micro = Math.sin(x * 0.21 + z * 0.17) * 0.16;
  return (broad + ridge + micro) * clearingBlend;
}

/**
 * Infinite dirt trails radiating outward from the central bonfire and winding through valleys.
 */
export function pathWeightAt(x: number, z: number): number {
  const dist = Math.hypot(x, z);
  if (dist < 4.5) return 1;

  const angle = Math.atan2(z, x);
  const trailAngles = [0.25, 1.85, -1.25, -2.75];
  let best = 0;
  for (const baseA of trailAngles) {
    const wander = Math.sin(dist * 0.12 + baseA * 2) * 0.26;
    let diff = Math.abs(angle - (baseA + wander));
    if (diff > Math.PI) diff = Math.PI * 2 - diff;
    const arcDist = diff * dist;
    const width = 1.65 + Math.sin(dist * 0.22) * 0.25;
    const fade = Math.max(0.22, 1 - Math.max(0, dist - 28) / 120);
    const w = Math.max(0, 1 - arcDist / width) * fade;
    if (w > best) best = w;
  }
  return best;
}

export function pushOutOfCircle(
  px: number,
  pz: number,
  cx: number,
  cz: number,
  minDist: number
): { x: number; z: number } {
  const dx = px - cx;
  const dz = pz - cz;
  const d = Math.hypot(dx, dz);
  if (d < minDist) {
    if (d < 0.001) return { x: cx + minDist, z: cz };
    const s = minDist / d;
    return { x: cx + dx * s, z: cz + dz * s };
  }
  return { x: px, z: pz };
}

export function clampToDungeonRooms(
  roomsRects: readonly DungeonRoomRect[],
  x: number,
  z: number,
  margin: number
): { x: number; z: number } {
  let bestX = x;
  let bestZ = z;
  let bestDistSq = Infinity;

  for (const r of roomsRects) {
    const minX = r.x - r.w / 2 + margin;
    const maxX = r.x + r.w / 2 - margin;
    const minZ = r.z - r.d / 2 + margin;
    const maxZ = r.z + r.d / 2 - margin;
    if (x >= minX && x <= maxX && z >= minZ && z <= maxZ) {
      return { x, z };
    }
    const cx = Math.max(minX, Math.min(maxX, x));
    const cz = Math.max(minZ, Math.min(maxZ, z));
    const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestX = cx;
      bestZ = cz;
    }
  }
  return { x: bestX, z: bestZ };
}

/**
 * Shared deterministic player movement + collision solver used by both
 * authoritative server ticks and client-side prediction.
 */
export function stepPlayerMovement(
  px: number,
  pz: number,
  moveX: number,
  moveZ: number,
  sprint: boolean,
  hunger: number,
  dt: number,
  dungeon: DungeonInstanceState | undefined,
  resources: readonly ResourceNodeState[],
  structures: readonly StructureState[]
): { x: number; z: number; vx: number; vz: number } {
  let x = px;
  let z = pz;
  let vx = 0;
  let vz = 0;

  const len = Math.hypot(moveX, moveZ);
  const speed = sprint && hunger > 15 ? 8.6 : 6.4;
  if (len > 0.05) {
    const nx = moveX / Math.max(1, len);
    const nz = moveZ / Math.max(1, len);
    vx = nx * speed;
    vz = nz * speed;
    x += vx * dt;
    z += vz * dt;
  }

  if (dungeon) {
    let pos = clampToDungeonRooms(dungeon.rooms, x, z, 0.55);
    for (const prop of dungeon.props) {
      if (prop.kind === 'door' && prop.active) {
        if (Math.abs(pos.z - prop.z) < 0.7 && Math.abs(pos.x - prop.x) < 2.2) {
          pos.z = pos.z >= prop.z ? prop.z + 0.72 : prop.z - 0.72;
        }
      } else if (prop.kind === 'crate' && prop.active) {
        pos = pushOutOfCircle(pos.x, pos.z, prop.x, prop.z, 0.92);
      } else if (prop.kind === 'chest') {
        pos = pushOutOfCircle(pos.x, pos.z, prop.x, prop.z, 1.0);
      }
    }
    return { x: pos.x, z: pos.z, vx, vz };
  }

  let pos = pushOutOfCircle(x, z, 0, 0, HEARTH_RADIUS + 0.55);
  for (const res of resources) {
    if (res.respawnAt === 0 && res.kind !== 'berry') {
      if (Math.abs(res.x - pos.x) > 3 || Math.abs(res.z - pos.z) > 3) continue;
      const rad = res.kind === 'tree' ? 0.9 : res.kind === 'relic' ? 1.0 : 1.15;
      pos = pushOutOfCircle(pos.x, pos.z, res.x, res.z, rad);
    }
  }
  for (const st of structures) {
    if (st.kind === 'wall' || st.kind === 'tower') {
      if (Math.abs(st.x - pos.x) > 3 || Math.abs(st.z - pos.z) > 3) continue;
      pos = pushOutOfCircle(pos.x, pos.z, st.x, st.z, 1.15);
    }
  }
  return { x: pos.x, z: pos.z, vx, vz };
}
