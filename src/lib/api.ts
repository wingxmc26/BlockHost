import type {
  BotConfig,
  BotEdition,
  BotView,
  ConsoleLogEntry,
  FleetBroadcastResultItem,
  InGameAuthCommandFormat,
  MacroStep,
  ServerPingResult,
  UserPreferences,
} from '../shared/types';

class ApiClient {
  private async request<T>(path: string, options: RequestInit = {}): Promise<T> {
    const headers = new Headers(options.headers);
    if (!headers.has('Content-Type') && options.body) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(path, {
      ...options,
      headers,
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg =
        typeof (data as { error?: string }).error === 'string'
          ? (data as { error: string }).error
          : `Request failed (${res.status})`;
      throw new Error(msg);
    }
    return data as T;
  }

  public getPreferences(): Promise<UserPreferences> {
    return this.request('/api/preferences');
  }

  public updatePreferences(prefs: UserPreferences): Promise<UserPreferences> {
    return this.request('/api/preferences', {
      method: 'PUT',
      body: JSON.stringify(prefs),
    });
  }

  public listBots(): Promise<{ bots: BotView[] }> {
    return this.request('/api/bots');
  }

  public createBot(payload: {
    name: string;
    edition: BotConfig['edition'];
    connectionMode: BotConfig['connectionMode'];
    serverIp: string;
    serverPort: number;
    username: string;
    mcVersion: string;
    authMode: BotConfig['authMode'];
    notes?: string;
    schedule?: BotConfig['schedule'];
    autoCycle?: BotConfig['autoCycle'];
    inGameAuth?: BotConfig['inGameAuth'];
    automation?: BotConfig['automation'];
    safety?: BotConfig['safety'];
    chatAutomation?: BotConfig['chatAutomation'];
    proximityGuard?: BotConfig['proximityGuard'];
    gearNav?: BotConfig['gearNav'];
    alerts?: BotConfig['alerts'];
    scheduledCommands?: BotConfig['scheduledCommands'];
    farming?: BotConfig['farming'];
    stash?: BotConfig['stash'];
    macros?: BotConfig['macros'];
    deathRecovery?: BotConfig['deathRecovery'];
    playerActivity?: BotConfig['playerActivity'];
    alwaysOn?: boolean;
    reconnect?: BotConfig['reconnect'];
  }): Promise<{ bot: BotView }> {
    return this.request('/api/bots', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public updateBot(
    botId: string,
    payload: Partial<
      Pick<
        BotConfig,
        | 'name'
        | 'edition'
        | 'connectionMode'
        | 'serverIp'
        | 'serverPort'
        | 'username'
        | 'mcVersion'
        | 'authMode'
        | 'notes'
        | 'afk'
        | 'reconnect'
        | 'schedule'
        | 'autoCycle'
        | 'inGameAuth'
        | 'automation'
        | 'safety'
        | 'chatAutomation'
        | 'proximityGuard'
        | 'gearNav'
        | 'alerts'
        | 'scheduledCommands'
        | 'farming'
        | 'stash'
        | 'macros'
        | 'deathRecovery'
        | 'playerActivity'
        | 'alwaysOn'
      >
    >
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  }

  public deleteBot(botId: string): Promise<{ ok: boolean }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}`, {
      method: 'DELETE',
    });
  }

  public startBot(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/start`, { method: 'POST' });
  }

