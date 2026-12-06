import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BellRing,
  Bot,
  CalendarClock,
  Check,
  Compass,
  HeartPulse,
  Info,
  KeyRound,
  MessageSquarePlus,
  Plus,
  RotateCw,
  Save,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Timer,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatConnectionMode } from '../lib/formatters';
import {
  DEFAULT_ALERT_CONFIG,
  DEFAULT_AUTO_CYCLE_CONFIG,
  DEFAULT_AUTOMATION_CONFIG,
  DEFAULT_CHAT_AUTOMATION_CONFIG,
  DEFAULT_GEAR_NAV_CONFIG,
  DEFAULT_IN_GAME_AUTH_CONFIG,
  DEFAULT_PROXIMITY_GUARD_CONFIG,
  DEFAULT_SAFETY_CONFIG,
  DEFAULT_SCHEDULE_CONFIG,
  type AfkActivityConfig,
  type AlertConfig,
  type AutoCycleConfig,
  type AutomationConfig,
  type BotScheduleConfig,
  type BotView,
  type ChatAutomationConfig,
  type ChatTriggerRule,
  type GearNavConfig,
  type InGameAuthCommandFormat,
  type InGameAuthConfig,
  type ProximityGuardConfig,
  type ReconnectConfig,
  type SafetyConfig,
} from '../shared/types';

type SettingsSubTab =
  | 'schedule'
  | 'automation'
  | 'triggers'
  | 'gear'
  | 'alerts'
  | 'afk'
  | 'auth'
  | 'safety'
  | 'protocol';

const DAY_LABELS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
];

function getBrowserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateTimeLocalValue(val: string): string | null {
  if (!val.trim()) return null;
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function parseLines(raw: string, maxLines: number): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, maxLines);
}

interface BotSettingsViewProps {
  bots: BotView[];
  selectedBotId: string | null;
  onSelectBot: (botId: string) => void;
  onBotUpdated: (bot: BotView) => void;
}

