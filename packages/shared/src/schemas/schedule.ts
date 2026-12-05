import { z } from 'zod';

export const CreateScheduleSchema = z.object({
  personId: z.string().uuid(),
  cron: z.string().min(1),
  channels: z.array(z.enum(['tg', 'email', 'push'])).min(1),
});

export const UpdateScheduleSchema = z.object({
  cron: z.string().min(1).optional(),
  channels: z.array(z.enum(['tg', 'email', 'push'])).min(1).optional(),
  isActive: z.boolean().optional(),
});
