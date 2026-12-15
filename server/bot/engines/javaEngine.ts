import dns from 'node:dns';
import net from 'node:net';
import mineflayer, { type Bot } from 'mineflayer';
import pathfinderPkg from 'mineflayer-pathfinder';
import { store } from '../../storage/store.ts';
import type {
  AutoFishConfig,
  BotConfig,
  DeathRecord,
  HomeAnchorPoint,
  InventorySlotItem,
  InventorySnapshot,
  MobGrinderConfig,
  NavigationState,
  RadarEntity,
  RadarSnapshot,
  SupportedAfkFeatures,
} from '../../../src/shared/types.ts';
import { formatEngineError, type BotEngineAdapter, type EngineCallbacks, type WalkDirection } from './types.ts';

const { pathfinder, Movements, goals } = pathfinderPkg;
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

const ARMOR_SLOTS: Array<{
  dest: 'head' | 'torso' | 'legs' | 'feet';
  slotIndex: number;
  suffixes: string[];
}> = [
  { dest: 'head', slotIndex: 5, suffixes: ['_helmet', 'turtle_helmet'] },
  { dest: 'torso', slotIndex: 6, suffixes: ['_chestplate'] },
  { dest: 'legs', slotIndex: 7, suffixes: ['_leggings'] },
  { dest: 'feet', slotIndex: 8, suffixes: ['_boots'] },
];

function getArmorTierRank(itemName: string): number {
  const lower = itemName.toLowerCase();
  if (lower.startsWith('netherite_')) return 6;
  if (lower.startsWith('diamond_')) return 5;
  if (lower.startsWith('iron_') || lower === 'turtle_helmet') return 4;
  if (lower.startsWith('chainmail_')) return 3;
  if (lower.startsWith('golden_')) return 2;
  if (lower.startsWith('leather_')) return 1;
  return 0;
}

