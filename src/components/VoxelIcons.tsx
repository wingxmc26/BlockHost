import type { BotConnectionMode, BotStatus } from '../shared/types';
import { getStatusMeta } from '../lib/formatters';

export function CraftRelayMark({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <path d="M16 3L28 9.8V22.2L16 29L4 22.2V9.8L16 3Z" fill="#181D24" stroke="#22C55E" strokeWidth="1.75" />
      <path d="M16 3L28 9.8L16 16.5L4 9.8L16 3Z" fill="#16A34A" fillOpacity="0.32" />
      <path d="M16 16.5V29" stroke="#22C55E" strokeWidth="1.5" strokeOpacity="0.6" />
      <path d="M4 9.8L16 16.5L28 9.8" stroke="#22C55E" strokeWidth="1.5" strokeOpacity="0.8" />
      <rect x="13" y="13.5" width="6" height="6" rx="1" fill="#22C55E" />
    </svg>
  );
}

export function EditionVoxelIcon({
  mode,
  className = 'w-5 h-5',
}: {
  mode: BotConnectionMode;
  className?: string;
}) {
  if (mode === 'java_direct') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="3" fill="#14532D" fillOpacity="0.45" stroke="#22C55E" strokeWidth="1.5" />
        <rect x="7" y="7" width="4" height="4" fill="#22C55E" />
        <rect x="13" y="7" width="4" height="4" fill="#22C55E" fillOpacity="0.5" />
        <rect x="7" y="13" width="10" height="4" fill="#22C55E" fillOpacity="0.75" />
      </svg>
    );
  }
  if (mode === 'geyser_bedrock') {
    return (
      <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="3" fill="#0C4A6E" fillOpacity="0.45" stroke="#38BDF8" strokeWidth="1.5" />
        <path d="M7 12H17M12 7L17 12L12 17" stroke="#38BDF8" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="3" fill="#422006" fillOpacity="0.45" stroke="#F59E0B" strokeWidth="1.5" />
      <path d="M12 6L17 9V15L12 18L7 15V9L12 6Z" stroke="#F59E0B" strokeWidth="1.5" />
    </svg>
  );
}

export function LiveStatusIndicator({ status }: { status: BotStatus }) {
  const meta = getStatusMeta(status);
  return (
    <span className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap shrink-0 ${meta.textClass}`}>
      <span
        className={`w-2 h-2 rounded-xs ${meta.dotClass}`}
        aria-hidden="true"
      />
      <span>{meta.label}</span>
    </span>
  );
}
