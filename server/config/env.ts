import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const parsePositiveInt = (val: string | undefined, fallback: number): number => {
  const parsed = Number.parseInt(val ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const resolvedDataDir = path.resolve(process.cwd(), process.env.DATA_DIR?.trim() || './data');

export const env = {
  nodeEnv: process.env.NODE_ENV?.trim() || 'development',
  isProduction: process.env.NODE_ENV?.trim() === 'production',
  port: parsePositiveInt(process.env.PORT, 3000),
  host: process.env.HOST?.trim() || '0.0.0.0',
  appUrl: process.env.APP_URL?.trim() || '',
  dataDir: resolvedDataDir,
  authCacheDir: path.join(resolvedDataDir, 'auth_cache'),
  trustProxy: process.env.TRUST_PROXY !== 'false',
  maxGlobalBots: parsePositiveInt(process.env.MAX_GLOBAL_BOTS, 25),
  consoleBufferLimit: parsePositiveInt(process.env.CONSOLE_BUFFER_LIMIT, 400),
} as const;
