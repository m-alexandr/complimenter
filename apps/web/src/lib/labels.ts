export type Relationship = 'wife' |
    'husband' |
    'mother' |
    'father' |
    'partner' |
    'friend' |
    'other'


export const RELATIONSHIP_LABELS: Record<string, string> = {
  wife: 'Жена',
  husband: 'Муж',
  mother: 'Мама',
  father: 'Папа',
  partner: 'Партнёр',
  friend: 'Друг / подруга',
  other: 'Другой',
};

export const REASON_LABELS: Record<string, string> = {
  too_generic: 'Слишком общее',
  inappropriate: 'Неуместно',
  too_flirty: 'Слишком флиртующее',
  inaccurate: 'Неточная деталь',
  other: 'Другое',
};

export const CHANNEL_LABELS: Record<string, string> = {
  tg: 'Telegram',
  email: 'Email',
  push: 'Push-уведомления',
};

export const CRON_PRESETS = [
  { key: 'daily_09', label: 'Каждый день в 09:00', cron: '0 9 * * *' },
  { key: 'daily_21', label: 'Каждый день в 21:00', cron: '0 21 * * *' },
  { key: 'weekdays_0830', label: 'По будням в 08:30', cron: '30 8 * * 1-5' },
  { key: 'weekly_mon_10', label: 'Раз в неделю (пн 10:00)', cron: '0 10 * * 1' },
  { key: 'custom', label: 'Кастомно', cron: null },
] as const;
