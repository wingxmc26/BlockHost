import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { botManager } from '../bot/botManager.ts';
import type {
  BotView,
  ConsoleLogEntry,
  WsClientMessage,
  WsServerMessage,
} from '../../src/shared/types.ts';

interface ClientMeta {
  ws: WebSocket;
  subscribedBotId: string | null;
}

export class RealtimeWsServer {
  private wss: WebSocketServer | null = null;
  private clients = new Set<ClientMeta>();
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null;

  public attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    this.wss.on('connection', (ws) => {
      const meta: ClientMeta = {
        ws,
        subscribedBotId: null,
      };
      this.clients.add(meta);
      this.send(ws, { type: 'bots:snapshot', bots: botManager.listBots() });

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as WsClientMessage;
          this.handleMessage(meta, msg);
        } catch {
          // ignore malformed JSON frames
        }
      });

      ws.on('close', () => {
        this.clients.delete(meta);
      });

      ws.on('error', () => {
        this.clients.delete(meta);
      });
    });

    botManager.on('bot:state', (view: BotView) => {
      for (const client of this.clients) {
        this.send(client.ws, { type: 'bot:state', bot: view });
      }
    });

    botManager.on(
      'bot:telemetry',
      (payload: {
        botId: string;
        playerPosition: { x: number; y: number; z: number } | null;
        health: number | null;
        food: number | null;
        radar: import('../../src/shared/types.ts').RadarSnapshot | null;
        inventory: import('../../src/shared/types.ts').InventorySnapshot | null;
        navigation: import('../../src/shared/types.ts').NavigationState;
        onlinePlayers?: import('../../src/shared/types.ts').OnlinePlayerEntry[];
        lastDeath?: import('../../src/shared/types.ts').DeathRecord | null;
        farmingActive?: import('../../src/shared/types.ts').FarmingRuntimeStatus;
      }) => {
        for (const client of this.clients) {
          this.send(client.ws, { type: 'bot:telemetry', ...payload });
        }
      }
    );

    botManager.on('bot:log', (entry: ConsoleLogEntry) => {
      for (const client of this.clients) {
        if (client.subscribedBotId === null || client.subscribedBotId === entry.botId) {
          this.send(client.ws, { type: 'bot:log', entry });
        }
      }
    });

    botManager.on('bot:deleted', (payload: { botId: string }) => {
      for (const client of this.clients) {
        this.send(client.ws, { type: 'bot:deleted', botId: payload.botId });
      }
    });

    botManager.on('bot:logs:cleared', (payload: { botId: string }) => {
      for (const client of this.clients) {
        this.send(client.ws, { type: 'bot:logs:cleared', botId: payload.botId });
      }
    });

    this.heartbeatInterval = setInterval(() => {
      for (const client of this.clients) {
        if (client.ws.readyState === WebSocket.OPEN) {
          client.ws.ping();
        }
      }
    }, 25000);
  }

  private handleMessage(meta: ClientMeta, msg: WsClientMessage): void {
    if (msg.type === 'ping') {
      this.send(meta.ws, { type: 'pong', timestamp: new Date().toISOString() });
      return;
    }

    if (msg.type === 'subscribe:logs' && typeof msg.botId === 'string') {
      try {
        const logs = botManager.getLogs(msg.botId);
        meta.subscribedBotId = msg.botId;
        this.send(meta.ws, { type: 'bot:logs:init', botId: msg.botId, logs });
      } catch {
        // ignore missing bot subscription
      }
    }
  }

  private send(ws: WebSocket, payload: WsServerMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  public close(): void {
    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }
    for (const client of this.clients) {
      try {
        client.ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    this.wss?.close();
    this.wss = null;
  }
}

export const realtimeWs = new RealtimeWsServer();
