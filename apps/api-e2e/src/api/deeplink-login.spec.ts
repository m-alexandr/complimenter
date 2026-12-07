import axios from 'axios';

/**
 * Deep-link login (the localhost path): a browser code, a bot `/start <code>`,
 * then the browser polls for the session. Exercises the same HTTP surface the
 * login screen uses, including the one-shot property of a code.
 */
describe('deep-link login', () => {
  it('is advertised by /auth/providers so the client can offer it', async () => {
    const res = await axios.get('/api/auth/providers');
    expect(res.status).toBe(200);
    expect(typeof res.data.telegram.botUsername).toBe('string');
    // The bot token is configured for this suite, so the flow is available.
    expect(res.data.deepLink).toBe(true);
  });

  it('starts pending, confirms through the bot webhook, then issues one session', async () => {
    const created = await axios.post('/api/auth/deeplink');
    expect(created.status).toBe(200);
    const { code, deepLink, expiresInSeconds } = created.data;
    expect(code).toMatch(/^[a-z0-9]{8}$/);
    expect(deepLink).toContain(`?start=${code}`);
    expect(expiresInSeconds).toBeGreaterThan(0);

    // Before the bot sees it, the browser is kept waiting.
    const pending = await axios.get('/api/auth/deeplink/status', { params: { code } });
    expect(pending.data.status).toBe('pending');

    // Telegram delivers `/start <code>` to the bot; the webhook is the same
    // handler the local long poller uses.
    const tgId = Number(`${Date.now()}`.slice(-12));
    await axios.post('/api/webhooks/tg', {
      message: {
        text: `/start ${code}`,
        chat: { id: tgId, username: 'deeplink_user' },
        from: { id: tgId, username: 'deeplink_user', first_name: 'Deep' },
      },
    });

    // The first poll after confirmation hands out the session cookie.
    const confirmed = await axios.get('/api/auth/deeplink/status', { params: { code } });
    expect(confirmed.data.status).toBe('confirmed');
    const cookies = confirmed.headers['set-cookie'] ?? [];
    expect(cookies.join(';')).toContain('cmpl_session=');

    // A code mints exactly one session: a second poll must not produce another.
    const replay = await axios.get('/api/auth/deeplink/status', { params: { code } });
    expect(replay.data.status).not.toBe('confirmed');
    expect(replay.headers['set-cookie'] ?? []).toHaveLength(0);

    // And the session actually works.
    const sessionCookie = String(cookies[0]).split(';')[0];
    const me = await axios.get('/api/me', { headers: { cookie: sessionCookie } });
    expect(me.status).toBe(200);
    expect(me.data.tgUsername).toBe('deeplink_user');
  });

  it('rejects an unknown code and one the bot never confirmed', async () => {
    const unknown = await axios.get('/api/auth/deeplink/status', { params: { code: 'zzzzzzzz' } });
    expect(unknown.data.status).toBe('unknown');

    const created = await axios.post('/api/auth/deeplink');
    const never = await axios.get('/api/auth/deeplink/status', { params: { code: created.data.code } });
    // No bot update in between, so there is no session to hand out.
    expect(never.data.status).toBe('pending');
    expect(never.headers['set-cookie'] ?? []).toHaveLength(0);
  });
});
