import { useEffect, useState, type FormEvent } from 'react';
import { BellRing, Check, Save, Send, Sliders } from 'lucide-react';
import { api } from '../lib/api';
import type { UserPreferences } from '../shared/types';

export function PlatformSettingsView({
  onPreferencesUpdated,
}: {
  onPreferencesUpdated?: (prefs: UserPreferences) => void;
}) {
  const [prefs, setPrefs] = useState<UserPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const [webhookInput, setWebhookInput] = useState('');
  const [webhookBusy, setWebhookBusy] = useState(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getPreferences()
      .then((res) => {
        if (active) setPrefs(res);
      })
      .catch((err) => {
        if (active) {
          setFeedback({
            type: 'error',
            text: err instanceof Error ? err.message : 'Unable to load hosting preferences.',
          });
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!prefs) return;
    setFeedback(null);
    setSaving(true);
    try {
      const updated = await api.updatePreferences(prefs);
      setPrefs(updated);
      onPreferencesUpdated?.(updated);
      setFeedback({ type: 'ok', text: 'Default hosting preferences saved.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save preferences.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveWebhook = async () => {
    setWebhookFeedback(null);
    setWebhookBusy(true);
    try {
      const updated = await api.saveGlobalDiscordWebhook(webhookInput.trim());
      setPrefs(updated);
      setWebhookInput('');
      onPreferencesUpdated?.(updated);
      setWebhookFeedback({
        type: 'ok',
        text: 'Global Discord webhook saved privately on the server.',
      });
    } catch (err) {
      setWebhookFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save Discord webhook.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleClearWebhook = async () => {
    setWebhookFeedback(null);
    setWebhookBusy(true);
    try {
      const updated = await api.clearGlobalDiscordWebhook();
      setPrefs(updated);
      onPreferencesUpdated?.(updated);
      setWebhookFeedback({ type: 'ok', text: 'Global Discord webhook cleared.' });
    } catch (err) {
      setWebhookFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to clear Discord webhook.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  const handleTestWebhook = async () => {
    setWebhookFeedback(null);
    setWebhookBusy(true);
    try {
      await api.testGlobalDiscordWebhook(webhookInput.trim() || undefined);
      setWebhookFeedback({ type: 'ok', text: 'Test alert sent to Discord webhook.' });
    } catch (err) {
      setWebhookFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Discord webhook test failed.',
      });
    } finally {
      setWebhookBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl bg-[#12161B] border border-[#242B35] rounded-xl p-6 text-sm text-slate-400">
        Loading preferences...
      </div>
    );
  }

  return (
    <div className="max-w-3xl space-y-6">
      <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-6">
        <div className="flex items-center gap-2.5 text-base font-semibold text-slate-50">
          <Sliders className="w-4 h-4 text-emerald-400" />
          <span>Hosting Workspace Preferences</span>
        </div>
        <p className="text-xs text-slate-400 mt-1 leading-relaxed">
          Configure default reconnection behavior for newly created bots, terminal display options,
          and your workspace-wide Discord alert webhook.
        </p>
      </section>

      {prefs && (
        <>
          <form
            onSubmit={handleSave}
            className="bg-[#12161B] border border-[#242B35] rounded-xl p-6 space-y-5"
          >
            {feedback && (
              <div
                role="status"
                className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                    : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
                }`}
              >
                {feedback.type === 'ok' && <Check className="w-3.5 h-3.5 shrink-0" />}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="space-y-3 pb-4 border-b border-[#242B35]">
              <h2 className="text-sm font-semibold text-slate-100">Default Bot Lifecycle &amp; Reconnect Policy</h2>

              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.defaultAlwaysOn ?? true}
                  onChange={(e) =>
                    setPrefs({ ...prefs, defaultAlwaysOn: e.target.checked })
                  }
                  className="w-4 h-4 accent-emerald-500"
                />
                <span>Enable 24/7 Always-On (Auto-start on server reboot) on new bots</span>
              </label>

              <label className="flex items-center gap-2.5 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={prefs.defaultReconnectEnabled}
                  onChange={(e) =>
                    setPrefs({ ...prefs, defaultReconnectEnabled: e.target.checked })
                  }
                  className="w-4 h-4 accent-emerald-500"
                />
                <span>Enable Auto-Reconnect on new bots by default</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2">
                <label className="space-y-1">
                  <span className="text-slate-400">Default Reconnect Delay (ms)</span>
                  <input
                    type="number"
                    min={2000}
                    max={300000}
                    step={500}
                    value={prefs.defaultReconnectDelayMs}
                    onChange={(e) =>
                      setPrefs({ ...prefs, defaultReconnectDelayMs: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                  />
                </label>

                <label className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-400">Default Max Reconnect Attempts</span>
                    <span className="text-[11px] font-mono text-emerald-400">
                      {prefs.defaultMaxReconnectAttempts === 0
                        ? '0 = Unlimited'
                        : `${prefs.defaultMaxReconnectAttempts} max`}
                    </span>
                  </div>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={prefs.defaultMaxReconnectAttempts}
                    onChange={(e) =>
                      setPrefs({ ...prefs, defaultMaxReconnectAttempts: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 font-mono tabular-nums bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-100">Console Defaults</h2>
              <div className="flex flex-wrap gap-6 text-sm text-slate-200">
                <label className="inline-flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.consoleAutoScroll}
                    onChange={(e) =>
                      setPrefs({ ...prefs, consoleAutoScroll: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Auto-scroll console</span>
                </label>

                <label className="inline-flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.consoleTimestamps}
                    onChange={(e) =>
                      setPrefs({ ...prefs, consoleTimestamps: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>Show log timestamps</span>
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Saving...' : 'Save Preferences'}</span>
              </button>
            </div>
          </form>

          <section className="bg-[#12161B] border border-[#242B35] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#242B35]">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                  <BellRing className="w-4 h-4 text-emerald-400" />
                  <span>Global Discord Webhook</span>
                </div>
                <p className="text-xs text-slate-400 mt-0.5">
                  Shared Discord channel alert target used by any bot configured to inherit the
                  global webhook. Stored privately on the server.
                </p>
              </div>
              <span
                className={`text-xs font-mono ${
                  prefs.hasGlobalDiscordWebhook ? 'text-emerald-400' : 'text-slate-500'
                }`}
              >
                {prefs.hasGlobalDiscordWebhook ? 'Configured' : 'Not set'}
              </span>
            </div>

            {webhookFeedback && (
              <div
                role="status"
                className={`p-3 rounded-lg border text-xs flex items-center gap-2 ${
                  webhookFeedback.type === 'ok'
                    ? 'bg-emerald-950/35 border-emerald-500/35 text-emerald-200'
                    : 'bg-rose-950/35 border-rose-500/35 text-rose-200'
                }`}
              >
                {webhookFeedback.type === 'ok' && <Check className="w-3.5 h-3.5 shrink-0" />}
                <span>{webhookFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="password"
                autoComplete="off"
                value={webhookInput}
                onChange={(e) => setWebhookInput(e.target.value)}
                placeholder={
                  prefs.hasGlobalDiscordWebhook
                    ? 'Enter new https://discord.com/api/webhooks/... URL to replace'
                    : 'https://discord.com/api/webhooks/...'
                }
                className="flex-1 px-3 py-2 text-xs font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
              />
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={webhookBusy || !webhookInput.trim()}
                  onClick={() => void handleSaveWebhook()}
                  className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  Save Webhook
                </button>
                <button
                  type="button"
                  disabled={
                    webhookBusy || (!prefs.hasGlobalDiscordWebhook && !webhookInput.trim())
                  }
                  onClick={() => void handleTestWebhook()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1F2630] border border-[#242B35] text-slate-200 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Send Test Ping</span>
                </button>
                {prefs.hasGlobalDiscordWebhook && (
                  <button
                    type="button"
                    disabled={webhookBusy}
                    onClick={() => void handleClearWebhook()}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-[#242B35] bg-[#181D24] hover:bg-rose-950/50 hover:border-rose-500/40 text-slate-300 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
