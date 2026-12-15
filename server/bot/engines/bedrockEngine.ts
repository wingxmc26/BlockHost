import bedrock, { type Client } from 'bedrock-protocol';
import { store } from '../../storage/store.ts';
import type {
  BotConfig,
  InventorySnapshot,
  NavigationState,
  RadarSnapshot,
  SupportedAfkFeatures,
} from '../../../src/shared/types.ts';
import { formatEngineError, type BotEngineAdapter, type EngineCallbacks, type WalkDirection } from './types.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export const BEDROCK_SUPPORTED_AFK: SupportedAfkFeatures = {
  randomWalk: {
    supported: true,
    reason: 'Uses protocol-level movement packets when spawned (no client pathfinding).',
  },
  jump: {
    supported: true,
    reason: 'Sends Bedrock jump motion packet / player animation.',
  },
  sneak: {
    supported: true,
    reason: 'Toggles Bedrock player sneak action packets.',
  },
  lookAround: {
    supported: true,
    reason: 'Updates yaw/pitch via move_player packet.',
  },
  breakBlock: {
    supported: false,
    reason:
      'Block breaking requires full chunk/world state parsing (supported on Java Edition via Mineflayer; unavailable in packet-level Bedrock Protocol).',
  },
};

export class BedrockBotEngine implements BotEngineAdapter {
  private readonly config: BotConfig;
  private readonly callbacks: EngineCallbacks;
  private client: Client | null = null;
  private spawned = false;
  private disposed = false;
  private disconnectedNotified = false;
  private runtimeEntityId: bigint | number | null = null;
  private position: { x: number; y: number; z: number } | null = null;
  private yaw = 0;
  private pitch = 0;
  private playerNames = new Set<string>();

  constructor(config: BotConfig, callbacks: EngineCallbacks) {
    this.config = config;
    this.callbacks = callbacks;
  }

  public getSupportedAfkFeatures(): SupportedAfkFeatures {
    return BEDROCK_SUPPORTED_AFK;
  }

