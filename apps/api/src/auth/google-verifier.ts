import { Injectable } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { env } from '../config/env';
import { ApiError } from '../common/errors/api-error';

export interface GoogleIdentity {
  sub: string;
  email: string;
  name: string | null;
  picture: string | null;
}

const client = new OAuth2Client();

@Injectable()
export class GoogleVerifier {
  async verifyIdToken(idToken: string): Promise<GoogleIdentity> {
    // Dev escape hatch: no Google keys configured yet. Accept clearly-marked
    // stub tokens so the whole flow stays testable end-to-end.
    if (env.VISION_PROVIDER && !env.AUTH_GOOGLE_ID) {
      const stub = this.parseStub(idToken);
      if (stub) return stub;
    }
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: [env.AUTH_GOOGLE_ID, env.GOOGLE_IOS_CLIENT_ID, env.GOOGLE_ANDROID_CLIENT_ID]
          .filter((v): v is string => Boolean(v)),
      });
      const p = ticket.getPayload();
      if (!p?.sub || !p.email) throw new Error('payload missing sub/email');
      return { sub: p.sub, email: p.email, name: p.name ?? null, picture: p.picture ?? null };
    } catch (e) {
      throw ApiError.unauthorized(`Не удалось проверить Google idToken: ${(e as Error).message}`);
    }
  }

  /** Accepts `dev:<sub>:<email>` when Google credentials are absent. */
  private parseStub(idToken: string): GoogleIdentity | null {
    if (!idToken.startsWith('dev:')) return null;
    const [, sub, email] = idToken.split(':');
    if (!sub || !email) return null;
    return { sub, email, name: null, picture: null };
  }
}
