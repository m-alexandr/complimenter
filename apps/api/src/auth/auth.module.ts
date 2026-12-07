import { Global, Module } from '@nestjs/common';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';
import { SessionGuard } from './session.guard';
import { TelegramVerifier } from './telegram-verifier';
import { DeepLinkLoginService } from './deeplink-login.service';
import { TgUpdateHandler } from './tg-update.handler';
import { TgPoller } from './tg-poller.service';
import { ChannelsApiModule } from '../channelsApi/channels.module';

@Global()
@Module({
  // The bot update handler routes a `/start <code>` either to a login or to a
  // channel connection, so the auth module depends on the channels one.
  imports: [ChannelsApiModule],
  controllers: [AuthController],
  providers: [
    AuthService,
    SessionService,
    SessionGuard,
    TelegramVerifier,
    DeepLinkLoginService,
    TgUpdateHandler,
    TgPoller,
  ],
  exports: [SessionService, SessionGuard, AuthService, DeepLinkLoginService, TgUpdateHandler],
})
export class AuthModule {}
