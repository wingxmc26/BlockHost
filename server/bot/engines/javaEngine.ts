import mineflayer, { type Bot } from 'mineflayer';
import { store } from '../../storage/store.ts';
import type { BotConfig, SupportedAfkFeatures } from '../../../src/shared/types.ts';
import type { BotEngineAdapter, EngineCallbacks, WalkDirection } from './types.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const EDIBLE_FOOD_NAMES = new Set([
  'cooked_beef',
  'cooked_porkchop',
  'golden_carrot',
  'cooked_mutton',
  'cooked_salmon',
  'cooked_chicken',
  'cooked_cod',
  'cooked_rabbit',
  'baked_potato',
  'bread',
  'pumpkin_pie',
  'apple',
  'golden_apple',
  'carrot',
  'melon_slice',
  'sweet_berries',
  'glow_berries',
  'cookie',
  'dried_kelp',
  'beetroot_soup',
  'mushroom_stew',
  'rabbit_stew',
  'honey_bottle',
]);

export const JAVA_SUPPORTED_AFK: SupportedAfkFeatures = {
  randomWalk: { supported: true },
  jump: { supported: true },
  sneak: { supported: true },
  lookAround: { supported: true },
  breakBlock: { supported: true },
};

export class JavaBotEngine implements BotEngineAdapter {
  private readonly config: BotConfig;
  private readonly callbacks: EngineCallbacks;
  private bot: Bot | null = null;
  private spawned = false;
  private disposed = false;
  private disconnectedNotified = false;

