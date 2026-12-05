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
  maxAttempts: number;
  backoffMultiplier: number;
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
  defaultReconnectEnabled: boolean;
  defaultReconnectDelayMs: number;
  defaultMaxReconnectAttempts: number;
  consoleAutoScroll: boolean;
  consoleTimestamps: boolean;
}

export type WsServerMessage =
  | { type: 'bots:snapshot'; bots: BotView[] }
  | { type: 'bot:state'; bot: BotView }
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
  maxAttempts: 5,
  backoffMultiplier: 1.5,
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
