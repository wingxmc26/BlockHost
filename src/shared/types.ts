export type BotEdition = 'java' | 'bedrock';

export type BotConnectionMode = 'java_direct' | 'geyser_bedrock' | 'bedrock_native';

export type AuthMode = 'offline' | 'microsoft';

export type BotStatus =
  | 'offline'
  | 'waiting'
  | 'connecting'
  | 'authenticating'
  | 'online'
  | 'reconnecting'
  | 'crashed';

export type LogLevel = 'info' | 'warn' | 'error' | 'chat' | 'system' | 'afk' | 'command';

export interface AfkIntervalActivity {
  enabled: boolean;
  minIntervalMs: number;
  maxIntervalMs: number;
}

export interface AfkWalkActivity extends AfkIntervalActivity {
  walkDurationMs: number;
}

export interface AfkSneakActivity extends AfkIntervalActivity {
  durationMs: number;
}

export interface AfkBreakBlockActivity extends AfkIntervalActivity {
  allowedBlocks: string[];
}

export interface AfkActivityConfig {
  enabled: boolean;
  randomWalk: AfkWalkActivity;
  jump: AfkIntervalActivity;
  sneak: AfkSneakActivity;
  lookAround: AfkIntervalActivity;
  breakBlock: AfkBreakBlockActivity;
}

export interface ReconnectConfig {
  enabled: boolean;
  delayMs: number;
  maxAttempts: number; // 0 = unlimited retries
  backoffMultiplier: number;
  smartJitter?: boolean;
}

export interface BotScheduleConfig {
  enabled: boolean;
  mode: 'daily_window' | 'once';
  timezone: string;
  startTime: string; // HH:mm
  stopTime: string | null; // HH:mm or null for start-only
  daysOfWeek: number[]; // 0 (Sun) - 6 (Sat)
  runAt: string | null; // ISO string for 'once' mode
  stopAt: string | null; // ISO string for 'once' mode
}

export interface AutoCycleConfig {
  joinDelayMs: number;
  leaveDelayMs: number;
  autoLeaveEnabled: boolean;
  stayOnlineMs: number;
  autoRejoinAfterLeave: boolean;
  rejoinDelayMs: number;
}

export type InGameAuthCommandFormat = 'double_register' | 'single_register' | 'short_cmd';

export type InGameAuthPhase =
  | 'idle'
  | 'checking'
  | 'prompt_detected'
  | 'submitting'
  | 'authenticated';

export interface InGameAuthConfig {
  enabled: boolean;
  autoDetectPrompt: boolean;
  autoSubmitWhenSaved: boolean;
  commandFormat: InGameAuthCommandFormat;
  holdAfkUntilAuth: boolean;
  joinGraceMs: number;
  responseDelayMinMs: number;
  responseDelayMaxMs: number;
  naturalLookAfterAuth: boolean;
  hasPassword: boolean;
}

export interface InGameAuthPrompt {
  detectedAction: 'register' | 'login';
  rawMessage: string;
  detectedAt: string;
  suggestedCommand: string;
  autoHandled: boolean;
}

export interface AutomationConfig {
  joinCommands: string[];
  joinCommandsDelayMs: number;
  joinCommandSpacingMs: number;
  autoChatEnabled: boolean;
  autoChatMessages: string[];
  autoChatIntervalMinMs: number;
  autoChatIntervalMaxMs: number;
}

export interface SafetyConfig {
  autoRespawn: boolean;
  autoEat: boolean;
  lowHealthDisconnect: boolean;
  lowHealthThreshold: number;
}

export interface ChatTriggerRule {
  id: string;
  enabled: boolean;
  pattern: string;
  matchType: 'contains' | 'regex' | 'exact';
  actionCommand: string;
  cooldownSec: number;
}

export interface ChatAutomationConfig {
  trustedPlayers: string[];
  autoTpaEnabled: boolean;
  autoTpaMode: 'whitelist_only' | 'all';
  triggers: ChatTriggerRule[];
}

export interface ProximityGuardConfig {
  enabled: boolean;
  radiusBlocks: number;
  safeCommand: string;
  cooldownSec: number;
  ignoreTrustedPlayers: boolean;
  pauseAfkOnTrigger: boolean;
  notifyDiscord: boolean;
}

export interface HomeAnchorPoint {
  x: number;
  y: number;
  z: number;
}

export interface GearNavConfig {
  autoArmor: boolean;
  autoTotem: boolean;
  autoDropJunk: boolean;
  junkItems: string[];
  homeAnchor: HomeAnchorPoint | null;
  autoReturnHome: boolean;
  maxDriftBlocks: number;
}

