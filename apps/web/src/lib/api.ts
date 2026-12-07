export interface ApiErrorBody {
  error: { code: string; message: string; details?: Record<string, unknown> };
}

export class ApiClientError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000/api';

/**
 * Any 401 outside the auth endpoints means the session died under us (expired,
 * revoked on another device, account deleted). The shell listens for this and
 * flips back to the login screen instead of leaving a half-empty app.
 */
export const SESSION_EXPIRED_EVENT = 'cmpl:session-expired';

function notifySessionExpired(path: string) {
  if (path.startsWith('/auth/') || path === '/me') return;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
      ...init.headers,
    },
  });

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const data = text ? (JSON.parse(text) as unknown) : null;

  if (!res.ok) {
    const err = data as ApiErrorBody | null;
    if (res.status === 401) notifySessionExpired(path);
    throw new ApiClientError(
      err?.error?.code ?? 'internal_error',
      err?.error?.message ?? `HTTP ${res.status}`,
      res.status,
      err?.error?.details,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body instanceof FormData ? body : JSON.stringify(body ?? {}) }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'DELETE', body: body ? JSON.stringify(body) : undefined }),
};

export interface Person {
  id: string;
  name: string;
  relationship: string;
  photoUrl: string;
  visionStatus: 'pending' | 'done' | 'failed' | 'skipped';
  visionAttributes: Record<string, unknown> | null;
  visionError: string | null;
  stats: { total: number; positive: number; negative: number };
  createdAt: string;
}

export interface Schedule {
  id: string;
  personId: string;
  cron: string;
  channels: string[];
  isActive: boolean;
  nextRunAt: string | null;
  lastRunAt: string | null;
  createdAt: string;
}

export interface Compliment {
  id: string;
  personId: string;
  personName: string;
  scheduleId: string | null;
  text: string;
  status: string;
  source: string;
  promptVersion: string;
  model: string;
  regeneratedFromId: string | null;
  readAt: string | null;
  generatedAt: string;
  deliveredAt: string | null;
  feedback: 'positive' | 'negative' | null;
  feedbackReason: string | null;
  feedbackNote: string | null;
}

export interface Channel {
  channel: 'tg' | 'email' | 'push';
  verified: boolean;
  config: Record<string, unknown>;
  connectedAt: string | null;
}

export interface Me {
  id: string;
  email: string | null;
  name: string | null;
  tgUsername: string | null;
  avatarUrl: string | null;
  timezone: string;
  limits: {
    persons: { used: number; max: number };
    activeSchedules: { used: number; max: number };
    manualPerDay: number;
    manualPerPersonPerHour: number;
    regenerationsPerHour: number;
  };
}
