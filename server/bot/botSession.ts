import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { store } from '../storage/store.ts';
import { AfkController } from './afkController.ts';
import {
  detectMentionOrWhisper,
  detectTpaRequester,
  evaluateChatTrigger,
  isSelfChatMessage,
} from './chatTriggerHelper.ts';
import { notifyBotDiscord } from './discordAlerts.ts';
import { BEDROCK_SUPPORTED_AFK, BedrockBotEngine } from './engines/bedrockEngine.ts';
import { JAVA_SUPPORTED_AFK, JavaBotEngine } from './engines/javaEngine.ts';
import type { BotEngineAdapter } from './engines/types.ts';
import {
  buildAuthCommand,
  detectServerAuthSignal,
  maskAuthCommand,
} from './inGameAuthHelper.ts';
import { evaluateSchedule, evaluateScheduledCommand } from './scheduleHelper.ts';
import {
  DEFAULT_ALERT_CONFIG,
  DEFAULT_AUTOMATION_CONFIG,
  DEFAULT_CHAT_AUTOMATION_CONFIG,
  DEFAULT_DEATH_RECOVERY_CONFIG,
  DEFAULT_FARMING_CONFIG,
  DEFAULT_GEAR_NAV_CONFIG,
  DEFAULT_IN_GAME_AUTH_CONFIG,
  DEFAULT_PLAYER_ACTIVITY_CONFIG,
  DEFAULT_PROXIMITY_GUARD_CONFIG,
  DEFAULT_SAFETY_CONFIG,
  DEFAULT_STASH_CONFIG,
  type BotConfig,
  type BotRuntimeState,
  type BotStatus,
  type BotView,
  type ConsoleLogEntry,
  type DeathRecord,
  type FarmingRuntimeStatus,
  type InGameAuthCommandFormat,
  type InGameAuthPhase,
  type InGameAuthPrompt,
  type InventorySnapshot,
  type LogLevel,
  type MacroStep,
  type MsAuthPrompt,
  type NavigationState,
  type OnlinePlayerEntry,
  type PlayerActivityEvent,
  type RadarSnapshot,
} from '../../src/shared/types.ts';

interface SessionHooks {
  onStateChange: (view: BotView) => void;
  onTelemetryUpdate: (payload: {
    botId: string;
    playerPosition: { x: number; y: number; z: number } | null;
    health: number | null;
    food: number | null;
    radar: RadarSnapshot | null;
    inventory: InventorySnapshot | null;
    navigation: NavigationState;
    onlinePlayers?: OnlinePlayerEntry[];
    lastDeath?: DeathRecord | null;
    farmingActive?: FarmingRuntimeStatus;
  }) => void;
  onLog: (entry: ConsoleLogEntry) => void;
  onLogsCleared: (botId: string) => void;
  onPersistUptime: (botId: string, totalUptimeSeconds: number, lastActiveAt: string | null) => void;
  onPersistConfig: (config: BotConfig) => void;
}

export class BotSession {
  private config: BotConfig;
  private readonly hooks: SessionHooks;
  private adapter: BotEngineAdapter | null = null;
  private afkController: AfkController;
  private status: BotStatus = 'offline';
  private statusDetail: string | null = null;

  private sessionStartedAtMs: number | null = null;
  private lastUptimeFlushedAtMs: number | null = null;

  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private stableConnectionTimer: ReturnType<typeof setTimeout> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private joinDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private leaveDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private autoLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  private rejoinTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleInterval: ReturnType<typeof setInterval> | null = null;
  private uptimeSyncInterval: ReturnType<typeof setInterval> | null = null;
  private telemetryInterval: ReturnType<typeof setInterval> | null = null;
  private joinGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private inGameAuthTimer: ReturnType<typeof setTimeout> | null = null;
  private joinCommandTimers: ReturnType<typeof setTimeout>[] = [];
  private autoChatTimer: ReturnType<typeof setTimeout> | null = null;

  private autoLeaveAtMs: number | null = null;
  private nextActionAtMs: number | null = null;

  private inGameAuthPhase: InGameAuthPhase = 'idle';
  private inGameAuthPrompt: InGameAuthPrompt | null = null;
  private inGameAuthAttempts = 0;
  private lastInGameAuthSentAtMs = 0;
  private wrongPasswordBlocked = false;
  private postAuthExecutedThisSession = false;
  private autoEatInFlight = false;
  private lastAutoEatAttemptMs = 0;
  private lastGearCheckMs = 0;
  private gearOpInFlight = false;
  private lastProximityTriggerMs = 0;
  private lastReturnHomeMs = 0;
  private lastTpaAtMs = 0;
  private triggerCooldowns = new Map<string, number>();

  private manualStop = false;
  private deleted = false;
  private startedByScheduleKey: string | null = null;
  private wasInScheduleWindow = false;
  private triggeredScheduleKeys = new Set<string>();
  private completedOnceStopKeys = new Set<string>();
  private suppressedScheduleKey: string | null = null;

  private lastError: string | null = null;
  private lastDisconnectReason: string | null = null;
  private lastActivityAt: string | null;
  private playerPosition: { x: number; y: number; z: number } | null = null;
  private health: number | null = null;
  private food: number | null = null;
  private msAuthPrompt: MsAuthPrompt | null = null;
  private latestRadar: RadarSnapshot | null = null;
  private latestInventory: InventorySnapshot | null = null;
  private latestNavigation: NavigationState = { mode: 'idle', targetLabel: null };
  private logs: ConsoleLogEntry[] = [];

  private scheduledCmdInterval: ReturnType<typeof setInterval> | null = null;
  private macroTimers: ReturnType<typeof setTimeout>[] = [];
  private onlinePlayersMap = new Map<string, { playerName: string; joinedAt: string }>();
  private playerActivity: PlayerActivityEvent[] = [];
  private lastDeath: DeathRecord | null = null;
  private pendingDeathRecovery = false;
  private worldTaskActive: 'idle' | 'fish' | 'grind' | 'stash' | 'death_recovery' = 'idle';
  private lastGrindAttackMs = 0;
  private lastStashAttemptMs = 0;
  private seedPlayersTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(config: BotConfig, hooks: SessionHooks) {
    this.config = config;
    this.hooks = hooks;
    this.lastActivityAt = config.lastActiveAt;
    this.playerActivity = store.getPlayerActivity(config.id);
    this.lastDeath = store.getLastDeath(config.id);
    this.afkController = new AfkController(
      config.afk,
      () => this.adapter,
      (level, message) => this.appendLog(level, message)
    );
    this.syncScheduleWatcher();
    this.syncScheduledCommandWatcher();
  }

  public getConfig(): BotConfig {
    return this.config;
  }

  public getStatus(): BotStatus {
    return this.status;
  }

  public markDeleted(): void {
    this.deleted = true;
    this.stopScheduleWatcher();
    this.stopScheduledCommandWatcher();
    this.performImmediateStop('Bot deleted');
  }

  public updateConfig(next: BotConfig): void {
    const scheduleChanged =
      JSON.stringify(this.config.schedule) !== JSON.stringify(next.schedule);
    const scheduledCommandsChanged =
      JSON.stringify(this.config.scheduledCommands) !== JSON.stringify(next.scheduledCommands);
    const autoCycleChanged =
      JSON.stringify(this.config.autoCycle) !== JSON.stringify(next.autoCycle);
    const automationChanged =
      JSON.stringify(this.config.automation) !== JSON.stringify(next.automation);

    this.config = next;
    this.afkController.updateConfig(next.afk);

    if (this.status === 'online' && next.afk.enabled && !this.afkController.isRunning()) {
      this.afkController.start();
    }

    if (scheduleChanged) {
      this.suppressedScheduleKey = null;
      this.wasInScheduleWindow = false;
      this.triggeredScheduleKeys.clear();
      this.completedOnceStopKeys.clear();
      this.syncScheduleWatcher();
    }

    if (scheduledCommandsChanged) {
      this.syncScheduledCommandWatcher();
    }

    if (autoCycleChanged && this.status === 'online') {
      this.scheduleAutoLeaveIfEnabled();
    }

    if (automationChanged && this.status === 'online') {
      this.scheduleAutoChatLoop();
    }

    this.emitState();
  }

  public getView(): BotView {
    const liveUptime =
      this.sessionStartedAtMs !== null && this.status === 'online'
        ? Math.max(0, Math.floor((Date.now() - this.sessionStartedAtMs) / 1000))
        : 0;

    const unflushedDelta =
      this.lastUptimeFlushedAtMs !== null && this.status === 'online'
        ? Math.max(0, Math.floor((Date.now() - this.lastUptimeFlushedAtMs) / 1000))
        : 0;

    const runtime: BotRuntimeState = {
      botId: this.config.id,
      status: this.status,
      statusDetail: this.statusDetail,
      connectedAt:
        this.sessionStartedAtMs !== null
          ? new Date(this.sessionStartedAtMs).toISOString()
          : null,
      uptimeSeconds: liveUptime,
      totalUptimeSeconds: this.config.totalUptimeSeconds + unflushedDelta,
      reconnectAttempts: this.reconnectAttempts,
      lastError: this.lastError,
      lastDisconnectReason: this.lastDisconnectReason,
      lastActivityAt: this.lastActivityAt,
      playerPosition: this.playerPosition,
      health: this.health,
      food: this.food,
      msAuthPrompt: this.msAuthPrompt,
      msAuthCached:
        this.config.authMode === 'microsoft' && store.hasBotAuthCache(this.config.profilesKey),
      inGameAuthPhase: this.inGameAuthPhase,
      inGameAuthPrompt: this.inGameAuthPrompt,
      supportedAfkFeatures:
        this.config.edition === 'java' ? JAVA_SUPPORTED_AFK : BEDROCK_SUPPORTED_AFK,
      autoLeaveAt: this.autoLeaveAtMs !== null ? new Date(this.autoLeaveAtMs).toISOString() : null,
      nextActionAt:
        this.nextActionAtMs !== null ? new Date(this.nextActionAtMs).toISOString() : null,
      radar: this.latestRadar,
      inventory: this.latestInventory,
      navigation: this.latestNavigation,
      onlinePlayers: Array.from(this.onlinePlayersMap.values()),
      playerActivity: this.playerActivity,
      lastDeath: this.lastDeath,
      farmingActive: {
        fishing: this.worldTaskActive === 'fish' || Boolean(this.config.farming?.autoFish?.enabled && this.status === 'online'),
        grinding: Boolean(this.config.farming?.mobGrinder?.enabled && this.status === 'online'),
        stashing: this.worldTaskActive === 'stash',
      },
    };

    return {
      config: this.config,
      runtime,
    };
  }

