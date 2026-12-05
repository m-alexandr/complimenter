'use client';
import { create } from 'zustand';
import { api, type Person } from '@/lib/api';

interface PersonsState {
  items: Person[];
  loading: boolean;
  fetch(): Promise<void>;
  create(input: { name: string; relationship: string; photo: File }): Promise<Person>;
  remove(id: string): Promise<void>;
  reanalyze(id: string): Promise<void>;
}

export const usePersonsStore = create<PersonsState>((set, get) => ({
  items: [],
  loading: false,
  async fetch() {
    set({ loading: true });
    try {
      set({ items: await api.get<Person[]>('/persons') });
    } finally {
      set({ loading: false });
    }
  },
  async create(input) {
    const form = new FormData();
    form.append('name', input.name);
    form.append('relationship', input.relationship);
    form.append('photo', input.photo);
    const person = await api.post<Person>('/persons', form);
    set({ items: [person, ...get().items] });
    return person;
  },
  async remove(id) {
    await api.del(`/persons/${id}`);
    set({ items: get().items.filter((p) => p.id !== id) });
  },
  async reanalyze(id) {
    await api.post(`/persons/${id}/reanalyze`);
    set({ items: await api.get<Person[]>('/persons') });
  },
}));
