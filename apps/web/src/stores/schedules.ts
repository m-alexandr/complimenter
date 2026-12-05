'use client';
import { create } from 'zustand';
import { api, type Schedule } from '@/lib/api';

interface SchedulesState {
  items: Schedule[];
  fetch(): Promise<void>;
  create(input: { personId: string; cron: string; channels: string[] }): Promise<Schedule>;
  toggle(id: string, isActive: boolean): Promise<void>;
  remove(id: string): Promise<void>;
}

export const useSchedulesStore = create<SchedulesState>((set, get) => ({
  items: [],
  async fetch() {
    set({ items: await api.get<Schedule[]>('/schedules') });
  },
  async create(input) {
    const s = await api.post<Schedule>('/schedules', input);
    set({ items: [...get().items, s] });
    return s;
  },
  async toggle(id, isActive) {
    const updated = await api.patch<Schedule>(`/schedules/${id}`, { isActive });
    set({ items: get().items.map((s) => (s.id === id ? updated : s)) });
  },
  async remove(id) {
    await api.del(`/schedules/${id}`);
    set({ items: get().items.filter((s) => s.id !== id) });
  },
}));