  public getLogs(): ConsoleLogEntry[] {
    return this.logs;
  }

  public clearLogs(): void {
    this.logs = [];
    this.hooks.onLogsCleared(this.config.id);
  }

  public start(options: { fromScheduleKey?: string } = {}): void {
    if (
      this.deleted ||
      this.status === 'online' ||
      this.status === 'connecting' ||
      this.status === 'authenticating' ||
      (this.status === 'waiting' && this.joinDelayTimer !== null)
    ) {
      return;
    }

    this.clearCycleAndDelayTimers();
    this.clearReconnectTimer();
    this.clearRestartTimer();

    this.manualStop = false;
    if (!options.fromScheduleKey) {
      this.suppressedScheduleKey = null;
    } else {
      this.startedByScheduleKey = options.fromScheduleKey;
    }

    this.lastError = null;
    this.lastDisconnectReason = null;
    this.msAuthPrompt = null;

    const joinDelayMs = Math.max(0, this.config.autoCycle?.joinDelayMs ?? 0);
    if (joinDelayMs > 0) {
      const targetMs = Date.now() + joinDelayMs;
      this.status = 'waiting';
      this.statusDetail = `Join delay (${Math.round(joinDelayMs / 1000)}s)`;
      this.nextActionAtMs = targetMs;
      this.appendLog(
        'system',
        `Waiting ${(joinDelayMs / 1000).toFixed(1)}s auto-join delay before connecting...`
      );
      this.emitState();

      this.joinDelayTimer = setTimeout(() => {
        this.joinDelayTimer = null;
        this.nextActionAtMs = null;
        this.statusDetail = null;
        if (!this.manualStop && !this.deleted) {
          this.launchEngine();
        }
      }, joinDelayMs);
      return;
    }

    this.launchEngine();
  }

  public stop(reason = 'Stopped by user', immediate = false): void {
    this.manualStop = true;
    this.startedByScheduleKey = null;

    const evalRes = evaluateSchedule(this.config.schedule);
    if (evalRes.shouldStart && evalRes.windowKey) {
      this.suppressedScheduleKey = evalRes.windowKey;
    }

    if (this.leaveDelayTimer !== null) {
      immediate = true;
    }

    const leaveDelayMs = Math.max(0, this.config.autoCycle?.leaveDelayMs ?? 0);
    const shouldDelayLeave =
      !immediate &&
      !this.deleted &&
      leaveDelayMs > 0 &&
      (this.status === 'online' || this.status === 'connecting');

    if (shouldDelayLeave) {
      this.clearAutoLeaveTimer();
      this.clearRejoinTimer();
      this.clearReconnectTimer();
      this.afkController.stop();

      const targetMs = Date.now() + leaveDelayMs;
      this.status = 'waiting';
      this.statusDetail = `Leave delay (${Math.round(leaveDelayMs / 1000)}s)`;
      this.nextActionAtMs = targetMs;
      this.appendLog(
        'system',
        `Waiting ${(leaveDelayMs / 1000).toFixed(1)}s leave delay before disconnecting...`
      );
      this.emitState();

      this.leaveDelayTimer = setTimeout(() => {
        this.leaveDelayTimer = null;
        this.performImmediateStop(reason);
      }, leaveDelayMs);
      return;
    }

    this.performImmediateStop(reason);
  }

  private performImmediateStop(reason: string): void {
    this.clearCycleAndDelayTimers();
    this.clearReconnectTimer();
    this.clearRestartTimer();
    this.stopUptimeSync();
    this.stopTelemetrySampler();
    this.flushLiveUptime(true);
    this.afkController.stop();

    if (this.adapter) {
      try {
        this.adapter.disconnect(reason);
      } catch (err) {
        this.appendLog(
          'warn',
          `Error during disconnect cleanup: ${err instanceof Error ? err.message : String(err)}`
        );
      }
      this.adapter = null;
    }

    this.sessionStartedAtMs = null;
    this.lastUptimeFlushedAtMs = null;
    this.reconnectAttempts = 0;
    this.clearStableConnectionTimer();
    this.playerPosition = null;
    this.health = null;
    this.food = null;
    this.msAuthPrompt = null;
    this.latestRadar = null;
    this.latestInventory = null;
    this.latestNavigation = { mode: 'idle', targetLabel: null };
    this.onlinePlayersMap.clear();
    this.worldTaskActive = 'idle';
    this.pendingDeathRecovery = false;
    this.resetInGameAuthRuntime();
    this.statusDetail = null;
    this.nextActionAtMs = null;
    this.autoLeaveAtMs = null;
    this.status = 'offline';
    if (!this.deleted) {
      this.appendLog('system', reason);
      this.emitState();
    }
  }

