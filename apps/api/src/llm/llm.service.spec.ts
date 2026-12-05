import { describe, expect, it } from 'vitest';
import {
  SYSTEM_PROMPT, buildUserPrompt, postprocess, validateComplimentText,
} from './llm.service';
import type { VisionAttributes } from '@org/shared';

const attributes = {
  hair: { color: 'тёмно-каштановый', length: 'до плеч', style: 'мягкие волны' },
  eyes: { color: 'карие', expression: 'спокойное' },
  smile: { present: true, type: 'лёгкая полуулыбка', warmth: 'искренняя' },
  style: { vibe: 'элегантный', colors: ['бежевый'] },
  accessories: ['серьги'],
  makeup: 'естественный',
  special_features: ['веснушки'],
  mood: 'умиротворённое',
  setting: { place: 'у окна', season: 'весна', light: 'мягкий дневной' },
  age_group: 'adult',
} satisfies VisionAttributes;

describe('buildUserPrompt', () => {
  it('includes name, relationship and attributes', () => {
    const prompt = buildUserPrompt({
      personName: 'Анна',
      relationshipRu: 'жена',
      attributes,
      lastCompliments: [],
      negativeExamples: [],
    });
    expect(prompt).toContain('- Имя: Анна');
    expect(prompt).toContain('- Отношение: жена');
    expect(prompt).toContain('тёмно-каштановый');
    expect(prompt).not.toContain('Последние комплименты');
    expect(prompt).not.toContain('Негативные примеры');
    expect(prompt.trim().endsWith('Только текст, без кавычек и пояснений.')).toBe(true);
  });

  it('explains missing attributes without failing', () => {
    const prompt = buildUserPrompt({
      personName: 'Мама',
      relationshipRu: 'мама',
      attributes: null,
      lastCompliments: [],
      negativeExamples: [],
    });
    expect(prompt).toContain('нет данных — опирайся на имя и отношение');
  });

  it('lists the last 5 compliments and caps them', () => {
    const prompt = buildUserPrompt({
      personName: 'Анна',
      relationshipRu: 'жена',
      attributes,
      lastCompliments: ['a', 'b', 'c', 'd', 'e', 'f'],
      negativeExamples: [],
    });
    expect(prompt).toContain('1. a');
    expect(prompt).toContain('5. e');
    expect(prompt).not.toContain('6. f');
  });

  it('renders negative examples with reason instructions and caps at 10', () => {
    const prompt = buildUserPrompt({
      personName: 'Анна',
      relationshipRu: 'жена',
      attributes,
      lastCompliments: [],
      negativeExamples: [
        { text: 'Ты невероятно красивая.', reason: 'too_generic' },
        { text: 'Ты моя богиня.', reason: 'too_flirty', note: 'слишком фамильярно' },
        ...Array.from({ length: 12 }, (_, i) => ({ text: `bad ${i}`, reason: 'other' })),
      ],
    });
    expect(prompt).toContain('причина: too_generic');
    expect(prompt).toContain('Будь конкретнее');
    expect(prompt).toContain('Сделай комплимент более сдержанным');
    expect(prompt).toContain('слишком фамильярно');
    expect(prompt).not.toContain('bad 10');
  });

  it('system prompt keeps the hard constraints', () => {
    expect(SYSTEM_PROMPT).toContain('12–45 слов');
    expect(SYSTEM_PROMPT).toContain('вес, телосложение, точный возраст, расу');
    expect(SYSTEM_PROMPT).toContain('Не повторяй последние комплименты');
  });
});

describe('validateComplimentText', () => {
  const ok = 'Анна, твой тёплый взгляд и мягкая улыбка делают этот обычный вечер по-настоящему уютным и спокойным.';

  it('accepts a valid compliment', () => {
    const res = validateComplimentText(ok);
    expect(res.ok).toBe(true);
    expect(res.words).toBeGreaterThanOrEqual(12);
    expect(res.words).toBeLessThanOrEqual(45);
  });

  it('rejects a too-short text', () => {
    const res = validateComplimentText('Ты классная!');
    expect(res.ok).toBe(false);
    expect(res.problems).toContain('too_short');
  });

  it('rejects a too-long text', () => {
    const res = validateComplimentText(Array.from({ length: 50 }, () => 'слово').join(' '));
    expect(res.problems).toContain('too_long');
  });

  it('rejects weight/body words', () => {
    expect(validateComplimentText(`${ok} Ты такая худая.`).problems).toContain('forbidden_word');
    expect(validateComplimentText(`${ok} Какой у тебя вес.`).problems).toContain('forbidden_word');
  });

  it('rejects age stated as a number', () => {
    const res = validateComplimentText(`${ok} В свои 35 лет ты прекрасна.`);
    expect(res.problems).toContain('age_number');
  });

  it('rejects forbidden cliches', () => {
    expect(validateComplimentText(`${ok} Ты просто богиня.`).problems).toContain('forbidden_word');
  });
});

describe('postprocess', () => {
  it('trims and strips wrapping quotes', () => {
    expect(postprocess('  «Привет, мир»  ')).toBe('Привет, мир');
    expect(postprocess('"Текст"')).toBe('Текст');
    expect(postprocess('  обычный текст  ')).toBe('обычный текст');
  });
});
