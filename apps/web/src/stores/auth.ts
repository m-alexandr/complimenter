'use client';
import { create } from 'zustand';
import { api } from '@/lib/api';
import { useMeStore } from '@/stores/me';
import type { TelegramUser } from '@/components/telegram-login';

interface AuthProviders {
  telegram: { botUsername: string };
  /** True only when the API runs without TG_BOT_TOKEN (local dev, no bot domain). */
  devLogin: boolean;
  /** True when the bot can confirm a `/start <code>` login (no public domain needed). */
  deepLink: boolean;
}

interface AuthState {
  providers: AuthProviders | null;
  providersError: boolean;
  loadProviders(force?: boolean): Promise<void>;
  loginTelegram(user: TelegramUser): Promise<void>;
  devLogin(): Promise<void>;
  logout(): Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  providers: null,
  providersError: false,
  async loadProviders(force = false) {
    if (get().providers && !force) return;
    set({ providersError: false });
    try {
      set({ providers: await api.get<AuthProviders>('/auth/providers') });
    } catch {
      // Without the bot username there is nothing to render, so the login screen
      // offers a retry instead of an empty box.
      set({ providers: null, providersError: true });
    }
  },
  async loginTelegram(user) {
    // The API verifies the signed widget payload and answers with the session cookie.
    await api.post('/auth/telegram', user);
    await useMeStore.getState().fetch();
  },
  async devLogin() {
    await api.post('/auth/dev-login');
    await useMeStore.getState().fetch();
  },
  async logout() {
    await api.post('/auth/signout');
    // Flip the gate straight to the login screen; no reload, no stale markup.
    useMeStore.setState({ me: null, status: 'anonymous' });
  },
}));