  public restart(): void {
    if (this.deleted) return;
    this.appendLog('system', 'Restarting bot session...');
    this.manualStop = true;
    this.performImmediateStop('Restart requested by user');
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (!this.deleted) {
        this.start();
      }
    }, 350);
  }

  public sendChat(message: string): void {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned before sending Minecraft chat.');
    }
    this.adapter.sendChat(message);
    const masked = /^\/(?:login|l|register|reg)\s+/i.test(message.trim())
      ? maskAuthCommand(message)
      : message;
    this.appendLog('chat', `[You -> Server] ${masked}`, this.config.username);
  }

  public submitInGameAuth(
    action: 'login' | 'register',
    password: string,
    formatOverride?: InGameAuthCommandFormat
  ): void {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to send in-game login or register.');
    }
    const authCfg = this.config.inGameAuth ?? DEFAULT_IN_GAME_AUTH_CONFIG;
    this.clearInGameAuthTimers();
    this.wrongPasswordBlocked = false;
    const cmd = buildAuthCommand(action, password, formatOverride ?? authCfg.commandFormat);
    this.adapter.sendChat(cmd);
    this.lastInGameAuthSentAtMs = Date.now();
    this.inGameAuthPhase = 'authenticated';
    this.inGameAuthPrompt = null;
    this.appendLog('system', `Submitted in-game ${action} (${maskAuthCommand(cmd)})`);
    this.onPostAuthReady();
    this.emitState();
  }

  public async performNavigationAction(
    payload:
      | { action: 'goto'; x: number; y: number; z: number }
      | { action: 'follow'; username: string }
      | { action: 'sethome' }
      | { action: 'home' }
      | { action: 'stop' }
  ): Promise<void> {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to navigate.');
    }

    if (payload.action === 'stop') {
      this.adapter.stopNavigation?.();
      this.latestNavigation = { mode: 'idle', targetLabel: null };
      this.appendLog('system', 'Pathfinder navigation stopped.');
      this.emitTelemetryNow();
      return;
    }

    if (payload.action === 'sethome') {
      const pos = this.adapter.getCurrentPosition?.() ?? this.playerPosition;
      if (!pos) {
        throw new Error('Current bot coordinates are not available yet.');
      }
      const nextGearNav = {
        ...(this.config.gearNav ?? DEFAULT_GEAR_NAV_CONFIG),
        homeAnchor: {
          x: Math.round(pos.x * 10) / 10,
          y: Math.round(pos.y * 10) / 10,
          z: Math.round(pos.z * 10) / 10,
        },
      };
      this.config = {
        ...this.config,
        gearNav: nextGearNav,
        updatedAt: new Date().toISOString(),
      };
      this.hooks.onPersistConfig(this.config);
      this.appendLog(
        'system',
        `Saved AFK Home Anchor at (${nextGearNav.homeAnchor.x}, ${nextGearNav.homeAnchor.y}, ${nextGearNav.homeAnchor.z}).`
      );
      this.emitState();
      return;
    }

    if (this.config.edition !== 'java' || !this.adapter.gotoCoordinates || !this.adapter.followPlayer) {
      throw new Error('Pathfinder navigation is supported on Java Edition bots only.');
    }

    if (payload.action === 'goto') {
      this.appendLog('system', `Pathfinding to (${payload.x}, ${payload.y}, ${payload.z})...`);
      this.latestNavigation = { mode: 'goto', targetLabel: `(${payload.x}, ${payload.y}, ${payload.z})` };
      this.emitTelemetryNow();
      void this.adapter
        .gotoCoordinates(payload.x, payload.y, payload.z)
        .then(() => {
          this.appendLog('system', `Arrived at (${payload.x}, ${payload.y}, ${payload.z}).`);
        })
        .catch((err) => {
          this.appendLog(
            'warn',
            `Pathfinder stopped: ${err instanceof Error ? err.message : String(err)}`
          );
        })
        .finally(() => {
          this.latestNavigation = this.adapter?.getNavigationState?.() ?? {
            mode: 'idle',
            targetLabel: null,
          };
          this.emitTelemetryNow();
        });
      return;
    }

    if (payload.action === 'home') {
      const anchor = this.config.gearNav?.homeAnchor;
      if (!anchor) {
        throw new Error('No Home Anchor set yet. Run "sethome" or click Set Home first.');
      }
      this.appendLog('system', `Returning to Home Anchor (${anchor.x}, ${anchor.y}, ${anchor.z})...`);
      this.latestNavigation = { mode: 'returning_home', targetLabel: 'Home Anchor' };
      this.emitTelemetryNow();
      void this.adapter
        .gotoCoordinates(anchor.x, anchor.y, anchor.z, 'Home Anchor')
        .then(() => {
          this.appendLog('system', 'Returned to Home Anchor.');
        })
        .catch((err) => {
          this.appendLog(
            'warn',
            `Return-to-Home interrupted: ${err instanceof Error ? err.message : String(err)}`
          );
        })
        .finally(() => {
          this.latestNavigation = this.adapter?.getNavigationState?.() ?? {
            mode: 'idle',
            targetLabel: null,
          };
          this.emitTelemetryNow();
        });
      return;
    }

    if (payload.action === 'follow') {
      await this.adapter.followPlayer(payload.username);
      this.latestNavigation = this.adapter.getNavigationState?.() ?? {
        mode: 'follow',
        targetLabel: payload.username,
      };
      this.appendLog('system', `Following player ${this.latestNavigation.targetLabel}.`);
      this.emitTelemetryNow();
    }
  }

  public async performInventoryAction(
    payload:
      | { action: 'equip_best' }
      | { action: 'drop_junk' }
      | { action: 'drop_slot'; slot: number }
  ): Promise<void> {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to manage inventory.');
    }
    if (this.config.edition !== 'java') {
      throw new Error('Inventory & gear management is supported on Java Edition bots only.');
    }

    if (payload.action === 'equip_best') {
      const equipped = (await this.adapter.equipBestGear?.({ autoArmor: true, autoTotem: true })) ?? [];
      this.appendLog(
        'system',
        equipped.length > 0
          ? `Equipped best gear: ${equipped.join(', ')}`
          : 'Best available armor and totem already equipped.'
      );
    } else if (payload.action === 'drop_junk') {
      const junk = this.config.gearNav?.junkItems ?? DEFAULT_GEAR_NAV_CONFIG.junkItems;
      const dropped = (await this.adapter.dropJunkItems?.(junk)) ?? 0;
      this.appendLog('system', `Dropped ${dropped} junk item${dropped === 1 ? '' : 's'}.`);
    } else if (payload.action === 'drop_slot') {
      const name = await this.adapter.dropSlot?.(payload.slot);
      if (name) {
        this.appendLog('system', `Dropped slot #${payload.slot} (${name}).`);
      }
    }

    this.emitTelemetryNow();
  }

  public async executeCommand(rawInput: string): Promise<void> {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    this.appendLog('command', `> ${trimmed}`);

    const normalized = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed;
    const parts = normalized.split(/\s+/);
    const cmd = (parts[0] || '').toLowerCase();
    const arg = (parts[1] || '').toLowerCase();

    switch (cmd) {
      case 'help': {
        this.appendLog(
          'info',
          'Available bot commands: help, status, pos, players, jump, sneak, look, afk <start|stop|status>, goto <x> <y> <z>, follow <player>, sethome, home, stopnav, gear, dropjunk, respawn, reconnect, clear'
        );
        return;
      }
      case 'status': {
        const v = this.getView();
        this.appendLog(
          'info',
          `Status: ${v.runtime.status.toUpperCase()} | Edition: ${this.config.edition} (${this.config.connectionMode}) | Server: ${this.config.serverIp}:${this.config.serverPort} | Session Uptime: ${v.runtime.uptimeSeconds}s`
        );
        return;
      }
      case 'pos': {
        if (!this.playerPosition) {
          this.appendLog('warn', 'Position unavailable (bot is not spawned).');
        } else {
          this.appendLog(
            'info',
            `Position: X=${this.playerPosition.x} Y=${this.playerPosition.y} Z=${this.playerPosition.z}`
          );
        }
        return;
      }
      case 'players': {
        if (!this.adapter || !this.adapter.isSpawned()) {
          this.appendLog('warn', 'Player list unavailable while offline.');
          return;
        }
        const names = this.adapter.getPlayerNames();
        this.appendLog(
          'info',
          names.length > 0
            ? `Online players (${names.length}): ${names.slice(0, 30).join(', ')}${names.length > 30 ? '…' : ''}`
            : 'No player list entries reported yet.'
        );
        return;
      }
      case 'goto': {
        const x = Number(parts[1]);
        const y = Number(parts[2]);
        const z = Number(parts[3]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
          this.appendLog('warn', 'Usage: goto <x> <y> <z>');
          return;
        }
        await this.performNavigationAction({ action: 'goto', x, y, z });
        return;
      }
      case 'follow': {
        const target = parts[1]?.trim();
        if (!target) {
          this.appendLog('warn', 'Usage: follow <player>');
          return;
        }
        await this.performNavigationAction({ action: 'follow', username: target });
        return;
      }
      case 'sethome': {
        await this.performNavigationAction({ action: 'sethome' });
        return;
      }
      case 'home': {
        await this.performNavigationAction({ action: 'home' });
        return;
      }
      case 'stopnav': {
        await this.performNavigationAction({ action: 'stop' });
        return;
      }
      case 'gear': {
        await this.performInventoryAction({ action: 'equip_best' });
        return;
      }
      case 'dropjunk': {
        await this.performInventoryAction({ action: 'drop_junk' });
        return;
      }
      case 'jump': {
        if (!this.adapter || !this.adapter.isSpawned()) {
          this.appendLog('warn', 'Bot must be online to jump.');
          return;
        }
        await this.adapter.performJump();
        this.appendLog('afk', 'Manual command: jumped');
        return;
      }
      case 'sneak': {
        if (!this.adapter || !this.adapter.isSpawned()) {
          this.appendLog('warn', 'Bot must be online to sneak.');
          return;
        }
        await this.adapter.performSneak(1200);
        this.appendLog('afk', 'Manual command: sneaked for 1.2s');
        return;
      }
      case 'look': {
        if (!this.adapter || !this.adapter.isSpawned()) {
          this.appendLog('warn', 'Bot must be online to look around.');
          return;
        }
        await this.adapter.performLook((Math.random() - 0.5) * 1.6, (Math.random() - 0.5) * 0.4);
        this.appendLog('afk', 'Manual command: rotated view');
        return;
      }
      case 'respawn': {
        if (!this.adapter) {
          this.appendLog('warn', 'Bot must be connected to respawn.');
          return;
        }
        this.adapter.respawn();
        this.appendLog('system', 'Sent respawn request.');
        return;
      }
      case 'afk': {
        if (arg === 'start') {
          if (!this.adapter || !this.adapter.isSpawned()) {
            this.appendLog('warn', 'Bot must be online to start AFK controller.');
            return;
          }
          if (!this.config.afk.enabled) {
            this.appendLog('warn', 'AFK is disabled in bot settings. Enable it in Bot Settings first.');
            return;
          }
          this.afkController.start();
        } else if (arg === 'stop') {
          this.afkController.stop();
          this.appendLog('system', 'Smart AFK paused.');
        } else {
          this.appendLog(
            'info',
            `Smart AFK is currently ${this.afkController.isRunning() ? 'RUNNING' : 'PAUSED'} (config enabled: ${this.config.afk.enabled})`
          );
        }
        return;
      }
      case 'reconnect': {
        this.restart();
        return;
      }
      case 'clear': {
        this.clearLogs();
        return;
      }
      default: {
        this.appendLog(
          'warn',
          `Unknown bot command "${cmd}". Type "help" for supported commands, or switch input mode to "MC Chat" to send in-game server chat/commands.`
        );
      }
    }
  }

  private launchEngine(): void {
    if (this.deleted) return;
    this.afkController.stop();
    if (this.adapter) {
      try {
        this.adapter.disconnect('Reinitializing');
      } catch {
        // ignore
      }
      this.adapter = null;
    }

    const callbacks = {
      onLog: (level: LogLevel, message: string, sender?: string) => {
        this.appendLog(level, message, sender);
      },
      onStatusChange: (nextStatus: BotStatus, detail?: string) => {
        if (this.deleted) return;
        this.status = nextStatus;
        this.statusDetail = detail ?? null;
        if (nextStatus === 'online') {
          const now = Date.now();
          this.sessionStartedAtMs = now;
          this.lastUptimeFlushedAtMs = now;
          this.lastError = null;
          this.lastActivityAt = new Date(now).toISOString();
          this.inGameAuthAttempts = 0;
          this.wrongPasswordBlocked = false;
          this.inGameAuthPrompt = null;
          this.postAuthExecutedThisSession = false;
          this.autoEatInFlight = false;
          this.startUptimeSync();
          this.startTelemetrySampler();
          this.scheduleAutoLeaveIfEnabled();
          this.startPostSpawnAuthCheck();
          this.seedOnlinePlayersAfterJoin();
          if (this.pendingDeathRecovery) {
            this.pendingDeathRecovery = false;
            this.executePostDeathRecovery();
          }

          // Reset reconnect attempts after staying stable for 30s to allow backoff on rapid kicks
          this.clearStableConnectionTimer();
          this.stableConnectionTimer = setTimeout(() => {
            this.stableConnectionTimer = null;
            if (this.status === 'online') {
              this.reconnectAttempts = 0;
            }
          }, 30000);
        } else if (detail) {
          this.lastDisconnectReason = detail;
        }
        this.emitState();
      },
      onMsAuthPrompt: (prompt: MsAuthPrompt | null) => {
        if (this.deleted) return;
        this.msAuthPrompt = prompt;
        if (prompt) {
          notifyBotDiscord(this.config, {
            kind: 'ms_auth',
            title: 'Microsoft Sign-In Required',
            description: `Enter code **${prompt.userCode}** at ${prompt.verificationUri}`,
          });
        }
        this.emitState();
      },
      onTelemetry: (data: {
        position?: { x: number; y: number; z: number } | null;
        health?: number | null;
        food?: number | null;
        radar?: RadarSnapshot | null;
        inventory?: InventorySnapshot | null;
        navigation?: NavigationState;
      }) => {
        if (this.deleted) return;
        if (data.position !== undefined) this.playerPosition = data.position;
        if (data.health !== undefined) this.health = data.health;
        if (data.food !== undefined) this.food = data.food;
        if (data.radar !== undefined) this.latestRadar = data.radar;
        if (data.inventory !== undefined) this.latestInventory = data.inventory;
        if (data.navigation !== undefined) this.latestNavigation = data.navigation;
        this.handleTelemetrySafety(data.health, data.food);
        this.emitTelemetryNow();
      },
      onServerPromptText: (text: string) => {
        this.handleServerPromptText(text);
      },
      onChatMessage: (rawMessage: string) => {
        this.handleIncomingChat(rawMessage);
      },
      onPlayerJoined: (username: string) => {
        this.handlePlayerJoinedEvent(username);
      },
      onPlayerLeft: (username: string) => {
        this.handlePlayerLeftEvent(username);
      },
      onDeath: (record: DeathRecord) => {
        this.handleBotDeathEvent(record);
      },
      onDisconnected: (reason: string, isError: boolean) => {
        this.handleDisconnect(reason, isError);
      },
    };

    try {
      this.adapter =
        this.config.edition === 'java'
          ? new JavaBotEngine(this.config, callbacks)
          : new BedrockBotEngine(this.config, callbacks);

      this.adapter.connect();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.lastError = msg;
      this.status = 'crashed';
      this.statusDetail = msg;
      this.appendLog('error', `Critical engine startup failure: ${msg}`);
      notifyBotDiscord(this.config, {
        kind: 'crash',
        title: 'Bot Startup Failure',
        description: msg,
      });
      this.emitState();
    }
  }

  private emitTelemetryNow(): void {
    if (this.deleted) return;
    this.hooks.onTelemetryUpdate({
      botId: this.config.id,
      playerPosition: this.playerPosition,
      health: this.health,
      food: this.food,
      radar: this.latestRadar,
      inventory: this.latestInventory,
      navigation: this.latestNavigation,
      onlinePlayers: Array.from(this.onlinePlayersMap.values()),
      lastDeath: this.lastDeath,
      farmingActive: {
        fishing: this.worldTaskActive === 'fish' || Boolean(this.config.farming?.autoFish?.enabled && this.status === 'online'),
        grinding: Boolean(this.config.farming?.mobGrinder?.enabled && this.status === 'online'),
        stashing: this.worldTaskActive === 'stash',
      },
    });
  }

  private startTelemetrySampler(): void {
    this.stopTelemetrySampler();
    this.sampleWorldAndGuards();
    this.telemetryInterval = setInterval(() => {
      if (this.status === 'online' && !this.deleted) {
        this.sampleWorldAndGuards();
      }
    }, 1000);
  }

  private stopTelemetrySampler(): void {
    if (this.telemetryInterval) {
      clearInterval(this.telemetryInterval);
      this.telemetryInterval = null;
    }
  }

  private sampleWorldAndGuards(): void {
    if (!this.adapter || !this.adapter.isSpawned()) return;
    const chatCfg = this.config.chatAutomation ?? DEFAULT_CHAT_AUTOMATION_CONFIG;
    const guard = this.config.proximityGuard ?? DEFAULT_PROXIMITY_GUARD_CONFIG;
    const gearNav = this.config.gearNav ?? DEFAULT_GEAR_NAV_CONFIG;

    this.latestRadar = this.adapter.getRadarSnapshot?.(chatCfg.trustedPlayers ?? []) ?? null;
    this.latestInventory = this.adapter.getInventorySnapshot?.() ?? null;
    this.latestNavigation = this.adapter.getNavigationState?.() ?? this.latestNavigation;
    this.playerPosition = this.adapter.getCurrentPosition?.() ?? this.playerPosition;

    const now = Date.now();

    // 1. Proximity Guard (runs safe command like /spawn or /home when unknown player approaches)
    if (
      guard.enabled &&
      this.latestRadar?.supported &&
      this.inGameAuthPhase !== 'checking' &&
      this.inGameAuthPhase !== 'prompt_detected' &&
      now - this.lastProximityTriggerMs >= Math.max(5, guard.cooldownSec) * 1000
    ) {
      const intruder = this.latestRadar.entities.find(
        (entity) =>
          entity.kind === 'player' &&
          entity.distance <= guard.radiusBlocks &&
          (!guard.ignoreTrustedPlayers || !entity.whitelisted)
      );

      if (intruder) {
        this.lastProximityTriggerMs = now;
        const cmd = guard.safeCommand.replace(/[\r\n]/g, '').trim() || '/spawn';
        this.appendLog(
          'warn',
          `Proximity Guard: Unknown player "${intruder.name}" spotted ${intruder.distance}m away (<= ${guard.radiusBlocks}m). Running ${cmd}...`
        );
        if (guard.pauseAfkOnTrigger) {
          this.afkController.stop();
          this.adapter.stopNavigation?.();
        }
        try {
          this.adapter.sendChat(cmd);
        } catch {
          // ignore transient send error
        }
        if (guard.notifyDiscord) {
          notifyBotDiscord(this.config, {
            kind: 'player_near',
            title: 'Proximity Guard Triggered',
            description: `**${intruder.name}** entered ${intruder.distance}m radius. Executed \`${cmd}\`.`,
          });
        }
      }
    }

    // 2. Auto-Gear & Junk Drop every 10 seconds on Java
    if (
      (gearNav.autoArmor || gearNav.autoTotem || gearNav.autoDropJunk) &&
      !this.gearOpInFlight &&
      now - this.lastGearCheckMs >= 10000 &&
      this.latestInventory?.supported
    ) {
      this.lastGearCheckMs = now;
      this.gearOpInFlight = true;
      void (async () => {
        try {
          if ((gearNav.autoArmor || gearNav.autoTotem) && this.adapter?.equipBestGear) {
            const equipped = await this.adapter.equipBestGear({
              autoArmor: gearNav.autoArmor,
              autoTotem: gearNav.autoTotem,
            });
            if (equipped.length > 0) {
              this.appendLog('afk', `Auto-Gear equipped: ${equipped.join(', ')}`);
            }
          }
          if (gearNav.autoDropJunk && this.adapter?.dropJunkItems) {
            const dropped = await this.adapter.dropJunkItems(gearNav.junkItems);
            if (dropped > 0) {
              this.appendLog('afk', `Auto-Drop tossed ${dropped} junk item(s).`);
            }
          }
        } catch {
          // ignore transient inventory move conflict
        } finally {
          this.gearOpInFlight = false;
        }
      })();
    }

    // 3. Auto Return-to-Home Drift Recovery
    if (
      gearNav.autoReturnHome &&
      gearNav.homeAnchor &&
      this.latestNavigation.mode === 'idle' &&
      this.inGameAuthPhase !== 'checking' &&
      this.inGameAuthPhase !== 'prompt_detected' &&
      now - this.lastReturnHomeMs >= 15000 &&
      this.adapter.isInsideAnchorRadius &&
      this.adapter.gotoCoordinates &&
      !this.adapter.isInsideAnchorRadius(gearNav.homeAnchor, gearNav.maxDriftBlocks)
    ) {
      this.lastReturnHomeMs = now;
      const anchor = gearNav.homeAnchor;
      this.appendLog(
        'afk',
        `Drifted beyond ${gearNav.maxDriftBlocks}m from Home Anchor; navigating back to (${anchor.x}, ${anchor.y}, ${anchor.z})...`
      );
      void this.adapter.gotoCoordinates(anchor.x, anchor.y, anchor.z, 'Home Anchor').catch(() => {});
    }

    // 4. Priority World Tasks (Auto-Chest Stash -> Mob Grinder -> Auto-Fish) on Java
    const authHolding =
      this.inGameAuthPhase === 'checking' ||
      this.inGameAuthPhase === 'prompt_detected' ||
      this.inGameAuthPhase === 'submitting';

    if (!authHolding && this.config.edition === 'java' && this.worldTaskActive === 'idle') {
      const stashCfg = this.config.stash ?? DEFAULT_STASH_CONFIG;
      const farmingCfg = this.config.farming ?? DEFAULT_FARMING_CONFIG;

      // 4A. Auto-Chest Stash when inventory fills up
      if (
        stashCfg.enabled &&
        stashCfg.chestPos &&
        now - this.lastStashAttemptMs >= 20000 &&
        this.adapter.getFreeInventorySlots &&
        this.adapter.getFreeInventorySlots() <= stashCfg.minFreeSlotsTrigger
      ) {
        this.lastStashAttemptMs = now;
        void this.performStashAction('stash_now').catch((err) => {
          this.appendLog(
            'warn',
            `Auto-Stash skipped: ${err instanceof Error ? err.message : String(err)}`
          );
        });
      } else if (
        farmingCfg.mobGrinder.enabled &&
        now - this.lastGrindAttackMs >= Math.max(350, farmingCfg.mobGrinder.attackIntervalMs) &&
        this.adapter.performGrindAttack
      ) {
        // 4B. Mob Grinder Attack Aura
        this.lastGrindAttackMs = now;
        this.worldTaskActive = 'grind';
        void this.adapter
          .performGrindAttack(farmingCfg.mobGrinder)
          .catch(() => {})
          .finally(() => {
            if (this.worldTaskActive === 'grind') {
              this.worldTaskActive = 'idle';
            }
          });
      } else if (
        farmingCfg.autoFish.enabled &&
        this.latestNavigation.mode === 'idle' &&
        this.adapter.performFishCycle
      ) {
        // 4C. Auto-Fish Loop
        const freeSlots = this.adapter.getFreeInventorySlots?.() ?? 99;
        if (!(farmingCfg.autoFish.stopWhenInventoryFull && freeSlots === 0)) {
          this.worldTaskActive = 'fish';
          if (this.afkController.isRunning()) {
            this.afkController.stop();
          }
          void this.adapter
            .performFishCycle(farmingCfg.autoFish)
            .then((caught) => {
              if (caught && !this.deleted) {
                this.appendLog('afk', 'Auto-Fish reeled in a catch.');
              }
            })
            .catch(() => {})
            .finally(() => {
              if (this.worldTaskActive === 'fish') {
                this.worldTaskActive = 'idle';
              }
            });
        }
      }
    }

    this.emitTelemetryNow();
  }

  private handleIncomingChat(rawMessage: string): void {
    if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
      return;
    }
    if (
      this.inGameAuthPhase === 'checking' ||
      this.inGameAuthPhase === 'prompt_detected' ||
      this.inGameAuthPhase === 'submitting'
    ) {
      return;
    }
    if (isSelfChatMessage(rawMessage, this.config.username)) {
      return;
    }

    const chatCfg = this.config.chatAutomation ?? DEFAULT_CHAT_AUTOMATION_CONFIG;
    const now = Date.now();

    // 1. Auto-TPA handler
    if (chatCfg.autoTpaEnabled && now - this.lastTpaAtMs >= 2000) {
      const requester = detectTpaRequester(rawMessage);
      if (requester) {
        const trusted = chatCfg.trustedPlayers.some(
          (p) => p.trim().toLowerCase() === requester.toLowerCase()
        );
        if (chatCfg.autoTpaMode === 'all' || trusted) {
          this.lastTpaAtMs = now;
          const delay = 600 + Math.round(Math.random() * 800);
          setTimeout(() => {
            if (!this.deleted && !this.manualStop && this.status === 'online' && this.adapter?.isSpawned()) {
              try {
                this.adapter.sendChat('/tpaccept');
                this.appendLog('system', `Auto-TPA accepted teleport request from ${requester}.`);
              } catch {
                // ignore
              }
            }
          }, delay);
          return;
        }
      }
    }

    // 2. Custom Chat Triggers
    for (const rule of chatCfg.triggers ?? []) {
      const lastFired = this.triggerCooldowns.get(rule.id) ?? 0;
      if (now - lastFired < Math.max(3, rule.cooldownSec) * 1000) continue;

      const replyCommand = evaluateChatTrigger(rawMessage, this.config.username, rule);
      if (replyCommand) {
        this.triggerCooldowns.set(rule.id, now);
        const delay = 400 + Math.round(Math.random() * 600);
        setTimeout(() => {
          if (!this.deleted && !this.manualStop && this.status === 'online' && this.adapter?.isSpawned()) {
            try {
              this.adapter.sendChat(replyCommand);
              const masked = /^\/(?:login|l|register|reg)\s+/i.test(replyCommand)
                ? maskAuthCommand(replyCommand)
                : replyCommand;
              this.appendLog('system', `Chat Trigger ("${rule.pattern}") -> ${masked}`);
            } catch {
              // ignore
            }
          }
        }, delay);
        break;
      }
    }

    // 3. Discord Mention / Whisper alert
    if (detectMentionOrWhisper(rawMessage, this.config.username)) {
      notifyBotDiscord(this.config, {
        kind: 'mention',
        title: 'In-Game Mention / Whisper',
        description: rawMessage,
      });
    }
  }

  private scheduleAutoLeaveIfEnabled(): void {
    this.clearAutoLeaveTimer();
    const cycle = this.config.autoCycle;
    if (!cycle?.autoLeaveEnabled || this.status !== 'online') {
      this.autoLeaveAtMs = null;
      return;
    }

    const stayMs = Math.max(10000, cycle.stayOnlineMs);
    this.autoLeaveAtMs = Date.now() + stayMs;
    this.appendLog(
      'system',
      `Auto-leave armed: bot will leave in ${Math.round(stayMs / 1000)}s.`
    );

    this.autoLeaveTimer = setTimeout(() => {
      this.autoLeaveTimer = null;
      this.autoLeaveAtMs = null;
      if (this.deleted || this.manualStop || this.status !== 'online') return;
      void this.triggerAutoLeaveCycle();
    }, stayMs);
  }

  private triggerAutoLeaveCycle(): void {
    const cycle = this.config.autoCycle;
    const leaveDelayMs = Math.max(0, cycle?.leaveDelayMs ?? 0);

    const finishAutoLeave = () => {
      if (this.deleted || this.manualStop) return;
      this.stopUptimeSync();
      this.stopTelemetrySampler();
      this.flushLiveUptime(true);
      this.afkController.stop();
      if (this.adapter) {
        try {
          this.adapter.disconnect('Auto-leave cycle completed');
        } catch {
          // ignore
        }
        this.adapter = null;
      }
      this.sessionStartedAtMs = null;
      this.lastUptimeFlushedAtMs = null;
      this.playerPosition = null;
      this.health = null;
      this.food = null;
      this.msAuthPrompt = null;
      this.latestRadar = null;
      this.latestInventory = null;
      this.latestNavigation = { mode: 'idle', targetLabel: null };
      this.resetInGameAuthRuntime();

      if (cycle?.autoRejoinAfterLeave) {
        const rejoinMs = Math.max(2000, cycle.rejoinDelayMs);
        this.status = 'waiting';
        this.statusDetail = `Rejoin delay (${Math.round(rejoinMs / 1000)}s)`;
        this.nextActionAtMs = Date.now() + rejoinMs;
        this.appendLog(
          'system',
          `Auto-left server. Waiting ${(rejoinMs / 1000).toFixed(1)}s before rejoining...`
        );
        this.emitState();

        this.clearRejoinTimer();
        this.rejoinTimer = setTimeout(() => {
          this.rejoinTimer = null;
          this.nextActionAtMs = null;
          this.statusDetail = null;
          if (!this.manualStop && !this.deleted) {
            this.start();
          }
        }, rejoinMs);
      } else {
        this.status = 'offline';
        this.statusDetail = null;
        this.nextActionAtMs = null;
        this.appendLog('system', 'Auto-left server after configured stay-online duration.');
        this.emitState();
      }
    };

    if (leaveDelayMs > 0) {
      this.afkController.stop();
      this.status = 'waiting';
      this.statusDetail = `Auto-leave delay (${Math.round(leaveDelayMs / 1000)}s)`;
      this.nextActionAtMs = Date.now() + leaveDelayMs;
      this.appendLog(
        'system',
        `Stay-online duration reached; waiting ${(leaveDelayMs / 1000).toFixed(1)}s leave delay...`
      );
      this.emitState();
      this.leaveDelayTimer = setTimeout(() => {
        this.leaveDelayTimer = null;
        finishAutoLeave();
      }, leaveDelayMs);
    } else {
      finishAutoLeave();
    }
  }

  private handleDisconnect(reason: string, isError: boolean): void {
    if (this.manualStop || this.deleted) return;

    this.clearAutoLeaveTimer();
    this.clearLeaveDelayTimer();
    this.stopUptimeSync();
    this.stopTelemetrySampler();
    this.flushLiveUptime(true);
    this.afkController.stop();
    this.adapter = null;
    this.clearStableConnectionTimer();
    this.sessionStartedAtMs = null;
    this.lastUptimeFlushedAtMs = null;
    this.playerPosition = null;
    this.health = null;
    this.food = null;
    this.msAuthPrompt = null;
    this.latestRadar = null;
    this.latestInventory = null;
    this.latestNavigation = { mode: 'idle', targetLabel: null };
    this.onlinePlayersMap.clear();
    this.worldTaskActive = 'idle';
    this.resetInGameAuthRuntime();
    this.autoLeaveAtMs = null;
    this.lastDisconnectReason = reason;
    if (isError) {
      this.lastError = reason;
    }

    const reconnectCfg = this.config.reconnect ?? {
      enabled: true,
      delayMs: 8000,
      maxAttempts: 0,
      backoffMultiplier: 1.5,
      smartJitter: true,
    };
    const enabled = reconnectCfg.enabled !== false;
    // 0 = unlimited retries.
    // If alwaysOn is true, or maxAttempts is 0 or legacy default 5, reconnect is UNLIMITED!
    const rawMax = reconnectCfg.maxAttempts ?? 0;
    const isUnlimited = this.config.alwaysOn || rawMax === 0 || rawMax === 5;
    const effectiveMaxAttempts = isUnlimited ? 0 : rawMax;

    if (enabled && (effectiveMaxAttempts === 0 || this.reconnectAttempts < effectiveMaxAttempts)) {
      this.reconnectAttempts += 1;
      const baseDelay = Math.min(
        300000,
        Math.round(reconnectCfg.delayMs * Math.pow(reconnectCfg.backoffMultiplier, Math.max(0, this.reconnectAttempts - 1)))
      );
      // Apply ±15% anti-ban timing jitter to prevent fixed-interval fingerprinting
      const jitterFactor = reconnectCfg.smartJitter !== false ? 0.85 + Math.random() * 0.3 : 1.0;
      const computedDelay = Math.max(2000, Math.min(300000, Math.round(baseDelay * jitterFactor)));
      this.status = 'reconnecting';
      this.statusDetail =
        effectiveMaxAttempts === 0
          ? `Retry #${this.reconnectAttempts} (Unlimited)`
          : `Attempt ${this.reconnectAttempts}/${effectiveMaxAttempts}`;
      this.nextActionAtMs = Date.now() + computedDelay;
      this.appendLog(
        'system',
        `Scheduling auto-reconnect attempt ${this.reconnectAttempts}${effectiveMaxAttempts > 0 ? `/${effectiveMaxAttempts}` : ' (Unlimited)'} in ${(computedDelay / 1000).toFixed(1)}s...`
      );
      notifyBotDiscord(this.config, {
        kind: 'disconnect',
        title: 'Bot Disconnected (Reconnecting)',
        description: `Reason: ${reason}. Retry #${this.reconnectAttempts}${effectiveMaxAttempts > 0 ? `/${effectiveMaxAttempts}` : ' (Unlimited)'} in ${(computedDelay / 1000).toFixed(1)}s.`,
      });
      this.emitState();

      this.clearReconnectTimer();
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.nextActionAtMs = null;
        this.statusDetail = null;
        if (!this.manualStop && !this.deleted) {
          this.launchEngine();
        }
      }, computedDelay);
    } else {
      this.status = isError ? 'crashed' : 'offline';
      this.statusDetail = null;
      this.nextActionAtMs = null;
      if (enabled && effectiveMaxAttempts > 0 && this.reconnectAttempts >= effectiveMaxAttempts) {
        this.appendLog(
          'error',
          `Auto-reconnect exhausted (${effectiveMaxAttempts} attempts). Bot marked ${this.status}.`
        );
      }
      notifyBotDiscord(this.config, {
        kind: this.status === 'crashed' ? 'crash' : 'disconnect',
        title: this.status === 'crashed' ? 'Bot Crashed' : 'Bot Went Offline',
        description: reason || 'Connection ended without active reconnect.',
      });
      this.emitState();
    }
  }

  private syncScheduleWatcher(): void {
    this.stopScheduleWatcher();
    if (!this.config.schedule?.enabled || this.deleted) return;

    this.evaluateScheduleTick();
    this.scheduleInterval = setInterval(() => {
      this.evaluateScheduleTick();
    }, 5000);
  }

  private stopScheduleWatcher(): void {
    if (this.scheduleInterval) {
      clearInterval(this.scheduleInterval);
      this.scheduleInterval = null;
    }
  }

  private evaluateScheduleTick(): void {
    if (this.deleted || !this.config.schedule?.enabled) return;
    const evalRes = evaluateSchedule(this.config.schedule);

    if (evalRes.shouldStart && evalRes.windowKey) {
      this.wasInScheduleWindow = true;
      if (this.suppressedScheduleKey === evalRes.windowKey) {
        return;
      }
      if (
        (!this.config.schedule.stopTime && this.config.schedule.mode === 'daily_window') ||
        (this.config.schedule.mode === 'once' && !this.config.schedule.stopAt)
      ) {
        if (this.triggeredScheduleKeys.has(evalRes.windowKey)) {
          return;
        }
      }

      if (this.status === 'offline' || this.status === 'crashed') {
        this.triggeredScheduleKeys.add(evalRes.windowKey);
        this.appendLog('system', `Schedule triggered bot start (${evalRes.windowKey}).`);
        this.start({ fromScheduleKey: evalRes.windowKey });
      }
      return;
    }

    if (evalRes.shouldStop) {
      this.suppressedScheduleKey = null;
      if (this.config.schedule.mode === 'once' && evalRes.windowKey) {
        if (this.completedOnceStopKeys.has(evalRes.windowKey)) {
          this.wasInScheduleWindow = false;
          return;
        }
      }

      const shouldEnforceStop =
        this.wasInScheduleWindow || this.startedByScheduleKey !== null;

      if (shouldEnforceStop) {
        this.wasInScheduleWindow = false;
        if (this.config.schedule.mode === 'once' && evalRes.windowKey) {
          this.completedOnceStopKeys.add(evalRes.windowKey);
        }
        if (
          this.status !== 'offline' &&
          this.status !== 'crashed' &&
          this.leaveDelayTimer === null
        ) {
          this.appendLog('system', 'Scheduled on-time window ended; stopping bot.');
          this.stop('Scheduled on-time window ended');
        }
      }
    } else {
      this.wasInScheduleWindow = false;
    }
  }

  private clearCycleAndDelayTimers(): void {
    this.clearJoinDelayTimer();
    this.clearLeaveDelayTimer();
    this.clearAutoLeaveTimer();
    this.clearRejoinTimer();
    this.clearInGameAuthTimers();
    this.clearAutomationTimers();
    this.clearMacroTimers();
    if (this.seedPlayersTimer) {
      clearTimeout(this.seedPlayersTimer);
      this.seedPlayersTimer = null;
    }
  }

  private onPostAuthReady(): void {
    if (this.deleted || this.status !== 'online') return;
    if (this.config.afk.enabled && !this.afkController.isRunning()) {
      this.afkController.start();
    }
    const authCfg = this.config.inGameAuth ?? DEFAULT_IN_GAME_AUTH_CONFIG;
    if (!this.postAuthExecutedThisSession) {
      this.postAuthExecutedThisSession = true;
      if (authCfg.naturalLookAfterAuth) {
        this.scheduleNaturalPostAuthLook();
      }
      this.scheduleJoinCommands();
      setTimeout(() => {
        if (!this.deleted && this.status === 'online') {
          this.evaluateScheduledCommandsTick(true);
        }
      }, 3000);
    }
    this.scheduleAutoChatLoop();
  }

  private scheduleJoinCommands(): void {
    this.clearJoinCommandTimers();
    const autoCfg = this.config.automation ?? DEFAULT_AUTOMATION_CONFIG;
    const cmds = (autoCfg.joinCommands ?? []).map((c) => c.trim()).filter(Boolean);
    if (cmds.length === 0) return;

    const initialDelay = Math.max(500, autoCfg.joinCommandsDelayMs);
    const spacing = Math.max(500, autoCfg.joinCommandSpacingMs);
    this.appendLog(
      'system',
      `Scheduled ${cmds.length} on-join command${cmds.length > 1 ? 's' : ''} starting in ${(initialDelay / 1000).toFixed(1)}s.`
    );

    cmds.forEach((rawCmd, idx) => {
      const waitMs = initialDelay + idx * spacing;
      const timer = setTimeout(() => {
        if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
          return;
        }
        const safeLine = rawCmd.replace(/[\r\n]/g, '').trim();
        if (!safeLine) return;
        try {
          this.adapter.sendChat(safeLine);
          const displayLine = /^\/(?:login|l|register|reg)\s+/i.test(safeLine)
            ? maskAuthCommand(safeLine)
            : safeLine;
          this.appendLog('system', `Executed on-join command: ${displayLine}`);
        } catch (err) {
          this.appendLog(
            'warn',
            `On-join command failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }, waitMs);
      this.joinCommandTimers.push(timer);
    });
  }

  private scheduleAutoChatLoop(): void {
    this.clearAutoChatTimer();
    const autoCfg = this.config.automation ?? DEFAULT_AUTOMATION_CONFIG;
    const msgs = (autoCfg.autoChatMessages ?? []).map((m) => m.trim()).filter(Boolean);
    if (!autoCfg.autoChatEnabled || msgs.length === 0 || this.deleted || this.status !== 'online') {
      return;
    }

    const minMs = Math.max(5000, autoCfg.autoChatIntervalMinMs);
    const maxMs = Math.max(minMs, autoCfg.autoChatIntervalMaxMs);
    const nextDelay = Math.round(minMs + Math.random() * (maxMs - minMs));

    this.autoChatTimer = setTimeout(() => {
      this.autoChatTimer = null;
      if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
        return;
      }
      if (this.inGameAuthPhase !== 'prompt_detected' && this.inGameAuthPhase !== 'submitting') {
        const picked = msgs[Math.floor(Math.random() * msgs.length)].replace(/[\r\n]/g, '').trim();
        if (picked) {
          try {
            this.adapter.sendChat(picked);
            const displayLine = /^\/(?:login|l|register|reg)\s+/i.test(picked)
              ? maskAuthCommand(picked)
              : picked;
            this.appendLog('chat', `[Auto-Chat] ${displayLine}`, this.config.username);
          } catch {
            // ignore transient chat send issue
          }
        }
      }
      this.scheduleAutoChatLoop();
    }, nextDelay);
  }

  private handleTelemetrySafety(health?: number | null, food?: number | null): void {
    if (this.deleted || this.manualStop || this.status !== 'online') return;
    const safety = this.config.safety ?? DEFAULT_SAFETY_CONFIG;

    if (
      safety.lowHealthDisconnect &&
      typeof health === 'number' &&
      health > 0 &&
      health <= safety.lowHealthThreshold
    ) {
      this.appendLog(
        'warn',
        `Low-health safety guard triggered (HP ${health}/20 <= ${safety.lowHealthThreshold}). Disconnecting immediately to protect bot.`
      );
      notifyBotDiscord(this.config, {
        kind: 'low_health',
        title: 'Low-Health Emergency Disconnect',
        description: `HP dropped to **${health}/20** (threshold ${safety.lowHealthThreshold}). Bot disconnected immediately.`,
      });
      this.stop(`Low-health guard (HP ${health}/20)`, true);
      return;
    }

    if (
      safety.autoEat &&
      typeof food === 'number' &&
      food < 16 &&
      !this.autoEatInFlight &&
      Date.now() - this.lastAutoEatAttemptMs > 8000 &&
      this.adapter?.performAutoEat
    ) {
      this.autoEatInFlight = true;
      this.lastAutoEatAttemptMs = Date.now();
      this.adapter
        .performAutoEat()
        .then((consumed) => {
          if (consumed) {
            this.appendLog('afk', `Auto-eat consumed ${consumed} (food restored).`);
          }
        })
        .catch(() => {})
        .finally(() => {
          this.autoEatInFlight = false;
        });
    }
  }

  private clearAutomationTimers(): void {
    this.clearJoinCommandTimers();
    this.clearAutoChatTimer();
  }

  private clearJoinCommandTimers(): void {
    for (const timer of this.joinCommandTimers) {
      clearTimeout(timer);
    }
    this.joinCommandTimers = [];
  }

  private clearAutoChatTimer(): void {
    if (this.autoChatTimer) {
      clearTimeout(this.autoChatTimer);
      this.autoChatTimer = null;
    }
  }

  private startPostSpawnAuthCheck(): void {
    this.clearInGameAuthTimers();
    const authCfg = this.config.inGameAuth ?? DEFAULT_IN_GAME_AUTH_CONFIG;
    if (authCfg.enabled && authCfg.holdAfkUntilAuth) {
      this.inGameAuthPhase = 'checking';
      const graceMs = Math.max(1000, authCfg.joinGraceMs);
      this.appendLog(
        'system',
        `Anti-login-detect active: holding movement/AFK for ${(graceMs / 1000).toFixed(1)}s while checking for login/register prompts.`
      );
      this.joinGraceTimer = setTimeout(() => {
        this.joinGraceTimer = null;
        if (this.deleted || this.status !== 'online' || this.inGameAuthPhase !== 'checking') return;
        this.inGameAuthPhase = 'authenticated';
        this.onPostAuthReady();
        this.emitState();
      }, graceMs);
      return;
    }

    this.inGameAuthPhase = 'idle';
    this.onPostAuthReady();
  }

  private handleServerPromptText(rawText: string): void {
    if (this.deleted) return;
    const authCfg = this.config.inGameAuth ?? DEFAULT_IN_GAME_AUTH_CONFIG;
    if (!authCfg.enabled || !authCfg.autoDetectPrompt) return;

    const signal = detectServerAuthSignal(rawText, authCfg.commandFormat);
    if (!signal) return;

    if (signal.kind === 'success') {
      this.clearInGameAuthTimers();
      this.inGameAuthPhase = 'authenticated';
      this.inGameAuthPrompt = null;
      this.wrongPasswordBlocked = false;
      this.appendLog('system', `In-game authentication confirmed ("${signal.cleanMessage}").`);
      this.onPostAuthReady();
      this.emitState();
      return;
    }

    if (signal.kind === 'wrong_password') {
      this.clearInGameAuthTimers();
      this.wrongPasswordBlocked = true;
      this.inGameAuthPhase = 'prompt_detected';
      this.inGameAuthPrompt = {
        detectedAction: this.inGameAuthPrompt?.detectedAction ?? 'login',
        rawMessage: signal.cleanMessage,
        detectedAt: new Date().toISOString(),
        suggestedCommand: this.inGameAuthPrompt?.suggestedCommand ?? '/login <password>',
        autoHandled: false,
      };
      this.appendLog(
        'warn',
        `In-game password rejected ("${signal.cleanMessage}"). Auto-submit paused; enter password in prompt.`
      );
      this.emitState();
      return;
    }

    this.clearJoinGraceTimer();
    if (authCfg.holdAfkUntilAuth && this.afkController.isRunning()) {
      this.afkController.stop();
    }

    this.inGameAuthPrompt = {
      detectedAction: signal.kind,
      rawMessage: signal.cleanMessage,
      detectedAt: new Date().toISOString(),
      suggestedCommand: signal.suggestedCommand,
      autoHandled: false,
    };

    const savedPassword = store.getInGamePassword(this.config.id);
    const canAutoSubmit =
      savedPassword !== null &&
      authCfg.autoSubmitWhenSaved &&
      !this.wrongPasswordBlocked &&
      this.inGameAuthAttempts < 2 &&
      Date.now() - this.lastInGameAuthSentAtMs > 6000 &&
      this.inGameAuthTimer === null &&
      this.status === 'online';

    if (canAutoSubmit && savedPassword) {
      const minD = Math.max(300, authCfg.responseDelayMinMs);
      const maxD = Math.max(minD, authCfg.responseDelayMaxMs);
      const humanDelayMs = Math.round(minD + Math.random() * (maxD - minD));

      this.inGameAuthPhase = 'submitting';
      this.inGameAuthPrompt.autoHandled = true;
      this.appendLog(
        'system',
        `Detected ${signal.kind === 'register' ? 'first-time join registration' : 'login'} prompt. Waiting ${(humanDelayMs / 1000).toFixed(1)}s anti-detect delay...`
      );
      this.emitState();

      const actionKind = signal.kind;
      this.inGameAuthTimer = setTimeout(() => {
        this.inGameAuthTimer = null;
        if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
          return;
        }
        const cmd = buildAuthCommand(actionKind, savedPassword, authCfg.commandFormat);
        try {
          this.adapter.sendChat(cmd);
          this.inGameAuthAttempts += 1;
          this.lastInGameAuthSentAtMs = Date.now();
          this.appendLog('system', `Auto-sent ${actionKind} (${maskAuthCommand(cmd)})`);
          this.clearJoinGraceTimer();
          this.joinGraceTimer = setTimeout(() => {
            this.joinGraceTimer = null;
            if (!this.deleted && this.status === 'online' && this.inGameAuthPhase === 'submitting') {
              this.inGameAuthPhase = 'authenticated';
              this.inGameAuthPrompt = null;
              this.onPostAuthReady();
              this.emitState();
            }
          }, 4500);
          this.emitState();
        } catch (err) {
          this.appendLog(
            'error',
            `Failed to send auto-${actionKind}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }, humanDelayMs);
    } else {
      this.inGameAuthPhase = 'prompt_detected';
      this.appendLog(
        'warn',
        `First-time/login prompt detected (${signal.kind.toUpperCase()}): "${signal.cleanMessage}". Use the prompt card or Console to login/register.`
      );
      this.emitState();
    }
  }

  private scheduleNaturalPostAuthLook(): void {
    const delay = 450 + Math.round(Math.random() * 550);
    setTimeout(() => {
      if (this.deleted || this.status !== 'online' || !this.adapter?.isSpawned()) return;
      const yaw = (Math.random() - 0.5) * 0.65;
      const pitch = (Math.random() - 0.5) * 0.2;
      void this.adapter.performLook(yaw, pitch).catch(() => {});
    }, delay);
  }

  private resetInGameAuthRuntime(): void {
    this.clearInGameAuthTimers();
    this.inGameAuthPhase = 'idle';
    this.inGameAuthPrompt = null;
    this.inGameAuthAttempts = 0;
    this.wrongPasswordBlocked = false;
  }

  private clearInGameAuthTimers(): void {
    this.clearJoinGraceTimer();
    if (this.inGameAuthTimer) {
      clearTimeout(this.inGameAuthTimer);
      this.inGameAuthTimer = null;
    }
  }

  private clearJoinGraceTimer(): void {
    if (this.joinGraceTimer) {
      clearTimeout(this.joinGraceTimer);
      this.joinGraceTimer = null;
    }
  }

  private clearJoinDelayTimer(): void {
    if (this.joinDelayTimer) {
      clearTimeout(this.joinDelayTimer);
      this.joinDelayTimer = null;
    }
  }

  private clearLeaveDelayTimer(): void {
    if (this.leaveDelayTimer) {
      clearTimeout(this.leaveDelayTimer);
      this.leaveDelayTimer = null;
    }
  }

  private clearAutoLeaveTimer(): void {
    if (this.autoLeaveTimer) {
      clearTimeout(this.autoLeaveTimer);
      this.autoLeaveTimer = null;
    }
  }

  private clearRejoinTimer(): void {
    if (this.rejoinTimer) {
      clearTimeout(this.rejoinTimer);
      this.rejoinTimer = null;
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearStableConnectionTimer(): void {
    if (this.stableConnectionTimer) {
      clearTimeout(this.stableConnectionTimer);
      this.stableConnectionTimer = null;
    }
  }

  private clearRestartTimer(): void {
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
  }

  private startUptimeSync(): void {
    this.stopUptimeSync();
    this.uptimeSyncInterval = setInterval(() => {
      if (this.status === 'online') {
        this.flushLiveUptime(false);
        this.emitState();
      }
    }, 15000);
  }

  private stopUptimeSync(): void {
    if (this.uptimeSyncInterval) {
      clearInterval(this.uptimeSyncInterval);
      this.uptimeSyncInterval = null;
    }
  }

  private flushLiveUptime(resetSession = true): void {
    if (this.lastUptimeFlushedAtMs === null) return;
    const now = Date.now();
    const deltaSeconds = Math.max(0, Math.floor((now - this.lastUptimeFlushedAtMs) / 1000));
    if (deltaSeconds > 0) {
      this.config = {
        ...this.config,
        totalUptimeSeconds: this.config.totalUptimeSeconds + deltaSeconds,
        lastActiveAt: new Date(now).toISOString(),
      };
      this.lastActivityAt = this.config.lastActiveAt;
      this.lastUptimeFlushedAtMs = resetSession ? null : now;
      this.hooks.onPersistUptime(
        this.config.id,
        this.config.totalUptimeSeconds,
        this.config.lastActiveAt
      );
    } else if (resetSession) {
      this.lastUptimeFlushedAtMs = null;
    }
  }

  private syncScheduledCommandWatcher(): void {
    this.stopScheduledCommandWatcher();
    const rules = this.config.scheduledCommands ?? [];
    if (this.deleted || !rules.some((r) => r.enabled)) return;

    this.evaluateScheduledCommandsTick(false);
    this.scheduledCmdInterval = setInterval(() => {
      this.evaluateScheduledCommandsTick(false);
    }, 5000);
  }

  private stopScheduledCommandWatcher(): void {
    if (this.scheduledCmdInterval) {
      clearInterval(this.scheduledCmdInterval);
      this.scheduledCmdInterval = null;
    }
  }

  private evaluateScheduledCommandsTick(isJoinCatchUp: boolean): void {
    if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
      return;
    }
    if (
      this.inGameAuthPhase === 'checking' ||
      this.inGameAuthPhase === 'prompt_detected' ||
      this.inGameAuthPhase === 'submitting'
    ) {
      return;
    }

    const rules = this.config.scheduledCommands ?? [];
    if (rules.length === 0) return;

    const nowMs = Date.now();
    let changed = false;
    const nextRules = rules.map((rule) => {
      const res = evaluateScheduledCommand(rule, nowMs, { isJoinCatchUp });
      if (!res.shouldRun || !res.windowKey) {
        return rule;
      }
      const cmd = rule.command.replace(/[\r\n]/g, '').trim();
      if (!cmd) return rule;

      try {
        this.adapter?.sendChat(cmd);
        const masked = /^\/(?:login|l|register|reg)\s+/i.test(cmd) ? maskAuthCommand(cmd) : cmd;
        this.appendLog(
          'system',
          `Scheduled Command [${rule.label}] (${res.reason ?? rule.mode}): ${masked}`
        );
        changed = true;
        return {
          ...rule,
          lastRunAt: new Date(nowMs).toISOString(),
          lastWindowKey: res.windowKey,
        };
      } catch (err) {
        this.appendLog(
          'warn',
          `Scheduled Command [${rule.label}] failed: ${err instanceof Error ? err.message : String(err)}`
        );
        return rule;
      }
    });

    if (changed) {
      this.config = {
        ...this.config,
        scheduledCommands: nextRules,
        updatedAt: new Date(nowMs).toISOString(),
      };
      this.hooks.onPersistConfig(this.config);
      this.emitState();
    }
  }

  public runScheduledCommandNow(ruleId: string): void {
    const rules = this.config.scheduledCommands ?? [];
    const target = rules.find((r) => r.id === ruleId);
    if (!target) {
      throw new Error('Scheduled command rule not found.');
    }
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to test a scheduled command.');
    }
    const cmd = target.command.replace(/[\r\n]/g, '').trim();
    this.adapter.sendChat(cmd);
    const masked = /^\/(?:login|l|register|reg)\s+/i.test(cmd) ? maskAuthCommand(cmd) : cmd;
    this.appendLog('system', `Manual Run [${target.label}]: ${masked}`);

    const nowIso = new Date().toISOString();
    this.config = {
      ...this.config,
      scheduledCommands: rules.map((r) => (r.id === ruleId ? { ...r, lastRunAt: nowIso } : r)),
      updatedAt: nowIso,
    };
    this.hooks.onPersistConfig(this.config);
    this.emitState();
  }

  public runMacro(macro: { name: string; steps: MacroStep[] }): void {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to run a macro.');
    }
    const steps = (macro.steps ?? []).filter((s) => s.command.trim().length > 0);
    if (steps.length === 0) return;

    this.appendLog('system', `Running macro "${macro.name}" (${steps.length} step${steps.length > 1 ? 's' : ''})...`);
    let cumulativeDelay = 0;

    steps.forEach((step, idx) => {
      const waitMs = cumulativeDelay;
      cumulativeDelay += Math.max(250, step.delayAfterMs || 800);

      const executeStep = () => {
        if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
          return;
        }
        const safeLine = step.command.replace(/[\r\n]/g, '').trim();
        if (!safeLine) return;
        try {
          this.adapter.sendChat(safeLine);
          const masked = /^\/(?:login|l|register|reg)\s+/i.test(safeLine)
            ? maskAuthCommand(safeLine)
            : safeLine;
          this.appendLog('system', `Macro "${macro.name}" [${idx + 1}/${steps.length}]: ${masked}`);
        } catch (err) {
          this.appendLog(
            'warn',
            `Macro step failed: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      };

      if (waitMs === 0) {
        executeStep();
      } else {
        const timer = setTimeout(executeStep, waitMs);
        this.macroTimers.push(timer);
      }
    });
  }

  public runMacroById(macroId: string): void {
    const macro = (this.config.macros ?? []).find((m) => m.id === macroId);
    if (!macro) {
      throw new Error('Macro not found.');
    }
    this.runMacro(macro);
  }

  private clearMacroTimers(): void {
    for (const timer of this.macroTimers) {
      clearTimeout(timer);
    }
    this.macroTimers = [];
  }

  private seedOnlinePlayersAfterJoin(): void {
    if (this.seedPlayersTimer) clearTimeout(this.seedPlayersTimer);
    this.seedPlayersTimer = setTimeout(() => {
      this.seedPlayersTimer = null;
      if (this.deleted || this.status !== 'online' || !this.adapter) return;
      const nowIso = new Date().toISOString();
      for (const name of this.adapter.getPlayerNames()) {
        const key = name.toLowerCase();
        if (!this.onlinePlayersMap.has(key)) {
          this.onlinePlayersMap.set(key, { playerName: name, joinedAt: nowIso });
        }
      }
      this.emitTelemetryNow();
    }, 3000);
  }

  private handlePlayerJoinedEvent(username: string): void {
    if (this.deleted || !username.trim()) return;
    const clean = username.trim();
    if (clean.toLowerCase() === this.config.username.toLowerCase()) return;

    const activityCfg = this.config.playerActivity ?? DEFAULT_PLAYER_ACTIVITY_CONFIG;
    const key = clean.toLowerCase();
    const nowIso = new Date().toISOString();
    this.onlinePlayersMap.set(key, { playerName: clean, joinedAt: nowIso });

    if (!activityCfg.enabled) {
      this.emitTelemetryNow();
      return;
    }

    const watched = (activityCfg.watchedPlayers ?? []).some(
      (p) => p.trim().toLowerCase() === key
    );

    const entry: PlayerActivityEvent = {
      id: crypto.randomUUID(),
      playerName: clean,
      event: 'join',
      timestamp: nowIso,
      sessionDurationSec: null,
      watched,
    };

    this.playerActivity = [entry, ...this.playerActivity].slice(0, 250);
    void store.savePlayerActivity(this.config.id, this.playerActivity);

    if (activityCfg.logJoinsInConsole || watched) {
      this.appendLog(
        watched ? 'warn' : 'info',
        `${watched ? '[WATCHED] ' : ''}Player joined server: ${clean}`
      );
    }

    if (watched && activityCfg.notifyDiscordOnWatch) {
      notifyBotDiscord(this.config, {
        kind: 'watched_player',
        title: 'Watched Player Joined',
        description: `**${clean}** joined the server.`,
      });
    }

    this.emitState();
  }

  private handlePlayerLeftEvent(username: string): void {
    if (this.deleted || !username.trim()) return;
    const clean = username.trim();
    if (clean.toLowerCase() === this.config.username.toLowerCase()) return;

    const key = clean.toLowerCase();
    const prev = this.onlinePlayersMap.get(key);
    this.onlinePlayersMap.delete(key);

    const activityCfg = this.config.playerActivity ?? DEFAULT_PLAYER_ACTIVITY_CONFIG;
    if (!activityCfg.enabled) {
      this.emitTelemetryNow();
      return;
    }

    const watched = (activityCfg.watchedPlayers ?? []).some(
      (p) => p.trim().toLowerCase() === key
    );

    const nowMs = Date.now();
    const durationSec = prev ? Math.max(1, Math.round((nowMs - Date.parse(prev.joinedAt)) / 1000)) : null;

    const entry: PlayerActivityEvent = {
      id: crypto.randomUUID(),
      playerName: clean,
      event: 'leave',
      timestamp: new Date(nowMs).toISOString(),
      sessionDurationSec: durationSec,
      watched,
    };

    this.playerActivity = [entry, ...this.playerActivity].slice(0, 250);
    void store.savePlayerActivity(this.config.id, this.playerActivity);

    if (activityCfg.logJoinsInConsole || watched) {
      this.appendLog(
        'info',
        `${watched ? '[WATCHED] ' : ''}Player left server: ${clean}${durationSec ? ` (${durationSec}s)` : ''}`
      );
    }

    this.emitState();
  }

  private handleBotDeathEvent(record: DeathRecord): void {
    if (this.deleted) return;
    const cfg = this.config.deathRecovery ?? DEFAULT_DEATH_RECOVERY_CONFIG;

    if (cfg.autoRecordDeath !== false) {
      this.lastDeath = record;
      void store.saveLastDeath(this.config.id, record);
    }

    if (cfg.notifyDiscord) {
      notifyBotDiscord(this.config, {
        kind: 'death',
        title: 'Bot Died In-Game',
        description: `Coordinates: **(${record.x}, ${record.y}, ${record.z})** in \`${record.dimension}\`.`,
      });
    }

    this.pendingDeathRecovery = true;
    this.emitState();
  }

  private executePostDeathRecovery(): void {
    const cfg = this.config.deathRecovery ?? DEFAULT_DEATH_RECOVERY_CONFIG;
    const deathMacros = (this.config.macros ?? []).filter((m) => m.runOnDeath);
    const delayMs = Math.max(500, cfg.deathDelayMs || 2500);

    setTimeout(() => {
      if (this.deleted || this.manualStop || this.status !== 'online' || !this.adapter?.isSpawned()) {
        return;
      }

      for (const macro of deathMacros) {
        try {
          this.runMacro(macro);
        } catch {
          // ignore
        }
      }

      if (cfg.autoRunBackCommand) {
        const cmd = cfg.backCommand.replace(/[\r\n]/g, '').trim() || '/back';
        try {
          this.adapter.sendChat(cmd);
          this.appendLog('system', `Death Recovery executed command: ${cmd}`);
        } catch {
          // ignore
        }
      } else if (cfg.autoWalkBack && this.lastDeath && this.config.edition === 'java') {
        void this.performDeathRecoveryAction('walk_back').catch(() => {});
      }
    }, delayMs);
  }

  public async performDeathRecoveryAction(
    action: 'walk_back' | 'run_back_command' | 'clear'
  ): Promise<void> {
    if (action === 'clear') {
      this.lastDeath = null;
      await store.saveLastDeath(this.config.id, null);
      this.emitState();
      return;
    }

    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned to perform death recovery.');
    }

    if (action === 'run_back_command') {
      const cfg = this.config.deathRecovery ?? DEFAULT_DEATH_RECOVERY_CONFIG;
      const cmd = cfg.backCommand.replace(/[\r\n]/g, '').trim() || '/back';
      this.adapter.sendChat(cmd);
      this.appendLog('system', `Death Recovery sent command: ${cmd}`);
      return;
    }

    if (!this.lastDeath) {
      throw new Error('No death location has been recorded yet.');
    }
    if (this.config.edition !== 'java' || !this.adapter.gotoCoordinates) {
      throw new Error('Walk-back death recovery is supported on Java Edition bots only.');
    }

    const target = this.lastDeath;
    this.worldTaskActive = 'death_recovery';
    this.latestNavigation = {
      mode: 'death_recovery',
      targetLabel: `Death (${target.x}, ${target.y}, ${target.z})`,
    };
    this.appendLog(
      'system',
      `Death Recovery navigating back to (${target.x}, ${target.y}, ${target.z})...`
    );
    this.emitTelemetryNow();

    try {
      await this.adapter.gotoCoordinates(target.x, target.y, target.z, 'Death Location');
      this.appendLog('system', 'Arrived at recorded death coordinates.');
    } finally {
      this.worldTaskActive = 'idle';
      this.latestNavigation = this.adapter?.getNavigationState?.() ?? {
        mode: 'idle',
        targetLabel: null,
      };
      this.emitTelemetryNow();
    }
  }

  public async performStashAction(
    action: 'stash_now' | 'scan_nearest_chest'
  ): Promise<void> {
    if (!this.adapter || !this.adapter.isSpawned()) {
      throw new Error('Bot must be online and spawned.');
    }
    if (this.config.edition !== 'java') {
      throw new Error('Chest scanning and auto-stashing are supported on Java Edition bots only.');
    }

    if (action === 'scan_nearest_chest') {
      const found = this.adapter.findNearestChest?.(16);
      if (!found) {
        throw new Error('No chest, trapped chest, or barrel found within 16 blocks.');
      }
      const nextStash = {
        ...(this.config.stash ?? structuredClone(DEFAULT_STASH_CONFIG)),
        chestPos: found,
      };
      this.config = {
        ...this.config,
        stash: nextStash,
        updatedAt: new Date().toISOString(),
      };
      this.hooks.onPersistConfig(this.config);
      this.appendLog(
        'system',
        `Saved Stash Chest coordinates at (${found.x}, ${found.y}, ${found.z}).`
      );
      this.emitState();
      return;
    }

    const stashCfg = this.config.stash ?? DEFAULT_STASH_CONFIG;
    if (!stashCfg.chestPos) {
      throw new Error('Set a Stash Chest coordinate first (or click Scan Nearby Chest).');
    }
    if (!this.adapter.stashInventoryToChest) {
      throw new Error('Chest stashing is unavailable on this engine.');
    }

    const wasAfkRunning = this.afkController.isRunning();
    if (wasAfkRunning) this.afkController.stop();
    this.worldTaskActive = 'stash';
    this.latestNavigation = { mode: 'stashing', targetLabel: 'Stash Chest' };
    this.emitTelemetryNow();

    try {
      const res = await this.adapter.stashInventoryToChest(
        stashCfg.chestPos,
        stashCfg.keepItems ?? DEFAULT_STASH_CONFIG.keepItems
      );
      this.appendLog(
        'system',
        `Chest Stash complete: deposited ${res.depositedCount} item(s), kept ${res.skippedCount} protected item(s).`
      );

      if (stashCfg.returnToAnchorAfter && this.config.gearNav?.homeAnchor && this.adapter.gotoCoordinates) {
        const anchor = this.config.gearNav.homeAnchor;
        await this.adapter.gotoCoordinates(anchor.x, anchor.y, anchor.z, 'Home Anchor');
        this.appendLog('system', 'Returned to Home Anchor after stashing.');
      }
    } finally {
      this.worldTaskActive = 'idle';
      this.latestNavigation = this.adapter?.getNavigationState?.() ?? {
        mode: 'idle',
        targetLabel: null,
      };
      if (wasAfkRunning && this.config.afk.enabled && this.status === 'online') {
        this.afkController.start();
      }
      this.emitTelemetryNow();
    }
  }

  private appendLog(level: LogLevel, message: string, sender?: string): void {
    if (this.deleted) return;
    const entry: ConsoleLogEntry = {
      id: crypto.randomUUID(),
      botId: this.config.id,
      timestamp: new Date().toISOString(),
      level,
      message,
      sender,
    };
    this.logs.push(entry);
    if (this.logs.length > env.consoleBufferLimit) {
      this.logs.splice(0, this.logs.length - env.consoleBufferLimit);
    }
    this.lastActivityAt = entry.timestamp;
    this.hooks.onLog(entry);
  }

  private emitState(): void {
    if (!this.deleted) {
      this.hooks.onStateChange(this.getView());
    }
  }
}
