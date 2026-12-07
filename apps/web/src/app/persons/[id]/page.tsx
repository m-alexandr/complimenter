'use client';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, type Person, type Schedule } from '@/lib/api';
import { usePersonsStore } from '@/stores/persons';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RELATIONSHIP_LABELS } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';
import { GenerateCompliment } from '@/components/generate-compliment';

export default function PersonPage() {
  const { id } = useParams<{ id: string }>();
  const { reanalyze, remove } = usePersonsStore();
  const [person, setPerson] = useState<Person | null>(null);
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [p, all] = await Promise.all([
      api.get<Person>(`/persons/${id}`),
      api.get<Schedule[]>('/schedules'),
    ]);
    setPerson(p);
    setSchedules(all.filter((s) => s.personId === id));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!person) return <p className="text-[var(--color-muted)]">Загрузка…</p>;

  const negativeShare = person.stats.total
    ? Math.round((person.stats.negative / person.stats.total) * 100)
    : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start gap-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={person.photoUrl} alt={person.name} className="h-24 w-24 rounded-xl object-cover" />
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold">{person.name}</h1>
          <p className="text-sm text-[var(--color-muted)]">
            {RELATIONSHIP_LABELS[person.relationship] ?? person.relationship}
          </p>
        </div>
        <Link href={`/persons/${id}/schedule`}>
          <Button>Новое расписание</Button>
        </Link>
      </div>

      {person.visionStatus === 'failed' ? (
        <Card className="flex flex-wrap items-center gap-3 border-[var(--color-danger)]">
          <div className="flex-1">
            <div className="font-medium">Фото не проанализировано</div>
            <p className="text-sm text-[var(--color-muted)]">
              Комплименты будут писаться без деталей внешности. {person.visionError}
            </p>
          </div>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await reanalyze(id);
              await load();
              setBusy(false);
            }}
          >
            {busy ? 'Анализируем…' : 'Повторить анализ'}
          </Button>
        </Card>
      ) : null}

      <GenerateCompliment personId={id} personName={person.name} />

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'Всего', value: person.stats.total },
          { label: '👍', value: person.stats.positive },
          { label: '👎', value: person.stats.negative },
          { label: 'Негатив', value: `${negativeShare}%` },
        ].map((s) => (
          <Card key={s.label} className="text-center">
            <div className="text-2xl font-semibold">{s.value}</div>
            <div className="text-xs text-[var(--color-muted)]">{s.label}</div>
          </Card>
        ))}
      </div>

      {person.visionAttributes ? (
        <Card>
          <h2 className="mb-3 font-medium">Атрибуты из фото</h2>
          <dl className="grid gap-2 text-sm sm:grid-cols-2">
            {Object.entries(person.visionAttributes)
              .filter(([, v]) => v !== null && !(Array.isArray(v) && v.length === 0))
              .map(([k, v]) => (
                <div key={k} className="flex gap-2">
                  <dt className="text-[var(--color-muted)]">{k}:</dt>
                  <dd>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</dd>
                </div>
              ))}
          </dl>
        </Card>
      ) : null}

      <div>
        <h2 className="mb-3 font-medium">Расписания</h2>
        {schedules.length === 0 ? (
          <Card className="text-sm text-[var(--color-muted)]">Расписаний пока нет.</Card>
        ) : (
          <div className="space-y-2">
            {schedules.map((s) => (
              <Card key={s.id} className="flex flex-wrap items-center gap-3">
                <code className="rounded bg-[var(--color-accent)] px-2 py-0.5 text-xs">{s.cron}</code>
                <span className="text-sm text-[var(--color-muted)]">{s.channels.join(', ')}</span>
                <Badge>{s.isActive ? 'активно' : 'на паузе'}</Badge>
                <span className="ml-auto text-xs text-[var(--color-muted)]">
                  {s.nextRunAt ? `следующий: ${formatDateTime(s.nextRunAt)}` : '—'}
                </span>
              </Card>
            ))}
          </div>
        )}
      </div>

      <hr />
      <Button
        variant="danger"
        onClick={async () => {
          if (!confirm('Удалить профиль и все его комплименты?')) return;
          await remove(id);
          window.location.href = '/persons';
        }}
      >
        Удалить профиль
      </Button>
    </div>
  );
}
