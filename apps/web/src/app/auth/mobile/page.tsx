'use client';
import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';

/**
 * §8.2 step 8-9: the native shell hands over a one-time code here. We exchange
 * it for a session cookie, scrub the code from the URL and land on the inbox.
 */
export default function MobileAuthPage() {
  const params = useSearchParams();
  const router = useRouter();
  const [status, setStatus] = useState<'working' | 'error'>('working');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const code = params.get('code');
    if (!code) {
      setStatus('error');
      setMessage('Код не передан');
      return;
    }

    void (async () => {
      try {
        const res = await fetch(`${BASE}/auth/mobile/exchange`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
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
