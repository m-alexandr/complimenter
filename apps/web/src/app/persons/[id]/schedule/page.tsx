'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, type Channel } from '@/lib/api';
import { useSchedulesStore } from '@/stores/schedules';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CHANNEL_LABELS, CRON_PRESETS } from '@/lib/labels';
import { ApiClientError } from '@/lib/api';

export default function ScheduleEditorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { create } = useSchedulesStore();

  const [preset, setPreset] = useState<string>('daily_09');
  const [cron, setCron] = useState('0 9 * * *');
  const [channels, setChannels] = useState<string[]>([]);
  const [connected, setConnected] = useState<Channel[]>([]);
  const [preview, setPreview] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.get<Channel[]>('/channels').then((all) => {
      setConnected(all.filter((c) => c.verified));
    });
  }, []);

  const effectiveCron = preset === 'custom' ? cron : (CRON_PRESETS.find((p) => p.key === preset)?.cron ?? cron);

  useEffect(() => {
    if (!effectiveCron) return;
    const t = setTimeout(() => {
      api
        .get<{ nextRuns: string[] }>(`/schedules/preview?cron=${encodeURIComponent(effectiveCron)}`)
        .then((r) => setPreview(r.nextRuns))
        .catch(() => setPreview([]));
    }, 250);
    return () => clearTimeout(t);
  }, [effectiveCron]);

  function toggleChannel(key: string) {
    setChannels((prev) => (prev.includes(key) ? prev.filter((c) => c !== key) : [...prev, key]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!channels.length) {
      setError('Выберите хотя бы один подключённый канал.');
      return;
    }
    setBusy(true);
    try {
      await create({ personId: id, cron: effectiveCron, channels });
      router.push(`/persons/${id}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        const reason = err.details?.reason;
        setError(reason === 'min_interval_6h' ? 'Минимальный интервал — 6 часов.' : err.message);
      } else {
        setError('Не удалось создать расписание');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <h1 className="text-2xl font-semibold">Новое расписание</h1>

      <Card>
        <form className="space-y-5" onSubmit={submit}>
          <div>
            <span className="mb-2 block text-sm font-medium">Когда</span>
            <div className="space-y-2">
              {CRON_PRESETS.map((p) => (
                <label key={p.key} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="preset"
                    checked={preset === p.key}
                    onChange={() => setPreset(p.key)}
                  />
                  {p.label}
                </label>
              ))}
            </div>
            {preset === 'custom' ? (
              <Input
                className="mt-2 font-mono"
                value={cron}
                onChange={(e) => setCron(e.target.value)}
                placeholder="0 9 * * *"
              />
            ) : null}
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Cron: {effectiveCron} — минимум 6 часов между срабатываниями.
            </p>
          </div>

          <div>
            <span className="mb-2 block text-sm font-medium">Каналы доставки</span>
            {connected.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">
                Нет подключённых каналов. Сначала подключите канал в разделе «Каналы».
              </p>
            ) : (
              <div className="space-y-2">
                {connected.map((c) => (
                  <label key={c.channel} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={channels.includes(c.channel)}
                      onChange={() => toggleChannel(c.channel)}
                    />
                    {CHANNEL_LABELS[c.channel] ?? c.channel}
                  </label>
                ))}
              </div>
            )}
          </div>

          {preview.length > 0 ? (
            <div>
              <span className="mb-1 block text-sm font-medium">Ближайшие запуски</span>
              <ul className="space-y-0.5 text-xs text-[var(--color-muted)]">
                {preview.map((r) => (
                  <li key={r}>{new Date(r).toLocaleString('ru-RU')}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

          <Button type="submit" disabled={busy || connected.length === 0} className="w-full">
            {busy ? 'Создаём…' : 'Создать расписание'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