export interface AlertConfig {
  enabled: boolean;
  useGlobalWebhook: boolean;
  hasCustomWebhook: boolean;
  onCrash: boolean;
  onDisconnect: boolean;
  onLowHealth: boolean;
  onMsAuth: boolean;
  onPlayerNear: boolean;
  onMention: boolean;
  onDeath?: boolean;
  onWatchedPlayer?: boolean;
}

export type ScheduledCommandMode = 'daily' | 'interval' | 'once';
export type ScheduledCommandOfflinePolicy = 'skip' | 'run_on_join_if_missed';

export interface ScheduledCommandRule {
  id: string;
  enabled: boolean;
  label: string;
  command: string;
  mode: ScheduledCommandMode;
  dailyTime: string; // HH:MM
  daysOfWeek: number[]; // 0..6
  timezone: string;
  intervalMinutes: number;
  runAt: string | null; // ISO timestamp for 'once'
  offlinePolicy: ScheduledCommandOfflinePolicy;
  missedWindowMinutes: number;
  lastRunAt: string | null;
  lastWindowKey: string | null;
}

export interface AutoFishConfig {
  enabled: boolean;
  autoEquipRod: boolean;
  reelTimeoutSec: number;
  stopWhenInventoryFull: boolean;
}

export interface MobGrinderConfig {
  enabled: boolean;
  targetMode: 'hostile' | 'all_mobs' | 'whitelist';
  targetWhitelist: string[];
  radiusBlocks: number;
  attackIntervalMs: number;
  useSwordSlot: boolean;
}

export interface FarmingConfig {
  autoFish: AutoFishConfig;
  mobGrinder: MobGrinderConfig;
}

export interface StashConfig {
  enabled: boolean;
  chestPos: HomeAnchorPoint | null;
  minFreeSlotsTrigger: number;
  keepItems: string[];
  returnToAnchorAfter: boolean;
}

export interface MacroStep {
  command: string;
  delayAfterMs: number;
}

export interface MacroRule {
  id: string;
  name: string;
  steps: MacroStep[];
  runOnDeath: boolean;
  showInConsoleBar: boolean;
}

export interface DeathRecoveryConfig {
  autoRecordDeath: boolean;
  autoWalkBack: boolean;
  autoRunBackCommand: boolean;
  backCommand: string;
  deathDelayMs: number;
  notifyDiscord: boolean;
}

export interface DeathRecord {
  x: number;
  y: number;
  z: number;
  dimension: string;
  diedAt: string;
  cause: string;
}

export interface PlayerActivityConfig {
  enabled: boolean;
  watchedPlayers: string[];
  notifyDiscordOnWatch: boolean;
  logJoinsInConsole: boolean;
}

export interface PlayerActivityEvent {
  id: string;
  playerName: string;
  event: 'join' | 'leave';
  timestamp: string;
  sessionDurationSec: number | null;
  watched: boolean;
}

export interface OnlinePlayerEntry {
  playerName: string;
  joinedAt: string;
}

export interface FarmingRuntimeStatus {
  fishing: boolean;
  grinding: boolean;
  stashing: boolean;
}

export interface FleetBroadcastResultItem {
  botId: string;
  botName: string;
  status: 'queued' | 'dispatched' | 'skipped_offline' | 'error';
  detail: string;
}

export interface RadarEntity {
  id: string;
  name: string;
  kind: 'player' | 'hostile' | 'passive';
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  distance: number;
  whitelisted: boolean;
}

export interface RadarSnapshot {
  supported: boolean;
  reason?: string;
  updatedAt: string;
  yaw: number;
  position: { x: number; y: number; z: number } | null;
  entities: RadarEntity[];
}

export interface InventorySlotItem {
  slot: number;
  name: string;
  displayName: string;
  count: number;
  durabilityPct: number | null;
}

export interface InventorySnapshot {
  supported: boolean;
  reason?: string;
  updatedAt: string;
  armor: {
    head: InventorySlotItem | null;
    chest: InventorySlotItem | null;
    legs: InventorySlotItem | null;
    feet: InventorySlotItem | null;
    offhand: InventorySlotItem | null;
  };
  items: InventorySlotItem[];
}

export interface NavigationState {
  mode: 'idle' | 'goto' | 'follow' | 'returning_home' | 'stashing' | 'death_recovery';
  targetLabel: string | null;
}

export interface ServerPingResult {
  online: boolean;
  latencyMs: number | null;
  version: string | null;
  motd: string | null;
  playersOnline: number | null;
  playersMax: number | null;
  error?: string;
}

