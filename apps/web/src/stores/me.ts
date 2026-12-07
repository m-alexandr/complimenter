'use client';
import { create } from 'zustand';
import { api, ApiClientError, type Me } from '@/lib/api';

/**
 * Session state as the UI sees it.
 * - `idle` / `loading` — we don't know yet, keep the app closed.
 * - `authenticated` — `/api/me` answered, render the app.
 * - `anonymous` — the API said 401, the Telegram session is missing or expired.
 * - `error` — the API is unreachable; we must not guess, so keep the app closed.
 */
export type SessionStatus = 'idle' | 'loading' | 'authenticated' | 'anonymous' | 'error';

interface MeState {
  me: Me | null;
  status: SessionStatus;
  error: string | null;
  fetch(): Promise<void>;
  setTimezone(timezone: string): Promise<void>;
  deleteAccount(): Promise<void>;
}

export const useMeStore = create<MeState>((set, get) => ({
  me: null,
  status: 'idle',
  error: null,
  async fetch() {
    // A refetch while signed in (settings screen, focus, …) must not flash the
    // login splash, so the loading state only applies to the first check.
    set({
      status: get().status === 'authenticated' ? 'authenticated' : 'loading',
      error: null,
    });
    try {
      set({ me: await api.get<Me>('/me'), status: 'authenticated' });
    } catch (e) {
      if (e instanceof ApiClientError && e.status === 401) {
        set({ me: null, status: 'anonymous' });
        return;
      }
      set({
        me: null,
        status: 'error',
        error: e instanceof Error ? e.message : 'Ошибка сети',
      });
    }
  },
  async setTimezone(timezone) {
    set({ me: await api.patch<Me>('/me', { timezone }) });
  },
  async deleteAccount() {
    await api.del('/me');
    set({ me: null, status: 'anonymous' });
  },
}));
