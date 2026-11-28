import React, { useMemo, useState } from 'react';
import { Hammer, Package, X } from 'lucide-react';
import {
  CRAFT_RECIPES,
  HOTBAR_SIZE,
  ITEMS,
  countItemInInventory,
  type CraftCategory,
  type CraftRecipe,
  type InventorySlot,
  type PlayerState,
} from '../shared/gameTypes';
import { ItemIcon } from './ItemIcon';

interface InventoryModalProps {
  player: PlayerState;
  onClose: () => void;
  onMoveItem: (fromSlot: number, toSlot: number) => void;
  onSelectHotbar: (slot: number) => void;
  onCraft: (recipeId: string) => void;
  onUseItem: (slot: number) => void;
}

const CRAFT_TABS: { id: CraftCategory; label: string }[] = [
  { id: 'all', label: 'Усе' },
  { id: 'tools', label: 'Інструменти' },
  { id: 'weapons', label: 'Зброя' },
  { id: 'structures', label: 'Споруди' },
  { id: 'consumables', label: 'Зілля та їжа' },
];

export const InventoryModal: React.FC<InventoryModalProps> = ({
  player,
  onClose,
  onMoveItem,
  onSelectHotbar,
  onCraft,
  onUseItem,
}) => {
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);
  const [dragFromSlot, setDragFromSlot] = useState<number | null>(null);
  const [dragOverSlot, setDragOverSlot] = useState<number | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<number | null>(null);
  const [craftTab, setCraftTab] = useState<CraftCategory>('all');

  const inventory = player.inventory;

  const filteredRecipes = useMemo(() => {
    if (craftTab === 'all') return CRAFT_RECIPES;
    return CRAFT_RECIPES.filter((r) => r.category === craftTab);
  }, [craftTab]);

  const inspectSlotIndex = hoveredSlot ?? selectedSlot;
  const inspectedItem = useMemo(() => {
    if (inspectSlotIndex === null) return null;
    const s = inventory[inspectSlotIndex];
    return s ? { slot: s, def: ITEMS[s.itemId], slotIndex: inspectSlotIndex } : null;
  }, [inspectSlotIndex, inventory]);

  const handleSlotClick = (idx: number) => {
    if (selectedSlot === null) {
      if (inventory[idx]) {
        setSelectedSlot(idx);
      } else if (idx < HOTBAR_SIZE) {
        onSelectHotbar(idx);
      }
      return;
    }

    if (selectedSlot === idx) {
      setSelectedSlot(null);
      if (idx < HOTBAR_SIZE) {
        onSelectHotbar(idx);
      }
      return;
    }

    onMoveItem(selectedSlot, idx);
    setSelectedSlot(null);
  };

  const handleSlotRightClick = (e: React.MouseEvent, idx: number) => {
    e.preventDefault();
    const s = inventory[idx];
    if (!s) return;
    const def = ITEMS[s.itemId];
    if (def.category === 'consumable') {
      onUseItem(idx);
    } else if (idx >= HOTBAR_SIZE) {
      const emptyHotbar = inventory.slice(0, HOTBAR_SIZE).findIndex((x) => !x);
      const targetSlot = emptyHotbar >= 0 ? emptyHotbar : player.activeSlot;
      onMoveItem(idx, targetSlot);
      onSelectHotbar(targetSlot);
    } else {
      onSelectHotbar(idx);
    }
    setSelectedSlot(null);
  };

  const renderSlot = (idx: number, isHotbar: boolean) => {
    const slotData: InventorySlot | null = inventory[idx] ?? null;
    const def = slotData ? ITEMS[slotData.itemId] : null;
    const isSelected = selectedSlot === idx;
    const isEquipped = isHotbar && player.activeSlot === idx;
    const isDragTarget = dragOverSlot === idx;

    return (
      <button
        key={idx}
        type="button"
        draggable={Boolean(slotData)}
        onDragStart={(e) => {
          setDragFromSlot(idx);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', String(idx));
        }}
        onDragOver={(e) => {
          e.preventDefault();
          if (dragOverSlot !== idx) setDragOverSlot(idx);
        }}
        onDragLeave={() => {
          if (dragOverSlot === idx) setDragOverSlot(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const raw = e.dataTransfer.getData('text/plain');
          const fromIdx = dragFromSlot !== null ? dragFromSlot : Number(raw);
          setDragFromSlot(null);
          setDragOverSlot(null);
          if (Number.isInteger(fromIdx) && fromIdx !== idx) {
            onMoveItem(fromIdx, idx);
            setSelectedSlot(null);
          }
        }}
        onDragEnd={() => {
          setDragFromSlot(null);
          setDragOverSlot(null);
        }}
        onClick={() => handleSlotClick(idx)}
        onDoubleClick={() => {
          if (!slotData) return;
          if (ITEMS[slotData.itemId].category === 'consumable') {
            onUseItem(idx);
          } else if (isHotbar) {
            onSelectHotbar(idx);
          }
        }}
        onContextMenu={(e) => handleSlotRightClick(e, idx)}
        onMouseEnter={() => setHoveredSlot(idx)}
        onMouseLeave={() => {
          if (hoveredSlot === idx) setHoveredSlot(null);
        }}
        className={`relative h-14 w-14 rounded-sm border flex flex-col items-center justify-center transition-colors select-none cursor-pointer ${
          isDragTarget
            ? 'bg-[#2a343b] border-amber-400'
            : isSelected
              ? 'bg-[#36261d] border-[#cd412b]'
              : isEquipped
                ? 'bg-[#2d628c] border-[#5ba3d9]'
                : 'bg-[#1b1e1a] border-white/12 hover:border-white/28 hover:bg-[#232722]'
        }`}
      >
        {isHotbar && (
          <span
            className={`absolute top-1 left-1.5 text-[10px] font-mono-tabular leading-none ${
              isEquipped ? 'text-sky-100' : 'text-slate-400'
            }`}
          >
            {idx + 1}
          </span>
        )}
        {slotData && def && (
          <>
            <ItemIcon itemId={slotData.itemId} className="w-6 h-6" />
            {slotData.count > 1 && (
              <span className="absolute bottom-1 right-1.5 text-[11px] font-bold font-mono-tabular text-white leading-none">
                x{slotData.count}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  const canCraftRecipe = (recipe: CraftRecipe) =>
    recipe.ingredients.every((ing) => countItemInInventory(inventory, ing.itemId) >= ing.count);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#090b09]/78 p-4 pointer-events-auto"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-4xl bg-[#141614] border border-white/15 rounded-sm overflow-hidden flex flex-col max-h-[88vh]">
        {/* Rust-style Header */}
        <div className="flex items-center justify-between px-5 py-3 border-b border-white/12 bg-[#1a1d19]">
          <div className="flex items-center gap-3">
            <span className="w-7 h-7 rounded-sm bg-[#cd412b] flex items-center justify-center text-white">
              <Package className="w-4 h-4" />
            </span>
            <div>
              <h2 className="font-display text-base font-bold tracking-wider uppercase text-slate-100 leading-tight">
                Інвентар та Швидкий крафт
              </h2>
              <p className="text-[11px] text-slate-400 hidden sm:block">
                Перетягування або клік — перемістити · ПКМ — використати / взяти в руку
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#232722] hover:bg-[#cd412b] border border-white/12 text-slate-200 hover:text-white rounded-sm text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
          >
            <X className="w-3.5 h-3.5" />
            <span>Закрити (I)</span>
          </button>
        </div>

        {/* Main Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-[auto_1fr] gap-5 p-5 overflow-y-auto">
          {/* Left Column: Backpack + Quickbar + Inspector */}
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Наплічник (18)
                </span>
                {selectedSlot !== null && (
                  <span className="text-[11px] text-[#e9964a]">Оберіть цільову комірку...</span>
                )}
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {Array.from({ length: 18 }, (_, i) => renderSlot(HOTBAR_SIZE + i, false))}
              </div>
            </div>

            <div className="pt-3 border-t border-white/10">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Панель швидкого доступу (1–6)
                </span>
                <span className="text-[11px] text-slate-400">
                  У руці:{' '}
                  <strong className="text-slate-100">
                    {player.equippedItem ? ITEMS[player.equippedItem].name : 'Порожня рука'}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {Array.from({ length: HOTBAR_SIZE }, (_, i) => renderSlot(i, true))}
              </div>
            </div>

            {/* Stationary Item Inspector */}
            <div className="min-h-[124px] rounded-sm bg-[#1b1e1a] border border-white/12 p-3.5">
              {inspectedItem ? (
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-sm bg-[#141614] border border-white/12 flex items-center justify-center shrink-0">
                        <ItemIcon itemId={inspectedItem.slot.itemId} className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-100 leading-tight">
                          {inspectedItem.def.name}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {inspectedItem.def.categoryLabel} · У стосі:{' '}
                          <span className="font-mono-tabular text-slate-200">
                            {inspectedItem.slot.count}/{inspectedItem.def.maxStack}
                          </span>
                        </div>
                      </div>
                    </div>

                    {inspectedItem.def.category === 'consumable' && (
                      <button
                        type="button"
                        onClick={() => onUseItem(inspectedItem.slotIndex)}
                        className="px-2.5 py-1 bg-[#5d8c37] hover:bg-[#6fa443] text-white text-[11px] font-semibold rounded-sm cursor-pointer shrink-0"
                      >
                        Використати
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {inspectedItem.def.desc}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1.5 border-t border-white/10 text-[11px] text-[#e9964a]">
                    {inspectedItem.def.stats.map((st, idx) => (
                      <span key={idx} className="whitespace-nowrap">
                        · {st}
                      </span>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 py-6 text-center">
                  Наведіть або клікніть предмет, щоб переглянути його характеристики.
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Rust Quick Craft Panel */}
          <div className="flex flex-col min-h-0 border-t lg:border-t-0 lg:border-l border-white/10 pt-4 lg:pt-0 lg:pl-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Hammer className="w-4 h-4 text-[#cd412b]" />
                <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider">
                  Швидкий крафт
                </h3>
              </div>
            </div>

            {/* Category Tabs */}
            <div className="flex flex-wrap gap-1 mb-3">
              {CRAFT_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCraftTab(tab.id)}
                  className={`px-2.5 py-1 rounded-sm text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap border ${
                    craftTab === tab.id
                      ? 'bg-[#cd412b] text-white border-[#e26d5a]'
                      : 'bg-[#1b1e1a] text-slate-300 border-white/10 hover:bg-[#232722] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Recipes List */}
            <div className="space-y-1.5 overflow-y-auto max-h-[385px] pr-1">
              {filteredRecipes.map((recipe) => {
                const outDef = ITEMS[recipe.outputItemId];
                const craftable = canCraftRecipe(recipe);

                return (
                  <div
                    key={recipe.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-2.5 rounded-sm bg-[#1b1e1a] border border-white/10"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-sm bg-[#141614] border border-white/12 flex items-center justify-center shrink-0">
                        <ItemIcon itemId={recipe.outputItemId} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-slate-100 truncate">
                            {outDef.name}
                          </span>
                          {recipe.outputCount > 1 && (
                            <span className="text-xs font-mono-tabular font-bold text-[#e9964a]">
                              ×{recipe.outputCount}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 line-clamp-1 mb-1">
                          {outDef.stats[0] || outDef.desc}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular">
                          {recipe.ingredients.map((ing) => {
                            const have = countItemInInventory(inventory, ing.itemId);
                            const ok = have >= ing.count;
                            return (
                              <span
                                key={ing.itemId}
                                className={`flex items-center gap-1 whitespace-nowrap ${
                                  ok ? 'text-[#89c459]' : 'text-[#e26d5a]'
                                }`}
                              >
                                <ItemIcon itemId={ing.itemId} className="w-3.5 h-3.5" />
                                <span>
                                  {ITEMS[ing.itemId].shortName}: {have}/{ing.count}
                                </span>
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!craftable}
                      onClick={() => onCraft(recipe.id)}
                      className="px-3 py-1.5 rounded-sm text-xs font-semibold bg-[#5d8c37] hover:bg-[#6fa443] disabled:bg-[#232722] disabled:text-slate-500 text-white transition-colors cursor-pointer disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                    >
                      Змайструвати
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
