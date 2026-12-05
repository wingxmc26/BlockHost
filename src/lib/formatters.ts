import type {
  BotConnectionMode,
  BotEdition,
  BotScheduleConfig,
  BotStatus,
} from '../shared/types';

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatCountdown(targetIso: string | null, nowMs: number): string | null {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return null;
  const remainingSec = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  return formatDuration(remainingSec);
}

export function getLiveUptimeSeconds(
  status: BotStatus,
  connectedAt: string | null,
  fallbackSeconds: number,
  nowMs: number
): number {
  if (status !== 'online' || !connectedAt) return fallbackSeconds;
  const startMs = Date.parse(connectedAt);
  if (Number.isNaN(startMs)) return fallbackSeconds;
  return Math.max(fallbackSeconds, Math.floor((nowMs - startMs) / 1000));
}

export function formatTimeShort(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatScheduleSummary(schedule: BotScheduleConfig): string {
  if (!schedule.enabled) return 'Manual';
  if (schedule.mode === 'once') {
    if (!schedule.runAt) return 'One-time (unset)';
    return schedule.stopAt
      ? `Once ${formatDateTime(schedule.runAt)} – ${formatDateTime(schedule.stopAt)}`
      : `Once at ${formatDateTime(schedule.runAt)}`;
  }
  const range = schedule.stopTime
    ? `${schedule.startTime}–${schedule.stopTime}`
    : `Start ${schedule.startTime}`;
  return `${range} (${schedule.timezone})`;
}

export function formatConnectionMode(mode: BotConnectionMode): string {
  switch (mode) {
    case 'java_direct':
      return 'Java Direct';
    case 'geyser_bedrock':
      return 'Geyser (Bedrock)';
    case 'bedrock_native':
      return 'Bedrock Native';
  }
}

export function formatEdition(edition: BotEdition): string {
  return edition === 'java' ? 'Java Edition' : 'Bedrock Edition';
}

export function getStatusMeta(status: BotStatus): {
  label: string;
  textClass: string;
  dotClass: string;
  borderClass: string;
} {
  switch (status) {
    case 'online':
      return {
        label: 'Online',
        textClass: 'text-emerald-400',
        dotClass: 'bg-emerald-500',
        borderClass: 'border-emerald-500/30',
      };
    case 'waiting':
      return {
        label: 'Delay Active',
        textClass: 'text-amber-300',
        dotClass: 'bg-amber-400',
        borderClass: 'border-amber-500/30',
      };
    case 'connecting':
      return {
        label: 'Connecting',
        textClass: 'text-sky-400',
        dotClass: 'bg-sky-400',
        borderClass: 'border-sky-500/30',
      };
    case 'authenticating':
      return {
        label: 'Microsoft Auth',
        textClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        borderClass: 'border-amber-500/30',
      };
    case 'reconnecting':
      return {
        label: 'Reconnecting',
        textClass: 'text-amber-400',
        dotClass: 'bg-amber-400',
        borderClass: 'border-amber-500/30',
      };
    case 'crashed':
      return {
        label: 'Crashed',
        textClass: 'text-rose-400',
        dotClass: 'bg-rose-500',
        borderClass: 'border-rose-500/30',
      };
    case 'offline':
    default:
      return {
        label: 'Offline',
        textClass: 'text-slate-400',
        dotClass: 'bg-slate-500',
        borderClass: 'border-slate-700',
      };
  }
}
