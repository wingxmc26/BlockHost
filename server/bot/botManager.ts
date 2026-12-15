import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { env } from '../config/env.ts';
import { isValidDiscordWebhookUrl } from '../middleware/security.ts';
import { store } from '../storage/store.ts';
import { BotSession } from './botSession.ts';
import { dispatchDiscordWebhook } from './discordAlerts.ts';
import {
  DEFAULT_AFK_CONFIG,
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
  DEFAULT_RECONNECT_CONFIG,
  DEFAULT_SAFETY_CONFIG,
  DEFAULT_SCHEDULE_CONFIG,
  DEFAULT_STASH_CONFIG,
  type BotConfig,
  type BotView,
  type ConsoleLogEntry,
  type FleetBroadcastResultItem,
  type InGameAuthCommandFormat,
  type MacroStep,
} from '../../src/shared/types.ts';

export class BotManager extends EventEmitter {
  private sessions = new Map<string, BotSession>();

  public init(): void {
    const storedBots = store.getBots();
    for (const botConfig of storedBots) {
      this.registerSession(botConfig);
    }
    this.scheduleBootAutostart();
  }

  private scheduleBootAutostart(): void {
    const alwaysOnBots = Array.from(this.sessions.values()).filter(
      (session) => session.getConfig().alwaysOn
    );
    if (alwaysOnBots.length === 0) return;

    console.log(
      `[CraftRelay] Found ${alwaysOnBots.length} 24/7 Always-On bot(s). Initiating staggered auto-start...`
    );

    alwaysOnBots.forEach((session, index) => {
      const delayMs = 2500 + index * 2000;
      setTimeout(() => {
        try {
          if (session.getStatus() === 'offline' || session.getStatus() === 'crashed') {
            console.log(
              `[CraftRelay] [24/7 Autostart] Launching bot "${session.getConfig().name}" (${session.getConfig().serverIp}:${session.getConfig().serverPort})...`
            );
            session.start();
          }
        } catch (err) {
          console.error(
            `[CraftRelay] [24/7 Autostart] Failed to auto-start bot "${session.getConfig().name}":`,
            err
          );
        }
      }, delayMs).unref();
    });
  }

  private registerSession(config: BotConfig): BotSession {
    const session = new BotSession(config, {
      onStateChange: (view) => {
        this.emit('bot:state', view);
      },
      onTelemetryUpdate: (payload) => {
        this.emit('bot:telemetry', payload);
      },
      onLog: (entry) => {
        this.emit('bot:log', entry);
      },
      onLogsCleared: (botId) => {
        this.emit('bot:logs:cleared', { botId });
      },
      onPersistUptime: (botId, totalUptimeSeconds, lastActiveAt) => {
        const stored = store.getBotById(botId);
        if (stored) {
          stored.totalUptimeSeconds = totalUptimeSeconds;
          stored.lastActiveAt = lastActiveAt;
          void store.saveBot(stored);
        }
      },
      onPersistConfig: (updatedConfig) => {
        void store.saveBot(updatedConfig);
      },
    });
    this.sessions.set(config.id, session);
    return session;
  }

  public listBots(): BotView[] {
    const result: BotView[] = [];
    for (const session of this.sessions.values()) {
      result.push(session.getView());
    }
    return result.sort(
      (a, b) => Date.parse(b.config.createdAt) - Date.parse(a.config.createdAt)
    );
  }

  public getBot(botId: string): BotSession {
    const session = this.sessions.get(botId);
    if (!session) {
      throw new Error('Bot not found.');
    }
    return session;
  }

