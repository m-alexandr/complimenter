import { z } from 'zod';

export const HairSchema = z.object({
  color: z.string().nullable(),
  length: z.enum(['очень короткие', 'короткие', 'до плеч', 'до лопаток', 'длинные']).nullable(),
  style: z.string().nullable(),
});

export const VisionAttributesSchema = z.object({
  hair: HairSchema.nullable(),
  eyes: z.object({ color: z.string().nullable(), expression: z.string().nullable() }).nullable(),
  smile: z.object({
    present: z.boolean(),
    type: z.enum(['открытая', 'закрытая', 'лёгкая полуулыбка']).nullable(),
    warmth: z.enum(['искренняя', 'сдержанная', 'игривая']).nullable(),
  }).nullable(),
  style: z.object({ vibe: z.string().nullable(), colors: z.array(z.string()).max(4) }).nullable(),
  accessories: z.array(z.string()).max(6),
  makeup: z.enum(['естественный', 'яркий', 'минимальный', 'отсутствует']).nullable(),
  special_features: z.array(z.string()).max(4),
  mood: z.string().nullable(),
  setting: z.object({
    place: z.string().nullable(),
    season: z.enum(['зима', 'весна', 'лето', 'осень']).nullable(),
    light: z.enum(['мягкий дневной', 'яркий солнечный', 'искусственный', 'вечерний']).nullable(),
  }).nullable(),
  age_group: z.enum(['young_adult', 'adult', 'mature']).nullable(),
});

export type VisionAttributes = z.infer<typeof VisionAttributesSchema>;
