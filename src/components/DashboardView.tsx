import { Play, Plus, RotateCw, Square, Terminal } from 'lucide-react';
import { useNowTicker } from '../hooks/useNowTicker';
import {
  formatConnectionMode,
  formatCountdown,
  formatDateTime,
  formatDuration,
  getLiveUptimeSeconds,
} from '../lib/formatters';
import { EditionVoxelIcon, LiveStatusIndicator } from './VoxelIcons';
import type { BotView } from '../shared/types';

interface DashboardViewProps {
  bots: BotView[];
  loading: boolean;
  onStart: (botId: string) => void;
  onStop: (botId: string) => void;
  onRestart: (botId: string) => void;
  onOpenConsole: (botId: string) => void;
  onCreateBot: () => void;
  onNavigateManager: () => void;
}

export function DashboardView({
  bots,
  loading,
  onStart,
  onStop,
  onRestart,
  onOpenConsole,
  onCreateBot,
  onNavigateManager,
}: DashboardViewProps) {
  const hasTickingBots = bots.some((b) =>
    ['online', 'waiting', 'reconnecting'].includes(b.runtime.status)
  );
  const nowMs = useNowTicker(hasTickingBots);

  const totalBots = bots.length;
  const onlineBots = bots.filter((b) => b.runtime.status === 'online').length;
  const offlineBots = bots.filter((b) => b.runtime.status === 'offline').length;
  const crashedBots = bots.filter((b) => b.runtime.status === 'crashed').length;
  const totalUptimeSeconds = bots.reduce((acc, b) => {
    const liveSession = getLiveUptimeSeconds(
      b.runtime.status,
      b.runtime.connectedAt,
      b.runtime.uptimeSeconds,
      nowMs
    );
    const delta = Math.max(0, liveSession - b.runtime.uptimeSeconds);
    return acc + b.runtime.totalUptimeSeconds + delta;
  }, 0);

  const javaCount = bots.filter((b) => b.config.edition === 'java').length;
  const bedrockCount = bots.filter((b) => b.config.edition === 'bedrock').length;
  const geyserCount = bots.filter((b) => b.config.connectionMode === 'geyser_bedrock').length;
  const alwaysOnCount = bots.filter((b) => b.config.alwaysOn).length;

  const recentBots = [...bots]
    .sort((a, b) => {
      const aOnline = a.runtime.status === 'online' ? 1 : 0;
      const bOnline = b.runtime.status === 'online' ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      const aTime = a.runtime.lastActivityAt ? Date.parse(a.runtime.lastActivityAt) : 0;
      const bTime = b.runtime.lastActivityAt ? Date.parse(b.runtime.lastActivityAt) : 0;
      return bTime - aTime;
    })
    .slice(0, 6);

  const kpis = [
    { label: 'Total Bots', value: String(totalBots), sub: `${javaCount} Java · ${bedrockCount} Bedrock` },
    { label: '24/7 Always-On', value: String(alwaysOnCount), sub: 'Auto-start on boot', accent: alwaysOnCount > 0 ? 'text-emerald-400' : undefined },
    { label: 'Online Bots', value: String(onlineBots), sub: onlineBots > 0 ? 'Active sessions' : 'None running', accent: 'text-emerald-400' },
    { label: 'Offline Bots', value: String(offlineBots), sub: 'Ready to launch' },
    { label: 'Crashed Bots', value: String(crashedBots), sub: crashedBots > 0 ? 'Check console logs' : 'Zero faults', accent: crashedBots > 0 ? 'text-rose-400' : undefined },
    { label: 'Total Uptime', value: formatDuration(totalUptimeSeconds), sub: 'Cumulative runtime' },
  ];

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
        {kpis.map((item) => (
          <div
            key={item.label}
            className="bg-[#12161B] border border-[#242B35] rounded-xl p-4 sm:p-5"
          >
            <div className="text-xs font-medium text-slate-400">{item.label}</div>
            <div
              className={`mt-2 text-2xl sm:text-3xl font-semibold font-mono tabular-nums tracking-tight ${
                item.accent ?? 'text-slate-50'
              }`}
            >
              {loading && bots.length === 0 ? '—' : item.value}
            </div>
            <div className="mt-1.5 text-xs text-slate-500">{item.sub}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        <section className="xl:col-span-2 bg-[#12161B] border border-[#242B35] rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-5 py-4 border-b border-[#242B35]">
            <div>
              <h2 className="text-base font-semibold text-slate-50">Recently Active Bots</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Quick lifecycle controls and real-time connection status
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateManager}
              className="text-xs font-medium text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              View all bots
            </button>
          </div>

          {loading && bots.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-14 rounded-lg bg-[#181D24] animate-pulse" />
              ))}
            </div>
          ) : recentBots.length === 0 ? (
            <div className="p-10 text-center">
              <p className="text-sm text-slate-300 font-medium">No Minecraft bots configured yet</p>
              <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                Create your first Java, Bedrock, or Geyser bot to start monitoring live server
                connections and Smart AFK routines.
              </p>
              <button
                type="button"
                onClick={onCreateBot}
                className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Bot</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[#242B35]">
              {recentBots.map(({ config, runtime }) => {
                const isRunning =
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
                const nextActionCountdown = formatCountdown(runtime.nextActionAt, nowMs);
                const autoLeaveCountdown = formatCountdown(runtime.autoLeaveAt, nowMs);

                return (
                  <div
                    key={config.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#161B22] transition-colors"
                  >
                    <div className="flex items-start sm:items-center gap-3 min-w-0">
                      <EditionVoxelIcon mode={config.connectionMode} className="w-8 h-8 shrink-0 mt-0.5 sm:mt-0" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-3 flex-wrap">
                          <span className="text-sm font-semibold text-slate-100 truncate">
                            {config.name}
                          </span>
                          <LiveStatusIndicator status={runtime.status} />
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-slate-300">
                            {config.serverIp}:{config.serverPort}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatConnectionMode(config.connectionMode)}</span>
                          {config.alwaysOn && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-emerald-400 font-medium">24/7 Always-On</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {runtime.status === 'online'
                              ? autoLeaveCountdown
                                ? `Session ${formatDuration(liveSessionUptime)} · Leave in ${autoLeaveCountdown}`
                                : `Session ${formatDuration(liveSessionUptime)}`
                              : nextActionCountdown
                              ? `${runtime.statusDetail ?? 'Waiting'} (${nextActionCountdown})`
                              : `Last active ${formatDateTime(runtime.lastActivityAt)}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!isRunning ? (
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
                        aria-label={`Restart ${config.name}`}
                        className="p-2 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 hover:text-slate-100 transition-colors cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenConsole(config.id)}
                        title="Open live console"
                        aria-label={`Open console for ${config.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Console</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-50">Engine &amp; Protocol Coverage</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Separate protocol stacks per Minecraft edition
            </p>
          </div>

          <div className="space-y-4 text-sm">
            <div className="pb-4 border-b border-[#242B35]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">Java Edition (Mineflayer)</span>
                <span className="font-mono text-xs tabular-nums text-emerald-400">{javaCount} bots</span>
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                TCP protocol (port 25565). Supports full physics, walking, jumping, sneaking,
                looking, auto-eat, and permitted block breaking.
              </p>
            </div>

            <div className="pb-4 border-b border-[#242B35]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">Geyser / Floodgate</span>
                <span className="font-mono text-xs tabular-nums text-sky-400">{geyserCount} bots</span>
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Connects via Bedrock UDP (port 19132) to Java servers running GeyserMC + Floodgate.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">Bedrock Native (bedrock-protocol)</span>
                <span className="font-mono text-xs tabular-nums text-amber-400">
                  {bedrockCount - geyserCount} bots
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                RakNet UDP protocol for Bedrock Dedicated Servers. Packet-level movement, look,
                sneak, and chat; block breaking disabled gracefully.
              </p>
            </div>

            <div className="pt-4 border-t border-[#242B35]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-slate-100">24/7 Auto-Start &amp; Kick Recovery</span>
                <span className="font-mono text-xs tabular-nums text-emerald-400">
                  {alwaysOnCount} bots
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">
                Staggered queue boots bots on backend launch with smart exponential backoff &amp; anti-ban timing jitter.
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
