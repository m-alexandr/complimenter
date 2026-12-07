'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMeStore } from '@/stores/me';
import { useAuthStore } from '@/stores/auth';
import { useEffect } from 'react';
import { cn } from '@/lib/utils';
import { SESSION_EXPIRED_EVENT } from '@/lib/api';
import { LoginScreen, SessionError, SessionSplash } from '@/components/login-screen';

const NAV = [
  { href: '/', label: 'Инбокс' },
  { href: '/persons', label: 'Профили' },
  { href: '/channels', label: 'Каналы' },
  { href: '/settings', label: 'Настройки' },
];

/** Routes that render their own screen without a session. */
const PUBLIC_ROUTES = ['/auth/', '/unauthorized'];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { me, status, error, fetch } = useMeStore();

  const isPublicRoute = PUBLIC_ROUTES.some((p) => pathname?.startsWith(p));

  useEffect(() => {
    if (isPublicRoute) return;
    // The session cookie is HttpOnly, so the only trustworthy answer is `/api/me`.
    void fetch();
  }, [fetch, isPublicRoute]);

  // A late 401 from any store (session expired/revoked) sends the user back to
  // the login screen even mid-navigation.
  useEffect(() => {
    const onExpired = () => useMeStore.setState({ me: null, status: 'anonymous' });
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  if (isPublicRoute) return <>{children}</>;

  // Fail closed: nothing but the login screen renders until the API confirms a
  // session. `idle`/`loading` are the first render and a refetch respectively.
  if (status === 'idle' || status === 'loading') return <SessionSplash />;

  if (status === 'error') {
    return <SessionError message={error} onRetry={() => void fetch()} />;
  }

  if (status === 'anonymous' || !me) {
    return <LoginScreen next={pathname} />;
  }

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
      <footer className="flex items-center justify-between gap-3 border-t py-4 text-xs text-[var(--color-muted)]">
        <span>{displayName(me)}</span>
        <SignOutButton />
      </footer>
    </div>
  );
}

/** Telegram has no email, so fall back to @username and then to the provider name. */
function displayName(me: { name: string | null; email: string | null; tgUsername: string | null }) {
  if (me.name) return me.name;
  if (me.tgUsername) return `@${me.tgUsername}`;
  return me.email ?? 'Telegram';
}

function SignOutButton() {
  const logout = useAuthStore((s) => s.logout);
  return (
    <button className="hover:underline" onClick={() => void logout()}>
      Выйти
    </button>
  );
}
