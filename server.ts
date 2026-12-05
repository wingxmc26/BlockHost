import dns from 'node:dns';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { env } from './server/config/env.ts';
import { store } from './server/storage/store.ts';
import { botManager } from './server/bot/botManager.ts';
import { apiRateLimiter } from './server/middleware/security.ts';
import { settingsRouter } from './server/routes/settingsRoutes.ts';
import { botRouter } from './server/routes/botRoutes.ts';
import { realtimeWs } from './server/ws/wsServer.ts';

// Prefer IPv4 first and raise Happy Eyeballs socket attempt timeout (default 250ms)
// so dual-stack Minecraft hosts do not throw AggregateError on cloud runtimes without IPv6 routing.
dns.setDefaultResultOrder('ipv4first');
if (typeof net.setDefaultAutoSelectFamilyAttemptTimeout === 'function') {
  net.setDefaultAutoSelectFamilyAttemptTimeout(5000);
}

async function bootstrap(): Promise<void> {
  store.init();
  botManager.init();

  const app = express();
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  // Basic security headers (compatible with iframe preview without X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', apiRateLimiter);

  app.get('/api/health', (_req, res) => {
    const allBots = store.getBots();
    res.json({
      status: 'ok',
      uptimeSeconds: Math.floor(process.uptime()),
      configuredBots: allBots.length,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/preferences', settingsRouter);
  app.use('/api/bots', botRouter);

  const server = http.createServer(app);
  realtimeWs.attach(server);

  if (!env.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('/{*splat}', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  server.listen(env.port, env.host, () => {
    console.log(`[CraftRelay] Server listening on http://${env.host}:${env.port} (${env.nodeEnv})`);
  });

  let shuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[CraftRelay] Received ${signal}; shutting down active bots and server...`);
    botManager.shutdownAll();
    realtimeWs.close();
    server.close(() => {
      console.log('[CraftRelay] Clean shutdown complete.');
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));

  // Prevent unhandled socket/protocol errors inside bot sub-libraries from crashing the host
  process.on('uncaughtException', (err) => {
    console.error('[CraftRelay] Uncaught exception isolated:', err?.message || err);
  });
  process.on('unhandledRejection', (reason) => {
    console.error('[CraftRelay] Unhandled rejection isolated:', reason);
  });
}

bootstrap().catch((err) => {
  console.error('[CraftRelay] Fatal startup error:', err);
  process.exit(1);
});