export function BotSettingsView({
  bots,
  selectedBotId,
  onSelectBot,
  onBotUpdated,
}: BotSettingsViewProps) {
  const activeBot = bots.find((b) => b.config.id === selectedBotId) ?? bots[0] ?? null;

  const [afk, setAfk] = useState<AfkActivityConfig | null>(activeBot?.config.afk ?? null);
  const [reconnect, setReconnect] = useState<ReconnectConfig | null>(() => {
    if (!activeBot?.config.reconnect) return null;
    const rc = structuredClone(activeBot.config.reconnect);
    if (rc.maxAttempts === 5 || activeBot.config.alwaysOn) {
      rc.maxAttempts = 0;
    }
    return rc;
  });
  const [schedule, setSchedule] = useState<BotScheduleConfig | null>(
    activeBot?.config.schedule ?? null
  );
  const [autoCycle, setAutoCycle] = useState<AutoCycleConfig | null>(
    activeBot?.config.autoCycle ?? null
  );
  const [inGameAuth, setInGameAuth] = useState<InGameAuthConfig | null>(
    activeBot?.config.inGameAuth ?? null
  );
  const [automation, setAutomation] = useState<AutomationConfig | null>(
    activeBot?.config.automation ?? null
  );
  const [safety, setSafety] = useState<SafetyConfig | null>(activeBot?.config.safety ?? null);
  const [chatAutomation, setChatAutomation] = useState<ChatAutomationConfig | null>(
    activeBot?.config.chatAutomation ?? null
  );
  const [proximityGuard, setProximityGuard] = useState<ProximityGuardConfig | null>(
    activeBot?.config.proximityGuard ?? null
  );
  const [gearNav, setGearNav] = useState<GearNavConfig | null>(activeBot?.config.gearNav ?? null);
  const [alerts, setAlerts] = useState<AlertConfig | null>(activeBot?.config.alerts ?? null);
  const [alwaysOn, setAlwaysOn] = useState<boolean>(activeBot?.config.alwaysOn ?? true);

  const [joinCommandsText, setJoinCommandsText] = useState('');
  const [autoChatMessagesText, setAutoChatMessagesText] = useState('');
  const [trustedPlayersInput, setTrustedPlayersInput] = useState('');
  const [junkItemsInput, setJunkItemsInput] = useState('');
  const [botWebhookInput, setBotWebhookInput] = useState('');
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [inGamePasswordInput, setInGamePasswordInput] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [allowedBlocksInput, setAllowedBlocksInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [clearingAuth, setClearingAuth] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [subTab, setSubTab] = useState<SettingsSubTab>('schedule');

  useEffect(() => {
    if (!selectedBotId && activeBot) {
      onSelectBot(activeBot.config.id);
    }
  }, [selectedBotId, activeBot, onSelectBot]);

  useEffect(() => {
    setFeedback(null);
    setInGamePasswordInput('');
    setBotWebhookInput('');
  }, [activeBot?.config.id]);

  useEffect(() => {
    if (activeBot) {
      const nextAutomation = structuredClone(
        activeBot.config.automation ?? DEFAULT_AUTOMATION_CONFIG
      );
      const nextChatAutomation = structuredClone(
        activeBot.config.chatAutomation ?? DEFAULT_CHAT_AUTOMATION_CONFIG
      );
      const nextProximityGuard = structuredClone(
        activeBot.config.proximityGuard ?? DEFAULT_PROXIMITY_GUARD_CONFIG
      );
      const nextGearNav = structuredClone(
        activeBot.config.gearNav ?? DEFAULT_GEAR_NAV_CONFIG
      );
      const nextAlerts = structuredClone(activeBot.config.alerts ?? DEFAULT_ALERT_CONFIG);

      setAfk(structuredClone(activeBot.config.afk));
      const rc = structuredClone(activeBot.config.reconnect);
      if (rc.maxAttempts === 5 || activeBot.config.alwaysOn) {
        rc.maxAttempts = 0;
      }
      setReconnect(rc);
      setSchedule(structuredClone(activeBot.config.schedule ?? DEFAULT_SCHEDULE_CONFIG));
      setAutoCycle(structuredClone(activeBot.config.autoCycle ?? DEFAULT_AUTO_CYCLE_CONFIG));
      setInGameAuth(
        structuredClone(activeBot.config.inGameAuth ?? DEFAULT_IN_GAME_AUTH_CONFIG)
      );
      setAutomation(nextAutomation);
      setSafety(structuredClone(activeBot.config.safety ?? DEFAULT_SAFETY_CONFIG));
      setChatAutomation(nextChatAutomation);
      setProximityGuard(nextProximityGuard);
      setGearNav(nextGearNav);
      setAlerts(nextAlerts);
      setAlwaysOn(activeBot.config.alwaysOn ?? true);
      setJoinCommandsText(nextAutomation.joinCommands.join('\n'));
      setAutoChatMessagesText(nextAutomation.autoChatMessages.join('\n'));
      setTrustedPlayersInput(nextChatAutomation.trustedPlayers.join(', '));
      setJunkItemsInput(nextGearNav.junkItems.join(', '));
      setAllowedBlocksInput(activeBot.config.afk.breakBlock.allowedBlocks.join(', '));
    }
  }, [activeBot?.config.id, activeBot?.config.updatedAt]);

  if (
    !activeBot ||
    !afk ||
    !reconnect ||
    !schedule ||
    !autoCycle ||
    !inGameAuth ||
    !automation ||
    !safety ||
    !chatAutomation ||
    !proximityGuard ||
    !gearNav ||
    !alerts
  ) {
    return (
      <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-12 text-center">
        <p className="text-sm font-medium text-slate-200">No bots configured</p>
        <p className="text-xs text-slate-500 mt-1">
          Create a bot first to configure schedules, join/leave delays, automation, and Smart AFK.
        </p>
      </div>
    );
  }

  const { config, runtime } = activeBot;
  const features = runtime.supportedAfkFeatures;

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (afk.randomWalk.maxIntervalMs < afk.randomWalk.minIntervalMs) {
      setFeedback({ type: 'error', text: 'Random Walk max interval must be >= min interval.' });
      return;
    }
    if (afk.jump.maxIntervalMs < afk.jump.minIntervalMs) {
      setFeedback({ type: 'error', text: 'Jump max interval must be >= min interval.' });
      return;
    }
    if (afk.sneak.maxIntervalMs < afk.sneak.minIntervalMs) {
      setFeedback({ type: 'error', text: 'Sneak max interval must be >= min interval.' });
      return;
    }
    if (afk.lookAround.maxIntervalMs < afk.lookAround.minIntervalMs) {
      setFeedback({ type: 'error', text: 'Look Around max interval must be >= min interval.' });
      return;
    }
    if (features.breakBlock.supported && afk.breakBlock.maxIntervalMs < afk.breakBlock.minIntervalMs) {
      setFeedback({ type: 'error', text: 'Block Breaking max interval must be >= min interval.' });
      return;
    }

    const trimmedTz = schedule.timezone.trim() || 'UTC';
    if (!isValidTimeZone(trimmedTz)) {
      setFeedback({
        type: 'error',
        text: `Invalid timezone "${trimmedTz}". Use a valid IANA zone like UTC or America/New_York.`,
      });
      return;
    }

    if (schedule.mode === 'daily_window' && schedule.daysOfWeek.length === 0) {
      setFeedback({ type: 'error', text: 'Select at least one day of the week for the schedule.' });
      return;
    }

    if (schedule.enabled && schedule.mode === 'once') {
      if (!schedule.runAt || Number.isNaN(Date.parse(schedule.runAt))) {
        setFeedback({ type: 'error', text: 'One-time schedule requires a valid Start Date & Time.' });
        return;
      }
      if (schedule.stopAt && Date.parse(schedule.stopAt) <= Date.parse(schedule.runAt)) {
        setFeedback({
          type: 'error',
          text: 'One-time Stop Date & Time must be after the Start Date & Time.',
        });
        return;
      }
    }

    if (inGameAuth.responseDelayMaxMs < inGameAuth.responseDelayMinMs) {
      setFeedback({
        type: 'error',
        text: 'Anti-Login-Detect max response delay must be >= min response delay.',
      });
      return;
    }

    const parsedJoinCommands = parseLines(joinCommandsText, 15);
    const parsedAutoChatMessages = parseLines(autoChatMessagesText, 20);

    if (parsedJoinCommands.some((line) => line.length > 200)) {
      setFeedback({ type: 'error', text: 'Each On-Join command must be 200 characters or fewer.' });
      return;
    }
    if (parsedAutoChatMessages.some((line) => line.length > 200)) {
      setFeedback({
        type: 'error',
        text: 'Each Periodic Auto-Chat message must be 200 characters or fewer.',
      });
      return;
    }
    if (automation.autoChatIntervalMaxMs < automation.autoChatIntervalMinMs) {
      setFeedback({
        type: 'error',
        text: 'Auto-Chat max interval must be >= min interval.',
      });
      return;
    }
    if (automation.autoChatEnabled && parsedAutoChatMessages.length === 0) {
      setFeedback({
        type: 'error',
        text: 'Add at least one Auto-Chat message or disable Periodic Auto-Chat.',
      });
      return;
    }

    const parsedTrusted = trustedPlayersInput
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);

    for (const player of parsedTrusted) {
      if (!/^[a-zA-Z0-9_ ]{2,20}$/.test(player)) {
        setFeedback({
          type: 'error',
          text: `Invalid trusted username "${player}". Usernames must be 2–20 valid characters.`,
        });
        return;
      }
    }

    for (const rule of chatAutomation.triggers) {
      if (!rule.pattern.trim() || !rule.actionCommand.trim()) {
        setFeedback({
          type: 'error',
          text: 'Every chat trigger rule requires both a match pattern and an action command.',
        });
        return;
      }
      if (rule.matchType === 'regex') {
        try {
          new RegExp(rule.pattern, 'i');
        } catch {
          setFeedback({
            type: 'error',
            text: `Invalid regex pattern "${rule.pattern}" in chat trigger rules.`,
          });
          return;
        }
      }
    }

    if (proximityGuard.enabled && !proximityGuard.safeCommand.trim()) {
      setFeedback({
        type: 'error',
        text: 'Proximity Guard requires a safe fallback command (e.g. /spawn or /home).',
      });
      return;
    }

    setSaving(true);
    try {
      const blocks = allowedBlocksInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      const parsedJunkItems = junkItemsInput
        .split(/[,\n]/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 40);

      const payloadAfk: AfkActivityConfig = {
        ...afk,
        breakBlock: {
          ...afk.breakBlock,
          enabled: features.breakBlock.supported ? afk.breakBlock.enabled : false,
          allowedBlocks: blocks.length > 0 ? blocks : ['dirt'],
        },
      };

      const payloadSchedule: BotScheduleConfig = {
        ...schedule,
        timezone: trimmedTz,
      };

      const payloadAutomation: AutomationConfig = {
        ...automation,
        joinCommands: parsedJoinCommands,
        autoChatMessages: parsedAutoChatMessages,
      };

      const payloadChatAutomation: ChatAutomationConfig = {
        ...chatAutomation,
        trustedPlayers: parsedTrusted,
        triggers: chatAutomation.triggers.map((t) => ({
          ...t,
          pattern: t.pattern.trim(),
          actionCommand: t.actionCommand.trim(),
        })),
      };

      const payloadGearNav: GearNavConfig = {
        ...gearNav,
        junkItems:
          parsedJunkItems.length > 0 ? parsedJunkItems : DEFAULT_GEAR_NAV_CONFIG.junkItems,
      };

      const res = await api.updateBot(config.id, {
        afk: payloadAfk,
        reconnect,
        schedule: payloadSchedule,
        autoCycle,
        inGameAuth,
        automation: payloadAutomation,
        safety,
        chatAutomation: payloadChatAutomation,
        proximityGuard: {
          ...proximityGuard,
          safeCommand: proximityGuard.safeCommand.trim() || '/spawn',
        },
        gearNav: payloadGearNav,
        alerts,
        alwaysOn,
      });
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'All bot 24/7 always-on, schedule, automation, guard, gear, Discord, AFK, and safety settings saved.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveInGamePassword = async () => {
    if (inGamePasswordInput.trim().length < 3) {
      setFeedback({ type: 'error', text: 'In-game server password must be at least 3 characters.' });
      return;
    }
    setFeedback(null);
    setSavingPassword(true);
    try {
      const res = await api.saveInGamePassword(config.id, inGamePasswordInput);
      setInGamePasswordInput('');
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'In-game server password saved privately on the server for auto-login/register.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save in-game password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const handleClearInGamePassword = async () => {
    setFeedback(null);
    setSavingPassword(true);
    try {
      const res = await api.clearInGamePassword(config.id);
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'Saved in-game server password cleared. Future prompts will ask you interactively.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to clear in-game password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const toggleScheduleDay = (dayId: number) => {
    const exists = schedule.daysOfWeek.includes(dayId);
    if (exists && schedule.daysOfWeek.length === 1) {
      return;
    }
    const nextDays = exists
      ? schedule.daysOfWeek.filter((d) => d !== dayId)
      : [...schedule.daysOfWeek, dayId].sort((a, b) => a - b);
    setSchedule({ ...schedule, daysOfWeek: nextDays });
  };

  const timezoneOptions = Array.from(
    new Set([
      getBrowserTimezone(),
      'UTC',
      'America/New_York',
      'America/Chicago',
      'America/Los_Angeles',
      'Europe/London',
      'Europe/Berlin',
      'Asia/Singapore',
      'Asia/Tokyo',
      'Australia/Sydney',
    ])
  );

  const handleClearAuthCache = async () => {
    setFeedback(null);
    setClearingAuth(true);
    try {
      const res = await api.clearBotAuth(config.id);
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'Cached Microsoft session cleared. Next launch will prompt for fresh Device Code sign-in.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to clear Microsoft auth cache.',
      });
    } finally {
      setClearingAuth(false);
    }
  };

  const handleSaveBotWebhook = async () => {
    setFeedback(null);
    setWebhookBusy(true);
    try {
      const res = await api.saveBotDiscordWebhook(config.id, botWebhookInput.trim());
      setBotWebhookInput('');
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'Bot custom Discord webhook saved privately on the server.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save custom Discord webhook.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleClearBotWebhook = async () => {
    setFeedback(null);
    setWebhookBusy(true);
    try {
      const res = await api.clearBotDiscordWebhook(config.id);
      onBotUpdated(res.bot);
      setFeedback({ type: 'ok', text: 'Custom bot Discord webhook cleared.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to clear custom Discord webhook.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleTestBotWebhook = async () => {
    setFeedback(null);
    setWebhookBusy(true);
    try {
      await api.testBotDiscordWebhook(config.id, botWebhookInput.trim() || undefined);
      setFeedback({ type: 'ok', text: `Test alert sent to Discord for ${config.name}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Discord webhook test failed.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleAddTriggerRule = () => {
    if (chatAutomation.triggers.length >= 25) return;
    const newRule: ChatTriggerRule = {
      id: `trig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      enabled: true,
      pattern: 'tp',
      matchType: 'contains',
      actionCommand: '/tpa {player}',
      cooldownSec: 15,
    };
    setChatAutomation({
      ...chatAutomation,
      triggers: [...chatAutomation.triggers, newRule],
    });
  };

  const handleUpdateTriggerRule = (id: string, patch: Partial<ChatTriggerRule>) => {
    setChatAutomation({
      ...chatAutomation,
      triggers: chatAutomation.triggers.map((rule) =>
        rule.id === id ? { ...rule, ...patch } : rule
      ),
    });
  };

  const handleRemoveTriggerRule = (id: string) => {
    setChatAutomation({
      ...chatAutomation,
      triggers: chatAutomation.triggers.filter((rule) => rule.id !== id),
    });
  };

  const tabs: Array<{ id: SettingsSubTab; label: string }> = [
    { id: 'schedule', label: 'Schedule & Timing' },
    { id: 'automation', label: 'Join & Chat' },
    { id: 'triggers', label: 'Triggers & Guard' },
    { id: 'gear', label: 'Gear & Nav' },
    { id: 'alerts', label: 'Discord Alerts' },
    { id: 'afk', label: 'Smart AFK' },
    { id: 'auth', label: 'Anti-Login & Auth' },
    { id: 'safety', label: 'Safety & Reconnect' },
    { id: 'protocol', label: 'Protocol Guide' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 bg-[#12161B] border border-[#242B35] rounded-xl p-4">
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Select bot settings"
            value={config.id}
            onChange={(e) => onSelectBot(e.target.value)}
            className="px-3 py-2 text-sm font-medium bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            {bots.map((b) => (
              <option key={b.config.id} value={b.config.id}>
                {b.config.name} · {formatConnectionMode(b.config.connectionMode)}
              </option>
            ))}
          </select>
          <span className="text-xs font-mono text-slate-400">
            {config.serverIp}:{config.serverPort}
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#0B0E11] border border-[#242B35] rounded-lg overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                subTab === tab.id
                  ? 'bg-[#1E252E] text-slate-100 border border-[#2E3846]'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {subTab === 'protocol' ? (
        <div className="bg-[#12161B] border border-[#242B35] rounded-xl p-6 space-y-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-50">
              Edition &amp; Protocol Compatibility Reference
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              CraftRelay runs dedicated engines for Java Edition and Bedrock Edition rather than
              emulating one protocol over the other.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-2">
              <h3 className="text-sm font-semibold text-emerald-400">1. Java Direct (Mineflayer)</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Uses TCP (default port 25565). Full world/block parsing, inventory awareness,
                auto-eat, physics-accurate walking, jumping, sneaking, looking, and permitted block
                breaking.
              </p>
              <p className="text-xs text-slate-400">
                Auth: Supports Offline/Cracked servers and official Java Microsoft OAuth.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-2">
              <h3 className="text-sm font-semibold text-sky-400">2. Geyser / Floodgate</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Connects using <code className="font-mono">bedrock-protocol</code> over RakNet UDP
                (default port 19132) to a Java server running GeyserMC.
              </p>
              <p className="text-xs text-slate-400">
                Auth: Floodgate servers accept Bedrock Microsoft/Xbox Live tokens without a Java
                license, or offline mode if Geyser <code className="font-mono">auth-type: offline</code> is set.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-2">
              <h3 className="text-sm font-semibold text-amber-400">3. Native Bedrock</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Direct connection to Bedrock Dedicated Server (BDS), Nukkit, or PocketMine over UDP
                19132. Supports chat, movement packets, jump, sneak, and look.
              </p>
              <p className="text-xs text-slate-400">
                Limitation: Packet-level Bedrock protocol does not parse chunk block registries or
                inventory items, so block breaking and inventory auto-eat are disabled cleanly.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-2">
            <h3 className="text-sm font-semibold text-slate-100">
              Microsoft Authentication Flow &amp; Server Rules
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Microsoft authentication uses the official OAuth 2.0 Device Authorization Grant via
              Prismarine Auth. Passwords are never entered into CraftRelay. Always respect server
              rules regarding AFK bots, automated commands, and player limits.
            </p>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSave} className="space-y-6">
          {feedback && (
            <div
              role="status"
              className={`p-3.5 rounded-xl border text-sm flex items-center gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                  : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
              }`}
            >
              {feedback.type === 'ok' && <Check className="w-4 h-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          {subTab === 'schedule' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <CalendarClock className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">
                        Schedule Bot Start &amp; On-Time Window
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Automatically start and stop the bot on a daily on-time schedule or a one-time run window.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={schedule.enabled}
                      onChange={(e) => setSchedule({ ...schedule, enabled: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>Enable Schedule</span>
                  </label>
                </div>

                <div className={`space-y-4 ${!schedule.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setSchedule({ ...schedule, mode: 'daily_window' })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        schedule.mode === 'daily_window'
                          ? 'bg-emerald-950/30 border-emerald-500/60 text-slate-50'
                          : 'bg-[#0B0E11] border-[#242B35] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="text-sm font-medium">Daily On-Time Window</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Recurring start time and optional auto-stop time on selected days.
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSchedule({ ...schedule, mode: 'once' })}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        schedule.mode === 'once'
                          ? 'bg-emerald-950/30 border-emerald-500/60 text-slate-50'
                          : 'bg-[#0B0E11] border-[#242B35] text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      <div className="text-sm font-medium">One-Time Schedule</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Launch at a specific date &amp; time with an optional stop timestamp.
                      </div>
                    </button>
                  </div>

                  {schedule.mode === 'daily_window' ? (
                    <div className="space-y-4 p-4 rounded-xl bg-[#0B0E11] border border-[#242B35]">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                        <label className="space-y-1">
                          <span className="text-slate-400">Start Time (24h)</span>
                          <input
                            type="time"
                            value={schedule.startTime}
                            onChange={(e) =>
                              setSchedule({ ...schedule, startTime: e.target.value || '09:00' })
                            }
                            className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                        </label>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">Stop Time (On-Time End)</span>
                            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={schedule.stopTime !== null}
                                onChange={(e) =>
                                  setSchedule({
                                    ...schedule,
                                    stopTime: e.target.checked ? schedule.stopTime ?? '23:00' : null,
                                  })
                                }
                                className="w-3.5 h-3.5 accent-emerald-500"
                              />
                              <span>Auto-stop</span>
                            </label>
                          </div>
                          <input
                            type="time"
                            disabled={schedule.stopTime === null}
                            value={schedule.stopTime ?? '23:00'}
                            onChange={(e) =>
                              setSchedule({ ...schedule, stopTime: e.target.value || '23:00' })
                            }
                            className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 disabled:opacity-40"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-400">Timezone (IANA)</span>
                            <button
                              type="button"
                              onClick={() => setSchedule({ ...schedule, timezone: getBrowserTimezone() })}
                              className="text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                            >
                              Use Local
                            </button>
                          </div>
                          <input
                            type="text"
                            list="schedule-timezone-presets"
                            value={schedule.timezone}
                            onChange={(e) => setSchedule({ ...schedule, timezone: e.target.value })}
                            placeholder="UTC"
                            className="w-full px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                          <datalist id="schedule-timezone-presets">
                            {timezoneOptions.map((tz) => (
                              <option key={tz} value={tz} />
                            ))}
                          </datalist>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <span className="block text-xs text-slate-400">Active Days</span>
                        <div className="flex flex-wrap gap-2">
                          {DAY_LABELS.map((day) => {
                            const selected = schedule.daysOfWeek.includes(day.id);
                            return (
                              <button
                                key={day.id}
                                type="button"
                                onClick={() => toggleScheduleDay(day.id)}
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-emerald-950/40 border-emerald-500/60 text-emerald-300'
                                    : 'bg-[#12161B] border-[#242B35] text-slate-400 hover:text-slate-200'
                                }`}
                              >
                                {day.label}
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          Overnight windows (e.g. 22:00 to 06:00) stay active until the next morning&apos;s stop time. Leaving Auto-stop unchecked triggers start only.
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] text-xs">
                      <label className="space-y-1">
                        <span className="text-slate-400">Start Date &amp; Time</span>
                        <input
                          type="datetime-local"
                          value={toDateTimeLocalValue(schedule.runAt)}
                          onChange={(e) =>
                            setSchedule({ ...schedule, runAt: fromDateTimeLocalValue(e.target.value) })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-400">Stop Date &amp; Time (Optional)</span>
                          {schedule.stopAt && (
                            <button
                              type="button"
                              onClick={() => setSchedule({ ...schedule, stopAt: null })}
                              className="text-[11px] text-slate-400 hover:text-slate-200 cursor-pointer"
                            >
                              Clear
                            </button>
                          )}
                        </div>
                        <input
                          type="datetime-local"
                          value={toDateTimeLocalValue(schedule.stopAt)}
                          onChange={(e) =>
                            setSchedule({ ...schedule, stopAt: fromDateTimeLocalValue(e.target.value) })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Timer className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Auto Join &amp; Leave Delay Timing
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Configure pre-connect join delays, graceful leave delays, and optional automated stay-online/rejoin cycles.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400">Join Delay Before Connecting (seconds, 0–300)</span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      step={1}
                      value={Math.round(autoCycle.joinDelayMs / 1000)}
                      onChange={(e) =>
                        setAutoCycle({
                          ...autoCycle,
                          joinDelayMs: Math.min(300000, Math.max(0, Number(e.target.value) * 1000)),
                        })
                      }
                      className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400">Leave Delay Before Disconnecting (seconds, 0–60)</span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={1}
                      value={Math.round(autoCycle.leaveDelayMs / 1000)}
                      onChange={(e) =>
                        setAutoCycle({
                          ...autoCycle,
                          leaveDelayMs: Math.min(60000, Math.max(0, Number(e.target.value) * 1000)),
                        })
                      }
                      className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        Auto-Leave &amp; Rejoin Cycle
                      </div>
                      <div className="text-xs text-slate-400">
                        Automatically disconnect after staying online for a set duration, and optionally rejoin after a cooldown.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Auto-Leave Cycle"
                      checked={autoCycle.autoLeaveEnabled}
                      onChange={(e) =>
                        setAutoCycle({ ...autoCycle, autoLeaveEnabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div
                    className={`grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs ${
                      !autoCycle.autoLeaveEnabled ? 'opacity-50 pointer-events-none' : ''
                    }`}
                  >
                    <label className="space-y-1">
                      <span className="text-slate-400">Stay Online Duration (minutes, 1–1440)</span>
                      <input
                        type="number"
                        min={1}
                        max={1440}
                        step={1}
                        value={Math.max(1, Math.round(autoCycle.stayOnlineMs / 60000))}
                        onChange={(e) =>
                          setAutoCycle({
                            ...autoCycle,
                            stayOnlineMs: Math.min(
                              86400000,
                              Math.max(60000, Number(e.target.value) * 60000)
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="flex items-center gap-2.5 pt-5 text-xs font-medium text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={autoCycle.autoRejoinAfterLeave}
                        onChange={(e) =>
                          setAutoCycle({ ...autoCycle, autoRejoinAfterLeave: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                      <span>Auto-Rejoin After Leave</span>
                    </label>

                    <label
                      className={`space-y-1 ${
                        !autoCycle.autoRejoinAfterLeave ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <span className="text-slate-400">Rejoin Cooldown Delay (seconds, 2–3600)</span>
                      <input
                        type="number"
                        min={2}
                        max={3600}
                        step={1}
                        value={Math.max(2, Math.round(autoCycle.rejoinDelayMs / 1000))}
                        onChange={(e) =>
                          setAutoCycle({
                            ...autoCycle,
                            rejoinDelayMs: Math.min(
                              3600000,
                              Math.max(2000, Number(e.target.value) * 1000)
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </section>
            </>
          )}

          {subTab === 'automation' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Bot className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      On-Join Command Queue
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Automatically run server commands or messages after joining and clearing Anti-Login-Detect checks (e.g., <code className="font-mono">/server survival</code>, <code className="font-mono">/warp afk</code>).
                  </p>
                </div>

                <div className="space-y-4 text-xs">
                  <label className="block space-y-1.5">
                    <span className="text-slate-300 font-medium">
                      Commands / Messages to Send After Auth (one per line, max 15)
                    </span>
                    <textarea
                      rows={4}
                      value={joinCommandsText}
                      onChange={(e) => setJoinCommandsText(e.target.value)}
                      placeholder={'/server survival\n/warp afk\n/home base'}
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-slate-400">Initial Delay After Auth (ms, 500–60000)</span>
                      <input
                        type="number"
                        min={500}
                        max={60000}
                        step={250}
                        value={automation.joinCommandsDelayMs}
                        onChange={(e) =>
                          setAutomation({
                            ...automation,
                            joinCommandsDelayMs: Math.min(
                              60000,
                              Math.max(500, Number(e.target.value))
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Delay Between Commands (ms, 500–30000)</span>
                      <input
                        type="number"
                        min={500}
                        max={30000}
                        step={250}
                        value={automation.joinCommandSpacingMs}
                        onChange={(e) =>
                          setAutomation({
                            ...automation,
                            joinCommandSpacingMs: Math.min(
                              30000,
                              Math.max(500, Number(e.target.value))
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <MessageSquarePlus className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">
                        Periodic Auto-Chat / Keep-Alive Commands
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Send randomized chat messages or harmless commands on an interval while the bot is online.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={automation.autoChatEnabled}
                      onChange={(e) =>
                        setAutomation({ ...automation, autoChatEnabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>Enable Auto-Chat</span>
                  </label>
                </div>

                <div
                  className={`space-y-4 text-xs ${
                    !automation.autoChatEnabled ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <label className="block space-y-1.5">
                    <span className="text-slate-300 font-medium">
                      Message Pool (one per line, randomly picked, max 20)
                    </span>
                    <textarea
                      rows={4}
                      value={autoChatMessagesText}
                      onChange={(e) => setAutoChatMessagesText(e.target.value)}
                      placeholder={'/balance\n/playtime'}
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="space-y-1">
                      <span className="text-slate-400">Min Interval (seconds, 5–3600)</span>
                      <input
                        type="number"
                        min={5}
                        max={3600}
                        step={5}
                        value={Math.max(5, Math.round(automation.autoChatIntervalMinMs / 1000))}
                        onChange={(e) =>
                          setAutomation({
                            ...automation,
                            autoChatIntervalMinMs: Math.min(
                              3600000,
                              Math.max(5000, Number(e.target.value) * 1000)
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Max Interval (seconds, 5–3600)</span>
                      <input
                        type="number"
                        min={5}
                        max={3600}
                        step={5}
                        value={Math.max(5, Math.round(automation.autoChatIntervalMaxMs / 1000))}
                        onChange={(e) =>
                          setAutomation({
                            ...automation,
                            autoChatIntervalMaxMs: Math.min(
                              3600000,
                              Math.max(5000, Number(e.target.value) * 1000)
                            ),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </section>
            </>
          )}

          {subTab === 'triggers' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Trusted Whitelist &amp; Auto-TPA
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Define trusted usernames for Auto-TPA acceptance and Proximity Guard exclusions.
                  </p>
                </div>

                <div className="space-y-4 text-xs">
                  <label className="block space-y-1.5">
                    <span className="text-slate-300 font-medium">
                      Trusted Player Whitelist (comma or newline separated, max 30)
                    </span>
                    <textarea
                      rows={2}
                      value={trustedPlayersInput}
                      onChange={(e) => setTrustedPlayersInput(e.target.value)}
                      placeholder="Steve, Alex, MyMainAccount"
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </label>

                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Auto-Accept Teleport Requests (/tpaccept)
                        </div>
                        <div className="text-xs text-slate-400">
                          Automatically accepts incoming server TPA prompts with human-like delay.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        aria-label="Enable Auto-TPA"
                        checked={chatAutomation.autoTpaEnabled}
                        onChange={(e) =>
                          setChatAutomation({ ...chatAutomation, autoTpaEnabled: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </div>

                    <div
                      className={`max-w-xs space-y-1 ${
                        !chatAutomation.autoTpaEnabled ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <span className="text-slate-400">Allowed TPA Senders</span>
                      <select
                        value={chatAutomation.autoTpaMode}
                        onChange={(e) =>
                          setChatAutomation({
                            ...chatAutomation,
                            autoTpaMode: e.target.value as 'whitelist_only' | 'all',
                          })
                        }
                        className="w-full px-3 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      >
                        <option value="whitelist_only">Trusted Whitelist Only</option>
                        <option value="all">Accept From Anyone</option>
                      </select>
                    </div>
                  </div>
                </div>
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <h2 className="text-base font-semibold text-slate-50">
                      Custom Chat Trigger Rules
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Match incoming chat lines and run commands or replies. Supports{' '}
                      <code className="font-mono">{'{player}'}</code> placeholder.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={chatAutomation.triggers.length >= 25}
                    onClick={handleAddTriggerRule}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#181D24] hover:bg-emerald-950/60 border border-[#242B35] hover:border-emerald-500/40 text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Rule</span>
                  </button>
                </div>

                {chatAutomation.triggers.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    No chat triggers configured yet. Click &quot;Add Rule&quot; to auto-respond to keywords or whispers.
                  </p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {chatAutomation.triggers.map((rule) => (
                      <div
                        key={rule.id}
                        className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                      >
                        <label className="sm:col-span-1 flex items-center gap-1.5 pb-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={rule.enabled}
                            onChange={(e) =>
                              handleUpdateTriggerRule(rule.id, { enabled: e.target.checked })
                            }
                            className="w-4 h-4 accent-emerald-500"
                          />
                          <span className="sm:hidden text-slate-300">Active</span>
                        </label>

                        <label className="sm:col-span-2 space-y-1">
                          <span className="text-slate-400">Match</span>
                          <select
                            value={rule.matchType}
                            onChange={(e) =>
                              handleUpdateTriggerRule(rule.id, {
                                matchType: e.target.value as ChatTriggerRule['matchType'],
                              })
                            }
                            className="w-full px-2.5 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          >
                            <option value="contains">Contains</option>
                            <option value="exact">Exact</option>
                            <option value="regex">Regex</option>
                          </select>
                        </label>

                        <label className="sm:col-span-3 space-y-1">
                          <span className="text-slate-400">Pattern</span>
                          <input
                            type="text"
                            maxLength={120}
                            value={rule.pattern}
                            onChange={(e) =>
                              handleUpdateTriggerRule(rule.id, { pattern: e.target.value })
                            }
                            className="w-full px-2.5 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                        </label>

                        <label className="sm:col-span-4 space-y-1">
                          <span className="text-slate-400">Response / Command</span>
                          <input
                            type="text"
                            maxLength={200}
                            value={rule.actionCommand}
                            onChange={(e) =>
                              handleUpdateTriggerRule(rule.id, { actionCommand: e.target.value })
                            }
                            className="w-full px-2.5 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                        </label>

                        <label className="sm:col-span-1 space-y-1">
                          <span className="text-slate-400">CD (s)</span>
                          <input
                            type="number"
                            min={3}
                            max={3600}
                            value={rule.cooldownSec}
                            onChange={(e) =>
                              handleUpdateTriggerRule(rule.id, {
                                cooldownSec: Math.max(3, Math.min(3600, Number(e.target.value))),
                              })
                            }
                            className="w-full px-2 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                        </label>

                        <div className="sm:col-span-1 flex justify-end pb-1">
                          <button
                            type="button"
                            onClick={() => handleRemoveTriggerRule(rule.id)}
                            title="Delete trigger rule"
                            className="p-2 rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-400 hover:text-rose-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <h2 className="text-base font-semibold text-slate-50">
                      Unknown Player Proximity Guard (Java)
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Executes a safe command like <code className="font-mono">/spawn</code> or{' '}
                      <code className="font-mono">/home</code> when an untrusted player enters radar range.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      disabled={config.edition !== 'java'}
                      checked={config.edition === 'java' ? proximityGuard.enabled : false}
                      onChange={(e) =>
                        setProximityGuard({ ...proximityGuard, enabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500 disabled:opacity-40"
                    />
                    <span>Enable Guard</span>
                  </label>
                </div>

                <div
                  className={`space-y-4 text-xs ${
                    !proximityGuard.enabled || config.edition !== 'java'
                      ? 'opacity-50 pointer-events-none'
                      : ''
                  }`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <label className="space-y-1">
                      <span className="text-slate-400">Trigger Radius (blocks, 4–64)</span>
                      <input
                        type="number"
                        min={4}
                        max={64}
                        value={proximityGuard.radiusBlocks}
                        onChange={(e) =>
                          setProximityGuard({
                            ...proximityGuard,
                            radiusBlocks: Math.max(4, Math.min(64, Number(e.target.value))),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Safe Command</span>
                      <input
                        type="text"
                        maxLength={150}
                        value={proximityGuard.safeCommand}
                        onChange={(e) =>
                          setProximityGuard({ ...proximityGuard, safeCommand: e.target.value })
                        }
                        placeholder="/spawn"
                        className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Cooldown (seconds, 5–600)</span>
                      <input
                        type="number"
                        min={5}
                        max={600}
                        value={proximityGuard.cooldownSec}
                        onChange={(e) =>
                          setProximityGuard({
                            ...proximityGuard,
                            cooldownSec: Math.max(5, Math.min(600, Number(e.target.value))),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>

                  <div className="flex flex-wrap gap-6 text-slate-200">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proximityGuard.ignoreTrustedPlayers}
                        onChange={(e) =>
                          setProximityGuard({
                            ...proximityGuard,
                            ignoreTrustedPlayers: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                      <span>Ignore Trusted Whitelist</span>
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proximityGuard.pauseAfkOnTrigger}
                        onChange={(e) =>
                          setProximityGuard({
                            ...proximityGuard,
                            pauseAfkOnTrigger: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                      <span>Pause Smart AFK on Trigger</span>
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={proximityGuard.notifyDiscord}
                        onChange={(e) =>
                          setProximityGuard({
                            ...proximityGuard,
                            notifyDiscord: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                      <span>Send Discord Alert</span>
                    </label>
                  </div>
                </div>
              </section>
            </>
          )}

          {subTab === 'gear' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Compass className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Auto-Armor, Totem Offhand &amp; Pathfinder Recovery (Java)
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Automatically upgrades armor, holds Totem of Undying in offhand, drops farm junk, and recovers AFK position drift.
                  </p>
                </div>

                {config.edition !== 'java' && (
                  <div className="p-3 rounded-lg bg-[#0B0E11] border border-[#242B35] flex items-start gap-2 text-xs text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Bedrock packet protocol does not expose chunk terrain or inventory slots; Gear &amp; Pathfinder automation applies to Java bots only.
                    </span>
                  </div>
                )}

                <div
                  className={`space-y-4 text-xs ${
                    config.edition !== 'java' ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">Auto-Equip Best Armor</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Equips highest-tier helmet, chestplate, leggings, and boots found in inventory.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={gearNav.autoArmor}
                        onChange={(e) => setGearNav({ ...gearNav, autoArmor: e.target.checked })}
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">Auto Totem Offhand</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Automatically swaps a Totem of Undying into your offhand whenever empty.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={gearNav.autoTotem}
                        onChange={(e) => setGearNav({ ...gearNav, autoTotem: e.target.checked })}
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">Auto-Drop Farm Junk</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Periodically tosses listed junk items so inventories never clog during AFK farms.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={gearNav.autoDropJunk}
                        onChange={(e) => setGearNav({ ...gearNav, autoDropJunk: e.target.checked })}
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-slate-300 font-medium">
                      Junk Item IDs (comma or newline separated, max 40)
                    </span>
                    <textarea
                      rows={2}
                      value={junkItemsInput}
                      onChange={(e) => setJunkItemsInput(e.target.value)}
                      placeholder="rotten_flesh, poisonous_potato, string, spider_eye, bone, gravel"
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                    />
                  </label>

                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Auto Return-to-Home Drift Recovery
                        </div>
                        <div className="text-xs text-slate-400">
                          Pathfinds back to your saved Home Anchor if water, mobs, or random walking push the bot too far.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        aria-label="Enable Auto Return-to-Home"
                        checked={gearNav.autoReturnHome}
                        onChange={(e) =>
                          setGearNav({ ...gearNav, autoReturnHome: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                      <label className="space-y-1">
                        <span className="text-slate-400">Max Drift Distance (blocks, 2–64)</span>
                        <input
                          type="number"
                          min={2}
                          max={64}
                          value={gearNav.maxDriftBlocks}
                          onChange={(e) =>
                            setGearNav({
                              ...gearNav,
                              maxDriftBlocks: Math.max(2, Math.min(64, Number(e.target.value))),
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>

                      <div className="p-3 rounded-lg bg-[#12161B] border border-[#242B35] flex items-center justify-between gap-2">
                        <div>
                          <div className="text-slate-400">Saved Home Anchor</div>
                          <div className="font-mono tabular-nums text-slate-200 mt-0.5">
                            {gearNav.homeAnchor
                              ? `${gearNav.homeAnchor.x}, ${gearNav.homeAnchor.y}, ${gearNav.homeAnchor.z}`
                              : 'Not set (use Set Home in Live Console)'}
                          </div>
                        </div>
                        {gearNav.homeAnchor && (
                          <button
                            type="button"
                            onClick={() => setGearNav({ ...gearNav, homeAnchor: null })}
                            className="px-2.5 py-1 rounded bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-300 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {subTab === 'alerts' && (
            <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                <div>
                  <div className="flex items-center gap-2">
                    <BellRing className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Discord Webhook Alerts &amp; Crash Pings
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Receive real-time Discord embeds for crashes, disconnects, low health, Device Code auth, and radar proximity events.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alerts.enabled}
                    onChange={(e) => setAlerts({ ...alerts, enabled: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Enable Discord Alerts</span>
                </label>
              </div>

              <div className={`space-y-4 text-xs ${!alerts.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alerts.useGlobalWebhook}
                    onChange={(e) => setAlerts({ ...alerts, useGlobalWebhook: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Inherit Global Workspace Discord Webhook (configured in Platform Settings)</span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {(
                    [
                      ['onCrash', 'Bot Crash / Fatal Error'],
                      ['onDisconnect', 'Unexpected Disconnect / Kick'],
                      ['onLowHealth', 'Low-Health Emergency'],
                      ['onMsAuth', 'Microsoft Device Code Prompt'],
                      ['onPlayerNear', 'Unknown Player Nearby'],
                      ['onMention', 'In-Game Whisper / Name Mention'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="p-3 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-slate-200">{label}</span>
                      <input
                        type="checkbox"
                        checked={alerts[key]}
                        onChange={(e) => setAlerts({ ...alerts, [key]: e.target.checked })}
                        className="w-4 h-4 accent-emerald-500 shrink-0"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-medium text-slate-100">
                      Custom Per-Bot Discord Webhook Override
                    </div>
                    <div className="text-xs text-slate-400">
                      Overrides the global webhook for this bot only. Stored privately on the server.
                    </div>
                  </div>
                  <span
                    className={`font-mono ${
                      alerts.hasCustomWebhook ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {alerts.hasCustomWebhook ? 'Custom webhook saved' : 'None saved'}
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="password"
                    autoComplete="off"
                    value={botWebhookInput}
                    onChange={(e) => setBotWebhookInput(e.target.value)}
                    placeholder={
                      alerts.hasCustomWebhook
                        ? 'Enter new https://discord.com/api/webhooks/... URL to replace'
                        : 'https://discord.com/api/webhooks/...'
                    }
                    className="flex-1 px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600"
                  />
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={webhookBusy || !botWebhookInput.trim()}
                      onClick={() => void handleSaveBotWebhook()}
                      className="px-3.5 py-2 font-semibold rounded-lg bg-[#181D24] hover:bg-emerald-950/60 border border-[#2D3643] hover:border-emerald-500/50 text-slate-100 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      Save Override
                    </button>
                    <button
                      type="button"
                      disabled={webhookBusy}
                      onClick={() => void handleTestBotWebhook()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Send Test Ping</span>
                    </button>
                    {alerts.hasCustomWebhook && (
                      <button
                        type="button"
                        disabled={webhookBusy}
                        onClick={() => void handleClearBotWebhook()}
                        className="px-3.5 py-2 font-medium rounded-lg border border-[#242B35] bg-[#181D24] hover:bg-rose-950/50 hover:border-rose-500/40 text-slate-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}

          {subTab === 'afk' && (
            <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                <div>
                  <h2 className="text-base font-semibold text-slate-50">Smart AFK System</h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Randomized intervals with task-overlap prevention; stops immediately on disconnect.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={afk.enabled}
                    onChange={(e) => setAfk({ ...afk, enabled: e.target.checked })}
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Enable Smart AFK</span>
                </label>
              </div>

              <div className={`space-y-4 ${!afk.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-100">1. Random Walking</div>
                      <div className="text-xs text-slate-400">
                        Varied directional steps with slight yaw changes.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Random Walking"
                      checked={afk.randomWalk.enabled}
                      onChange={(e) =>
                        setAfk({
                          ...afk,
                          randomWalk: { ...afk.randomWalk, enabled: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Min Interval (ms)</span>
                      <input
                        type="number"
                        min={3000}
                        max={600000}
                        step={500}
                        value={afk.randomWalk.minIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            randomWalk: { ...afk.randomWalk, minIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Max Interval (ms)</span>
                      <input
                        type="number"
                        min={3000}
                        max={600000}
                        step={500}
                        value={afk.randomWalk.maxIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            randomWalk: { ...afk.randomWalk, maxIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Walk Duration (ms)</span>
                      <input
                        type="number"
                        min={300}
                        max={10000}
                        step={100}
                        value={afk.randomWalk.walkDurationMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            randomWalk: { ...afk.randomWalk, walkDurationMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-100">2. Jumping</div>
                      <div className="text-xs text-slate-400">Periodic randomized jumps.</div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Jumping"
                      checked={afk.jump.enabled}
                      onChange={(e) =>
                        setAfk({ ...afk, jump: { ...afk.jump, enabled: e.target.checked } })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Min Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.jump.minIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            jump: { ...afk.jump, minIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Max Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.jump.maxIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            jump: { ...afk.jump, maxIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-100">3. Sneaking</div>
                      <div className="text-xs text-slate-400">
                        Crouches for a configurable randomized duration.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Sneaking"
                      checked={afk.sneak.enabled}
                      onChange={(e) =>
                        setAfk({ ...afk, sneak: { ...afk.sneak, enabled: e.target.checked } })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Min Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.sneak.minIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            sneak: { ...afk.sneak, minIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Max Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.sneak.maxIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            sneak: { ...afk.sneak, maxIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Sneak Duration (ms)</span>
                      <input
                        type="number"
                        min={300}
                        max={15000}
                        step={100}
                        value={afk.sneak.durationMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            sneak: { ...afk.sneak, durationMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-100">4. Looking Around</div>
                      <div className="text-xs text-slate-400">
                        Natural small yaw and pitch head rotations.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Looking Around"
                      checked={afk.lookAround.enabled}
                      onChange={(e) =>
                        setAfk({
                          ...afk,
                          lookAround: { ...afk.lookAround, enabled: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Min Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.lookAround.minIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            lookAround: { ...afk.lookAround, minIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-400">Max Interval (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={600000}
                        step={500}
                        value={afk.lookAround.maxIntervalMs}
                        onChange={(e) =>
                          setAfk({
                            ...afk,
                            lookAround: { ...afk.lookAround, maxIntervalMs: Number(e.target.value) },
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        5. Block Breaking (Explicit Opt-In)
                      </div>
                      <div className="text-xs text-slate-400">
                        Only breaks blocks matching your allowlist within 4 blocks. Only enable where
                        server rules permit.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Block Breaking"
                      disabled={!features.breakBlock.supported}
                      checked={features.breakBlock.supported ? afk.breakBlock.enabled : false}
                      onChange={(e) =>
                        setAfk({
                          ...afk,
                          breakBlock: { ...afk.breakBlock, enabled: e.target.checked },
                        })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer disabled:opacity-40"
                    />
                  </div>

                  {!features.breakBlock.supported ? (
                    <div className="p-3 rounded-lg bg-[#181D24] border border-[#242B35] flex items-start gap-2 text-xs text-amber-300">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{features.breakBlock.reason}</span>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <label className="space-y-1">
                        <span className="text-slate-400">Min Interval (ms)</span>
                        <input
                          type="number"
                          min={5000}
                          max={600000}
                          step={500}
                          value={afk.breakBlock.minIntervalMs}
                          onChange={(e) =>
                            setAfk({
                              ...afk,
                              breakBlock: {
                                ...afk.breakBlock,
                                minIntervalMs: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Max Interval (ms)</span>
                        <input
                          type="number"
                          min={5000}
                          max={600000}
                          step={500}
                          value={afk.breakBlock.maxIntervalMs}
                          onChange={(e) =>
                            setAfk({
                              ...afk,
                              breakBlock: {
                                ...afk.breakBlock,
                                maxIntervalMs: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Allowed Blocks (comma-separated)</span>
                        <input
                          type="text"
                          value={allowedBlocksInput}
                          onChange={(e) => setAllowedBlocksInput(e.target.value)}
                          placeholder="dirt, cobblestone, sand"
                          className="w-full px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {subTab === 'auth' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">
                        Anti-Login-Detect &amp; First-Time Join Auto-Login / Register
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Holds bot movement during server login checks, auto-detects /register &amp; /login prompts in chat/titles, and responds with human-like randomized delays.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={inGameAuth.enabled}
                      onChange={(e) => setInGameAuth({ ...inGameAuth, enabled: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>Enable Anti-Login-Detect</span>
                  </label>
                </div>

                <div className={`space-y-4 ${!inGameAuth.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          First-Time Join Auto-Detect Prompt
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Scan server chat, actionbars, titles, and kicks for /register and /login prompts.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={inGameAuth.autoDetectPrompt}
                        onChange={(e) =>
                          setInGameAuth({ ...inGameAuth, autoDetectPrompt: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Auto-Submit Saved Password
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Automatically send /register or /login when a server password is saved below.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={inGameAuth.autoSubmitWhenSaved}
                        onChange={(e) =>
                          setInGameAuth({ ...inGameAuth, autoSubmitWhenSaved: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Hold Movement &amp; AFK Until Authenticated
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Prevents instant pre-login walking or jumping that triggers anti-bot kicks.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={inGameAuth.holdAfkUntilAuth}
                        onChange={(e) =>
                          setInGameAuth({ ...inGameAuth, holdAfkUntilAuth: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Natural Post-Auth Head Look
                        </div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Applies a subtle, human-like head rotation shortly after login completes.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={inGameAuth.naturalLookAfterAuth}
                        onChange={(e) =>
                          setInGameAuth({ ...inGameAuth, naturalLookAfterAuth: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
                    <label className="space-y-1 sm:col-span-1">
                      <span className="text-slate-400">Plugin Command Format</span>
                      <select
                        value={inGameAuth.commandFormat}
                        onChange={(e) =>
                          setInGameAuth({
                            ...inGameAuth,
                            commandFormat: e.target.value as InGameAuthCommandFormat,
                          })
                        }
                        className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      >
                        <option value="double_register">/register &lt;pw&gt; &lt;pw&gt;</option>
                        <option value="single_register">/register &lt;pw&gt;</option>
                        <option value="short_cmd">/reg &amp; /l</option>
                      </select>
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Join Check Window (ms)</span>
                      <input
                        type="number"
                        min={1000}
                        max={30000}
                        step={500}
                        value={inGameAuth.joinGraceMs}
                        onChange={(e) =>
                          setInGameAuth({ ...inGameAuth, joinGraceMs: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Min Response Delay (ms)</span>
                      <input
                        type="number"
                        min={300}
                        max={15000}
                        step={100}
                        value={inGameAuth.responseDelayMinMs}
                        onChange={(e) =>
                          setInGameAuth({
                            ...inGameAuth,
                            responseDelayMinMs: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Max Response Delay (ms)</span>
                      <input
                        type="number"
                        min={300}
                        max={20000}
                        step={100}
                        value={inGameAuth.responseDelayMaxMs}
                        onChange={(e) =>
                          setInGameAuth({
                            ...inGameAuth,
                            responseDelayMaxMs: Number(e.target.value),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>

                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Saved In-Game Server Password
                        </div>
                        <div className="text-xs text-slate-400">
                          {inGameAuth.hasPassword
                            ? 'A server password is stored privately on the backend (never returned to the browser or printed in logs).'
                            : 'No password saved yet. When the bot joins a login-protected server, an interactive prompt will appear.'}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-mono ${
                          inGameAuth.hasPassword ? 'text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {inGameAuth.hasPassword ? 'Saved on server' : 'Not set'}
                      </span>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <input
                        type="password"
                        autoComplete="new-password"
                        maxLength={64}
                        value={inGamePasswordInput}
                        onChange={(e) => setInGamePasswordInput(e.target.value)}
                        placeholder={
                          inGameAuth.hasPassword
                            ? 'Enter new password to replace saved password'
                            : 'Enter server /login & /register password (min 3 chars)'
                        }
                        className="flex-1 px-3 py-2 text-xs font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={savingPassword || inGamePasswordInput.trim().length < 3}
                          onClick={() => void handleSaveInGamePassword()}
                          className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#181D24] hover:bg-emerald-950/60 border border-[#2D3643] hover:border-emerald-500/50 text-slate-100 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {savingPassword ? 'Saving...' : 'Save Password'}
                        </button>
                        {inGameAuth.hasPassword && (
                          <button
                            type="button"
                            disabled={savingPassword}
                            onClick={() => void handleClearInGamePassword()}
                            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#242B35] bg-[#181D24] hover:bg-rose-950/50 hover:border-rose-500/40 text-slate-300 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {config.authMode === 'microsoft' && (
                <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                      <KeyRound className="w-4 h-4 text-emerald-400" />
                      <span>Microsoft Token Cache</span>
                    </div>
                    <p className="text-xs text-slate-400 flex items-center gap-1.5">
                      <Info className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {runtime.msAuthCached
                          ? 'An encrypted server-side Prismarine Auth session cache exists for this bot.'
                          : 'No cached Microsoft session yet. Start the bot to receive a one-time Device Code.'}
                      </span>
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={clearingAuth || !runtime.msAuthCached}
                    onClick={handleClearAuthCache}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#242B35] bg-[#181D24] hover:bg-rose-950/50 hover:border-rose-500/40 text-slate-200 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {clearingAuth ? 'Clearing...' : 'Clear Cached Auth'}
                  </button>
                </section>
              )}
            </>
          )}

          {subTab === 'safety' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <HeartPulse className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Survival &amp; Health Safety Guards
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Keep your bot alive or automatically disconnect before dying on survival servers.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-slate-100">Auto-Respawn on Death</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Automatically click respawn when the bot dies on Java or Bedrock servers.
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={safety.autoRespawn}
                      onChange={(e) => setSafety({ ...safety, autoRespawn: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0"
                    />
                  </label>

                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-start justify-between gap-3 cursor-pointer">
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        Auto-Eat Inventory Food (Java Edition)
                      </div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {config.edition === 'java'
                          ? 'Consumes cooked meats, bread, apples, or carrots when hunger drops below 16.'
                          : 'Bedrock packet protocol does not expose inventory food items; applies to Java bots only.'}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      disabled={config.edition !== 'java'}
                      checked={config.edition === 'java' ? safety.autoEat : false}
                      onChange={(e) => setSafety({ ...safety, autoEat: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500 mt-0.5 shrink-0 disabled:opacity-40"
                    />
                  </label>
                </div>

                <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-medium text-slate-100">
                        Low-Health Emergency Auto-Disconnect
                      </div>
                      <div className="text-xs text-slate-400">
                        Immediately disconnect if HP drops at or below your threshold (requires Auto-Reconnect disabled or manual review to stay disconnected).
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      aria-label="Enable Low-Health Emergency Auto-Disconnect"
                      checked={safety.lowHealthDisconnect}
                      onChange={(e) =>
                        setSafety({ ...safety, lowHealthDisconnect: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500 cursor-pointer"
                    />
                  </div>

                  <div className={!safety.lowHealthDisconnect ? 'opacity-50 pointer-events-none' : ''}>
                    <label className="block max-w-xs space-y-1">
                      <span className="text-slate-400">Disconnect Threshold (HP, 1–19 out of 20)</span>
                      <input
                        type="number"
                        min={1}
                        max={19}
                        step={1}
                        value={safety.lowHealthThreshold}
                        onChange={(e) =>
                          setSafety({
                            ...safety,
                            lowHealthThreshold: Math.min(19, Math.max(1, Number(e.target.value))),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <Server className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">24/7 Always-On Autostart</h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Automatically starts this bot whenever CraftRelay or the Railway/VPS server reboots.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={alwaysOn}
                      onChange={(e) => setAlwaysOn(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>24/7 Always-On</span>
                  </label>
                </div>
                <div className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-200">Container Reboot Persistence</div>
                    <div className="text-slate-400 mt-0.5">
                      {alwaysOn
                        ? 'Active — This bot will automatically start in a staggered queue after server reboots.'
                        : 'Disabled — Bot requires manual start or an active schedule to run.'}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[11px] shrink-0 ${
                      alwaysOn ? 'text-emerald-400' : 'text-slate-500'
                    }`}
                  >
                    {alwaysOn ? 'AUTO-START ENABLED' : 'MANUAL START ONLY'}
                  </span>
                </div>
              </section>

              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <RotateCw className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">Auto-Reconnect &amp; Kick Recovery</h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Automatically recover from kicks, server reboots, network drops, or proxy timeouts.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={reconnect.enabled}
                      onChange={(e) => setReconnect({ ...reconnect, enabled: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>Enable Auto-Reconnect</span>
                  </label>
                </div>

                <div className={`space-y-4 ${!reconnect.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-slate-100">
                          Unlimited Retries on Kick
                        </div>
                        <div className="text-xs text-slate-400">
                          {reconnect.maxAttempts === 0
                            ? 'Bot will continuously retry with exponential backoff until the server is back online.'
                            : `Currently stops after ${reconnect.maxAttempts} consecutive attempts.`}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setReconnect({
                            ...reconnect,
                            maxAttempts: reconnect.maxAttempts === 0 ? 5 : 0,
                          })
                        }
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                          reconnect.maxAttempts === 0
                            ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-300'
                            : 'bg-[#181D24] border-[#242B35] text-slate-300 hover:text-white'
                        }`}
                      >
                        {reconnect.maxAttempts === 0 ? 'Unlimited Active' : 'Set to Unlimited'}
                      </button>
                    </div>

                    <div className="pt-2 border-t border-[#1C222B] flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-medium text-slate-200">Anti-Ban Timing Jitter (±15%)</div>
                        <div className="text-slate-400 text-[11px]">
                          Varies reconnect delay randomly to avoid Spigot/Paper anti-bot rate-limit fingerprints.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={reconnect.smartJitter !== false}
                        onChange={(e) =>
                          setReconnect({ ...reconnect, smartJitter: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500 cursor-pointer"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                    <label className="space-y-1">
                      <span className="text-slate-400">Initial Delay (ms)</span>
                      <input
                        type="number"
                        min={2000}
                        max={300000}
                        step={500}
                        value={reconnect.delayMs}
                        onChange={(e) => setReconnect({ ...reconnect, delayMs: Number(e.target.value) })}
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-400">Max Attempts</span>
                        <span className="text-[11px] font-mono text-emerald-400">
                          {reconnect.maxAttempts === 0 ? '0 = Unlimited' : `${reconnect.maxAttempts} max`}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={reconnect.maxAttempts}
                        onChange={(e) =>
                          setReconnect({ ...reconnect, maxAttempts: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="space-y-1">
                      <span className="text-slate-400">Backoff Multiplier (1.0–4.0)</span>
                      <input
                        type="number"
                        min={1}
                        max={4}
                        step={0.1}
                        value={reconnect.backoffMultiplier}
                        onChange={(e) =>
                          setReconnect({ ...reconnect, backoffMultiplier: Number(e.target.value) })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              </section>
            </>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Saving...' : 'Save Bot Settings'}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
