import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { GameHUD } from './components/GameHUD';
import { InventoryModal } from './components/InventoryModal';
import { LobbyModal } from './components/LobbyModal';
import { WorldMapModal } from './components/WorldMapModal';
import { SurvivalScene } from './game/SurvivalScene';
import { soundEngine } from './game/audio';
import {
  HOTBAR_SIZE,
  INVENTORY_SIZE,
  MAP_CELL_SIZE,
  MAP_REVEAL_RADIUS,
  countItemInInventory,
  type CameraPreset,
  type ChatMessage,
  type GameDeltaSnapshot,
  type GameEvent,
  type GameSnapshot,
  type GraphicsQuality,
  type InventorySlot,
  type LandmarkState,
  type PlayerState,
  type ResourceNodeState,
  type StructureKind,
  type ToolMode,
  type WaypointKind,
} from './shared/gameTypes';

const EMPTY_INVENTORY: (InventorySlot | null)[] = Array.from(
  { length: INVENTORY_SIZE },
  () => null
);

function getOrCreateClientId(): string {
  try {
    const existing = window.sessionStorage.getItem('vatra_client_id');
    if (existing) return existing;
    const id =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `c_${Math.random().toString(36).slice(2)}_${Date.now()}`;
    window.sessionStorage.setItem('vatra_client_id', id);
    return id;
  } catch {
    return `c_${Math.random().toString(36).slice(2)}_${Date.now()}`;
  }
}

function readSavedQuality(): GraphicsQuality {
  try {
    const v = window.localStorage.getItem('vatra_quality');
    if (v === 'low' || v === 'medium' || v === 'high') return v;
  } catch {
    // ignore storage errors
  }
  return 'medium';
}

function computeHudSignature(snap: GameSnapshot, myId: string): string {
  const me = snap.players.find((p) => p.id === myId);
  const myDim = me?.dungeonId ?? null;
  let enemiesInDim = 0;
  for (let i = 0; i < snap.enemies.length; i++) {
    if ((snap.enemies[i].dungeonId ?? null) === myDim) enemiesInDim++;
  }

  let rosterSig = '';
  for (let i = 0; i < snap.players.length; i++) {
    const pl = snap.players[i];
    rosterSig += `${pl.id}:${pl.downed ? 1 : 0}:${Math.round(pl.hp)}:${Math.round(pl.reviveProgress * 100)}|`;
  }

  let meSig = 'none';
  if (me) {
    let hotbarSig = '';
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const sl = me.inventory[i];
      hotbarSig += sl ? `${sl.itemId}:${sl.count},` : '_,';
    }
    let interactKind = '';
    if (!me.downed) {
      if (!me.dungeonId) {
        for (let i = 0; i < snap.landmarks.length; i++) {
          const lm = snap.landmarks[i];
          if (lm.kind === 'dungeon' && Math.hypot(lm.x - me.x, lm.z - me.z) <= 3.8) {
            interactKind = 'enter';
            break;
          }
        }
      } else {
        const dng = snap.dungeons.find((d) => d.id === me.dungeonId);
        if (dng) {
          for (let i = 0; i < dng.props.length; i++) {
            const p = dng.props[i];
            if (p.kind === 'exit' && Math.hypot(p.x - me.x, p.z - me.z) <= 3.4) {
              interactKind = 'exit';
              break;
            }
            if (p.kind === 'door' && p.active && Math.hypot(p.x - me.x, p.z - me.z) <= 3.2) {
              interactKind = 'door';
              break;
            }
            if (p.kind === 'chest' && !p.opened && Math.hypot(p.x - me.x, p.z - me.z) <= 3.4) {
              interactKind = 'chest';
              break;
            }
          }
        }
      }
    }
    const arrows = countItemInInventory(me.inventory, 'arrow');
    const salves = countItemInInventory(me.inventory, 'healing_salve');
    meSig = `${Math.round(me.hp)}|${Math.round(me.hunger)}|${me.wood}|${me.stone}|${me.berries}|${arrows}|${salves}|${me.activeSlot}|${me.equippedItem ?? ''}|${me.dungeonId ?? ''}|${interactKind}|${hotbarSig}`;
  }

  return `${snap.roomId}|${snap.phase}|${snap.dayCount}|${Math.ceil(snap.phaseTimeLeft)}|${snap.hearthHp}|${Math.round(snap.hearthFuel)}|${snap.totalKills}|${snap.structures.length}|${enemiesInDim}|${rosterSig}|${meSig}`;
}

