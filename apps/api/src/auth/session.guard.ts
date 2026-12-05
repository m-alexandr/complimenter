import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { IS_PUBLIC_KEY } from '../common/decorators/public.decorator';
import { ApiError } from '../common/errors/api-error';
import { SESSION_COOKIE, SessionService } from './session.service';

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      ctx.getHandler(), ctx.getClass(),
    ]);
    if (isPublic) return true;

    const req = ctx.switchToHttp().getRequest<Request & { user?: unknown; sessionToken?: string }>();
    const res = ctx.switchToHttp().getResponse<Response>();

    const raw = (req.cookies?.[SESSION_COOKIE] as string | undefined) ?? this.readCookie(req, SESSION_COOKIE);
    if (!raw) throw ApiError.unauthorized();

    const row = await this.sessions.findByToken(raw);
    if (!row) throw ApiError.unauthorized();

    const user = await this.sessions.resolveUser(row.userId);
    if (!user) throw ApiError.unauthorized();

    const { expires, renewed } = await this.sessions.touch(row);
    if (renewed) this.setCookie(res, raw, expires);

    req.user = user;
    req.sessionToken = raw;
    return true;
  }

  private readCookie(req: Request, name: string): string | undefined {
    const header = req.headers.cookie;
    if (!header) return undefined;
    for (const part of header.split(';')) {
      const [k, ...rest] = part.trim().split('=');
      if (k === name) return decodeURIComponent(rest.join('='));
    }
    return undefined;
  }

  private setCookie(res: Response, token: string, expires: Date) {
    res.setHeader('Set-Cookie', [
      `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; ` +
        `Expires=${expires.toUTCString()}` +
        (process.env.NODE_ENV === 'production' ? '; Secure' : ''),
    ]);
  }
}
