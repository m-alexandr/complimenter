import { Inject, Injectable } from '@nestjs/common';
import { type Db } from '@org/db';
import { RELATIONSHIP_RU, type ChannelKey, type DeliveryPayload } from '@org/shared';
import { DB } from '../db/db.module';
import { AppLogger } from '../common/logger/app-logger';
import { getChannel } from './registry';

/** FR-5.2: retry delays between attempts, in seconds. */
export const RETRY_DELAYS_SECONDS = [60, 300, 1800] as const;

interface ChannelConfigRow {
  channel: string;
  config: unknown;
  verifiedAt: Date | null;
}

export interface DispatchOutcome {
  channel: ChannelKey;
  ok: boolean;
  error?: string;
  attemptNo: number;
  final: boolean;
}

@Injectable()
export class DispatcherService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  /**
   * FR-5.1: channels are attempted in parallel and one failure never blocks
   * another. FR-5.4: every attempt is recorded.
   *
   * @param attemptNo 1-based; callers re-invoke with a higher number after a
   *                  pg-boss delay to implement FR-5.2.
   * @param opts.final	 a manual send has nobody to retry it, so its failures must
   *                  settle the status now instead of waiting for a worker that
   *                  will never run.
   */
  async dispatch(
    complimentId: string,
    channelKeys: ChannelKey[],
    attemptNo = 1,
    opts: { final?: boolean } = {},
  ): Promise<DispatchOutcome[]> {
    const compliment = await this.db.compliment.findUnique({
      where: { id: complimentId },
      include: { person: { select: { name: true, relationship: true } } },
    });
    if (!compliment) return [];

    const configs: ChannelConfigRow[] = await this.db.userChannel.findMany({
      where: { userId: compliment.userId },
    });

    const payload: DeliveryPayload = {
      complimentId: compliment.id,
      personName: compliment.person.name,
      relationship: RELATIONSHIP_RU[compliment.person.relationship] ?? compliment.person.relationship,
      text: compliment.text,
    };

    const outcomes = await Promise.all(
      channelKeys.map((key) => this.attempt(key, payload, configs, attemptNo)),
    );
    // A caller that cannot retry (manual send) turns every failure into a final
    // one, so `settleStatus` reports `failed` instead of leaving the row in
    // `generated` forever.
    if (opts.final) for (const o of outcomes) if (!o.ok) o.final = true;

    await this.db.deliveryAttempt.createMany({
      data: outcomes.map((o) => ({
        complimentId,
        channel: o.channel,
        attemptNo: o.attemptNo,
        status: o.ok ? 'ok' : 'fail',
        error: o.error ?? null,
      })),
    });

    await this.settleStatus(complimentId, channelKeys, outcomes);
    return outcomes;
  }

  private async attempt(
    key: ChannelKey,
    payload: DeliveryPayload,
    configs: ChannelConfigRow[],
    attemptNo: number,
  ): Promise<DispatchOutcome> {
    const channel = getChannel(key);
    if (!channel) {
      return { channel: key, ok: false, error: 'unknown_channel', attemptNo, final: true };
    }

    const row = configs.find((c) => c.channel === key);
    // FR-5.5: an unverified channel is not connected.
    if (!row || !row.verifiedAt) {
      return { channel: key, ok: false, error: 'channel_not_configured', attemptNo, final: true };
    }
    if (!channel.validateConfig(row.config)) {
      return { channel: key, ok: false, error: 'invalid_channel_config', attemptNo, final: true };
    }

    const res = await channel.send(payload, row.config);
    const final = res.ok || attemptNo >= RETRY_DELAYS_SECONDS.length + 1;
    if (!res.ok) {
      this.log.pino.warn({ channel: key, attemptNo, err: res.error }, 'delivery attempt failed');
    }
    return { channel: key, ok: res.ok, error: res.error, attemptNo, final };
  }

  /**
   * FR-5.3: `delivered` when every channel is ok, `failed` when none is, and
   * `partially_delivered` in between. Only settles once no channel can retry.
   */
  private async settleStatus(
    complimentId: string,
    channels: ChannelKey[],
    outcomes: DispatchOutcome[],
  ): Promise<void> {
    const allOk = outcomes.every((o) => o.ok);
    const anyPending = outcomes.some((o) => !o.ok && !o.final);

    if (allOk) {
      await this.db.compliment.update({
        where: { id: complimentId },
        data: { status: 'delivered', deliveredAt: new Date() },
      });
      return;
    }
    if (anyPending) return; // stay 'generated' until retries finish

    const anyOk = outcomes.some((o) => o.ok);
    await this.db.compliment.update({
      where: { id: complimentId },
      data: {
        status: anyOk ? 'partially_delivered' : 'failed',
        deliveredAt: anyOk ? new Date() : null,
      },
    });
    this.log.pino.warn({ complimentId, channels }, 'delivery settled with failures');
  }

  /** Connections that must be marked unverified after a hard channel failure. */
  async invalidateChannel(userId: string, key: ChannelKey): Promise<void> {
    await this.db.userChannel.updateMany({
      where: { userId, channel: key },
      data: { verifiedAt: null },
    });
  }

  /** Channels selected by the schedule that produced this compliment. */
  async channelsForCompliment(complimentId: string): Promise<ChannelKey[]> {
    const row = await this.db.compliment.findUnique({
      where: { id: complimentId },
      select: { schedule: { select: { channels: true } } },
    });
    return (row?.schedule?.channels ?? []) as ChannelKey[];
  }
}
