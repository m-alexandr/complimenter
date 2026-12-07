import { Inject, Injectable } from '@nestjs/common';
import { DeepLinkLoginService } from './deeplink-login.service';
import { ChannelsService } from '../channelsApi/channels.service';
import { AppLogger } from '../common/logger/app-logger';
import { env } from '../config/env';

/** The subset of a Telegram update the auth/connect flows care about. */
export interface TgUpdate {
  message?: {
    text?: string;
    chat?: { id: number; username?: string };
    from?: { id: number; username?: string; first_name?: string; last_name?: string };
  };
}

export type TgUpdateResult = 'login' | 'connect' | 'ignored';

/**
 * One place for bot updates, because Telegram delivers the same `/start <code>`
 * payload for two different things and the caller (webhook or long poller) must
 * not guess: a code created by the login screen logs in, a code created by the
 * "connect Telegram channel" button attaches a delivery chat.
 */
@Injectable()
export class TgUpdateHandler {
  constructor(
    private readonly login: DeepLinkLoginService,
    private readonly channels: ChannelsService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async handle(update: TgUpdate): Promise<TgUpdateResult> {
    const text = update.message?.text ?? '';
    const chatId = update.message?.chat?.id;
    const from = update.message?.from;
    if (!chatId || !from) return 'ignored';

    const match = /^\/start\s+(\w+)/.exec(text.trim());
    if (!match) return 'ignored';

    // A login code is checked first: it is the shorter-lived of the two and
    // never appears in the connect table.
    const isLogin = await this.login.confirm(match[1], {
      id: String(from.id),
      username: from.username ?? null,
      name: [from.first_name, from.last_name].filter(Boolean).join(' ').trim() || null,
      photoUrl: null,
    });
    if (isLogin) return 'login';

    const connected = await this.channels.completeTgConnect(
      match[1],
      String(chatId),
      update.message?.chat?.username,
    );
    if (connected) return 'connect';

    this.log.pino.info({ chatId }, 'tg /start with unknown or expired code');
    return 'ignored';
  }

  /** Best-effort reply so the bot never looks broken in a chat. */
  async reply(chatId: number, text: string): Promise<void> {
    if (!env.TG_BOT_TOKEN) return;
    try {
      await fetch(`https://api.telegram.org/bot${env.TG_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text, disable_web_page_preview: true }),
      });
    } catch {
      // A failed courtesy reply must never break the flow it accompanies.
    }
  }
}
