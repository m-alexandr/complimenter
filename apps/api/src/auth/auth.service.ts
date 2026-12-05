import { Inject, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { type Db } from '@org/db';
import { DB } from '../db/db.module';
import { SessionService } from './session.service';
import { GoogleVerifier, type GoogleIdentity } from './google-verifier';
import { ApiError } from '../common/errors/api-error';
import { MOBILE_CODE_TTL_SECONDS } from '@org/shared';

@Injectable()
export class AuthService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly sessions: SessionService,
    private readonly google: GoogleVerifier,
  ) {}

  async upsertUser(identity: GoogleIdentity): Promise<{ id: string; timezone: string }> {
    const row = await this.db.user.upsert({
      where: { googleSub: identity.sub },
      create: {
        googleSub: identity.sub,
        email: identity.email,
        name: identity.name,
        avatarUrl: identity.picture,
      },
      update: {
        email: identity.email,
        name: identity.name,
        avatarUrl: identity.picture,
        updatedAt: new Date(),
      },
      select: { id: true, timezone: true },
    });
    return row;
  }

  /** FR §8.2 step 3-4: verify idToken and mint a one-time exchange code. */
  async createMobileCode(idToken: string): Promise<{ code: string }> {
    const identity = await this.google.verifyIdToken(idToken);
    const user = await this.upsertUser(identity);

    const code = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + MOBILE_CODE_TTL_SECONDS * 1000);
    await this.db.mobileAuthCode.create({
      data: { code: this.sessions.hashOneTime(code), userId: user.id, expiresAt },
    });
    return { code };
  }

  /** FR §8.2 step 8-9: consume the code exactly once and create a session. */
  async exchangeMobileCode(code: string): Promise<{ token: string; expires: Date; userId: string }> {
    const hashed = this.sessions.hashOneTime(code);
    const row = await this.db.mobileAuthCode.findFirst({
      where: { code: hashed, usedAt: null, expiresAt: { gt: new Date() } },
    });
    if (!row) throw ApiError.unauthorized('Код недействителен или истёк');

    // `updateMany` keeps the claim atomic: a second request matches no rows.
    const claimed = await this.db.mobileAuthCode.updateMany({
      where: { code: hashed, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claimed.count === 0) throw ApiError.unauthorized('Код уже использован');

    const session = await this.sessions.create(row.userId);
    return { ...session, userId: row.userId };
  }
}