  public isSpawned(): boolean {
    return this.spawned && this.client !== null && !this.disposed;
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

    const modeLabel =
      this.config.connectionMode === 'geyser_bedrock' ? 'Bedrock via Geyser/Floodgate' : 'Native Bedrock';

    this.callbacks.onStatusChange('connecting');
    this.callbacks.onLog(
      'system',
      `Connecting (${modeLabel}) to ${this.config.serverIp}:${this.config.serverPort} as ${this.config.username} (${this.config.authMode} auth, version: ${versionOption ?? 'auto'})`
    );

    try {
      const options: bedrock.ClientOptions = {
        host: this.config.serverIp,
        port: this.config.serverPort,
        username: this.config.username,
        offline: this.config.authMode === 'offline',
        profilesFolder: cacheDir,
        connectTimeout: 15000,
        pingTimeout: 5000,
        skipPing: false,
        followPort: true,
        conLog: () => {
          // Suppress noisy raw bedrock-protocol stdout logs; structured events go to bot console
        },
        onMsaCode: (data) => {
          if (this.disposed) return;
          this.callbacks.onStatusChange('authenticating', 'Waiting for Microsoft/Xbox Live sign-in');
          const expiresAt = new Date(Date.now() + (data.expires_in || 900) * 1000).toISOString();
          this.callbacks.onMsAuthPrompt({
            userCode: data.user_code,
            verificationUri: data.verification_uri,
            message: data.message,
            expiresAt,
          });
          this.callbacks.onLog(
            'system',
            `Microsoft / Xbox Live Auth Required: Visit ${data.verification_uri} and enter code ${data.user_code}`
          );
        },
      };

      if (versionOption) {
        options.version = versionOption;
      }

      const client = bedrock.createClient(options);
      this.client = client;

      client.on('join', () => {
        if (this.disposed) return;
        this.callbacks.onMsAuthPrompt(null);
        this.callbacks.onLog('info', `Authenticated and joined Bedrock server as ${this.config.username}`);
      });

      client.on('start_game', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        if (packet.runtime_entity_id !== undefined) {
          this.runtimeEntityId = packet.runtime_entity_id as bigint | number;
        }
        const pos = packet.player_position as { x?: number; y?: number; z?: number } | undefined;
        if (pos && typeof pos.x === 'number' && typeof pos.y === 'number' && typeof pos.z === 'number') {
          this.position = {
            x: Number(pos.x.toFixed(2)),
            y: Number(pos.y.toFixed(2)),
            z: Number(pos.z.toFixed(2)),
          };
          this.callbacks.onTelemetry({ position: this.position });
        }
      });

      client.on('spawn', () => {
        if (this.disposed) return;
        this.spawned = true;
        this.callbacks.onMsAuthPrompt(null);
        this.callbacks.onStatusChange('online');
        const posLabel = this.position
          ? `(${this.position.x}, ${this.position.y}, ${this.position.z})`
          : 'world spawn';
        this.callbacks.onLog('system', `Bedrock client spawned at ${posLabel}`);
      });

      client.on('death_info', () => {
        if (this.disposed) return;
        const p = this.position ?? { x: 0, y: 64, z: 0 };
        this.callbacks.onDeath?.({
          x: p.x,
          y: p.y,
          z: p.z,
          dimension: 'bedrock',
          diedAt: new Date().toISOString(),
          cause: 'Died in-game',
        });
        this.callbacks.onLog('warn', 'Bedrock bot died in-game.');
        if (this.config.safety?.autoRespawn ?? true) {
          setTimeout(() => {
            if (!this.disposed && this.client) {
              try {
                this.respawn();
                this.callbacks.onLog('system', 'Auto-respawn packet sent.');
              } catch {
                // ignore if server handles respawn automatically
              }
            }
          }, 900);
        }
      });

      client.on('move_player', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        if (
          this.runtimeEntityId !== null &&
          packet.runtime_id !== undefined &&
          String(packet.runtime_id) === String(this.runtimeEntityId)
        ) {
          const pos = packet.position as { x?: number; y?: number; z?: number } | undefined;
          if (pos && typeof pos.x === 'number' && typeof pos.y === 'number' && typeof pos.z === 'number') {
            this.position = {
              x: Number(pos.x.toFixed(2)),
              y: Number(pos.y.toFixed(2)),
              z: Number(pos.z.toFixed(2)),
            };
            this.callbacks.onTelemetry({ position: this.position });
          }
          if (typeof packet.yaw === 'number') this.yaw = packet.yaw;
          if (typeof packet.pitch === 'number') this.pitch = packet.pitch;
        }
      });

