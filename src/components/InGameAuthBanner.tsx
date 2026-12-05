import { useEffect, useState, type FormEvent } from 'react';
import { ShieldAlert, Send } from 'lucide-react';
import { api } from '../lib/api';
import type {
  BotView,
  InGameAuthCommandFormat,
  InGameAuthPrompt,
} from '../shared/types';

interface InGameAuthBannerProps {
  botId: string;
  botName: string;
  defaultFormat: InGameAuthCommandFormat;
  prompt: InGameAuthPrompt;
  onUpdated?: (bot: BotView) => void;
}

export function InGameAuthBanner({
  botId,
  botName,
  defaultFormat,
  prompt,
  onUpdated,
}: InGameAuthBannerProps) {
  const [action, setAction] = useState<'login' | 'register'>(prompt.detectedAction);
  const [commandFormat, setCommandFormat] = useState<InGameAuthCommandFormat>(defaultFormat);
  const [password, setPassword] = useState('');
  const [savePassword, setSavePassword] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setAction(prompt.detectedAction);
  }, [prompt.detectedAction, prompt.detectedAt]);

  useEffect(() => {
    setCommandFormat(defaultFormat);
  }, [defaultFormat]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (password.trim().length < 3) {
      setError('Password must be at least 3 characters.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.respondInGameAuth(botId, {
        action,
        password,
        savePassword,
        commandFormat,
      });
      setPassword('');
      onUpdated?.(res.bot);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit login/register command.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="p-3.5 rounded-xl bg-amber-950/25 border border-amber-500/35 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <div className="text-xs font-semibold text-amber-200">
              {prompt.detectedAction === 'register'
                ? `First-Time Join Detected (${botName}) — Register Required`
                : `In-Game Login Prompt Detected (${botName})`}
            </div>
            <p className="text-[11px] font-mono text-amber-100/80 mt-0.5 break-words">
              Server: &ldquo;{prompt.rawMessage}&rdquo;
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono text-amber-300 shrink-0">
          {prompt.autoHandled ? 'Auto-responding...' : prompt.suggestedCommand}
        </span>
      </div>

      {error && (
        <div className="text-xs text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded-lg px-2.5 py-1.5">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <select
            aria-label="In-game auth action"
            value={action}
            onChange={(e) => setAction(e.target.value as 'login' | 'register')}
            className="sm:col-span-3 px-2.5 py-1.5 text-xs font-medium bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 focus:outline-none focus:border-emerald-500"
          >
            <option value="register">/register (New)</option>
            <option value="login">/login (Existing)</option>
          </select>

          <select
            aria-label="In-game auth command format"
            value={commandFormat}
            onChange={(e) => setCommandFormat(e.target.value as InGameAuthCommandFormat)}
            className="sm:col-span-4 px-2.5 py-1.5 text-xs font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-200 focus:outline-none focus:border-emerald-500"
          >
            <option value="double_register">/register &lt;pw&gt; &lt;pw&gt;</option>
            <option value="single_register">/register &lt;pw&gt;</option>
            <option value="short_cmd">/reg &amp; /l</option>
          </select>

          <input
            type="password"
            required
            minLength={3}
            maxLength={64}
            autoComplete="off"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Server auth password"
            className="sm:col-span-5 px-3 py-1.5 text-xs font-mono bg-[#0B0E11] border border-[#242B35] rounded-lg text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={savePassword}
              onChange={(e) => setSavePassword(e.target.checked)}
              className="w-3.5 h-3.5 accent-emerald-500"
            />
            <span>Save password privately on server for future auto-login</span>
          </label>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white transition-colors cursor-pointer whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{submitting ? 'Sending...' : action === 'register' ? 'Send Register' : 'Send Login'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
