import { isValidDiscordWebhookUrl } from '../middleware/security.ts';
import { store } from '../storage/store.ts';
import { DEFAULT_ALERT_CONFIG, type BotConfig } from '../../src/shared/types.ts';

export type AlertEventKind =
  | 'crash'
  | 'disconnect'
  | 'low_health'
  | 'ms_auth'
  | 'player_near'
  | 'mention'
  | 'death'
  | 'watched_player'
  | 'test';

export interface DiscordAlertPayload {
  kind: AlertEventKind;
  title: string;
  description: string;
  color?: number;
}

const COLORS: Record<AlertEventKind, number> = {
  crash: 0xef4444,
  disconnect: 0xf59e0b,
  low_health: 0xef4444,
  ms_auth: 0x38bdf8,
  player_near: 0xf59e0b,
  mention: 0x22c55e,
  death: 0xef4444,
  watched_player: 0x38bdf8,
  test: 0x22c55e,
};

const lastSentByKey = new Map<string, number>();

export function resolveWebhookForBot(config: BotConfig): string | null {
  const alerts = config.alerts ?? DEFAULT_ALERT_CONFIG;
  if (!alerts.enabled) return null;

  const customUrl = store.getBotDiscordWebhook(config.id);
  if (customUrl && isValidDiscordWebhookUrl(customUrl)) {
    return customUrl;
  }
  if (alerts.useGlobalWebhook) {
    const globalUrl = store.getGlobalDiscordWebhook();
    if (globalUrl && isValidDiscordWebhookUrl(globalUrl)) {
      return globalUrl;
    }
  }
  return null;
}

export async function dispatchDiscordWebhook(
  webhookUrl: string,
  payload: {
    botName: string;
    serverEndpoint: string;
    event: DiscordAlertPayload;
  }
): Promise<void> {
  if (!isValidDiscordWebhookUrl(webhookUrl)) {
    throw new Error('Invalid Discord Webhook URL.');
  }

  const body = {
    username: 'CraftRelay Monitor',
    embeds: [
      {
        title: payload.event.title,
        description: payload.event.description.slice(0, 1800),
        color: payload.event.color ?? COLORS[payload.event.kind] ?? 0x22c55e,
        fields: [
          { name: 'Bot', value: payload.botName, inline: true },
          { name: 'Server', value: payload.serverEndpoint, inline: true },
        ],
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(4500),
  });

  if (!res.ok) {
    throw new Error(`Discord returned HTTP ${res.status}`);
  }
}

export function notifyBotDiscord(
  config: BotConfig,
  event: DiscordAlertPayload,
  cooldownMs = 8000
): void {
  const alerts = config.alerts ?? DEFAULT_ALERT_CONFIG;
  if (!alerts.enabled) return;

  if (event.kind === 'crash' && !alerts.onCrash) return;
  if (event.kind === 'disconnect' && !alerts.onDisconnect) return;
  if (event.kind === 'low_health' && !alerts.onLowHealth) return;
  if (event.kind === 'ms_auth' && !alerts.onMsAuth) return;
  if (event.kind === 'player_near' && !alerts.onPlayerNear) return;
  if (event.kind === 'mention' && !alerts.onMention) return;
  if (event.kind === 'death' && alerts.onDeath === false) return;
  if (event.kind === 'watched_player' && alerts.onWatchedPlayer === false) return;

  const webhookUrl = resolveWebhookForBot(config);
  if (!webhookUrl) return;

  const dedupeKey = `${config.id}:${event.kind}`;
  const now = Date.now();
  const last = lastSentByKey.get(dedupeKey) ?? 0;
  if (now - last < cooldownMs) return;
  lastSentByKey.set(dedupeKey, now);

  void dispatchDiscordWebhook(webhookUrl, {
    botName: config.name,
    serverEndpoint: `${config.serverIp}:${config.serverPort}`,
    event,
  }).catch(() => {
    // Non-fatal: webhook failures never interrupt bot lifecycle
  });
}
