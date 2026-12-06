import { useState } from 'react';
import {
  Activity,
  Copy,
  Pencil,
  Play,
  Plus,
  RotateCw,
  Search,
  Sliders,
  Square,
  Terminal,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { useNowTicker } from '../hooks/useNowTicker';
import {
  formatConnectionMode,
  formatCountdown,
  formatDuration,
  formatScheduleSummary,
  getLiveUptimeSeconds,
} from '../lib/formatters';
import { InGameAuthBanner } from './InGameAuthBanner';
import { MsAuthBanner } from './MsAuthBanner';
import { EditionVoxelIcon, LiveStatusIndicator } from './VoxelIcons';
import type { BotConfig, BotStatus, BotView, ServerPingResult } from '../shared/types';

interface BotManagerViewProps {
  bots: BotView[];
  onStart: (botId: string) => void;
  onStop: (botId: string) => void;
  onRestart: (botId: string) => void;
  onBulkStart: () => Promise<void>;
  onBulkStop: () => Promise<void>;
  onClone: (botId: string) => Promise<void>;
  onDelete: (botId: string) => Promise<void>;
  onEdit: (bot: BotConfig, status: BotStatus) => void;
  onCreate: () => void;
  onOpenConsole: (botId: string) => void;
  onOpenSettings: (botId: string) => void;
  onBotUpdated: (bot: BotView) => void;
}

type FilterKey = 'all' | 'online' | 'offline' | 'always_on' | 'crashed' | 'java' | 'bedrock';

export function BotManagerView({
  bots,
  onStart,
  onStop,
  onRestart,
  onBulkStart,
  onBulkStop,
  onClone,
  onDelete,
  onEdit,
  onCreate,
  onOpenConsole,
  onOpenSettings,
  onBotUpdated,
}: BotManagerViewProps) {
  const [filter, setFilter] = useState<FilterKey>('all');
  const [query, setQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [cloningId, setCloningId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState<'start' | 'stop' | null>(null);
  const [pingingId, setPingingId] = useState<string | null>(null);
  const [pingByBot, setPingByBot] = useState<Record<string, ServerPingResult>>({});

  const hasTickingBots = bots.some((b) =>
    ['online', 'waiting', 'reconnecting'].includes(b.runtime.status)
  );
  const nowMs = useNowTicker(hasTickingBots);

  const filtered = bots.filter(({ config, runtime }) => {
    if (filter === 'online' && runtime.status !== 'online') return false;
    if (filter === 'offline' && runtime.status !== 'offline') return false;
    if (filter === 'always_on' && !config.alwaysOn) return false;
    if (filter === 'crashed' && runtime.status !== 'crashed') return false;
    if (filter === 'java' && config.edition !== 'java') return false;
    if (filter === 'bedrock' && config.edition !== 'bedrock') return false;

    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      config.name.toLowerCase().includes(q) ||
      config.serverIp.toLowerCase().includes(q) ||
      config.username.toLowerCase().includes(q)
    );
  });

  const handleConfirmDelete = async (botId: string) => {
    setDeletingId(botId);
    try {
      await onDelete(botId);
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  const handleClone = async (botId: string) => {
    setCloningId(botId);
    try {
      await onClone(botId);
    } finally {
      setCloningId(null);
    }
  };

  const handlePing = async (config: BotConfig) => {
    setPingingId(config.id);
    try {
      const res = await api.pingServer({
        edition: config.edition,
        serverIp: config.serverIp,
        serverPort: config.serverPort,
        mcVersion: config.mcVersion,
      });
      setPingByBot((prev) => ({ ...prev, [config.id]: res.ping }));
    } catch (err) {
      setPingByBot((prev) => ({
        ...prev,
        [config.id]: {
          online: false,
          latencyMs: null,
          version: null,
          motd: null,
          playersOnline: null,
          playersMax: null,
          error: err instanceof Error ? err.message : 'Ping failed',
        },
      }));
    } finally {
      setPingingId(null);
    }
  };

  const handleBulkAction = async (mode: 'start' | 'stop') => {
    setBulkBusy(mode);
    try {
      if (mode === 'start') {
        await onBulkStart();
      } else {
        await onBulkStop();
      }
    } finally {
      setBulkBusy(null);
    }
  };

  const filterTabs: Array<{ id: FilterKey; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'online', label: 'Online' },
    { id: 'offline', label: 'Offline' },
    { id: 'always_on', label: '24/7 Always-On' },
    { id: 'crashed', label: 'Crashed' },
    { id: 'java', label: 'Java' },
    { id: 'bedrock', label: 'Bedrock' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#12161B] border border-[#242B35] rounded-lg overflow-x-auto">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filter === tab.id
                  ? 'bg-[#1E252E] text-slate-50 border border-[#2E3846]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] sm:w-60">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by name, IP, username..."
              aria-label="Search bots"
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {bots.length > 0 && (
            <>
              <button
                type="button"
                disabled={bulkBusy !== null}
                onClick={() => void handleBulkAction('start')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12161B] hover:bg-[#181D24] border border-[#242B35] text-emerald-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{bulkBusy === 'start' ? 'Starting...' : 'Start All'}</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy !== null}
                onClick={() => void handleBulkAction('stop')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#12161B] hover:bg-rose-950/40 border border-[#242B35] hover:border-rose-500/40 text-slate-300 hover:text-rose-200 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{bulkBusy === 'stop' ? 'Stopping...' : 'Stop All'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={onCreate}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>New Bot</span>
          </button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-slate-200">
            {bots.length === 0 ? 'No bots created yet' : 'No bots match your active filter'}
          </p>
          <p className="text-xs text-slate-500 mt-1">
            {bots.length === 0
              ? 'Deploy a Java, Bedrock, or Geyser bot to get started.'
              : 'Clear your search query or switch status filters.'}
          </p>
          {bots.length === 0 && (
            <button
              type="button"
              onClick={onCreate}
              className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Create Bot</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {filtered.map(({ config, runtime }) => {
            const isActive =
              runtime.status === 'online' ||
              runtime.status === 'waiting' ||
              runtime.status === 'connecting' ||
              runtime.status === 'authenticating' ||
              runtime.status === 'reconnecting';

            const liveSessionUptime = getLiveUptimeSeconds(
              runtime.status,
              runtime.connectedAt,
              runtime.uptimeSeconds,
              nowMs
            );
            const liveTotalUptime =
              runtime.totalUptimeSeconds + Math.max(0, liveSessionUptime - runtime.uptimeSeconds);
            const nextActionCountdown = formatCountdown(runtime.nextActionAt, nowMs);
            const autoLeaveCountdown = formatCountdown(runtime.autoLeaveAt, nowMs);
            const pingResult = pingByBot[config.id];

            return (
              <article
                key={config.id}
                className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <EditionVoxelIcon mode={config.connectionMode} className="w-9 h-9 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-slate-50 truncate">
                          {config.name}
                        </h3>
                        <div className="mt-0.5 text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{formatConnectionMode(config.connectionMode)}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{config.mcVersion}</span>
                          <span aria-hidden="true">·</span>
                          <span>{config.authMode === 'microsoft' ? 'Microsoft Auth' : 'Offline Auth'}</span>
                          {config.alwaysOn && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-400 font-medium">24/7 Always-On</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <LiveStatusIndicator status={runtime.status} />
                      {(nextActionCountdown || autoLeaveCountdown || runtime.statusDetail) && (
                        <div className="text-[11px] font-mono tabular-nums text-slate-400 mt-0.5">
                          {nextActionCountdown
                            ? `${runtime.statusDetail ? `${runtime.statusDetail} · ` : ''}${nextActionCountdown}`
                            : autoLeaveCountdown
                            ? `Auto-leave ${autoLeaveCountdown}`
                            : runtime.statusDetail}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-3 border-t border-[#242B35] text-xs">
                    <div>
                      <div className="text-slate-500">Server Endpoint</div>
                      <div className="mt-0.5 font-mono text-slate-200 truncate">
                        {config.serverIp}:{config.serverPort}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Bot Username</div>
                      <div className="mt-0.5 font-mono text-slate-200 truncate">
                        {config.username}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">
                        {runtime.status === 'online' ? 'Session Uptime' : 'Total Uptime'}
                      </div>
                      <div className="mt-0.5 font-mono tabular-nums text-slate-200">
                        {runtime.status === 'online'
                          ? formatDuration(liveSessionUptime)
                          : formatDuration(liveTotalUptime)}
                      </div>
                    </div>
                  </div>

                  <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span>Schedule: {formatScheduleSummary(config.schedule)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      {config.reconnect.maxAttempts === 0
                        ? 'Unlimited kick retries'
                        : `Max ${config.reconnect.maxAttempts} retries`}
                      {config.reconnect.smartJitter !== false ? ' (Jittered)' : ''}
                    </span>
                    {(config.autoCycle.joinDelayMs > 0 ||
                      config.autoCycle.leaveDelayMs > 0 ||
                      config.autoCycle.autoLeaveEnabled) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">
                          Join {Math.round(config.autoCycle.joinDelayMs / 1000)}s / Leave{' '}
                          {Math.round(config.autoCycle.leaveDelayMs / 1000)}s
                          {config.autoCycle.autoLeaveEnabled
                            ? ` · Cycle ${Math.round(config.autoCycle.stayOnlineMs / 60000)}m`
                            : ''}
                        </span>
                      </>
                    )}
                    {(config.automation?.joinCommands.length ?? 0) > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-emerald-400/90">
                          {config.automation.joinCommands.length} join cmd
                          {config.automation.joinCommands.length > 1 ? 's' : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {pingResult && (
                    <div
                      className={`p-2.5 rounded-lg border text-xs font-mono ${
                        pingResult.online
                          ? 'bg-emerald-950/25 border-emerald-500/30 text-emerald-200'
                          : 'bg-[#0B0E11] border-[#242B35] text-slate-400'
                      }`}
                    >
                      {pingResult.online ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Server Online · {pingResult.playersOnline ?? '?'}/
                            {pingResult.playersMax ?? '?'} players · {pingResult.version ?? 'MC'}
                          </span>
                          {pingResult.latencyMs !== null && <span>{pingResult.latencyMs}ms</span>}
                        </div>
                      ) : (
                        <span>Server unreachable: {pingResult.error ?? 'No response'}</span>
                      )}
                    </div>
                  )}

                  {runtime.status === 'online' && runtime.playerPosition && (
                    <div className="text-xs font-mono text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        Pos ({runtime.playerPosition.x}, {runtime.playerPosition.y},{' '}
                        {runtime.playerPosition.z})
                      </span>
                      {runtime.health !== null && <span>HP {runtime.health}/20</span>}
                      {runtime.food !== null && <span>Food {runtime.food}/20</span>}
                      <span>AFK {config.afk.enabled ? 'Enabled' : 'Disabled'}</span>
                    </div>
                  )}

                  {runtime.msAuthPrompt && (
                    <MsAuthBanner botName={config.name} prompt={runtime.msAuthPrompt} />
                  )}

                  {runtime.inGameAuthPrompt && (
                    <InGameAuthBanner
                      botId={config.id}
                      botName={config.name}
                      defaultFormat={config.inGameAuth?.commandFormat ?? 'double_register'}
                      prompt={runtime.inGameAuthPrompt}
                      onUpdated={onBotUpdated}
                    />
                  )}

                  {runtime.lastError && runtime.status === 'crashed' && (
                    <div className="p-2.5 rounded-lg bg-rose-950/35 border border-rose-500/30 text-xs text-rose-200 font-mono break-all">
                      {runtime.lastError}
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-[#242B35] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {!isActive ? (
                      <button
                        type="button"
                        onClick={() => onStart(config.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Start</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStop(config.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#2D3643] hover:border-rose-500/40 text-slate-200 hover:text-rose-200 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onRestart(config.id)}
                      title="Restart bot"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Restart</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenConsole(config.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Console</span>
                    </button>

                    <button
                      type="button"
                      disabled={pingingId === config.id}
                      onClick={() => void handlePing(config)}
                      title="Ping Minecraft server"
                      aria-label={`Ping ${config.name} server`}
                      className="p-2 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 hover:text-emerald-300 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Activity className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={cloningId === config.id}
                      onClick={() => void handleClone(config.id)}
                      title="Clone bot configuration"
                      aria-label={`Clone ${config.name}`}
                      className="p-2 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 hover:text-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onOpenSettings(config.id)}
                      title="AFK, Schedule & Delay Settings"
                      aria-label={`Settings for ${config.name}`}
                      className="p-2 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
                    >
                      <Sliders className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onEdit(config, runtime.status)}
                      title="Edit bot configuration"
                      aria-label={`Edit ${config.name}`}
                      className="p-2 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {confirmDeleteId === config.id ? (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingId === config.id}
                          onClick={() => handleConfirmDelete(config.id)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-500 text-white transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {deletingId === config.id ? '...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="px-2 py-1.5 text-xs rounded-lg border border-[#242B35] text-slate-400 hover:text-slate-200 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(config.id)}
                        title="Delete bot"
                        aria-label={`Delete ${config.name}`}
                        className="p-2 rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] hover:border-rose-500/40 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
