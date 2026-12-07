import {
  Inject, Injectable, OnApplicationBootstrap, OnApplicationShutdown,
} from '@nestjs/common';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';
import { TgUpdateHandler, type TgUpdate } from './tg-update.handler';

const POLL_TIMEOUT_SECONDS = 30;

/**
 * Local-development replacement for the Telegram webhook.
 *
 * Telegram delivers updates to exactly one place at a time, so a webhook and a
 * long poller are mutually exclusive. Production sets a webhook (the API must be
 * publicly reachable anyway); on localhost there is no public URL, so the bot
 * pulls updates instead. Enabled explicitly by `TG_BOT_POLLING=true`.
 */
@Injectable()
export class TgPoller implements OnApplicationBootstrap, OnApplicationShutdown {
  private running = false;
  private stopped = false;
  /** Telegram's cursor; without it every poll would replay the first updates. */
  private offset = 0;
  private inflight: AbortController | null = null;

  constructor(
    private readonly handler: TgUpdateHandler,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async onApplicationBootstrap() {
    if (!env.TG_BOT_POLLING) return;
    if (!env.TG_BOT_TOKEN) {
      this.log.pino.warn({}, 'TG_BOT_POLLING=true but TG_BOT_TOKEN is empty; bot polling disabled');
      return;
    }
    if (env.NODE_ENV === 'production') {
      // Polling is a legitimate no-public-URL deployment mode, so it is not
      // vetoed — but pairing it with a webhook in one deployment would make the
      // bot answer only one of them, so say it loudly.
      this.log.pino.warn({}, 'TG_BOT_POLLING=true in production: make sure no webhook is set for this bot');
    }

    // A webhook left over from an earlier deploy silently wins over getUpdates:
    // Telegram continues delivering there and the poller sees nothing.
    const cleared = await this.deleteWebhook();
    if (!cleared) return;

    this.log.pino.info({}, 'telegram long polling started (local dev, no public webhook)');
    this.running = true;
    void this.loop();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    this.inflight?.abort();
  }

  private async deleteWebhook(): Promise<boolean> {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/deleteWebhook`);
      const body = (await res.json()) as { ok: boolean; description?: string };
      if (!body.ok) this.log.pino.warn({ description: body.description }, 'deleteWebhook failed');
      return body.ok;
    } catch (e) {
      this.log.pino.warn({ err: (e as Error).message }, 'deleteWebhook unreachable; polling disabled');
      return false;
    }
  }

  private async loop(): Promise<void> {
    while (!this.stopped) {
      try {
        await this.pollOnce();
      } catch (e) {
        if (this.stopped) break;
        // Network blips are normal on a laptop; back off instead of spinning.
        this.log.pino.warn({ err: (e as Error).message }, 'telegram poll failed');
        await this.sleep(3000);
      }
    }
    this.running = false;
  }

  private async pollOnce(): Promise<void> {
    this.inflight = new AbortController();
    const url =
      `https://api.telegram.org/bot${env.TG_BOT_TOKEN}/getUpdates` +
      `?timeout=${POLL_TIMEOUT_SECONDS}&offset=${this.offset}&allowed_updates=["message"]`;

    const res = await fetch(url, { signal: this.inflight.signal });
    const body = (await res.json()) as {
      ok: boolean;
      description?: string;
      result?: { update_id: number; message?: TgUpdate['message'] }[];
    };
    if (!body.ok) throw new Error(body.description ?? 'getUpdates failed');
    if (!body.result?.length) return;

    for (const update of body.result) {
      this.offset = update.update_id + 1;
      const outcome = await this.handler.handle({ message: update.message });
      const chatId = update.message?.chat?.id;
      if (chatId && outcome === 'login') {
        await this.handler.reply(chatId, 'Готово! Вернитесь в браузер — вы уже вошли.');
      } else if (chatId && outcome === 'connect') {
        await this.handler.reply(chatId, 'Telegram подключён как канал доставки.');
      } else if (chatId) {
        await this.handler.reply(chatId, 'Код не распознан или истёк. Получите новый в приложении.');
      }
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
