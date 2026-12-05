import { Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { PgBoss } from 'pg-boss';
import { type Db } from '@org/db';
import { env } from '../config/env';
import { DB } from '../db/db.module';
import { AppLogger } from '../common/logger/app-logger';
import { computeNext } from '../scheduler/cron';
import { ComplimentGenerator } from '../compliments/compliment-generator.service';
import { DispatcherService, RETRY_DELAYS_SECONDS } from '../channels/dispatcher.service';
import type { ChannelKey } from '@org/shared';

const QUEUE_GENERATE = 'generate-compliment';
const QUEUE_DELIVER = 'deliver-compliment';

interface GenerateJob {
  scheduleId: string;
  runFor: string;
}
interface DeliverJob {
  complimentId: string;
  attemptNo: number;
}

@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private boss: PgBoss | null = null;
  private tickTimer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AppLogger) private readonly log: AppLogger,
    private readonly generator: ComplimentGenerator,
    private readonly dispatcher: DispatcherService,
  ) {}

  async onApplicationBootstrap() {
    if (!env.ENABLE_WORKER) {
      this.log.pino.info({}, 'worker disabled (ENABLE_WORKER=false)');
      return;
    }
    const boss = new PgBoss({ connectionString: env.DATABASE_URL, schema: 'pgboss' });
    boss.on('error', (e: Error) => this.log.pino.error({ err: e.message }, 'pg-boss error'));
    await boss.start();
    this.boss = boss;

    await boss.createQueue(QUEUE_GENERATE);
    await boss.createQueue(QUEUE_DELIVER);

    await boss.work<GenerateJob>(
      QUEUE_GENERATE,
      { batchSize: 1, localConcurrency: env.WORKER_CONCURRENCY },
      async (jobs: { data: GenerateJob }[]) => {
        for (const job of jobs) await this.handleGenerate(job.data);
      },
    );
    await boss.work<DeliverJob>(
      QUEUE_DELIVER,
      { batchSize: 1, localConcurrency: env.WORKER_CONCURRENCY },
      async (jobs: { data: DeliverJob }[]) => {
        for (const job of jobs) await this.handleDeliver(job.data);
      },
    );

    this.tickTimer = setInterval(() => void this.tick(), env.SCHEDULER_TICK_MS);
    void this.tick();
    this.log.pino.info({ tickMs: env.SCHEDULER_TICK_MS }, 'worker started');
  }

  async onApplicationShutdown() {
    if (this.tickTimer) clearInterval(this.tickTimer);
    await this.boss?.stop({ graceful: true });
  }

  /**
   * §12.1 — claim due schedules with FOR UPDATE SKIP LOCKED inside one
   * transaction, enqueue a generate job per schedule and advance next_run_at.
   */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let claimed = 0;
    try {
      const picked = await this.db.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<
          { id: string; cron: string; next_run_at: Date; timezone: string }[]
        >`
          select s.id, s.cron, s.next_run_at, u.timezone
            from schedules s
            join users u on u.id = s.user_id
           where s.is_active = true
             and s.next_run_at is not null
             and s.next_run_at <= now()
           order by s.next_run_at
           limit 50
             for update of s skip locked
        `;

        for (const row of rows) {
          const runFor = new Date(row.next_run_at);
          const next = computeNext(row.cron, row.timezone, new Date(runFor.getTime() + 1000));
          await tx.schedule.update({
            where: { id: row.id },
            data: { nextRunAt: next, lastRunAt: runFor, updatedAt: new Date() },
          });
          await this.enqueueGenerate(row.id, runFor);
        }
        return rows;
      });
      claimed = picked.length;
      if (claimed) this.log.pino.info({ claimed }, 'scheduler tick claimed schedules');
    } catch (e) {
      this.log.pino.error({ err: (e as Error).message }, 'scheduler tick failed');
    } finally {
      this.running = false;
    }
    return claimed;
  }

  private async enqueueGenerate(scheduleId: string, runFor: Date) {
    if (!this.boss) return;
    await this.boss.send(
      QUEUE_GENERATE,
      { scheduleId, runFor: runFor.toISOString() } satisfies GenerateJob,
      { retryLimit: 2, retryDelay: 60, expireInSeconds: 300 },
    );
  }

  /** §13 step 2-4 */
  private async handleGenerate(data: GenerateJob): Promise<void> {
    const runFor = new Date(data.runFor);

    // Idempotency: (schedule_id, run_for) may already be taken.
    const existing = await this.db.compliment.findFirst({
      where: { scheduleId: data.scheduleId, runFor },
      select: { id: true },
    });
    if (existing) {
      this.log.pino.info({ scheduleId: data.scheduleId, runFor }, 'compliment already generated');
      return;
    }

    const schedule = await this.db.schedule.findUnique({
      where: { id: data.scheduleId },
    });
    // §19: a deleted profile/schedule means the tick simply skips it.
    if (!schedule) {
      this.log.pino.warn({ scheduleId: data.scheduleId }, 'schedule gone, skipping generation');
      return;
    }
    const person = await this.db.person.findUnique({
      where: { id: schedule.personId },
      select: { id: true },
    });
    if (!person) {
      this.log.pino.warn({ personId: schedule.personId }, 'person gone, skipping generation');
      return;
    }

    const generated = await this.generator.generate(schedule.personId);

    // The unique index on (schedule_id, run_for) makes the insert idempotent.
    const inserted = await this.db.compliment.createMany({
      data: [{
        userId: schedule.userId,
        personId: schedule.personId,
        scheduleId: schedule.id,
        runFor,
        text: generated.text,
        promptVersion: generated.promptVersion,
        model: generated.model,
        source: 'schedule',
        status: 'generated',
      }],
      skipDuplicates: true,
    });
    if (inserted.count === 0) {
      this.log.pino.info({ scheduleId: data.scheduleId, runFor }, 'conflict on insert, skipping');
      return;
    }

    const created = await this.db.compliment.findFirst({
      where: { scheduleId: schedule.id, runFor },
      select: { id: true },
    });
    const complimentId = created?.id;
    if (!complimentId) {
      this.log.pino.info({ scheduleId: data.scheduleId, runFor }, 'compliment not found after insert');
      return;
    }

    this.log.pino.info({ complimentId, scheduleId: data.scheduleId, runFor }, 'compliment generated');
    await this.enqueueDeliver(complimentId, 1, 0);
  }

  private async enqueueDeliver(complimentId: string, attemptNo: number, delaySeconds: number) {
    if (!this.boss) return;
    await this.boss.send(
      QUEUE_DELIVER,
      { complimentId, attemptNo } satisfies DeliverJob,
      { startAfter: delaySeconds, retryLimit: 0, expireInSeconds: 300 },
    );
  }

  /** §13 step 6-8 + FR-5.2 retry ladder */
  private async handleDeliver(data: DeliverJob): Promise<void> {
    const channels = await this.dispatcher.channelsForCompliment(data.complimentId);
    if (!channels.length) {
      this.log.pino.warn({ complimentId: data.complimentId }, 'no channels to deliver to');
      return;
    }

    const outcomes = await this.dispatcher.dispatch(data.complimentId, channels, data.attemptNo);

    const retryable = outcomes.filter((o) => !o.ok && !o.final);
    if (retryable.length && data.attemptNo <= RETRY_DELAYS_SECONDS.length) {
      const delay = RETRY_DELAYS_SECONDS[data.attemptNo - 1];
      await this.enqueueDeliver(data.complimentId, data.attemptNo + 1, delay);
      this.log.pino.info({ complimentId: data.complimentId, delay }, 'delivery retry scheduled');
    }
  }

  /** Used by integration tests to drive one job synchronously. */
  async runGenerateNow(scheduleId: string, runFor: Date) {
    await this.handleGenerate({ scheduleId, runFor: runFor.toISOString() });
  }

  async runDeliverNow(complimentId: string, channels: ChannelKey[], attemptNo = 1) {
    return this.dispatcher.dispatch(complimentId, channels, attemptNo);
  }
}
