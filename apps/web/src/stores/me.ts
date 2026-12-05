'use client';
import { create } from 'zustand';
import { api, type Me } from '@/lib/api';

interface MeState {
  me: Me | null;
  loading: boolean;
  fetch(): Promise<void>;
  setTimezone(timezone: string): Promise<void>;
  deleteAccount(): Promise<void>;
}

export const useMeStore = create<MeState>((set) => ({
  me: null,
  loading: false,
  async fetch() {
    set({ loading: true });
    try {
      set({ me: await api.get<Me>('/me') });
    } finally {
      set({ loading: false });
    }
  },
  async setTimezone(timezone) {
    set({ me: await api.patch<Me>('/me', { timezone }) });
  },
  async deleteAccount() {
    await api.del('/me');
    set({ me: null });
  },
}));