  public stopBot(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/stop`, { method: 'POST' });
  }

  public restartBot(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/restart`, { method: 'POST' });
  }

  public cloneBot(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/clone`, { method: 'POST' });
  }

  public startAllBots(): Promise<{ bots: BotView[] }> {
    return this.request('/api/bots/bulk/start', { method: 'POST' });
  }

  public stopAllBots(): Promise<{ bots: BotView[] }> {
    return this.request('/api/bots/bulk/stop', { method: 'POST' });
  }

  public pingServer(payload: {
    edition: BotEdition;
    serverIp: string;
    serverPort: number;
    mcVersion?: string;
  }): Promise<{ ping: ServerPingResult }> {
    return this.request('/api/bots/ping', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public clearBotAuth(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/clear-auth`, { method: 'POST' });
  }

  public saveInGamePassword(botId: string, password: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/in-game-auth`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'save_password', password }),
    });
  }

  public clearInGamePassword(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/in-game-auth`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'clear_password' }),
    });
  }

  public respondInGameAuth(
    botId: string,
    payload: {
      action: 'login' | 'register';
      password: string;
      savePassword: boolean;
      commandFormat?: InGameAuthCommandFormat;
    }
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/in-game-auth`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'respond', ...payload }),
    });
  }

  public saveGlobalDiscordWebhook(webhookUrl: string): Promise<UserPreferences> {
    return this.request('/api/preferences/discord-webhook', {
      method: 'POST',
      body: JSON.stringify({ mode: 'save', webhookUrl }),
    });
  }

  public clearGlobalDiscordWebhook(): Promise<UserPreferences> {
    return this.request('/api/preferences/discord-webhook', {
      method: 'POST',
      body: JSON.stringify({ mode: 'clear' }),
    });
  }

  public testGlobalDiscordWebhook(webhookUrl?: string): Promise<{ ok: boolean }> {
    return this.request('/api/preferences/discord-webhook/test', {
      method: 'POST',
      body: JSON.stringify(webhookUrl ? { webhookUrl } : {}),
    });
  }

  public saveBotDiscordWebhook(botId: string, webhookUrl: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/discord-webhook`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'save', webhookUrl }),
    });
  }

  public clearBotDiscordWebhook(botId: string): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/discord-webhook`, {
      method: 'POST',
      body: JSON.stringify({ mode: 'clear' }),
    });
  }

  public testBotDiscordWebhook(botId: string, webhookUrl?: string): Promise<{ ok: boolean }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/discord-webhook/test`, {
      method: 'POST',
      body: JSON.stringify(webhookUrl ? { webhookUrl } : {}),
    });
  }

  public navigateBot(
    botId: string,
    payload:
      | { action: 'goto'; x: number; y: number; z: number }
      | { action: 'follow'; username: string }
      | { action: 'sethome' | 'home' | 'stop' }
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/navigate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public inventoryAction(
    botId: string,
    payload: { action: 'equip_best' | 'drop_junk' } | { action: 'drop_slot'; slot: number }
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/inventory`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public runScheduledCommandNow(botId: string, ruleId: string): Promise<{ bot: BotView }> {
    return this.request(
      `/api/bots/${encodeURIComponent(botId)}/scheduled-commands/${encodeURIComponent(ruleId)}/run`,
      { method: 'POST' }
    );
  }

  public runMacro(botId: string, macroId: string): Promise<{ bot: BotView }> {
    return this.request(
      `/api/bots/${encodeURIComponent(botId)}/macros/${encodeURIComponent(macroId)}/run`,
      { method: 'POST' }
    );
  }

  public stashAction(
    botId: string,
    action: 'stash_now' | 'scan_nearest_chest'
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/stash`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  }

  public deathRecoveryAction(
    botId: string,
    action: 'walk_back' | 'run_back_command' | 'clear'
  ): Promise<{ bot: BotView }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/death-recovery`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  }

  public broadcastFleet(payload: {
    botIds: string[];
    mode: 'command' | 'macro';
    command?: string;
    macroName?: string;
    steps?: MacroStep[];
    staggerMs: number;
  }): Promise<{ results: FleetBroadcastResultItem[] }> {
    return this.request('/api/bots/fleet/broadcast', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  public getLogs(botId: string): Promise<{ logs: ConsoleLogEntry[] }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/logs`);
  }

  public clearLogs(botId: string): Promise<{ ok: boolean }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/logs`, { method: 'DELETE' });
  }

  public sendChat(botId: string, message: string): Promise<{ ok: boolean }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/chat`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    });
  }

  public runCommand(botId: string, command: string): Promise<{ ok: boolean }> {
    return this.request(`/api/bots/${encodeURIComponent(botId)}/command`, {
      method: 'POST',
      body: JSON.stringify({ command }),
    });
  }
}

export const api = new ApiClient();
