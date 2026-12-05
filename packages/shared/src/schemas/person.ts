import { z } from 'zod';

export const RELATIONSHIPS = ['wife', 'husband', 'mother', 'father', 'partner', 'friend', 'other'] as const;
export const RelationshipSchema = z.enum(RELATIONSHIPS);
export type Relationship = z.infer<typeof RelationshipSchema>;

export const VISION_STATUSES = ['pending', 'done', 'failed', 'skipped'] as const;

export const CreatePersonSchema = z.object({
  name: z.string().trim().min(1).max(50),
  relationship: RelationshipSchema,
});

export const UpdatePersonSchema = z.object({
  name: z.string().trim().min(1).max(50).optional(),
  relationship: RelationshipSchema.optional(),
});

export const PersonStatsSchema = z.object({
  total: z.number(), positive: z.number(), negative: z.number(),
});
