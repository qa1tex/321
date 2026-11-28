import React, { memo, useEffect, useRef, useState } from 'react';
import {
  Apple,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  DoorOpen,
  Eye,
  Flame,
  Heart,
  Map as MapIcon,
  MessageSquare,
  Moon,
  Package,
  RotateCcw,
  Send,
  Skull,
  Sun,
  Sunset,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  HEARTH_FUEL_COST_WOOD,
  HOTBAR_SIZE,
  ITEMS,
  PLAYER_COLORS,
  countItemInInventory,
  isDuskPhase,
  type CameraPreset,
  type ChatMessage,
  type GameSnapshot,
  type GraphicsQuality,
  type ToolMode,
} from '../shared/gameTypes';
import { ItemIcon } from './ItemIcon';

const QUALITY_OPTIONS: { id: GraphicsQuality; label: string; title: string }[] = [
  { id: 'low', label: 'Низ', title: 'Низька якість (макс. FPS, без тіней та блуму)' },
  { id: 'medium', label: 'Сер', title: 'Середня якість (баланс, тіні 1024px)' },
  { id: 'high', label: 'Вис', title: 'Висока якість (тіні + Bloom + повна трава)' },
];

interface GameHUDProps {
  snapshot: GameSnapshot;
  localPlayerId: string;
  activeTool: ToolMode;
  cameraPreset: CameraPreset;
  graphicsQuality: GraphicsQuality;
  pointerLocked: boolean;
  inventoryOpen: boolean;
  mapOpen: boolean;
  muted: boolean;
  chatMessages: ChatMessage[];
  onSelectSlot: (slot: number) => void;
  onToggleInventory: () => void;
  onToggleMap: () => void;
  onStoke: () => void;
  onEat: () => void;
  onToggleCamera: () => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onToggleMute: () => void;
  onSendChat: (text: string) => void;
  onRestart: () => void;
  onLeave: () => void;
}

