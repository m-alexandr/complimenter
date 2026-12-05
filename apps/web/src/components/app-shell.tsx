'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMeStore } from '@/stores/me';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { ApiClientError } from '@/lib/api';

const NAV = [
  { href: '/', label: 'Инбокс' },
  { href: '/persons', label: 'Профили' },
  { href: '/channels', label: 'Каналы' },
  { href: '/settings', label: 'Настройки' },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { me, fetch } = useMeStore();

  useEffect(() => {
    fetch().catch(() => undefined);
  }, [fetch]);

  const isMobileAuth = pathname?.startsWith('/auth/');

  if (isMobileAuth) return <>{children}</>;

  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4">
      <header className="flex flex-col gap-3 border-b py-5 sm:flex-row sm:items-center sm:justify-between">
        <Link href="/" className="text-lg font-semibold tracking-tight">
          Комплименты
        </Link>
        <nav className="flex flex-wrap gap-1">
          {NAV.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'rounded-lg px-3 py-1.5 text-sm transition hover:bg-[var(--color-accent)]',
                pathname === item.href && 'bg-[var(--color-accent)] font-medium',
              )}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="flex-1 py-6">{children}</main>
      {me ? (
        <footer className="border-t py-4 text-xs text-[var(--color-muted)]">{me.email}</footer>
      ) : (
        <footer className="border-t py-4 text-xs text-[var(--color-muted)]">
          <LoginPrompt />
        </footer>
      )}
    </div>
  );
}

function LoginPrompt() {
  const [error, setError] = useLoginState();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span>Вы не авторизованы.</span>
      <button
        className="rounded-lg bg-[var(--color-primary)] px-3 py-1 text-[var(--color-primary-foreground)]"
        onClick={() => void login(setError)}
      >
        Войти через Google
      </button>
      {error ? <span className="text-[var(--color-danger)]">{error}</span> : null}
    </div>
  );
}

function useLoginState() {
  return useState<string | null>(null);
}

async function login(setError: (v: string | null) => void) {
  try {
    // No Google keys yet: the dev stub issues a session for a demo user so the
    // whole UI stays usable. Replace with a real OAuth redirect later.
    const { code } = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api'}/auth/mobile`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ idToken: 'dev:dev-user:dev@example.com' }),
      },
    ).then((r) => r.json() as Promise<{ code: string }>);

    const res = await fetch(
      `${process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api'}/auth/mobile/exchange`,
      {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code }),
      },
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    window.location.reload();
  } catch (e) {
    setError(e instanceof ApiClientError ? e.message : 'Не удалось войти');
  }
}
