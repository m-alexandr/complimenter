import type { ChannelKey, DeliveryChannel, DeliveryPayload, DeliveryResult } from '@org/shared';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';

/** Escapes the three characters Telegram HTML mode treats as markup. */
export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** NFR-3: every external call gets a 20s timeout. */
async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>, ms = 20_000): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fn(ac.signal);
  } finally {
    clearTimeout(timer);
  }
}

export interface TgConfig {
  chat_id: string;
  username?: string;
}

export class TgChannel implements DeliveryChannel {
  readonly key: ChannelKey = 'tg';
  private readonly log = new AppLogger();

  validateConfig(config: unknown): config is Record<string, unknown> {
    return typeof config === 'object' && config !== null && typeof (config as TgConfig).chat_id === 'string';
  }

  async send(payload: DeliveryPayload, config: unknown): Promise<DeliveryResult> {
    const cfg = config as TgConfig;
    const text =
      `<b>Комплимент для ${escapeHtml(payload.personName)}</b>\n\n${escapeHtml(payload.text)}`;

    if (!env.TG_BOT_TOKEN) {
      this.log.pino.info({ complimentId: payload.complimentId, chatId: cfg.chat_id }, 'tg mock send');
      return { ok: true, meta: { mocked: true } };
    }

    try {
      const res = await withTimeout((signal) =>
        fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ chat_id: cfg.chat_id, text, parse_mode: 'HTML' }),
          signal,
        }),
      );
      const body = (await res.json()) as { ok: boolean; description?: string };
      if (!res.ok || !body.ok) {
        return { ok: false, error: `telegram: ${body.description ?? res.status}` };
      }
      return { ok: true };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
}

export interface EmailConfig {
  address: string;
}

export class EmailChannel implements DeliveryChannel {
  readonly key: ChannelKey = 'email';
  private readonly log = new AppLogger();

  validateConfig(config: unknown): config is Record<string, unknown> {
    return typeof config === 'object' && config !== null && typeof (config as EmailConfig).address === 'string';
  }

  async send(payload: DeliveryPayload, config: unknown): Promise<DeliveryResult> {
    const cfg = config as EmailConfig;
    const html = renderEmail(payload.personName, payload.text);

    if (!env.RESEND_API_KEY) {
      this.log.pino.info({ complimentId: payload.complimentId, to: cfg.address }, 'email mock send');
      return { ok: true, meta: { mocked: true } };
    }

    try {
      const { Resend } = await import('resend');
      const resend = new Resend(env.RESEND_API_KEY);
      const res = await withTimeout((signal) =>
        resend.emails.send(
          {
            from: env.EMAIL_FROM,
            to: cfg.address,
            subject: `Комплимент для ${payload.personName}`,
            html,
          },
          { signal },
        ),
      );
      if (res.error) return { ok: false, error: `resend: ${res.error.message}` };
      return { ok: true, meta: { id: res.data?.id } };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }
}

export interface PushToken {
  token: string;
  platform: 'ios' | 'android';
  updated_at: string;
}

export interface PushConfig {
  tokens: PushToken[];
}

export class PushChannel implements DeliveryChannel {
  readonly key: ChannelKey = 'push';
  private readonly log = new AppLogger();

  validateConfig(config: unknown): config is Record<string, unknown> {
    const tokens = (config as PushConfig)?.tokens;
    return Array.isArray(tokens) && tokens.length > 0;
  }

  async send(payload: DeliveryPayload, config: unknown): Promise<DeliveryResult> {
    const tokens = (config as PushConfig).tokens ?? [];
    if (!tokens.length) return { ok: false, error: 'no_push_tokens' };

    if (!env.FCM_PROJECT_ID || !env.FCM_SERVICE_ACCOUNT_JSON) {
      this.log.pino.info(
        { complimentId: payload.complimentId, tokens: tokens.length },
        'push mock send',
      );
      return { ok: true, meta: { mocked: true, tokens: tokens.length } };
    }

    try {
      const accessToken = await this.getAccessToken();
      const results = await Promise.all(
        tokens.map((t) => this.sendOne(t.token, accessToken, payload)),
      );
      const failed = results.filter((r) => !r.ok);
      return failed.length === 0
        ? { ok: true, meta: { sent: results.length } }
        : { ok: false, error: failed.map((f) => f.error).join('; '), meta: { sent: results.length - failed.length } };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  private async sendOne(token: string, accessToken: string, payload: DeliveryPayload): Promise<DeliveryResult> {
    try {
      const res = await withTimeout((signal) =>
        fetch(`https://fcm.googleapis.com/v1/projects/${env.FCM_PROJECT_ID}/messages:send`, {
          method: 'POST',
          headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            message: {
              token,
              notification: { title: `Комплимент для ${payload.personName}`, body: payload.text },
              data: { complimentId: payload.complimentId },
            },
          }),
          signal,
        }),
      );
      if (res.ok) return { ok: true };
      const body = (await res.text()).slice(0, 300);
      return { ok: false, error: `fcm: ${body}` };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  }

  /** FCM HTTP v1 needs an OAuth2 access token minted from the service account. */
  private async getAccessToken(): Promise<string> {
    const { createSign } = await import('node:crypto');
    const sa = JSON.parse(
      Buffer.from(env.FCM_SERVICE_ACCOUNT_JSON ?? '', 'base64').toString('utf8'),
    ) as { client_email: string; private_key: string; token_uri: string };

    const now = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: sa.token_uri,
        iat: now,
        exp: now + 3600,
      }),
    );
    const signer = createSign('RSA-SHA256');
    signer.update(`${header}.${claims}`);
    const signature = signer.sign(sa.private_key).toString('base64url');

    const res = await fetch(sa.token_uri, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${header}.${claims}.${signature}`,
      }),
    });
    const json = (await res.json()) as { access_token?: string };
    if (!json.access_token) throw new Error('fcm: failed to obtain access token');
    return json.access_token;
  }
}

function b64url(input: string): string {
  return Buffer.from(input).toString('base64url');
}

export function renderEmail(personName: string, text: string): string {
  const safe = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<!doctype html>
<html lang="ru"><body style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;background:#faf8f5;padding:32px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:32px">
    <h1 style="font-size:20px;margin:0 0 16px">Комплимент для ${safe(personName)}</h1>
    <p style="font-size:16px;line-height:1.6;margin:0 0 24px">${safe(text)}</p>
    <p style="font-size:12px;color:#8a8a8a;margin:0">
      Вы получаете это письмо, потому что подключили email-канал в приложении «Комплименты».
      Отключить его можно в настройках приложения.
    </p>
  </div>
</body></html>`;
}
