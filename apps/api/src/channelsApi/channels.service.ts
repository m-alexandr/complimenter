import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, randomInt } from 'node:crypto';
import { type Db, type Prisma } from '@org/db';
import { EMAIL_CODE_TTL_MINUTES, TG_CODE_TTL_MINUTES, type ChannelKey } from '@org/shared';
import { DB } from '../db/db.module';
import { ApiError } from '../common/errors/api-error';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';
import type { PushConfig, PushToken } from '../channels/impl';

export interface ChannelDto {
  channel: ChannelKey;
  verified: boolean;
  config: Record<string, unknown>;
  connectedAt: string | null;
}

/** Config shapes are public-facing; secrets never leave the server. */
function publicConfig(channel: string, config: Record<string, unknown>): Record<string, unknown> {
  if (channel === 'push') {
    const tokens = ((config as unknown as PushConfig).tokens ?? []) as PushToken[];
    return { tokens: tokens.map((t) => ({ platform: t.platform, updated_at: t.updated_at })) };
  }
  return config;
}

@Injectable()
export class ChannelsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async list(userId: string): Promise<ChannelDto[]> {
    const rows = await this.db.userChannel.findMany({ where: { userId } });
    return rows.map((r) => ({
      channel: r.channel as ChannelKey,
      verified: r.verifiedAt !== null,
      config: publicConfig(r.channel, r.config as Record<string, unknown>),
      connectedAt: r.verifiedAt?.toISOString() ?? null,
    }));
  }

  /** §11.4: mint a one-time deep-link code for the bot. */
  async connectTg(userId: string): Promise<{ deepLink: string }> {
    const code = randomBytes(16).toString('hex');
    await this.db.tgConnectCode.create({
      data: { code, userId, expiresAt: new Date(Date.now() + TG_CODE_TTL_MINUTES * 60_000) },
    });
    return { deepLink: `https://t.me/${env.TG_BOT_USERNAME}?start=${code}` };
  }

  /** Called from the Telegram webhook on /start <code>. */
  async completeTgConnect(code: string, chatId: string, username?: string): Promise<boolean> {
    const row = await this.db.tgConnectCode.findUnique({ where: { code } });
    if (!row || row.usedAt || row.expiresAt.getTime() < Date.now()) return false;

    // Only the request that actually flips used_at may connect the channel.
    const claimed = await this.db.tgConnectCode.updateMany({
      where: { code, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return false;

    await this.upsert(row.userId, 'tg', { chat_id: chatId, ...(username ? { username } : {}) });
    this.log.pino.info({ userId: row.userId, chatId }, 'tg connected');
    return true;
  }

  async disconnect(userId: string, channel: ChannelKey): Promise<void> {
    await this.db.userChannel.deleteMany({ where: { userId, channel } });
  }

  /** §11.5: send the 6-digit code, or mock it when Resend is not configured. */
  async requestEmail(userId: string, email: string): Promise<void> {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      throw ApiError.validation('Некорректный email', { field: 'email' });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.emailVerifyCode.create({
      data: {
        code: `${userId}:${code}`,
        userId,
        email,
        expiresAt: new Date(Date.now() + EMAIL_CODE_TTL_MINUTES * 60_000),
      },
    });

    if (!env.RESEND_API_KEY) {
      this.log.pino.info({ userId, email, code }, 'email verification code (mock, no Resend key)');
      return;
    }
    const { Resend } = await import('resend');
    const resend = new Resend(env.RESEND_API_KEY);
    await resend.emails.send({
      from: env.EMAIL_FROM,
      to: email,
      subject: 'Код подтверждения — Комплименты',
      html: `<p>Ваш код: <b>${code}</b></p><p>Он действует ${EMAIL_CODE_TTL_MINUTES} минут.</p>`,
    });
  }

  async verifyEmail(userId: string, email: string, code: string): Promise<void> {
    const key = `${userId}:${code}`;
    const row = await this.db.emailVerifyCode.findUnique({ where: { code: key } });
    if (!row || row.email !== email || row.usedAt || row.expiresAt.getTime() < Date.now()) {
      throw ApiError.validation('Код неверный или истёк', { field: 'code' });
    }
    await this.db.emailVerifyCode.update({ where: { code: key }, data: { usedAt: new Date() } });
    await this.upsert(userId, 'email', { address: email });
  }

  /** §11.6: register an FCM token; duplicates are ignored. */
  async registerPush(userId: string, token: string, platform: 'ios' | 'android'): Promise<void> {
    if (!token) throw ApiError.validation('Токен обязателен', { field: 'token' });
    const existing = await this.db.userChannel.findUnique({
      where: { userId_channel: { userId, channel: 'push' } },
    });

    const tokens: PushToken[] = existing
      ? (((existing.config as unknown as PushConfig).tokens ?? []) as PushToken[])
      : [];
    if (!tokens.some((t) => t.token === token)) {
      tokens.push({ token, platform, updated_at: new Date().toISOString() });
    }
    await this.upsert(userId, 'push', { tokens });
  }

  async unregisterPushToken(userId: string, token: string): Promise<void> {
    const existing = await this.db.userChannel.findUnique({
      where: { userId_channel: { userId, channel: 'push' } },
    });
    if (!existing) return;
    const tokens = (((existing.config as unknown as PushConfig).tokens ?? []) as PushToken[])
      .filter((t) => t.token !== token);
    if (!tokens.length) {
      await this.disconnect(userId, 'push');
      return;
    }
    await this.db.userChannel.update({
      where: { id: existing.id },
      data: { config: { tokens } as unknown as Prisma.InputJsonValue },
    });
  }

  async connectedCount(userId: string): Promise<number> {
    return this.db.userChannel.count({ where: { userId, verifiedAt: { not: null } } });
  }

  private async upsert(userId: string, channel: ChannelKey, config: Record<string, unknown>) {
    const json = config as unknown as Prisma.InputJsonValue;
    await this.db.userChannel.upsert({
      where: { userId_channel: { userId, channel } },
      create: { userId, channel, config: json, verifiedAt: new Date() },
      update: { config: json, verifiedAt: new Date() },
    });
  }
}
