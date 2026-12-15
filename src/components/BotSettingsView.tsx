import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Archive,
  BellRing,
  Bot,
  CalendarClock,
  Check,
  Clock,
  Compass,
  Crosshair,
  Fish,
  HeartPulse,
  Info,
  KeyRound,
  MessageSquarePlus,
  Play,
  Plus,
  RotateCw,
  Save,
  Send,
  Server,
  Shield,
  ShieldCheck,
  Skull,
  Swords,
  Timer,
  Trash2,
  Users,
  Zap,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatConnectionMode } from '../lib/formatters';
import {
  DEFAULT_ALERT_CONFIG,
  DEFAULT_AUTO_CYCLE_CONFIG,
  DEFAULT_AUTOMATION_CONFIG,
  DEFAULT_CHAT_AUTOMATION_CONFIG,
  DEFAULT_DEATH_RECOVERY_CONFIG,
  DEFAULT_FARMING_CONFIG,
  DEFAULT_GEAR_NAV_CONFIG,
  DEFAULT_IN_GAME_AUTH_CONFIG,
  DEFAULT_PLAYER_ACTIVITY_CONFIG,
  DEFAULT_PROXIMITY_GUARD_CONFIG,
  DEFAULT_SAFETY_CONFIG,
  DEFAULT_SCHEDULE_CONFIG,
  DEFAULT_STASH_CONFIG,
  type AfkActivityConfig,
  type AlertConfig,
  type AutoCycleConfig,
  type AutomationConfig,
  type BotScheduleConfig,
  type BotView,
  type ChatAutomationConfig,
  type ChatTriggerRule,
  type DeathRecoveryConfig,
  type FarmingConfig,
  type GearNavConfig,
  type InGameAuthCommandFormat,
  type InGameAuthConfig,
  type MacroRule,
  type PlayerActivityConfig,
  type ProximityGuardConfig,
  type ReconnectConfig,
  type SafetyConfig,
  type ScheduledCommandRule,
  type StashConfig,
} from '../shared/types';

