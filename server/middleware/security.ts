import net from 'node:net';
import type { Request } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { z } from 'zod';

function parseForwardedFor(headerValue: string | string[] | undefined): string | null {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw) return null;
  const match = raw.match(/for=(?:"([^"]+)"|([^;,\s]+))/i);
  const candidate = (match?.[1] || match?.[2] || '').trim();
  if (!candidate || candidate.toLowerCase() === 'unknown' || candidate.startsWith('_')) {
    return null;
  }
  if (candidate.startsWith('[')) {
    const endBracket = candidate.indexOf(']');
    if (endBracket > 1) {
      const inner = candidate.slice(1, endBracket);
      if (net.isIP(inner)) return inner;
    }
    return null;
  }
  if (net.isIP(candidate)) return candidate;
  const colonIdx = candidate.lastIndexOf(':');
  if (colonIdx > 0) {
    const host = candidate.slice(0, colonIdx);
    if (net.isIP(host) === 4) return host;
  }
  return null;
}

function getRateLimitKey(req: Request): string {
  const socketIp = req.socket?.remoteAddress;
  const resolvedIp =
    req.ip && req.ip !== socketIp
      ? req.ip
      : parseForwardedFor(req.headers.forwarded) || req.ip || socketIp || 'unknown';
  return net.isIP(resolvedIp) ? ipKeyGenerator(resolvedIp, 56) : resolvedIp;
}

export const botActionRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getRateLimitKey,
  message: { error: 'Rate limit exceeded for bot actions. Please slow down.' },
});

export const apiRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: getRateLimitKey,
  message: { error: 'Too many requests.' },
});

const hostnameRegex = /^[a-zA-Z0-9._:-]{1,253}$/;
const mcUsernameRegex = /^[a-zA-Z0-9_ ]{2,20}$/;
const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'discordapp.com',
]);

export function isValidDiscordWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (!DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) return false;
    return /^\/api\/(?:v\d+\/)?webhooks\/\d{5,30}\/[a-zA-Z0-9._-]{10,200}$/.test(
      parsed.pathname
    );
  } catch {
    return false;
  }
}

function isSafePattern(pattern: string, matchType: 'contains' | 'regex' | 'exact'): boolean {
  if (matchType !== 'regex') return true;
  if (pattern.length > 120) return false;
  // Reject obvious nested quantifiers to guard against catastrophic backtracking
  if (/\([^)]*[+*][^)]*\)[+*?]/.test(pattern)) return false;
  try {
    new RegExp(pattern, 'i');
    return true;
  } catch {
    return false;
  }
}

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const intervalActivitySchema = z
  .object({
    enabled: z.boolean(),
    minIntervalMs: z.number().int().min(2000).max(600000),
    maxIntervalMs: z.number().int().min(2000).max(600000),
  })
  .refine((v) => v.maxIntervalMs >= v.minIntervalMs, {
    message: 'maxIntervalMs must be greater than or equal to minIntervalMs',
  });

export const afkConfigSchema = z.object({
  enabled: z.boolean(),
  randomWalk: z
    .object({
      enabled: z.boolean(),
      minIntervalMs: z.number().int().min(3000).max(600000),
      maxIntervalMs: z.number().int().min(3000).max(600000),
      walkDurationMs: z.number().int().min(300).max(10000),
    })
    .refine((v) => v.maxIntervalMs >= v.minIntervalMs, {
      message: 'randomWalk maxIntervalMs must be >= minIntervalMs',
    }),
  jump: intervalActivitySchema,
  sneak: z
    .object({
      enabled: z.boolean(),
      minIntervalMs: z.number().int().min(2000).max(600000),
      maxIntervalMs: z.number().int().min(2000).max(600000),
      durationMs: z.number().int().min(300).max(15000),
    })
    .refine((v) => v.maxIntervalMs >= v.minIntervalMs, {
      message: 'sneak maxIntervalMs must be >= minIntervalMs',
    }),
  lookAround: intervalActivitySchema,
  breakBlock: z
    .object({
      enabled: z.boolean(),
      minIntervalMs: z.number().int().min(5000).max(600000),
      maxIntervalMs: z.number().int().min(5000).max(600000),
      allowedBlocks: z.array(z.string().trim().min(1).max(64)).max(30),
    })
    .refine((v) => v.maxIntervalMs >= v.minIntervalMs, {
      message: 'breakBlock maxIntervalMs must be >= minIntervalMs',
    }),
});

export const reconnectConfigSchema = z.object({
  enabled: z.boolean(),
  delayMs: z.number().int().min(2000).max(300000),
  maxAttempts: z.number().int().min(0).max(100),
  backoffMultiplier: z.number().min(1).max(4),
  smartJitter: z.boolean().optional().default(true),
});

