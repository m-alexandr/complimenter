import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { type Db } from '@org/db';
import { DB } from '../db/db.module';
import { SessionService } from './session.service';
import { AuthService } from './auth.service';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';

/** Short enough to type in Telegram, long enough not to be guessable. */
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const CODE_LENGTH = 8;
const CODE_TTL_SECONDS = 300;

export interface DeepLinkCodeDto {
  code: string;
  /** `t.me/<bot>?start=<code>` — the user taps it and presses "Start". */
  deepLink: string;
  expiresInSeconds: number;
}

/**
 * Login without a BotFather domain.
 *
 * The Login Widget proves the visitor controls a Telegram account, but it only
 * runs on a domain registered for the bot over HTTPS. `localhost` can never be
 * one, so local development — and any deployment without a public domain — uses
 * this instead: the browser shows a short code, the user sends `/start <code>`
 * to the bot, and the bot (webhook in production, long polling locally) binds
 * the Telegram identity to it. The trust anchor is the same in both flows: the
 * Telegram user id, this time taken from a genuine bot update.
 */
@Injectable()
export class DeepLinkLoginService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionService,
    private readonly auth: AuthService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async create(): Promise<DeepLinkCodeDto> {
    const code = this.randomCode();
    await this.db.tgLoginCode.create({
      data: { code, expiresAt: new Date(Date.now() + CODE_TTL_SECONDS * 1000) },
    });
    return {
      code,
      deepLink: `https://t.me/${env.TG_BOT_USERNAME}?start=${code}`,
      expiresInSeconds: CODE_TTL_SECONDS,
    };
  }

  /**
   * Called from the bot update handler. Returns true when the code existed and
   * was still open; a second update for the same code is ignored.
   */
  async confirm(code: string, identity: { id: string; username: string | null; name: string | null; photoUrl: string | null }): Promise<boolean> {
    const row = await this.db.tgLoginCode.findUnique({ where: { code } });
    if (!row || row.usedAt || row.confirmedAt || row.expiresAt.getTime() < Date.now()) return false;

    const user = await this.auth.upsertTelegramUser(identity);
    // `confirmedAt: null` in the filter is the claim: two concurrent /start
    // updates cannot both bind the code.
    const claimed = await this.db.tgLoginCode.updateMany({
      where: { code, confirmedAt: null, usedAt: null },
      data: { userId: user.id, confirmedAt: new Date() },
    });
    if (claimed.count === 0) return false;

    this.log.pino.info({ code, userId: user.id }, 'tg deep-link login confirmed');
    return true;
  }

  /**
   * Polled by the browser. On confirmation the code is spent and a session
   * cookie can be issued exactly once, so a leaked code cannot be replayed.
   */
  async claim(code: string): Promise<{ token: string; expires: Date } | null> {
    const row = await this.db.tgLoginCode.findUnique({ where: { code } });
    if (!row || !row.userId || !row.confirmedAt || row.usedAt) return null;
    if (row.expiresAt.getTime() < Date.now()) return null;

    const claimed = await this.db.tgLoginCode.updateMany({
      where: { code, usedAt: null, confirmedAt: { not: null } },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) return null;

    return this.sessions.create(row.userId);
  }

  /** Non-destructive status probe used while the browser waits. */
  async status(code: string): Promise<'pending' | 'confirmed' | 'expired' | 'unknown'> {
    const row = await this.db.tgLoginCode.findUnique({ where: { code } });
    if (!row) return 'unknown';
    if (row.expiresAt.getTime() < Date.now()) return 'expired';
    if (row.confirmedAt && !row.usedAt) return 'confirmed';
    return 'pending';
  }

  /** Base32-ish without look-alike characters, so it survives being retyped. */
  private randomCode(): string {
    const bytes = randomBytes(CODE_LENGTH);
    let out = '';
    for (const byte of bytes) {
      out += CODE_ALPHABET[byte % CODE_ALPHABET.length];
    }
    return out;
  }
}
