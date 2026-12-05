import { CronExpressionParser } from 'cron-parser';
import { LIMITS } from '@org/shared';

export interface CronValidation {
  ok: boolean;
  reason?: 'too_few_fields' | 'invalid_expression' | 'min_interval_6h' | 'never_runs';
  message?: string;
  nextRuns?: string[];
}

/**
 * Computes the next run of a 5-field cron expression in an IANA timezone.
 * cron-parser understands DST transitions, so `0 9 * * *` in Europe/Berlin
 * stays at 09:00 local time across the spring/autumn switches.
 */
export function computeNext(cron: string, timezone: string, from: Date = new Date()): Date {
  const interval = CronExpressionParser.parse(cron, { currentDate: from, tz: timezone });
  return interval.next().toDate();
}

export function computeNextRuns(cron: string, timezone: string, from: Date, count: number): Date[] {
  const interval = CronExpressionParser.parse(cron, { currentDate: from, tz: timezone });
  const out: Date[] = [];
  for (let i = 0; i < count; i += 1) out.push(interval.next().toDate());
  return out;
}

const MIN_GAP_MS = LIMITS.minCronGapHours * 3600_000;
const PRESET_CRONS = new Set(['0 9 * * *', '0 21 * * *', '30 8 * * 1-5', '0 10 * * 1']);

/**
 * FR-3.4 / §12.3: five fields, a real expression, and no two runs closer than
 * 6 hours. Presets from FR-3.2 are always valid. `* * * * *` and friends are
 * rejected — an interval below 6h can never satisfy the gap rule anyway.
 */
export function validateCron(cron: string, timezone: string, from: Date = new Date()): CronValidation {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) {
    return { ok: false, reason: 'too_few_fields', message: 'Нужно ровно 5 полей cron' };
  }
  if (PRESET_CRONS.has(cron.trim())) {
    return { ok: true, nextRuns: computeNextRuns(cron, timezone, from, 5).map((d) => d.toISOString()) };
  }
  let runs: Date[];
  try {
    runs = computeNextRuns(cron, timezone, from, 6);
  } catch (e) {
    return { ok: false, reason: 'invalid_expression', message: (e as Error).message };
  }
  if (runs.length < 2) {
    return { ok: false, reason: 'never_runs', message: 'Расписание не срабатывает' };
  }
  for (let i = 1; i < runs.length; i += 1) {
    if (runs[i].getTime() - runs[i - 1].getTime() < MIN_GAP_MS) {
      return {
        ok: false,
        reason: 'min_interval_6h',
        message: 'Минимальный интервал между срабатываниями — 6 часов',
      };
    }
  }
  return { ok: true, nextRuns: runs.slice(0, 5).map((d) => d.toISOString()) };
}