export const scheduleConfigSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['daily_window', 'once']),
  timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, {
    message: 'Invalid IANA timezone identifier',
  }),
  startTime: z.string().regex(hhmmRegex, 'startTime must be HH:MM (24-hour)'),
  stopTime: z.string().regex(hhmmRegex, 'stopTime must be HH:MM (24-hour)').nullable(),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  runAt: z.string().datetime({ offset: true }).or(z.string().min(10)).nullable(),
  stopAt: z.string().datetime({ offset: true }).or(z.string().min(10)).nullable(),
});

export const autoCycleConfigSchema = z.object({
  joinDelayMs: z.number().int().min(0).max(300000),
  leaveDelayMs: z.number().int().min(0).max(60000),
  autoLeaveEnabled: z.boolean(),
  stayOnlineMs: z.number().int().min(10000).max(86400000),
  autoRejoinAfterLeave: z.boolean(),
  rejoinDelayMs: z.number().int().min(2000).max(3600000),
});

export const inGameAuthConfigSchema = z
  .object({
    enabled: z.boolean(),
    autoDetectPrompt: z.boolean(),
    autoSubmitWhenSaved: z.boolean(),
    commandFormat: z.enum(['double_register', 'single_register', 'short_cmd']),
    holdAfkUntilAuth: z.boolean(),
    joinGraceMs: z.number().int().min(1000).max(30000),
    responseDelayMinMs: z.number().int().min(300).max(15000),
    responseDelayMaxMs: z.number().int().min(300).max(20000),
    naturalLookAfterAuth: z.boolean(),
    hasPassword: z.boolean().optional(),
  })
  .refine((v) => v.responseDelayMaxMs >= v.responseDelayMinMs, {
    message: 'responseDelayMaxMs must be >= responseDelayMinMs',
  });

export const inGameAuthActionSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('save_password'),
    password: z
      .string()
      .min(3, 'In-game password must be at least 3 characters')
      .max(64)
      .refine((v) => !/[\r\n]/.test(v), 'Password cannot contain line breaks'),
  }),
  z.object({
    mode: z.literal('clear_password'),
  }),
  z.object({
    mode: z.literal('respond'),
    action: z.enum(['login', 'register']),
    password: z
      .string()
      .min(3, 'In-game password must be at least 3 characters')
      .max(64)
      .refine((v) => !/[\r\n]/.test(v), 'Password cannot contain line breaks'),
    savePassword: z.boolean().default(false),
    commandFormat: z.enum(['double_register', 'single_register', 'short_cmd']).optional(),
  }),
]);

export const automationConfigSchema = z
  .object({
    joinCommands: z.array(z.string().trim().min(1).max(200)).max(15),
    joinCommandsDelayMs: z.number().int().min(500).max(60000),
    joinCommandSpacingMs: z.number().int().min(500).max(30000),
    autoChatEnabled: z.boolean(),
    autoChatMessages: z.array(z.string().trim().min(1).max(200)).max(20),
    autoChatIntervalMinMs: z.number().int().min(5000).max(3600000),
    autoChatIntervalMaxMs: z.number().int().min(5000).max(3600000),
  })
  .refine((v) => v.autoChatIntervalMaxMs >= v.autoChatIntervalMinMs, {
    message: 'autoChatIntervalMaxMs must be >= autoChatIntervalMinMs',
  });

export const safetyConfigSchema = z.object({
  autoRespawn: z.boolean(),
  autoEat: z.boolean(),
  lowHealthDisconnect: z.boolean(),
  lowHealthThreshold: z.number().int().min(1).max(19),
});

export const chatTriggerRuleSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    enabled: z.boolean(),
    pattern: z.string().trim().min(1).max(120),
    matchType: z.enum(['contains', 'regex', 'exact']),
    actionCommand: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine((v) => !/[\r\n]/.test(v), 'Trigger response cannot contain line breaks'),
    cooldownSec: z.number().int().min(3).max(3600),
  })
  .refine((v) => isSafePattern(v.pattern, v.matchType), {
    message: 'Invalid or unsafe regex pattern in chat trigger rule',
  });

export const chatAutomationConfigSchema = z.object({
  trustedPlayers: z.array(z.string().trim().regex(mcUsernameRegex)).max(30),
  autoTpaEnabled: z.boolean(),
  autoTpaMode: z.enum(['whitelist_only', 'all']),
  triggers: z.array(chatTriggerRuleSchema).max(25),
});

