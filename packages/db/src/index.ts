import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

export * from './generated/prisma/client';
export * from './generated/prisma/enums';
export type { Prisma } from './generated/prisma/client';

/**
 * Singleton Prisma client bound to a PostgreSQL connection pool.
 *
 * The client is created lazily so that importing the package never requires
 * `DATABASE_URL` (useful for tests and for CLI tooling such as prisma itself).
 */
export type Db = PrismaClient;

let _client: PrismaClient | null = null;

export function getDb(url = process.env.DATABASE_URL): PrismaClient {
  if (_client) return _client;
  if (!url) throw new Error('DATABASE_URL is not set');
  const adapter = new PrismaPg({
    connectionString: url,
    // The pg driver adapter interpolates timestamptz parameters as naive
    // wall-clock strings, so they must be read back in a UTC session or every
    // Date write/filter drifts by the server's timezone offset.
    options: '-c timezone=UTC',
  });
  _client = new PrismaClient({ adapter });
  return _client;
}

/** Test/CLI helper: drop the cached client so a new DATABASE_URL can be used. */
export async function disconnectDb(): Promise<void> {
  if (!_client) return;
  await _client.$disconnect();
  _client = null;
}
