import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.ts';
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
  type DeathRecord,
  type PlayerActivityEvent,
  type UserPreferences,
} from '../../src/shared/types.ts';

export interface StoredData {
  bots: BotConfig[];
  preferences: UserPreferences;
  inGameSecrets: Record<string, string>;
  globalDiscordWebhook?: string;
  botDiscordWebhooks?: Record<string, string>;
  playerActivityByBot?: Record<string, PlayerActivityEvent[]>;
  lastDeathByBot?: Record<string, DeathRecord>;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  defaultAlwaysOn: true,
  defaultReconnectEnabled: true,
  defaultReconnectDelayMs: 8000,
  defaultMaxReconnectAttempts: 0,
  consoleAutoScroll: true,
  consoleTimestamps: true,
};

class PersistentStore {
  private readonly dbPath: string;
  private writeQueue: Promise<void> = Promise.resolve();
  private state: StoredData = {
    bots: [],
    preferences: { ...DEFAULT_USER_PREFERENCES },
    inGameSecrets: {},
    globalDiscordWebhook: '',
    botDiscordWebhooks: {},
    playerActivityByBot: {},
    lastDeathByBot: {},
  };

  constructor() {
    this.dbPath = path.join(env.dataDir, 'craftrelay-store.json');
  }

  public init(): void {
    fs.mkdirSync(env.dataDir, { recursive: true });
    fs.mkdirSync(env.authCacheDir, { recursive: true });

    if (fs.existsSync(this.dbPath)) {
      try {
        const raw = fs.readFileSync(this.dbPath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<StoredData> & {
          preferences?: UserPreferences | Record<string, UserPreferences>;
        };
        const rawPrefs = parsed.preferences;
        let resolvedPrefs: UserPreferences = { ...DEFAULT_USER_PREFERENCES };
        if (rawPrefs && typeof rawPrefs === 'object') {
          if ('defaultReconnectEnabled' in rawPrefs) {
            resolvedPrefs = { ...DEFAULT_USER_PREFERENCES, ...(rawPrefs as UserPreferences) };
          } else {
            const firstEntry = Object.values(rawPrefs as Record<string, UserPreferences>)[0];
            if (firstEntry && typeof firstEntry === 'object') {
              resolvedPrefs = { ...DEFAULT_USER_PREFERENCES, ...firstEntry };
            }
          }
        }
        const rawSecrets =
          parsed.inGameSecrets && typeof parsed.inGameSecrets === 'object'
            ? (parsed.inGameSecrets as Record<string, string>)
            : {};
        const rawGlobalWebhook =
          typeof parsed.globalDiscordWebhook === 'string' ? parsed.globalDiscordWebhook : '';
        const rawBotWebhooks =
          parsed.botDiscordWebhooks && typeof parsed.botDiscordWebhooks === 'object'
            ? (parsed.botDiscordWebhooks as Record<string, string>)
            : {};

        let hadMigration = false;
        if (resolvedPrefs.defaultMaxReconnectAttempts === 5) {
          resolvedPrefs.defaultMaxReconnectAttempts = 0;
          hadMigration = true;
        }

        const normalizedBots: BotConfig[] = Array.isArray(parsed.bots)
          ? parsed.bots.map((b) => {
              const rawReconnect = b.reconnect ?? structuredClone(DEFAULT_RECONNECT_CONFIG);
              const maxAttempts =
                typeof rawReconnect.maxAttempts === 'number' && rawReconnect.maxAttempts === 5
                  ? 0
                  : (rawReconnect.maxAttempts ?? 0);
              if (rawReconnect.maxAttempts === 5 || rawReconnect.maxAttempts === undefined) {
                hadMigration = true;
              }
              const alwaysOn = typeof b.alwaysOn === 'boolean' ? b.alwaysOn : true;
              if (typeof b.alwaysOn !== 'boolean') {
                hadMigration = true;
              }

              return {
                ...b,
                afk: b.afk ?? structuredClone(DEFAULT_AFK_CONFIG),
                reconnect: {
                  ...rawReconnect,
                  maxAttempts,
                  smartJitter: rawReconnect.smartJitter ?? true,
                },
                schedule: b.schedule ?? structuredClone(DEFAULT_SCHEDULE_CONFIG),
                autoCycle: b.autoCycle ?? structuredClone(DEFAULT_AUTO_CYCLE_CONFIG),
                inGameAuth: {
                  ...(structuredClone(DEFAULT_IN_GAME_AUTH_CONFIG)),
                  ...(b.inGameAuth ?? {}),
                  hasPassword: Boolean(rawSecrets[b.id]),
                },
                automation: {
                  ...(structuredClone(DEFAULT_AUTOMATION_CONFIG)),
                  ...(b.automation ?? {}),
                },
                safety: {
                  ...(structuredClone(DEFAULT_SAFETY_CONFIG)),
                  ...(b.safety ?? {}),
                },
                chatAutomation: {
                  ...(structuredClone(DEFAULT_CHAT_AUTOMATION_CONFIG)),
                  ...(b.chatAutomation ?? {}),
                },
                proximityGuard: {
                  ...(structuredClone(DEFAULT_PROXIMITY_GUARD_CONFIG)),
                  ...(b.proximityGuard ?? {}),
                },
                gearNav: {
                  ...(structuredClone(DEFAULT_GEAR_NAV_CONFIG)),
                  ...(b.gearNav ?? {}),
                },
                alerts: {
                  ...(structuredClone(DEFAULT_ALERT_CONFIG)),
                  ...(b.alerts ?? {}),
                  hasCustomWebhook: Boolean(rawBotWebhooks[b.id]),
                },
                scheduledCommands: Array.isArray(b.scheduledCommands) ? b.scheduledCommands : [],
                farming: {
                  autoFish: {
                    ...DEFAULT_FARMING_CONFIG.autoFish,
                    ...(b.farming?.autoFish ?? {}),
                  },
                  mobGrinder: {
                    ...DEFAULT_FARMING_CONFIG.mobGrinder,
                    ...(b.farming?.mobGrinder ?? {}),
                  },
                },
                stash: {
                  ...structuredClone(DEFAULT_STASH_CONFIG),
                  ...(b.stash ?? {}),
                },
                macros: Array.isArray(b.macros) ? b.macros : [],
                deathRecovery: {
                  ...DEFAULT_DEATH_RECOVERY_CONFIG,
                  ...(b.deathRecovery ?? {}),
                },
                playerActivity: {
                  ...structuredClone(DEFAULT_PLAYER_ACTIVITY_CONFIG),
                  ...(b.playerActivity ?? {}),
                },
                alwaysOn,
              };
            })
          : [];

        const rawPlayerActivity =
          parsed.playerActivityByBot && typeof parsed.playerActivityByBot === 'object'
            ? (parsed.playerActivityByBot as Record<string, PlayerActivityEvent[]>)
            : {};
        const rawLastDeath =
          parsed.lastDeathByBot && typeof parsed.lastDeathByBot === 'object'
            ? (parsed.lastDeathByBot as Record<string, DeathRecord>)
            : {};

        this.state = {
          bots: normalizedBots,
          preferences: resolvedPrefs,
          inGameSecrets: { ...rawSecrets },
          globalDiscordWebhook: rawGlobalWebhook,
          botDiscordWebhooks: { ...rawBotWebhooks },
          playerActivityByBot: { ...rawPlayerActivity },
          lastDeathByBot: { ...rawLastDeath },
        };

        if (hadMigration) {
          this.flushSync();
        }
      } catch (err) {
        console.error('[Store] Failed to parse existing store file; starting fresh backup.', err);
        const backupPath = `${this.dbPath}.corrupt.${Date.now()}`;
        try {
          fs.copyFileSync(this.dbPath, backupPath);
        } catch {
          // ignore backup failure
        }
      }
    } else {
      this.flushSync();
    }
  }

  private flushSync(): void {
    const tmpPath = `${this.dbPath}.tmp.${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(this.state, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.dbPath);
  }

  private scheduleFlush(): Promise<void> {
    this.writeQueue = this.writeQueue.then(async () => {
      const tmpPath = `${this.dbPath}.tmp.${process.pid}.${Date.now()}`;
      await fsp.writeFile(tmpPath, JSON.stringify(this.state, null, 2), { mode: 0o600 });
      await fsp.rename(tmpPath, this.dbPath);
    });
    return this.writeQueue;
  }

  public getBots(): BotConfig[] {
    return this.state.bots;
  }

  public getBotById(id: string): BotConfig | undefined {
    return this.state.bots.find((b) => b.id === id);
  }

  public async saveBot(bot: BotConfig): Promise<void> {
    const idx = this.state.bots.findIndex((b) => b.id === bot.id);
    if (idx >= 0) {
      this.state.bots[idx] = bot;
    } else {
      this.state.bots.push(bot);
    }
    await this.scheduleFlush();
  }

  public async deleteBot(botId: string): Promise<boolean> {
    const before = this.state.bots.length;
    this.state.bots = this.state.bots.filter((b) => b.id !== botId);
    delete this.state.inGameSecrets[botId];
    if (this.state.botDiscordWebhooks) {
      delete this.state.botDiscordWebhooks[botId];
    }
    if (this.state.playerActivityByBot) {
      delete this.state.playerActivityByBot[botId];
    }
    if (this.state.lastDeathByBot) {
      delete this.state.lastDeathByBot[botId];
    }
    if (this.state.bots.length !== before) {
      await this.scheduleFlush();
      return true;
    }
    return false;
  }

  public getPlayerActivity(botId: string): PlayerActivityEvent[] {
    return this.state.playerActivityByBot?.[botId] ?? [];
  }

  public async savePlayerActivity(botId: string, events: PlayerActivityEvent[]): Promise<void> {
    if (!this.state.playerActivityByBot) {
      this.state.playerActivityByBot = {};
    }
    this.state.playerActivityByBot[botId] = events.slice(-250);
    await this.scheduleFlush();
  }

  public getLastDeath(botId: string): DeathRecord | null {
    return this.state.lastDeathByBot?.[botId] ?? null;
  }

  public async saveLastDeath(botId: string, record: DeathRecord | null): Promise<void> {
    if (!this.state.lastDeathByBot) {
      this.state.lastDeathByBot = {};
    }
    if (record) {
      this.state.lastDeathByBot[botId] = record;
    } else {
      delete this.state.lastDeathByBot[botId];
    }
    await this.scheduleFlush();
  }

  public getInGamePassword(botId: string): string | null {
    const pw = this.state.inGameSecrets[botId];
    return typeof pw === 'string' && pw.length > 0 ? pw : null;
  }

  public hasInGamePassword(botId: string): boolean {
    return this.getInGamePassword(botId) !== null;
  }

  public async setInGamePassword(botId: string, password: string): Promise<void> {
    this.state.inGameSecrets[botId] = password;
    await this.scheduleFlush();
  }

  public async clearInGamePassword(botId: string): Promise<void> {
    if (botId in this.state.inGameSecrets) {
      delete this.state.inGameSecrets[botId];
      await this.scheduleFlush();
    }
  }

  public getGlobalDiscordWebhook(): string | null {
    const url = this.state.globalDiscordWebhook;
    return typeof url === 'string' && url.length > 0 ? url : null;
  }

  public hasGlobalDiscordWebhook(): boolean {
    return this.getGlobalDiscordWebhook() !== null;
  }

  public async setGlobalDiscordWebhook(url: string): Promise<void> {
    this.state.globalDiscordWebhook = url;
    await this.scheduleFlush();
  }

  public async clearGlobalDiscordWebhook(): Promise<void> {
    this.state.globalDiscordWebhook = '';
    await this.scheduleFlush();
  }

  public getBotDiscordWebhook(botId: string): string | null {
    const url = this.state.botDiscordWebhooks?.[botId];
    return typeof url === 'string' && url.length > 0 ? url : null;
  }

  public hasBotDiscordWebhook(botId: string): boolean {
    return this.getBotDiscordWebhook(botId) !== null;
  }

  public async setBotDiscordWebhook(botId: string, url: string): Promise<void> {
    if (!this.state.botDiscordWebhooks) {
      this.state.botDiscordWebhooks = {};
    }
    this.state.botDiscordWebhooks[botId] = url;
    await this.scheduleFlush();
  }

  public async clearBotDiscordWebhook(botId: string): Promise<void> {
    if (this.state.botDiscordWebhooks && botId in this.state.botDiscordWebhooks) {
      delete this.state.botDiscordWebhooks[botId];
      await this.scheduleFlush();
    }
  }

  public getPreferences(): UserPreferences {
    return {
      ...(this.state.preferences ?? DEFAULT_USER_PREFERENCES),
      hasGlobalDiscordWebhook: this.hasGlobalDiscordWebhook(),
    };
  }

  public async setPreferences(prefs: UserPreferences): Promise<void> {
    const { hasGlobalDiscordWebhook: _ignored, ...clean } = prefs;
    this.state.preferences = clean;
    await this.scheduleFlush();
  }

  public getBotAuthCacheDir(profilesKey: string): string {
    const safeKey = profilesKey.replace(/[^a-zA-Z0-9_-]/g, '');
    const resolved = path.resolve(env.authCacheDir, safeKey);
    if (!resolved.startsWith(env.authCacheDir + path.sep)) {
      throw new Error('Invalid auth cache path');
    }
    fs.mkdirSync(resolved, { recursive: true, mode: 0o700 });
    return resolved;
  }

  public hasBotAuthCache(profilesKey: string): boolean {
    try {
      const dir = this.getBotAuthCacheDir(profilesKey);
      const files = fs.readdirSync(dir);
      return files.some((f) => f.endsWith('.json'));
    } catch {
      return false;
    }
  }

  public clearBotAuthCache(profilesKey: string): void {
    try {
      const safeKey = profilesKey.replace(/[^a-zA-Z0-9_-]/g, '');
      const resolved = path.resolve(env.authCacheDir, safeKey);
      if (resolved.startsWith(env.authCacheDir + path.sep) && fs.existsSync(resolved)) {
        fs.rmSync(resolved, { recursive: true, force: true });
      }
    } catch {
      // ignore cleanup failure
    }
  }
}

export const store = new PersistentStore();
