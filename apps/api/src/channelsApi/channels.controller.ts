import {
  Body, Controller, Delete, Get, Headers, HttpCode, Param, Post, Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser, type AuthUser } from '../common/decorators/current-user.decorator';
import { Public } from '../common/decorators/public.decorator';
import { ApiError } from '../common/errors/api-error';
import { ChannelsService } from './channels.service';
import { TgUpdateHandler, type TgUpdate } from '../auth/tg-update.handler';
import { StorageService } from '../storage/storage.service';
import { env } from '../config/env';

@Controller('api/channels')
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.channels.list(user.id);
  }

  @Post('tg/connect')
  connectTg(@CurrentUser() user: AuthUser) {
    return this.channels.connectTg(user.id);
  }

  @Delete('tg')
  @HttpCode(204)
  async disconnectTg(@CurrentUser() user: AuthUser) {
    await this.channels.disconnect(user.id, 'tg');
  }

  @Post('email/request')
  @HttpCode(204)
  async requestEmail(@CurrentUser() user: AuthUser, @Body() body: { email: string }) {
    await this.channels.requestEmail(user.id, body.email);
  }

  @Post('email/verify')
  @HttpCode(204)
  async verifyEmail(@CurrentUser() user: AuthUser, @Body() body: { email: string; code: string }) {
    await this.channels.verifyEmail(user.id, body.email, body.code);
  }

  @Delete('email')
  @HttpCode(204)
  async disconnectEmail(@CurrentUser() user: AuthUser) {
    await this.channels.disconnect(user.id, 'email');
  }

  @Post('push/register')
  @HttpCode(204)
  async registerPush(
    @CurrentUser() user: AuthUser,
    @Body() body: { token: string; platform: 'ios' | 'android' },
  ) {
    await this.channels.registerPush(user.id, body.token, body.platform);
  }

  @Delete('push/token')
  @HttpCode(204)
  async unregisterPush(@CurrentUser() user: AuthUser, @Body() body: { token: string }) {
    await this.channels.unregisterPushToken(user.id, body.token);
  }
}

/** §11.4 — Telegram updates. Secured by the shared secret header, not a session. */
@Controller('api/webhooks/tg')
export class TgWebhookController {
  constructor(
    private readonly channels: ChannelsService,
    private readonly updates: TgUpdateHandler,
  ) {}

  @Public()
  @Post()
  @HttpCode(200)
  async handle(
    @Body() update: TgUpdate,
    @Headers('x-telegram-bot-api-secret-token') secret?: string,
  ) {
    if (env.TG_WEBHOOK_SECRET && secret !== env.TG_WEBHOOK_SECRET) {
      throw ApiError.forbidden('Неверный секрет вебхука');
    }
    // Same handler the local long poller uses: a `/start <code>` code can be a
    // login or a channel connection, and only the code decides which.
    const outcome = await this.updates.handle(update);
    // The courtesy reply goes out after the response: Telegram retries webhooks
    // that answer slowly, so an outbound call must never sit on this path.
    const chatId = update.message?.chat?.id;
    if (chatId) {
      const text =
        outcome === 'login'
          ? 'Готово! Вернитесь в браузер — вы уже вошли.'
          : outcome === 'connect'
            ? 'Telegram подключён как канал доставки.'
            : 'Код не распознан или истёк. Получите новый в приложении.';
      void this.updates.reply(chatId, text);
    }
    return { ok: true };
  }
}

/** Local-disk storage backend only: serves photos for dev without S3. */
@Controller('api/files')
export class FilesController {
  constructor(private readonly storage: StorageService) {}

  @Public()
  @Get(':key')
  async get(@Param('key') key: string, @Res() res: Response) {
    if (env.STORAGE_PROVIDER !== 'local') throw ApiError.notFound('Не найдено');
    try {
      const buffer = await this.storage.get(decodeURIComponent(key));
      const mime = key.endsWith('.png')
        ? 'image/png'
        : key.endsWith('.webp')
          ? 'image/webp'
          : 'image/jpeg';
      res.setHeader('content-type', mime);
      res.setHeader('cache-control', 'private, max-age=600');
      res.send(buffer);
    } catch {
      throw ApiError.notFound('Файл не найден');
    }
  }
}