export const proximityGuardConfigSchema = z.object({
  enabled: z.boolean(),
  radiusBlocks: z.number().int().min(4).max(64),
  safeCommand: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .refine((v) => !/[\r\n]/.test(v), 'Safe command cannot contain line breaks'),
  cooldownSec: z.number().int().min(5).max(600),
  ignoreTrustedPlayers: z.boolean(),
  pauseAfkOnTrigger: z.boolean(),
  notifyDiscord: z.boolean(),
});

export const gearNavConfigSchema = z.object({
  autoArmor: z.boolean(),
  autoTotem: z.boolean(),
  autoDropJunk: z.boolean(),
  junkItems: z.array(z.string().trim().min(1).max(64)).max(40),
  homeAnchor: z
    .object({
      x: z.number().finite(),
      y: z.number().finite(),
      z: z.number().finite(),
    })
    .nullable(),
  autoReturnHome: z.boolean(),
  maxDriftBlocks: z.number().int().min(2).max(64),
});

export const alertConfigSchema = z.object({
  enabled: z.boolean(),
  useGlobalWebhook: z.boolean(),
  hasCustomWebhook: z.boolean().optional(),
  onCrash: z.boolean(),
  onDisconnect: z.boolean(),
  onLowHealth: z.boolean(),
  onMsAuth: z.boolean(),
  onPlayerNear: z.boolean(),
  onMention: z.boolean(),
  onDeath: z.boolean().optional().default(true),
  onWatchedPlayer: z.boolean().optional().default(true),
});

export const scheduledCommandRuleSchema = z.object({
  id: z.string().trim().min(1).max(64),
  enabled: z.boolean(),
  label: z.string().trim().min(1).max(48),
  command: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .refine((v) => !/[\r\n]/.test(v), 'Scheduled command cannot contain line breaks'),
  mode: z.enum(['daily', 'interval', 'once']),
  dailyTime: z.string().regex(hhmmRegex, 'dailyTime must be HH:MM (24-hour)'),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  timezone: z.string().trim().min(1).max(64).refine(isValidTimeZone, {
    message: 'Invalid IANA timezone identifier',
  }),
  intervalMinutes: z.number().int().min(1).max(10080),
  runAt: z.string().datetime({ offset: true }).or(z.string().min(10)).nullable(),
  offlinePolicy: z.enum(['skip', 'run_on_join_if_missed']),
  missedWindowMinutes: z.number().int().min(5).max(1440),
  lastRunAt: z.string().nullable().optional().default(null),
  lastWindowKey: z.string().nullable().optional().default(null),
});

export const farmingConfigSchema = z.object({
  autoFish: z.object({
    enabled: z.boolean(),
    autoEquipRod: z.boolean(),
    reelTimeoutSec: z.number().int().min(10).max(120),
    stopWhenInventoryFull: z.boolean(),
  }),
  mobGrinder: z.object({
    enabled: z.boolean(),
    targetMode: z.enum(['hostile', 'all_mobs', 'whitelist']),
    targetWhitelist: z.array(z.string().trim().min(1).max(48)).max(40),
    radiusBlocks: z.number().min(2).max(10),
    attackIntervalMs: z.number().int().min(350).max(5000),
    useSwordSlot: z.boolean(),
  }),
});

export const stashConfigSchema = z.object({
  enabled: z.boolean(),
  chestPos: z
    .object({
      x: z.number().finite().min(-30000000).max(30000000),
      y: z.number().finite().min(-64).max(320),
      z: z.number().finite().min(-30000000).max(30000000),
    })
    .nullable(),
  minFreeSlotsTrigger: z.number().int().min(1).max(30),
  keepItems: z.array(z.string().trim().min(1).max(64)).max(50),
  returnToAnchorAfter: z.boolean(),
});

export const macroStepSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .refine((v) => !/[\r\n]/.test(v), 'Macro command cannot contain line breaks'),
  delayAfterMs: z.number().int().min(250).max(30000),
});

export const macroRuleSchema = z.object({
  id: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(40),
  steps: z.array(macroStepSchema).min(1).max(12),
  runOnDeath: z.boolean(),
  showInConsoleBar: z.boolean(),
});

export const deathRecoveryConfigSchema = z.object({
  autoRecordDeath: z.boolean(),
  autoWalkBack: z.boolean(),
  autoRunBackCommand: z.boolean(),
  backCommand: z
    .string()
    .trim()
    .min(1)
    .max(150)
    .refine((v) => !/[\r\n]/.test(v), 'Back command cannot contain line breaks'),
  deathDelayMs: z.number().int().min(500).max(30000),
  notifyDiscord: z.boolean(),
});

export const playerActivityConfigSchema = z.object({
  enabled: z.boolean(),
  watchedPlayers: z.array(z.string().trim().regex(mcUsernameRegex)).max(50),
  notifyDiscordOnWatch: z.boolean(),
  logJoinsInConsole: z.boolean(),
});

