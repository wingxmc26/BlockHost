import { useState, type FormEvent } from 'react';
import { Activity, CalendarClock, ChevronDown, ChevronRight, Info, X } from 'lucide-react';
import { api } from '../lib/api';
import {
  DEFAULT_AUTO_CYCLE_CONFIG,
  DEFAULT_RECONNECT_CONFIG,
  DEFAULT_SCHEDULE_CONFIG,
  type AuthMode,
  type AutoCycleConfig,
  type BotConfig,
  type BotConnectionMode,
  type BotEdition,
  type BotScheduleConfig,
  type BotStatus,
  type BotView,
  type ServerPingResult,
} from '../shared/types';

interface BotFormModalProps {
  editingBot: BotConfig | null;
  editingStatus?: BotStatus;
  onClose: () => void;
  onSaved: (bot: BotView) => void;
}

const JAVA_VERSIONS = ['auto', '1.21.4', '1.21.1', '1.20.4', '1.20.1', '1.19.4', '1.18.2', '1.16.5', '1.12.2'];
const BEDROCK_VERSIONS = ['auto', '1.21.80', '1.21.60', '1.21.50', '1.21.30', '1.21.0', '1.20.80', '1.20.50'];

function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function BotFormModal({
  editingBot,
  editingStatus = 'offline',
  onClose,
  onSaved,
}: BotFormModalProps) {
  const [name, setName] = useState(editingBot?.name ?? '');
  const [connectionMode, setConnectionMode] = useState<BotConnectionMode>(
    editingBot?.connectionMode ?? 'java_direct'
  );
  const [serverIp, setServerIp] = useState(editingBot?.serverIp ?? '');
  const [serverPort, setServerPort] = useState<number>(editingBot?.serverPort ?? 25565);
  const [username, setUsername] = useState(editingBot?.username ?? '');
  const [mcVersion, setMcVersion] = useState(editingBot?.mcVersion ?? 'auto');
  const [authMode, setAuthMode] = useState<AuthMode>(editingBot?.authMode ?? 'offline');
  const [alwaysOn, setAlwaysOn] = useState<boolean>(editingBot?.alwaysOn ?? true);
  const [notes, setNotes] = useState(editingBot?.notes ?? '');

  const [showTiming, setShowTiming] = useState(
    Boolean(
      editingBot?.schedule?.enabled ||
        (editingBot?.autoCycle?.joinDelayMs ?? 0) > 0 ||
        (editingBot?.autoCycle?.leaveDelayMs ?? 0) > 0 ||
        editingBot?.autoCycle?.autoLeaveEnabled
    )
  );
  const [schedule, setSchedule] = useState<BotScheduleConfig>(
    editingBot?.schedule
      ? structuredClone(editingBot.schedule)
      : { ...DEFAULT_SCHEDULE_CONFIG, timezone: getLocalTimezone() }
  );
  const [autoCycle, setAutoCycle] = useState<AutoCycleConfig>(
    editingBot?.autoCycle
      ? structuredClone(editingBot.autoCycle)
      : { ...DEFAULT_AUTO_CYCLE_CONFIG }
  );

  const [pinging, setPinging] = useState(false);
  const [pingResult, setPingResult] = useState<ServerPingResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connectionLocked =
    Boolean(editingBot) && editingStatus !== 'offline' && editingStatus !== 'crashed';

  const edition: BotEdition = connectionMode === 'java_direct' ? 'java' : 'bedrock';
  const versionOptions = edition === 'java' ? JAVA_VERSIONS : BEDROCK_VERSIONS;

  const handleModeChange = (nextMode: BotConnectionMode) => {
    if (connectionLocked) return;
    setConnectionMode(nextMode);
    setPingResult(null);
    if (!editingBot) {
      setServerPort(nextMode === 'java_direct' ? 25565 : 19132);
      setMcVersion('auto');
    }
  };

  const handlePingServer = async () => {
    if (!serverIp.trim()) {
      setError('Enter a server IP or hostname before testing connection.');
      return;
    }
    setError(null);
    setPinging(true);
    try {
      const res = await api.pingServer({
        edition,
        serverIp: serverIp.trim(),
        serverPort: Number(serverPort) || (edition === 'java' ? 25565 : 19132),
        mcVersion: mcVersion.trim() || 'auto',
      });
      setPingResult(res.ping);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Server ping failed.');
    } finally {
      setPinging(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = editingBot
        ? await api.updateBot(
            editingBot.id,
            connectionLocked
              ? { name: name.trim(), notes: notes.trim(), schedule, autoCycle, alwaysOn }
              : {
                  name: name.trim(),
                  edition,
                  connectionMode,
                  serverIp: serverIp.trim(),
                  serverPort: Number(serverPort),
                  username: username.trim(),
                  mcVersion: mcVersion.trim() || 'auto',
                  authMode,
                  notes: notes.trim(),
                  schedule,
                  autoCycle,
                  alwaysOn,
                }
          )
        : await api.createBot({
            name: name.trim(),
            edition,
            connectionMode,
            serverIp: serverIp.trim(),
            serverPort: Number(serverPort),
            username: username.trim(),
            mcVersion: mcVersion.trim() || 'auto',
            authMode,
            notes: notes.trim(),
            schedule,
            autoCycle,
            alwaysOn,
            reconnect: {
              ...DEFAULT_RECONNECT_CONFIG,
              maxAttempts: 0,
              smartJitter: true,
            },
          });
      onSaved(res.bot);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bot.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bot-modal-title"
    >
      <div className="w-full max-w-xl bg-[#12161B] border border-[#242B35] rounded-xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#242B35] shrink-0">
          <h2 id="bot-modal-title" className="text-lg font-semibold text-slate-50">
            {editingBot ? `Edit Bot — ${editingBot.name}` : 'Create Minecraft Bot'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-[#181D24] transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-500/30 text-sm text-rose-200">
              {error}
            </div>
          )}

          {connectionLocked && (
            <div className="p-3 rounded-lg bg-[#181D24] border border-[#242B35] text-xs text-amber-300">
              This bot is currently active. You can update its display name, notes, schedule, and
              join/leave delays now, or stop the bot to modify server endpoint or auth settings.
            </div>
          )}

          <div>
            <label htmlFor="bot-name" className="block text-xs font-medium text-slate-300 mb-1.5">
              Bot Display Name
            </label>
            <input
              id="bot-name"
              type="text"
              required
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Survival Farm Guard"
              className="w-full px-3.5 py-2.5 text-sm bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className={connectionLocked ? 'opacity-50 pointer-events-none' : ''}>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Edition &amp; Protocol Mode
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    id: 'java_direct',
                    title: 'Java Direct',
                    sub: 'Mineflayer · TCP 25565',
                  },
                  {
                    id: 'geyser_bedrock',
                    title: 'Geyser / Floodgate',
                    sub: 'Bedrock · UDP 19132',
                  },
                  {
                    id: 'bedrock_native',
                    title: 'Bedrock Native',
                    sub: 'BDS / Nukkit · UDP 19132',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={connectionLocked}
                  onClick={() => handleModeChange(opt.id)}
                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    connectionMode === opt.id
                      ? 'bg-emerald-950/30 border-emerald-500/60 text-slate-50'
                      : 'bg-[#0B0E11] border-[#242B35] text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <div className="text-sm font-medium whitespace-nowrap">{opt.title}</div>
                  <div className="text-xs text-slate-400 mt-0.5 font-mono">{opt.sub}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <label htmlFor="bot-ip" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Server IP or Hostname
                </label>
                <input
                  id="bot-ip"
                  type="text"
                  required
                  disabled={connectionLocked}
                  value={serverIp}
                  onChange={(e) => {
                    setServerIp(e.target.value);
                    setPingResult(null);
                  }}
                  placeholder="play.example.net"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                />
              </div>

              <div className="sm:col-span-3">
                <label htmlFor="bot-port" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Port
                </label>
                <input
                  id="bot-port"
                  type="number"
                  required
                  disabled={connectionLocked}
                  min={1}
                  max={65535}
                  value={serverPort}
                  onChange={(e) => {
                    setServerPort(Number(e.target.value));
                    setPingResult(null);
                  }}
                  className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                />
              </div>

              <div className="sm:col-span-3">
                <button
                  type="button"
                  disabled={pinging || !serverIp.trim()}
                  onClick={() => void handlePingServer()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium rounded-lg border border-[#242B35] bg-[#181D24] hover:bg-[#1F2630] text-slate-200 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Activity className="w-3.5 h-3.5 text-emerald-400" />
                  <span>{pinging ? 'Pinging...' : 'Test Ping'}</span>
                </button>
              </div>
            </div>

            {pingResult && (
              <div
                className={`p-2.5 rounded-lg border text-xs font-mono ${
                  pingResult.online
                    ? 'bg-emerald-950/25 border-emerald-500/30 text-emerald-200'
                    : 'bg-rose-950/30 border-rose-500/30 text-rose-200'
                }`}
              >
                {pingResult.online ? (
                  <div className="space-y-0.5">
                    <div>
                      Online · {pingResult.latencyMs}ms
                      {pingResult.playersOnline !== null && pingResult.playersMax !== null
                        ? ` · Players ${pingResult.playersOnline}/${pingResult.playersMax}`
                        : ''}
                      {pingResult.version ? ` · ${pingResult.version}` : ''}
                    </div>
                    {pingResult.motd && (
                      <div className="text-[11px] text-slate-300 truncate">{pingResult.motd}</div>
                    )}
                  </div>
                ) : (
                  <div>Unreachable: {pingResult.error || 'No response'}</div>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bot-username" className="block text-xs font-medium text-slate-300 mb-1.5">
                In-Game Username / Profile Label
              </label>
              <input
                id="bot-username"
                type="text"
                required
                disabled={connectionLocked}
                minLength={2}
                maxLength={20}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="RelayBot01"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
            </div>

            <div>
              <label htmlFor="bot-version" className="block text-xs font-medium text-slate-300 mb-1.5">
                Minecraft Version
              </label>
              <input
                id="bot-version"
                list="mc-version-presets"
                type="text"
                required
                disabled={connectionLocked}
                value={mcVersion}
                onChange={(e) => setMcVersion(e.target.value)}
                placeholder="auto"
                className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500 disabled:opacity-50"
              />
              <datalist id="mc-version-presets">
                {versionOptions.map((ver) => (
                  <option key={ver} value={ver} />
                ))}
              </datalist>
            </div>
          </div>

          <div className={connectionLocked ? 'opacity-50 pointer-events-none' : ''}>
            <span className="block text-xs font-medium text-slate-300 mb-1.5">
              Authentication Method
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={connectionLocked}
                onClick={() => setAuthMode('offline')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  authMode === 'offline'
                    ? 'bg-emerald-950/30 border-emerald-500/60 text-slate-50'
                    : 'bg-[#0B0E11] border-[#242B35] text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="text-sm font-medium">Offline / Cracked</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  No Microsoft token · For offline-mode servers
                </div>
              </button>

              <button
                type="button"
                disabled={connectionLocked}
                onClick={() => setAuthMode('microsoft')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  authMode === 'microsoft'
                    ? 'bg-emerald-950/30 border-emerald-500/60 text-slate-50'
                    : 'bg-[#0B0E11] border-[#242B35] text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="text-sm font-medium">Microsoft Account</div>
                <div className="text-xs text-slate-400 mt-0.5">
                  Device code OAuth · Online-mode &amp; Xbox Live
                </div>
              </button>
            </div>

            {authMode === 'microsoft' && (
              <div className="mt-2.5 p-3 rounded-lg bg-[#181D24] border border-[#242B35] flex items-start gap-2.5 text-xs text-slate-300">
                <Info className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>
                  Microsoft login uses the official Device Code OAuth flow on first launch. A
                  one-time code and <code className="font-mono text-slate-100">microsoft.com/link</code> URL will appear in the bot card and console. Tokens remain cached privately on the server.
                </span>
              </div>
            )}
          </div>

          <div className="border border-[#242B35] rounded-lg bg-[#0B0E11] overflow-hidden">
            <button
              type="button"
              onClick={() => setShowTiming((prev) => !prev)}
              className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-slate-200 hover:bg-[#161B22] transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-emerald-400" />
                <span>Schedule Start / On-Time &amp; Join/Leave Delays</span>
              </span>
              {showTiming ? (
                <ChevronDown className="w-4 h-4 text-slate-400" />
              ) : (
                <ChevronRight className="w-4 h-4 text-slate-400" />
              )}
            </button>

            {showTiming && (
              <div className="p-3.5 pt-2 border-t border-[#242B35] space-y-3 text-xs">
                <label className="inline-flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={schedule.enabled}
                    onChange={(e) => setSchedule({ ...schedule, enabled: e.target.checked })}
                    className="w-3.5 h-3.5 accent-emerald-500"
                  />
                  <span>Enable Daily On-Time Schedule ({schedule.timezone})</span>
                </label>

                {schedule.enabled && (
                  <div className="grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="text-slate-400">Start Time (24h)</span>
                      <input
                        type="time"
                        value={schedule.startTime}
                        onChange={(e) =>
                          setSchedule({ ...schedule, startTime: e.target.value || '09:00' })
                        }
                        className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Stop Time (24h)</span>
                      <input
                        type="time"
                        value={schedule.stopTime ?? '23:00'}
                        onChange={(e) =>
                          setSchedule({ ...schedule, stopTime: e.target.value || '23:00' })
                        }
                        className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <label className="space-y-1">
                    <span className="text-slate-400">Auto Join Delay (sec)</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      value={Math.round(autoCycle.joinDelayMs / 1000)}
                      onChange={(e) =>
                        setAutoCycle({
                          ...autoCycle,
                          joinDelayMs: Math.min(300000, Math.max(0, Number(e.target.value) * 1000)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-slate-400">Auto Leave Delay (sec)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      value={Math.round(autoCycle.leaveDelayMs / 1000)}
                      onChange={(e) =>
                        setAutoCycle({
                          ...autoCycle,
                          leaveDelayMs: Math.min(60000, Math.max(0, Number(e.target.value) * 1000)),
                        })
                      }
                      className="w-full px-2.5 py-1.5 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-3 text-xs">
            <div>
              <div className="font-medium text-slate-200">24/7 Always-On Autostart</div>
              <div className="text-slate-400 mt-0.5">
                Automatically start this bot in a staggered queue whenever CraftRelay or Railway restarts.
              </div>
            </div>
            <input
              type="checkbox"
              checked={alwaysOn}
              onChange={(e) => setAlwaysOn(e.target.checked)}
              className="w-4 h-4 accent-emerald-500 cursor-pointer shrink-0"
            />
          </div>

          <div>
            <label htmlFor="bot-notes" className="block text-xs font-medium text-slate-300 mb-1.5">
              Notes (Optional)
            </label>
            <input
              id="bot-notes"
              type="text"
              maxLength={400}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Chunk loader at base, Geyser port 19132"
              className="w-full px-3.5 py-2 text-sm bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-[#242B35]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-[#242B35] text-slate-300 hover:text-slate-100 hover:bg-[#181D24] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors cursor-pointer"
            >
              {saving ? 'Saving...' : editingBot ? 'Save Changes' : 'Create Bot'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
