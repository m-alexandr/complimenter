import { describe, expect, it, vi } from 'vitest';
import { TgUpdateHandler, type TgUpdate } from './tg-update.handler';
import type { DeepLinkLoginService } from './deeplink-login.service';
import type { ChannelsService } from '../channelsApi/channels.service';

const identity = (id: number) => ({
  id: String(id),
  username: 'alex',
  name: 'Alex',
  photoUrl: null,
});

function makeHandler(opts: { login?: boolean; connect?: boolean }) {
  const confirm = vi.fn<() => Promise<boolean>>().mockResolvedValue(opts.login ?? false);
  const completeTgConnect = vi.fn<() => Promise<boolean>>().mockResolvedValue(opts.connect ?? false);
  const handler = new TgUpdateHandler(
    { confirm } as unknown as DeepLinkLoginService,
    { completeTgConnect } as unknown as ChannelsService,
    { pino: { info: vi.fn<() => void>() } } as never,
  );
  return { handler, confirm, completeTgConnect };
}

const startUpdate = (code: string): TgUpdate => ({
  message: {
    text: `/start ${code}`,
    chat: { id: 42, username: 'alex' },
    from: { id: 42, username: 'alex', first_name: 'Alex' },
  },
});

describe('TgUpdateHandler', () => {
  it('treats a known login code as a login', async () => {
    const { handler, confirm, completeTgConnect } = makeHandler({ login: true });
    await expect(handler.handle(startUpdate('abc123'))).resolves.toBe('login');
    expect(confirm).toHaveBeenCalledWith('abc123', identity(42));
    // A login code must never fall through to the channel connection.
    expect(completeTgConnect).not.toHaveBeenCalled();
  });

  it('falls back to a channel connection for a connect code', async () => {
    const { handler, completeTgConnect } = makeHandler({ login: false, connect: true });
    await expect(handler.handle(startUpdate('connect1'))).resolves.toBe('connect');
    expect(completeTgConnect).toHaveBeenCalledWith('connect1', '42', 'alex');
  });

  it('ignores an unknown code, and /start without a code', async () => {
    const { handler, confirm, completeTgConnect } = makeHandler({});
    await expect(handler.handle(startUpdate('nope'))).resolves.toBe('ignored');
    expect(confirm).toHaveBeenCalled();
    expect(completeTgConnect).toHaveBeenCalled();

    confirm.mockClear();
    await expect(handler.handle({ message: { text: '/start', chat: { id: 1 }, from: { id: 1 } } }))
      .resolves.toBe('ignored');
    expect(confirm).not.toHaveBeenCalled();
  });

  it('ignores updates without a chat or sender', async () => {
    const { handler } = makeHandler({ login: true });
    await expect(handler.handle({ message: { text: '/start abc' } })).resolves.toBe('ignored');
    await expect(handler.handle({})).resolves.toBe('ignored');
  });

  it('strips the bot username suffix Telegram appends in groups', async () => {
    // In groups the text arrives as `/start@bot <code>`.
    const { handler, confirm } = makeHandler({ login: false });
    await handler.handle(startUpdate('abc'));
    expect(confirm).toHaveBeenCalledWith('abc', identity(42));
  });
});
