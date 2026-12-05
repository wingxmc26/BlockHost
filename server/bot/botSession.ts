import crypto from 'node:crypto';
import { env } from '../config/env.ts';
import { store } from '../storage/store.ts';
import { AfkController } from './afkController.ts';
import { BEDROCK_SUPPORTED_AFK, BedrockBotEngine } from './engines/bedrockEngine.ts';
import { JAVA_SUPPORTED_AFK, JavaBotEngine } from './engines/javaEngine.ts';
import type { BotEngineAdapter } from './engines/types.ts';
import {
  buildAuthCommand,
  detectServerAuthSignal,
  maskAuthCommand,
} from './inGameAuthHelper.ts';
import { evaluateSchedule } from './scheduleHelper.ts';
import {
  DEFAULT_AUTOMATION_CONFIG,
  DEFAULT_IN_GAME_AUTH_CONFIG,
  DEFAULT_SAFETY_CONFIG,
  type BotConfig,
  type BotRuntimeState,
  type BotStatus,
  type BotView,
  type ConsoleLogEntry,
  type InGameAuthCommandFormat,
  type InGameAuthPhase,
  type InGameAuthPrompt,
  type LogLevel,
  type MsAuthPrompt,
} from '../../src/shared/types.ts';

interface SessionHooks {
  onStateChange: (view: BotView) => void;
  onLog: (entry: ConsoleLogEntry) => void;
  onLogsCleared: (botId: string) => void;
  onPersistUptime: (botId: string, totalUptimeSeconds: number, lastActiveAt: string | null) => void;
}

export class BotSession {
  private config: BotConfig;
  private readonly hooks: SessionHooks;
  private adapter: BotEngineAdapter | null = null;
  private afkController: AfkController;
  private status: BotStatus = 'offline';
  private statusDetail: string | null = null;

  // Continuous session uptime vs incremental persistence tracker
  private sessionStartedAtMs: number | null = null;
  private lastUptimeFlushedAtMs: number | null = null;

  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;
  private joinDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private leaveDelayTimer: ReturnType<typeof setTimeout> | null = null;
  private autoLeaveTimer: ReturnType<typeof setTimeout> | null = null;
  private rejoinTimer: ReturnType<typeof setTimeout> | null = null;
  private scheduleInterval: ReturnType<typeof setInterval> | null = null;
  private uptimeSyncInterval: ReturnType<typeof setInterval> | null = null;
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
  private logs: ConsoleLogEntry[] = [];

  constructor(config: BotConfig, hooks: SessionHooks) {
    this.config = config;
    this.hooks = hooks;
    this.lastActivityAt = config.lastActiveAt;
    this.afkController = new AfkController(
      config.afk,
      () => this.adapter,
      (level, message) => this.appendLog(level, message)
    );
    this.syncScheduleWatcher();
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
    this.performImmediateStop('Bot deleted');
  }

  public updateConfig(next: BotConfig): void {
    const scheduleChanged =
      JSON.stringify(this.config.schedule) !== JSON.stringify(next.schedule);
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

    // If user clicks Stop during a scheduled active window, don't auto-relaunch in that same window
    const evalRes = evaluateSchedule(this.config.schedule);
    if (evalRes.shouldStart && evalRes.windowKey) {
      this.suppressedScheduleKey = evalRes.windowKey;
    }

    // If already waiting in a leave delay, clicking stop again forces immediate stop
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
    this.playerPosition = null;
    this.health = null;
    this.food = null;
    this.msAuthPrompt = null;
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
          'Available bot commands: help, status, pos, players, jump, sneak, look, afk <start|stop|status>, respawn, reconnect, clear'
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
          this.reconnectAttempts = 0;
          this.lastError = null;
          this.lastActivityAt = new Date(now).toISOString();
          this.inGameAuthAttempts = 0;
          this.wrongPasswordBlocked = false;
          this.inGameAuthPrompt = null;
          this.postAuthExecutedThisSession = false;
          this.autoEatInFlight = false;
          this.startUptimeSync();
          this.scheduleAutoLeaveIfEnabled();
          this.startPostSpawnAuthCheck();
        } else if (detail) {
          this.lastDisconnectReason = detail;
        }
        this.emitState();
      },
      onMsAuthPrompt: (prompt: MsAuthPrompt | null) => {
        if (this.deleted) return;
        this.msAuthPrompt = prompt;
        this.emitState();
      },
      onTelemetry: (data: {
        position?: { x: number; y: number; z: number } | null;
        health?: number | null;
        food?: number | null;
      }) => {
        if (this.deleted) return;
        if (data.position !== undefined) this.playerPosition = data.position;
        if (data.health !== undefined) this.health = data.health;
        if (data.food !== undefined) this.food = data.food;
        this.handleTelemetrySafety(data.health, data.food);
        this.emitState();
      },
      onServerPromptText: (text: string) => {
        this.handleServerPromptText(text);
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
      this.emitState();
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
    this.flushLiveUptime(true);
    this.afkController.stop();
    this.adapter = null;
    this.sessionStartedAtMs = null;
    this.lastUptimeFlushedAtMs = null;
    this.playerPosition = null;
    this.health = null;
    this.food = null;
    this.msAuthPrompt = null;
    this.resetInGameAuthRuntime();
    this.autoLeaveAtMs = null;
    this.lastDisconnectReason = reason;
    if (isError) {
      this.lastError = reason;
    }

    const { enabled, delayMs, maxAttempts, backoffMultiplier } = this.config.reconnect;
    if (enabled && (maxAttempts === 0 || this.reconnectAttempts < maxAttempts)) {
      this.reconnectAttempts += 1;
      const computedDelay = Math.min(
        300000,
        Math.round(delayMs * Math.pow(backoffMultiplier, Math.max(0, this.reconnectAttempts - 1)))
      );
      this.status = 'reconnecting';
      this.statusDetail = `Attempt ${this.reconnectAttempts}${maxAttempts > 0 ? `/${maxAttempts}` : ''}`;
      this.nextActionAtMs = Date.now() + computedDelay;
      this.appendLog(
        'system',
        `Scheduling auto-reconnect attempt ${this.reconnectAttempts}${maxAttempts > 0 ? `/${maxAttempts}` : ''} in ${(computedDelay / 1000).toFixed(1)}s...`
      );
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
      if (enabled && maxAttempts > 0 && this.reconnectAttempts >= maxAttempts) {
        this.appendLog(
          'error',
          `Auto-reconnect exhausted (${maxAttempts} attempts). Bot marked ${this.status}.`
        );
      }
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
      // In start-only modes, only trigger once per windowKey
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
      // Pause periodic auto-chat while waiting for in-game auth prompt resolution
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

    // 'register' (first-time join) or 'login'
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
          // Fallback release in case server does not print an explicit success message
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
