import { useMemo, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  ListChecks,
  Plus,
  Radio,
  Send,
  Square,
  Terminal,
  Trash2,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatConnectionMode } from '../lib/formatters';
import { LiveStatusIndicator } from './VoxelIcons';
import type {
  BotView,
  FleetBroadcastResultItem,
  MacroRule,
  MacroStep,
} from '../shared/types';

interface FleetControlViewProps {
  bots: BotView[];
  onOpenConsole: (botId: string) => void;
}

export function FleetControlView({ bots, onOpenConsole }: FleetControlViewProps) {
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    bots.filter((b) => b.runtime.status === 'online').map((b) => b.config.id)
  );
  const [mode, setMode] = useState<'command' | 'macro'>('command');
  const [commandInput, setCommandInput] = useState('');
  const [macroName, setMacroName] = useState('Fleet Sync Macro');
  const [steps, setSteps] = useState<MacroStep[]>([
    { command: '/spawn', delayAfterMs: 1200 },
  ]);
  const [staggerMs, setStaggerMs] = useState(1200);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<FleetBroadcastResultItem[]>([]);

  const savedMacros = useMemo(() => {
    const list: Array<{ botName: string; macro: MacroRule }> = [];
    for (const b of bots) {
      for (const m of b.config.macros ?? []) {
        list.push({ botName: b.config.name, macro: m });
      }
    }
    return list;
  }, [bots]);

  const validSelectedIds = useMemo(
    () => selectedIds.filter((id) => bots.some((b) => b.config.id === id)),
    [selectedIds, bots]
  );

  const onlineCount = bots.filter((b) => b.runtime.status === 'online').length;

  const toggleBot = (botId: string) => {
    setSelectedIds((prev) =>
      prev.includes(botId) ? prev.filter((id) => id !== botId) : [...prev, botId]
    );
  };

  const selectOnline = () => {
    setSelectedIds(bots.filter((b) => b.runtime.status === 'online').map((b) => b.config.id));
  };

  const selectAll = () => {
    setSelectedIds(bots.map((b) => b.config.id));
  };

  const selectByEdition = (edition: 'java' | 'bedrock') => {
    setSelectedIds(bots.filter((b) => b.config.edition === edition).map((b) => b.config.id));
  };

  const handleLoadMacroPreset = (macroId: string) => {
    const found = savedMacros.find((item) => item.macro.id === macroId);
    if (!found) return;
    setMacroName(found.macro.name);
    setSteps(found.macro.steps.map((s) => ({ ...s })));
  };

  const handleAddStep = () => {
    if (steps.length >= 12) return;
    setSteps([...steps, { command: '', delayAfterMs: 1000 }]);
  };

  const handleRemoveStep = (idx: number) => {
    if (steps.length <= 1) return;
    setSteps(steps.filter((_, i) => i !== idx));
  };

  const handleBroadcast = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (validSelectedIds.length === 0) {
      setError('Select at least one bot from the fleet list.');
      return;
    }

    if (mode === 'command' && !commandInput.trim()) {
      setError('Enter a command or chat message to broadcast.');
      return;
    }

    const cleanSteps = steps
      .map((s) => ({
        command: s.command.trim(),
        delayAfterMs: Math.max(250, Math.min(30000, Number(s.delayAfterMs) || 800)),
      }))
      .filter((s) => s.command.length > 0);

    if (mode === 'macro' && cleanSteps.length === 0) {
      setError('Add at least one valid macro command step.');
      return;
    }

    setSending(true);
    try {
      const res = await api.broadcastFleet({
        botIds: validSelectedIds,
        mode,
        command: mode === 'command' ? commandInput.trim() : undefined,
        macroName: mode === 'macro' ? macroName.trim() || 'Fleet Sync Macro' : undefined,
        steps: mode === 'macro' ? cleanSteps : undefined,
        staggerMs: Math.max(200, Math.min(15000, Number(staggerMs) || 1200)),
      });
      setResults(res.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fleet broadcast failed.');
    } finally {
      setSending(false);
    }
  };

  if (bots.length === 0) {
    return (
      <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-12 text-center">
        <Radio className="w-8 h-8 text-slate-500 mx-auto mb-3" />
        <p className="text-sm font-medium text-slate-200">No bots configured for Fleet Control</p>
        <p className="text-xs text-slate-500 mt-1">
          Create two or more bots in Bot Manager to broadcast synchronized commands or macros.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-semibold text-slate-50">
              Fleet Broadcast &amp; Multi-Bot Command Sync
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 tabular-nums">
            {bots.length} Total · {onlineCount} Online · {validSelectedIds.length} Selected for Broadcast
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={selectOnline}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-emerald-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            Select Online ({onlineCount})
          </button>
          <button
            type="button"
            onClick={selectAll}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 cursor-pointer whitespace-nowrap shrink-0"
          >
            Select All
          </button>
          <button
            type="button"
            onClick={() => selectByEdition('java')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            Java Only
          </button>
          <button
            type="button"
            onClick={() => selectByEdition('bedrock')}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-300 cursor-pointer whitespace-nowrap shrink-0"
          >
            Bedrock Only
          </button>
          <button
            type="button"
            onClick={() => setSelectedIds([])}
            className="px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-400 cursor-pointer whitespace-nowrap shrink-0"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Target Bots Selection */}
        <div className="lg:col-span-6 bg-[#12161B] border border-[#242B35] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#242B35] flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-100 flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-emerald-400" />
              Target Fleet Roster
            </span>
            <span className="font-mono tabular-nums text-slate-400">
              {validSelectedIds.length}/{bots.length}
            </span>
          </div>

          <div className="divide-y divide-[#1E242D] max-h-[520px] overflow-y-auto">
            {bots.map((bot) => {
              const checked = validSelectedIds.includes(bot.config.id);
              return (
                <div
                  key={bot.config.id}
                  onClick={() => toggleBot(bot.config.id)}
                  className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                    checked ? 'bg-emerald-950/15 hover:bg-emerald-950/25' : 'hover:bg-[#161B22]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {checked ? (
                      <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-slate-100 truncate">
                          {bot.config.name}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          · {formatConnectionMode(bot.config.connectionMode)}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-500 truncate mt-0.5">
                        {bot.config.username} · {bot.config.serverIp}:{bot.config.serverPort}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <LiveStatusIndicator status={bot.runtime.status} />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenConsole(bot.config.id);
                      }}
                      title="Open Console"
                      className="p-1.5 rounded-lg bg-[#0B0E11] hover:bg-[#181D24] border border-[#242B35] text-slate-400 hover:text-slate-100 cursor-pointer"
                    >
                      <Terminal className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Broadcast Payload Builder */}
        <div className="lg:col-span-6 space-y-4">
          <form
            onSubmit={handleBroadcast}
            className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#242B35]">
              <span className="text-sm font-semibold text-slate-100">Command / Macro Dispatcher</span>
              <div className="inline-flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#242B35] rounded-lg">
                <button
                  type="button"
                  onClick={() => setMode('command')}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    mode === 'command'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Single Command
                </button>
                <button
                  type="button"
                  onClick={() => setMode('macro')}
                  className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                    mode === 'macro'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Multi-Step Macro
                </button>
              </div>
            </div>

            {error && (
              <div className="px-3 py-2 rounded-lg bg-rose-950/40 border border-rose-500/35 text-xs text-rose-200">
                {error}
              </div>
            )}

            {mode === 'command' ? (
              <div className="space-y-2.5 text-xs">
                <label className="block space-y-1">
                  <span className="text-slate-400">Server Chat or Slash Command</span>
                  <input
                    type="text"
                    value={commandInput}
                    onChange={(e) => setCommandInput(e.target.value)}
                    placeholder="e.g. /spawn or /warp afk or /home"
                    className="w-full px-3 py-2.5 text-sm font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                  />
                </label>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-slate-500 mr-1">Quick fill:</span>
                  {['/spawn', '/home', '/sethome', '/warp afk', '/tps'].map((cmd) => (
                    <button
                      key={cmd}
                      type="button"
                      onClick={() => setCommandInput(cmd)}
                      className="px-2 py-1 text-[11px] font-mono rounded-md bg-[#0B0E11] hover:bg-[#181D24] border border-[#242B35] text-slate-300 cursor-pointer"
                    >
                      {cmd}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {savedMacros.length > 0 && (
                  <label className="block space-y-1">
                    <span className="text-slate-400">Load Saved Macro Preset (optional)</span>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) handleLoadMacroPreset(e.target.value);
                      }}
                      className="w-full px-3 py-2 bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-200"
                    >
                      <option value="">Choose a bot macro preset...</option>
                      {savedMacros.map(({ botName, macro }) => (
                        <option key={macro.id} value={macro.id}>
                          {macro.name} ({botName} · {macro.steps.length} steps)
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-slate-400">Macro Label</span>
                  <input
                    type="text"
                    value={macroName}
                    onChange={(e) => setMacroName(e.target.value)}
                    placeholder="Fleet Sync Macro"
                    className="w-full px-3 py-2 bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                  />
                </label>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Steps ({steps.length}/12)</span>
                    <button
                      type="button"
                      disabled={steps.length >= 12}
                      onClick={handleAddStep}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add Step</span>
                    </button>
                  </div>

                  {steps.map((step, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className="text-[11px] font-mono tabular-nums text-slate-500 w-5">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={step.command}
                        onChange={(e) =>
                          setSteps(
                            steps.map((s, i) => (i === idx ? { ...s, command: e.target.value } : s))
                          )
                        }
                        placeholder="/command or chat message"
                        className="flex-1 px-2.5 py-1.5 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                      <input
                        type="number"
                        min={250}
                        max={30000}
                        step={100}
                        title="Wait ms after this step"
                        value={step.delayAfterMs}
                        onChange={(e) =>
                          setSteps(
                            steps.map((s, i) =>
                              i === idx ? { ...s, delayAfterMs: Number(e.target.value) } : s
                            )
                          )
                        }
                        className="w-20 px-2 py-1.5 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-200"
                      />
                      <span className="text-[10px] text-slate-500">ms</span>
                      <button
                        type="button"
                        disabled={steps.length <= 1}
                        onClick={() => handleRemoveStep(idx)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-3 border-t border-[#242B35] flex flex-wrap items-end justify-between gap-4 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">Anti-Spam Stagger Delay Between Bots (ms)</span>
                <input
                  type="number"
                  min={200}
                  max={15000}
                  step={100}
                  value={staggerMs}
                  onChange={(e) => setStaggerMs(Number(e.target.value))}
                  className="w-36 block px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                />
              </label>

              <button
                type="submit"
                disabled={sending || validSelectedIds.length === 0}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {mode === 'macro' ? <Zap className="w-4 h-4" /> : <Send className="w-4 h-4" />}
                <span>
                  {sending
                    ? 'Broadcasting...'
                    : `Broadcast to ${validSelectedIds.length} Bot${validSelectedIds.length === 1 ? '' : 's'}`}
                </span>
              </button>
            </div>
          </form>

          {results.length > 0 && (
            <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-100">Latest Broadcast Receipt</span>
                <button
                  type="button"
                  onClick={() => setResults([])}
                  className="text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  Clear
                </button>
              </div>
              <div className="divide-y divide-[#1E242D] text-xs">
                {results.map((item) => (
                  <div
                    key={item.botId}
                    className="py-2 flex items-center justify-between gap-3"
                  >
                    <span className="font-medium text-slate-200 truncate">{item.botName}</span>
                    <div className="flex items-center gap-2 shrink-0 font-mono text-[11px]">
                      <span
                        className={
                          item.status === 'dispatched'
                            ? 'text-emerald-400'
                            : item.status === 'queued'
                            ? 'text-sky-400'
                            : item.status === 'skipped_offline'
                            ? 'text-amber-400'
                            : 'text-rose-400'
                        }
                      >
                        {item.status.toUpperCase()}
                      </span>
                      <span className="text-slate-400">· {item.detail}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
