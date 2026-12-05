import { Controller, Get, Inject } from '@nestjs/common';
import type { Db } from '@org/db';
import { Public } from '../common/decorators/public.decorator';
import { DB } from '../db/db.module';
import { env } from '../config/env';

@Controller('api/health')
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Public()
  @Get()
  async check() {
    let db = 'ok';
    try {
      await this.db.$queryRaw`select 1`;
    } catch {
      db = 'down';
    }
    return {
      status: db === 'ok' ? 'ok' : 'degraded',
      db,
      vision: env.VISION_PROVIDER,
      llm: env.LLM_PROVIDER,
      storage: env.STORAGE_PROVIDER,
    };
  }
}
