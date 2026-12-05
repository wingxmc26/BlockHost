import { useState } from 'react';
import { Check, Copy, ExternalLink, KeyRound } from 'lucide-react';
import type { MsAuthPrompt } from '../shared/types';

export function MsAuthBanner({
  botName,
  prompt,
}: {
  botName: string;
  prompt: MsAuthPrompt;
}) {
  const [copied, setCopied] = useState(false);

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(prompt.userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="p-4 rounded-xl bg-amber-950/30 border border-amber-500/35 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-amber-300 font-semibold">
            <KeyRound className="w-4 h-4 shrink-0" />
            <span>Microsoft Device Authentication Required — {botName}</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            Open Microsoft&apos;s official login page and enter the one-time verification code below
            to authorize this bot&apos;s Xbox Live / Minecraft session.
          </p>
        </div>

        <a
          href={prompt.verificationUri}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap shrink-0"
        >
          <span>Open Microsoft Link</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#0B0E11] border border-[#242B35]">
          <span className="text-xs text-slate-400">Code</span>
          <code className="font-mono text-base font-semibold tracking-wider text-amber-300 select-all">
            {prompt.userCode}
          </code>
        </div>
        <button
          type="button"
          onClick={copyCode}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-[#181D24] hover:bg-[#1E252E] border border-[#242B35] text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy Code'}</span>
        </button>
        <span className="text-xs font-mono text-slate-400 truncate max-w-xs">
          {prompt.verificationUri}
        </span>
      </div>
    </div>
  );
}
