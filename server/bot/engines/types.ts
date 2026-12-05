import type {
  BotStatus,
  HomeAnchorPoint,
  InventorySnapshot,
  LogLevel,
  MsAuthPrompt,
  NavigationState,
  RadarSnapshot,
  SupportedAfkFeatures,
} from '../../../src/shared/types.ts';

export interface EngineCallbacks {
  onLog: (level: LogLevel, message: string, sender?: string) => void;
  onStatusChange: (status: BotStatus, detail?: string) => void;
  onMsAuthPrompt: (prompt: MsAuthPrompt | null) => void;
  onTelemetry: (data: {
    position?: { x: number; y: number; z: number } | null;
    health?: number | null;
    food?: number | null;
    radar?: RadarSnapshot | null;
    inventory?: InventorySnapshot | null;
    navigation?: NavigationState;
  }) => void;
  onServerPromptText?: (text: string) => void;
  onChatMessage?: (rawMessage: string) => void;
  onDisconnected: (reason: string, isError: boolean) => void;
}

export type WalkDirection = 'forward' | 'back' | 'left' | 'right';

export interface BotEngineAdapter {
  connect(): void;
  disconnect(reason?: string): void;
  isSpawned(): boolean;
  sendChat(message: string): void;
  performWalk(direction: WalkDirection, durationMs: number): Promise<void>;
  performJump(): Promise<void>;
  performSneak(durationMs: number): Promise<void>;
  performLook(yawDelta: number, pitchDelta: number): Promise<void>;
  performBreakBlock(allowedBlocks: string[]): Promise<string | null>;
  performAutoEat?: () => Promise<string | null>;
  respawn(): void;
  getPlayerNames(): string[];
  getSupportedAfkFeatures(): SupportedAfkFeatures;
  // Enhanced Java capabilities (optional on Bedrock)
  getRadarSnapshot?: (trustedPlayers: string[]) => RadarSnapshot | null;
  getInventorySnapshot?: () => InventorySnapshot | null;
  getNavigationState?: () => NavigationState;
  getCurrentPosition?: () => { x: number; y: number; z: number } | null;
  gotoCoordinates?: (x: number, y: number, z: number, label?: string) => Promise<void>;
  followPlayer?: (username: string) => Promise<void>;
  stopNavigation?: () => void;
  equipBestGear?: (options: { autoArmor: boolean; autoTotem: boolean }) => Promise<string[]>;
  dropJunkItems?: (junkNames: string[]) => Promise<number>;
  dropSlot?: (slot: number) => Promise<string | null>;
  isInsideAnchorRadius?: (anchor: HomeAnchorPoint, maxDriftBlocks: number) => boolean;
}

export function formatEngineError(err: unknown): string {
  if (!err) return 'Unknown error';
  if (typeof err === 'object' && 'errors' in err && Array.isArray((err as AggregateError).errors)) {
    const inner = (err as AggregateError).errors
      .map((item) => formatEngineError(item))
      .filter(Boolean);
    const unique = Array.from(new Set(inner));
    const baseMsg = err instanceof Error && err.message ? `${err.message}: ` : '';
    if (unique.length > 0) {
      return `${baseMsg}${unique.join('; ')}`;
    }
  }
  if (err instanceof Error) {
    const e = err as Error & { code?: string; address?: string; port?: number };
    const msg = e.message?.trim() || e.name || 'Error';
    const parts: string[] = [];
    if (e.code && !msg.includes(e.code)) parts.push(e.code);
    parts.push(msg);
    if (e.address && !msg.includes(e.address)) {
      parts.push(e.port ? `(${e.address}:${e.port})` : `(${e.address})`);
    }
    return parts.join(' ').trim();
  }
  return String(err);
}
