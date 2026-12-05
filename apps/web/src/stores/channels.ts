'use client';
import { create } from 'zustand';
import { api, type Channel } from '@/lib/api';

interface ChannelsState {
  items: Channel[];
  fetch(): Promise<void>;
  connectTg(): Promise<{ deepLink: string }>;
  disconnect(channel: 'tg' | 'email' | 'push'): Promise<void>;
  requestEmail(email: string): Promise<void>;
  verifyEmail(email: string, code: string): Promise<void>;
  registerPush(token: string, platform: 'ios' | 'android'): Promise<void>;
}

export const useChannelsStore = create<ChannelsState>((set) => ({
  items: [],
  async fetch() {
    set({ items: await api.get<Channel[]>('/channels') });
  },
  connectTg() {
    return api.post<{ deepLink: string }>('/channels/tg/connect');
  },
  async disconnect(channel) {
    await api.del(`/channels/${channel}`);
    set({ items: await api.get<Channel[]>('/channels') });
  },
  async requestEmail(email) {
    await api.post('/channels/email/request', { email });
  },
  async verifyEmail(email, code) {
    await api.post('/channels/email/verify', { email, code });
    set({ items: await api.get<Channel[]>('/channels') });
  },
  async registerPush(token, platform) {
    await api.post('/channels/push/register', { token, platform });
    set({ items: await api.get<Channel[]>('/channels') });
  },
}));