export const GameHUD: React.FC<GameHUDProps> = memo(function GameHUD({
  snapshot,
  localPlayerId,
  activeTool,
  cameraPreset,
  graphicsQuality,
  pointerLocked,
  inventoryOpen,
  mapOpen,
  muted,
  chatMessages,
  onSelectSlot,
  onToggleInventory,
  onToggleMap,
  onStoke,
  onEat,
  onToggleCamera,
  onChangeQuality,
  onToggleMute,
  onSendChat,
  onRestart,
  onLeave,
}) {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [phaseBanner, setPhaseBanner] = useState<'night' | 'day' | null>(null);
  const prevPhaseRef = useRef(snapshot.phase);

  useEffect(() => {
    if (snapshot.phase !== prevPhaseRef.current) {
      const next = snapshot.phase;
      prevPhaseRef.current = next;
      if (next === 'night' || next === 'day') {
        setPhaseBanner(next);
        const timer = window.setTimeout(() => setPhaseBanner(null), 4200);
        return () => window.clearTimeout(timer);
      } else {
        setPhaseBanner(null);
      }
    }
  }, [snapshot.phase]);

  const me = snapshot.players.find((p) => p.id === localPlayerId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) {
        return;
      }
      if (e.code === 'KeyI' || e.code === 'Tab') {
        e.preventDefault();
        onToggleInventory();
      } else if (e.code === 'KeyM') {
        e.preventDefault();
        onToggleMap();
      } else if (e.code === 'Escape') {
        if (mapOpen) onToggleMap();
        else if (inventoryOpen) onToggleInventory();
      } else if (e.code === 'KeyH' && !inventoryOpen && !mapOpen) {
        setDockCollapsed((prev) => !prev);
      } else if (e.code === 'KeyV' && !inventoryOpen && !mapOpen) {
        onToggleCamera();
      } else if (e.code === 'Enter' && !inventoryOpen && !mapOpen) {
        setChatOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inventoryOpen, mapOpen, onToggleCamera, onToggleInventory, onToggleMap]);

  const copyRoomLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('room', snapshot.roomId);
    navigator.clipboard?.writeText(url.toString()).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const formatTimer = (sec: number) => {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatInput.trim()) {
      onSendChat(chatInput.trim());
      setChatInput('');
    }
  };

  const hearthHpPct = Math.max(0, Math.min(100, (snapshot.hearthHp / snapshot.hearthMaxHp) * 100));
  const hearthFuelPct = Math.max(0, Math.min(100, snapshot.hearthFuel));
  const myHpPct = me ? Math.max(0, Math.min(100, (me.hp / me.maxHp) * 100)) : 0;
  const myHungerPct = me ? Math.max(0, Math.min(100, me.hunger)) : 0;
  const isFirstPerson = cameraPreset === 'firstperson';
  const cameraLabel =
    cameraPreset === 'firstperson' ? '1-е лице' : cameraPreset === 'tactical' ? 'Огляд' : 'Близько';

  const arrowCount = me ? countItemInInventory(me.inventory, 'arrow') : 0;
  const salveCount = me ? countItemInInventory(me.inventory, 'healing_salve') : 0;
  const canHeal = Boolean(me && (me.berries > 0 || salveCount > 0));

  const activeDungeon = me?.dungeonId
    ? snapshot.dungeons.find((d) => d.id === me.dungeonId) ?? null
    : null;
  const localEnemiesCount = snapshot.enemies.filter(
    (en) => (en.dungeonId ?? null) === (me?.dungeonId ?? null)
  ).length;

  let interactPrompt: string | null = null;
  if (me && !me.downed) {
    if (!me.dungeonId) {
      const nearEntrance = snapshot.landmarks.find(
        (lm) => lm.kind === 'dungeon' && Math.hypot(lm.x - me.x, lm.z - me.z) <= 3.8
      );
      if (nearEntrance) interactPrompt = 'Увійти в підземелля';
    } else if (activeDungeon) {
      const nearExit = activeDungeon.props.find(
        (p) => p.kind === 'exit' && Math.hypot(p.x - me.x, p.z - me.z) <= 3.4
      );
      const nearDoor = activeDungeon.props.find(
        (p) => p.kind === 'door' && p.active && Math.hypot(p.x - me.x, p.z - me.z) <= 3.2
      );
      const nearChest = activeDungeon.props.find(
        (p) => p.kind === 'chest' && !p.opened && Math.hypot(p.x - me.x, p.z - me.z) <= 3.4
      );
      if (nearExit) interactPrompt = 'Вийти на поверхню';
      else if (nearDoor) interactPrompt = 'Відчинити двері';
      else if (nearChest) interactPrompt = 'Відкрити скарбницю';
    }
  }

  return (
    <>
      {/* Nightfall / Dawn Atmospheric Phase Transition Banner */}
      {phaseBanner && snapshot.phase !== 'gameover' && (
        <div
          aria-live="polite"
          className="fixed inset-x-0 top-16 z-20 pointer-events-none flex justify-center px-4"
        >
          <div
            className={`px-4 py-2 rounded-sm border flex items-center gap-2.5 bg-[#141614]/94 transition-opacity duration-300 ${
              phaseBanner === 'night'
                ? 'border-[#cd412b]/80 text-[#f7b1a6]'
                : 'border-[#d27d2d]/80 text-amber-200'
            }`}
          >
            {phaseBanner === 'night' ? (
              <Moon className="w-4 h-4 text-[#e26d5a] shrink-0" />
            ) : (
              <Sun className="w-4 h-4 text-amber-300 shrink-0" />
            )}
            <div className="text-xs sm:text-sm font-medium tracking-wide">
              {phaseBanner === 'night'
                ? `Ніч ${snapshot.dayCount} настала — тіні виходять на полювання`
                : `Світанок · День ${snapshot.dayCount} — нічні хижаки згорають на сонці`}
            </div>
          </div>
        </div>
      )}

      {/* Subtle Crimson Edge Pulse on Nightfall */}
      {phaseBanner === 'night' && snapshot.phase !== 'gameover' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-10 pointer-events-none shadow-[inset_0_0_95px_rgba(180,45,32,0.34)]"
        />
      )}

      {/* Minimalist First-Person Center Crosshair */}
      {isFirstPerson && !inventoryOpen && !mapOpen && snapshot.phase !== 'gameover' && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-10 pointer-events-none flex items-center justify-center"
        >
          <div className="relative w-5 h-5 flex items-center justify-center">
            <span
              className={`w-1 h-1 rounded-xs ${
                activeTool === 'bow'
                  ? 'bg-[#d27d2d]'
                  : activeTool.startsWith('build_')
                    ? 'bg-[#73a942]'
                    : 'bg-white/90'
              }`}
            />
            <span className="absolute top-0 w-px h-1.5 bg-white/70" />
            <span className="absolute bottom-0 w-px h-1.5 bg-white/70" />
            <span className="absolute left-0 h-px w-1.5 bg-white/70" />
            <span className="absolute right-0 h-px w-1.5 bg-white/70" />
          </div>
        </div>
      )}

      {/* Top-Left Rust-Style Session Strip */}
      <div className="fixed top-3 left-3 z-20 flex flex-wrap items-center gap-2.5 px-2.5 py-1.5 bg-[#141614]/92 border border-white/12 rounded-sm pointer-events-auto">
        <span className="bg-[#cd412b] text-white font-display text-sm font-bold tracking-wider px-2 py-0.5 rounded-xs whitespace-nowrap">
          ВАТРА
        </span>

        <button
          type="button"
          onClick={copyRoomLink}
          className="flex items-center gap-1.5 text-xs font-mono-tabular text-slate-300 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
          title="Скопіювати посилання-запрошення"
        >
          <span>{snapshot.roomId}</span>
          {copied ? (
            <Check className="w-3.5 h-3.5 text-[#73a942]" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        <span className="text-white/15" aria-hidden="true">|</span>

        <div className="flex items-center gap-1.5 text-xs font-medium whitespace-nowrap">
          {snapshot.phase === 'night' ? (
            <Moon className="w-3.5 h-3.5 text-sky-300" />
          ) : isDuskPhase(snapshot.phase, snapshot.phaseTimeLeft, snapshot.phaseDuration) ? (
            <Sunset className="w-3.5 h-3.5 text-[#d27d2d]" />
          ) : (
            <Sun className="w-3.5 h-3.5 text-amber-300" />
          )}
          <span
            className={
              snapshot.phase === 'night'
                ? 'text-sky-300'
                : isDuskPhase(snapshot.phase, snapshot.phaseTimeLeft, snapshot.phaseDuration)
                  ? 'text-[#d27d2d]'
                  : 'text-slate-100'
            }
          >
            {snapshot.phase === 'night'
              ? `Ніч ${snapshot.dayCount}`
              : isDuskPhase(snapshot.phase, snapshot.phaseTimeLeft, snapshot.phaseDuration)
                ? `Сутінки ${snapshot.dayCount}`
                : `День ${snapshot.dayCount}`}
          </span>
          <span className="font-mono-tabular text-slate-300 ml-0.5">
            {formatTimer(snapshot.phaseTimeLeft)}
          </span>
        </div>

        {activeDungeon && (
          <>
            <span className="text-white/15" aria-hidden="true">|</span>
            <span className="flex items-center gap-1 text-xs text-sky-300 font-semibold whitespace-nowrap">
              <Skull className="w-3.5 h-3.5" />
              {activeDungeon.name}
            </span>
          </>
        )}

        {localEnemiesCount > 0 && (
          <>
            <span className="text-white/15" aria-hidden="true">|</span>
            <span className="text-xs font-mono-tabular font-semibold text-[#e26d5a] whitespace-nowrap">
              Вороги: {localEnemiesCount}
            </span>
          </>
        )}

        <span className="text-white/15 hidden sm:inline" aria-hidden="true">|</span>

        <div className="flex items-center gap-1">
          <div
            className="flex items-center bg-[#1d201c] border border-white/10 rounded-xs overflow-hidden"
            role="group"
            aria-label="Якість графіки"
          >
            {QUALITY_OPTIONS.map((opt) => {
              const active = graphicsQuality === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeQuality(opt.id)}
                  title={opt.title}
                  className={`px-1.5 py-0.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#2d628c] text-white'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-[#282c26]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onToggleCamera}
            className="px-2 py-0.5 bg-[#1d201c] hover:bg-[#282c26] border border-white/10 text-slate-200 rounded-xs text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            title="Перемкнути огляд камери (V)"
          >
            <Eye className="w-3 h-3 text-slate-400" />
            <span>V · {cameraLabel}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            className="p-1 bg-[#1d201c] hover:bg-[#282c26] border border-white/10 text-slate-300 rounded-xs cursor-pointer"
            title={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="px-2 py-0.5 bg-[#1d201c] hover:bg-[#cd412b] border border-white/10 text-slate-300 hover:text-white rounded-xs text-[11px] transition-colors cursor-pointer whitespace-nowrap"
          >
            Вийти
          </button>
        </div>
      </div>

      {/* Top-Right Compact Resource Summary & Mouse Look Hint */}
      <div className="fixed top-3 right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-none">
        {me && (
          <div className="px-3 py-1.5 bg-[#141614]/92 border border-white/12 rounded-sm flex items-center gap-3 text-xs font-mono-tabular text-slate-200">
            <span>
              <span className="text-slate-400 mr-1">Дерево</span>
              <strong className="text-amber-300">{me.wood}</strong>
            </span>
            <span className="text-white/15" aria-hidden="true">|</span>
            <span>
              <span className="text-slate-400 mr-1">Камінь</span>
              <strong className="text-sky-300">{me.stone}</strong>
            </span>
            <span className="text-white/15" aria-hidden="true">|</span>
            <span>
              <span className="text-slate-400 mr-1">Ягоди</span>
              <strong className="text-[#e26d5a]">{me.berries}</strong>
            </span>
            {arrowCount > 0 && (
              <>
                <span className="text-white/15" aria-hidden="true">|</span>
                <span>
                  <span className="text-slate-400 mr-1">Стріли</span>
                  <strong className="text-amber-200">{arrowCount}</strong>
                </span>
              </>
            )}
          </div>
        )}

        {isFirstPerson && !pointerLocked && !inventoryOpen && !mapOpen && !chatOpen && snapshot.phase !== 'gameover' && (
          <div className="px-2.5 py-1 bg-[#141614]/88 border border-white/10 rounded-sm text-[11px] text-slate-300 hidden md:block">
            Клік по сцені — огляд мишею · <strong className="text-slate-100">I</strong> Інвентар ·{' '}
            <strong className="text-slate-100">M</strong> Мапа
          </div>
        )}
      </div>

      {/* Bottom-Left Rust Squad List & Collapsible Chat */}
      <div className="fixed bottom-4 left-3 z-20 flex flex-col items-start gap-2 pointer-events-auto">
        {chatOpen && (
          <div className="w-72 bg-[#141614]/95 border border-white/15 rounded-sm p-2.5">
            <div className="flex items-center justify-between mb-2 pb-1 border-b border-white/10">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                Чат загону
              </span>
              <button
                type="button"
                onClick={() => setChatOpen(false)}
                className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
              >
                Закрити
              </button>
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto mb-2 text-xs">
              {chatMessages.length === 0 ? (
                <div className="text-slate-500">Повідомлень ще немає</div>
              ) : (
                chatMessages.map((msg) => (
                  <div key={msg.id} className="leading-snug text-slate-200">
                    <span
                      className="font-semibold mr-1.5"
                      style={{ color: PLAYER_COLORS[msg.slot % PLAYER_COLORS.length] }}
                    >
                      {msg.sender}:
                    </span>
                    <span>{msg.text}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handleChatSubmit} className="flex gap-1.5">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Написати..."
                className="flex-1 px-2 py-1 text-xs bg-[#1b1e1a] border border-white/15 rounded-xs text-slate-100 focus:outline-none focus:border-[#cd412b]"
              />
              <button
                type="submit"
                className="px-2.5 py-1 bg-[#cd412b] text-white rounded-xs hover:bg-[#dc4b34] cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}

        {/* Rust-style Bottom-Left Squad Roster */}
        <div className="bg-[#141614]/88 border border-white/10 rounded-sm px-2.5 py-1.5 space-y-1 min-w-[148px] hidden sm:block">
          {snapshot.players.map((pl) => (
            <div key={pl.id} className="flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-xs shrink-0"
                  style={{ backgroundColor: pl.downed ? '#cd412b' : PLAYER_COLORS[pl.slot % PLAYER_COLORS.length] }}
                />
                <span
                  className={`truncate max-w-[96px] font-medium ${
                    pl.downed ? 'text-[#e26d5a] line-through' : 'text-[#9bd46b]'
                  }`}
                >
                  {pl.name}
                </span>
              </div>
              <span className="font-mono-tabular text-[11px] text-slate-300 shrink-0">
                {pl.downed ? 'Впав' : `${Math.round(pl.hp)}`}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Contextual [E] Interaction Banner Centered Above Hotbar */}
      {interactPrompt && !inventoryOpen && !mapOpen && snapshot.phase !== 'gameover' && (
        <div className="fixed bottom-32 left-1/2 -translate-x-1/2 z-20 pointer-events-auto">
          <button
            type="button"
            onClick={onEat}
            className="px-3.5 py-1.5 rounded-sm bg-[#141614]/95 border border-[#5ba3d9] text-xs font-semibold text-white flex items-center gap-2 hover:bg-[#1f262c] transition-colors cursor-pointer"
          >
            <DoorOpen className="w-4 h-4 text-[#5ba3d9]" />
            <span>[E] {interactPrompt}</span>
          </button>
        </div>
      )}

      {/* Bottom-Center Rust 6-Slot Square Hotbar + Action Bar */}
      <div
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1.5 transition-transform duration-200 pointer-events-auto ${
          dockCollapsed ? 'translate-y-[calc(100%-22px)]' : 'translate-y-0'
        }`}
      >
        {/* Slim Action & Utility Row */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setDockCollapsed((p) => !p)}
            className="px-2 py-1 bg-[#141614]/92 border border-white/12 rounded-sm text-[11px] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
            title="Сховати / показати панель (H)"
          >
            {dockCollapsed ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            <span>H</span>
          </button>

          <button
            type="button"
            onClick={onStoke}
            disabled={!me || me.wood < HEARTH_FUEL_COST_WOOD}
            title="Підійти до вогнища і додати дров (2 Дерева)"
            className="px-2.5 py-1 bg-[#141614]/92 hover:bg-[#232722] disabled:opacity-40 border border-white/12 rounded-sm text-[11px] font-medium text-[#e9964a] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Flame className="w-3 h-3" />
            <span>F · Дрова</span>
          </button>

          <button
            type="button"
            onClick={onEat}
            disabled={!canHeal && !interactPrompt}
            title="Взаємодіяти або використати мазь / ягоди (E)"
            className="px-2.5 py-1 bg-[#141614]/92 hover:bg-[#232722] disabled:opacity-40 border border-white/12 rounded-sm text-[11px] font-medium text-[#89c459] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Apple className="w-3 h-3" />
            <span>
              E · {interactPrompt ? interactPrompt : salveCount > 0 ? `Мазь (${salveCount})` : 'Ягода'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleInventory}
            className={`px-2.5 py-1 rounded-sm text-[11px] font-medium flex items-center gap-1 border cursor-pointer whitespace-nowrap ${
              inventoryOpen
                ? 'bg-[#2d628c] text-white border-[#5ba3d9]'
                : 'bg-[#141614]/92 hover:bg-[#232722] text-slate-200 border-white/12'
            }`}
            title="Відкрити інвентар та крафт (I або Tab)"
          >
            <Package className="w-3 h-3" />
            <span>I · Інвентар</span>
          </button>

          <button
            type="button"
            onClick={onToggleMap}
            className={`px-2.5 py-1 rounded-sm text-[11px] font-medium flex items-center gap-1 border cursor-pointer whitespace-nowrap ${
              mapOpen
                ? 'bg-[#2d628c] text-white border-[#5ba3d9]'
                : 'bg-[#141614]/92 hover:bg-[#232722] text-slate-200 border-white/12'
            }`}
            title="Відкрити мапу світу (M)"
          >
            <MapIcon className="w-3 h-3" />
            <span>M · Мапа</span>
          </button>

          <button
            type="button"
            onClick={() => setChatOpen((p) => !p)}
            className={`px-2 py-1 rounded-sm text-[11px] border cursor-pointer flex items-center gap-1 ${
              chatOpen
                ? 'bg-[#cd412b] text-white border-[#e26d5a]'
                : 'bg-[#141614]/92 hover:bg-[#232722] text-slate-300 border-white/12'
            }`}
            title="Чат загону (Enter)"
          >
            <MessageSquare className="w-3 h-3" />
          </button>
        </div>

        {/* Iconic Rust 6-Slot Square Hotbar */}
        <div className="flex items-center gap-1.5 bg-[#141614]/92 border border-white/12 p-1.5 rounded-sm">
          {Array.from({ length: HOTBAR_SIZE }, (_, idx) => {
            const slotData = me?.inventory?.[idx] ?? null;
            const def = slotData ? ITEMS[slotData.itemId] : null;
            const active = me?.activeSlot === idx;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectSlot(idx)}
                title={def ? `${def.name} (${def.categoryLabel})` : `Порожня комірка ${idx + 1}`}
                className={`relative w-12 h-12 sm:w-[58px] sm:h-[58px] rounded-sm border flex items-center justify-center transition-colors cursor-pointer select-none ${
                  active
                    ? 'bg-[#2d628c] border-[#5ba3d9] text-white'
                    : 'bg-[#1b1e1a] border-white/12 hover:bg-[#232722] hover:border-white/25 text-slate-200'
                }`}
              >
                <span
                  className={`absolute top-1 left-1.5 text-[10px] font-mono-tabular leading-none ${
                    active ? 'text-sky-100' : 'text-slate-400'
                  }`}
                >
                  {idx + 1}
                </span>

                {slotData && def ? (
                  <>
                    <ItemIcon itemId={slotData.itemId} className="w-6 h-6 sm:w-7 sm:h-7" />
                    {slotData.count > 1 && (
                      <span className="absolute bottom-1 right-1.5 text-[11px] font-bold font-mono-tabular text-white leading-none">
                        x{slotData.count}
                      </span>
                    )}
                  </>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom-Right Rust Stacked Vitals Bars (Health, Hunger, Hearth) */}
      <div className="fixed bottom-4 right-3 z-20 w-48 sm:w-56 space-y-1.5 pointer-events-none">
        {me && (
          <>
            {/* Health Bar (Rust Green) */}
            <div className="relative h-7 bg-[#141614]/94 border border-white/12 rounded-sm overflow-hidden flex items-center justify-between px-2.5">
              <div
                className="absolute inset-y-0 left-0 bg-[#5d8c37] transition-all duration-150"
                style={{ width: `${myHpPct}%` }}
              />
              <div className="relative z-10 flex items-center gap-1.5 text-xs font-semibold text-white">
                <Heart className="w-3.5 h-3.5 shrink-0" />
                <span>Здоров’я</span>
              </div>
              <span className="relative z-10 font-mono-tabular text-xs font-bold text-white">
                {Math.round(me.hp)}
              </span>
            </div>

            {/* Satiety / Hunger Bar (Rust Amber) */}
            <div className="relative h-7 bg-[#141614]/94 border border-white/12 rounded-sm overflow-hidden flex items-center justify-between px-2.5">
              <div
                className="absolute inset-y-0 left-0 bg-[#d27d2d] transition-all duration-150"
                style={{ width: `${myHungerPct}%` }}
              />
              <div className="relative z-10 flex items-center gap-1.5 text-xs font-semibold text-white">
                <Apple className="w-3.5 h-3.5 shrink-0" />
                <span>Ситість</span>
              </div>
              <span className="relative z-10 font-mono-tabular text-xs font-bold text-white">
                {Math.round(me.hunger)}%
              </span>
            </div>
          </>
        )}

        {/* Hearth HP & Fuel Bar (Rust Orange-Red) */}
        <div className="relative h-7 bg-[#141614]/94 border border-white/12 rounded-sm overflow-hidden flex items-center justify-between px-2.5">
          <div
            className="absolute inset-y-0 left-0 bg-[#cd412b] transition-all duration-200"
            style={{ width: `${hearthHpPct}%` }}
          />
          <div
            className="absolute bottom-0 left-0 h-[3px] bg-amber-300 transition-all duration-200"
            style={{ width: `${hearthFuelPct}%` }}
          />
          <div className="relative z-10 flex items-center gap-1.5 text-xs font-semibold text-white">
            <Flame className="w-3.5 h-3.5 shrink-0" />
            <span>Ватра</span>
          </div>
          <span className="relative z-10 font-mono-tabular text-xs font-bold text-white">
            {snapshot.hearthHp} · {Math.round(hearthFuelPct)}%
          </span>
        </div>
      </div>

      {/* Game Over Overlay */}
      {snapshot.phase === 'gameover' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b0d0b]/88 p-6">
          <div className="w-full max-w-md bg-[#141614] border border-white/15 rounded-sm p-7 text-center space-y-5">
            <div>
              <h2 className="font-display text-3xl font-bold text-slate-50 mb-1.5">
                ВАТРА ЗГАСЛА
              </h2>
              <p className="text-sm text-slate-300">
                Північний ліс поглинув табір на {snapshot.dayCount}-й день.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-3 py-4 border-y border-white/10 text-xs">
              <div>
                <div className="text-slate-400 mb-1">Днів прожито</div>
                <div className="font-mono-tabular text-xl font-bold text-slate-100">{snapshot.dayCount}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-1">Ворогів</div>
                <div className="font-mono-tabular text-xl font-bold text-[#d27d2d]">{snapshot.totalKills}</div>
              </div>
              <div>
                <div className="text-slate-400 mb-1">Споруд</div>
                <div className="font-mono-tabular text-xl font-bold text-[#89c459]">{snapshot.structures.length}</div>
              </div>
            </div>

            <div className="flex gap-3 justify-center">
              <button
                type="button"
                onClick={onRestart}
                className="px-5 py-2.5 text-sm font-semibold bg-[#cd412b] hover:bg-[#dc4b34] text-white rounded-sm flex items-center gap-2 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Почати заново</span>
              </button>
              <button
                type="button"
                onClick={onLeave}
                className="px-4 py-2.5 text-sm font-medium bg-[#1b1e1a] hover:bg-[#242823] text-slate-200 border border-white/15 rounded-sm transition-colors cursor-pointer"
              >
                До лобі
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
});
