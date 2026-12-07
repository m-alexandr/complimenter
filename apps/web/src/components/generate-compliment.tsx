'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { api, ApiClientError, type Compliment } from '@/lib/api';
import { useChannelsStore } from '@/stores/channels';
import { useComplimentsStore } from '@/stores/compliments';
import { CHANNEL_LABELS } from '@/lib/labels';

const STATUS: Record<string, string> = {
  generated: 'не отправлен',
  delivered: 'отправлен',
  partially_delivered: 'отправлен частично',
  failed: 'не доставлен',
};

/**
 * "Generate a compliment" for one person.
 *
 * Two explicit actions, because they mean different things and used to be a
 * single silent default: preview keeps the text in the app for review, while
 * "send now" delivers it to every connected channel immediately.
 */
export function GenerateCompliment({ personId, personName }: { personId: string; personName: string }) {
  const { request } = useComplimentsStore();
  const { items: channels, fetch: fetchChannels } = useChannelsStore();
  const [preview, setPreview] = useState<Compliment | null>(null);
  const [busy, setBusy] = useState<'preview' | 'send' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void fetchChannels().catch(() => undefined);
  }, [fetchChannels]);

  const connected = channels.filter((c) => c.verified);
  const hasChannels = connected.length > 0;
  const channelNames = connected.map((c) => CHANNEL_LABELS[c.channel] ?? c.channel).join(', ');

  const run = async (kind: 'preview' | 'send') => {
    setError(null);
    setNotice(null);
    setBusy(kind);
    try {
      // `sendToChannels: false` generates only; the row stays in the inbox as a
      // preview so it can be read (and sent later) like any other compliment.
      const created = await request(personId, kind === 'send');
      setPreview(created);
      if (kind === 'send') {
        setNotice(
          created.status === 'delivered'
            ? `Отправлено: ${channelNames}`
            : `Отправка не удалась (${STATUS[created.status] ?? created.status})`,
        );
      }
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Не удалось сгенерировать комплимент');
    } finally {
      setBusy(null);
    }
  };

  const sendPreview = async (id: string) => {
    setError(null);
    setNotice(null);
    setBusy('send');
    try {
      const result = await api.post<{ channels: string[]; delivered: boolean }>(`/compliments/${id}/send`);
      // The dispatcher settles status/deliveredAt server-side; re-read the row.
      setPreview(await api.get<Compliment>(`/compliments/${id}`));
      setNotice(
        result.delivered
          ? `Отправлено: ${result.channels.map((c) => CHANNEL_LABELS[c] ?? c).join(', ')}`
          : 'Отправка не удалась — проверьте каналы',
      );
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Не удалось отправить');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-medium">Комплимент для {personName}</h2>
          <p className="text-xs text-[var(--color-muted)]">
            {hasChannels
              ? `Отправка пойдёт в: ${channelNames}`
              : 'Каналы доставки не подключены — можно только сгенерировать и посмотреть'}
          </p>
        </div>
        {!hasChannels ? (
          <Link href="/channels" className="text-xs text-[var(--color-primary)] hover:underline">
            Подключить канал
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy !== null} onClick={() => void run('preview')}>
          {busy === 'preview' ? 'Генерируем…' : 'Сгенерировать и показать'}
        </Button>
        <Button
          disabled={busy !== null || !hasChannels}
          title={hasChannels ? undefined : 'Сначала подключите канал доставки'}
          onClick={() => void run('send')}
        >
          {busy === 'send' ? 'Отправляем…' : 'Сгенерировать и отправить сейчас'}
        </Button>
      </div>

      {notice ? <p className="text-sm text-[var(--color-primary)]">{notice}</p> : null}
      {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

      {preview ? (
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-muted)]">
            <Badge>{STATUS[preview.status] ?? preview.status}</Badge>
            <span>по запросу</span>
          </div>
          <p className="leading-relaxed">{preview.text}</p>
          <div className="flex flex-wrap gap-2">
            <Link href={`/compliments/${preview.id}`}>
              <Button variant="ghost" size="sm">
                Открыть карточку
              </Button>
            </Link>
            {preview.status !== 'delivered' && preview.status !== 'partially_delivered' ? (
              <Button
                size="sm"
                disabled={busy !== null || !hasChannels}
                onClick={() => void sendPreview(preview.id)}
              >
                Отправить этот комплимент
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
}