const HOSTILE_MOB_NAMES = new Set([
  'zombie',
  'skeleton',
  'creeper',
  'spider',
  'cave_spider',
  'enderman',
  'witch',
  'slime',
  'drowned',
  'husk',
  'stray',
  'phantom',
  'pillager',
  'vindicator',
  'evoker',
  'ravager',
  'blaze',
  'ghast',
  'magma_cube',
  'wither_skeleton',
  'piglin_brute',
  'hoglin',
  'warden',
  'breeze',
  'guardian',
  'elder_guardian',
  'shulker',
  'silverfish',
  'endermite',
  'vex',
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
  private pathfinderLoaded = false;
  private navigationState: NavigationState = { mode: 'idle', targetLabel: null };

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

  public getNavigationState(): NavigationState {
    return this.navigationState;
  }

  public getCurrentPosition(): { x: number; y: number; z: number } | null {
    if (!this.bot || !this.spawned || !this.bot.entity?.position) return null;
    const p = this.bot.entity.position;
    return {
      x: Number(p.x.toFixed(2)),
      y: Number(p.y.toFixed(2)),
      z: Number(p.z.toFixed(2)),
    };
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

      // Ensure IPv4 socket connection is preferred to prevent AggregateError on cloud hosts (Railway, VPS)
      // where dual-stack DNS returns unreachable IPv6 addresses before IPv4
      (botOptions as unknown as { connect: (client: unknown) => void }).connect = (client: any) => {
        const rawHost = this.config.serverIp.trim();
        const rawPort = Number(this.config.serverPort) || 25565;

        const connectSocket = (targetHost: string, targetPort: number) => {
          const socket = net.connect({
            host: targetHost,
            port: targetPort,
            family: 4,
          });
          client.setSocket(socket);
        };

        if (rawPort === 25565 && net.isIP(rawHost) === 0 && rawHost !== 'localhost') {
          dns.resolveSrv(`_minecraft._tcp.${rawHost}`, (err, addresses) => {
            if (!err && addresses && addresses.length > 0) {
              connectSocket(addresses[0].name, addresses[0].port);
            } else {
              connectSocket(rawHost, rawPort);
            }
          });
        } else {
          connectSocket(rawHost, rawPort);
        }
      };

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
        if (!this.pathfinderLoaded) {
          try {
            bot.loadPlugin(pathfinder);
            const movements = new Movements(bot);
            movements.allowSprinting = true;
            bot.pathfinder.setMovements(movements);
            this.pathfinderLoaded = true;
          } catch {
            // Non-fatal if pathfinder movements fail to initialize on edge custom servers
          }
        }
        this.callbacks.onMsAuthPrompt(null);
        this.callbacks.onStatusChange('online');
        this.callbacks.onTelemetry({
          position: this.getCurrentPosition(),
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
        const pos = this.getCurrentPosition() ?? { x: 0, y: 64, z: 0 };
        const record: DeathRecord = {
          x: pos.x,
          y: pos.y,
          z: pos.z,
          dimension: String(bot.game?.dimension ?? 'overworld'),
          diedAt: new Date().toISOString(),
          cause: 'Died in-game',
        };
        this.navigationState = { mode: 'idle', targetLabel: null };
        this.callbacks.onLog(
          'warn',
          `Bot died at (${record.x}, ${record.y}, ${record.z}) in ${record.dimension}; awaiting respawn.`
        );
        this.callbacks.onDeath?.(record);
      });

      bot.on('playerJoined', (player) => {
        if (this.disposed || !this.spawned) return;
        if (player?.username) {
          this.callbacks.onPlayerJoined?.(player.username);
        }
      });

      bot.on('playerLeft', (player) => {
        if (this.disposed || !this.spawned) return;
        if (player?.username) {
          this.callbacks.onPlayerLeft?.(player.username);
        }
      });

      bot.on('messagestr', (message, position) => {
        if (this.disposed) return;
        const clean = message.trim();
        if (!clean) return;
        this.callbacks.onServerPromptText?.(clean);
        if (position === 'game_info') return;
        this.callbacks.onChatMessage?.(clean);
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
        const msg = formatEngineError(err);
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
      const msg = formatEngineError(err);
      this.callbacks.onLog('error', `Failed to initialize Java bot: ${msg}`);
      this.cleanupBot();
      this.notifyDisconnected(msg, true);
    }
  }

  public disconnect(reason = 'Stopped by user'): void {
    this.disposed = true;
    this.navigationState = { mode: 'idle', targetLabel: null };
    this.callbacks.onMsAuthPrompt(null);
    if (this.bot) {
      try {
        this.bot.pathfinder?.stop();
      } catch {
        // ignore
      }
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
    this.pathfinderLoaded = false;
    this.navigationState = { mode: 'idle', targetLabel: null };
    if (this.bot) {
      try {
        this.bot.pathfinder?.stop();
      } catch {
        // ignore
      }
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
    if (!this.bot || !this.spawned || this.navigationState.mode !== 'idle') return;
    try {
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
    if (!this.bot || !this.spawned || !this.bot.entity || this.navigationState.mode !== 'idle') {
      return;
    }
    const nextYaw = this.bot.entity.yaw + yawDelta;
    const rawPitch = this.bot.entity.pitch + pitchDelta;
    const clampedPitch = Math.max(-Math.PI / 3, Math.min(Math.PI / 3, rawPitch));
    await this.bot.look(nextYaw, clampedPitch, false);
  }

  public async performBreakBlock(allowedBlocks: string[]): Promise<string | null> {
    if (!this.bot || !this.spawned || allowedBlocks.length === 0 || this.navigationState.mode !== 'idle') {
      return null;
    }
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

  public getRadarSnapshot(trustedPlayers: string[]): RadarSnapshot | null {
    if (!this.bot || !this.spawned || !this.bot.entity?.position) return null;
    const selfPos = this.bot.entity.position;
    const trustedSet = new Set(trustedPlayers.map((p) => p.trim().toLowerCase()));
    const entities: RadarEntity[] = [];

    for (const entity of Object.values(this.bot.entities)) {
      if (!entity || entity === this.bot.entity || !entity.position) continue;
      const dx = entity.position.x - selfPos.x;
      const dy = entity.position.y - selfPos.y;
      const dz = entity.position.z - selfPos.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > 64) continue;

      const entityType = String(entity.type || '').toLowerCase();
      let kind: RadarEntity['kind'] | null = null;
      let name = '';
      if (entityType === 'player') {
        kind = 'player';
        name = entity.username || 'Player';
      } else if (
        entityType === 'hostile' ||
        entity.kind === 'Hostile mobs' ||
        (entity.name && HOSTILE_MOB_NAMES.has(entity.name.toLowerCase()))
      ) {
        kind = 'hostile';
        name = entity.displayName || entity.name || 'Hostile';
      } else if (
        entityType === 'mob' ||
        entityType === 'animal' ||
        entityType === 'passive' ||
        entityType === 'water_creature'
      ) {
        kind = 'passive';
        name = entity.displayName || entity.name || 'Mob';
      }

      if (!kind) continue;

      entities.push({
        id: String(entity.id),
        name,
        kind,
        x: Number(entity.position.x.toFixed(1)),
        y: Number(entity.position.y.toFixed(1)),
        z: Number(entity.position.z.toFixed(1)),
        dx: Number(dx.toFixed(1)),
        dz: Number(dz.toFixed(1)),
        distance: Number(distance.toFixed(1)),
        whitelisted: kind === 'player' && trustedSet.has(name.toLowerCase()),
      });
    }

    entities.sort((a, b) => a.distance - b.distance);

    return {
      supported: true,
      updatedAt: new Date().toISOString(),
      yaw: Number((this.bot.entity.yaw ?? 0).toFixed(3)),
      position: this.getCurrentPosition(),
      entities: entities.slice(0, 32),
    };
  }

  public getInventorySnapshot(): InventorySnapshot | null {
    if (!this.bot || !this.spawned || !this.bot.inventory) return null;

    const toSlotItem = (raw: (typeof this.bot.inventory.slots)[number]): InventorySlotItem | null => {
      if (!raw) return null;
      let durabilityPct: number | null = null;
      const withDurability = raw as unknown as {
        maxDurability?: number;
        durabilityUsed?: number;
      };
      if (
        typeof withDurability.maxDurability === 'number' &&
        withDurability.maxDurability > 0 &&
        typeof withDurability.durabilityUsed === 'number'
      ) {
        durabilityPct = Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((withDurability.maxDurability - withDurability.durabilityUsed) /
                withDurability.maxDurability) *
                100
            )
          )
        );
      }
      return {
        slot: raw.slot,
        name: raw.name,
        displayName: raw.displayName || raw.name,
        count: raw.count,
        durabilityPct,
      };
    };

    const slots = this.bot.inventory.slots;
    const items: InventorySlotItem[] = [];
    for (let i = 9; i <= 44; i++) {
      const converted = toSlotItem(slots[i]);
      if (converted) items.push(converted);
    }

    return {
      supported: true,
      updatedAt: new Date().toISOString(),
      armor: {
        head: toSlotItem(slots[5]),
        chest: toSlotItem(slots[6]),
        legs: toSlotItem(slots[7]),
        feet: toSlotItem(slots[8]),
        offhand: toSlotItem(slots[45]),
      },
      items,
    };
  }

  public async equipBestGear(options: { autoArmor: boolean; autoTotem: boolean }): Promise<string[]> {
    if (!this.bot || !this.spawned) {
      throw new Error('Bot must be online to equip gear.');
    }
    const equipped: string[] = [];
    const bagItems = this.bot.inventory.items();

    if (options.autoArmor) {
      for (const armorSlot of ARMOR_SLOTS) {
        const current = this.bot.inventory.slots[armorSlot.slotIndex];
        const currentRank = current ? getArmorTierRank(current.name) : 0;

        let bestCandidate = null as (typeof bagItems)[number] | null;
        let bestRank = currentRank;

        for (const item of bagItems) {
          const lower = item.name.toLowerCase();
          if (!armorSlot.suffixes.some((s) => lower.endsWith(s))) continue;
          const rank = getArmorTierRank(lower);
          if (rank > bestRank) {
            bestRank = rank;
            bestCandidate = item;
          }
        }

        if (bestCandidate) {
          await this.bot.equip(bestCandidate, armorSlot.dest);
          equipped.push(bestCandidate.name);
        }
      }
    }

    if (options.autoTotem) {
      const offhand = this.bot.inventory.slots[45];
      if (offhand?.name.toLowerCase() !== 'totem_of_undying') {
        const totem = bagItems.find((item) => item.name.toLowerCase() === 'totem_of_undying');
        if (totem) {
          await this.bot.equip(totem, 'off-hand');
          equipped.push('totem_of_undying');
        }
      }
    }

    return equipped;
  }

  public async dropJunkItems(junkNames: string[]): Promise<number> {
    if (!this.bot || !this.spawned) {
      throw new Error('Bot must be online to drop items.');
    }
    const junkSet = new Set(junkNames.map((n) => n.trim().toLowerCase()).filter(Boolean));
    if (junkSet.size === 0) return 0;

    let droppedCount = 0;
    const bagItems = this.bot.inventory.items();
    for (const item of bagItems) {
      if (junkSet.has(item.name.toLowerCase())) {
        await this.bot.tossStack(item);
        droppedCount += item.count;
      }
    }
    return droppedCount;
  }

  public async dropSlot(slot: number): Promise<string | null> {
    if (!this.bot || !this.spawned) {
      throw new Error('Bot must be online to drop items.');
    }
    const item = this.bot.inventory.slots[slot];
    if (!item) return null;
    await this.bot.tossStack(item);
    return item.name;
  }

  public isInsideAnchorRadius(anchor: HomeAnchorPoint, maxDriftBlocks: number): boolean {
    if (!this.bot || !this.spawned || !this.bot.entity?.position) return true;
    const p = this.bot.entity.position;
    const dist = Math.hypot(p.x - anchor.x, p.y - anchor.y, p.z - anchor.z);
    return dist <= maxDriftBlocks;
  }

  public async gotoCoordinates(x: number, y: number, z: number, label?: string): Promise<void> {
    if (!this.bot || !this.spawned || !this.bot.pathfinder) {
      throw new Error('Java pathfinder is not ready yet.');
    }
    this.navigationState = {
      mode: label ? 'returning_home' : 'goto',
      targetLabel: label ?? `(${x}, ${y}, ${z})`,
    };
    const goal = new goals.GoalNear(x, y, z, 1);
    try {
      await this.bot.pathfinder.goto(goal);
    } finally {
      this.navigationState = { mode: 'idle', targetLabel: null };
    }
  }

  public async followPlayer(username: string): Promise<void> {
    if (!this.bot || !this.spawned || !this.bot.pathfinder) {
      throw new Error('Java pathfinder is not ready yet.');
    }
    const targetPlayer = Object.values(this.bot.players).find(
      (p) => p.username.toLowerCase() === username.trim().toLowerCase()
    );
    if (!targetPlayer?.entity) {
      throw new Error(`Player "${username}" is not visible nearby.`);
    }
    this.navigationState = {
      mode: 'follow',
      targetLabel: targetPlayer.username,
    };
    this.bot.pathfinder.setGoal(new goals.GoalFollow(targetPlayer.entity, 2), true);
  }

  public stopNavigation(): void {
    this.navigationState = { mode: 'idle', targetLabel: null };
    try {
      this.bot?.pathfinder?.stop();
      this.bot?.pathfinder?.setGoal(null);
    } catch {
      // ignore
    }
  }

  public getFreeInventorySlots(): number {
    if (!this.bot || !this.spawned || !this.bot.inventory) return 0;
    let empty = 0;
    for (let i = 9; i <= 44; i++) {
      if (!this.bot.inventory.slots[i]) empty += 1;
    }
    return empty;
  }

  public async performFishCycle(options: AutoFishConfig): Promise<boolean> {
    if (!this.bot || !this.spawned) return false;
    const held = this.bot.heldItem;
    if (!held || held.name.toLowerCase() !== 'fishing_rod') {
      if (!options.autoEquipRod) return false;
      const rod = this.bot.inventory.items().find((i) => i.name.toLowerCase() === 'fishing_rod');
      if (!rod) return false;
      await this.bot.equip(rod, 'hand');
    }

    const timeoutMs = Math.max(10, options.reelTimeoutSec || 35) * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      await Promise.race([
        this.bot.fish(),
        new Promise<void>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('fish_timeout')), timeoutMs);
        }),
      ]);
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === 'fish_timeout') {
        try {
          this.bot.activateItem();
        } catch {
          // ignore reel reset failure
        }
      }
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public async performGrindAttack(options: MobGrinderConfig): Promise<string | null> {
    if (!this.bot || !this.spawned || !this.bot.entity?.position) return null;
    const me = this.bot.entity.position;
    const radius = Math.max(2, Math.min(10, options.radiusBlocks || 4.5));
    const whitelistSet = new Set(
      (options.targetWhitelist ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean)
    );

    const candidates = Object.values(this.bot.entities).filter((entity) => {
      if (!entity || entity === this.bot?.entity) return false;
      if (entity.type === 'player' || entity.type === 'object' || entity.type === 'orb') return false;
      if (!entity.position) return false;
      const dist = entity.position.distanceTo(me);
      if (dist > radius) return false;

      const rawName = (entity.name ?? '').toLowerCase();
      if (!rawName || rawName === 'armor_stand' || rawName === 'item' || rawName === 'experience_orb') {
        return false;
      }

      if (options.targetMode === 'hostile') {
        return HOSTILE_MOB_NAMES.has(rawName);
      }
      if (options.targetMode === 'whitelist') {
        return whitelistSet.has(rawName);
      }
      return entity.type === 'mob' || HOSTILE_MOB_NAMES.has(rawName);
    });

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => a.position.distanceTo(me) - b.position.distanceTo(me));
    const target = candidates[0];

    if (options.useSwordSlot) {
      const held = this.bot.heldItem;
      if (!held || !held.name.toLowerCase().endsWith('_sword')) {
        const swords = this.bot.inventory
          .items()
          .filter((item) => item.name.toLowerCase().endsWith('_sword'));
        if (swords.length > 0) {
          swords.sort((a, b) => getArmorTierRank(b.name) - getArmorTierRank(a.name));
          await this.bot.equip(swords[0], 'hand');
        }
      }
    }

    await this.bot.lookAt(target.position.offset(0, (target.height || 1.6) * 0.6, 0), true);
    this.bot.attack(target);
    return target.name || 'mob';
  }

  public findNearestChest(maxDistance = 16): HomeAnchorPoint | null {
    if (!this.bot || !this.spawned) return null;
    const block = this.bot.findBlock({
      matching: (b) =>
        b?.name === 'chest' || b?.name === 'trapped_chest' || b?.name === 'barrel',
      maxDistance,
    });
    if (!block) return null;
    return {
      x: block.position.x,
      y: block.position.y,
      z: block.position.z,
    };
  }

  public async stashInventoryToChest(
    chestPos: HomeAnchorPoint,
    keepItems: string[]
  ): Promise<{ depositedCount: number; skippedCount: number }> {
    if (!this.bot || !this.spawned || !this.bot.pathfinder) {
      throw new Error('Java pathfinder is not ready for chest stashing.');
    }

    this.navigationState = {
      mode: 'stashing',
      targetLabel: `Chest (${Math.round(chestPos.x)}, ${Math.round(chestPos.y)}, ${Math.round(chestPos.z)})`,
    };

    try {
      await this.bot.pathfinder.goto(new goals.GoalNear(chestPos.x, chestPos.y, chestPos.z, 2));
      const chestBlock =
        this.bot.findBlock({
          matching: (b) =>
            (b?.name === 'chest' || b?.name === 'trapped_chest' || b?.name === 'barrel') &&
            Math.hypot(
              b.position.x - chestPos.x,
              b.position.y - chestPos.y,
              b.position.z - chestPos.z
            ) <= 2.5,
          maxDistance: 6,
        }) ?? null;

      if (!chestBlock) {
        throw new Error(
          `No chest/barrel found at (${chestPos.x}, ${chestPos.y}, ${chestPos.z}).`
        );
      }

      const container = await this.bot.openContainer(chestBlock);
      const keepSet = new Set(keepItems.map((i) => i.trim().toLowerCase()).filter(Boolean));
      let depositedCount = 0;
      let skippedCount = 0;

      try {
        const bagItems = this.bot.inventory.items();
        for (const item of bagItems) {
          const lower = item.name.toLowerCase();
          if (keepSet.has(lower)) {
            skippedCount += item.count;
            continue;
          }
          try {
            await container.deposit(item.type, item.metadata, item.count);
            depositedCount += item.count;
          } catch {
            // Chest might be full or slot rejected
            break;
          }
        }
      } finally {
        container.close();
      }

      return { depositedCount, skippedCount };
    } finally {
      this.navigationState = { mode: 'idle', targetLabel: null };
    }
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
