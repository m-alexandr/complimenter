import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

// The workspace keeps a single .env at the repository root. Prisma is invoked
// with packages/db as cwd, so walk up until a .env is found.
for (const candidate of [
  resolve(process.cwd(), '.env'),
  resolve(process.cwd(), '../../.env'),
  resolve(process.cwd(), '../../../.env'),
]) {
  loadDotenv({ path: candidate, quiet: true, override: false });
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url:
      process.env.DATABASE_URL ??
      'postgres://postgres:postgres@127.0.0.1:5433/complimenter',
  },
});
