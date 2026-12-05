import { Router } from 'express';
import { preferencesSchema } from '../middleware/security.ts';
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
  res.json(parsed.data);
});
