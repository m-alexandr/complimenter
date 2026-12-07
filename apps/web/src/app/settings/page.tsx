'use client';
import { useEffect, useState } from 'react';
import { useMeStore } from '@/stores/me';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';

const COMMON_TIMEZONES = [
  'Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Asia/Yekaterinburg',
  'Asia/Omsk', 'Asia/Krasnoyarsk', 'Asia/Novosibirsk', 'Asia/Irkutsk',
  'Asia/Yakutsk', 'Asia/Vladivostok', 'Asia/Magadan', 'Asia/Kamchatka',
  'Europe/Berlin', 'Europe/London', 'Europe/Paris', 'Asia/Almaty',
  'Asia/Tbilisi', 'Asia/Yerevan', 'Asia/Dubai', 'Asia/Tokyo', 'America/New_York',
];

export default function SettingsPage() {
  const { me, fetch, setTimezone, deleteAccount } = useMeStore();
  const [tz, setTz] = useState(me?.timezone ?? 'Europe/Moscow');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    void fetch();
  }, [fetch]);

  useEffect(() => {
    if (me?.timezone) setTz(me.timezone);
  }, [me?.timezone]);

  const zones = Array.from(new Set([...(me ? [me.timezone] : []), ...COMMON_TIMEZONES]));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Настройки</h1>

      {me ? (
        <Card className="space-y-3">
          <div className="text-sm">
            <div className="font-medium">
              {me.name ?? (me.tgUsername ? `@${me.tgUsername}` : 'Аккаунт')}
            </div>
            <div className="text-[var(--color-muted)]">
              {me.email ?? (me.tgUsername ? `Telegram: @${me.tgUsername}` : 'Вы вошли через Telegram')}
            </div>
          </div>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            <div>Профили: {me.limits.persons.used} / {me.limits.persons.max}</div>
            <div>Активные расписания: {me.limits.activeSchedules.used} / {me.limits.activeSchedules.max}</div>
            <div>Ручных запросов в сутки: {me.limits.manualPerDay}</div>
            <div>Регенераций в час: {me.limits.regenerationsPerHour}</div>
          </div>
        </Card>
      ) : null}

      <Card className="space-y-3">
        <label className="block text-sm font-medium" htmlFor="tz">Часовой пояс</label>
        <Select id="tz" value={tz} onChange={(e) => { setTz(e.target.value); setSaved(false); }}>
          {zones.map((z) => (
            <option key={z} value={z}>{z}</option>
          ))}
        </Select>
        <p className="text-xs text-[var(--color-muted)]">
          В этом поясе интерпретируются расписания. При изменении время запусков пересчитывается.
        </p>
        <Button
          disabled={tz === me?.timezone}
          onClick={async () => {
            await setTimezone(tz);
            setSaved(true);
          }}
        >
          {saved ? 'Сохранено' : 'Сохранить'}
        </Button>
      </Card>

      <Card className="space-y-3 border-[var(--color-danger)]">
        <div className="font-medium">Удаление аккаунта</div>
        <p className="text-sm text-[var(--color-muted)]">
          Будут удалены все профили, комплименты, фото и подключения каналов. Действие необратимо.
        </p>
        <Button
          variant="danger"
          onClick={async () => {
            if (!confirm('Удалить аккаунт и все данные безвозвратно?')) return;
            await deleteAccount();
            window.location.href = '/';
          }}
        >
          Удалить аккаунт
        </Button>
      </Card>
    </div>
  );
}
