import { Inject, Injectable } from '@nestjs/common';
import { type Db } from '@org/db';
import { DB } from '../db/db.module';
import { ApiError } from '../common/errors/api-error';

export type RateScope = 'manual_request' | 'manual_request_person' | 'regenerate';

export interface RateRule {
  scope: RateScope;
  limit: number;
  windowSeconds: number;
}

/**
 * §16 — Postgres-backed counters so several API/worker instances stay correct.
 * The window is a fixed bucket keyed by user+scope+bucket start.
 */
@Injectable()
export class RateLimitService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async consume(userId: string, rules: RateRule[], extraKey = ''): Promise<void> {
    for (const rule of rules) {
      const bucket = this.bucketStart(rule.windowSeconds);
      const scope = `${rule.scope}${extraKey ? `:${extraKey}` : ''}`;

      // Upsert + increment in one statement, then read the resulting counter.
      const [row] = await this.db.$queryRaw<{ count: number }[]>`
        insert into "rate_limits" ("user_id", "scope", "window_start", "count")
        values (${userId}::uuid, ${scope}, ${bucket}, 1)
        on conflict ("user_id", "scope", "window_start")
        do update set "count" = "rate_limits"."count" + 1
        returning "count"
      `;

      const count = row?.count ?? 1;
      if (count > rule.limit) {
        throw ApiError.rateLimited(
          `Превышен лимит: ${rule.limit} за ${Math.round(rule.windowSeconds / 3600)} ч`,
        );
      }
    }
  }

  async current(userId: string, scope: RateScope, windowSeconds: number, extraKey = ''): Promise<number> {
    const bucket = this.bucketStart(windowSeconds);
    const row = await this.db.rateLimit.findUnique({
      where: {
        userId_scope_windowStart: {
          userId,
          scope: `${scope}${extraKey ? `:${extraKey}` : ''}`,
          windowStart: bucket,
        },
      },
      select: { count: true },
    });
    return row?.count ?? 0;
  }

  private bucketStart(windowSeconds: number): Date {
    const ms = windowSeconds * 1000;
    return new Date(Math.floor(Date.now() / ms) * ms);
  }
}
