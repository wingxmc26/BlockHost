import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Compass,
  Download,
  MessageSquare,
  Play,
  Radar,
  RotateCw,
  Send,
  Skull,
  Square,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { useNowTicker } from '../hooks/useNowTicker';
import {
  formatCountdown,
  formatDuration,
  formatTimeShort,
  getLiveUptimeSeconds,
} from '../lib/formatters';
import { InGameAuthBanner } from './InGameAuthBanner';
import { MsAuthBanner } from './MsAuthBanner';
import { WorldGearPanel } from './WorldGearPanel';
import { LiveStatusIndicator } from './VoxelIcons';
import type { BotView, ConsoleLogEntry, LogLevel } from '../shared/types';

interface LiveConsoleViewProps {
  bots: BotView[];
  selectedBotId: string | null;
  onSelectBot: (botId: string) => void;
  logs: ConsoleLogEntry[];
  defaultAutoScroll?: boolean;
  defaultTimestamps?: boolean;
  onStart: (botId: string) => void;
  onStop: (botId: string) => void;
  onRestart: (botId: string) => void;
  onSendChat: (botId: string, message: string) => Promise<void>;
  onRunCommand: (botId: string, command: string) => Promise<void>;
  onClearLogs: (botId: string) => Promise<void>;
  onBotUpdated: (bot: BotView) => void;
}

const LOG_LEVEL_STYLES: Record<LogLevel, { tag: string; color: string }> = {
  info: { tag: 'INFO', color: 'text-slate-300' },
  system: { tag: 'SYS', color: 'text-emerald-400' },
  chat: { tag: 'CHAT', color: 'text-sky-300' },
  afk: { tag: 'AFK', color: 'text-violet-300' },
  command: { tag: 'CMD', color: 'text-amber-300' },
  warn: { tag: 'WARN', color: 'text-amber-400' },
  error: { tag: 'ERR', color: 'text-rose-400' },
};

