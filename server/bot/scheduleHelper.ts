import type { BotScheduleConfig } from '../../src/shared/types.ts';

export interface ScheduleEvaluation {
  shouldStart: boolean;
  shouldStop: boolean;
  windowKey: string | null;
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function parseHhMm(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number.parseInt(hStr || '0', 10);
  const m = Number.parseInt(mStr || '0', 10);
  return h * 60 + m;
}

function getZonedClock(date: Date, timeZone: string): {
  dateKey: string;
  weekday: number;
  minutesOfDay: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  let hour = Number.parseInt(get('hour'), 10);
  if (hour === 24) hour = 0;
  const minute = Number.parseInt(get('minute'), 10);
  const weekday = WEEKDAY_MAP[get('weekday')] ?? date.getUTCDay();

  return {
    dateKey: `${year}-${month}-${day}`,
    weekday,
    minutesOfDay: hour * 60 + minute,
  };
}

export function evaluateSchedule(
  schedule: BotScheduleConfig,
  nowMs: number = Date.now()
): ScheduleEvaluation {
  if (!schedule.enabled) {
    return { shouldStart: false, shouldStop: false, windowKey: null };
  }

  if (schedule.mode === 'once') {
    const runMs = schedule.runAt ? Date.parse(schedule.runAt) : Number.NaN;
    if (Number.isNaN(runMs)) {
      return { shouldStart: false, shouldStop: false, windowKey: null };
    }

    const key = `once:${schedule.runAt}`;
    const stopMs = schedule.stopAt ? Date.parse(schedule.stopAt) : Number.NaN;

    if (!Number.isNaN(stopMs) && stopMs > runMs) {
      if (nowMs >= runMs && nowMs < stopMs) {
        return { shouldStart: true, shouldStop: false, windowKey: key };
      }
      if (nowMs >= stopMs) {
        return { shouldStart: false, shouldStop: true, windowKey: key };
      }
      return { shouldStart: false, shouldStop: false, windowKey: null };
    }

    // Start-only one-time trigger (5-minute trigger window so missed ticks still launch)
    if (nowMs >= runMs && nowMs < runMs + 5 * 60 * 1000) {
      return { shouldStart: true, shouldStop: false, windowKey: key };
    }
    return { shouldStart: false, shouldStop: false, windowKey: null };
  }

  // Daily window mode
  let tz = schedule.timezone || 'UTC';
  let current: ReturnType<typeof getZonedClock>;
  let yesterday: ReturnType<typeof getZonedClock>;
  try {
    current = getZonedClock(new Date(nowMs), tz);
    yesterday = getZonedClock(new Date(nowMs - 24 * 60 * 60 * 1000), tz);
  } catch {
    tz = 'UTC';
    current = getZonedClock(new Date(nowMs), tz);
    yesterday = getZonedClock(new Date(nowMs - 24 * 60 * 60 * 1000), tz);
  }

  const startMin = parseHhMm(schedule.startTime);

  // Start-only daily mode (no stopTime)
  if (!schedule.stopTime) {
    const allowedToday = schedule.daysOfWeek.includes(current.weekday);
    if (
      allowedToday &&
      current.minutesOfDay >= startMin &&
      current.minutesOfDay < startMin + 2
    ) {
      return {
        shouldStart: true,
        shouldStop: false,
        windowKey: `daily-start:${current.dateKey}:${schedule.startTime}`,
      };
    }
    return { shouldStart: false, shouldStop: false, windowKey: null };
  }

  const stopMin = parseHhMm(schedule.stopTime);

  // 24h window when start == stop
  if (startMin === stopMin) {
    if (schedule.daysOfWeek.includes(current.weekday)) {
      return {
        shouldStart: true,
        shouldStop: false,
        windowKey: `daily-24h:${current.dateKey}`,
      };
    }
    return { shouldStart: false, shouldStop: true, windowKey: null };
  }

  // Same-day window (e.g. 09:00 -> 23:00)
  if (startMin < stopMin) {
    const allowedToday = schedule.daysOfWeek.includes(current.weekday);
    if (
      allowedToday &&
      current.minutesOfDay >= startMin &&
      current.minutesOfDay < stopMin
    ) {
      return {
        shouldStart: true,
        shouldStop: false,
        windowKey: `daily-win:${current.dateKey}:${schedule.startTime}-${schedule.stopTime}`,
      };
    }
    return { shouldStart: false, shouldStop: true, windowKey: null };
  }

  // Overnight window (e.g. 22:00 -> 06:00)
  if (schedule.daysOfWeek.includes(current.weekday) && current.minutesOfDay >= startMin) {
    return {
      shouldStart: true,
      shouldStop: false,
      windowKey: `daily-win:${current.dateKey}:${schedule.startTime}-${schedule.stopTime}`,
    };
  }
  if (schedule.daysOfWeek.includes(yesterday.weekday) && current.minutesOfDay < stopMin) {
    return {
      shouldStart: true,
      shouldStop: false,
      windowKey: `daily-win:${yesterday.dateKey}:${schedule.startTime}-${schedule.stopTime}`,
    };
  }

  return { shouldStart: false, shouldStop: true, windowKey: null };
}
