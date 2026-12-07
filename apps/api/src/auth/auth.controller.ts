import { Body, Controller, Get, HttpCode, Inject, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { DeepLinkLoginService } from './deeplink-login.service';
import { SESSION_COOKIE, SessionService } from './session.service';
import type { TelegramLoginPayload } from './telegram-verifier';
import { env } from '../config/env';

/**
 * Login Widget payload. `passthrough` is deliberate: the signature covers every
 * field Telegram sent, so unknown ones must survive to be verified, not dropped.
 */
const TelegramLoginSchema = z
  .object({
    id: z.union([z.number(), z.string()]).transform((v) => Number(v)),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
    username: z.string().optional(),
    photo_url: z.string().url().optional(),
    auth_date: z.union([z.number(), z.string()]).transform((v) => Number(v)),
    hash: z.string().min(1),
  })
  .passthrough();

const ExchangeSchema = z.object({ code: z.string().min(1) });

@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(DeepLinkLoginService) private readonly deepLink: DeepLinkLoginService,
  ) {}

  /** Web: the Login Widget posts here, we answer with a session cookie. */
  @Public()
  @Post('telegram')
  @HttpCode(204)
  async telegram(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const payload = TelegramLoginSchema.parse(body) as TelegramLoginPayload;
    const { token, expires } = await this.auth.loginWithTelegram(payload);
    res.setHeader('Set-Cookie', this.cookie(token, expires));
  }

  /** Native shell: same signed payload in, one-time exchange code out. */
  @Public()
  @Post('mobile')
  @HttpCode(200)
  async mobile(@Body() body: unknown) {
    const payload = TelegramLoginSchema.parse(body) as TelegramLoginPayload;
    return this.auth.createMobileCode(payload);
  }

  /**
   * Local development only: the Login Widget needs a domain registered in
   * BotFather, and `localhost` can never be one. Gated by NODE_ENV, so any
   * production deploy always goes through the signed widget payload.
   */
  @Public()
  @Post('dev-login')
  @HttpCode(204)
  async devLogin(@Res({ passthrough: true }) res: Response) {
    const { token, expires } = await this.auth.devLogin();
    res.setHeader('Set-Cookie', this.cookie(token, expires));
  }

  @Public()
  @Post('mobile/exchange')
  @HttpCode(204)
  async exchange(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const { code } = ExchangeSchema.parse(body);
    const { token, expires } = await this.auth.exchangeMobileCode(code);
    res.setHeader('Set-Cookie', this.cookie(token, expires));
  }

  @Post('signout')
  @HttpCode(204)
  async signout(@Req() req: Request & { sessionToken?: string }, @Res({ passthrough: true }) res: Response) {
    if (req.sessionToken) await this.sessions.destroy(req.sessionToken);
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  }

  /** Public: the web renders the Login Widget with this bot and no secret leaks. */
  @Public()
  @Get('providers')
  providers() {
    return {
      telegram: { botUsername: env.TG_BOT_USERNAME },
      // The widget cannot work on localhost (no BotFather domain), so dev gets a
      // manual button instead of a Telegram error page.
      devLogin: env.NODE_ENV !== 'production',
      // The domain-free alternative: code + `/start <code>` in the bot.
      deepLink: Boolean(env.TG_BOT_TOKEN),
    };
  }

  /**
   * Login step 1 for domains the widget cannot serve (localhost, IP hosts):
   * hand out a short code and the `t.me` deep link to send it to the bot.
   */
  @Public()
  @Post('deeplink')
  @HttpCode(200)
  deepLinkStart() {
    return this.deepLink.create();
  }

  /**
   * Login step 2, polled by the browser. Always 200 with a `status` — the HTTP
   * code would only make the client fight `api.ts`, which throws on non-2xx.
   * Confirmation is where the session cookie is set, at most once per code.
   */
  @Public()
  @Get('deeplink/status')
  async deepLinkStatus(@Query('code') code: string, @Res({ passthrough: true }) res: Response) {
    const current = await this.deepLink.status(code ?? '');
    if (current !== 'confirmed') return { status: current };

    const session = await this.deepLink.claim(code);
    if (!session) {
      // Another poll claimed it first; the code is spent either way.
      return { status: 'expired' as const };
    }
    res.setHeader('Set-Cookie', this.cookie(session.token, session.expires));
    return { status: 'confirmed' as const };
  }

  private cookie(token: string, expires: Date): string {
    return (
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; ` +
      `Expires=${expires.toUTCString()}` +
      (process.env.NODE_ENV === 'production' ? '; Secure' : '')
    );
  }
}
