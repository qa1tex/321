import React, { useEffect, useState } from 'react';
import { Flame, RefreshCw, Users, ArrowRight } from 'lucide-react';
import type { RoomSummary } from '../shared/gameTypes';

interface LobbyModalProps {
  initialRoomCode: string;
  connecting: boolean;
  error: string | null;
  onJoinRoom: (roomId: string, playerName: string) => void;
}

export const LobbyModal: React.FC<LobbyModalProps> = ({
  initialRoomCode,
  connecting,
  error,
  onJoinRoom,
}) => {
  const [playerName, setPlayerName] = useState('Мандрівник');
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);

  const fetchRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = await res.json();
        setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch {
      // Ignore network error during refresh
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    fetchRooms();
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onJoinRoom(roomCode.trim().toUpperCase(), playerName.trim() || 'Мандрівник');
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0c0e0c]/92 p-6">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 bg-[#141614] border border-white/15 rounded-sm p-8">
        {/* Left column: Identity & Join / Create form */}
        <div className="lg:col-span-7 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-2.5 mb-3">
              <span className="w-6 h-6 rounded-sm bg-[#cd412b] flex items-center justify-center text-white">
                <Flame className="w-4 h-4" />
              </span>
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                Кооперативне 3D-виживання · До 4 гравців
              </span>
            </div>
            <h1 className="font-display text-5xl font-bold tracking-wider uppercase text-slate-50 mb-3">
              ВАТРА
            </h1>
            <p className="text-sm leading-relaxed text-slate-300 max-w-md">
              Збирайте деревину та камінь у північному лісі, підтримуйте вогнище, зводьте укріплення, досліджуйте підземелля та відбивайте нічні хвилі хижаків.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="player-name" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Ваше ім’я
              </label>
              <input
                id="player-name"
                type="text"
                maxLength={16}
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Мандрівник"
                className="w-full px-3.5 py-2.5 text-sm bg-[#1b1e1a] border border-white/15 rounded-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#cd412b]"
              />
            </div>

            <div>
              <label htmlFor="room-code" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Код кімнати (залиште порожнім, щоб створити нову)
              </label>
              <div className="flex gap-2.5">
                <input
                  id="room-code"
                  type="text"
                  maxLength={8}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Напр. V7K2"
                  className="flex-1 px-3.5 py-2.5 text-sm font-mono-tabular uppercase bg-[#1b1e1a] border border-white/15 rounded-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#cd412b]"
                />
                <button
                  type="submit"
                  disabled={connecting}
                  className="px-5 py-2.5 text-sm font-semibold bg-[#cd412b] hover:bg-[#dc4b34] disabled:opacity-50 text-white rounded-sm transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>{roomCode.trim() ? 'Приєднатися' : 'Створити гру'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {error && (
              <p className="text-xs text-[#e26d5a] font-medium">{error}</p>
            )}
          </form>

          <div className="pt-4 border-t border-white/10 text-xs text-slate-400 flex flex-wrap gap-x-4 gap-y-1.5">
            <span>WASD — рух</span>
            <span aria-hidden="true">·</span>
            <span>Миша — огляд</span>
            <span aria-hidden="true">·</span>
            <span>Shift — біг</span>
            <span aria-hidden="true">·</span>
            <span>1–6 — слоти</span>
            <span aria-hidden="true">·</span>
            <span>I — інвентар</span>
            <span aria-hidden="true">·</span>
            <span>M — мапа</span>
            <span aria-hidden="true">·</span>
            <span>V — камера</span>
          </div>
        </div>

        {/* Right column: Active Co-op Rooms */}
        <div className="lg:col-span-5 flex flex-col justify-between border-t lg:border-t-0 lg:border-l border-white/10 pt-6 lg:pt-0 lg:pl-8">
          <div>
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-200 flex items-center gap-2">
                <Users className="w-4 h-4 text-[#cd412b]" />
                <span>Відкриті кімнати</span>
              </h2>
              <button
                type="button"
                onClick={fetchRooms}
                className="p-1.5 text-slate-400 hover:text-slate-100 transition-colors cursor-pointer"
                title="Оновити список"
              >
                <RefreshCw className={`w-4 h-4 ${loadingRooms ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {rooms.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400 border border-dashed border-white/12 rounded-sm px-4 bg-[#1b1e1a]/50">
                Зараз немає активних кімнат. Створіть нову та надішліть код або посилання друзям.
              </div>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {rooms.map((r) => (
                  <button
                    key={r.roomId}
                    type="button"
                    disabled={connecting}
                    onClick={() => onJoinRoom(r.roomId, playerName.trim() || 'Мандрівник')}
                    className="w-full flex items-center justify-between px-3.5 py-2.5 bg-[#1b1e1a] hover:bg-[#232722] border border-white/12 rounded-sm text-left transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-sm font-mono-tabular font-bold text-slate-100">
                        {r.roomId}
                      </div>
                      <div className="text-xs text-slate-400">
                        День {r.dayCount} · {r.phase === 'night' ? 'Ніч' : 'День'}
                      </div>
                    </div>
                    <div className="text-xs font-mono-tabular text-[#89c459] font-semibold">
                      {r.playerCount}/{r.maxPlayers}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-white/10 text-xs text-slate-400 leading-relaxed">
            Порада: щоб грати удвох на одному пристрої, відкрийте це посилання у сусідній вкладці та введіть код кімнати.
          </div>
        </div>
      </div>
    </div>
  );
};
