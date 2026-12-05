import { describe, expect, it } from 'vitest';
import { VisionAttributesSchema } from './vision';

const full = {
  hair: { color: 'русый', length: 'до плеч', style: 'хвост' },
  eyes: { color: 'серые', expression: 'внимательное' },
  smile: { present: true, type: 'открытая', warmth: 'искренняя' },
  style: { vibe: 'casual', colors: ['синий', 'белый'] },
  accessories: ['очки', 'часы'],
  makeup: 'минимальный',
  special_features: ['веснушки'],
  mood: 'радостное',
  setting: { place: 'парк', season: 'лето', light: 'яркий солнечный' },
  age_group: 'adult',
};

const empty = {
  hair: null,
  eyes: null,
  smile: null,
  style: null,
  accessories: [],
  makeup: null,
  special_features: [],
  mood: null,
  setting: null,
  age_group: null,
};

describe('VisionAttributesSchema', () => {
  it('accepts a fully populated payload', () => {
    expect(VisionAttributesSchema.parse(full)).toEqual(full);
  });

  it('accepts an all-null payload', () => {
    expect(VisionAttributesSchema.parse(empty)).toEqual(empty);
  });

  it('accepts null fields inside nested objects', () => {
    const parsed = VisionAttributesSchema.parse({
      ...empty,
      hair: { color: null, length: null, style: null },
    });
    expect(parsed.hair?.color).toBeNull();
  });

  it('rejects an unknown hair length', () => {
    const res = VisionAttributesSchema.safeParse({
      ...empty,
      hair: { color: 'русый', length: 'до колен', style: null },
    });
    expect(res.success).toBe(false);
  });

  it('rejects an unknown makeup value', () => {
    expect(VisionAttributesSchema.safeParse({ ...empty, makeup: 'боевой' }).success).toBe(false);
  });

  it('rejects an unknown age_group', () => {
    expect(VisionAttributesSchema.safeParse({ ...empty, age_group: 'teen' }).success).toBe(false);
  });

  it('caps accessories at 6', () => {
    const res = VisionAttributesSchema.safeParse({
      ...empty,
      accessories: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    });
    expect(res.success).toBe(false);
  });

  it('caps style colors at 4', () => {
    const res = VisionAttributesSchema.safeParse({
      ...empty,
      style: { vibe: 'casual', colors: ['1', '2', '3', '4', '5'] },
    });
    expect(res.success).toBe(false);
  });

  it('caps special_features at 4', () => {
    const res = VisionAttributesSchema.safeParse({
      ...empty,
      special_features: ['1', '2', '3', '4', '5'],
    });
    expect(res.success).toBe(false);
  });

  it('rejects a wrong type for smile.present', () => {
    expect(
      VisionAttributesSchema.safeParse({ ...empty, smile: { present: 'yes', type: null, warmth: null } }).success,
    ).toBe(false);
  });
});
