import { Injectable } from '@nestjs/common';
import pino, { type Logger } from 'pino';

@Injectable()
export class AppLogger {
  readonly pino: Logger = pino({
    level: process.env.LOG_LEVEL ?? 'info',
    base: undefined,
    timestamp: pino.stdTimeFunctions.isoTime,
  });

  child(bindings: Record<string, unknown>): Logger {
    return this.pino.child(bindings);
  }

  withRequest(requestId: string, userId?: string): Logger {
    return this.pino.child({ request_id: requestId, ...(userId ? { user_id: userId } : {}) });
  }
}