export interface BotConfig {
  id: string;
  name: string;
  edition: BotEdition;
  connectionMode: BotConnectionMode;
  serverIp: string;
  serverPort: number;
  username: string;
  mcVersion: string;
  authMode: AuthMode;
  profilesKey: string;
  afk: AfkActivityConfig;
  reconnect: ReconnectConfig;
  schedule: BotScheduleConfig;
  autoCycle: AutoCycleConfig;
  inGameAuth: InGameAuthConfig;
  automation: AutomationConfig;
  safety: SafetyConfig;
  chatAutomation: ChatAutomationConfig;
  proximityGuard: ProximityGuardConfig;
  gearNav: GearNavConfig;
  alerts: AlertConfig;
  scheduledCommands?: ScheduledCommandRule[];
  farming?: FarmingConfig;
  stash?: StashConfig;
  macros?: MacroRule[];
  deathRecovery?: DeathRecoveryConfig;
  playerActivity?: PlayerActivityConfig;
  alwaysOn: boolean;
  notes: string;
  totalUptimeSeconds: number;
  lastActiveAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface MsAuthPrompt {
  userCode: string;
  verificationUri: string;
  message: string;
  expiresAt: string;
}

export interface SupportedAfkFeatures {
  randomWalk: { supported: boolean; reason?: string };
  jump: { supported: boolean; reason?: string };
  sneak: { supported: boolean; reason?: string };
  lookAround: { supported: boolean; reason?: string };
  breakBlock: { supported: boolean; reason?: string };
}

export interface BotRuntimeState {
  botId: string;
  status: BotStatus;
  statusDetail: string | null;
  connectedAt: string | null;
  uptimeSeconds: number;
  totalUptimeSeconds: number;
  reconnectAttempts: number;
  lastError: string | null;
  lastDisconnectReason: string | null;
  lastActivityAt: string | null;
  playerPosition: { x: number; y: number; z: number } | null;
  health: number | null;
  food: number | null;
  msAuthPrompt: MsAuthPrompt | null;
  msAuthCached: boolean;
  inGameAuthPhase: InGameAuthPhase;
  inGameAuthPrompt: InGameAuthPrompt | null;
  supportedAfkFeatures: SupportedAfkFeatures;
  autoLeaveAt: string | null;
  nextActionAt: string | null;
  radar: RadarSnapshot | null;
  inventory: InventorySnapshot | null;
  navigation: NavigationState;
  onlinePlayers?: OnlinePlayerEntry[];
  playerActivity?: PlayerActivityEvent[];
  lastDeath?: DeathRecord | null;
  farmingActive?: FarmingRuntimeStatus;
}

export interface BotView {
  config: BotConfig;
  runtime: BotRuntimeState;
}

export interface ConsoleLogEntry {
  id: string;
  botId: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  sender?: string;
}

export interface UserPreferences {
  defaultAlwaysOn?: boolean;
  defaultReconnectEnabled: boolean;
  defaultReconnectDelayMs: number;
  defaultMaxReconnectAttempts: number;
  consoleAutoScroll: boolean;
  consoleTimestamps: boolean;
  hasGlobalDiscordWebhook?: boolean;
}

export type WsServerMessage =
  | { type: 'bots:snapshot'; bots: BotView[] }
  | { type: 'bot:state'; bot: BotView }
  | {
      type: 'bot:telemetry';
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
    }
  | { type: 'bot:deleted'; botId: string }
  | { type: 'bot:logs:init'; botId: string; logs: ConsoleLogEntry[] }
  | { type: 'bot:log'; entry: ConsoleLogEntry }
  | { type: 'bot:logs:cleared'; botId: string }
  | { type: 'pong'; timestamp: string };

export type WsClientMessage =
  | { type: 'subscribe:logs'; botId: string }
  | { type: 'ping' };

export const DEFAULT_AFK_CONFIG: AfkActivityConfig = {
  enabled: true,
  randomWalk: {
    enabled: true,
    minIntervalMs: 8000,
    maxIntervalMs: 22000,
    walkDurationMs: 1200,
  },
  jump: {
    enabled: true,
    minIntervalMs: 6000,
    maxIntervalMs: 18000,
  },
  sneak: {
    enabled: false,
    minIntervalMs: 12000,
    maxIntervalMs: 28000,
    durationMs: 1400,
  },
  lookAround: {
    enabled: true,
    minIntervalMs: 4000,
    maxIntervalMs: 12000,
  },
  breakBlock: {
    enabled: false,
    minIntervalMs: 20000,
    maxIntervalMs: 45000,
    allowedBlocks: ['dirt', 'grass_block', 'cobblestone', 'sand', 'oak_leaves'],
  },
};

export const DEFAULT_RECONNECT_CONFIG: ReconnectConfig = {
  enabled: true,
  delayMs: 8000,
  maxAttempts: 0, // 0 = unlimited retries
  backoffMultiplier: 1.5,
  smartJitter: true,
};

export const DEFAULT_SCHEDULE_CONFIG: BotScheduleConfig = {
  enabled: false,
  mode: 'daily_window',
  timezone: 'UTC',
  startTime: '09:00',
  stopTime: '23:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  runAt: null,
  stopAt: null,
};

export const DEFAULT_AUTO_CYCLE_CONFIG: AutoCycleConfig = {
  joinDelayMs: 0,
  leaveDelayMs: 0,
  autoLeaveEnabled: false,
  stayOnlineMs: 3600000, // 60 minutes
  autoRejoinAfterLeave: true,
  rejoinDelayMs: 60000, // 1 minute
};

export const DEFAULT_IN_GAME_AUTH_CONFIG: InGameAuthConfig = {
  enabled: true,
  autoDetectPrompt: true,
  autoSubmitWhenSaved: true,
  commandFormat: 'double_register',
  holdAfkUntilAuth: true,
  joinGraceMs: 4500,
  responseDelayMinMs: 1400,
  responseDelayMaxMs: 3200,
  naturalLookAfterAuth: true,
  hasPassword: false,
};

export const DEFAULT_AUTOMATION_CONFIG: AutomationConfig = {
  joinCommands: [],
  joinCommandsDelayMs: 2000,
  joinCommandSpacingMs: 1500,
  autoChatEnabled: false,
  autoChatMessages: [],
  autoChatIntervalMinMs: 60000,
  autoChatIntervalMaxMs: 180000,
};

export const DEFAULT_SAFETY_CONFIG: SafetyConfig = {
  autoRespawn: true,
  autoEat: true,
  lowHealthDisconnect: false,
  lowHealthThreshold: 6,
};

export const DEFAULT_CHAT_AUTOMATION_CONFIG: ChatAutomationConfig = {
  trustedPlayers: [],
  autoTpaEnabled: false,
  autoTpaMode: 'whitelist_only',
  triggers: [],
};

export const DEFAULT_PROXIMITY_GUARD_CONFIG: ProximityGuardConfig = {
  enabled: false,
  radiusBlocks: 24,
  safeCommand: '/spawn',
  cooldownSec: 45,
  ignoreTrustedPlayers: true,
  pauseAfkOnTrigger: true,
  notifyDiscord: true,
};

export const DEFAULT_GEAR_NAV_CONFIG: GearNavConfig = {
  autoArmor: false,
  autoTotem: false,
  autoDropJunk: false,
  junkItems: ['rotten_flesh', 'poisonous_potato', 'string', 'spider_eye', 'bone', 'gravel'],
  homeAnchor: null,
  autoReturnHome: false,
  maxDriftBlocks: 12,
};

export const DEFAULT_ALERT_CONFIG: AlertConfig = {
  enabled: false,
  useGlobalWebhook: true,
  hasCustomWebhook: false,
  onCrash: true,
  onDisconnect: true,
  onLowHealth: true,
  onMsAuth: true,
  onPlayerNear: true,
  onMention: false,
  onDeath: true,
  onWatchedPlayer: true,
};

export const DEFAULT_FARMING_CONFIG: FarmingConfig = {
  autoFish: {
    enabled: false,
    autoEquipRod: true,
    reelTimeoutSec: 35,
    stopWhenInventoryFull: true,
  },
  mobGrinder: {
    enabled: false,
    targetMode: 'hostile',
    targetWhitelist: ['zombie', 'skeleton', 'creeper', 'spider', 'blaze', 'enderman'],
    radiusBlocks: 4.5,
    attackIntervalMs: 750,
    useSwordSlot: true,
  },
};

export const DEFAULT_STASH_CONFIG: StashConfig = {
  enabled: false,
  chestPos: null,
  minFreeSlotsTrigger: 4,
  keepItems: [
    'fishing_rod',
    'totem_of_undying',
    'shield',
    'cooked_beef',
    'cooked_porkchop',
    'golden_carrot',
    'bread',
    'golden_apple',
    'diamond_sword',
    'netherite_sword',
    'iron_sword',
    'diamond_pickaxe',
    'netherite_pickaxe',
    'elytra',
    'firework_rocket',
  ],
  returnToAnchorAfter: true,
};

export const DEFAULT_DEATH_RECOVERY_CONFIG: DeathRecoveryConfig = {
  autoRecordDeath: true,
  autoWalkBack: false,
  autoRunBackCommand: false,
  backCommand: '/back',
  deathDelayMs: 2500,
  notifyDiscord: true,
};

export const DEFAULT_PLAYER_ACTIVITY_CONFIG: PlayerActivityConfig = {
  enabled: true,
  watchedPlayers: [],
  notifyDiscordOnWatch: true,
  logJoinsInConsole: false,
};
