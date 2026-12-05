'use client';
import { useEffect, useState } from 'react';
import { useChannelsStore } from '@/stores/channels';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { CHANNEL_LABELS } from '@/lib/labels';
import { ApiClientError } from '@/lib/api';

export default function ChannelsPage() {
  const { items, fetch, connectTg, disconnect, requestEmail, verifyEmail } = useChannelsStore();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [stage, setStage] = useState<'idle' | 'sent'>('idle');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void fetch();
  }, [fetch]);

  const tg = items.find((c) => c.channel === 'tg');
  const mail = items.find((c) => c.channel === 'email');
  const push = items.find((c) => c.channel === 'push');

  async function run(fn: () => Promise<unknown>, okMsg: string) {
    setError(null);
    setMessage(null);
    try {
      await fn();
      await fetch();
      setMessage(okMsg);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'Не удалось выполнить действие');
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="text-2xl font-semibold">Каналы доставки</h1>

      {message ? <p className="text-sm text-[var(--color-primary)]">{message}</p> : null}
      {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-medium">{CHANNEL_LABELS.tg}</span>
          {tg?.verified ? <Badge>подключён</Badge> : <Badge className="bg-stone-100">не подключён</Badge>}
        </div>
        {tg?.verified ? (
          <Button variant="secondary" onClick={() => void run(() => disconnect('tg'), 'Telegram отключён')}>
            Отключить
          </Button>
        ) : (
          <Button
            onClick={() =>
              void run(async () => {
                const { deepLink } = await connectTg();
                window.open(deepLink, '_blank');
              }, 'Откройте Telegram и нажмите Start в боте')
            }
          >
            Подключить Telegram
          </Button>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-medium">{CHANNEL_LABELS.email}</span>
          {mail?.verified ? <Badge>подключён</Badge> : <Badge className="bg-stone-100">не подключён</Badge>}
        </div>
        {mail?.verified ? (
          <>
            <p className="text-sm text-[var(--color-muted)]">
              {String((mail.config as { address?: string }).address ?? '')}
            </p>
            <Button variant="secondary" onClick={() => void run(() => disconnect('email'), 'Email отключён')}>
              Отключить
            </Button>
          </>
        ) : stage === 'idle' ? (
          <div className="space-y-2">
            <Input
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <Button
              disabled={!email}
              onClick={() =>
                void run(async () => {
                  await requestEmail(email);
                  setStage('sent');
                }, 'Код отправлен на email (в dev-режиме смотрите логи API)')
              }
            >
              Отправить код
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <Input
              placeholder="6-значный код"
              value={code}
              maxLength={6}
              onChange={(e) => setCode(e.target.value)}
            />
            <Button
              disabled={code.length !== 6}
              onClick={() =>
                void run(async () => {
                  await verifyEmail(email, code);
                  setStage('idle');
                  setCode('');
                }, 'Email подключён')
              }
            >
              Подтвердить
            </Button>
          </div>
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-medium">{CHANNEL_LABELS.push}</span>
          {push?.verified ? <Badge>подключён</Badge> : <Badge className="bg-stone-100">не подключён</Badge>}
        </div>
        <p className="text-sm text-[var(--color-muted)]">
          Push подключается автоматически в мобильном приложении после разрешения уведомлений.
        </p>
        {push?.verified ? (
          <Button variant="secondary" onClick={() => void run(() => disconnect('push'), 'Push отключён')}>
            Отключить
          </Button>
        ) : null}
      </Card>
    </div>
  );
}