  public async createBot(input: {
    name: string;
    edition: BotConfig['edition'];
    connectionMode: BotConfig['connectionMode'];
    serverIp: string;
    serverPort: number;
    username: string;
    mcVersion: string;
    authMode: BotConfig['authMode'];
    notes?: string;
    afk?: BotConfig['afk'];
    reconnect?: BotConfig['reconnect'];
    schedule?: BotConfig['schedule'];
    autoCycle?: BotConfig['autoCycle'];
    inGameAuth?: Omit<BotConfig['inGameAuth'], 'hasPassword'> & { hasPassword?: boolean };
    automation?: BotConfig['automation'];
    safety?: BotConfig['safety'];
    chatAutomation?: BotConfig['chatAutomation'];
    proximityGuard?: BotConfig['proximityGuard'];
    gearNav?: BotConfig['gearNav'];
    alerts?: Omit<BotConfig['alerts'], 'hasCustomWebhook'> & { hasCustomWebhook?: boolean };
    scheduledCommands?: BotConfig['scheduledCommands'];
    farming?: BotConfig['farming'];
    stash?: BotConfig['stash'];
    macros?: BotConfig['macros'];
    deathRecovery?: BotConfig['deathRecovery'];
    playerActivity?: BotConfig['playerActivity'];
    alwaysOn?: boolean;
  }): Promise<BotView> {
    if (this.sessions.size >= env.maxGlobalBots) {
      throw new Error(`Server bot capacity reached (maximum ${env.maxGlobalBots} total bots).`);
    }

    const prefs = store.getPreferences();
    const now = new Date().toISOString();
    const botId = crypto.randomUUID();

    const config: BotConfig = {
      id: botId,
      name: input.name,
      edition: input.edition,
      connectionMode: input.connectionMode,
      serverIp: input.serverIp,
      serverPort: input.serverPort,
      username: input.username,
      mcVersion: input.mcVersion,
      authMode: input.authMode,
      profilesKey: `bot_${botId}`,
      afk: input.afk ? structuredClone(input.afk) : structuredClone(DEFAULT_AFK_CONFIG),
      reconnect: input.reconnect
        ? structuredClone(input.reconnect)
        : {
            ...DEFAULT_RECONNECT_CONFIG,
            enabled: prefs.defaultReconnectEnabled,
            delayMs: prefs.defaultReconnectDelayMs,
            maxAttempts: prefs.defaultMaxReconnectAttempts,
          },
      schedule: input.schedule
        ? structuredClone(input.schedule)
        : structuredClone(DEFAULT_SCHEDULE_CONFIG),
      autoCycle: input.autoCycle
        ? structuredClone(input.autoCycle)
        : structuredClone(DEFAULT_AUTO_CYCLE_CONFIG),
      inGameAuth: input.inGameAuth
        ? {
            ...structuredClone(DEFAULT_IN_GAME_AUTH_CONFIG),
            ...structuredClone(input.inGameAuth),
            hasPassword: false,
          }
        : structuredClone(DEFAULT_IN_GAME_AUTH_CONFIG),
      automation: input.automation
        ? structuredClone(input.automation)
        : structuredClone(DEFAULT_AUTOMATION_CONFIG),
      safety: input.safety
        ? structuredClone(input.safety)
        : structuredClone(DEFAULT_SAFETY_CONFIG),
      chatAutomation: input.chatAutomation
        ? structuredClone(input.chatAutomation)
        : structuredClone(DEFAULT_CHAT_AUTOMATION_CONFIG),
      proximityGuard: input.proximityGuard
        ? structuredClone(input.proximityGuard)
        : structuredClone(DEFAULT_PROXIMITY_GUARD_CONFIG),
      gearNav: input.gearNav
        ? structuredClone(input.gearNav)
        : structuredClone(DEFAULT_GEAR_NAV_CONFIG),
      alerts: input.alerts
        ? {
            ...structuredClone(DEFAULT_ALERT_CONFIG),
            ...structuredClone(input.alerts),
            hasCustomWebhook: false,
          }
        : structuredClone(DEFAULT_ALERT_CONFIG),
      scheduledCommands: input.scheduledCommands
        ? structuredClone(input.scheduledCommands)
        : [],
      farming: input.farming
        ? structuredClone(input.farming)
        : structuredClone(DEFAULT_FARMING_CONFIG),
      stash: input.stash
        ? structuredClone(input.stash)
        : structuredClone(DEFAULT_STASH_CONFIG),
      macros: input.macros ? structuredClone(input.macros) : [],
      deathRecovery: input.deathRecovery
        ? structuredClone(input.deathRecovery)
        : structuredClone(DEFAULT_DEATH_RECOVERY_CONFIG),
      playerActivity: input.playerActivity
        ? structuredClone(input.playerActivity)
        : structuredClone(DEFAULT_PLAYER_ACTIVITY_CONFIG),
      alwaysOn:
        typeof input.alwaysOn === 'boolean'
          ? input.alwaysOn
          : (prefs.defaultAlwaysOn ?? true),
      notes: input.notes ?? '',
      totalUptimeSeconds: 0,
      lastActiveAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await store.saveBot(config);
    const session = this.registerSession(config);
    const view = session.getView();
    this.emit('bot:state', view);
    return view;
  }

  public async updateBot(
    botId: string,
    patch: Partial<
      Pick<
        BotConfig,
        | 'name'
        | 'edition'
        | 'connectionMode'
        | 'serverIp'
        | 'serverPort'
        | 'username'
        | 'mcVersion'
        | 'authMode'
        | 'notes'
        | 'afk'
        | 'reconnect'
        | 'schedule'
        | 'autoCycle'
        | 'automation'
        | 'safety'
        | 'chatAutomation'
        | 'proximityGuard'
        | 'gearNav'
        | 'scheduledCommands'
        | 'farming'
        | 'stash'
        | 'macros'
        | 'deathRecovery'
        | 'playerActivity'
        | 'alwaysOn'
      > & {
        inGameAuth?: Omit<BotConfig['inGameAuth'], 'hasPassword'> & { hasPassword?: boolean };
        alerts?: Omit<BotConfig['alerts'], 'hasCustomWebhook'> & { hasCustomWebhook?: boolean };
      }
    >
  ): Promise<BotView> {
    const session = this.getBot(botId);
    const current = session.getConfig();

    const connectionFieldChanged =
      (patch.edition !== undefined && patch.edition !== current.edition) ||
      (patch.connectionMode !== undefined && patch.connectionMode !== current.connectionMode) ||
      (patch.serverIp !== undefined && patch.serverIp !== current.serverIp) ||
      (patch.serverPort !== undefined && patch.serverPort !== current.serverPort) ||
      (patch.username !== undefined && patch.username !== current.username) ||
      (patch.mcVersion !== undefined && patch.mcVersion !== current.mcVersion) ||
      (patch.authMode !== undefined && patch.authMode !== current.authMode);

    if (connectionFieldChanged && session.getStatus() !== 'offline' && session.getStatus() !== 'crashed') {
      throw new Error('Stop the bot before modifying server connection or authentication settings.');
    }

    const currentInGameAuth = current.inGameAuth ?? structuredClone(DEFAULT_IN_GAME_AUTH_CONFIG);
    const nextInGameAuth = patch.inGameAuth
      ? {
          ...currentInGameAuth,
          ...structuredClone(patch.inGameAuth),
          hasPassword: store.hasInGamePassword(botId),
        }
      : {
          ...currentInGameAuth,
          hasPassword: store.hasInGamePassword(botId),
        };

    const currentAlerts = current.alerts ?? structuredClone(DEFAULT_ALERT_CONFIG);
    const nextAlerts = patch.alerts
      ? {
          ...currentAlerts,
          ...structuredClone(patch.alerts),
          hasCustomWebhook: store.hasBotDiscordWebhook(botId),
        }
      : {
          ...currentAlerts,
          hasCustomWebhook: store.hasBotDiscordWebhook(botId),
        };

    const updated: BotConfig = {
      ...current,
      ...patch,
      afk: patch.afk ? structuredClone(patch.afk) : current.afk,
      reconnect: patch.reconnect ? structuredClone(patch.reconnect) : current.reconnect,
      schedule: patch.schedule ? structuredClone(patch.schedule) : current.schedule,
      autoCycle: patch.autoCycle ? structuredClone(patch.autoCycle) : current.autoCycle,
      inGameAuth: nextInGameAuth,
      automation: patch.automation ? structuredClone(patch.automation) : current.automation,
      safety: patch.safety ? structuredClone(patch.safety) : current.safety,
      chatAutomation: patch.chatAutomation
        ? structuredClone(patch.chatAutomation)
        : current.chatAutomation ?? structuredClone(DEFAULT_CHAT_AUTOMATION_CONFIG),
      proximityGuard: patch.proximityGuard
        ? structuredClone(patch.proximityGuard)
        : current.proximityGuard ?? structuredClone(DEFAULT_PROXIMITY_GUARD_CONFIG),
      gearNav: patch.gearNav
        ? structuredClone(patch.gearNav)
        : current.gearNav ?? structuredClone(DEFAULT_GEAR_NAV_CONFIG),
      alerts: nextAlerts,
      scheduledCommands: patch.scheduledCommands
        ? structuredClone(patch.scheduledCommands)
        : current.scheduledCommands ?? [],
      farming: patch.farming
        ? structuredClone(patch.farming)
        : current.farming ?? structuredClone(DEFAULT_FARMING_CONFIG),
      stash: patch.stash
        ? structuredClone(patch.stash)
        : current.stash ?? structuredClone(DEFAULT_STASH_CONFIG),
      macros: patch.macros ? structuredClone(patch.macros) : current.macros ?? [],
      deathRecovery: patch.deathRecovery
        ? structuredClone(patch.deathRecovery)
        : current.deathRecovery ?? structuredClone(DEFAULT_DEATH_RECOVERY_CONFIG),
      playerActivity: patch.playerActivity
        ? structuredClone(patch.playerActivity)
        : current.playerActivity ?? structuredClone(DEFAULT_PLAYER_ACTIVITY_CONFIG),
      alwaysOn: patch.alwaysOn !== undefined ? patch.alwaysOn : current.alwaysOn ?? true,
      updatedAt: new Date().toISOString(),
    };

    await store.saveBot(updated);
    session.updateConfig(updated);
    return session.getView();
  }

  public async handleDiscordWebhookAction(
    botId: string,
    payload: { mode: 'save'; webhookUrl: string } | { mode: 'clear' }
  ): Promise<BotView> {
    const session = this.getBot(botId);
    const current = session.getConfig();
    if (payload.mode === 'save') {
      await store.setBotDiscordWebhook(botId, payload.webhookUrl.trim());
    } else {
      await store.clearBotDiscordWebhook(botId);
    }
    const updated: BotConfig = {
      ...current,
      alerts: {
        ...(current.alerts ?? structuredClone(DEFAULT_ALERT_CONFIG)),
        hasCustomWebhook: store.hasBotDiscordWebhook(botId),
      },
      updatedAt: new Date().toISOString(),
    };
    await store.saveBot(updated);
    session.updateConfig(updated);
    return session.getView();
  }

  public async testBotDiscordWebhook(botId: string, overrideUrl?: string): Promise<void> {
    const config = this.getBot(botId).getConfig();
    const alerts = config.alerts ?? DEFAULT_ALERT_CONFIG;
    const url =
      overrideUrl?.trim() ||
      store.getBotDiscordWebhook(botId) ||
      (alerts.useGlobalWebhook ? store.getGlobalDiscordWebhook() : null);

    if (!url || !isValidDiscordWebhookUrl(url)) {
      throw new Error('No valid custom or global Discord Webhook URL is configured for this bot.');
    }

    await dispatchDiscordWebhook(url, {
      botName: config.name,
      serverEndpoint: `${config.serverIp}:${config.serverPort}`,
      event: {
        kind: 'test',
        title: 'CraftRelay Bot Alert Test',
        description: `Discord alerts verified for **${config.name}** (${config.username}).`,
      },
    });
  }

  public async handleInGameAuthAction(
    botId: string,
    payload:
      | { mode: 'save_password'; password: string }
      | { mode: 'clear_password' }
      | {
          mode: 'respond';
          action: 'login' | 'register';
          password: string;
          savePassword: boolean;
          commandFormat?: InGameAuthCommandFormat;
        }
  ): Promise<BotView> {
    const session = this.getBot(botId);
    const current = session.getConfig();
    const currentInGameAuth = current.inGameAuth ?? structuredClone(DEFAULT_IN_GAME_AUTH_CONFIG);

    if (payload.mode === 'save_password') {
      await store.setInGamePassword(botId, payload.password);
    } else if (payload.mode === 'clear_password') {
      await store.clearInGamePassword(botId);
    } else if (payload.mode === 'respond') {
      if (payload.savePassword) {
        await store.setInGamePassword(botId, payload.password);
      }
      session.submitInGameAuth(payload.action, payload.password, payload.commandFormat);
    }

    const updated: BotConfig = {
      ...current,
      inGameAuth: {
        ...currentInGameAuth,
        hasPassword: store.hasInGamePassword(botId),
      },
      updatedAt: new Date().toISOString(),
    };
    await store.saveBot(updated);
    session.updateConfig(updated);
    return session.getView();
  }

  public async deleteBot(botId: string): Promise<void> {
    const session = this.getBot(botId);
    const profilesKey = session.getConfig().profilesKey;
    session.markDeleted();
    this.sessions.delete(botId);
    await store.deleteBot(botId);
    store.clearBotAuthCache(profilesKey);
    this.emit('bot:deleted', { botId });
  }

  public clearAuthCache(botId: string): BotView {
    const session = this.getBot(botId);
    if (session.getStatus() !== 'offline' && session.getStatus() !== 'crashed') {
      throw new Error('Stop the bot before clearing cached Microsoft credentials.');
    }
    store.clearBotAuthCache(session.getConfig().profilesKey);
    const view = session.getView();
    this.emit('bot:state', view);
    return view;
  }

  public startBot(botId: string): BotView {
    const session = this.getBot(botId);
    session.start();
    return session.getView();
  }

  public stopBot(botId: string): BotView {
    const session = this.getBot(botId);
    session.stop('Stopped by user');
    return session.getView();
  }

  public restartBot(botId: string): BotView {
    const session = this.getBot(botId);
    session.restart();
    return session.getView();
  }

  public async cloneBot(botId: string): Promise<BotView> {
    const source = this.getBot(botId).getConfig();
    const copyName = `${source.name} (Copy)`.slice(0, 48);
    return this.createBot({
      name: copyName,
      edition: source.edition,
      connectionMode: source.connectionMode,
      serverIp: source.serverIp,
      serverPort: source.serverPort,
      username: source.username,
      mcVersion: source.mcVersion,
      authMode: source.authMode,
      notes: source.notes,
      afk: source.afk,
      reconnect: source.reconnect,
      schedule: { ...source.schedule, enabled: false },
      autoCycle: source.autoCycle,
      inGameAuth: { ...source.inGameAuth, hasPassword: false },
      automation: source.automation,
      safety: source.safety,
      chatAutomation: source.chatAutomation,
      proximityGuard: source.proximityGuard,
      gearNav: source.gearNav,
      alerts: {
        ...(source.alerts ?? DEFAULT_ALERT_CONFIG),
        hasCustomWebhook: false,
      },
      scheduledCommands: (source.scheduledCommands ?? []).map((rule) => ({
        ...structuredClone(rule),
        lastRunAt: null,
        lastWindowKey: null,
      })),
      farming: source.farming ?? structuredClone(DEFAULT_FARMING_CONFIG),
      stash: source.stash ?? structuredClone(DEFAULT_STASH_CONFIG),
      macros: source.macros ?? [],
      deathRecovery: source.deathRecovery ?? structuredClone(DEFAULT_DEATH_RECOVERY_CONFIG),
      playerActivity: source.playerActivity ?? structuredClone(DEFAULT_PLAYER_ACTIVITY_CONFIG),
      alwaysOn: source.alwaysOn ?? true,
    });
  }

  public startAllBots(): BotView[] {
    const views: BotView[] = [];
    for (const session of this.sessions.values()) {
      const status = session.getStatus();
      if (status === 'offline' || status === 'crashed') {
        session.start();
      }
      views.push(session.getView());
    }
    return views;
  }

  public stopAllBots(): BotView[] {
    const views: BotView[] = [];
    for (const session of this.sessions.values()) {
      const status = session.getStatus();
      if (status !== 'offline' && status !== 'crashed') {
        session.stop('Bulk stop requested by user');
      }
      views.push(session.getView());
    }
    return views;
  }

  public async navigateBot(
    botId: string,
    payload:
      | { action: 'goto'; x: number; y: number; z: number }
      | { action: 'follow'; username: string }
      | { action: 'sethome' }
      | { action: 'home' }
      | { action: 'stop' }
  ): Promise<BotView> {
    const session = this.getBot(botId);
    await session.performNavigationAction(payload);
    return session.getView();
  }

  public async inventoryAction(
    botId: string,
    payload:
      | { action: 'equip_best' }
      | { action: 'drop_junk' }
      | { action: 'drop_slot'; slot: number }
  ): Promise<BotView> {
    const session = this.getBot(botId);
    await session.performInventoryAction(payload);
    return session.getView();
  }

  public runScheduledCommandNow(botId: string, ruleId: string): BotView {
    const session = this.getBot(botId);
    session.runScheduledCommandNow(ruleId);
    return session.getView();
  }

  public runMacro(botId: string, macroId: string): BotView {
    const session = this.getBot(botId);
    session.runMacroById(macroId);
    return session.getView();
  }

  public async stashAction(
    botId: string,
    action: 'stash_now' | 'scan_nearest_chest'
  ): Promise<BotView> {
    const session = this.getBot(botId);
    await session.performStashAction(action);
    return session.getView();
  }

  public async deathRecoveryAction(
    botId: string,
    action: 'walk_back' | 'run_back_command' | 'clear'
  ): Promise<BotView> {
    const session = this.getBot(botId);
    await session.performDeathRecoveryAction(action);
    return session.getView();
  }

  public broadcastFleet(payload: {
    botIds: string[];
    mode: 'command' | 'macro';
    command?: string;
    macroName?: string;
    steps?: MacroStep[];
    staggerMs: number;
  }): FleetBroadcastResultItem[] {
    if (payload.mode === 'command' && !payload.command?.trim()) {
      throw new Error('Command text is required for fleet command broadcast.');
    }
    if (payload.mode === 'macro' && (!payload.steps || payload.steps.length === 0)) {
      throw new Error('At least one macro step is required for fleet macro broadcast.');
    }

    const uniqueBotIds = Array.from(new Set(payload.botIds));
    const stagger = Math.max(200, Math.min(15000, payload.staggerMs));
    const results: FleetBroadcastResultItem[] = [];
    let dispatchIndex = 0;

    for (const botId of uniqueBotIds) {
      const session = this.sessions.get(botId);
      if (!session) {
        results.push({
          botId,
          botName: botId,
          status: 'error',
          detail: 'Bot not found.',
        });
        continue;
      }

      const name = session.getConfig().name;
      if (session.getStatus() !== 'online') {
        results.push({
          botId,
          botName: name,
          status: 'skipped_offline',
          detail: `Skipped (bot is ${session.getStatus()}).`,
        });
        continue;
      }

      const delayMs = dispatchIndex * stagger;
      dispatchIndex += 1;

      const execute = () => {
        try {
          if (session.getStatus() !== 'online') return;
          if (payload.mode === 'command' && payload.command) {
            session.sendChat(payload.command.trim());
          } else if (payload.mode === 'macro' && payload.steps) {
            session.runMacro({
              name: payload.macroName?.trim() || 'Fleet Sync Macro',
              steps: payload.steps,
            });
          }
        } catch {
          // transient send failures already logged inside session
        }
      };

      if (delayMs === 0) {
        try {
          execute();
          results.push({
            botId,
            botName: name,
            status: 'dispatched',
            detail:
              payload.mode === 'command'
                ? `Sent "${payload.command?.trim()}"`
                : `Started macro (${payload.steps?.length ?? 0} steps)`,
          });
        } catch (err) {
          results.push({
            botId,
            botName: name,
            status: 'error',
            detail: err instanceof Error ? err.message : 'Failed to dispatch.',
          });
        }
      } else {
        setTimeout(execute, delayMs);
        results.push({
          botId,
          botName: name,
          status: 'queued',
          detail: `Queued (+${(delayMs / 1000).toFixed(1)}s stagger)`,
        });
      }
    }

    return results;
  }

  public sendChat(botId: string, message: string): void {
    const session = this.getBot(botId);
    session.sendChat(message);
  }

  public async runCommand(botId: string, command: string): Promise<void> {
    const session = this.getBot(botId);
    await session.executeCommand(command);
  }

  public getLogs(botId: string): ConsoleLogEntry[] {
    const session = this.getBot(botId);
    return session.getLogs();
  }

  public clearLogs(botId: string): void {
    const session = this.getBot(botId);
    session.clearLogs();
  }

  public shutdownAll(): void {
    for (const session of this.sessions.values()) {
      session.stop('Server shutting down', true);
    }
  }
}

export const botManager = new BotManager();
