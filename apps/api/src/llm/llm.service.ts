import { Inject, Injectable } from '@nestjs/common';
import type { VisionAttributes } from '@org/shared';
import { REASON_INSTRUCTION_RU } from '@org/shared';
import { env } from '../config/env';
import { AppLogger } from '../common/logger/app-logger';

export interface NegativeExample {
  text: string;
  reason: string | null;
  note?: string | null;
}

export interface PromptInput {
  personName: string;
  relationshipRu: string;
  attributes: VisionAttributes | null;
  lastCompliments: string[];
  negativeExamples: NegativeExample[];
}

export const SYSTEM_PROMPT = `Ты пишешь короткие тёплые комплименты на русском языке для близкого человека.
Пользователь загрузил фото этого человека и хочет сказать ему приятное.

Правила:
1. 1–3 предложения. 12–45 слов. Живой разговорный русский, без канцелярита.
2. Опирайся на 1–2 конкретные детали из атрибутов. Не перечисляй всё подряд.
3. НЕ упоминай: вес, телосложение, точный возраст, расу, этничность.
4. НЕ сравнивай с другими людьми ("красивее всех", "как модель").
5. НЕ используй клише: "неотразимая", "богиня", "ты — лучшая на свете", "сногсшибательная".
6. Без эмодзи или максимум один.
7. Обращайся по имени, если уместно (не обязательно в каждом).
8. Не повторяй последние комплименты (см. блок "Последние").
9. Учитывай негативные примеры: если там сказано "слишком общее" — будь конкретнее; "неуместно" — смени тон.`;

export function buildUserPrompt(input: PromptInput): string {
  const lines: string[] = [
    'Профиль:',
    `- Имя: ${input.personName}`,
    `- Отношение: ${input.relationshipRu}`,
    '',
    'Атрибуты внешности (JSON):',
    input.attributes ? JSON.stringify(input.attributes, null, 2) : 'нет данных — опирайся на имя и отношение',
    '',
  ];

  if (input.lastCompliments.length) {
    lines.push('Последние комплименты (не повторяй):');
    input.lastCompliments.slice(0, 5).forEach((c, i) => lines.push(`${i + 1}. ${c}`));
    lines.push('');
  }

  if (input.negativeExamples.length) {
    lines.push('Негативные примеры (так писать не надо):');
    for (const ex of input.negativeExamples.slice(0, 10)) {
      const instruction = ex.reason ? REASON_INSTRUCTION_RU[ex.reason] : undefined;
      const suffix = ex.reason ? ` — причина: ${ex.reason}` : '';
      const note = ex.note ? ` (комментарий: ${ex.note})` : '';
      lines.push(`- "${ex.text}"${suffix}${note}${instruction ? ` → ${instruction}` : ''}`);
    }
    lines.push('');
  }

  lines.push('Сгенерируй ОДИН комплимент. Только текст, без кавычек и пояснений.');
  return lines.join('\n');
}

/**
 * JS regex word boundaries are ASCII-only, so it never matches around Cyrillic. These helpers
 * give us real word boundaries in a Unicode-aware way.
 */
const WB_START = String.raw`(?<![\p{L}\p{N}])`;
const WB_END = String.raw`(?![\p{L}\p{N}])`;
const word = (body: string) => new RegExp(`${WB_START}${body}${WB_END}`, 'iu');

const FORBIDDEN: RegExp[] = [
  /жирн/iu,
  /толст/iu,
  word('худ(ая|ое|ые|ой|а|о|ы|еньк)'),
  word('вес(а|у|ом|е)?'),
  word('весом'),
  word('возраст(а|у|ом|е)?'),
  word('раса|расы|расу|расе'),
  /этнич/iu,
  /как\s+модель/iu,
  /красивее\s+всех/iu,
  /неотразим/iu,
  /богин/iu,
  /сногсшибательн/iu,
];

/** Age stated as a number, e.g. "35 лет" / "в 30 года". */
const AGE_NUMBER = new RegExp(
  `${WB_START}\\d{1,2}\\s*(год|года|лет)${WB_END}`,
  'iu',
);

export interface TextValidation {
  ok: boolean;
  words: number;
  problems: string[];
}

