import { Inject, Injectable } from '@nestjs/common';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { type Db } from '@org/db';
import { DB } from '../db/db.module';
import { env } from '../config/env';
import type { AuthUser } from '../common/decorators/current-user.decorator';

export const SESSION_COOKIE = 'cmpl_session';

interface SessionRow {
  sessionToken: string;
  userId: string;
  expires: Date;
}

@Injectable()
export class SessionService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Session token is opaque random; a signed hash keeps DB lookups cheap. */
  private hash(token: string): string {
    return createHmac('sha256', env.AUTH_SECRET).update(token).digest('hex');
  }

  async create(userId: string): Promise<{ token: string; expires: Date }> {
    const raw = randomBytes(32).toString('hex');
    const token = this.hash(raw);
    const expires = new Date(Date.now() + env.SESSION_TTL_DAYS * 86_400_000);
    await this.db.session.create({ data: { sessionToken: token, userId, expires } });
    return { token: raw, expires };
  }

  async findByToken(raw: string): Promise<SessionRow | null> {
    if (!raw) return null;
    const token = this.hash(raw);
    const row = await this.db.session.findFirst({
      where: { sessionToken: token, expires: { gt: new Date() } },
    });
    if (!row) return null;
    return { sessionToken: row.sessionToken, userId: row.userId, expires: row.expires };
  }

  /** Sliding renewal (FR-1.5): extend when less than half the TTL is left. */
  async touch(row: SessionRow): Promise<{ expires: Date; renewed: boolean }> {
    const remaining = row.expires.getTime() - Date.now();
    const threshold = env.SESSION_REFRESH_DAYS * 86_400_000;
    if (remaining > threshold) return { expires: row.expires, renewed: false };
    const expires = new Date(Date.now() + env.SESSION_TTL_DAYS * 86_400_000);
    await this.db.session.update({
      where: { sessionToken: row.sessionToken },
      data: { expires },
    });
    return { expires, renewed: true };
  }

  async destroy(raw: string): Promise<void> {
    if (!raw) return;
    await this.db.session.deleteMany({ where: { sessionToken: this.hash(raw) } });
  }

  async resolveUser(userId: string): Promise<AuthUser | null> {
    const u = await this.db.user.findUnique({ where: { id: userId } });
    if (!u) return null;
    return { id: u.id, email: u.email, name: u.name, timezone: u.timezone };
  }

  /** One-time exchange codes are stored hashed, like session tokens. */
  hashOneTime(code: string): string {
    return createHmac('sha256', env.AUTH_SECRET).update(code).digest('hex');
  }

  safeEqual(a: string, b: string): boolean {
    const ba = Buffer.from(a);
    const bb = Buffer.from(b);
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  }
}
