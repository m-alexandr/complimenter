import 'reflect-metadata';
import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

// .env lives at the workspace root; the apps run from apps/api.
for (const candidate of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  loadDotenv({ path: candidate, quiet: true });
}
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app/app.module';
import { env } from './config/env';
import { ApiExceptionFilter } from './common/errors/api-exception.filter';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: false });

  const origins = env.CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);
  app.enableCors({ origin: origins, credentials: true });

  app.useGlobalFilters(new ApiExceptionFilter());

  // Cookie-based session: parse the header ourselves to avoid an extra dependency.
  app.use((req: { headers: Record<string, string | undefined>; cookies?: Record<string, string> }, _res: unknown, next: () => void) => {
    const header = req.headers.cookie;
    if (header) {
      const cookies: Record<string, string> = {};
      for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        cookies[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
      }
      req.cookies = cookies;
    }
    next();
  });

  // Nx waits for this signal when the target declares readyWhen.signal.
  const port = env.PORT;
  await app.listen(port);

  if (process.env.NX_READY_SIGNAL_SOCKET) {
    try {
      const load = new Function('s', 'return import(s)') as (
        s: string,
      ) => Promise<{ emitReadySignal(server: unknown): boolean }>;
      (await load('@nx/js/ready-signal')).emitReadySignal(app.getHttpServer());
    } catch {
      /* @nx/js is optional */
    }
  }

  Logger.log(`🚀 API на http://localhost:${port}/api (vision=${env.VISION_PROVIDER}, llm=${env.LLM_PROVIDER})`);
}

void bootstrap();
