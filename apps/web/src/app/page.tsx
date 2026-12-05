'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { useComplimentsStore } from '@/stores/compliments';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDateTime, plural } from '@/lib/utils';

export default function InboxPage() {
  const { items, cursor, loading, fetch } = useComplimentsStore();

  useEffect(() => {
    void fetch({ reset: true });
  }, [fetch]);

  const unread = items.filter((c) => !c.readAt).length;

  return (
    <div className="space-y-5">
      <div className="flex items-baseline justify-between gap-3">
        <h1 className="text-2xl font-semibold">Инбокс</h1>
        {unread > 0 ? <Badge>{unread} новых</Badge> : null}
      </div>

      {!loading && items.length === 0 ? (
        <Card className="text-center">
          <p className="mb-4 text-[var(--color-muted)]">
            Пока пусто. Создайте профиль и расписание — комплименты появятся здесь.
          </p>
          <Link href="/persons/new">
            <Button>Добавить профиль</Button>
          </Link>
        </Card>
      ) : null}

      <div className="space-y-3">
        {items.map((c) => (
          <Link key={c.id} href={`/compliments/${c.id}`} className="block">
            <Card className="transition hover:shadow-md">
              <div className="mb-2 flex items-center gap-2 text-sm text-[var(--color-muted)]">
                <span className="font-medium text-[var(--color-foreground)]">{c.personName}</span>
                <span>·</span>
                <span>{formatDateTime(c.generatedAt)}</span>
                {!c.readAt ? <Badge>новое</Badge> : null}
                {c.feedback === 'positive' ? <span>👍</span> : null}
                {c.feedback === 'negative' ? <span>👎</span> : null}
              </div>
              <p className="leading-relaxed">{c.text}</p>
            </Card>
          </Link>
        ))}
      </div>

      {cursor ? (
        <div className="text-center">
          <Button variant="secondary" disabled={loading} onClick={() => void fetch()}>
            {loading ? 'Загрузка…' : 'Показать ещё'}
          </Button>
        </div>
      ) : null}

      {items.length > 0 ? (
        <p className="text-center text-xs text-[var(--color-muted)]">
          Всего показано {items.length} {plural(items.length, 'комплимент', 'комплимента', 'комплиментов')}
        </p>
      ) : null}
    </div>
  );
}
