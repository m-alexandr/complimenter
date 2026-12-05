import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Public } from '../common/decorators/public.decorator';
import { AuthService } from './auth.service';
import { SESSION_COOKIE, SessionService } from './session.service';

const MobileIdTokenSchema = z.object({ idToken: z.string().min(1) });
const ExchangeSchema = z.object({ code: z.string().min(1) });

@Controller('api/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  @Public()
  @Post('mobile')
  @HttpCode(200)
  async mobile(@Body() body: unknown) {
    const { idToken } = MobileIdTokenSchema.parse(body);
    return this.auth.createMobileCode(idToken);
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

  private cookie(token: string, expires: Date): string {
    return (
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; ` +
      `Expires=${expires.toUTCString()}` +
      (process.env.NODE_ENV === 'production' ? '; Secure' : '')
    );
  }
}
