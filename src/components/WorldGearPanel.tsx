import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Archive,
  Backpack,
  Compass,
  Crosshair,
  Home,
  Navigation,
  Radar,
  Search,
  Shield,
  Sparkles,
  Square,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import type { BotView, InventorySlotItem } from '../shared/types';

interface WorldGearPanelProps {
  bot: BotView;
  onBotUpdated: (bot: BotView) => void;
}

type PanelTab = 'radar' | 'inventory' | 'activity';

const RADAR_RANGE = 64;

function formatItemLabel(item: InventorySlotItem | null): string {
  if (!item) return 'Empty';
  return item.displayName || item.name.replace(/_/g, ' ');
}

export function WorldGearPanel({ bot, onBotUpdated }: WorldGearPanelProps) {
  const { config, runtime } = bot;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [panelTab, setPanelTab] = useState<PanelTab>('radar');
  const [activitySearch, setActivitySearch] = useState('');
  const [watchedOnly, setWatchedOnly] = useState(false);
  const [gotoX, setGotoX] = useState('');
  const [gotoY, setGotoY] = useState('');
  const [gotoZ, setGotoZ] = useState('');
  const [followTarget, setFollowTarget] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isOnline = runtime.status === 'online';
  const radar = runtime.radar;
  const inventory = runtime.inventory;
  const navigation = runtime.navigation ?? { mode: 'idle', targetLabel: null };
  const nearbyPlayers = (radar?.entities ?? []).filter((e) => e.kind === 'player');
  const onlinePlayers = runtime.onlinePlayers ?? [];
  const playerActivity = runtime.playerActivity ?? [];

  // Seed goto coordinates once when bot position first appears and inputs are empty
  useEffect(() => {
    if (runtime.playerPosition && gotoX === '' && gotoY === '' && gotoZ === '') {
      setGotoX(String(Math.round(runtime.playerPosition.x)));
      setGotoY(String(Math.round(runtime.playerPosition.y)));
      setGotoZ(String(Math.round(runtime.playerPosition.z)));
    }
  }, [config.id, runtime.playerPosition, gotoX, gotoY, gotoZ]);

  useEffect(() => {
    setActionMsg(null);
    setGotoX('');
    setGotoY('');
    setGotoZ('');
    setFollowTarget('');
  }, [config.id]);

  // Draw crisp 2D radar canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 240;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    const cx = size / 2;
    const cy = size / 2;
    const maxR = size / 2 - 14;

    ctx.clearRect(0, 0, size, size);

    // Background disc
    ctx.fillStyle = '#090C0F';
    ctx.beginPath();
    ctx.arc(cx, cy, maxR + 6, 0, Math.PI * 2);
    ctx.fill();

    // Crosshairs
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Concentric range rings (16m, 32m, 64m)
    const rings = [16, 32, 64];
    ctx.font = '10px monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
    for (const ringDist of rings) {
      const r = (ringDist / RADAR_RANGE) * maxR;
      ctx.strokeStyle =
        ringDist === 64 ? 'rgba(51, 65, 85, 0.8)' : 'rgba(148, 163, 184, 0.16)';
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillText(`${ringDist}m`, cx + 3, cy - r + 10);
    }

    // Cardinal hints (North = -Z up, East = +X right)
    ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
    ctx.textAlign = 'center';
    ctx.fillText('N', cx, 11);
    ctx.fillText('S', cx, size - 4);
    ctx.textAlign = 'left';
    ctx.fillText('W', 4, cy + 3);
    ctx.textAlign = 'right';
    ctx.fillText('E', size - 4, cy + 3);
    ctx.textAlign = 'left';

    // Guard ring overlay when proximity guard enabled
    if (config.proximityGuard?.enabled) {
      const guardR = Math.min(maxR, (config.proximityGuard.radiusBlocks / RADAR_RANGE) * maxR);
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, guardR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    if (isOnline && radar?.supported) {
      // Bot heading cone: Mineflayer yaw 0 faces South (+Z), PI/2 faces West (-X), -PI/2 faces East (+X), PI faces North (-Z)
      const dirX = -Math.sin(radar.yaw);
      const dirZ = -Math.cos(radar.yaw);
      const screenAngle = Math.atan2(dirZ, dirX);
      ctx.save();
      ctx.fillStyle = 'rgba(34, 197, 94, 0.16)';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, 42, screenAngle - 0.38, screenAngle + 0.38);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Entities
      for (const ent of radar.entities) {
        const px = cx + Math.max(-1, Math.min(1, ent.dx / RADAR_RANGE)) * maxR;
        const py = cy + Math.max(-1, Math.min(1, ent.dz / RADAR_RANGE)) * maxR;
        let fill = '#94A3B8';
        if (ent.kind === 'player') {
          fill = ent.whitelisted ? '#22C55E' : '#F59E0B';
        } else if (ent.kind === 'hostile') {
          fill = '#F43F5E';
        }
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.arc(px, py, ent.kind === 'player' ? 4.5 : 3, 0, Math.PI * 2);
        ctx.fill();

        if (ent.kind === 'player') {
          ctx.fillStyle = ent.whitelisted ? '#BBF7D0' : '#FDE68A';
          ctx.font = '10px monospace';
          ctx.fillText(ent.name.slice(0, 12), Math.min(size - 56, px + 6), Math.max(12, py - 3));
        }
      }
    }

    // Bot center dot
    ctx.fillStyle = isOnline ? '#22C55E' : '#475569';
    ctx.beginPath();
    ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0B0E11';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }, [isOnline, radar, config.proximityGuard, panelTab]);

  const runNav = async (
    label: string,
    payload:
      | { action: 'goto'; x: number; y: number; z: number }
      | { action: 'follow'; username: string }
      | { action: 'sethome' | 'home' | 'stop' }
  ) => {
    setBusyAction(label);
    setActionMsg(null);
    try {
      const res = await api.navigateBot(config.id, payload);
      onBotUpdated(res.bot);
      setActionMsg({ type: 'ok', text: `Navigation: ${label}` });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Navigation failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const runInv = async (
    label: string,
    payload: { action: 'equip_best' | 'drop_junk' } | { action: 'drop_slot'; slot: number }
  ) => {
    setBusyAction(label);
    setActionMsg(null);
    try {
      const res = await api.inventoryAction(config.id, payload);
      onBotUpdated(res.bot);
      setActionMsg({ type: 'ok', text: `Gear: ${label}` });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Inventory action failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const runStash = async (label: string, action: 'stash_now' | 'scan_nearest_chest') => {
    setBusyAction(label);
    setActionMsg(null);
    try {
      const res = await api.stashAction(config.id, action);
      onBotUpdated(res.bot);
      setActionMsg({ type: 'ok', text: `Stash: ${label}` });
    } catch (err) {
      setActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Stash action failed.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGotoSubmit = (e: FormEvent) => {
    e.preventDefault();
    const x = Number(gotoX);
    const y = Number(gotoY);
    const z = Number(gotoZ);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      setActionMsg({ type: 'err', text: 'Enter valid numeric X, Y, Z coordinates.' });
      return;
    }
    void runNav(`Goto ${Math.round(x)}, ${Math.round(y)}, ${Math.round(z)}`, {
      action: 'goto',
      x,
      y,
      z,
    });
  };

  const handleFollowSubmit = (e: FormEvent) => {
    e.preventDefault();
    const target = followTarget.trim();
    if (!target) return;
    void runNav(`Follow ${target}`, { action: 'follow', username: target });
  };

  const pos = runtime.playerPosition;
  const home = config.gearNav?.homeAnchor ?? null;
  const isJava = config.edition === 'java';
  const stashChest = config.stash?.chestPos ?? null;

  const filteredActivity = playerActivity.filter((ev) => {
    if (watchedOnly && !ev.watched) return false;
    if (activitySearch.trim()) {
      return ev.playerName.toLowerCase().includes(activitySearch.trim().toLowerCase());
    }
    return true;
  });

  return (
    <div className="bg-[#12161B] border border-[#242B35] rounded-xl overflow-hidden flex flex-col">
      <div className="px-4 py-2.5 bg-[#12161B] border-b border-[#242B35] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
          <Radar className="w-4 h-4 text-emerald-400" />
          <span>World, Gear &amp; Activity</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
          {runtime.health !== null && <span>HP {Math.round(runtime.health)}/20</span>}
          {runtime.food !== null && <span>Food {Math.round(runtime.food)}/20</span>}
        </div>
      </div>

      <div className="px-3 pt-2.5 pb-2 bg-[#0B0E11] border-b border-[#242B35] flex items-center gap-1 overflow-x-auto">
        {(
          [
            ['radar', 'Radar & Nav'],
            ['inventory', 'Inventory & Stash'],
            ['activity', `Activity (${onlinePlayers.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setPanelTab(id)}
            className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              panelTab === id
                ? 'bg-[#1E252E] text-slate-100 border border-[#2E3846]'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 space-y-4 overflow-y-auto max-h-[560px]">
        {actionMsg && (
          <div
            className={`px-3 py-1.5 rounded-lg border text-xs ${
              actionMsg.type === 'ok'
                ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
            }`}
          >
            {actionMsg.text}
          </div>
        )}

        {panelTab === 'radar' && (
          <>
        {/* Radar & Nearby Entities */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
          <div className="sm:col-span-6 flex flex-col items-center bg-[#0B0E11] border border-[#242B35] rounded-xl p-3">
            <canvas
              ref={canvasRef}
              width={240}
              height={240}
              className="w-[220px] h-[220px] max-w-full"
              aria-label="Live 2D entity proximity radar"
            />
            <div className="w-full mt-2 pt-2 border-t border-[#242B35] flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400">
              <span>
                {pos
                  ? `${Math.round(pos.x)}, ${Math.round(pos.y)}, ${Math.round(pos.z)}`
                  : 'Position N/A'}
              </span>
              <span className="text-slate-500">64m scan</span>
            </div>
          </div>

          <div className="sm:col-span-6 bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-200">Nearby Entities</span>
              <span className="font-mono tabular-nums text-slate-400">
                {radar?.entities.length ?? 0}
              </span>
            </div>

            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                Trusted
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-500" />
                Unknown
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-rose-500" />
                Hostile
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-slate-400" />
                Mob
              </span>
            </div>

            {!isOnline ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Connect bot to stream live 2D radar entities.
              </p>
            ) : radar && !radar.supported ? (
              <p className="text-xs text-amber-300/90 leading-relaxed py-2">
                {radar.reason ?? 'Radar is unsupported on this protocol.'}
              </p>
            ) : (radar?.entities.length ?? 0) === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No players or mobs within 64 blocks.
              </p>
            ) : (
              <div className="max-h-[156px] overflow-y-auto divide-y divide-[#1C222B] text-xs">
                {radar?.entities.slice(0, 12).map((ent) => (
                  <div
                    key={ent.id}
                    className="py-1.5 flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          ent.kind === 'player'
                            ? ent.whitelisted
                              ? 'bg-emerald-500'
                              : 'bg-amber-500'
                            : ent.kind === 'hostile'
                            ? 'bg-rose-500'
                            : 'bg-slate-400'
                        }`}
                      />
                      <span className="truncate text-slate-200">{ent.name}</span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono tabular-nums text-[11px] text-slate-400">
                        {ent.distance}m
                      </span>
                      {ent.kind === 'player' && isJava && (
                        <button
                          type="button"
                          onClick={() =>
                            void runNav(`Follow ${ent.name}`, {
                              action: 'follow',
                              username: ent.name,
                            })
                          }
                          title={`Follow ${ent.name}`}
                          className="text-[10px] px-1.5 py-0.5 rounded bg-[#181D24] hover:bg-emerald-950/60 border border-[#242B35] text-emerald-300 cursor-pointer"
                        >
                          Follow
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Java Pathfinder Navigation Controls */}
        <div className="bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Compass className="w-3.5 h-3.5 text-emerald-400" />
              <span>Pathfinder Navigation</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {navigation.mode === 'idle'
                ? 'Idle'
                : `${navigation.mode.replace('_', ' ')}${
                    navigation.targetLabel ? `: ${navigation.targetLabel}` : ''
                  }`}
            </span>
          </div>

          {!isJava ? (
            <p className="text-xs text-slate-500">
              Pathfinder Goto, Return-to-Home, and Follow Player require Java Edition chunks.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={!isOnline || busyAction !== null}
                  onClick={() => void runNav('Set Home', { action: 'sethome' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Crosshair className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Set Home</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline || !home || busyAction !== null}
                  onClick={() => void runNav('Return Home', { action: 'home' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Home className="w-3.5 h-3.5 text-sky-400" />
                  <span>Go Home</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline || navigation.mode === 'idle' || busyAction !== null}
                  onClick={() => void runNav('Stop Nav', { action: 'stop' })}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Square className="w-3 h-3 text-rose-400" />
                  <span>Stop Nav</span>
                </button>
                {home && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 ml-auto">
                    Home: {home.x}, {home.y}, {home.z}
                  </span>
                )}
              </div>

              <form onSubmit={handleGotoSubmit} className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  aria-label="Target X coordinate"
                  placeholder="X"
                  value={gotoX}
                  onChange={(e) => setGotoX(e.target.value)}
                  className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                />
                <input
                  type="number"
                  aria-label="Target Y coordinate"
                  placeholder="Y"
                  value={gotoY}
                  onChange={(e) => setGotoY(e.target.value)}
                  className="w-16 px-2 py-1.5 text-xs font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                />
                <input
                  type="number"
                  aria-label="Target Z coordinate"
                  placeholder="Z"
                  value={gotoZ}
                  onChange={(e) => setGotoZ(e.target.value)}
                  className="w-20 px-2 py-1.5 text-xs font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!isOnline || busyAction !== null}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer whitespace-nowrap"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  <span>Goto XYZ</span>
                </button>
              </form>

              <form onSubmit={handleFollowSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  list={`nearby-players-${config.id}`}
                  value={followTarget}
                  onChange={(e) => setFollowTarget(e.target.value)}
                  placeholder="Follow player username..."
                  className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600"
                />
                <datalist id={`nearby-players-${config.id}`}>
                  {nearbyPlayers.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
                <button
                  type="submit"
                  disabled={!isOnline || !followTarget.trim() || busyAction !== null}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Follow</span>
                </button>
              </form>
            </>
          )}
        </div>
          </>
        )}

        {panelTab === 'inventory' && (
          <>
        {/* Live Inventory & Gear Actions */}
        <div className="bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
              <Backpack className="w-3.5 h-3.5 text-emerald-400" />
              <span>Equipment &amp; Inventory</span>
            </div>
            {isJava && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!isOnline || busyAction !== null}
                  onClick={() => void runInv('Equip Best', { action: 'equip_best' })}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#181D24] hover:bg-emerald-950/60 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Equip Best</span>
                </button>
                <button
                  type="button"
                  disabled={!isOnline || busyAction !== null}
                  onClick={() => void runInv('Drop Junk', { action: 'drop_junk' })}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Drop Junk</span>
                </button>
              </div>
            )}
          </div>

          {!isOnline ? (
            <p className="text-xs text-slate-500 py-3 text-center">
              Connect bot to inspect equipped armor, offhand totem, and backpack slots.
            </p>
          ) : inventory && !inventory.supported ? (
            <p className="text-xs text-amber-300/90 leading-relaxed">
              {inventory.reason ?? 'Inventory inspection is unsupported on this protocol.'}
            </p>
          ) : inventory ? (
            <>
              {/* Armor & Offhand Strip */}
              <div className="grid grid-cols-5 gap-1.5 text-[10px]">
                {(
                  [
                    ['Head', inventory.armor.head],
                    ['Chest', inventory.armor.chest],
                    ['Legs', inventory.armor.legs],
                    ['Feet', inventory.armor.feet],
                    ['Offhand', inventory.armor.offhand],
                  ] as const
                ).map(([label, slotItem]) => (
                  <div
                    key={label}
                    className={`p-1.5 rounded-lg border ${
                      slotItem
                        ? 'bg-[#12161B] border-emerald-500/30 text-slate-200'
                        : 'bg-[#090C0F] border-[#1E242D] text-slate-500'
                    }`}
                    title={formatItemLabel(slotItem)}
                  >
                    <div className="flex items-center justify-between text-[9px] uppercase tracking-wider text-slate-400">
                      <span>{label}</span>
                      <Shield className="w-2.5 h-2.5 opacity-60" />
                    </div>
                    <div className="truncate font-mono mt-0.5 text-[10px]">
                      {slotItem ? slotItem.name.replace(/_/g, ' ') : '—'}
                    </div>
                    {slotItem?.durabilityPct !== null && slotItem?.durabilityPct !== undefined && (
                      <div className="mt-1 h-1 rounded-full bg-[#1C222B] overflow-hidden">
                        <div
                          className={`h-full ${
                            slotItem.durabilityPct > 35 ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${slotItem.durabilityPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Backpack Items */}
              {inventory.items.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-2">Backpack is empty.</p>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[150px] overflow-y-auto">
                  {inventory.items.map((item) => (
                    <div
                      key={`${item.slot}-${item.name}`}
                      className="px-2 py-1.5 rounded-lg bg-[#12161B] border border-[#242B35] flex items-center justify-between gap-1.5 text-[11px]"
                      title={`${item.displayName} (slot ${item.slot})`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-slate-200 font-mono">
                          {item.name.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-400">
                          x{item.count}
                          {item.durabilityPct !== null ? ` · ${item.durabilityPct}%` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() =>
                          void runInv(`Drop ${item.name}`, {
                            action: 'drop_slot',
                            slot: item.slot,
                          })
                        }
                        title={`Drop ${item.displayName}`}
                        className="p-1 rounded hover:bg-rose-950/60 text-slate-500 hover:text-rose-300 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-slate-500 py-3 text-center">Waiting for telemetry...</p>
          )}
        </div>

        {/* Auto-Chest Stash Quick Controls */}
        {isJava && (
          <div className="bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                <Archive className="w-3.5 h-3.5 text-emerald-400" />
                <span>Chest Stash</span>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {stashChest ? `${stashChest.x}, ${stashChest.y}, ${stashChest.z}` : 'No chest saved'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={!isOnline || busyAction !== null}
                onClick={() => void runStash('Scan Chest', 'scan_nearest_chest')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-sky-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>Scan Nearby Chest</span>
              </button>
              <button
                type="button"
                disabled={!isOnline || !stashChest || busyAction !== null}
                onClick={() => void runStash('Stash Now', 'stash_now')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-emerald-950/60 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Stash Now</span>
              </button>
            </div>
          </div>
        )}
          </>
        )}

        {panelTab === 'activity' && (
          <div className="space-y-3 text-xs">
            {/* Online Players Roster */}
            <div className="bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-200 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  Online Players ({onlinePlayers.length})
                </span>
                {!isOnline && <span className="text-[11px] text-slate-500">Bot offline</span>}
              </div>

              {onlinePlayers.length === 0 ? (
                <p className="text-slate-500 py-2 text-center">
                  {isOnline ? 'No other players detected yet.' : 'Start bot to inspect server roster.'}
                </p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-[110px] overflow-y-auto">
                  {onlinePlayers.map((p) => (
                    <span
                      key={p.playerName}
                      className="px-2 py-1 rounded bg-[#12161B] border border-[#242B35] font-mono text-[11px] text-slate-200"
                    >
                      {p.playerName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Join/Leave Activity History */}
            <div className="bg-[#0B0E11] border border-[#242B35] rounded-xl p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-200">Join / Leave History</span>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={watchedOnly}
                    onChange={(e) => setWatchedOnly(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Watched only</span>
                </label>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Filter player username..."
                  className="w-full pl-8 pr-2.5 py-1.5 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600"
                />
              </div>

              {filteredActivity.length === 0 ? (
                <p className="text-slate-500 py-4 text-center">
                  No player join/leave events recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-[#1C222B] max-h-[240px] overflow-y-auto">
                  {filteredActivity.slice(0, 50).map((ev) => (
                    <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={
                              ev.event === 'join'
                                ? 'text-emerald-400 font-semibold'
                                : 'text-amber-400 font-semibold'
                            }
                          >
                            {ev.event === 'join' ? '+' : '−'}
                          </span>
                          <span className="font-mono text-slate-200 truncate">
                            {ev.playerName}
                          </span>
                          {ev.watched && (
                            <span className="text-[10px] text-amber-300 font-semibold">
                              · WATCHED
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] font-mono tabular-nums text-slate-500">
                          {new Date(ev.timestamp).toLocaleTimeString()}
                        </div>
                      </div>
                      {ev.sessionDurationSec !== null && (
                        <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                          {ev.sessionDurationSec}s
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
