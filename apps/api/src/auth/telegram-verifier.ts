import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { env } from '../config/env';
import { ApiError } from '../common/errors/api-error';

/**
 * Payload of the Telegram Login Widget (https://core.telegram.org/widgets/login).
 * `hash` is the HMAC-SHA256 signature over every other field.
 */
export interface TelegramLoginPayload {
  id: number;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number;
  hash: string;
}

/** The subset we persist, normalised across the two entry points (widget/mobile). */
export interface TelegramIdentity {
  /** Telegram user id as text: 64-bit ids do not survive a JSON number round-trip. */
  id: string;
  username: string | null;
  name: string | null;
  photoUrl: string | null;
}

/**
 * Data-check-string per Telegram's spec: every field except `hash`, sorted by
 * key, rendered as `key=value` and joined with "\n".
 */
export function buildDataCheckString(payload: Record<string, unknown>): string {
  return Object.keys(payload)
    .filter((key) => key !== 'hash' && payload[key] !== undefined && payload[key] !== null)
    .sort()
    .map((key) => `${key}=${String(payload[key])}`)
    .join('\n');
}

/**
 * secret = SHA256(bot_token), signature = HMAC_SHA256(data_check_string, secret).
 * Note this differs from the Web-App `initData` scheme, which uses
 * `HMAC_SHA256(bot_token, "WebAppData")` as the secret.
 */
export function signLoginPayload(payload: Record<string, unknown>, botToken: string): string {
  const secret = createHash('sha256').update(botToken).digest();
  return createHmac('sha256', secret).update(buildDataCheckString(payload)).digest('hex');
}

@Injectable()
export class TelegramVerifier {
  async verifyLogin(payload: TelegramLoginPayload, now = Date.now()): Promise<TelegramIdentity> {
    if (!payload?.hash || !payload.id || !payload.auth_date) {
      throw ApiError.unauthorized('Неполные данные Telegram');
    }

    const maxAge = env.AUTH_TG_MAX_AGE_SECONDS * 1000;
    const authDate = payload.auth_date * 1000;
    if (!Number.isFinite(authDate) || now - authDate > maxAge || authDate - now > 60_000) {
      throw ApiError.unauthorized('Подпись Telegram устарела, войдите заново');
    }

    if (!env.TG_BOT_TOKEN) {
      // No bot token yet: the stub lets the whole UI run locally and in CI. It is
      // tied to NODE_ENV, so a production deploy that forgot the token fails
      // closed instead of accepting unsigned logins.
      if (env.NODE_ENV === 'production') {
        throw ApiError.unauthorized('Вход через Telegram не настроен: нет TG_BOT_TOKEN');
      }
      return this.identity(payload);
    }

    const expected = signLoginPayload(payload as unknown as Record<string, unknown>, env.TG_BOT_TOKEN);
    if (!this.safeEqual(expected, String(payload.hash).toLowerCase())) {
      throw ApiError.unauthorized('Подпись Telegram неверна');
    }
    return this.identity(payload);
  }

  /**
   * Used by the mobile flow: the app already got a signed payload from Telegram,
   * so the same verification applies — only the transport differs.
   */
  async verifyMobileLogin(payload: TelegramLoginPayload): Promise<TelegramIdentity> {
    return this.verifyLogin(payload);
  }

  private identity(p: TelegramLoginPayload): TelegramIdentity {
    const name = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
    return {
      id: String(p.id),
      username: p.username ?? null,
      name: name || null,
      photoUrl: p.photo_url ?? null,
    };
  }

  private safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
}
