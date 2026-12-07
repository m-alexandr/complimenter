'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { api, ApiClientError } from '@/lib/api';
import { useAuthStore } from '@/stores/auth';
import { useMeStore } from '@/stores/me';
import { TelegramLoginWidget, type TelegramUser } from '@/components/telegram-login';

type Mode = 'widget' | 'code';

interface CodeState {
  code: string;
  deepLink: string;
  expiresInSeconds: number;
}

const POLL_MS = 2000;

/**
 * The only screen reachable without a session.
 *
 * Two ways in, because Telegram only signs a login on a domain registered in
 * BotFather over HTTPS:
 *  - the official Login Widget, which verifies a signed payload;
 *  - a short code sent to the bot as `/start <code>`, which is the only option
 *    on localhost (and works anywhere without a public domain).
 * Whichever is used, the result is the same HttpOnly session cookie.
 */
export function LoginScreen({ next }: { next?: string }) {
  const router = useRouter();
  const { providers, providersError, loadProviders, loginTelegram, devLogin } = useAuthStore();
  const [mode, setMode] = useState<Mode>('widget');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  // The widget needs a BotFather domain, so prefer the code flow where it cannot work.
  useEffect(() => {
    if (providers) setMode(providers.deepLink && isLocalhost() ? 'code' : 'widget');
  }, [providers]);

  // The next route is attacker-controlled, so only in-app paths are honoured.
  const target = next && next.startsWith('/') && !next.startsWith('//') ? next : '/';

  // A visitor may still hold a valid session (direct visit to /unauthorized).
  const status = useMeStore((s) => s.status);
  useEffect(() => {
    if (status === 'idle') void useMeStore.getState().fetch();
  }, [status]);
  useEffect(() => {
    if (status === 'authenticated') router.replace(target);
  }, [status, router, target]);

  const done = () => router.replace(target);
  const run = (fn: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    fn()
      .then(done)
      .catch((e) => {
        setBusy(false);
        setError(e instanceof ApiClientError ? e.message : 'Не удалось войти');
      });
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <div className="text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Комплименты</h1>
          <p className="mt-2 text-sm text-[var(--color-muted)]">
            Тёплые комплименты близким людям по расписанию. Вход — через Telegram.
          </p>
        </div>

        {providers?.deepLink ? (
          <div className="mt-5 flex justify-center gap-1 rounded-lg bg-[var(--color-background)] p-1 text-sm">
            <Tab active={mode === 'widget'} disabled={isLocalhost()} onClick={() => setMode('widget')}>
              Виджет Telegram
            </Tab>
            <Tab active={mode === 'code'} onClick={() => setMode('code')}>
              Вход по коду
            </Tab>
          </div>
        ) : null}

        <div className="mt-6 flex flex-col items-center gap-3">
          {providersError ? (
            <div className="space-y-2 text-center text-sm text-[var(--color-muted)]">
              <p>Не удалось связаться с сервером авторизации.</p>
              <Button variant="secondary" size="sm" onClick={() => void loadProviders(true)}>
                Повторить
              </Button>
            </div>
          ) : !providers ? (
            <p className="text-sm text-[var(--color-muted)]">Загружаем вход через Telegram…</p>
          ) : mode === 'widget' ? (
            <>
              <TelegramLoginWidget
                botUsername={providers.telegram.botUsername}
                onAuth={(user: TelegramUser) => run(() => loginTelegram(user))}
              />
              {isLocalhost() ? (
                <p className="text-center text-xs text-[var(--color-muted)]">
                  Виджет работает только на домене, привязанном к боту в BotFather. На
                  localhost используйте вход по коду.
                </p>
              ) : null}
            </>
          ) : (
            <CodeLogin botUsername={providers.telegram.botUsername} onDone={done} />
          )}

          {busy ? <p className="text-sm text-[var(--color-muted)]">Входим…</p> : null}
          {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}
        </div>

        {providers?.devLogin ? (
          <div className="mt-6 border-t pt-4 text-center">
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => run(() => devLogin())}
              title="Только для локальной разработки: сессия без Telegram"
            >
              Войти как dev-пользователь
            </Button>
          </div>
        ) : null}

        <p className="mt-4 text-center text-xs text-[var(--color-muted)]">
          Приложение доступно только после авторизации через Telegram.
        </p>
      </Card>
    </div>
  );
}

/**
 * Code login: request a code, show the deep link, then poll until the bot
 * confirms it. Polling stops on unmount, on success or once the code expires.
 */
