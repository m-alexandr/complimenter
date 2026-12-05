import { Inject, Injectable } from '@nestjs/common';
import { VisionAttributesSchema, type VisionAttributes } from '@org/shared';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';

export interface VisionProvider {
  readonly name: string;
  analyze(imageBase64: string, mime: string): Promise<VisionAttributes>;
}

export const VISION_PROMPT = `Ты анализируешь фотографию человека, чтобы потом написать для него тёплый комплимент.
Заполни JSON строго по схеме. Правила:
1. Если атрибут не виден или неочевиден — верни null. Не угадывай.
2. Не описывай расу, этничность, вес, телосложение, точный возраст.
3. Пиши кратко: 1–3 слова на поле.
4. Только наблюдаемое: цвет волос, стиль одежды, аксессуары, выражение лица, настроение.
5. Не используй оценочные суждения ("красивая", "милая").`;

const TIMEOUT_MS = 20_000;

async function withTimeout<T>(fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    return await fn(ac.signal);
  } finally {
    clearTimeout(timer);
  }
}

/** One retry on top of the HTTP call (NFR-3). */
async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    return fn();
  }
}

@Injectable()
export class GeminiVisionProvider implements VisionProvider {
  readonly name = env.LLM_MODEL.includes('gemini') ? 'gemini-2.0-flash' : 'gemini-2.0-flash';

  async analyze(imageBase64: string, mime: string): Promise<VisionAttributes> {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY ?? '');
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    });
    const result = await withRetry(() =>
      withTimeout((signal) =>
        model.generateContent(
          [
            { text: VISION_PROMPT },
            { inlineData: { mimeType: mime, data: imageBase64 } },
          ],
          { signal },
        ),
      ),
    );
    const text = result.response.text();
    return VisionAttributesSchema.parse(JSON.parse(stripFences(text)));
  }
}

@Injectable()
export class OpenAIVisionProvider implements VisionProvider {
  readonly name = 'gpt-4o-mini';

  async analyze(imageBase64: string, mime: string): Promise<VisionAttributes> {
    const OpenAI = (await import('openai')).default;
    const client = new OpenAI({ apiKey: env.OPENAI_API_KEY ?? '' });
    const completion = await withRetry(() =>
      withTimeout((signal) =>
        client.chat.completions.create(
          {
            model: 'gpt-4o-mini',
            response_format: { type: 'json_object' },
            temperature: 0.2,
            messages: [
              { role: 'system', content: VISION_PROMPT },
              {
                role: 'user',
                content: [
                  { type: 'text', text: 'Проанализируй фото и верни JSON.' },
                  { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBase64}` } },
                ],
              },
            ],
          },
          { signal },
        ),
      ),
    );
    const text = completion.choices[0]?.message?.content ?? '{}';
    return VisionAttributesSchema.parse(JSON.parse(stripFences(text)));
  }
}

/**
 * Deterministic stub used until real keys are provided (no keys yet => mock).
 * Returns plausible attributes so the whole pipeline stays exercisable.
 */
@Injectable()
export class MockVisionProvider implements VisionProvider {
  readonly name = 'mock-vision';
  private readonly log = new AppLogger();

  async analyze(imageBase64: string, _mime: string): Promise<VisionAttributes> {
    // Stable per-image pseudo-randomness so reanalysis of the same photo is consistent.
    const seed = imageBase64.length;
    this.log.pino.debug({ seed }, 'mock vision analyze');
    return VisionAttributesSchema.parse({
      hair: { color: 'тёмно-каштановый', length: 'до плеч', style: 'мягкие волны' },
      eyes: { color: 'карие', expression: 'спокойное, тёплое' },
      smile: { present: seed % 2 === 0, type: 'лёгкая полуулыбка', warmth: 'искренняя' },
      style: { vibe: 'элегантный', colors: ['бежевый', 'белый'] },
      accessories: seed % 3 === 0 ? ['серьги'] : [],
      makeup: 'естественный',
      special_features: seed % 5 === 0 ? ['веснушки'] : [],
      mood: 'умиротворённое',
      setting: { place: 'у окна', season: 'весна', light: 'мягкий дневной' },
      age_group: 'adult',
    });
  }
}

@Injectable()
export class VisionService {
  private readonly provider: VisionProvider;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    gemini: GeminiVisionProvider,
    openai: OpenAIVisionProvider,
    mock: MockVisionProvider,
  ) {
    this.provider =
      env.VISION_PROVIDER === 'gemini' ? gemini
      : env.VISION_PROVIDER === 'openai' ? openai
      : mock;
  }

  get model(): string {
    return this.provider.name;
  }

  /**
   * FR-2.4: never throws. A failure yields `{ ok: false }` and the caller keeps
   * the profile with vision_status='failed'.
   */
  async analyze(
    buffer: Buffer,
    mime: string,
  ): Promise<{ ok: true; attributes: VisionAttributes } | { ok: false; error: string }> {
    const started = Date.now();
    try {
      const attributes = await this.provider.analyze(buffer.toString('base64'), mime);
      this.log.pino.info({ provider: this.provider.name, ms: Date.now() - started }, 'vision ok');
      return { ok: true, attributes };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.log.pino.warn({ provider: this.provider.name, ms: Date.now() - started, err: message }, 'vision failed');
      return { ok: false, error: message.slice(0, 500) };
    }
  }
}


function stripFences(text: string): string {
  return text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
}
