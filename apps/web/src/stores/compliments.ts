'use client';
import { create } from 'zustand';
import { api, type Compliment } from '@/lib/api';

interface ComplimentsState {
  items: Compliment[];
  cursor: string | null;
  loading: boolean;
  fetch(opts?: { personId?: string; reset?: boolean }): Promise<void>;
  request(personId: string, sendToChannels?: boolean): Promise<Compliment>;
  feedback(
    id: string,
    input: { feedback: 'positive' | 'negative' | null; reason?: string; note?: string },
  ): Promise<void>;
  regenerate(id: string): Promise<Compliment>;
}

export const useComplimentsStore = create<ComplimentsState>((set, get) => ({
  items: [],
  cursor: null,
  loading: false,
  async fetch(opts) {
    set({ loading: true });
    try {
      const params = new URLSearchParams({ limit: '20' });
      if (opts?.personId) params.set('personId', opts.personId);
      if (!opts?.reset && get().cursor) params.set('cursor', get().cursor!);
      const page = await api.get<{ items: Compliment[]; nextCursor: string | null }>(
        `/compliments?${params}`,
      );
      set({
        items: opts?.reset ? page.items : [...get().items, ...page.items],
        cursor: page.nextCursor,
      });
    } finally {
      set({ loading: false });
    }
  },
  async request(personId, sendToChannels = false) {
    const c = await api.post<Compliment>('/compliments/request', { personId, sendToChannels });
    set({ items: [c, ...get().items] });
    return c;
  },
  async feedback(id, input) {
    // Optimistic update (§17.2): the card reflects the vote immediately.
    const prev = get().items;
    set({
      items: prev.map((c) =>
        c.id === id
          ? { ...c, feedback: input.feedback, feedbackReason: input.reason ?? null, feedbackNote: input.note ?? null }
          : c,
      ),
    });
    try {
      const updated = await api.patch<Compliment>(`/compliments/${id}/feedback`, input);
      set({ items: get().items.map((c) => (c.id === id ? updated : c)) });
    } catch (e) {
      set({ items: prev });
      throw e;
    }
  },
  async regenerate(id) {
    const c = await api.post<Compliment>(`/compliments/${id}/regenerate`);
    set({ items: [c, ...get().items] });
    return c;
  },
}));