export default function App() {
  const initialRoomCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase();
  }, []);

  const clientId = useMemo(() => getOrCreateClientId(), []);

  const socketRef = useRef<Socket | null>(null);
  const snapshotRef = useRef<GameSnapshot | null>(null);
  const eventsQueueRef = useRef<GameEvent[]>([]);
  const discoveredResourcesRef = useRef<Map<string, ResourceNodeState>>(new Map());
  const exploredSetRef = useRef<Set<string>>(new Set());
  const resourcesMapRef = useRef<Map<string, ResourceNodeState>>(new Map());
  const landmarksMapRef = useRef<Map<string, LandmarkState>>(new Map());
  const sessionRef = useRef<{ roomId: string; playerName: string } | null>(null);

  const [inGame, setInGame] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localPlayerId, setLocalPlayerId] = useState('');
  const [hudSnapshot, setHudSnapshot] = useState<GameSnapshot | null>(null);
  const [activeTool, setActiveTool] = useState<ToolMode>('axe');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('firstperson');
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(readSavedQuality);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [inventoryOpen, setInventoryOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const mapOpenRef = useRef(false);
  mapOpenRef.current = mapOpen;
  const [muted, setMuted] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  useEffect(() => {
    const socket = io({
      autoConnect: true,
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 600,
      reconnectionDelayMax: 4000,
      timeout: 20000,
      transports: ['websocket', 'polling'],
    });
    socketRef.current = socket;

    let lastHudUpdate = 0;
    let lastHudSig = '';

    const processSyncedSnapshot = (snap: GameSnapshot, hasUrgentInvChange: boolean) => {
      snapshotRef.current = snap;
      const myId = socket.id || '';
      const myPl = snap.players.find((p) => p.id === myId);
      if (myPl) {
        setActiveTool((prev) => (prev === myPl.tool ? prev : myPl.tool));
      }

      const now = performance.now();
      const nextSig = computeHudSignature(snap, myId);
      const changed = nextSig !== lastHudSig;
      if (
        hasUrgentInvChange ||
        snap.phase === 'gameover' ||
        (mapOpenRef.current && now - lastHudUpdate > 160) ||
        (changed && (now - lastHudUpdate >= 100 || lastHudSig === ''))
      ) {
        lastHudUpdate = now;
        lastHudSig = nextSig;
        setHudSnapshot(snap);
      }
    };

    const discoverVisibleResources = (
      candidates: ResourceNodeState[],
      players: PlayerState[]
    ) => {
      const explored = exploredSetRef.current;
      for (const res of candidates) {
        if (res.respawnAt !== 0 || discoveredResourcesRef.current.has(res.id)) continue;
        const gx = Math.floor(res.x / MAP_CELL_SIZE);
        const gz = Math.floor(res.z / MAP_CELL_SIZE);
        if (explored.has(`${gx},${gz}`)) {
          discoveredResourcesRef.current.set(res.id, res);
          continue;
        }
        for (const pl of players) {
          if (Math.hypot(pl.x - res.x, pl.z - res.z) <= MAP_REVEAL_RADIUS) {
            discoveredResourcesRef.current.set(res.id, res);
            break;
          }
        }
      }
    };

    socket.on('connect', () => {
      if (socket.id) setLocalPlayerId(socket.id);
      if (sessionRef.current) {
        const { roomId, playerName } = sessionRef.current;
        socket.emit(
          'room:join',
          { roomId, playerName, clientId },
          (res: { ok: boolean; roomId?: string; playerId?: string }) => {
            if (res?.ok && res.playerId) {
              setLocalPlayerId(res.playerId);
            }
          }
        );
      }
    });

    socket.on('game:state', (rawSnap: GameSnapshot) => {
      resourcesMapRef.current.clear();
      for (const r of rawSnap.resources) {
        resourcesMapRef.current.set(r.id, r);
      }
      landmarksMapRef.current.clear();
      for (const lm of rawSnap.landmarks) {
        landmarksMapRef.current.set(lm.id, lm);
      }
      exploredSetRef.current = new Set(rawSnap.exploredCells);

      const normalizedPlayers: PlayerState[] = rawSnap.players.map((p) => ({
        ...p,
        inventory: p.inventory ?? EMPTY_INVENTORY,
      }));
      const fullSnap: GameSnapshot = {
        ...rawSnap,
        players: normalizedPlayers,
      };

      discoverVisibleResources(fullSnap.resources, fullSnap.players);
      processSyncedSnapshot(fullSnap, true);
    });

    socket.on('game:delta', (delta: GameDeltaSnapshot) => {
      const prev = snapshotRef.current;
      if (!prev) return;

      // Merge players while preserving local inventory if omitted on unchanged ticks
      const prevPlayersById = new Map<string, PlayerState>();
      for (const p of prev.players) prevPlayersById.set(p.id, p);

      let myInvChanged = false;
      const myId = socket.id || '';
      const mergedPlayers: PlayerState[] = delta.players.map((p) => {
        const oldP = prevPlayersById.get(p.id);
        if (p.id === myId && p.inventory) {
          myInvChanged = true;
        }
        return {
          ...p,
          inventory: p.inventory ?? oldP?.inventory ?? EMPTY_INVENTORY,
        };
      });

      // Merge resources delta
      let nextResources = prev.resources;
      if (delta.resourcesUpsert || delta.resourcesRemoved) {
        const rMap = resourcesMapRef.current;
        if (delta.resourcesRemoved) {
          for (const id of delta.resourcesRemoved) rMap.delete(id);
        }
        if (delta.resourcesUpsert) {
          for (const r of delta.resourcesUpsert) rMap.set(r.id, r);
        }
        nextResources = Array.from(rMap.values());
      }

      // Merge landmarks delta
      let nextLandmarks = prev.landmarks;
      if (delta.landmarksAdded) {
        const lMap = landmarksMapRef.current;
        for (const lm of delta.landmarksAdded) lMap.set(lm.id, lm);
        nextLandmarks = Array.from(lMap.values());
      }

      // Merge explored cells delta
      let nextExplored = prev.exploredCells;
      if (delta.exploredAdded && delta.exploredAdded.length > 0) {
        for (const cell of delta.exploredAdded) {
          exploredSetRef.current.add(cell);
        }
        nextExplored = [...prev.exploredCells, ...delta.exploredAdded];
      }

      if (delta.resourcesUpsert || delta.exploredAdded) {
        discoverVisibleResources(delta.resourcesUpsert ?? nextResources, mergedPlayers);
      }

      const merged: GameSnapshot = {
        roomId: delta.roomId,
        dayCount: delta.dayCount,
        phase: delta.phase,
        phaseTimeLeft: delta.phaseTimeLeft,
        phaseDuration: delta.phaseDuration,
        hearthHp: delta.hearthHp,
        hearthMaxHp: delta.hearthMaxHp,
        hearthFuel: delta.hearthFuel,
        players: mergedPlayers,
        resources: nextResources,
        structures: delta.structures ?? prev.structures,
        landmarks: nextLandmarks,
        dungeons: delta.dungeons ?? prev.dungeons,
        enemies: delta.enemies,
        projectiles: delta.projectiles,
        pings: delta.pings ?? prev.pings,
        waypoints: delta.waypoints ?? prev.waypoints,
        exploredCells: nextExplored,
        totalKills: delta.totalKills,
        startedAt: delta.startedAt,
        serverTime: delta.serverTime,
      };

      processSyncedSnapshot(merged, myInvChanged);
    });

    socket.on('game:events', (events: GameEvent[]) => {
      if (Array.isArray(events)) {
        eventsQueueRef.current.push(...events);
      }
    });

    socket.on('chat:msg', (msg: ChatMessage) => {
      setChatMessages((prev) => [...prev.slice(-24), msg]);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [clientId]);

  const handleJoinRoom = useCallback(
    (roomId: string, playerName: string) => {
      const socket = socketRef.current;
      if (!socket) return;
      setConnecting(true);
      setError(null);
      socket.emit(
        'room:join',
        { roomId, playerName, clientId },
        (res: { ok: boolean; roomId?: string; playerId?: string; error?: string }) => {
          setConnecting(false);
          if (!res?.ok || !res.roomId) {
            setError(res?.error || 'Не вдалося приєднатися до кімнати');
            return;
          }
          sessionRef.current = { roomId: res.roomId, playerName };
          if (res.playerId) setLocalPlayerId(res.playerId);
          const url = new URL(window.location.href);
          url.searchParams.set('room', res.roomId);
          window.history.replaceState({}, '', url.toString());
          discoveredResourcesRef.current.clear();
          exploredSetRef.current.clear();
          resourcesMapRef.current.clear();
          landmarksMapRef.current.clear();
          setChatMessages([]);
          setInventoryOpen(false);
          setMapOpen(false);
          setInGame(true);
        }
      );
    },
    [clientId]
  );

  const handleLeave = useCallback(() => {
    sessionRef.current = null;
    snapshotRef.current = null;
    discoveredResourcesRef.current.clear();
    exploredSetRef.current.clear();
    resourcesMapRef.current.clear();
    landmarksMapRef.current.clear();
    setHudSnapshot(null);
    setInventoryOpen(false);
    setMapOpen(false);
    setInGame(false);
    if (socketRef.current) {
      socketRef.current.emit('room:leave');
      socketRef.current.disconnect();
      socketRef.current.connect();
    }
  }, []);

  const handleInput = useCallback(
    (input: {
      moveX: number;
      moveZ: number;
      rotY: number;
      sprint: boolean;
      tool: ToolMode;
      seq?: number;
    }) => {
      socketRef.current?.emit('player:input', input);
    },
    []
  );

  const handleAction = useCallback((aimX: number, aimZ: number, mode?: 'axe' | 'bow') => {
    socketRef.current?.emit('player:action', { aimX, aimZ, mode });
  }, []);

  const handleBuild = useCallback((kind: StructureKind, x: number, z: number, rotY: number) => {
    socketRef.current?.emit('player:build', { kind, x, z, rotY });
  }, []);

  const handlePing = useCallback((x: number, z: number) => {
    socketRef.current?.emit('player:ping', { x, z, label: 'Сюди!' });
  }, []);

  const handleStoke = useCallback(() => {
    socketRef.current?.emit('player:stoke');
  }, []);

  const handleEat = useCallback(() => {
    socketRef.current?.emit('player:eat');
  }, []);

  const handleSelectSlot = useCallback((slot: number) => {
    socketRef.current?.emit('inventory:selectSlot', { slot });
  }, []);

  const handleMoveItem = useCallback((fromSlot: number, toSlot: number) => {
    socketRef.current?.emit('inventory:move', { fromSlot, toSlot });
  }, []);

  const handleCraft = useCallback((recipeId: string) => {
    socketRef.current?.emit('inventory:craft', { recipeId });
  }, []);

  const handleUseSlot = useCallback((slot?: number) => {
    socketRef.current?.emit('inventory:use', { slot });
  }, []);

  const handleAddWaypoint = useCallback(
    (x: number, z: number, kind: WaypointKind, label: string) => {
      socketRef.current?.emit('map:addWaypoint', { x, z, kind, label });
    },
    []
  );

  const handleRemoveWaypoint = useCallback((id: string) => {
    socketRef.current?.emit('map:removeWaypoint', { id });
  }, []);

  const handleToggleInventory = useCallback(() => {
    setInventoryOpen((prev) => {
      const next = !prev;
      if (next) {
        setMapOpen(false);
        if (document.pointerLockElement) document.exitPointerLock?.();
      }
      return next;
    });
  }, []);

  const handleToggleMap = useCallback(() => {
    setMapOpen((prev) => {
      const next = !prev;
      if (next) {
        setInventoryOpen(false);
        if (document.pointerLockElement) document.exitPointerLock?.();
      }
      return next;
    });
  }, []);

  const handleSendChat = useCallback((text: string) => {
    socketRef.current?.emit('chat:send', text);
  }, []);

  const handleRestart = useCallback(() => {
    discoveredResourcesRef.current.clear();
    exploredSetRef.current.clear();
    setInventoryOpen(false);
    setMapOpen(false);
    socketRef.current?.emit('game:restart');
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.muted = next;
      return next;
    });
  }, []);

  const handleToggleCamera = useCallback(() => {
    setCameraPreset((prev) => {
      if (prev === 'firstperson') {
        if (document.pointerLockElement) document.exitPointerLock?.();
        return 'tactical';
      }
      if (prev === 'tactical') return 'close';
      return 'firstperson';
    });
  }, []);

  const handleChangeQuality = useCallback((quality: GraphicsQuality) => {
    setGraphicsQuality(quality);
    try {
      window.localStorage.setItem('vatra_quality', quality);
    } catch {
      // ignore storage errors
    }
  }, []);

  const localPlayer = useMemo(
    () => hudSnapshot?.players.find((p) => p.id === localPlayerId) ?? null,
    [hudSnapshot, localPlayerId]
  );

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#141614]">
      <SurvivalScene
        snapshotRef={snapshotRef}
        eventsQueueRef={eventsQueueRef}
        localPlayerId={localPlayerId}
        activeTool={activeTool}
        cameraPreset={cameraPreset}
        graphicsQuality={graphicsQuality}
        inGame={inGame}
        inventoryOpen={inventoryOpen || mapOpen}
        onInput={handleInput}
        onAction={handleAction}
        onBuild={handleBuild}
        onPing={handlePing}
        onStoke={handleStoke}
        onEat={handleEat}
        onSelectSlot={handleSelectSlot}
        onUseSlot={handleUseSlot}
        onPointerLockChange={setPointerLocked}
      />

      {!inGame && (
        <LobbyModal
          initialRoomCode={initialRoomCode}
          connecting={connecting}
          error={error}
          onJoinRoom={handleJoinRoom}
        />
      )}

      {inGame && hudSnapshot && (
        <GameHUD
          snapshot={hudSnapshot}
          localPlayerId={localPlayerId}
          activeTool={activeTool}
          cameraPreset={cameraPreset}
          graphicsQuality={graphicsQuality}
          pointerLocked={pointerLocked}
          inventoryOpen={inventoryOpen}
          mapOpen={mapOpen}
          muted={muted}
          chatMessages={chatMessages}
          onSelectSlot={handleSelectSlot}
          onToggleInventory={handleToggleInventory}
          onToggleMap={handleToggleMap}
          onStoke={handleStoke}
          onEat={handleEat}
          onToggleCamera={handleToggleCamera}
          onChangeQuality={handleChangeQuality}
          onToggleMute={handleToggleMute}
          onSendChat={handleSendChat}
          onRestart={handleRestart}
          onLeave={handleLeave}
        />
      )}

      {inGame && inventoryOpen && localPlayer && hudSnapshot?.phase !== 'gameover' && (
        <InventoryModal
          player={localPlayer}
          onClose={() => setInventoryOpen(false)}
          onMoveItem={handleMoveItem}
          onSelectHotbar={handleSelectSlot}
          onCraft={handleCraft}
          onUseItem={handleUseSlot}
        />
      )}

      {inGame && mapOpen && hudSnapshot && hudSnapshot.phase !== 'gameover' && (
        <WorldMapModal
          snapshot={hudSnapshot}
          localPlayerId={localPlayerId}
          discoveredResourcesRef={discoveredResourcesRef}
          onClose={() => setMapOpen(false)}
          onAddWaypoint={handleAddWaypoint}
          onRemoveWaypoint={handleRemoveWaypoint}
        />
      )}
    </main>
  );
}
