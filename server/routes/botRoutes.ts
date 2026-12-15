import { Router, type Response } from 'express';
import { botManager } from '../bot/botManager.ts';
import { pingMinecraftServer } from '../bot/serverPing.ts';
import {
  botActionRateLimiter,
  botCommandSchema,
  chatMessageSchema,
  createBotSchema,
  deathRecoveryActionSchema,
  discordWebhookMutationSchema,
  fleetBroadcastSchema,
  inGameAuthActionSchema,
  inventoryActionSchema,
  navigationActionSchema,
  serverPingSchema,
  stashActionSchema,
  updateBotSchema,
} from '../middleware/security.ts';

export const botRouter = Router();

function handleBotError(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Request failed.';
  if (msg === 'Bot not found.') {
    res.status(404).json({ error: msg });
    return;
  }
  res.status(400).json({ error: msg });
}

botRouter.get('/', (_req, res) => {
  const bots = botManager.listBots();
  res.json({ bots });
});

botRouter.post('/ping', botActionRateLimiter, async (req, res) => {
  const parsed = serverPingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid server ping payload.' });
    return;
  }
  const result = await pingMinecraftServer(parsed.data);
  res.json({ ping: result });
});

botRouter.post('/bulk/start', botActionRateLimiter, (_req, res) => {
  const bots = botManager.startAllBots();
  res.json({ bots });
});

botRouter.post('/bulk/stop', botActionRateLimiter, (_req, res) => {
  const bots = botManager.stopAllBots();
  res.json({ bots });
});

botRouter.post('/fleet/broadcast', botActionRateLimiter, (req, res) => {
  const parsed = fleetBroadcastSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Invalid fleet broadcast payload.' });
    return;
  }
  try {
    const results = botManager.broadcastFleet(parsed.data);
    res.json({ results });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/', botActionRateLimiter, async (req, res) => {
  const parsed = createBotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bot configuration.' });
    return;
  }
  try {
    const bot = await botManager.createBot(parsed.data);
    res.status(201).json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.patch('/:id', botActionRateLimiter, async (req, res) => {
  const parsed = updateBotSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid bot update payload.' });
    return;
  }
  try {
    const bot = await botManager.updateBot(String(req.params.id), parsed.data);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.delete('/:id', botActionRateLimiter, async (req, res) => {
  try {
    await botManager.deleteBot(String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/start', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.startBot(String(req.params.id));
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/stop', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.stopBot(String(req.params.id));
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/restart', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.restartBot(String(req.params.id));
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/clone', botActionRateLimiter, async (req, res) => {
  try {
    const bot = await botManager.cloneBot(String(req.params.id));
    res.status(201).json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/clear-auth', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.clearAuthCache(String(req.params.id));
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/in-game-auth', botActionRateLimiter, async (req, res) => {
  const parsed = inGameAuthActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Invalid in-game auth request.' });
    return;
  }
  try {
    const bot = await botManager.handleInGameAuthAction(String(req.params.id), parsed.data);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/discord-webhook', botActionRateLimiter, async (req, res) => {
  const parsed = discordWebhookMutationSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid webhook payload.' });
    return;
  }
  try {
    const bot = await botManager.handleDiscordWebhookAction(String(req.params.id), parsed.data);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/discord-webhook/test', botActionRateLimiter, async (req, res) => {
  try {
    const overrideUrl =
      typeof req.body?.webhookUrl === 'string' && req.body.webhookUrl.trim()
        ? req.body.webhookUrl.trim()
        : undefined;
    await botManager.testBotDiscordWebhook(String(req.params.id), overrideUrl);
    res.json({ ok: true });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/navigate', botActionRateLimiter, async (req, res) => {
  const parsed = navigationActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid navigation request.' });
    return;
  }
  try {
    const bot = await botManager.navigateBot(String(req.params.id), parsed.data);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/inventory', botActionRateLimiter, async (req, res) => {
  const parsed = inventoryActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid inventory action.' });
    return;
  }
  try {
    const bot = await botManager.inventoryAction(String(req.params.id), parsed.data);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/scheduled-commands/:ruleId/run', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.runScheduledCommandNow(
      String(req.params.id),
      String(req.params.ruleId)
    );
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/macros/:macroId/run', botActionRateLimiter, (req, res) => {
  try {
    const bot = botManager.runMacro(String(req.params.id), String(req.params.macroId));
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/stash', botActionRateLimiter, async (req, res) => {
  const parsed = stashActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid stash action.' });
    return;
  }
  try {
    const bot = await botManager.stashAction(String(req.params.id), parsed.data.action);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/death-recovery', botActionRateLimiter, async (req, res) => {
  const parsed = deathRecoveryActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message || 'Invalid death recovery action.' });
    return;
  }
  try {
    const bot = await botManager.deathRecoveryAction(String(req.params.id), parsed.data.action);
    res.json({ bot });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.get('/:id/logs', (req, res) => {
  try {
    const logs = botManager.getLogs(String(req.params.id));
    res.json({ logs });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.delete('/:id/logs', (req, res) => {
  try {
    botManager.clearLogs(String(req.params.id));
    res.json({ ok: true });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/chat', botActionRateLimiter, (req, res) => {
  const parsed = chatMessageSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid chat message.' });
    return;
  }
  try {
    botManager.sendChat(String(req.params.id), parsed.data.message);
    res.json({ ok: true });
  } catch (err) {
    handleBotError(res, err);
  }
});

botRouter.post('/:id/command', botActionRateLimiter, async (req, res) => {
  const parsed = botCommandSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid command.' });
    return;
  }
  try {
    await botManager.runCommand(String(req.params.id), parsed.data.command);
    res.json({ ok: true });
  } catch (err) {
    handleBotError(res, err);
  }
});
