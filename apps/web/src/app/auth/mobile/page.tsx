'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useMeStore } from '@/stores/me';

/**
 * §8.2 step 8-9: the native shell hands over a one-time code here. We exchange
 * it for a session cookie, scrub the code from the URL and land on the inbox.
 * This page is public (`proxy.ts`), so it keeps working for an anonymous shell.
 */
export default function MobileAuthPage() {
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<'working' | 'error'>('working');
  const [message, setMessage] = useState('');
  // Strict mode double-invokes effects; a code is single-use, so guard it.
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const code = params.get('code');
    if (!code) {
      setStatus('error');
      setMessage('Код не передан');
      return;
    }

    void (async () => {
      try {
        await api.post('/auth/mobile/exchange', { code });
        // The cookie is set; refresh the session before routing into the app so
        // the shell does not fall back to the login screen for a beat.
        await useMeStore.getState().fetch();
        window.history.replaceState(null, '', '/auth/mobile');
        router.replace('/');
      } catch {
        setStatus('error');
        setMessage('Код недействителен или истёк. Попробуйте войти снова.');
      }
    })();
  }, [params, router]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="text-center">
        {status === 'working' ? (
          <p className="text-[var(--color-muted)]">Входим…</p>
        ) : (
          <p className="text-[var(--color-danger)]">{message}</p>
        )}
      </div>
    </div>
  );
}
