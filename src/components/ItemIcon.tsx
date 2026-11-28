import React from 'react';
import {
  Apple,
  Axe,
  Crosshair,
  Flame,
  FlaskConical,
  Hammer,
  Hexagon,
  KeyRound,
  Mountain,
  PawPrint,
  Shield,
  Sparkles,
  Sword,
  Tent,
  Trees,
  Wrench,
} from 'lucide-react';
import type { ItemId } from '../shared/gameTypes';

interface ItemIconProps {
  itemId: ItemId;
  className?: string;
}

export const ItemIcon: React.FC<ItemIconProps> = ({ itemId, className = 'w-5 h-5' }) => {
  switch (itemId) {
    case 'stone_axe':
      return <Axe className={`${className} text-slate-200`} />;
    case 'runic_axe':
      return <Axe className={`${className} text-sky-300`} />;
    case 'hunting_bow':
      return <Crosshair className={`${className} text-amber-300`} />;
    case 'torch':
      return <Flame className={`${className} text-[#ff8c38]`} />;
    case 'ember_heart':
      return <Flame className={`${className} text-[#ff5a1f]`} />;
    case 'dungeon_key':
      return <KeyRound className={`${className} text-amber-300`} />;
    case 'arrow':
      return <Sword className={`${className} text-amber-200 rotate-45`} />;
    case 'healing_salve':
      return <FlaskConical className={`${className} text-emerald-400`} />;
    case 'berry':
      return <Apple className={`${className} text-rose-400`} />;
    case 'wall_kit':
      return <Shield className={`${className} text-amber-400`} />;
    case 'tower_kit':
      return <Sparkles className={`${className} text-orange-400`} />;
    case 'tent_kit':
      return <Tent className={`${className} text-emerald-300`} />;
    case 'wood':
      return <Trees className={`${className} text-amber-500`} />;
    case 'stone':
      return <Mountain className={`${className} text-slate-400`} />;
    case 'wolf_pelt':
      return <PawPrint className={`${className} text-stone-300`} />;
    case 'fang':
      return <Wrench className={`${className} text-slate-100`} />;
    case 'iron_scrap':
      return <Hammer className={`${className} text-sky-300`} />;
    case 'ancient_rune':
      return <Hexagon className={`${className} text-cyan-300`} />;
  }
};
