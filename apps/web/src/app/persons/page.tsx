'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import { usePersonsStore } from '@/stores/persons';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { RELATIONSHIP_LABELS } from '@/lib/labels';

export default function PersonsPage() {
  const { items, loading, fetch } = usePersonsStore();

  useEffect(() => {
    void fetch();
  }, [fetch]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Профили</h1>
        <Link href="/persons/new">
          <Button>Добавить</Button>
        </Link>
      </div>

      {!loading && items.length === 0 ? (
        <Card className="text-center text-[var(--color-muted)]">
          Пока нет профилей. Добавьте человека, для которого пишем комплименты.
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2">
        {items.map((p) => (
          <Link key={p.id} href={`/persons/${p.id}`}>
            <Card className="flex items-center gap-4 transition hover:shadow-md">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={p.photoUrl}
                alt={p.name}
                className="h-14 w-14 rounded-full object-cover"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium">{p.name}</span>
                  {p.visionStatus === 'failed' ? <Badge>фото не проанализировано</Badge> : null}
                </div>
                <div className="text-sm text-[var(--color-muted)]">
                  {RELATIONSHIP_LABELS[p.relationship] ?? p.relationship} ·{' '}
                  {p.stats.total} комплиментов
                </div>
              </div>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
