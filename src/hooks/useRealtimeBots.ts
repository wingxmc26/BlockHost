import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { BotView, ConsoleLogEntry, WsServerMessage } from '../shared/types';

export function useRealtimeBots(selectedConsoleBotId: string | null) {
  const [bots, setBots] = useState<BotView[]>([]);
  const [logsByBot, setLogsByBot] = useState<Record<string, ConsoleLogEntry[]>>({});
  const [wsConnected, setWsConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tickNow, setTickNow] = useState(() => Date.now());
  const wsRef = useRef<WebSocket | null>(null);
  const selectedBotRef = useRef<string | null>(selectedConsoleBotId);

  useEffect(() => {
    selectedBotRef.current = selectedConsoleBotId;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && selectedConsoleBotId) {
      wsRef.current.send(JSON.stringify({ type: 'subscribe:logs', botId: selectedConsoleBotId }));
    }
  }, [selectedConsoleBotId]);

  useEffect(() => {
    const id = setInterval(() => {
      setTickNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const refreshBots = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.listBots();
      setBots(res.bots);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load bots.');
    } finally {
      setLoading(false);
    }
  }, []);

  const seedBotLogs = useCallback((botId: string, logs: ConsoleLogEntry[]) => {
    setLogsByBot((prev) => ({
      ...prev,
      [botId]: logs,
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    void refreshBots();

    const connectWs = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        attempt = 0;
        setWsConnected(true);
        if (selectedBotRef.current) {
          ws.send(JSON.stringify({ type: 'subscribe:logs', botId: selectedBotRef.current }));
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WsServerMessage;
          switch (msg.type) {
            case 'bots:snapshot': {
              setBots(msg.bots);
              setLoading(false);
              break;
            }
            case 'bot:state': {
              setBots((prev) => {
                const idx = prev.findIndex((b) => b.config.id === msg.bot.config.id);
                if (idx === -1) return [msg.bot, ...prev];
                const next = [...prev];
                next[idx] = msg.bot;
                return next;
              });
              break;
            }
            case 'bot:telemetry': {
              setBots((prev) =>
                prev.map((b) =>
                  b.config.id === msg.botId
                    ? {
                        ...b,
                        runtime: {
                          ...b.runtime,
                          playerPosition: msg.playerPosition,
                          health: msg.health,
                          food: msg.food,
                          radar: msg.radar,
                          inventory: msg.inventory,
                          navigation: msg.navigation,
                          ...(msg.onlinePlayers !== undefined
                            ? { onlinePlayers: msg.onlinePlayers }
                            : {}),
                          ...(msg.lastDeath !== undefined ? { lastDeath: msg.lastDeath } : {}),
                          ...(msg.farmingActive !== undefined
                            ? { farmingActive: msg.farmingActive }
                            : {}),
                        },
                      }
                    : b
                )
              );
              break;
            }
            case 'bot:deleted': {
              setBots((prev) => prev.filter((b) => b.config.id !== msg.botId));
              setLogsByBot((prev) => {
                const copy = { ...prev };
                delete copy[msg.botId];
                return copy;
              });
              break;
            }
            case 'bot:logs:init': {
              setLogsByBot((prev) => ({
                ...prev,
                [msg.botId]: msg.logs,
              }));
              break;
            }
            case 'bot:log': {
              setLogsByBot((prev) => {
                const existing = prev[msg.entry.botId] ?? [];
                if (existing.some((e) => e.id === msg.entry.id)) {
                  return prev;
                }
                const nextLogs = [...existing, msg.entry].slice(-400);
                return {
                  ...prev,
                  [msg.entry.botId]: nextLogs,
                };
              });
              break;
            }
            case 'bot:logs:cleared': {
              setLogsByBot((prev) => ({
                ...prev,
                [msg.botId]: [],
              }));
              break;
            }
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        wsRef.current = null;
        if (!cancelled) {
          attempt += 1;
          const delay = Math.min(15000, 1000 * Math.pow(1.6, attempt));
          reconnectTimer = setTimeout(connectWs, delay);
        }
      };
    };

    connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [refreshBots]);

  const liveBots = bots.map((bot) => {
    if (bot.runtime.status !== 'online' || !bot.runtime.connectedAt) {
      return bot;
    }
    const connectedMs = Date.parse(bot.runtime.connectedAt);
    if (Number.isNaN(connectedMs)) return bot;
    const liveDelta = Math.max(0, Math.floor((tickNow - connectedMs) / 1000));
    const baseTotal = Math.max(0, bot.runtime.totalUptimeSeconds - bot.runtime.uptimeSeconds);
    return {
      ...bot,
      runtime: {
        ...bot.runtime,
        uptimeSeconds: liveDelta,
        totalUptimeSeconds: baseTotal + liveDelta,
      },
    };
  });

  return {
    bots: liveBots,
    logsByBot,
    wsConnected,
    loading,
    loadError,
    refreshBots,
    seedBotLogs,
    setBots,
  };
}
