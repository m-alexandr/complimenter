'use client';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiClientError, type Compliment } from '@/lib/api';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/input';
import { REASON_LABELS, CHANNEL_LABELS } from '@/lib/labels';
import { formatDateTime } from '@/lib/utils';

const STATUS_LABELS: Record<string, string> = {
  generated: 'не отправлен',
  delivered: 'отправлен',
  partially_delivered: 'отправлен частично',
  failed: 'не доставлен',
};

export default function ComplimentPage() {
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<Compliment | null>(null);
  const [reason, setReason] = useState<string>('too_generic');
  const [note, setNote] = useState('');
  const [showReasons, setShowReasons] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sendNotice, setSendNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // GET also stamps read_at (FR-7.2).
    setItem(await api.get<Compliment>(`/compliments/${id}`));
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!item) return <p className="text-[var(--color-muted)]">Загрузка…</p>;

  async function vote(kind: 'positive' | 'negative' | null) {
    setBusy(true);
    try {
      const updated = await api.patch<Compliment>(`/compliments/${id}/feedback`, {
        feedback: kind,
        ...(kind === 'negative' ? { reason, note: note || undefined } : {}),
      });
      setItem(updated);
      if (kind !== 'negative') setShowReasons(false);
    } finally {
      setBusy(false);
    }
  }

  async function sendNow() {
    setBusy(true);
    setSendError(null);
    setSendNotice(null);
    try {
      const result = await api.post<{ channels: string[]; delivered: boolean }>(
        `/compliments/${id}/send`,
      );
      // The dispatcher settles status server-side; re-read instead of guessing.
      setItem(await api.get<Compliment>(`/compliments/${id}`));
      setSendNotice(
        result.delivered
          ? `Отправлено: ${result.channels.map((c) => CHANNEL_LABELS[c] ?? c).join(', ')}`
          : 'Отправка не удалась — проверьте каналы доставки',
      );
    } catch (e) {
      setSendError(e instanceof ApiClientError ? e.message : 'Не удалось отправить');
    } finally {
      setBusy(false);
    }
  }

  async function regenerate() {
    setBusy(true);
    try {
      const fresh = await api.post<Compliment>(`/compliments/${id}/regenerate`);
      window.location.href = `/compliments/${fresh.id}`;
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm text-[var(--color-muted)]">
          <span className="font-medium text-[var(--color-foreground)]">{item.personName}</span>
          <span>·</span>
          <span>{formatDateTime(item.generatedAt)}</span>
          <Badge>{STATUS_LABELS[item.status] ?? item.status}</Badge>
          {item.source === 'manual_request' ? <Badge>по запросу</Badge> : null}
        </div>
        <p className="text-lg leading-relaxed">{item.text}</p>
      </Card>

      <Card className="space-y-3">
        <div className="text-sm font-medium">Оцените комплимент</div>
        <div className="flex gap-2">
          <Button
            variant={item.feedback === 'positive' ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => void vote('positive')}
          >
            👍 Нравится
          </Button>
          <Button
            variant={item.feedback === 'negative' ? 'danger' : 'secondary'}
            disabled={busy}
            onClick={() => setShowReasons((v) => !v)}
          >
            👎 Не нравится
          </Button>
          {item.feedback ? (
            <Button variant="ghost" disabled={busy} onClick={() => void vote(null)}>
              Убрать оценку
            </Button>
          ) : null}
        </div>

        {showReasons || item.feedback === 'negative' ? (
          <div className="space-y-2 rounded-lg border p-3">
            <div className="text-sm font-medium">Что не так?</div>
            <div className="space-y-1">
              {Object.entries(REASON_LABELS).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="reason"
                    checked={(item.feedback === 'negative' ? item.feedbackReason : reason) === value}
                    onChange={() => setReason(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            <Textarea
              placeholder="Комментарий (необязательно)"
              maxLength={300}
              value={item.feedback === 'negative' ? (item.feedbackNote ?? note) : note}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button size="sm" disabled={busy} onClick={() => void vote('negative')}>
              Отправить 👎
            </Button>
            {item.feedback === 'negative' ? (
              <p className="text-xs text-[var(--color-muted)]">
                Учтено: следующие комплименты будут написаны иначе.
              </p>
            ) : null}
          </div>
        ) : null}
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => void regenerate()}>
          {busy ? 'Генерируем…' : 'Запросить другой вариант'}
        </Button>
        {item.status === 'generated' || item.status === 'failed' ? (
          <Button disabled={busy} onClick={() => void sendNow()}>
            {busy ? 'Отправляем…' : 'Отправить сейчас'}
          </Button>
        ) : null}
      </div>

      {sendNotice ? <p className="text-sm text-[var(--color-primary)]">{sendNotice}</p> : null}
      {sendError ? <p className="text-sm text-[var(--color-danger)]">{sendError}</p> : null}
    </div>
  );
}
