import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  APP_URL: z.string().url().default('http://localhost:4200'),
  API_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGIN: z.string().default('http://localhost:4200'),

  DATABASE_URL: z.string().min(1),

  AUTH_SECRET: z.string().min(16).default('dev-secret-dev-secret-dev-secret'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30),
  SESSION_REFRESH_DAYS: z.coerce.number().int().positive().default(15),

  /// Max age of a Telegram Login Widget payload; older ones are treated as replays.
  AUTH_TG_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(300),

  STORAGE_PROVIDER: z.enum(['s3', 'local']).default('local'),
  S3_ENDPOINT: z.string().optional(),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().default('complimenter'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  LOCAL_STORAGE_DIR: z.string().default('./.storage'),

  VISION_PROVIDER: z.enum(['gemini', 'openai', 'mock']).default('mock'),
  GEMINI_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),

  LLM_PROVIDER: z.enum(['gemini', 'openai', 'mock']).default('mock'),
  LLM_MODEL: z.string().default('gemini-2.0-flash'),
  PROMPT_VERSION: z.string().default('v1.0'),

  TG_BOT_TOKEN: z.string().optional(),
  TG_BOT_USERNAME: z.string().default('complimenter_bot'),
  /// Local dev only: pull updates from Telegram instead of receiving a webhook.
  TG_BOT_POLLING: z.coerce.boolean().default(false),
  TG_WEBHOOK_SECRET: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default('noreply@example.com'),
  FCM_PROJECT_ID: z.string().optional(),
  FCM_SERVICE_ACCOUNT_JSON: z.string().optional(),

  WORKER_CONCURRENCY: z.coerce.number().int().positive().default(4),
  SCHEDULER_TICK_MS: z.coerce.number().int().positive().default(30_000),
  ENABLE_WORKER: z.coerce.boolean().default(true),
});

export type AppEnv = z.infer<typeof EnvSchema>;

let cached: AppEnv | null = null;

export function loadEnv(): AppEnv {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('\n');
    throw new Error(`Invalid environment:\n${details}`);
  }
  cached = parsed.data;
  return cached;
}

export const env = new Proxy({} as AppEnv, {
  get: (_t, prop: string) => loadEnv()[prop as keyof AppEnv],
});
