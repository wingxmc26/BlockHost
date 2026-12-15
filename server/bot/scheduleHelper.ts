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

export interface ScheduledCommandEvaluation {
  shouldRun: boolean;
  windowKey: string | null;
  reason?: string;
}

export function evaluateScheduledCommand(
  rule: import('../../src/shared/types.ts').ScheduledCommandRule,
  nowMs: number = Date.now(),
  options?: { isJoinCatchUp?: boolean }
): ScheduledCommandEvaluation {
  if (!rule.enabled || !rule.command.trim()) {
    return { shouldRun: false, windowKey: null };
  }

  const catchUpWindowMs = Math.max(5, rule.missedWindowMinutes || 60) * 60 * 1000;

  if (rule.mode === 'once') {
    const runMs = rule.runAt ? Date.parse(rule.runAt) : Number.NaN;
    if (Number.isNaN(runMs)) {
      return { shouldRun: false, windowKey: null };
    }
    const key = `once:${rule.runAt}`;
    if (rule.lastWindowKey === key) {
      return { shouldRun: false, windowKey: null };
    }
    const maxGraceMs =
      options?.isJoinCatchUp && rule.offlinePolicy === 'run_on_join_if_missed'
        ? catchUpWindowMs
        : 5 * 60 * 1000;

    if (nowMs >= runMs && nowMs <= runMs + maxGraceMs) {
      return {
        shouldRun: true,
        windowKey: key,
        reason: options?.isJoinCatchUp ? 'missed one-time window catch-up' : 'one-time schedule',
      };
    }
    return { shouldRun: false, windowKey: null };
  }

  if (rule.mode === 'interval') {
    const intervalMs = Math.max(1, rule.intervalMinutes || 60) * 60 * 1000;
    const lastMs = rule.lastRunAt ? Date.parse(rule.lastRunAt) : Number.NaN;
    if (Number.isNaN(lastMs)) {
      return {
        shouldRun: true,
        windowKey: `interval:${nowMs}`,
        reason: `every ${rule.intervalMinutes}m`,
      };
    }
    if (nowMs - lastMs >= intervalMs) {
      return {
        shouldRun: true,
        windowKey: `interval:${nowMs}`,
        reason: `every ${rule.intervalMinutes}m`,
      };
    }
    return { shouldRun: false, windowKey: null };
  }

  // Daily mode
  let tz = rule.timezone || 'UTC';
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

  const targetMin = parseHhMm(rule.dailyTime);
  const catchUpMin = Math.max(2, Math.floor(catchUpWindowMs / 60000));
  const allowedToday = rule.daysOfWeek.includes(current.weekday);

  if (allowedToday) {
    const key = `daily:${current.dateKey}:${rule.dailyTime}`;
    if (rule.lastWindowKey !== key) {
      const windowLimit =
        options?.isJoinCatchUp && rule.offlinePolicy === 'run_on_join_if_missed'
          ? catchUpMin
          : 2;
      if (current.minutesOfDay >= targetMin && current.minutesOfDay < targetMin + windowLimit) {
        return {
          shouldRun: true,
          windowKey: key,
          reason:
            options?.isJoinCatchUp && current.minutesOfDay >= targetMin + 2
              ? 'missed daily window catch-up'
              : `daily ${rule.dailyTime}`,
        };
      }
    }
  }

  // Handle overnight catch-up if scheduled late yesterday night and bot joined early today
  if (
    options?.isJoinCatchUp &&
    rule.offlinePolicy === 'run_on_join_if_missed' &&
    rule.daysOfWeek.includes(yesterday.weekday)
  ) {
    const yKey = `daily:${yesterday.dateKey}:${rule.dailyTime}`;
    const minutesSinceYesterdayTarget = 1440 - targetMin + current.minutesOfDay;
    if (
      rule.lastWindowKey !== yKey &&
      minutesSinceYesterdayTarget >= 0 &&
      minutesSinceYesterdayTarget <= catchUpMin
    ) {
      return {
        shouldRun: true,
        windowKey: yKey,
        reason: 'missed daily window catch-up',
      };
    }
  }

  return { shouldRun: false, windowKey: null };
}