type SettingsSubTab =
  | 'schedule'
  | 'cmd-schedule'
  | 'automation'
  | 'triggers'
  | 'gear'
  | 'farming-stash'
  | 'macros-death'
  | 'activity'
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
  const [scheduledCommands, setScheduledCommands] = useState<ScheduledCommandRule[]>(
    activeBot?.config.scheduledCommands ?? []
  );
  const [farming, setFarming] = useState<FarmingConfig>(
    activeBot?.config.farming ?? DEFAULT_FARMING_CONFIG
  );
  const [stash, setStash] = useState<StashConfig>(
    activeBot?.config.stash ?? DEFAULT_STASH_CONFIG
  );
  const [macros, setMacros] = useState<MacroRule[]>(activeBot?.config.macros ?? []);
  const [deathRecovery, setDeathRecovery] = useState<DeathRecoveryConfig>(
    activeBot?.config.deathRecovery ?? DEFAULT_DEATH_RECOVERY_CONFIG
  );
  const [playerActivity, setPlayerActivity] = useState<PlayerActivityConfig>(
    activeBot?.config.playerActivity ?? DEFAULT_PLAYER_ACTIVITY_CONFIG
  );
  const [alwaysOn, setAlwaysOn] = useState<boolean>(activeBot?.config.alwaysOn ?? true);

  const [joinCommandsText, setJoinCommandsText] = useState('');
  const [autoChatMessagesText, setAutoChatMessagesText] = useState('');
  const [trustedPlayersInput, setTrustedPlayersInput] = useState('');
  const [junkItemsInput, setJunkItemsInput] = useState('');
  const [grindWhitelistInput, setGrindWhitelistInput] = useState('');
  const [stashKeepItemsInput, setStashKeepItemsInput] = useState('');
  const [watchedPlayersInput, setWatchedPlayersInput] = useState('');
  const [testingRuleId, setTestingRuleId] = useState<string | null>(null);
  const [testingMacroId, setTestingMacroId] = useState<string | null>(null);
  const [stashBusy, setStashBusy] = useState(false);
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
      const nextFarming = structuredClone(activeBot.config.farming ?? DEFAULT_FARMING_CONFIG);
      const nextStash = structuredClone(activeBot.config.stash ?? DEFAULT_STASH_CONFIG);
      const nextActivity = structuredClone(
        activeBot.config.playerActivity ?? DEFAULT_PLAYER_ACTIVITY_CONFIG
      );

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
      setScheduledCommands(structuredClone(activeBot.config.scheduledCommands ?? []));
      setFarming(nextFarming);
      setStash(nextStash);
      setMacros(structuredClone(activeBot.config.macros ?? []));
      setDeathRecovery(
        structuredClone(activeBot.config.deathRecovery ?? DEFAULT_DEATH_RECOVERY_CONFIG)
      );
      setPlayerActivity(nextActivity);
      setAlwaysOn(activeBot.config.alwaysOn ?? true);
      setJoinCommandsText(nextAutomation.joinCommands.join('\n'));
      setAutoChatMessagesText(nextAutomation.autoChatMessages.join('\n'));
      setTrustedPlayersInput(nextChatAutomation.trustedPlayers.join(', '));
      setJunkItemsInput(nextGearNav.junkItems.join(', '));
      setGrindWhitelistInput(nextFarming.mobGrinder.targetWhitelist.join(', '));
      setStashKeepItemsInput(nextStash.keepItems.join(', '));
      setWatchedPlayersInput(nextActivity.watchedPlayers.join(', '));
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

    for (const rule of scheduledCommands) {
      if (!rule.label.trim() || !rule.command.trim()) {
        setFeedback({
          type: 'error',
          text: 'Every Scheduled Command rule requires both a Label and a Command.',
        });
        return;
      }
      if (!isValidTimeZone(rule.timezone.trim() || 'UTC')) {
        setFeedback({
          type: 'error',
          text: `Invalid timezone "${rule.timezone}" in scheduled command "${rule.label}".`,
        });
        return;
      }
      if (rule.mode === 'daily' && rule.daysOfWeek.length === 0) {
        setFeedback({
          type: 'error',
          text: `Select at least one day of the week for scheduled command "${rule.label}".`,
        });
        return;
      }
      if (rule.enabled && rule.mode === 'once' && (!rule.runAt || Number.isNaN(Date.parse(rule.runAt)))) {
        setFeedback({
          type: 'error',
          text: `One-time scheduled command "${rule.label}" requires a valid date & time.`,
        });
        return;
      }
    }

    for (const macro of macros) {
      if (!macro.name.trim()) {
        setFeedback({ type: 'error', text: 'Every Macro requires a name.' });
        return;
      }
      const validSteps = macro.steps.filter((s) => s.command.trim().length > 0);
      if (validSteps.length === 0) {
        setFeedback({
          type: 'error',
          text: `Macro "${macro.name}" needs at least one non-empty command step.`,
        });
        return;
      }
    }

    const parsedWatchedPlayers = watchedPlayersInput
      .split(/[,\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 50);

    for (const player of parsedWatchedPlayers) {
      if (!/^[a-zA-Z0-9_ ]{2,20}$/.test(player)) {
        setFeedback({
          type: 'error',
          text: `Invalid watched player username "${player}". Usernames must be 2–20 valid characters.`,
        });
        return;
      }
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

      const parsedGrindWhitelist = grindWhitelistInput
        .split(/[,\n]/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 40);

      const parsedKeepItems = stashKeepItemsInput
        .split(/[,\n]/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 50);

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

      const payloadScheduledCommands: ScheduledCommandRule[] = scheduledCommands.map((r) => ({
        ...r,
        label: r.label.trim(),
        command: r.command.trim(),
        timezone: r.timezone.trim() || 'UTC',
      }));

      const payloadFarming: FarmingConfig = {
        ...farming,
        mobGrinder: {
          ...farming.mobGrinder,
          targetWhitelist: parsedGrindWhitelist,
        },
      };

      const payloadStash: StashConfig = {
        ...stash,
        keepItems: parsedKeepItems.length > 0 ? parsedKeepItems : DEFAULT_STASH_CONFIG.keepItems,
      };

      const payloadMacros: MacroRule[] = macros.map((m) => ({
        ...m,
        name: m.name.trim(),
        steps: m.steps
          .map((s) => ({
            command: s.command.trim(),
            delayAfterMs: Math.max(250, Math.min(30000, Number(s.delayAfterMs) || 800)),
          }))
          .filter((s) => s.command.length > 0),
      }));

      const payloadDeathRecovery: DeathRecoveryConfig = {
        ...deathRecovery,
        backCommand: deathRecovery.backCommand.trim() || '/back',
      };

      const payloadPlayerActivity: PlayerActivityConfig = {
        ...playerActivity,
        watchedPlayers: parsedWatchedPlayers,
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
        scheduledCommands: payloadScheduledCommands,
        farming: payloadFarming,
        stash: payloadStash,
        macros: payloadMacros,
        deathRecovery: payloadDeathRecovery,
        playerActivity: payloadPlayerActivity,
        alwaysOn,
      });
      onBotUpdated(res.bot);
      setFeedback({
        type: 'ok',
        text: 'All bot settings (schedule, scheduled commands, farming, stash, macros, activity, Discord, AFK, and safety) saved.',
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

  const handleAddScheduledCommand = () => {
    if (scheduledCommands.length >= 25) return;
    const nextRule: ScheduledCommandRule = {
      id: crypto.randomUUID(),
      enabled: true,
      label: `Cmd #${scheduledCommands.length + 1}`,
      command: '/say Hello!',
      mode: 'daily',
      dailyTime: '12:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      timezone: getBrowserTimezone(),
      intervalMinutes: 60,
      runAt: null,
      offlinePolicy: 'skip',
      missedWindowMinutes: 30,
      lastRunAt: null,
      lastWindowKey: null,
    };
    setScheduledCommands([...scheduledCommands, nextRule]);
  };

  const handleUpdateScheduledCommand = (id: string, patch: Partial<ScheduledCommandRule>) => {
    setScheduledCommands(
      scheduledCommands.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  };

  const handleRemoveScheduledCommand = (id: string) => {
    setScheduledCommands(scheduledCommands.filter((r) => r.id !== id));
  };

  const handleTestScheduledCommandNow = async (ruleId: string) => {
    setFeedback(null);
    setTestingRuleId(ruleId);
    try {
      const res = await api.runScheduledCommandNow(config.id, ruleId);
      onBotUpdated(res.bot);
      setFeedback({ type: 'ok', text: 'Scheduled command executed immediately on bot.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save the rule first & ensure bot is online.',
      });
    } finally {
      setTestingRuleId(null);
    }
  };

  const handleAddMacro = () => {
    if (macros.length >= 20) return;
    const nextMacro: MacroRule = {
      id: crypto.randomUUID(),
      name: `Macro ${macros.length + 1}`,
      steps: [{ command: '/spawn', delayAfterMs: 1000 }],
      runOnDeath: false,
      showInConsoleBar: true,
    };
    setMacros([...macros, nextMacro]);
  };

  const handleUpdateMacro = (id: string, patch: Partial<MacroRule>) => {
    setMacros(macros.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  };

  const handleRemoveMacro = (id: string) => {
    setMacros(macros.filter((m) => m.id !== id));
  };

  const handleTestMacroNow = async (macroId: string) => {
    setFeedback(null);
    setTestingMacroId(macroId);
    try {
      const res = await api.runMacro(config.id, macroId);
      onBotUpdated(res.bot);
      setFeedback({ type: 'ok', text: 'Macro sequence started on bot.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Save the macro first & ensure bot is online.',
      });
    } finally {
      setTestingMacroId(null);
    }
  };

  const handleStashUtilityAction = async (action: 'scan_nearest_chest' | 'stash_now') => {
    setFeedback(null);
    setStashBusy(true);
    try {
      const res = await api.stashAction(config.id, action);
      onBotUpdated(res.bot);
      if (res.bot.config.stash) {
        setStash(structuredClone(res.bot.config.stash));
      }
      setFeedback({
        type: 'ok',
        text:
          action === 'scan_nearest_chest'
            ? 'Scanned & saved nearest chest coordinates!'
            : 'Chest stash cycle completed.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Stash action failed.',
      });
    } finally {
      setStashBusy(false);
    }
  };

  const tabs: Array<{ id: SettingsSubTab; label: string }> = [
    { id: 'schedule', label: 'Schedule & Timing' },
    { id: 'cmd-schedule', label: 'Scheduled Commands' },
    { id: 'automation', label: 'Join & Chat' },
    { id: 'triggers', label: 'Triggers & Guard' },
    { id: 'gear', label: 'Gear & Nav' },
    { id: 'farming-stash', label: 'Farming & Stash' },
    { id: 'macros-death', label: 'Macros & Death' },
    { id: 'activity', label: 'Player Activity' },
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

          {subTab === 'cmd-schedule' && (
            <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                <div>
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Scheduled Command Runner ({scheduledCommands.length}/25)
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Execute any Minecraft command or chat message automatically at a daily clock time, repeating interval, or specific one-time date &amp; time.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={scheduledCommands.length >= 25}
                  onClick={handleAddScheduledCommand}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Scheduled Command</span>
                </button>
              </div>

              {scheduledCommands.length === 0 ? (
                <div className="p-8 rounded-xl bg-[#0B0E11] border border-[#242B35] text-center space-y-2">
                  <p className="text-sm font-medium text-slate-200">No scheduled commands yet</p>
                  <p className="text-xs text-slate-500">
                    Click &quot;Add Scheduled Command&quot; to automate /daily, /claim, /bal, or timed server announcements.
                  </p>
                </div>
              ) : (
                <div className="space-y-4 text-xs">
                  {scheduledCommands.map((rule) => (
                    <div
                      key={rule.id}
                      className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1E242D]">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="inline-flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={rule.enabled}
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, { enabled: e.target.checked })
                              }
                              className="w-4 h-4 accent-emerald-500"
                            />
                            <span className="font-semibold text-slate-100">Active</span>
                          </label>
                          <input
                            type="text"
                            value={rule.label}
                            onChange={(e) =>
                              handleUpdateScheduledCommand(rule.id, { label: e.target.value })
                            }
                            placeholder="Rule label (e.g. Daily Vote Claim)"
                            className="px-2.5 py-1.5 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 font-medium w-48"
                          />
                          {rule.lastRunAt && (
                            <span className="text-[11px] font-mono tabular-nums text-slate-400">
                              Last run: {new Date(rule.lastRunAt).toLocaleString()}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={testingRuleId === rule.id || runtime.status !== 'online'}
                            onClick={() => void handleTestScheduledCommandNow(rule.id)}
                            title={
                              runtime.status === 'online'
                                ? 'Run saved rule immediately'
                                : 'Bot must be online to run'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181D24] hover:bg-emerald-950/50 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            <Play className="w-3 h-3" />
                            <span>{testingRuleId === rule.id ? 'Running...' : 'Run Now'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveScheduledCommand(rule.id)}
                            className="p-1.5 rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-400 hover:text-rose-300 cursor-pointer"
                            title="Delete rule"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                        <label className="md:col-span-6 space-y-1">
                          <span className="text-slate-400">Command or Chat Message</span>
                          <input
                            type="text"
                            value={rule.command}
                            onChange={(e) =>
                              handleUpdateScheduledCommand(rule.id, { command: e.target.value })
                            }
                            placeholder="/claim or /say Server backup starting!"
                            className="w-full px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          />
                        </label>

                        <label className="md:col-span-3 space-y-1">
                          <span className="text-slate-400">Timing Mode</span>
                          <select
                            value={rule.mode}
                            onChange={(e) =>
                              handleUpdateScheduledCommand(rule.id, {
                                mode: e.target.value as ScheduledCommandRule['mode'],
                              })
                            }
                            className="w-full px-3 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          >
                            <option value="daily">Daily Clock Time</option>
                            <option value="interval">Repeating Interval</option>
                            <option value="once">One-Time Date &amp; Time</option>
                          </select>
                        </label>

                        <label className="md:col-span-3 space-y-1">
                          <span className="text-slate-400">If Bot Is Offline</span>
                          <select
                            value={rule.offlinePolicy}
                            onChange={(e) =>
                              handleUpdateScheduledCommand(rule.id, {
                                offlinePolicy: e.target.value as ScheduledCommandRule['offlinePolicy'],
                              })
                            }
                            className="w-full px-3 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                          >
                            <option value="skip">Skip if offline</option>
                            <option value="run_on_join_if_missed">Run on join if missed</option>
                          </select>
                        </label>
                      </div>

                      {rule.mode === 'daily' && (
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                          <label className="md:col-span-3 space-y-1">
                            <span className="text-slate-400">Run At (HH:MM)</span>
                            <input
                              type="time"
                              value={rule.dailyTime}
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, { dailyTime: e.target.value })
                              }
                              className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                            />
                          </label>

                          <label className="md:col-span-4 space-y-1">
                            <span className="text-slate-400">Timezone</span>
                            <select
                              value={
                                timezoneOptions.includes(rule.timezone)
                                  ? rule.timezone
                                  : timezoneOptions[0]
                              }
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, { timezone: e.target.value })
                              }
                              className="w-full px-3 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                            >
                              {timezoneOptions.map((tz) => (
                                <option key={tz} value={tz}>
                                  {tz}
                                </option>
                              ))}
                            </select>
                          </label>

                          <div className="md:col-span-5 space-y-1">
                            <span className="text-slate-400 block">Days of Week</span>
                            <div className="flex flex-wrap gap-1.5">
                              {DAY_LABELS.map((day) => {
                                const active = rule.daysOfWeek.includes(day.id);
                                return (
                                  <button
                                    key={day.id}
                                    type="button"
                                    onClick={() => {
                                      const nextDays = active
                                        ? rule.daysOfWeek.length > 1
                                          ? rule.daysOfWeek.filter((d) => d !== day.id)
                                          : rule.daysOfWeek
                                        : [...rule.daysOfWeek, day.id].sort((a, b) => a - b);
                                      handleUpdateScheduledCommand(rule.id, {
                                        daysOfWeek: nextDays,
                                      });
                                    }}
                                    className={`px-2 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                                      active
                                        ? 'bg-emerald-950/50 border-emerald-500/50 text-emerald-300'
                                        : 'bg-[#12161B] border-[#242B35] text-slate-400'
                                    }`}
                                  >
                                    {day.label}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )}

                      {rule.mode === 'interval' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="text-slate-400">Repeat Every (minutes, 1–10080)</span>
                            <input
                              type="number"
                              min={1}
                              max={10080}
                              value={rule.intervalMinutes}
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, {
                                  intervalMinutes: Math.max(1, Number(e.target.value) || 60),
                                })
                              }
                              className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                            />
                          </label>
                        </div>
                      )}

                      {rule.mode === 'once' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <label className="space-y-1">
                            <span className="text-slate-400">Execute Date &amp; Time</span>
                            <input
                              type="datetime-local"
                              value={toDateTimeLocalValue(rule.runAt)}
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, {
                                  runAt: fromDateTimeLocalValue(e.target.value),
                                })
                              }
                              className="w-full px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                            />
                          </label>
                        </div>
                      )}

                      {rule.offlinePolicy === 'run_on_join_if_missed' && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                          <label className="space-y-1">
                            <span className="text-slate-400">
                              Missed Catch-Up Window (minutes, 5–1440)
                            </span>
                            <input
                              type="number"
                              min={5}
                              max={1440}
                              value={rule.missedWindowMinutes}
                              onChange={(e) =>
                                handleUpdateScheduledCommand(rule.id, {
                                  missedWindowMinutes: Math.max(
                                    5,
                                    Math.min(1440, Number(e.target.value) || 30)
                                  ),
                                })
                              }
                              className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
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

          {subTab === 'farming-stash' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Fish className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Auto-Fish &amp; Mob Grinder / Attack Aura (Java)
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Automate AFK fishing rods and melee XP/mob farm swinging with configurable target filters.
                  </p>
                </div>

                {config.edition !== 'java' && (
                  <div className="p-3 rounded-lg bg-[#0B0E11] border border-[#242B35] flex items-start gap-2 text-xs text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Auto-Fish, Mob Grinder, and Chest Stash rely on Java Edition world/container packets.
                    </span>
                  </div>
                )}

                <div
                  className={`grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs ${
                    config.edition !== 'java' ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  {/* Auto-Fish */}
                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Fish className="w-4 h-4 text-sky-400" />
                        <span className="text-sm font-semibold text-slate-100">Auto-Fish Loop</span>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={farming.autoFish.enabled}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              autoFish: { ...farming.autoFish, enabled: e.target.checked },
                            })
                          }
                          className="w-4 h-4 accent-emerald-500"
                        />
                        <span className="text-slate-200">Enabled</span>
                      </label>
                    </div>

                    <div className="space-y-3">
                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-300">Auto-Equip Fishing Rod from Backpack</span>
                        <input
                          type="checkbox"
                          checked={farming.autoFish.autoEquipRod}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              autoFish: { ...farming.autoFish, autoEquipRod: e.target.checked },
                            })
                          }
                          className="w-4 h-4 accent-emerald-500"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 cursor-pointer">
                        <span className="text-slate-300">Pause Fishing When Inventory Full</span>
                        <input
                          type="checkbox"
                          checked={farming.autoFish.stopWhenInventoryFull}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              autoFish: {
                                ...farming.autoFish,
                                stopWhenInventoryFull: e.target.checked,
                              },
                            })
                          }
                          className="w-4 h-4 accent-emerald-500"
                        />
                      </label>

                      <label className="block space-y-1">
                        <span className="text-slate-400">Reel Timeout (seconds, 10–120)</span>
                        <input
                          type="number"
                          min={10}
                          max={120}
                          value={farming.autoFish.reelTimeoutSec}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              autoFish: {
                                ...farming.autoFish,
                                reelTimeoutSec: Math.max(10, Math.min(120, Number(e.target.value) || 40)),
                              },
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                    </div>
                  </div>

                  {/* Mob Grinder */}
                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Swords className="w-4 h-4 text-rose-400" />
                        <span className="text-sm font-semibold text-slate-100">
                          Mob Grinder / Attack Aura
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={farming.mobGrinder.enabled}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              mobGrinder: { ...farming.mobGrinder, enabled: e.target.checked },
                            })
                          }
                          className="w-4 h-4 accent-emerald-500"
                        />
                        <span className="text-slate-200">Enabled</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-slate-400">Target Filter</span>
                        <select
                          value={farming.mobGrinder.targetMode}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              mobGrinder: {
                                ...farming.mobGrinder,
                                targetMode: e.target.value as FarmingConfig['mobGrinder']['targetMode'],
                              },
                            })
                          }
                          className="w-full px-2.5 py-2 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        >
                          <option value="hostile">Hostile Mobs</option>
                          <option value="all_mobs">All Mobs</option>
                          <option value="whitelist">Whitelist Only</option>
                        </select>
                      </label>

                      <label className="space-y-1">
                        <span className="text-slate-400">Reach (2–10m)</span>
                        <input
                          type="number"
                          min={2}
                          max={10}
                          step={0.5}
                          value={farming.mobGrinder.radiusBlocks}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              mobGrinder: {
                                ...farming.mobGrinder,
                                radiusBlocks: Math.max(2, Math.min(10, Number(e.target.value) || 4.5)),
                              },
                            })
                          }
                          className="w-full px-2.5 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>

                      <label className="space-y-1">
                        <span className="text-slate-400">Interval (ms)</span>
                        <input
                          type="number"
                          min={350}
                          max={5000}
                          step={50}
                          value={farming.mobGrinder.attackIntervalMs}
                          onChange={(e) =>
                            setFarming({
                              ...farming,
                              mobGrinder: {
                                ...farming.mobGrinder,
                                attackIntervalMs: Math.max(
                                  350,
                                  Math.min(5000, Number(e.target.value) || 950)
                                ),
                              },
                            })
                          }
                          className="w-full px-2.5 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                    </div>

                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-300">Auto-Equip Best Sword / Axe</span>
                      <input
                        type="checkbox"
                        checked={farming.mobGrinder.useSwordSlot}
                        onChange={(e) =>
                          setFarming({
                            ...farming,
                            mobGrinder: { ...farming.mobGrinder, useSwordSlot: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                    </label>

                    {farming.mobGrinder.targetMode === 'whitelist' && (
                      <label className="block space-y-1">
                        <span className="text-slate-400">
                          Mob Whitelist IDs (comma separated)
                        </span>
                        <input
                          type="text"
                          value={grindWhitelistInput}
                          onChange={(e) => setGrindWhitelistInput(e.target.value)}
                          placeholder="zombie, skeleton, spider, enderman"
                          className="w-full px-3 py-2 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                    )}
                  </div>
                </div>
              </section>

              {/* Auto-Chest Deposit / Stash */}
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <Archive className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">
                        Auto-Chest Deposit / Stash (Java)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Walks to a designated chest when backpack slots run low, deposits loot while keeping essential tools &amp; food, and returns to Home Anchor.
                    </p>
                  </div>

                  <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={stash.enabled}
                      onChange={(e) => setStash({ ...stash, enabled: e.target.checked })}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>Enable Auto-Stash</span>
                  </label>
                </div>

                <div
                  className={`space-y-4 text-xs ${
                    config.edition !== 'java' ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <div className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-medium text-slate-100">Stash Chest Coordinates</div>
                        <div className="font-mono tabular-nums text-slate-400 mt-0.5">
                          {stash.chestPos
                            ? `X=${stash.chestPos.x}, Y=${stash.chestPos.y}, Z=${stash.chestPos.z}`
                            : 'Not set yet'}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={stashBusy || runtime.status !== 'online'}
                          onClick={() => void handleStashUtilityAction('scan_nearest_chest')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-sky-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                          <span>Scan Nearby Chest</span>
                        </button>
                        <button
                          type="button"
                          disabled={stashBusy || runtime.status !== 'online' || !stash.chestPos}
                          onClick={() => void handleStashUtilityAction('stash_now')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181D24] hover:bg-emerald-950/50 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>Stash Now</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      <label className="space-y-1">
                        <span className="text-slate-400">Chest X</span>
                        <input
                          type="number"
                          value={stash.chestPos?.x ?? ''}
                          placeholder="0"
                          onChange={(e) => {
                            const val = e.target.value;
                            if (!val) {
                              setStash({ ...stash, chestPos: null });
                              return;
                            }
                            setStash({
                              ...stash,
                              chestPos: {
                                x: Number(val),
                                y: stash.chestPos?.y ?? 64,
                                z: stash.chestPos?.z ?? 0,
                              },
                            });
                          }}
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Chest Y</span>
                        <input
                          type="number"
                          value={stash.chestPos?.y ?? ''}
                          placeholder="64"
                          onChange={(e) =>
                            setStash({
                              ...stash,
                              chestPos: {
                                x: stash.chestPos?.x ?? 0,
                                y: Number(e.target.value),
                                z: stash.chestPos?.z ?? 0,
                              },
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-slate-400">Chest Z</span>
                        <input
                          type="number"
                          value={stash.chestPos?.z ?? ''}
                          placeholder="0"
                          onChange={(e) =>
                            setStash({
                              ...stash,
                              chestPos: {
                                x: stash.chestPos?.x ?? 0,
                                y: stash.chestPos?.y ?? 64,
                                z: Number(e.target.value),
                              },
                            })
                          }
                          className="w-full px-3 py-2 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                    <label className="space-y-1">
                      <span className="text-slate-400">
                        Trigger Stash When Free Slots &le; (1–30)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        value={stash.minFreeSlotsTrigger}
                        onChange={(e) =>
                          setStash({
                            ...stash,
                            minFreeSlotsTrigger: Math.max(1, Math.min(30, Number(e.target.value) || 3)),
                          })
                        }
                        className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                      />
                    </label>

                    <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                      <span className="text-slate-200">Return to Home Anchor After Stashing</span>
                      <input
                        type="checkbox"
                        checked={stash.returnToAnchorAfter}
                        onChange={(e) =>
                          setStash({ ...stash, returnToAnchorAfter: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                    </label>
                  </div>

                  <label className="block space-y-1.5">
                    <span className="text-slate-300 font-medium">
                      Protected Keep Items (never deposited, comma separated)
                    </span>
                    <textarea
                      rows={2}
                      value={stashKeepItemsInput}
                      onChange={(e) => setStashKeepItemsInput(e.target.value)}
                      placeholder="fishing_rod, diamond_sword, cooked_beef, golden_apple, totem_of_undying"
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>
                </div>
              </section>
            </>
          )}

          {subTab === 'macros-death' && (
            <>
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                  <div>
                    <div className="flex items-center gap-2">
                      <Zap className="w-4 h-4 text-emerald-400" />
                      <h2 className="text-base font-semibold text-slate-50">
                        Command Macros ({macros.length}/20)
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Bundle ordered commands with step delays. Pin macros to the Live Console quick bar or auto-run them after death/respawn.
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={macros.length >= 20}
                    onClick={handleAddMacro}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Macro</span>
                  </button>
                </div>

                {macros.length === 0 ? (
                  <div className="p-8 rounded-xl bg-[#0B0E11] border border-[#242B35] text-center space-y-2">
                    <p className="text-sm font-medium text-slate-200">No command macros saved</p>
                    <p className="text-xs text-slate-500">
                      Create one-click multi-step sequences such as switching servers, teleporting to farms, or re-gearing.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4 text-xs">
                    {macros.map((macro) => (
                      <div
                        key={macro.id}
                        className="p-4 rounded-xl bg-[#0B0E11] border border-[#242B35] space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1E242D]">
                          <input
                            type="text"
                            value={macro.name}
                            onChange={(e) => handleUpdateMacro(macro.id, { name: e.target.value })}
                            placeholder="Macro Name"
                            className="px-3 py-1.5 bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100 font-semibold w-52"
                          />

                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={macro.showInConsoleBar}
                                onChange={(e) =>
                                  handleUpdateMacro(macro.id, {
                                    showInConsoleBar: e.target.checked,
                                  })
                                }
                                className="accent-emerald-500"
                              />
                              <span className="text-slate-300">Show in Console</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={macro.runOnDeath}
                                onChange={(e) =>
                                  handleUpdateMacro(macro.id, { runOnDeath: e.target.checked })
                                }
                                className="accent-emerald-500"
                              />
                              <span className="text-slate-300">Run on Death</span>
                            </label>
                            <button
                              type="button"
                              disabled={testingMacroId === macro.id || runtime.status !== 'online'}
                              onClick={() => void handleTestMacroNow(macro.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#181D24] hover:bg-emerald-950/50 border border-[#242B35] text-emerald-300 disabled:opacity-40 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>{testingMacroId === macro.id ? 'Running...' : 'Test'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveMacro(macro.id)}
                              className="p-1.5 rounded-lg bg-[#181D24] hover:bg-rose-950/60 border border-[#242B35] text-slate-400 hover:text-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2">
                          {macro.steps.map((step, sIdx) => (
                            <div key={sIdx} className="flex items-center gap-2">
                              <span className="font-mono text-slate-500 w-5">#{sIdx + 1}</span>
                              <input
                                type="text"
                                value={step.command}
                                onChange={(e) =>
                                  handleUpdateMacro(macro.id, {
                                    steps: macro.steps.map((s, i) =>
                                      i === sIdx ? { ...s, command: e.target.value } : s
                                    ),
                                  })
                                }
                                placeholder="/command or chat message"
                                className="flex-1 px-2.5 py-1.5 font-mono bg-[#12161B] border border-[#242B35] rounded-lg text-slate-100"
                              />
                              <input
                                type="number"
                                min={250}
                                max={30000}
                                step={100}
                                value={step.delayAfterMs}
                                onChange={(e) =>
                                  handleUpdateMacro(macro.id, {
                                    steps: macro.steps.map((s, i) =>
                                      i === sIdx
                                        ? { ...s, delayAfterMs: Number(e.target.value) }
                                        : s
                                    ),
                                  })
                                }
                                className="w-20 px-2 py-1.5 font-mono tabular-nums bg-[#12161B] border border-[#242B35] rounded-lg text-slate-200"
                              />
                              <span className="text-[10px] text-slate-500">ms</span>
                              <button
                                type="button"
                                disabled={macro.steps.length <= 1}
                                onClick={() =>
                                  handleUpdateMacro(macro.id, {
                                    steps: macro.steps.filter((_, i) => i !== sIdx),
                                  })
                                }
                                className="p-1 text-slate-500 hover:text-rose-300 disabled:opacity-30 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}

                          {macro.steps.length < 12 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleUpdateMacro(macro.id, {
                                  steps: [...macro.steps, { command: '', delayAfterMs: 1000 }],
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#12161B] hover:bg-[#181D24] border border-[#242B35] text-slate-300 cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                              <span>Add Step</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* Death Location Recovery */}
              <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
                <div className="pb-4 border-b border-[#242B35]">
                  <div className="flex items-center gap-2">
                    <Skull className="w-4 h-4 text-rose-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Death-Location Waypoint &amp; Post-Death Recovery
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Records exact X/Y/Z and dimension whenever the bot dies, optionally fires Discord alerts, runs /back, or pathfinds back (Java).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Auto-Record Death Coordinates</span>
                    <input
                      type="checkbox"
                      checked={deathRecovery.autoRecordDeath}
                      onChange={(e) =>
                        setDeathRecovery({ ...deathRecovery, autoRecordDeath: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Send Discord Alert on Death</span>
                    <input
                      type="checkbox"
                      checked={deathRecovery.notifyDiscord}
                      onChange={(e) =>
                        setDeathRecovery({ ...deathRecovery, notifyDiscord: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Auto-Run /back Command on Respawn</span>
                    <input
                      type="checkbox"
                      checked={deathRecovery.autoRunBackCommand}
                      onChange={(e) =>
                        setDeathRecovery({
                          ...deathRecovery,
                          autoRunBackCommand: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Auto Walk-Back to Death Coords (Java)</span>
                    <input
                      type="checkbox"
                      checked={deathRecovery.autoWalkBack}
                      onChange={(e) =>
                        setDeathRecovery({ ...deathRecovery, autoWalkBack: e.target.checked })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <label className="space-y-1">
                    <span className="text-slate-400">Respawn Back Command</span>
                    <input
                      type="text"
                      value={deathRecovery.backCommand}
                      onChange={(e) =>
                        setDeathRecovery({ ...deathRecovery, backCommand: e.target.value })
                      }
                      placeholder="/back"
                      className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-slate-400">Post-Respawn Recovery Delay (ms)</span>
                    <input
                      type="number"
                      min={500}
                      max={30000}
                      step={250}
                      value={deathRecovery.deathDelayMs}
                      onChange={(e) =>
                        setDeathRecovery({
                          ...deathRecovery,
                          deathDelayMs: Math.max(
                            500,
                            Math.min(30000, Number(e.target.value) || 2500)
                          ),
                        })
                      }
                      className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                    />
                  </label>
                </div>
              </section>
            </>
          )}

          {subTab === 'activity' && (
            <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#242B35]">
                <div>
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-emerald-400" />
                    <h2 className="text-base font-semibold text-slate-50">
                      Player Join/Leave Tracker &amp; Watchlist
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Tracks server join/leave history, session durations, and alerts Discord when watched players or admins log in.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={playerActivity.enabled}
                    onChange={(e) =>
                      setPlayerActivity({ ...playerActivity, enabled: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Enable Tracker</span>
                </label>
              </div>

              <div className={`space-y-4 text-xs ${!playerActivity.enabled ? 'opacity-50 pointer-events-none' : ''}`}>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Log Player Joins &amp; Leaves in Console</span>
                    <input
                      type="checkbox"
                      checked={playerActivity.logJoinsInConsole}
                      onChange={(e) =>
                        setPlayerActivity({
                          ...playerActivity,
                          logJoinsInConsole: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  <label className="p-3.5 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer">
                    <span className="text-slate-200">Discord Alert When Watched Player Joins</span>
                    <input
                      type="checkbox"
                      checked={playerActivity.notifyDiscordOnWatch}
                      onChange={(e) =>
                        setPlayerActivity({
                          ...playerActivity,
                          notifyDiscordOnWatch: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-slate-300 font-medium">
                    Watched Player Usernames (comma or newline separated, max 50)
                  </span>
                  <textarea
                    rows={3}
                    value={watchedPlayersInput}
                    onChange={(e) => setWatchedPlayersInput(e.target.value)}
                    placeholder="AdminName, Friend123, ModeratorX"
                    className="w-full px-3 py-2 font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600"
                  />
                </label>
              </div>
            </section>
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
                      ['onDeath', 'Bot Died In-Game'],
                      ['onWatchedPlayer', 'Watched Player Joined'],
                    ] as const
                  ).map(([key, label]) => (
                    <label
                      key={key}
                      className="p-3 rounded-xl bg-[#0B0E11] border border-[#242B35] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-slate-200">{label}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(alerts[key])}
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
