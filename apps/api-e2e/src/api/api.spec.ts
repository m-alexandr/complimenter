import axios from 'axios';

/**
 * Smoke test over the real HTTP surface (§20.2). Runs against a booted API;
 * `@org/api-e2e:test` starts it via dependsOn and waits for the port.
 */
describe('API', () => {
  it('reports health with db reachable', async () => {
    const res = await axios.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.data.status).toBe('ok');
    expect(res.data.db).toBe('ok');
  });

  it('requires a session for protected routes', async () => {
    await expect(axios.get('/api/me')).rejects.toMatchObject({
      response: { status: 401, data: { error: { code: 'unauthorized' } } },
    });
  });

  it('issues a one-time code and exchanges it for a session cookie', async () => {
    const sub = `e2e-${Date.now()}`;
    const { data } = await axios.post('/api/auth/mobile', {
      idToken: `dev:${sub}:${sub}@example.com`,
    });
    expect(typeof data.code).toBe('string');

    const exchange = await axios.post(
      '/api/auth/mobile/exchange',
      { code: data.code },
      { validateStatus: () => true },
    );
    expect(exchange.status).toBe(204);

    const cookie = (exchange.headers['set-cookie'] ?? []).join(';');
    expect(cookie).toContain('cmpl_session=');

    const me = await axios.get('/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(me.data.email).toBe(`${sub}@example.com`);
    expect(me.data.limits.persons.max).toBe(30);

    // The code is single-use (§8.3).
    const again = await axios.post(
      '/api/auth/mobile/exchange',
      { code: data.code },
      { validateStatus: () => true },
    );
    expect(again.status).toBe(401);
  });

  it('validates cron and rejects intervals below 6 hours', async () => {
    const sub = `e2e-cron-${Date.now()}`;
    const { data } = await axios.post('/api/auth/mobile', {
      idToken: `dev:${sub}:${sub}@example.com`,
    });
    const exchange = await axios.post(
      '/api/auth/mobile/exchange',
      { code: data.code },
      { validateStatus: () => true },
    );
    const cookie = (exchange.headers['set-cookie'] ?? []).join(';');

    const preview = await axios.get('/api/schedules/preview', {
      params: { cron: '0 9 * * *' },
      headers: { cookie },
    });
    expect(preview.data.nextRuns).toHaveLength(5);

    const tooFrequent = await axios.get('/api/schedules/preview', {
      params: { cron: '*/5 * * * *' },
      headers: { cookie },
      validateStatus: () => true,
    });
    expect(tooFrequent.status).toBe(422);
    expect(tooFrequent.data.error.details.reason).toBe('min_interval_6h');
  });

  it('keeps users isolated from each other', async () => {
    const login = async (suffix: string) => {
      const sub = `e2e-iso-${suffix}-${Date.now()}`;
      const { data } = await axios.post('/api/auth/mobile', {
        idToken: `dev:${sub}:${sub}@example.com`,
      });
      const ex = await axios.post(
        '/api/auth/mobile/exchange',
        { code: data.code },
        { validateStatus: () => true },
      );
      return (ex.headers['set-cookie'] ?? []).join(';');
    };

    const alice = await login('a');
    const bob = await login('b');

    const aliceInbox = await axios.get('/api/compliments', { headers: { cookie: alice } });
    expect(aliceInbox.data.items).toEqual([]);

    const bobInbox = await axios.get('/api/compliments', { headers: { cookie: bob } });
    expect(bobInbox.data.items).toEqual([]);
  });
});