export function validateComplimentText(text: string): TextValidation {
  const clean = text.trim().replace(/^["'«„]|["'»“]$/g, '').trim();
  const words = clean.split(/\s+/).filter(Boolean).length;
  const problems: string[] = [];
  if (words < 12) problems.push('too_short');
  if (words > 45) problems.push('too_long');
  if (FORBIDDEN.some((re) => re.test(clean))) problems.push('forbidden_word');
  if (AGE_NUMBER.test(clean)) problems.push('age_number');
  return { ok: problems.length === 0, words, problems };
}

export function postprocess(raw: string): string {
  return raw.trim().replace(/^["'«„]+/, '').replace(/["'»“]+$/, '').trim();
}

export interface LlmProvider {
  readonly model: string;
  generate(system: string, user: string): Promise<string>;
}

@Injectable()
export class GeminiLlmProvider implements LlmProvider {
  readonly model = env.LLM_MODEL;

  async generate(system: string, user: string): Promise<string> {
    const { GoogleGenerativeAI } = await import('@google/generative-ai');
    const genAI = new GoogleGenerativeAI(env.GEMINI_API_KEY ?? '');
    const model = genAI.getGenerativeModel({
      model: env.LLM_MODEL,
      systemInstruction: system,
      generationConfig: { temperature: 0.9, maxOutputTokens: 150 },
    });
    return withTimeout(20_000, async (signal) => {
      const r = await model.generateContent(user, { signal });
      return r.response.text();
    });
  }
}

@Injectable()
export class OpenAiLlmProvider implements LlmProvider {
  readonly model = env.LLM_MODEL.startsWith('gpt') ? env.LLM_MODEL : 'gpt-4o-mini';

  async generate(system: string, user: string): Promise<string> {
    const OpenAI = (await import('openai')).default;
    const client = new OpenAI({ apiKey: env.OPENAI_API_KEY ?? '' });
    return withTimeout(20_000, async (signal) => {
      const r = await client.chat.completions.create(
        {
          model: this.model,
          temperature: 0.9,
          max_tokens: 150,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        },
        { signal },
      );
      return r.choices[0]?.message?.content ?? '';
    });
  }
}

/** Deterministic template-based stub, used while there are no API keys. */
@Injectable()
export class MockLlmProvider implements LlmProvider {
  readonly model = 'mock-llm';

  async generate(_system: string, user: string): Promise<string> {
    const name = /- Имя:\s*(.+)/.exec(user)?.[1]?.trim() ?? 'ты';
    const hair = /"color":\s*"([^"]+)"/.exec(user)?.[1];
    const smile = /"warmth":\s*"([^"]+)"/.exec(user)?.[1];
    const detail = hair ? ` Твои ${hair} волосы` : ' Твой взгляд';
    const smilePart = smile ? `, а ${smile} улыбка` : '';
    const variants = [
      `${name}, ${detail.charAt(1).toLowerCase()}${detail.slice(2)} каждый раз делают этот день теплее${smilePart}. Рядом с тобой как-то спокойнее и легче дышится.`,
      `${name}, у тебя удивительная способность наполнять обычные вещи уютом${detail ? `.${detail} — это отдельная маленькая история` : ''}. Спасибо, что ты есть.`,
      `${name}, сегодня хочется просто сказать: с тобой хорошо. ${detail.slice(1)} и то, как ты смотришь на мир, делают вокруг больше света.`,
    ];
    const idx = (user.length + name.length) % variants.length;
    return variants[idx];
  }
}

@Injectable()
export class LlmService {
  private readonly provider: LlmProvider;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    gemini: GeminiLlmProvider,
    openai: OpenAiLlmProvider,
    mock: MockLlmProvider,
  ) {
    this.provider =
      env.LLM_PROVIDER === 'gemini' ? gemini
      : env.LLM_PROVIDER === 'openai' ? openai
      : mock;
  }

  get model(): string {
    return this.provider.model;
  }

  get promptVersion(): string {
    return env.PROMPT_VERSION;
  }

  /**
   * FR-4.1 / §10.4: one generation, one retry with a corrective note when the
   * text fails validation. If it still fails we keep it and log loudly.
   */
  async generateCompliment(input: PromptInput): Promise<{ text: string; valid: boolean; model: string }> {
    const user = buildUserPrompt(input);
    const started = Date.now();

    let text = postprocess(await this.provider.generate(SYSTEM_PROMPT, user));
    let check = validateComplimentText(text);

    if (!check.ok) {
      this.log.pino.warn({ problems: check.problems, words: check.words }, 'llm text failed validation, retrying');
      const note =
        'Внимание: предыдущий ответ нарушил правила (' +
        check.problems.join(', ') +
        '). Перепиши: ровно 1–3 предложения, 12–45 слов, без запрещённых тем и слов.';
      text = postprocess(await this.provider.generate(SYSTEM_PROMPT, `${user}\n\n${note}`));
      check = validateComplimentText(text);
      if (!check.ok) {
        this.log.pino.error({ problems: check.problems, words: check.words }, 'llm text still invalid after retry');
      }
    }

    this.log.pino.info({ model: this.provider.model, ms: Date.now() - started, valid: check.ok }, 'llm generated');
    return { text, valid: check.ok, model: this.provider.model };
  }
}

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    return await fn(ac.signal);
  } finally {
    clearTimeout(timer);
  }
}