  constructor(config: BotConfig, callbacks: EngineCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public getSupportedAfkFeatures(): SupportedAfkFeatures {
    return JAVA_SUPPORTED_AFK;
  }

  public isSpawned(): boolean {
    return this.spawned && this.bot !== null && !this.disposed;
  }

  private notifyDisconnected(reason: string, isError: boolean): void {
    if (this.disposed || this.disconnectedNotified) return;
    this.disconnectedNotified = true;
    this.callbacks.onDisconnected(reason, isError);
  }

  public connect(): void {
    if (this.disposed) return;

    const cacheDir = store.getBotAuthCacheDir(this.config.profilesKey);
    const versionOption =
      this.config.mcVersion.trim().toLowerCase() === 'auto'
        ? undefined
        : this.config.mcVersion.trim();

    this.callbacks.onStatusChange('connecting');
    this.callbacks.onLog(
      'system',
      `Connecting to Java server ${this.config.serverIp}:${this.config.serverPort} as ${this.config.username} (${this.config.authMode} auth, version: ${versionOption ?? 'auto'})`
    );

    try {
      const botOptions: mineflayer.BotOptions & {
        onMsaCode?: (data: {
          user_code: string;
          verification_uri: string;
          message: string;
          expires_in: number;
        }) => void;
      } = {
        host: this.config.serverIp,
        port: this.config.serverPort,
        username: this.config.username,
        auth: this.config.authMode === 'microsoft' ? 'microsoft' : 'offline',
        profilesFolder: cacheDir,
        hideErrors: true,
        checkTimeoutInterval: 30000,
        respawn: this.config.safety?.autoRespawn ?? true,
        onMsaCode: (data) => {
          if (this.disposed) return;
          this.callbacks.onStatusChange('authenticating', 'Waiting for Microsoft sign-in');
          const expiresAt = new Date(Date.now() + (data.expires_in || 900) * 1000).toISOString();
          this.callbacks.onMsAuthPrompt({
            userCode: data.user_code,
            verificationUri: data.verification_uri,
            message: data.message,
            expiresAt,
          });
          this.callbacks.onLog(
            'system',
            `Microsoft Authentication Required: Visit ${data.verification_uri} and enter code ${data.user_code}`
          );
        },
      };

      if (versionOption) {
        botOptions.version = versionOption;
      }

      const bot = mineflayer.createBot(botOptions);
      this.bot = bot;

      bot.on('login', () => {
        if (this.disposed) return;
        this.callbacks.onMsAuthPrompt(null);
        this.callbacks.onLog('info', `Logged into Java server as ${bot.username}`);
      });

      bot.on('spawn', () => {
        if (this.disposed) return;
        this.spawned = true;
        this.callbacks.onMsAuthPrompt(null);
        this.callbacks.onStatusChange('online');
        this.callbacks.onTelemetry({
          position: bot.entity?.position
            ? {
                x: Number(bot.entity.position.x.toFixed(2)),
                y: Number(bot.entity.position.y.toFixed(2)),
                z: Number(bot.entity.position.z.toFixed(2)),
              }
            : null,
          health: typeof bot.health === 'number' ? Math.round(bot.health) : null,
          food: typeof bot.food === 'number' ? Math.round(bot.food) : null,
        });
        this.callbacks.onLog('system', `Spawned in world at ${this.formatPos(bot)}`);
      });

      bot.on('health', () => {
        if (this.disposed) return;
        this.callbacks.onTelemetry({
          health: typeof bot.health === 'number' ? Math.round(bot.health) : null,
          food: typeof bot.food === 'number' ? Math.round(bot.food) : null,
        });
      });

      bot.on('move', () => {
        if (this.disposed || !bot.entity?.position) return;
        this.callbacks.onTelemetry({
          position: {
            x: Number(bot.entity.position.x.toFixed(2)),
            y: Number(bot.entity.position.y.toFixed(2)),
            z: Number(bot.entity.position.z.toFixed(2)),
          },
        });
      });

      bot.on('death', () => {
        if (this.disposed) return;
        this.callbacks.onLog('warn', 'Bot died in-game; awaiting respawn.');
      });

      bot.on('messagestr', (message, position) => {
        if (this.disposed) return;
        const clean = message.trim();
        if (!clean) return;
        this.callbacks.onServerPromptText?.(clean);
        if (position === 'game_info') return; // skip noisy actionbar spam in console
        this.callbacks.onLog('chat', clean);
      });

      bot.on('title', (text: unknown) => {
        if (this.disposed) return;
        const readable = this.extractKickReason(text).trim();
        if (readable) {
          this.callbacks.onServerPromptText?.(readable);
        }
      });

      bot.on('kicked', (reason) => {
        if (this.disposed) return;
        const readable = this.extractKickReason(reason);
        this.callbacks.onServerPromptText?.(readable);
        this.callbacks.onLog('warn', `Kicked from server: ${readable}`);
      });

      bot.on('error', (err) => {
        if (this.disposed) return;
        const msg = err?.message || String(err);
        this.callbacks.onLog('error', `Java engine error: ${msg}`);
        if (!this.spawned) {
          this.cleanupBot();
          this.notifyDisconnected(msg, true);
        }
      });

      bot.on('end', (reason) => {
        if (this.disposed) return;
        const wasSpawned = this.spawned;
        this.cleanupBot();
        this.callbacks.onLog('warn', `Disconnected from Java server (${reason || 'connection closed'})`);
        this.notifyDisconnected(reason || 'Disconnected', !wasSpawned && reason === 'error');
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.callbacks.onLog('error', `Failed to initialize Java bot: ${msg}`);
      this.cleanupBot();
      this.notifyDisconnected(msg, true);
    }
  }

  public disconnect(reason = 'Stopped by user'): void {
    this.disposed = true;
    this.callbacks.onMsAuthPrompt(null);
    if (this.bot) {
      try {
        this.bot.clearControlStates();
      } catch {
        // ignore
      }
      try {
        this.bot.quit(reason);
      } catch {
        try {
          this.bot.end();
        } catch {
          // ignore
        }
      }
    }
    this.cleanupBot();
  }

  private cleanupBot(): void {
    this.spawned = false;
    if (this.bot) {
      try {
        this.bot.clearControlStates();
      } catch {
        // ignore
      }
      this.bot.removeAllListeners();
      this.bot = null;
    }
  }

  public sendChat(message: string): void {
    if (!this.bot || !this.spawned) {
      throw new Error('Bot must be online and spawned to send chat messages.');
    }
    this.bot.chat(message);
  }

  public async performWalk(direction: WalkDirection, durationMs: number): Promise<void> {
    if (!this.bot || !this.spawned) return;
    try {
      // Slight human-like yaw jitter before walking
      const yawJitter = (Math.random() - 0.5) * 0.8;
      await this.bot.look(this.bot.entity.yaw + yawJitter, this.bot.entity.pitch, false);
      this.bot.setControlState(direction, true);
      await sleep(durationMs);
    } finally {
      try {
        this.bot?.setControlState(direction, false);
      } catch {
        // ignore
      }
    }
  }

  public async performJump(): Promise<void> {
    if (!this.bot || !this.spawned) return;
    try {
      this.bot.setControlState('jump', true);
      await sleep(260);
    } finally {
      try {
        this.bot?.setControlState('jump', false);
      } catch {
        // ignore
      }
    }
  }

  public async performSneak(durationMs: number): Promise<void> {
    if (!this.bot || !this.spawned) return;
    try {
      this.bot.setControlState('sneak', true);
      await sleep(durationMs);
    } finally {
      try {
        this.bot?.setControlState('sneak', false);
      } catch {
        // ignore
      }
    }
  }

  public async performLook(yawDelta: number, pitchDelta: number): Promise<void> {
    if (!this.bot || !this.spawned || !this.bot.entity) return;
    const nextYaw = this.bot.entity.yaw + yawDelta;
    const rawPitch = this.bot.entity.pitch + pitchDelta;
    const clampedPitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, rawPitch));
    await this.bot.look(nextYaw, clampedPitch, false);
  }

  public async performBreakBlock(allowedBlocks: string[]): Promise<string | null> {
    if (!this.bot || !this.spawned || allowedBlocks.length === 0) return null;
    const allowedSet = new Set(allowedBlocks.map((b) => b.trim().toLowerCase()));
    const block = this.bot.findBlock({
      matching: (b) => Boolean(b && allowedSet.has(b.name.toLowerCase())),
      maxDistance: 4,
    });
    if (!block) return null;
    if (!this.bot.canDigBlock(block)) return null;

    await this.bot.lookAt(block.position.offset(0.5, 0.5, 0.5), false);
    await this.bot.dig(block, true);
    return block.name;
  }

  public async performAutoEat(): Promise<string | null> {
    if (!this.bot || !this.spawned || this.bot.food >= 16) return null;
    const foodItem = this.bot.inventory
      .items()
      .find((item) => EDIBLE_FOOD_NAMES.has(item.name.toLowerCase()));
    if (!foodItem) return null;
    await this.bot.equip(foodItem, 'hand');
    await this.bot.consume();
    return foodItem.name;
  }

  public respawn(): void {
    if (!this.bot) {
      throw new Error('Bot is not connected.');
    }
    this.bot.respawn();
  }

  public getPlayerNames(): string[] {
    if (!this.bot || !this.bot.players) return [];
    return Object.keys(this.bot.players);
  }

  private formatPos(bot: Bot): string {
    if (!bot.entity?.position) return 'unknown';
    const p = bot.entity.position;
    return `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
  }

  private extractComponentText(node: unknown): string {
    if (typeof node === 'string') return node;
    if (Array.isArray(node)) {
      return node.map((item) => this.extractComponentText(item)).join('');
    }
    if (node && typeof node === 'object') {
      const obj = node as { text?: unknown; translate?: unknown; extra?: unknown[] };
      let out = '';
      if (typeof obj.text === 'string') out += obj.text;
      else if (typeof obj.translate === 'string') out += obj.translate;
      if (Array.isArray(obj.extra)) {
        out += obj.extra.map((child) => this.extractComponentText(child)).join('');
      }
      return out || JSON.stringify(node);
    }
    return '';
  }

  private extractKickReason(reason: unknown): string {
    if (typeof reason === 'string') {
      try {
        const parsed = JSON.parse(reason) as unknown;
        return this.extractComponentText(parsed) || reason;
      } catch {
        return reason;
      }
    }
    if (reason && typeof reason === 'object') {
      return this.extractComponentText(reason);
    }
    return String(reason || 'Unknown reason');
  }
}
