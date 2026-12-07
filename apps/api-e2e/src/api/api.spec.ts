import axios from 'axios';
import { createHash, createHmac } from 'node:crypto';

/**
 * Smoke test over the real HTTP surface (§20.2). Runs against a booted API;
 * `@org/api-e2e:test` starts it via dependsOn and waits for the port.
 *
 * Login is Telegram-based. Without TG_BOT_TOKEN locally the API accepts an
 * unsigned payload (NODE_ENV is never `production` in dev/CI), which is what the
 * helper below sends.
 */
const BOT_TOKEN = process.env.TG_BOT_TOKEN ?? '';

interface LoginPayload {
  id: number;
  first_name?: string;
  username?: string;
  auth_date: number;
  hash: string;
}

/** Mirrors TelegramVerifier.signLoginPayload so a real token can be exercised too. */
function signedPayload(id: number, username: string): LoginPayload {
  const payload = {
    id,
    first_name: username,
    username,
    auth_date: Math.floor(Date.now() / 1000),
  };
  if (!BOT_TOKEN) return { ...payload, hash: 'dev-unsigned' };

  const checkString = Object.keys(payload)
    .sort()
    .map((k) => `${k}=${payload[k as keyof typeof payload]}`)
    .join('\n');
  const secret = createHash('sha256').update(BOT_TOKEN).digest();
  const hash = createHmac('sha256', secret).update(checkString).digest('hex');
  return { ...payload, hash };
}

/** Unique Telegram id per test run so runs do not share a user. */
function telegramId(): number {
  return Number(`${Date.now()}`.slice(-12));
}

async function loginTg(id: number, username: string): Promise<string> {
  const res = await axios.post('/api/auth/telegram', signedPayload(id, username), {
    validateStatus: () => true,
  });
  expect(res.status).toBe(204);
  return (res.headers['set-cookie'] ?? []).join(';');
}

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

  it('exposes the Telegram bot username for the login widget', async () => {
    const res = await axios.get('/api/auth/providers');
    expect(res.status).toBe(200);
    expect(typeof res.data.telegram.botUsername).toBe('string');
  });

  it('logs in with a Telegram Login Widget payload and sets a session cookie', async () => {
    const id = telegramId();
    const cookie = await loginTg(id, `e2e${id}`);

    expect(cookie).toContain('cmpl_session=');

    const me = await axios.get('/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(me.data.tgUsername).toBe(`e2e${id}`);
    expect(me.data.email).toBeNull();
    expect(me.data.limits.persons.max).toBe(30);

    // A second login upserts the same user instead of creating a duplicate.
    const again = await loginTg(id, `e2e${id}`);
    const meAgain = await axios.get('/api/me', { headers: { cookie: again } });
    expect(meAgain.data.id).toBe(me.data.id);
  });

  it('rejects a payload with a tampered signature when a bot token is configured', async () => {
    if (!BOT_TOKEN) {
      // Unsigned stub mode: there is nothing to verify, so the replay/age checks
      // are the only barrier and they are covered by the unit tests.
      return;
    }
    const payload = { ...signedPayload(telegramId(), 'tampered'), hash: 'deadbeef' };
    await expect(axios.post('/api/auth/telegram', payload)).rejects.toMatchObject({
      response: { status: 401 },
    });
  });

  it('issues a one-time code and exchanges it for a session cookie', async () => {
    const id = telegramId();
    const { data } = await axios.post('/api/auth/mobile', signedPayload(id, `e2e${id}`));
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
    expect(me.data.tgUsername).toBe(`e2e${id}`);

    // The code is single-use (§8.3).
    const repeat = await axios.post(
      '/api/auth/mobile/exchange',
      { code: data.code },
      { validateStatus: () => true },
    );
    expect(repeat.status).toBe(401);
  });

  it('validates cron and rejects intervals below 6 hours', async () => {
    const cookie = await loginTg(telegramId(), `e2e-cron-${Date.now()}`);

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
    const alice = await loginTg(telegramId(), `alice-${Date.now()}`);
    const bob = await loginTg(telegramId() + 1, `bob-${Date.now()}`);

    const aliceInbox = await axios.get('/api/compliments', { headers: { cookie: alice } });
    expect(aliceInbox.data.items).toEqual([]);

    const bobInbox = await axios.get('/api/compliments', { headers: { cookie: bob } });
    expect(bobInbox.data.items).toEqual([]);
  });
});

/**
 * The two manual actions the UI exposes: "generate and show" must not send
 * anything, and "send now" must deliver to the connected channels.
 */
describe('manual compliments', () => {
  const PNG = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==',
    'base64',
  );

  async function setup() {
    const cookie = await loginTg(telegramId(), `manual-${Date.now()}`);
    const headers = { cookie, 'content-type': 'multipart/form-data' };
    const form = new FormData();
    form.append('name', 'Анна');
    form.append('relationship', 'wife');
    form.append('photo', new Blob([PNG], { type: 'image/png' }), 'a.png');
    const person = await axios.post('/api/persons', form, { headers });
    return { cookie, personId: person.data.id as string };
  }

  it('generate-and-show creates a compliment without sending it', async () => {
    const { cookie, personId } = await setup();

    const created = await axios.post(
      '/api/compliments/request',
      { personId, sendToChannels: false },
      { headers: { cookie } },
    );
    expect(created.status).toBe(201);
    expect(created.data.status).toBe('generated');
    expect(created.data.deliveredAt).toBeNull();
    expect(created.data.text.length).toBeGreaterThan(0);

    // It is a normal inbox entry, so it can be read and judged like any other.
    const inbox = await axios.get('/api/compliments', { headers: { cookie } });
    expect(inbox.data.items.map((c: { id: string }) => c.id)).toContain(created.data.id);
  });

  it('refuses to send when no delivery channel is connected', async () => {
    const { cookie, personId } = await setup();
    const preview = await axios.post(
      '/api/compliments/request',
      { personId, sendToChannels: false },
      { headers: { cookie } },
    );

    const res = await axios.post(
      `/api/compliments/${preview.data.id}/send`,
      {},
      { headers: { cookie }, validateStatus: () => true },
    );
    expect(res.status).toBe(409);
    expect(res.data.error.code).toBe('conflict');
  });

  it('sends a preview on demand and settles it as delivered', async () => {
    const { cookie, personId } = await setup();
    const preview = await axios.post(
      '/api/compliments/request',
      { personId, sendToChannels: false },
      { headers: { cookie } },
    );

    // Without FCM credentials the push channel is a mock that succeeds, which is
    // exactly what makes the delivery path testable without a network.
    await axios.post(
      '/api/channels/push/register',
      { token: `tok-${Date.now()}`, platform: 'android' },
      { headers: { cookie } },
    );

    const sent = await axios.post(
      `/api/compliments/${preview.data.id}/send`,
      {},
      { headers: { cookie } },
    );
    expect(sent.data.delivered).toBe(true);
    expect(sent.data.channels).toContain('push');

    const after = await axios.get(`/api/compliments/${preview.data.id}`, { headers: { cookie } });
    expect(after.data.status).toBe('delivered');
    expect(after.data.deliveredAt).not.toBeNull();
  });

  it('generate-and-send delivers in one call', async () => {
    const { cookie, personId } = await setup();
    await axios.post(
      '/api/channels/push/register',
      { token: `tok-${Date.now()}`, platform: 'ios' },
      { headers: { cookie } },
    );

    const res = await axios.post(
      '/api/compliments/request',
      { personId, sendToChannels: true },
      { headers: { cookie } },
    );
    expect(res.status).toBe(201);
    expect(res.data.status).toBe('delivered');
  });
});