      client.on('player_list', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        try {
          const records = packet.records as { type?: string; records?: Array<{ username?: string }> } | undefined;
          if (records?.records && Array.isArray(records.records)) {
            if (records.type === 'add') {
              for (const r of records.records) {
                if (r.username) {
                  const isNew = !this.playerNames.has(r.username);
                  this.playerNames.add(r.username);
                  if (isNew && this.spawned) {
                    this.callbacks.onPlayerJoined?.(r.username);
                  }
                }
              }
            } else if (records.type === 'remove') {
              for (const r of records.records) {
                if (r.username) {
                  const existed = this.playerNames.has(r.username);
                  this.playerNames.delete(r.username);
                  if (existed && this.spawned) {
                    this.callbacks.onPlayerLeft?.(r.username);
                  }
                }
              }
            }
          }
        } catch {
          // ignore malformed player_list
        }
      });

      client.on('text', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        const msg = typeof packet.message === 'string' ? packet.message.trim() : '';
        if (!msg) return;
        const source = typeof packet.source_name === 'string' && packet.source_name.trim()
          ? packet.source_name.trim()
          : undefined;
        const formatted = source ? `<${source}> ${msg}` : msg;
        this.callbacks.onServerPromptText?.(formatted);
        this.callbacks.onChatMessage?.(formatted);
        this.callbacks.onLog('chat', formatted, source);
      });

      client.on('set_title', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        const titleText = typeof packet.text === 'string' ? packet.text.trim() : '';
        if (titleText) {
          this.callbacks.onServerPromptText?.(titleText);
        }
      });

      client.on('kick', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        const reason = typeof packet.message === 'string' ? packet.message : JSON.stringify(packet);
        this.callbacks.onServerPromptText?.(reason);
        this.callbacks.onLog('warn', `Kicked from Bedrock server: ${reason}`);
      });

      client.on('disconnect', (packet: Record<string, unknown>) => {
        if (this.disposed) return;
        const reason = typeof packet?.message === 'string' ? packet.message : 'Disconnected by server';
        this.callbacks.onServerPromptText?.(reason);
        this.callbacks.onLog('warn', `Bedrock server disconnected: ${reason}`);
      });

      client.on('error', (err: Error) => {
        if (this.disposed) return;
        const msg = formatEngineError(err);
        this.callbacks.onLog('error', `Bedrock engine error: ${msg}`);
        if (!this.spawned) {
          this.cleanupClient();
          this.notifyDisconnected(msg, true);
        }
      });

      client.on('close', () => {
        if (this.disposed) return;
        const wasSpawned = this.spawned;
        this.cleanupClient();
        this.callbacks.onLog('warn', 'Bedrock connection closed.');
        this.notifyDisconnected('Connection closed', !wasSpawned);
      });
    } catch (err) {
      const msg = formatEngineError(err);
      this.callbacks.onLog('error', `Failed to initialize Bedrock client: ${msg}`);
      this.cleanupClient();
      this.notifyDisconnected(msg, true);
    }
  }

  public disconnect(_reason = 'Stopped by user'): void {
    this.disposed = true;
    this.callbacks.onMsAuthPrompt(null);
    if (this.client) {
      try {
        this.client.disconnect();
      } catch {
        // ignore
      }
      try {
        this.client.close();
      } catch {
        // ignore
      }
    }
    this.cleanupClient();
  }

  private cleanupClient(): void {
    this.spawned = false;
    this.runtimeEntityId = null;
    this.playerNames.clear();
    if (this.client) {
      this.client.removeAllListeners();
      this.client = null;
    }
  }

  public sendChat(message: string): void {
    if (!this.client || !this.spawned) {
      throw new Error('Bedrock bot must be online and spawned to send chat messages.');
    }
    this.client.queue('text', {
      type: 'chat',
      needs_translation: false,
      source_name: this.config.username,
      xuid: '',
      platform_chat_id: '',
      filtered_message: '',
      message,
    });
  }

  public async performWalk(direction: WalkDirection, durationMs: number): Promise<void> {
    if (!this.client || !this.spawned || !this.position || this.runtimeEntityId === null) return;
    const stepSize = 0.28;
    const steps = Math.max(2, Math.min(8, Math.round(durationMs / 250)));
    const rad = (this.yaw * Math.PI) / 180;
    let dx = -Math.sin(rad) * stepSize;
    let dz = Math.cos(rad) * stepSize;

    if (direction === 'back') {
      dx = -dx;
      dz = -dz;
    } else if (direction === 'left') {
      dx = Math.cos(rad) * stepSize;
      dz = Math.sin(rad) * stepSize;
    } else if (direction === 'right') {
      dx = -Math.cos(rad) * stepSize;
      dz = -Math.sin(rad) * stepSize;
    }

    for (let i = 0; i < steps; i++) {
      if (!this.isSpawned() || !this.position) break;
      this.position = {
        x: Number((this.position.x + dx / steps).toFixed(2)),
        y: this.position.y,
        z: Number((this.position.z + dz / steps).toFixed(2)),
      };
      this.sendMovePacket(true);
      await sleep(Math.round(durationMs / steps));
    }
    if (this.position) {
      this.callbacks.onTelemetry({ position: this.position });
    }
  }

  public async performJump(): Promise<void> {
    if (!this.client || !this.spawned || this.runtimeEntityId === null) return;
    try {
      this.client.queue('animate', {
        action_id: 'swing_arm',
        runtime_entity_id: this.runtimeEntityId,
      });
    } catch {
      // fallback silently if packet schema differs on specific Bedrock version
    }
    if (this.position) {
      const baseY = this.position.y;
      this.position = { ...this.position, y: Number((baseY + 0.42).toFixed(2)) };
      this.sendMovePacket(false);
      await sleep(220);
      if (this.position) {
        this.position = { ...this.position, y: baseY };
        this.sendMovePacket(true);
      }
    }
  }

  public async performSneak(durationMs: number): Promise<void> {
    if (!this.client || !this.spawned || this.runtimeEntityId === null) return;
    try {
      this.client.queue('player_action', {
        runtime_entity_id: this.runtimeEntityId,
        action: 'start_sneak',
        position: this.position ?? { x: 0, y: 0, z: 0 },
        result_position: this.position ?? { x: 0, y: 0, z: 0 },
        face: 0,
      });
      await sleep(durationMs);
      this.client?.queue('player_action', {
        runtime_entity_id: this.runtimeEntityId,
        action: 'stop_sneak',
        position: this.position ?? { x: 0, y: 0, z: 0 },
        result_position: this.position ?? { x: 0, y: 0, z: 0 },
        face: 0,
      });
    } catch {
      // Ignore version-specific player_action schema mismatch cleanly
    }
  }

  public async performLook(yawDelta: number, pitchDelta: number): Promise<void> {
    if (!this.client || !this.spawned || this.runtimeEntityId === null) return;
    const degYaw = (yawDelta * 180) / Math.PI;
    const degPitch = (pitchDelta * 180) / Math.PI;
    this.yaw = (this.yaw + degYaw + 360) % 360;
    this.pitch = Math.max(-60, Math.min(60, this.pitch + degPitch));
    this.sendMovePacket(true);
  }

  public async performBreakBlock(_allowedBlocks: string[]): Promise<string | null> {
    // Gracefully unsupported on raw bedrock-protocol without world chunk tracking
    return null;
  }

  public respawn(): void {
    if (!this.client || this.runtimeEntityId === null) {
      throw new Error('Bedrock client is not connected.');
    }
    try {
      this.client.queue('respawn', {
        position: this.position ?? { x: 0, y: 64, z: 0 },
        state: 2,
        runtime_entity_id: this.runtimeEntityId,
      });
    } catch (err) {
      throw new Error(
        `Respawn packet failed on this Bedrock version: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  public getPlayerNames(): string[] {
    return Array.from(this.playerNames);
  }

  public getCurrentPosition(): { x: number; y: number; z: number } | null {
    return this.position;
  }

  public getNavigationState(): NavigationState {
    return { mode: 'idle', targetLabel: null };
  }

  public getRadarSnapshot(_trustedPlayers: string[]): RadarSnapshot | null {
    if (!this.spawned) return null;
    return {
      supported: false,
      reason: 'Live entity radar requires Java Edition world tracking (unavailable on Bedrock packets).',
      updatedAt: new Date().toISOString(),
      yaw: this.yaw,
      position: this.position,
      entities: [],
    };
  }

  public getInventorySnapshot(): InventorySnapshot | null {
    if (!this.spawned) return null;
    return {
      supported: false,
      reason: 'Live inventory & gear management requires Java Edition.',
      updatedAt: new Date().toISOString(),
      armor: {
        head: null,
        chest: null,
        legs: null,
        feet: null,
        offhand: null,
      },
      items: [],
    };
  }

  private sendMovePacket(onGround: boolean): void {
    if (!this.client || !this.position || this.runtimeEntityId === null) return;
    try {
      this.client.queue('move_player', {
        runtime_id: this.runtimeEntityId,
        position: this.position,
        pitch: this.pitch,
        yaw: this.yaw,
        head_yaw: this.yaw,
        mode: 'normal',
        on_ground: onGround,
        ridden_runtime_id: 0,
        tick: BigInt(Date.now()),
      });
    } catch {
      // Guard against minor Bedrock protocol version variations in move_player
    }
  }
}
