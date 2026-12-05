import { describe, expect, it } from 'vitest';
import { computeNext, computeNextRuns, validateCron } from './cron';

describe('computeNext', () => {
  it('runs daily at 09:00 Moscow time', () => {
    const from = new Date('2026-06-01T00:00:00Z');
    const next = computeNext('0 9 * * *', 'Europe/Moscow', from);
    // Moscow is UTC+3 in summer — 09:00 local == 06:00Z
    expect(next.toISOString()).toBe('2026-06-01T06:00:00.000Z');
  });

  it('keeps 09:00 local across the spring DST switch in Berlin', () => {
    // Europe/Berlin switches to CEST on 2026-03-29 (02:00 -> 03:00).
    const before = new Date('2026-03-28T00:00:00Z');
    const runs = computeNextRuns('0 9 * * *', 'Europe/Berlin', before, 3);
    // 28th is CET (UTC+1) => 08:00Z, 29th onwards is CEST (UTC+2) => 07:00Z
    expect(runs[0].toISOString()).toBe('2026-03-28T08:00:00.000Z');
    expect(runs[1].toISOString()).toBe('2026-03-29T07:00:00.000Z');
    expect(runs[2].toISOString()).toBe('2026-03-30T07:00:00.000Z');
  });

  it('keeps 09:00 local across the autumn DST switch in Berlin', () => {
    // Europe/Berlin leaves CEST on 2026-10-25 (03:00 -> 02:00).
    const before = new Date('2026-10-24T00:00:00Z');
    const runs = computeNextRuns('0 9 * * *', 'Europe/Berlin', before, 3);
    expect(runs[0].toISOString()).toBe('2026-10-24T07:00:00.000Z'); // CEST
    expect(runs[1].toISOString()).toBe('2026-10-25T08:00:00.000Z'); // CET
    expect(runs[2].toISOString()).toBe('2026-10-26T08:00:00.000Z');
  });

  it('handles weekday-only schedules', () => {
    // 2026-06-05 is a Friday; next weekday 08:30 is Monday the 8th.
    const from = new Date('2026-06-05T12:00:00Z');
    const next = computeNext('30 8 * * 1-5', 'Europe/Moscow', from);
    expect(next.toISOString()).toBe('2026-06-08T05:30:00.000Z');
  });

  it('handles weekly schedules', () => {
    const from = new Date('2026-06-05T12:00:00Z'); // Friday
    const next = computeNext('0 10 * * 1', 'Europe/Moscow', from);
    expect(next.toISOString()).toBe('2026-06-08T07:00:00.000Z'); // Monday 10:00 MSK
  });
});

describe('validateCron', () => {
  it('accepts the UI presets', () => {
    for (const cron of ['0 9 * * *', '0 21 * * *', '30 8 * * 1-5', '0 10 * * 1']) {
      expect(validateCron(cron, 'Europe/Moscow').ok).toBe(true);
    }
  });

  it('rejects a non-5-field expression', () => {
    const res = validateCron('0 9 * *', 'Europe/Moscow');
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('too_few_fields');
  });

  it('rejects a garbage expression', () => {
    const res = validateCron('not a cron here ok', 'Europe/Moscow');
    expect(res.ok).toBe(false);
  });

  it('rejects an interval below 6 hours', () => {
    const res = validateCron('*/5 * * * *', 'Europe/Moscow');
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('min_interval_6h');
  });

  it('rejects every-2-hours', () => {
    expect(validateCron('0 */2 * * *', 'Europe/Moscow').reason).toBe('min_interval_6h');
  });

  it('accepts every 6 hours (exactly the boundary)', () => {
    expect(validateCron('0 */6 * * *', 'Europe/Moscow').ok).toBe(true);
  });
});

describe('RBAC/limits constants', () => {
  it('matches the spec limits', async () => {
    const { LIMITS } = await import('@org/shared');
    expect(LIMITS.persons).toBe(30);
    expect(LIMITS.activeSchedules).toBe(7);
    expect(LIMITS.manualPerDay).toBe(20);
    expect(LIMITS.manualPerPersonPerHour).toBe(5);
    expect(LIMITS.regenerationsPerHour).toBe(3);
    expect(LIMITS.minCronGapHours).toBe(6);
  });
});
