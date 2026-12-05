export const LIMITS = {
  persons: 30,
  activeSchedules: 7,
  manualPerDay: 20,
  manualPerPersonPerHour: 5,
  regenerationsPerHour: 3,
  minCronGapHours: 6,
  photoMaxBytes: 10 * 1024 * 1024,
  photoMinSide: 256,
  feedbackNoteMax: 300,
  lastComplimentsInPrompt: 5,
  negativeExamplesInPrompt: 10,
} as const;

export const SESSION_TTL_DAYS = 30;
export const SESSION_REFRESH_DAYS = 15;
export const MOBILE_CODE_TTL_SECONDS = 60;
export const TG_CODE_TTL_MINUTES = 10;
export const EMAIL_CODE_TTL_MINUTES = 15;
export const PRESIGNED_GET_TTL_SECONDS = 15 * 60;

export const RELATIONSHIP_RU: Record<string, string> = {
  wife: 'жена', husband: 'муж', mother: 'мама', father: 'папа',
  partner: 'второй половинка', friend: 'подруга/друг', other: 'близкий человек',
};

export const CRON_PRESETS = [
  { key: 'daily_09', label: 'Каждый день в 09:00', cron: '0 9 * * *' },
  { key: 'daily_21', label: 'Каждый день в 21:00', cron: '0 21 * * *' },
  { key: 'weekdays_0830', label: 'По будням в 08:30', cron: '30 8 * * 1-5' },
  { key: 'weekly_mon_10', label: 'Раз в неделю (пн 10:00)', cron: '0 10 * * 1' },
  { key: 'custom', label: 'Кастомно', cron: null },
] as const;