export function LiveConsoleView({
  bots,
  selectedBotId,
  onSelectBot,
  logs,
  defaultAutoScroll = true,
  defaultTimestamps = true,
  onStart,
  onStop,
  onRestart,
  onSendChat,
  onRunCommand,
  onClearLogs,
  onBotUpdated,
}: LiveConsoleViewProps) {
  const [inputMode, setInputMode] = useState<'chat' | 'command'>('chat');
  const [inputText, setInputText] = useState('');
  const [autoScroll, setAutoScroll] = useState(defaultAutoScroll);
  const [showTimestamps, setShowTimestamps] = useState(defaultTimestamps);
  const [levelFilter, setLevelFilter] = useState<'all' | LogLevel>('all');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [macroBusyId, setMacroBusyId] = useState<string | null>(null);
  const [deathBusy, setDeathBusy] = useState<string | null>(null);
  const [showWorldPanel, setShowWorldPanel] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const activeBot = bots.find((b) => b.config.id === selectedBotId) ?? bots[0] ?? null;

  const isTicking = Boolean(
    activeBot &&
      ['online', 'waiting', 'reconnecting'].includes(activeBot.runtime.status)
  );
  const nowMs = useNowTicker(isTicking);

  useEffect(() => {
    setAutoScroll(defaultAutoScroll);
  }, [defaultAutoScroll]);

  useEffect(() => {
    setShowTimestamps(defaultTimestamps);
  }, [defaultTimestamps]);

  useEffect(() => {
    if (!selectedBotId && activeBot) {
      onSelectBot(activeBot.config.id);
    }
  }, [selectedBotId, activeBot, onSelectBot]);

  const visibleLogs =
    levelFilter === 'all' ? logs : logs.filter((entry) => entry.level === levelFilter);

  useEffect(() => {
    if (autoScroll && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = scrollContainerRef.current.scrollHeight;
    }
  }, [visibleLogs.length, autoScroll, activeBot?.config.id]);

  if (!activeBot) {
    return (
      <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-12 text-center">
        <Terminal className="w-8 h-8 text-slate-500 mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-200">No bots available for console view</p>
        <p className="text-xs text-slate-500 mt-1">
          Create a bot in Bot Manager to inspect real-time logs and send chat or bot commands.
        </p>
      </div>
    );
  }

  const { config, runtime } = activeBot;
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

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = inputText.trim();
    if (!text) return;
    setSendError(null);
    setSending(true);
    try {
      if (inputMode === 'chat') {
        await onSendChat(config.id, text);
      } else {
        await onRunCommand(config.id, text);
      }
      setInputText('');
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to send input.');
    } finally {
      setSending(false);
    }
  };

  const handleQuickCommand = async (cmd: string) => {
    setSendError(null);
    try {
      await onRunCommand(config.id, cmd);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Command failed.');
    }
  };

  const handleRunMacro = async (macroId: string) => {
    setSendError(null);
    setMacroBusyId(macroId);
    try {
      const res = await api.runMacro(config.id, macroId);
      onBotUpdated(res.bot);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Failed to run macro.');
    } finally {
      setMacroBusyId(null);
    }
  };

  const handleDeathAction = async (action: 'walk_back' | 'run_back_command' | 'clear') => {
    setSendError(null);
    setDeathBusy(action);
    try {
      const res = await api.deathRecoveryAction(config.id, action);
      onBotUpdated(res.bot);
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Death recovery failed.');
    } finally {
      setDeathBusy(null);
    }
  };

  const handleExportLogs = () => {
    const content = visibleLogs
      .map((entry) => `${entry.timestamp} [${entry.level.toUpperCase()}] ${entry.message}`)
      .join('\n');
    const blob = new Blob([content || 'No logs recorded.\n'], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeName = config.name.replace(/[^a-zA-Z0-9_-]+/g, '-').toLowerCase() || 'bot';
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${safeName}-console.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const quickCommands = ['help', 'status', 'pos', 'players', 'afk status'];
  const pinnedMacros = (config.macros ?? []).filter((m) => m.showInConsoleBar);
  const lastDeath = runtime.lastDeath ?? null;
  const activeFarmModes = [
    runtime.farmingActive?.fishing ? 'Auto-Fish' : null,
    runtime.farmingActive?.grinding ? 'Mob Grinder' : null,
    runtime.farmingActive?.stashing ? 'Stashing' : null,
  ].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select bot console"
            value={config.id}
            onChange={(e) => onSelectBot(e.target.value)}
            className="px-3 py-2 text-sm font-medium bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            {bots.map((b) => (
              <option key={b.config.id} value={b.config.id}>
                {b.config.name} ({b.config.serverIp}:{b.config.serverPort})
              </option>
            ))}
          </select>

          <LiveStatusIndicator status={runtime.status} />

          <span className="text-xs font-mono tabular-nums text-slate-400">
            {runtime.status === 'online'
              ? autoLeaveCountdown
                ? `Uptime ${formatDuration(liveSessionUptime)} · Leave in ${autoLeaveCountdown}`
                : `Uptime ${formatDuration(liveSessionUptime)}`
              : nextActionCountdown
              ? `${runtime.statusDetail ?? 'Waiting'} (${nextActionCountdown})`
              : `${config.serverIp}:${config.serverPort}`}
          </span>

          {runtime.status === 'online' && runtime.inGameAuthPhase === 'checking' && (
            <span className="text-xs text-amber-300">Anti-Login-Detect Hold</span>
          )}
          {activeFarmModes.length > 0 && (
            <span className="text-xs font-mono text-sky-300">
              · {activeFarmModes.join(' · ')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>
          <button
            type="button"
            disabled={visibleLogs.length === 0}
            onClick={handleExportLogs}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export (.txt)</span>
          </button>
          <button
            type="button"
            onClick={() => void onClearLogs(config.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear Console</span>
          </button>
          <button
            type="button"
            onClick={() => setShowWorldPanel((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
              showWorldPanel
                ? 'bg-emerald-950/50 border-emerald-500/40 text-emerald-300'
                : 'bg-[#181D24] hover:bg-[#1F2630] border-[#242B35] text-slate-300'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            <span>World &amp; Gear</span>
          </button>
        </div>
      </div>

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

      {lastDeath && (
        <div className="bg-rose-950/30 border border-rose-500/35 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <Skull className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-semibold text-rose-100">
                Death Waypoint Recorded · ({lastDeath.x}, {lastDeath.y}, {lastDeath.z})
              </div>
              <div className="text-rose-200/80 font-mono tabular-nums mt-0.5">
                {lastDeath.dimension} · {new Date(lastDeath.diedAt).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {config.edition === 'java' && (
              <button
                type="button"
                disabled={runtime.status !== 'online' || deathBusy !== null}
                onClick={() => void handleDeathAction('walk_back')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium rounded-lg bg-[#181D24] hover:bg-emerald-950/60 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>{deathBusy === 'walk_back' ? 'Walking...' : 'Walk Back'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={runtime.status !== 'online' || deathBusy !== null}
              onClick={() => void handleDeathAction('run_back_command')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 font-mono font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              <span>Run {config.deathRecovery?.backCommand || '/back'}</span>
            </button>
            <button
              type="button"
              disabled={deathBusy !== null}
              onClick={() => void handleDeathAction('clear')}
              title="Dismiss death waypoint"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-300 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>
      )}

      <div className={showWorldPanel ? 'grid grid-cols-1 xl:grid-cols-12 gap-4 items-start' : ''}>
        <div
          className={`bg-[#0B0E11] border border-[#242B35] rounded-xl overflow-hidden flex flex-col ${
            showWorldPanel ? 'xl:col-span-7' : ''
          }`}
        >
        <div className="px-4 py-2.5 bg-[#12161B] border-b border-[#242B35] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 overflow-x-auto">
            {(['all', 'chat', 'system', 'afk', 'warn', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLevelFilter(lvl)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  levelFilter === lvl
                    ? 'bg-[#1E252E] text-slate-100 border border-[#2E3846]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl === 'all' ? 'All Logs' : lvl.toUpperCase()}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-400">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showTimestamps}
                onChange={(e) => setShowTimestamps(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Timestamps</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={autoScroll}
                onChange={(e) => setAutoScroll(e.target.checked)}
                className="accent-emerald-500"
              />
              <span>Auto-scroll</span>
            </label>
          </div>
        </div>

        <div
          ref={scrollContainerRef}
          className="console-scroll h-[420px] sm:h-[480px] overflow-y-auto p-4 font-mono text-xs leading-6 space-y-1"
        >
          {visibleLogs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-slate-500">
              <span>No console events recorded yet for {config.name}.</span>
              <span className="mt-1">
                Start the bot or run &quot;help&quot; in Bot Command mode.
              </span>
            </div>
          ) : (
            visibleLogs.map((entry) => {
              const style = LOG_LEVEL_STYLES[entry.level] ?? LOG_LEVEL_STYLES.info;
              return (
                <div key={entry.id} className="flex items-baseline gap-2.5 break-words">
                  {showTimestamps && (
                    <span className="text-slate-600 tabular-nums shrink-0 select-none">
                      {formatTimeShort(entry.timestamp)}
                    </span>
                  )}
                  <span className={`w-11 shrink-0 font-semibold ${style.color}`}>
                    [{style.tag}]
                  </span>
                  <span className="text-slate-200 whitespace-pre-wrap">{entry.message}</span>
                </div>
              );
            })
          )}
        </div>

        <div className="p-3 sm:p-4 bg-[#12161B] border-t border-[#242B35] space-y-2.5">
          {sendError && (
            <div className="px-3 py-1.5 rounded-lg bg-rose-950/40 border border-rose-500/30 text-xs text-rose-200">
              {sendError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#242B35] rounded-lg">
              <button
                type="button"
                onClick={() => {
                  setInputMode('chat');
                  setSendError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'chat'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>MC Chat</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode('command');
                  setSendError(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'command'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Bot Command</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto">
              {quickCommands.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => void handleQuickCommand(cmd)}
                  className="px-2.5 py-1 text-xs font-mono rounded-md bg-[#0B0E11] hover:bg-[#181D24] border border-[#242B35] text-slate-300 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>

          {pinnedMacros.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="text-[11px] font-medium text-slate-500 mr-1">Macros:</span>
              {pinnedMacros.map((macro) => (
                <button
                  key={macro.id}
                  type="button"
                  disabled={runtime.status !== 'online' || macroBusyId !== null}
                  onClick={() => void handleRunMacro(macro.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-[#0B0E11] hover:bg-emerald-950/50 border border-[#242B35] hover:border-emerald-500/40 text-emerald-300 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Zap className="w-3 h-3" />
                  <span>{macroBusyId === macro.id ? 'Running...' : macro.name}</span>
                </button>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex items-center gap-2">
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                inputMode === 'chat'
                  ? runtime.status === 'online'
                    ? 'Send Minecraft server chat message or /command...'
                    : 'Bot must be online to send Minecraft chat'
                  : 'Run safe bot command (help, status, pos, players, jump, sneak, afk start)...'
              }
              className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
            />
            <button
              type="submit"
              disabled={sending || !inputText.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span>{inputMode === 'chat' ? 'Send Chat' : 'Run'}</span>
            </button>
          </form>
        </div>
        </div>

        {showWorldPanel && (
          <div className="xl:col-span-5">
            <WorldGearPanel bot={activeBot} onBotUpdated={onBotUpdated} />
          </div>
        )}
      </div>
    </div>
  );
}
