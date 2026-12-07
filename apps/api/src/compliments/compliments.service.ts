import { Inject, Injectable } from '@nestjs/common';
import { type Compliment, type Db, type Prisma } from '@org/db';
import { LIMITS, type ChannelKey } from '@org/shared';
import { DB } from '../db/db.module';
import { ApiError } from '../common/errors/api-error';
import { ComplimentGenerator } from './compliment-generator.service';
import { RateLimitService } from './rate-limit.service';
import { DispatcherService } from '../channels/dispatcher.service';
import { AppLogger } from '../common/logger/app-logger';

export interface ComplimentDto {
  id: string;
  personId: string;
  personName: string;
  scheduleId: string | null;
  text: string;
  status: string;
  source: string;
  promptVersion: string;
  model: string;
  regeneratedFromId: string | null;
  readAt: string | null;
  generatedAt: string;
  deliveredAt: string | null;
  feedback: string | null;
  feedbackReason: string | null;
  feedbackNote: string | null;
}

export interface Page {
  items: ComplimentDto[];
  nextCursor: string | null;
}

@Injectable()
export class ComplimentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly generator: ComplimentGenerator,
    private readonly rateLimit: RateLimitService,
    private readonly dispatcher: DispatcherService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  /**
   * FR-7.1: cursor pagination on `(generated_at, id)` — a plain generated_at
   * cursor is unstable when two rows share a timestamp.
   */
  async list(
    userId: string,
    opts: { personId?: string; feedback?: 'positive' | 'negative'; cursor?: string; limit?: number },
  ): Promise<Page> {
    const limit = Math.min(Math.max(opts.limit ?? 20, 1), 100);
    const where: Prisma.ComplimentWhereInput = { userId };
    if (opts.personId) where.personId = opts.personId;
    if (opts.feedback) where.feedback = opts.feedback;
    if (opts.cursor) {
      const [ts, id] = decodeCursor(opts.cursor);
      where.OR = [
        { generatedAt: { lt: ts } },
        { generatedAt: ts, id: { lt: id } },
      ];
    }

    const rows = await this.db.compliment.findMany({
      where,
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
      include: { person: { select: { name: true } } },
    });

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    const last = page[page.length - 1];

    return {
      items: page.map((r) => toDto(r, r.person.name)),
      nextCursor: hasMore && last ? encodeCursor(last.generatedAt, last.id) : null,
    };
  }

  /** FR-7.2: opening the card stamps read_at. */
  async get(userId: string, id: string): Promise<ComplimentDto> {
    const row = await this.db.compliment.findFirst({
      where: { id, userId },
      include: { person: { select: { name: true } } },
    });
    if (!row) throw ApiError.notFound('Комплимент не найден');

    if (!row.readAt) {
      const updated = await this.db.compliment.update({
        where: { id },
        data: { readAt: new Date() },
      });
      return toDto(updated, row.person.name);
    }
    return toDto(row, row.person.name);
  }

  /**
   * FR-4.5 / FR-4.6 / FR-4.7: manual generation happens synchronously in the
   * request, never touches next_run_at, and is rate limited.
   *
   * `sendToChannels: false` is the preview path — the text is generated and kept
   * in the inbox so it can be read and judged, but nothing leaves the app.
   */
  async request(userId: string, personId: string, sendToChannels: boolean): Promise<ComplimentDto> {
    const person = await this.db.person.findFirst({
      where: { id: personId, userId },
      select: { id: true },
    });
    if (!person) throw ApiError.notFound('Профиль не найден');

    await this.rateLimit.consume(userId, [
      { scope: 'manual_request', limit: LIMITS.manualPerDay, windowSeconds: 86_400 },
      { scope: 'manual_request_person', limit: LIMITS.manualPerPersonPerHour, windowSeconds: 3_600 },
    ], personId);

    const generated = await this.generator.generate(personId);
    const row = await this.db.compliment.create({
      data: {
        userId,
        personId,
        text: generated.text,
        promptVersion: generated.promptVersion,
        model: generated.model,
        source: 'manual_request',
        status: 'generated',
      },
    });

    if (sendToChannels) {
      // A manual send must report what happened: a preview that silently fails to
      // deliver is indistinguishable from one that was never meant to be sent.
      await this.sendNow(userId, row.id);
    }

    this.log.pino.info(
      { userId, personId, complimentId: row.id, valid: generated.valid, sendToChannels },
      'manual compliment created',
    );
    return this.get(userId, row.id);
  }

  /**
   * FR-4.6/FR-5.1: deliver an existing compliment to every connected channel
   * right now. Used both by "generate and send" and by "send this one" on the
   * card, so a preview can be sent later without regenerating it.
   *
   * Returns the channels that were attempted and whether all of them succeeded;
   * throws when there is nothing to send to, because that is a user-visible
   * misconfiguration rather than a delivery failure.
   */
  async sendNow(
    userId: string,
    id: string,
  ): Promise<{ channels: ChannelKey[]; delivered: boolean; error?: string }> {
    const row = await this.db.compliment.findFirst({
      where: { id, userId },
      select: { id: true, status: true },
    });
    if (!row) throw ApiError.notFound('Комплимент не найден');

    const channels = await this.connectedChannels(userId);
    if (!channels.length) {
      throw ApiError.conflict('Нет подключённых каналов — подключите Telegram или email');
    }

    const outcomes = await this.dispatcher.dispatch(row.id, channels, 1, { final: true });
    const delivered = outcomes.length > 0 && outcomes.every((o) => o.ok);
    if (!delivered) {
      const failed = outcomes.filter((o) => !o.ok);
      this.log.pino.warn({ userId, complimentId: row.id, failed }, 'manual send failed');
    }
    return {
      channels,
      delivered,
      // Surfacing the reason is what makes a failed send actionable instead of
      // a red button: "chat not found" means the channel must be reconnected.
      error: delivered ? undefined : outcomes.find((o) => !o.ok)?.error,
    };
  }

  /** §13: regenerate never delivers automatically and keeps the source text as a negative example. */
  async regenerate(userId: string, id: string): Promise<ComplimentDto> {
    const original = await this.db.compliment.findFirst({ where: { id, userId } });
    if (!original) throw ApiError.notFound('Комплимент не найден');

    await this.rateLimit.consume(userId, [
      { scope: 'regenerate', limit: LIMITS.regenerationsPerHour, windowSeconds: 3_600 },
    ], id);

    const generated = await this.generator.generate(original.personId, {
      text: original.text,
      reason: original.feedbackReason ?? 'too_generic',
      note: 'этот вариант не понравился',
    });

    const row = await this.db.compliment.create({
      data: {
        userId,
        personId: original.personId,
        text: generated.text,
        promptVersion: generated.promptVersion,
        model: generated.model,
        source: 'manual_request',
        status: 'generated',
        regeneratedFromId: original.id,
      },
    });

    return this.get(userId, row.id);
  }

  /** FR-6.1, FR-6.2, FR-6.3 */
  async setFeedback(
    userId: string,
    id: string,
    input: { feedback: 'positive' | 'negative' | null; reason?: string; note?: string },
  ): Promise<ComplimentDto> {
    const existing = await this.db.compliment.findFirst({
      where: { id, userId },
      select: { id: true },
    });
    if (!existing) throw ApiError.notFound('Комплимент не найден');

    if (input.feedback === 'negative' && !input.reason) {
      throw ApiError.validation('Для 👎 укажите причину', { field: 'reason' });
    }
    if (input.note && input.note.length > LIMITS.feedbackNoteMax) {
      throw ApiError.validation(`Комментарий не длиннее ${LIMITS.feedbackNoteMax} символов`, { field: 'note' });
    }

    const row = await this.db.compliment.update({
      where: { id },
      data: {
        feedback: input.feedback,
        feedbackReason:
          input.feedback === 'negative' ? (input.reason as Prisma.ComplimentUpdateInput['feedbackReason']) : null,
        feedbackNote: input.feedback ? (input.note ?? null) : null,
        feedbackAt: input.feedback ? new Date() : null,
      },
    });

    return this.get(userId, row.id);
  }

  async unreadCount(userId: string): Promise<number> {
    return this.db.compliment.count({ where: { userId, readAt: null } });
  }

  private async connectedChannels(userId: string): Promise<ChannelKey[]> {
    // An unverified connection is not connected (FR-5.5): sending to it would
    // report a failure the user cannot explain.
    const rows = await this.db.userChannel.findMany({
      where: { userId, verifiedAt: { not: null } },
      select: { channel: true },
    });
    return [...new Set(rows.map((r) => r.channel as ChannelKey))];
  }
}

function encodeCursor(ts: Date, id: string): string {
  return Buffer.from(`${ts.toISOString()}|${id}`).toString('base64url');
}

function decodeCursor(cursor: string): [Date, string] {
  const raw = Buffer.from(cursor, 'base64url').toString('utf8');
  const idx = raw.indexOf('|');
  const ts = new Date(raw.slice(0, idx));
  const id = raw.slice(idx + 1);
  if (Number.isNaN(ts.getTime()) || !id) throw ApiError.validation('Некорректный курсор', { field: 'cursor' });
  return [ts, id];
}

function toDto(c: Compliment, personName: string): ComplimentDto {
  return {
    id: c.id,
    personId: c.personId,
    personName,
    scheduleId: c.scheduleId,
    text: c.text,
    status: c.status,
    source: c.source,
    promptVersion: c.promptVersion,
    model: c.model,
    regeneratedFromId: c.regeneratedFromId,
    readAt: c.readAt?.toISOString() ?? null,
    generatedAt: c.generatedAt.toISOString(),
    deliveredAt: c.deliveredAt?.toISOString() ?? null,
    feedback: c.feedback,
    feedbackReason: c.feedbackReason,
    feedbackNote: c.feedbackNote,
  };
}
