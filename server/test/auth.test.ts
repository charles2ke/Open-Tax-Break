import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode, verifyTotpCode, encodeBase32 } from '../src/auth/totp';
import { findUserByEmail } from '../src/auth/userRepository';
import { createApp } from '../src/app';
import { getDb, resetDbForTests } from '../src/db';
import { HttpMailProvider, resetMailProviderForTests } from '../src/services/mailProvider';

vi.mock('express-rate-limit', () => ({
  default: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../src/services/oauthProviders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/services/oauthProviders')>()),
  exchangeCodeForProfile: async (_provider: string, code: string) => ({
    subject: `subject-${code}`,
    email: code,
  }),
}));

const EMAIL = 'user@example.test';
const OLD_PASSWORD = 'first-password';
const NEW_PASSWORD = 'second-password';

let server: Server;
let baseUrl: string;
let sentLinks: string[];

/** Minimal browser stand-in: keeps cookies and echoes the CSRF cookie in the header. */
class Browser {
  private cookies = new Map<string, string>();

  setCookie(name: string, value: string) {
    this.cookies.set(name, value);
  }

  async request(method: string, path: string, body?: unknown) {
    if (method !== 'GET' && !this.cookies.has('tax_break_csrf')) await this.request('GET', '/health');
    const response = await fetch(`${baseUrl}/api${path}`, {
      method,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        'x-csrf-token': decodeURIComponent(this.cookies.get('tax_break_csrf') ?? ''),
        cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const header of response.headers.getSetCookie()) {
      const [name, value] = header.split(';')[0].split(/=(.*)/s);
      if (value) this.cookies.set(name, value);
      else this.cookies.delete(name);
    }
    const text = await response.text();
    return {
      status: response.status,
      location: response.headers.get('location'),
      body: text.startsWith('{') ? JSON.parse(text) : text,
    };
  }

  signup(email = EMAIL, password = OLD_PASSWORD) {
    return this.request('POST', '/auth/signup', { email, password });
  }

  login(password: string, email = EMAIL) {
    return this.request('POST', '/auth/login', { email, password });
  }

  oauth(email: string) {
    this.setCookie('tax_break_oauth_state', 'state');
    return this.request('GET', `/auth/oauth/google/callback?state=state&code=${email}`);
  }

  async enableMfa() {
    const { secret } = (await this.request('POST', '/auth/mfa/setup')).body;
    const enabled = await this.request('POST', '/auth/mfa/enable', { code: generateTotpCode(secret) });
    // Clears the replay guard so the test can use the code of the current time step again.
    getDb().prepare('UPDATE users SET mfa_last_step = 0').run();
    return { secret, recoveryCodes: enabled.body.recoveryCodes as string[] };
  }
}

const lastToken = () => sentLinks[sentLinks.length - 1].split('=')[1];

beforeEach(async () => {
  vi.stubEnv('DB_PATH', ':memory:');
  vi.stubEnv('MAIL_PROVIDER', 'http');
  vi.stubEnv('MFA_ENCRYPTION_KEY', 'test-only-key-'.repeat(3));
  vi.stubEnv('APP_BASE_URL', 'https://app.example.test/');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  sentLinks = [];
  vi.spyOn(HttpMailProvider.prototype, 'send').mockImplementation(async (message) => {
    sentLinks.push(/https:\S+/.exec(message.text)?.[0] ?? '');
    return { delivered: true, provider: 'http', message: 'Email sent.' };
  });
  resetMailProviderForTests();
  resetDbForTests();
  server = createApp().listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('totp', () => {
  // RFC 6238 appendix B, SHA-1, shortened to six digits.
  const secret = encodeBase32(Buffer.from('12345678901234567890'));

  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [2000000000, '279037'],
  ])('matches the RFC test vector at %i seconds', (seconds, code) => {
    expect(generateTotpCode(secret, seconds * 1000)).toBe(code);
  });

  it('accepts one step of drift and rejects replays', () => {
    expect(verifyTotpCode(secret, '287082', 0, 89_000)).toBe(1);
    expect(verifyTotpCode(secret, '287082', 0, 120_000)).toBeUndefined();
    expect(verifyTotpCode(secret, '287082', 1, 59_000)).toBeUndefined();
  });
});

describe('email verification', () => {
  it('confirms the address with the emailed link, once', async () => {
    const browser = new Browser();
    expect((await browser.signup()).body.user.emailVerified).toBe(false);
    expect(sentLinks[0]).toMatch(/^https:\/\/app\.example\.test\/#verify-email=[0-9a-f]{64}$/);

    const token = lastToken();
    expect((await browser.request('POST', '/auth/verify-email', { token })).status).toBe(200);
    expect((await browser.request('GET', '/auth/me')).body.user.emailVerified).toBe(true);
    expect((await browser.request('POST', '/auth/verify-email', { token })).status).toBe(400);
  });

  it('does not email a calculation to an unconfirmed address', async () => {
    const browser = new Browser();
    await browser.signup();
    const saved = await browser.request('POST', '/tax-returns', {
      assessmentYear: 'FY2025-26',
      input: {},
      result: {},
    });
    const response = await browser.request('POST', `/tax-returns/${saved.body.id}/email`);
    expect(response.status).toBe(403);
    expect(sentLinks).toHaveLength(1);
  });
});

describe('password reset', () => {
  it('changes the password, ends existing sessions and works once', async () => {
    const browser = new Browser();
    await browser.signup();
    const visitor = new Browser();
    await visitor.request('POST', '/auth/forgot-password', { email: EMAIL });
    const token = lastToken();

    const weak = await visitor.request('POST', '/auth/reset-password', { token, password: 'short' });
    expect(weak.status).toBe(400);
    const reset = { token, password: NEW_PASSWORD };
    expect((await visitor.request('POST', '/auth/reset-password', reset)).status).toBe(200);
    expect((await visitor.request('POST', '/auth/reset-password', reset)).status).toBe(400);

    expect((await browser.request('GET', '/auth/me')).status).toBe(401);
    expect((await browser.login(OLD_PASSWORD)).status).toBe(400);
    expect((await browser.login(NEW_PASSWORD)).body.user.emailVerified).toBe(true);
  });

  it('gives the same answer for an unknown address', async () => {
    const browser = new Browser();
    await browser.signup();
    const known = await browser.request('POST', '/auth/forgot-password', { email: EMAIL });
    const unknown = await browser.request('POST', '/auth/forgot-password', { email: 'no@example.test' });
    expect(unknown).toEqual(known);
    expect(sentLinks).toHaveLength(2);
  });

  it('rejects expired tokens and tokens issued for another purpose', async () => {
    const browser = new Browser();
    await browser.signup();
    const reset = { token: lastToken(), password: NEW_PASSWORD };
    expect((await browser.request('POST', '/auth/reset-password', reset)).status).toBe(400);

    await browser.request('POST', '/auth/forgot-password', { email: EMAIL });
    getDb().prepare('UPDATE email_tokens SET expires_at = 1').run();
    const expired = { token: lastToken(), password: NEW_PASSWORD };
    expect((await browser.request('POST', '/auth/reset-password', expired)).status).toBe(400);
  });

  it('says so when the server cannot send email', async () => {
    vi.stubEnv('MAIL_PROVIDER', 'console');
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const response = await new Browser().request('POST', '/auth/forgot-password', { email: EMAIL });
    expect(response.body.message).toContain('not configured');
  });
});

describe('two-factor sign-in', () => {
  it('asks for a code before starting a session', async () => {
    const browser = new Browser();
    await browser.signup();
    const { secret } = await browser.enableMfa();
    expect((await browser.request('GET', '/auth/me')).body.user.mfaEnabled).toBe(true);
    expect(findUserByEmail(EMAIL)?.mfa_secret).not.toContain(secret);

    const other = new Browser();
    expect((await other.login(OLD_PASSWORD)).body).toEqual({ mfaRequired: true });
    expect((await other.request('GET', '/auth/me')).status).toBe(401);
    const code = generateTotpCode(secret);
    expect((await other.request('POST', '/auth/mfa/verify', { code })).status).toBe(200);
    expect((await other.request('GET', '/auth/me')).status).toBe(200);
  });

  it('does not accept the pending token as a session', async () => {
    const browser = new Browser();
    await browser.signup();
    await browser.enableMfa();
    const response = await fetch(`${baseUrl}/api/auth/login`, { method: 'POST' });
    expect(response.status).toBe(403);

    const other = new Browser();
    await other.login(OLD_PASSWORD);
    const pending = (other as unknown as { cookies: Map<string, string> }).cookies.get('tax_break_mfa');
    other.setCookie('tax_break_token', pending as string);
    expect((await other.request('GET', '/auth/me')).status).toBe(401);
  });

  it('accepts each recovery code once', async () => {
    const browser = new Browser();
    await browser.signup();
    const { recoveryCodes } = await browser.enableMfa();
    expect(new Set(recoveryCodes).size).toBe(10);

    const other = new Browser();
    const code = recoveryCodes[0].toLowerCase();
    await other.login(OLD_PASSWORD);
    expect((await other.request('POST', '/auth/mfa/verify', { code })).status).toBe(200);
    await other.login(OLD_PASSWORD);
    expect((await other.request('POST', '/auth/mfa/verify', { code })).status).toBe(400);
  });

  it('locks after five wrong codes', async () => {
    const browser = new Browser();
    await browser.signup();
    const { secret } = await browser.enableMfa();
    const other = new Browser();
    await other.login(OLD_PASSWORD);
    for (let i = 0; i < 5; i += 1) {
      const wrong = await other.request('POST', '/auth/mfa/verify', { code: 'wrong' });
      expect(wrong.status).toBe(400);
    }
    const code = generateTotpCode(secret);
    expect((await other.request('POST', '/auth/mfa/verify', { code })).status).toBe(429);
  });

  it('needs a code to turn off, and an encryption key to turn on', async () => {
    const browser = new Browser();
    await browser.signup();
    const { secret } = await browser.enableMfa();
    expect((await browser.request('POST', '/auth/mfa/disable', { code: '000' })).status).toBe(400);
    const code = generateTotpCode(secret);
    const disabled = await browser.request('POST', '/auth/mfa/disable', { code });
    expect(disabled.body.user.mfaEnabled).toBe(false);
    expect((await browser.login(OLD_PASSWORD)).body.user).toBeDefined();

    vi.stubEnv('MFA_ENCRYPTION_KEY', '');
    expect((await browser.request('POST', '/auth/mfa/setup')).status).toBe(503);
  });
});

describe('OAuth sign-in', () => {
  it('still signs in and creates a verified account', async () => {
    const browser = new Browser();
    const response = await browser.oauth('oauth@example.test');
    expect(response.status).toBe(302);
    expect(response.location).toBe('/');
    const { user } = (await browser.request('GET', '/auth/me')).body;
    expect(user).toMatchObject({ email: 'oauth@example.test', emailVerified: true });
    expect(sentLinks).toHaveLength(0);
  });

  it('keeps the password when linking a verified account', async () => {
    const browser = new Browser();
    await browser.signup();
    await browser.request('POST', '/auth/verify-email', { token: lastToken() });
    await browser.oauth(EMAIL);
    expect((await browser.login(OLD_PASSWORD)).status).toBe(200);
  });

  it('removes access of whoever registered an address they never verified', async () => {
    const squatter = new Browser();
    await squatter.signup();
    const owner = new Browser();
    await owner.oauth(EMAIL);
    expect((await owner.request('GET', '/auth/me')).status).toBe(200);
    expect((await squatter.request('GET', '/auth/me')).status).toBe(401);
    expect((await squatter.login(OLD_PASSWORD)).status).toBe(400);
  });

  it('asks for the second factor when the user turned it on', async () => {
    const browser = new Browser();
    await browser.oauth(EMAIL);
    await browser.enableMfa();
    const other = new Browser();
    expect((await other.oauth(EMAIL)).location).toBe('/#mfa');
    expect((await other.request('GET', '/auth/me')).status).toBe(401);
  });
});
