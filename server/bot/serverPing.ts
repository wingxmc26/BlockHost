import dns from 'node:dns';
import net from 'node:net';
import bedrock from 'bedrock-protocol';
import mcp from 'minecraft-protocol';
import { formatEngineError } from './engines/types.ts';
import { stripFormattingCodes } from './inGameAuthHelper.ts';
import type { BotEdition, ServerPingResult } from '../../src/shared/types.ts';

function extractMotd(description: unknown): string | null {
  if (!description) return null;
  if (typeof description === 'string') {
    const clean = stripFormattingCodes(description);
    return clean || null;
  }
  if (typeof description === 'object') {
    const obj = description as { text?: unknown; extra?: unknown[] };
    let parts = '';
    if (typeof obj.text === 'string') parts += obj.text;
    if (Array.isArray(obj.extra)) {
      parts += obj.extra.map((child) => extractMotd(child) ?? '').join('');
    }
    const clean = stripFormattingCodes(parts);
    return clean || null;
  }
  return null;
}

export async function pingMinecraftServer(input: {
  edition: BotEdition;
  serverIp: string;
  serverPort: number;
  mcVersion?: string;
}): Promise<ServerPingResult> {
  const startedAt = Date.now();
  try {
    if (input.edition === 'bedrock') {
      const ad = await bedrock.ping({
        host: input.serverIp,
        port: input.serverPort,
        timeout: 4000,
      });
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const motdRaw = [ad.motd, ad.levelName].filter(Boolean).join(' — ');
      return {
        online: true,
        latencyMs,
        version: ad.version ? String(ad.version) : null,
        motd: motdRaw ? stripFormattingCodes(motdRaw) : null,
        playersOnline: typeof ad.playersOnline === 'number' ? ad.playersOnline : null,
        playersMax: typeof ad.playersMax === 'number' ? ad.playersMax : null,
      };
    }

    const versionOption =
      input.mcVersion && input.mcVersion.trim().toLowerCase() !== 'auto'
        ? input.mcVersion.trim()
        : undefined;

    const rawHost = input.serverIp.trim();
    const rawPort = Number(input.serverPort) || 25565;

    const pingPromise = (mcp.ping as unknown as (opts: unknown) => Promise<unknown>)({
      host: rawHost,
      port: rawPort,
      ...(versionOption ? { version: versionOption } : {}),
      connect: (client: any) => {
        const connectSocket = (targetHost: string, targetPort: number) => {
          const socket = net.connect({
            host: targetHost,
            port: targetPort,
            family: 4,
          });
          client.setSocket(socket);
        };

        if (rawPort === 25565 && net.isIP(rawHost) === 0 && rawHost !== 'localhost') {
          dns.resolveSrv(`_minecraft._tcp.${rawHost}`, (err, addresses) => {
            if (!err && addresses && addresses.length > 0) {
              connectSocket(addresses[0].name, addresses[0].port);
            } else {
              connectSocket(rawHost, rawPort);
            }
          });
        } else {
          connectSocket(rawHost, rawPort);
        }
      },
    });

    const timeoutPromise = new Promise<never>((_resolve, reject) => {
      setTimeout(() => reject(new Error('Java server ping timed out (4s)')), 4000);
    });

    const res = (await Promise.race([pingPromise, timeoutPromise])) as {
      latency?: number;
      version?: { name?: string };
      description?: unknown;
      players?: { online?: number; max?: number };
    };

    const latencyMs =
      typeof res.latency === 'number' && res.latency >= 0
        ? Math.round(res.latency)
        : Math.max(1, Date.now() - startedAt);

    return {
      online: true,
      latencyMs,
      version: res.version?.name ? stripFormattingCodes(res.version.name) : null,
      motd: extractMotd(res.description),
      playersOnline: typeof res.players?.online === 'number' ? res.players.online : null,
      playersMax: typeof res.players?.max === 'number' ? res.players.max : null,
    };
  } catch (err) {
    return {
      online: false,
      latencyMs: null,
      version: null,
      motd: null,
      playersOnline: null,
      playersMax: null,
      error: formatEngineError(err),
    };
  }
}
