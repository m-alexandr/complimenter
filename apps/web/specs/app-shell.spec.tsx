import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn<(url: string) => void>();
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace,
    push: vi.fn<(url: string) => void>(),
    refresh: vi.fn<() => void>(),
  }),
  usePathname: () => '/persons',
}));

const get = vi.fn<(path: string) => Promise<unknown>>();
vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('../src/lib/api')>('../src/lib/api');
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => get(...args) } };
});

import { AppShell } from '../src/components/app-shell';
import { useMeStore } from '../src/stores/me';

const me = {
  id: 'u1',
  email: null,
  name: 'Dev User',
  tgUsername: null,
  avatarUrl: null,
  timezone: 'Europe/Moscow',
  limits: {
    persons: { used: 0, max: 10 },
    activeSchedules: { used: 0, max: 5 },
    manualPerDay: 20,
    manualPerPersonPerHour: 3,
    regenerationsPerHour: 10,
  },
};

describe('AppShell auth gate', () => {
  beforeEach(() => {
    replace.mockReset();
    get.mockReset();
    // Only `/me` is exercised here; the login screen's providers call must never
    // resolve to the `/me` fixture.
    get.mockImplementation((path: string) => Promise.reject(new Error(`offline: ${path}`)));
    useMeStore.setState({ me: null, status: 'idle', error: null });
  });

  it('never renders children while the session is unknown', () => {
    get.mockReturnValue(new Promise(() => undefined));
    render(
      <AppShell>
        <p>секретный инбокс</p>
      </AppShell>,
    );
    expect(screen.queryByText('секретный инбокс')).toBeNull();
    expect(screen.getByText('Проверяем сессию…')).toBeTruthy();
  });

  it('renders the Telegram login screen for an anonymous visitor', async () => {
    const { ApiClientError } = await import('../src/lib/api');
    get.mockRejectedValue(new ApiClientError('unauthorized', 'Требуется авторизация', 401));

    render(
      <AppShell>
        <p>секретный инбокс</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText(/Вход — через Telegram/)).toBeTruthy());
    expect(screen.queryByText('секретный инбокс')).toBeNull();
  });

  it('fails closed when the session cannot be verified', async () => {
    const { ApiClientError } = await import('../src/lib/api');
    get.mockRejectedValue(new ApiClientError('internal_error', 'Сервер упал', 500));

    render(
      <AppShell>
        <p>секретный инбокс</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText('Сервер недоступен')).toBeTruthy());
    expect(screen.queryByText('секретный инбокс')).toBeNull();
  });

  it('renders the app once the session is confirmed', async () => {
    get.mockImplementation((path: string) =>
      path === '/me' ? Promise.resolve(me) : Promise.reject(new Error('offline')),
    );

    render(
      <AppShell>
        <p>секретный инбокс</p>
      </AppShell>,
    );

    await waitFor(() => expect(screen.getByText('секретный инбокс')).toBeTruthy());
    expect(screen.getByText('Dev User')).toBeTruthy();
  });

  it('drops back to the login screen when a later request returns 401', async () => {
    get.mockImplementation((path: string) =>
      path === '/me' ? Promise.resolve(me) : Promise.reject(new Error('offline')),
    );
    render(
      <AppShell>
        <p>секретный инбокс</p>
      </AppShell>,
    );
    await waitFor(() => expect(screen.getByText('секретный инбокс')).toBeTruthy());

    const { SESSION_EXPIRED_EVENT } = await import('../src/lib/api');
    const { act } = await import('@testing-library/react');
    act(() => {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    });

    await waitFor(() => expect(screen.queryByText('секретный инбокс')).toBeNull());
    expect(screen.getByText(/Приложение доступно только после авторизации/)).toBeTruthy();
  });
});