export const stashActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('stash_now') }),
  z.object({ action: z.literal('scan_nearest_chest') }),
]);

export const deathRecoveryActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('walk_back') }),
  z.object({ action: z.literal('run_back_command') }),
  z.object({ action: z.literal('clear') }),
]);

export const fleetBroadcastSchema = z.object({
  botIds: z.array(z.string().trim().min(1).max(64)).min(1).max(50),
  mode: z.enum(['command', 'macro']),
  command: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .refine((v) => !/[\r\n]/.test(v), 'Command cannot contain line breaks')
    .optional(),
  macroName: z.string().trim().max(48).optional(),
  steps: z.array(macroStepSchema).min(1).max(12).optional(),
  staggerMs: z.number().int().min(200).max(15000).default(1200),
});

export const discordWebhookMutationSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('save'),
    webhookUrl: z
      .string()
      .trim()
      .min(30)
      .max(300)
      .refine(isValidDiscordWebhookUrl, {
        message: 'Must be an official HTTPS Discord Webhook URL (https://discord.com/api/webhooks/...)',
      }),
  }),
  z.object({
    mode: z.literal('clear'),
  }),
]);

export const navigationActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('goto'),
    x: z.number().finite().min(-30000000).max(30000000),
    y: z.number().finite().min(-64).max(320),
    z: z.number().finite().min(-30000000).max(30000000),
  }),
  z.object({
    action: z.literal('follow'),
    username: z.string().trim().regex(mcUsernameRegex, 'Invalid player username'),
  }),
  z.object({ action: z.literal('sethome') }),
  z.object({ action: z.literal('home') }),
  z.object({ action: z.literal('stop') }),
]);

export const inventoryActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('equip_best') }),
  z.object({ action: z.literal('drop_junk') }),
  z.object({
    action: z.literal('drop_slot'),
    slot: z.number().int().min(0).max(45),
  }),
]);

export const serverPingSchema = z.object({
  edition: z.enum(['java', 'bedrock']),
  serverIp: z.string().trim().regex(hostnameRegex, 'Invalid server IP or hostname'),
  serverPort: z.number().int().min(1).max(65535),
  mcVersion: z.string().trim().min(1).max(32).optional().default('auto'),
});

export const createBotSchema = z.object({
  name: z.string().trim().min(1).max(48),
  edition: z.enum(['java', 'bedrock']),
  connectionMode: z.enum(['java_direct', 'geyser_bedrock', 'bedrock_native']),
  serverIp: z.string().trim().regex(hostnameRegex, 'Invalid server IP or hostname'),
  serverPort: z.number().int().min(1).max(65535),
  username: z.string().trim().regex(mcUsernameRegex, 'Username must be 2–20 valid characters'),
  mcVersion: z.string().trim().min(1).max(32),
  authMode: z.enum(['offline', 'microsoft']),
  notes: z.string().max(400).optional().default(''),
  afk: afkConfigSchema.optional(),
  reconnect: reconnectConfigSchema.optional(),
  schedule: scheduleConfigSchema.optional(),
  autoCycle: autoCycleConfigSchema.optional(),
  inGameAuth: inGameAuthConfigSchema.optional(),
  automation: automationConfigSchema.optional(),
  safety: safetyConfigSchema.optional(),
  chatAutomation: chatAutomationConfigSchema.optional(),
  proximityGuard: proximityGuardConfigSchema.optional(),
  gearNav: gearNavConfigSchema.optional(),
  alerts: alertConfigSchema.optional(),
  scheduledCommands: z.array(scheduledCommandRuleSchema).max(40).optional(),
  farming: farmingConfigSchema.optional(),
  stash: stashConfigSchema.optional(),
  macros: z.array(macroRuleSchema).max(25).optional(),
  deathRecovery: deathRecoveryConfigSchema.optional(),
  playerActivity: playerActivityConfigSchema.optional(),
  alwaysOn: z.boolean().optional().default(true),
});

export const updateBotSchema = createBotSchema.partial();

export const chatMessageSchema = z.object({
  message: z.string().trim().min(1).max(256),
});

export const botCommandSchema = z.object({
  command: z.string().trim().min(1).max(256),
});

export const preferencesSchema = z.object({
  defaultAlwaysOn: z.boolean().optional().default(true),
  defaultReconnectEnabled: z.boolean(),
  defaultReconnectDelayMs: z.number().int().min(2000).max(300000),
  defaultMaxReconnectAttempts: z.number().int().min(0).max(100),
  consoleAutoScroll: z.boolean(),
  consoleTimestamps: z.boolean(),
  hasGlobalDiscordWebhook: z.boolean().optional(),
});
