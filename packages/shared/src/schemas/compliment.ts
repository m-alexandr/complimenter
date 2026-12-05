import { z } from 'zod';

export const FEEDBACK_REASONS = ['too_generic', 'inappropriate', 'too_flirty', 'inaccurate', 'other'] as const;
export const FeedbackReasonSchema = z.enum(FEEDBACK_REASONS);

export const FeedbackSchema = z.object({
  feedback: z.enum(['positive', 'negative']).nullable(),
  reason: FeedbackReasonSchema.optional(),
  note: z.string().max(300).optional(),
}).refine((v) => v.feedback !== 'negative' || !!v.reason, {
  message: 'reason is required for negative feedback', path: ['reason'],
});

export const RequestComplimentSchema = z.object({
  personId: z.string().uuid(),
  sendToChannels: z.boolean().optional().default(false),
});

export const REASON_INSTRUCTION_RU: Record<string, string> = {
  too_generic: 'Будь конкретнее, используй детали из атрибутов',
  inappropriate: 'Смени тон, избегай этой темы',
  too_flirty: 'Сделай комплимент более сдержанным и дружеским',
  inaccurate: 'Не упоминай атрибуты, которых не видно на фото',
  other: 'Учти комментарий пользователя',
};
