import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { type Db } from '@org/db';
import { DB } from '../db/db.module';
import { SessionService } from './session.service';
import { TelegramVerifier, type TelegramIdentity } from './telegram-verifier';
import { ApiError } from '../common/errors/api-error';
import { env } from '../config/env';
import { MOBILE_CODE_TTL_SECONDS } from '@org/shared';

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionService,
    private readonly telegram: TelegramVerifier,
  ) {}

  /** Upsert by Telegram id; the @username and display name follow the latest login. */
  async upsertTelegramUser(identity: TelegramIdentity): Promise<{ id: string; timezone: string }> {
    const data = {
      tgId: identity.id,
      tgUsername: identity.username,
      name: identity.name,
      avatarUrl: identity.photoUrl,
    };
    return this.db.user.upsert({
      where: { tgId: identity.id },
      create: data,
      update: { ...data, updatedAt: new Date() },
      select: { id: true, timezone: true },
    });
  }

  /** Web login: the widget payload is already signed, so this straight to a session. */
  async loginWithTelegram(payload: Parameters<TelegramVerifier['verifyLogin']>[0]) {
    const identity = await this.telegram.verifyLogin(payload);
    const user = await this.upsertTelegramUser(identity);
    return this.sessions.create(user.id);
  }

  /** FR §8.2 step 3-4: verify the Telegram payload and mint a one-time exchange code. */
  async createMobileCode(payload: Parameters<TelegramVerifier['verifyMobileLogin']>[0]): Promise<{ code: string }> {
    const identity = await this.telegram.verifyMobileLogin(payload);
    const user = await this.upsertTelegramUser(identity);

    const code = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + MOBILE_CODE_TTL_SECONDS * 1000);
    await this.db.mobileAuthCode.create({
      data: { code: this.sessions.hashOneTime(code), userId: user.id, expiresAt },
    });
    return { code };
  }

  /**
   * Local development only: the Login Widget needs a BotFather domain, so
   * localhost gets this one-click path instead. Blocked in production.
   */
  async devLogin(): Promise<{ token: string; expires: Date }> {
    if (env.NODE_ENV === 'production') {
      throw ApiError.forbidden('Dev-вход отключён');
    }
    const user = await this.upsertTelegramUser({
      id: '0',
      username: 'dev_user',
      name: 'Dev User',
      photoUrl: null,
    });
    return this.sessions.create(user.id);
  }

  /** FR §8.2 step 8-9: consume the code exactly once and create a session. */
  async exchangeMobileCode(code: string): Promise<{ token: string; expires: Date; userId: string }> {
    const hashed = this.sessions.hashOneTime(code);
    const row = await this.db.mobileAuthCode.findFirst({
      where: { code: hashed, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row) throw ApiError.unauthorized('Код недействителен или истёк');

    // `updateMany` keeps the claim atomic: a second request matches no rows.
    const claimed = await this.db.mobileAuthCode.updateMany({
      where: { code: hashed, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) throw ApiError.unauthorized('Код уже использован');

    const session = await this.sessions.create(row.userId);
    return { ...session, userId: row.userId };
  }
}
