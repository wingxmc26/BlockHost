import { Router } from 'express';
import { dispatchDiscordWebhook } from '../bot/discordAlerts.ts';
import {
  botActionRateLimiter,
  discordWebhookMutationSchema,
  isValidDiscordWebhookUrl,
  preferencesSchema,
} from '../middleware/security.ts';
import { store } from '../storage/store.ts';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => {
  res.json(store.getPreferences());
});

settingsRouter.put('/', async (req, res) => {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid preferences.' });
    return;
  }
  await store.setPreferences(parsed.data);
  res.json(store.getPreferences());
});

settingsRouter.post('/discord-webhook', botActionRateLimiter, async (req, res) => {
  const parsed = discordWebhookMutationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid webhook payload.' });
    return;
  }
  if (parsed.data.mode === 'save') {
    await store.setGlobalDiscordWebhook(parsed.data.webhookUrl.trim());
  } else {
    await store.clearGlobalDiscordWebhook();
  }
  res.json(store.getPreferences());
});

settingsRouter.post('/discord-webhook/test', botActionRateLimiter, async (req, res) => {
  const overrideUrl =
    typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim()
      ? req.body.webhookUrl.trim()
      : null;

  const targetUrl = overrideUrl ?? store.getGlobalDiscordWebhook();
  if (!targetUrl || !isValidDiscordWebhookUrl(targetUrl)) {
    res.status(400).json({ error: 'Save or enter a valid Discord Webhook URL first.' });
    return;
  }

  try {
    await dispatchDiscordWebhook(targetUrl, {
      botName: 'Global Workspace Webhook',
      serverEndpoint: 'CraftRelay Control Plane',
      event: {
        kind: 'test',
        title: 'CraftRelay Test Alert',
        description: 'Global Discord webhook connection verified successfully.',
      },
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to reach Discord webhook.',
    });
  }
});
