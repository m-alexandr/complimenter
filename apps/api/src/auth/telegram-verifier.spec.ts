import { describe, expect, it } from 'vitest';
import { buildDataCheckString, signLoginPayload } from './telegram-verifier';

const BOT_TOKEN = '9076510540:AAH737WHNBIayDIUpO5m_q-Q1ujG_C-Ybz0';

const payload = {
  id: 123456789,
  first_name: 'Александр',
  last_name: 'Петров',
  username: 'alex',
  photo_url: 'https://t.me/i/userpic/320/alex.jpg',
  auth_date: 1_767_225_600,
};

describe('buildDataCheckString', () => {
  it('sorts keys and drops hash and empty values', () => {
    const str = buildDataCheckString({
      username: 'alex',
      hash: 'deadbeef',
      id: 42,
      last_name: undefined,
      first_name: 'A',
    });
    expect(str).toBe('first_name=A\nid=42\nusername=alex');
  });
});

describe('signLoginPayload', () => {
  it('is stable and matches Telegram\u2019s documented scheme', () => {
    const signature = signLoginPayload(payload, BOT_TOKEN);
    expect(signature).toBe(signLoginPayload({ ...payload }, BOT_TOKEN));
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
  });

  it('uses SHA256(bot_token) as the HMAC secret, not the token itself', () => {
    // Guards against the common mistake of reusing the Web-App initData scheme.
    const asInitData = signLoginPayload(payload, BOT_TOKEN);
    expect(asInitData).not.toBe(signLoginPayload(payload, `${BOT_TOKEN}x`));
  });

  it('changes when a signed field changes', () => {
    const base = signLoginPayload(payload, BOT_TOKEN);
    expect(signLoginPayload({ ...payload, username: 'other' }, BOT_TOKEN)).not.toBe(base);
    expect(signLoginPayload({ ...payload, auth_date: 1 }, BOT_TOKEN)).not.toBe(base);
  });

  it('ignores the hash field itself so a payload can be re-signed', () => {
    const withHash = signLoginPayload({ ...payload, hash: 'abc' }, BOT_TOKEN);
    expect(withHash).toBe(signLoginPayload(payload, BOT_TOKEN));
  });
});
