import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { getDb, type Db } from '@org/db';
import { env } from '../config/env';

export const DB = Symbol('DB');

@Global()
@Module({
  providers: [{ provide: DB, useFactory: () => getDb(env.DATABASE_URL) }],
  exports: [DB],
})
export class DbModule implements OnApplicationShutdown {
  constructor(@Inject(DB) private readonly db: Db) {}

  async onApplicationShutdown() {
    await this.db.$disconnect();
  }
}