function CodeLogin({ botUsername, onDone }: { botUsername: string; onDone: () => void }) {
  const [state, setState] = useState<CodeState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'waiting' | 'confirmed'>('idle');
  const [copied, setCopied] = useState(false);
  // A poll that outlives the component would keep issuing requests forever.
  const alive = useRef(true);

  const start = () => {
    setError(null);
    setStatus('waiting');
    api
      .post<CodeState>('/auth/deeplink')
      .then((s) => setState(s))
      .catch((e) => {
        setStatus('idle');
        setError(e instanceof ApiClientError ? e.message : 'Не удалось получить код');
      });
  };

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!state || status !== 'waiting') return;
    const deadline = Date.now() + state.expiresInSeconds * 1000;
    let timer: ReturnType<typeof setTimeout>;

    const tick = async () => {
      if (!alive.current) return;
      if (Date.now() > deadline) {
        setStatus('idle');
        setError('Код истёк. Получите новый.');
        return;
      }
      try {
        const res = await api.get<{ status: string }>(
          `/auth/deeplink/status?code=${encodeURIComponent(state.code)}`,
        );
        if (!alive.current) return;
        if (res.status === 'confirmed') {
          // The API set the session cookie on this very response.
          await useMeStore.getState().fetch();
          setStatus('confirmed');
          onDone();
          return;
        }
        if (res.status === 'expired' || res.status === 'unknown') {
          setStatus('idle');
          setError('Код истёк. Получите новый.');
          return;
        }
      } catch {
        // A dropped poll is not fatal: the next tick retries.
      }
      if (alive.current) timer = setTimeout(tick, POLL_MS);
    };

    timer = setTimeout(tick, POLL_MS);
    return () => clearTimeout(timer);
  }, [state, status, onDone]);

  if (!state) {
    return (
      <div className="w-full space-y-3 text-center">
        <p className="text-sm text-[var(--color-muted)]">
          Получите код и отправьте его боту <b>@{botUsername}</b> в Telegram — вход
          подтвердится автоматически.
        </p>
        <Button onClick={start}>Получить код входа</Button>
        {error ? <p className="text-sm text-[var(--color-danger)]">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="w-full space-y-4 text-center">
      <p className="text-sm text-[var(--color-muted)]">
        Отправьте боту <b>@{botUsername}</b> команду:
      </p>
      <code className="block rounded-lg bg-[var(--color-background)] px-4 py-3 font-mono text-lg tracking-wider">
        /start {state.code}
      </code>

      <div className="flex flex-wrap justify-center gap-2">
        <a href={state.deepLink} target="_blank" rel="noreferrer">
          <Button size="sm">Открыть Telegram</Button>
        </a>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void navigator.clipboard
              ?.writeText(`/start ${state.code}`)
              .then(() => setCopied(true))
              .catch(() => undefined);
          }}
        >
          {copied ? 'Скопировано' : 'Скопировать код'}
        </Button>
      </div>

      <p className="text-xs text-[var(--color-muted)]">
        {status === 'confirmed' ? 'Готово, входим…' : 'Ждём подтверждения в Telegram…'}
      </p>
      <p className="text-xs text-[var(--color-muted)]">
        Код действует {Math.round(state.expiresInSeconds / 60)} мин.
      </p>
    </div>
  );
}

function Tab({
  active, disabled, onClick, children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={
        'flex-1 rounded-md px-3 py-1.5 transition disabled:opacity-40 ' +
        (active
          ? 'bg-[var(--color-card)] font-medium shadow-sm'
          : 'text-[var(--color-muted)] hover:text-[var(--color-foreground)]')
      }
    >
      {children}
    </button>
  );
}

/** The Login Widget only works on a BotFather-registered domain, never localhost. */
function isLocalhost(): boolean {
  if (typeof window === 'undefined') return false;
  const { hostname } = window.location;
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
}

/** Shown while the very first `/api/me` call is in flight — never the app itself. */
export function SessionSplash() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <p className="text-sm text-[var(--color-muted)]">Проверяем сессию…</p>
    </div>
  );
}

/** The API is unreachable, so the session cannot be proven; fail closed. */
export function SessionError({ message, onRetry }: { message: string | null; onRetry: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-md text-center">
        <h1 className="text-lg font-semibold">Сервер недоступен</h1>
        <p className="mt-2 mb-4 text-sm text-[var(--color-muted)]">
          {message ?? 'Не удалось проверить сессию.'}
        </p>
        <Button variant="secondary" onClick={onRetry}>
          Повторить
        </Button>
      </Card>
    </div>
  );
}
