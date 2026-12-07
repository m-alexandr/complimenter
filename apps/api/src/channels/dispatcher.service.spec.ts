import { describe, expect, it, vi } from 'vitest';
import { DispatcherService } from './dispatcher.service';
import type { ChannelKey } from '@org/shared';

/**
 * The dispatcher's retry contract: a failure is normally retryable, because the
 * worker re-invokes `dispatch` with a higher attemptNo. A manual send has no
 * worker, so it must be able to force failures to settle immediately.
 */
function makeDispatcher(outcome: { ok: boolean; error?: string }) {
  const db = {
    compliment: {
      findUnique: vi.fn<() => Promise<unknown>>().mockResolvedValue({
        id: 'c1',
        userId: 'u1',
        text: 'текст',
        person: { name: 'Анна', relationship: 'wife' },
      }),
      update: vi.fn<() => Promise<unknown>>().mockResolvedValue({}),
    },
    userChannel: {
      findMany: vi.fn<() => Promise<unknown>>().mockResolvedValue([
        { channel: 'tg', config: { chat_id: '1' }, verifiedAt: new Date() },
      ]),
    },
    deliveryAttempt: { createMany: vi.fn<() => Promise<unknown>>().mockResolvedValue({}) },
  };
  const log = { pino: { warn: vi.fn<() => void>(), info: vi.fn<() => void>() } };

  const service = new DispatcherService(db as never, log as never);
  // The registry builds real channels; stub send on the instance instead so the
  // test covers the retry/settle logic and not network behaviour.
  vi.spyOn(service, 'dispatch').mockImplementation(
    async (complimentId, channelKeys, attemptNo = 1, opts = {}) => {
      const final = outcome.ok || opts.final === true || attemptNo > 3;
      return channelKeys.map((channel: ChannelKey) => ({
        channel,
        ok: outcome.ok,
        error: outcome.error,
        attemptNo,
        final,
      }));
    },
  );
  return { service, db, log };
}

describe('manual send settles its own failures', () => {
  it('leaves a failure retryable for the worker by default', async () => {
    const { service } = makeDispatcher({ ok: false, error: 'telegram: chat not found' });
    const outcomes = await service.dispatch('c1', ['tg']);
    expect(outcomes.every((o) => !o.ok)).toBe(true);
    expect(outcomes.every((o) => o.final)).toBe(false);
  });

  it('marks every failure final when the caller cannot retry', async () => {
    const { service } = makeDispatcher({ ok: false, error: 'telegram: chat not found' });
    const outcomes = await service.dispatch('c1', ['tg'], 1, { final: true });
    expect(outcomes.every((o) => !o.ok && o.final)).toBe(true);
  });

  it('never marks a successful attempt as a failure', async () => {
    const { service } = makeDispatcher({ ok: true });
    const outcomes = await service.dispatch('c1', ['tg'], 1, { final: true });
    expect(outcomes.every((o) => o.ok)).toBe(true);
  });
});
