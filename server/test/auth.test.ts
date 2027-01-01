import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateTotpCode, verifyTotpCode, encodeBase32 } from '../src/auth/totp';
import { findUserByEmail } from '../src/auth/userRepository';
import { MfaError, verifyMfaCode } from '../src/auth/mfa';
import { createApp } from '../src/app';
import { getDb, resetDbForTests } from '../src/db';
import { getEffectiveConfig, saveConfigOverride } from '../src/db/configRepository';
import { getConfig } from '@tax-break/tax-engine';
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

  getCookie(name: string) {
    return this.cookies.get(name);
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
      body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text,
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

  async enableMfa(password = OLD_PASSWORD) {
    const { secret, challenge } = (await this.request('POST', '/auth/mfa/setup', { password })).body;
    const enabled = await this.request('POST', '/auth/mfa/enable', {
      code: generateTotpCode(secret), password, challenge,
    });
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

describe('saved tax return snapshots', () => {
  it('round-trips reconciliation findings and exact effective configuration', async () => {
    const browser = new Browser();
    await browser.signup();

    const config = structuredClone(getConfig('FY2025-26'));
    config.section80C = { cap: 123456 };
    const userId = findUserByEmail(EMAIL)?.id;
    expect(userId).toBeDefined();
    saveConfigOverride('FY2025-26', config, userId!);

    const input = {
      assessmentYear: 'FY2025-26',
      ageCategory: 'below60',
      salary: { basic: 1200000, hraReceived: 0, rentPaid: 0, cityType: 'metro', lta: 0, specialAllowance: 0 },
      deductions: { section80C: 200000 },
    };
    const calculated = await browser.request('POST', '/calculate', input);
    expect(calculated.status).toBe(200);
    expect(calculated.body.effectiveConfig).toEqual(getEffectiveConfig('FY2025-26'));
    expect(calculated.body.effectiveConfig.section80C.cap).toBe(123456);

    const reconciliationIssues = [{
      id: 'mismatch-taxPaid-Form 26AS',
      severity: 'warning',
      message: 'Tax already paid is less than Form 26AS shows.',
    }];
    const saved = await browser.request('POST', '/tax-returns', {
      assessmentYear: 'FY2025-26',
      input,
      result: calculated.body,
      reconciliationIssues,
      effectiveConfig: calculated.body.effectiveConfig,
    });
    expect(saved.status).toBe(201);

    const listed = await browser.request('GET', '/tax-returns');
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(1);
    expect(listed.body[0].reconciliationIssues).toEqual(reconciliationIssues);
    expect(listed.body[0].effectiveConfig.section80C.cap).toBe(123456);
  });

  it('rejects malformed optional findings and incomplete effective configurations', async () => {
    const browser = new Browser();
    await browser.signup();
    const base = {
      assessmentYear: 'FY2025-26',
      input: {},
      result: {},
    };

    const invalidIssues = await browser.request('POST', '/tax-returns', {
      ...base,
      reconciliationIssues: [{ id: 'mismatch-taxPaid', severity: 'error', message: 'Check tax paid.' }],
    });
    expect(invalidIssues.status).toBe(400);

    const objectIssues = await browser.request('POST', '/tax-returns', {
      ...base,
      reconciliationIssues: {},
    });
    expect(objectIssues.status).toBe(400);

    const emptyConfig = await browser.request('POST', '/tax-returns', {
      ...base,
      effectiveConfig: {},
    });
    expect(emptyConfig.status).toBe(400);

    const incompleteConfig = await browser.request('POST', '/tax-returns', {
      ...base,
      effectiveConfig: {
        assessmentYear: 'FY2025-26',
        label: 'FY 2025-26',
        section80C: { cap: 150000 },
      },
    });
    expect(incompleteConfig.status).toBe(400);

    const listed = await browser.request('GET', '/tax-returns');
    expect(listed.status).toBe(200);
    expect(listed.body).toHaveLength(0);

    const absentMetadata = await browser.request('POST', '/tax-returns', {
      ...base,
      reconciliationIssues: null,
      effectiveConfig: null,
    });
    expect(absentMetadata.status).toBe(201);
    expect(absentMetadata.body.reconciliationIssues).toBeUndefined();
    expect(absentMetadata.body.effectiveConfig).toBeUndefined();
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

  it('preserves MFA when confirmation uses the original enrollment session', async () => {
    const browser = new Browser();
    await browser.signup();
    const token = lastToken();
    await browser.enableMfa();
    expect((await browser.request('POST', '/auth/verify-email', { token })).status).toBe(200);
    expect((await browser.request('GET', '/auth/me')).body.user).toMatchObject({
      emailVerified: true, mfaEnabled: true,
    });
  });

  it('requires an out-of-session owner to reclaim and revokes pre-verification access', async () => {
    const squatter = new Browser();
    await squatter.signup();
    const verifyToken = lastToken();
    const { recoveryCodes } = await squatter.enableMfa();
    const pending = new Browser();
    await pending.login(OLD_PASSWORD);
    await pending.request('POST', '/auth/forgot-password', { email: EMAIL });
    const oldResetToken = lastToken();
    const owner = new Browser();
    expect((await owner.request('POST', '/auth/verify-email', { token: verifyToken })).body.code)
      .toBe('PASSWORD_REQUIRED');
    expect((await owner.request('POST', '/auth/verify-email', {
      token: verifyToken, password: 'short',
    })).status).toBe(400);
    expect((await owner.request('POST', '/auth/verify-email', {
      token: verifyToken, password: OLD_PASSWORD,
    })).status).toBe(400);
    expect((await owner.request('POST', '/auth/verify-email', {
      token: verifyToken, password: NEW_PASSWORD,
    })).status).toBe(200);
    expect((await owner.request('POST', '/auth/verify-email', {
      token: verifyToken, password: NEW_PASSWORD,
    })).status).toBe(400);
    expect((await owner.request('POST', '/auth/reset-password', {
      token: oldResetToken, password: OLD_PASSWORD,
    })).status).toBe(400);
    expect((await squatter.request('GET', '/auth/me')).status).toBe(401);
    expect((await pending.request('POST', '/auth/mfa/verify', { code: recoveryCodes[0] })).status)
      .toBe(401);
    expect((await owner.login(OLD_PASSWORD)).status).toBe(400);
    expect((await owner.login(NEW_PASSWORD)).body.user).toMatchObject({
      emailVerified: true, mfaEnabled: false,
    });
    expect(findUserByEmail(EMAIL)).toMatchObject({
      mfa_secret: null, mfa_last_step: 0, mfa_recovery_codes: null,
      mfa_failed_attempts: 0, mfa_locked_until: null, enrollment_binding: null,
    });
  });

  it('does not trust another authenticated session or a legacy account without a binding', async () => {
    const enrollment = new Browser();
    await enrollment.signup();
    const token = lastToken();
    const other = new Browser();
    await other.login(OLD_PASSWORD);
    expect((await other.request('POST', '/auth/verify-email', { token })).body.code)
      .toBe('PASSWORD_REQUIRED');
    getDb().prepare('UPDATE users SET enrollment_binding = NULL WHERE email = ?').run(EMAIL);
    expect((await enrollment.request('POST', '/auth/verify-email', { token })).body.code)
      .toBe('PASSWORD_REQUIRED');
    expect((await enrollment.request('POST', '/auth/verify-email', {
      token, password: NEW_PASSWORD,
    })).status).toBe(200);
  });

  it('requires reclaim after logout and clears an unfinished MFA setup', async () => {
    const browser = new Browser();
    await browser.signup();
    const token = lastToken();
    const copiedSession = browser.getCookie('tax_break_token')!;
    const copiedBinding = browser.getCookie('tax_break_enrollment')!;
    await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD });
    await browser.request('POST', '/auth/logout');
    const copiedBrowser = new Browser();
    copiedBrowser.setCookie('tax_break_token', copiedSession);
    copiedBrowser.setCookie('tax_break_enrollment', copiedBinding);
    expect((await copiedBrowser.request('POST', '/auth/verify-email', { token })).body.code)
      .toBe('PASSWORD_REQUIRED');
    await browser.login(OLD_PASSWORD);
    expect((await browser.request('POST', '/auth/verify-email', { token })).body.code)
      .toBe('PASSWORD_REQUIRED');
    expect((await browser.request('POST', '/auth/verify-email', {
      token, password: NEW_PASSWORD,
    })).status).toBe(200);
    expect(findUserByEmail(EMAIL)).toMatchObject({
      mfa_enabled: 0, mfa_secret: null, mfa_recovery_codes: null,
    });
    expect((await browser.request('GET', '/auth/me')).status).toBe(401);
  });

  it('allows only one concurrent use of a verification link', async () => {
    const browser = new Browser();
    await browser.signup();
    const token = lastToken();
    const owner = new Browser();
    await owner.request('GET', '/health');
    const responses = await Promise.all([
      owner.request('POST', '/auth/verify-email', { token, password: NEW_PASSWORD }),
      owner.request('POST', '/auth/verify-email', { token, password: NEW_PASSWORD }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
  });

  it('permits only one concurrent reclaim or reset and invalidates the other link', async () => {
    const squatter = new Browser();
    await squatter.signup();
    const verifyToken = lastToken();
    const owner = new Browser();
    await owner.request('POST', '/auth/forgot-password', { email: EMAIL });
    const resetToken = lastToken();
    const [verification, reset] = await Promise.all([
      owner.request('POST', '/auth/verify-email', { token: verifyToken, password: NEW_PASSWORD }),
      owner.request('POST', '/auth/reset-password', { token: resetToken, password: NEW_PASSWORD }),
    ]);
    expect([verification.status, reset.status].sort()).toEqual([200, 400]);
    expect((await squatter.request('GET', '/auth/me')).status).toBe(401);
  });

  it('does not use expired or wrong-purpose links to start a reclaim', async () => {
    const browser = new Browser();
    await browser.signup();
    const verifyToken = lastToken();
    await browser.request('POST', '/auth/forgot-password', { email: EMAIL });
    const resetToken = lastToken();
    const owner = new Browser();
    expect((await owner.request('POST', '/auth/verify-email', { token: resetToken })).status).toBe(400);
    getDb().prepare('UPDATE email_tokens SET expires_at = 1').run();
    expect((await owner.request('POST', '/auth/verify-email', { token: verifyToken })).status).toBe(400);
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

  it('clears unfinished MFA setup on an unverified account', async () => {
    const browser = new Browser();
    await browser.signup();
    expect((await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).status).toBe(200);
    expect(findUserByEmail(EMAIL)?.mfa_secret).not.toBeNull();

    const visitor = new Browser();
    await visitor.request('POST', '/auth/forgot-password', { email: EMAIL });
    expect(
      (await visitor.request('POST', '/auth/reset-password', {
        token: lastToken(),
        password: NEW_PASSWORD,
      })).status,
    ).toBe(200);

    const user = findUserByEmail(EMAIL);
    expect(user?.mfa_enabled).toBe(0);
    expect(user?.mfa_secret).toBeNull();
    expect(user?.mfa_last_step).toBe(0);
    expect(user?.mfa_recovery_codes).toBeNull();
  });

  it('removes enabled MFA from an unverified account after password reset', async () => {
    const squatter = new Browser();
    await squatter.signup();
    const { recoveryCodes } = await squatter.enableMfa();
    const pending = new Browser();
    expect((await pending.login(OLD_PASSWORD)).body).toEqual({ mfaRequired: true });
    getDb()
      .prepare('UPDATE users SET mfa_failed_attempts = 2, mfa_locked_until = ? WHERE email = ?')
      .run(Date.now() + 60_000, EMAIL);

    const owner = new Browser();
    await owner.request('POST', '/auth/forgot-password', { email: EMAIL });
    expect(
      (await owner.request('POST', '/auth/reset-password', {
        token: lastToken(),
        password: NEW_PASSWORD,
      })).status,
    ).toBe(200);

    const user = findUserByEmail(EMAIL);
    expect(user).toMatchObject({
      email_verified: 1,
      mfa_enabled: 0,
      mfa_secret: null,
      mfa_last_step: 0,
      mfa_recovery_codes: null,
      mfa_failed_attempts: 0,
      mfa_locked_until: null,
    });
    expect((await squatter.request('GET', '/auth/me')).status).toBe(401);
    expect(
      (await pending.request('POST', '/auth/mfa/verify', { code: recoveryCodes[0] })).status,
    ).toBe(401);
    expect((await owner.login(OLD_PASSWORD)).status).toBe(400);
    expect((await owner.login(NEW_PASSWORD)).body.user).toMatchObject({
      emailVerified: true,
      mfaEnabled: false,
    });
  });

  it('keeps MFA active on a verified account across a password reset', async () => {
    const browser = new Browser();
    await browser.signup();
    expect((await browser.request('POST', '/auth/verify-email', { token: lastToken() })).status).toBe(
      200,
    );
    const { recoveryCodes } = await browser.enableMfa();

    const visitor = new Browser();
    await visitor.request('POST', '/auth/forgot-password', { email: EMAIL });
    expect(
      (await visitor.request('POST', '/auth/reset-password', {
        token: lastToken(),
        password: NEW_PASSWORD,
      })).status,
    ).toBe(200);

    expect((await visitor.login(NEW_PASSWORD)).body).toEqual({ mfaRequired: true });
    expect((await visitor.request('GET', '/auth/me')).status).toBe(401);
    expect(
      (await visitor.request('POST', '/auth/mfa/verify', { code: recoveryCodes[0] })).status,
    ).toBe(200);
  });

  it('invalidates unfinished MFA setup after a password reset', async () => {
    const browser = new Browser();
    await browser.signup();
    expect((await browser.request('POST', '/auth/verify-email', { token: lastToken() })).status).toBe(
      200,
    );
    const { secret, challenge } = (await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).body;

    const visitor = new Browser();
    await visitor.request('POST', '/auth/forgot-password', { email: EMAIL });
    expect(
      (await visitor.request('POST', '/auth/reset-password', {
        token: lastToken(),
        password: NEW_PASSWORD,
      })).status,
    ).toBe(200);
    expect(findUserByEmail(EMAIL)?.mfa_secret).toBeNull();
    expect((await visitor.login(NEW_PASSWORD)).status).toBe(200);
    expect(
      (await visitor.request('POST', '/auth/mfa/enable', { code: generateTotpCode(secret), challenge, password: NEW_PASSWORD })).status,
    ).toBe(400);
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
  it('cancels a pending MFA sign-in when the browser logs out', async () => {
    const browser = new Browser();
    await browser.signup();
    const { recoveryCodes } = await browser.enableMfa();
    const other = new Browser();
    expect((await other.login(OLD_PASSWORD)).body).toEqual({ mfaRequired: true });
    expect(other.getCookie('tax_break_mfa')).toBeDefined();

    expect((await other.request('POST', '/auth/logout')).status).toBe(204);
    expect(other.getCookie('tax_break_mfa')).toBeUndefined();
    expect((await other.request('POST', '/auth/mfa/verify', { code: recoveryCodes[0] })).status)
      .toBe(401);
    expect((await other.request('GET', '/auth/me')).status).toBe(401);

    expect((await other.login(OLD_PASSWORD)).body).toEqual({ mfaRequired: true });
    expect((await other.request('POST', '/auth/mfa/verify', { code: recoveryCodes[0] })).status)
      .toBe(200);
  });

  it('requires a fresh password for both steps and binds setup to the session and challenge', async () => {
    const browser = new Browser();
    await browser.signup();
    const other = new Browser();
    await other.login(OLD_PASSWORD);
    expect((await browser.request('POST', '/auth/mfa/setup')).status).toBe(401);
    expect((await browser.request('POST', '/auth/mfa/setup', { password: 'wrong' })).status).toBe(401);
    const setup = await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD });
    const { secret, challenge } = setup.body;
    const code = generateTotpCode(secret);
    expect((await browser.request('POST', '/auth/mfa/enable', { code, challenge })).status).toBe(401);
    expect((await browser.request('POST', '/auth/mfa/enable', { code, challenge, password: 'wrong' })).status).toBe(401);
    expect((await other.request('POST', '/auth/mfa/enable', { code, challenge, password: OLD_PASSWORD })).status).toBe(400);
    expect((await browser.request('POST', '/auth/mfa/enable', { code, challenge: '0'.repeat(64), password: OLD_PASSWORD })).status).toBe(400);
    expect((await browser.request('POST', '/auth/mfa/enable', { code, challenge, password: OLD_PASSWORD })).status).toBe(200);
    expect((await browser.request('POST', '/auth/mfa/enable', { code, challenge, password: OLD_PASSWORD })).status).toBe(409);
  });

  it('rejects expired and superseded enrollment challenges', async () => {
    const browser = new Browser();
    await browser.signup();
    const first = (await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).body;
    const second = (await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).body;
    expect((await browser.request('POST', '/auth/mfa/enable', {
      code: generateTotpCode(first.secret), challenge: first.challenge, password: OLD_PASSWORD,
    })).status).toBe(400);
    getDb().prepare('UPDATE users SET mfa_setup_expires = ? WHERE email = ?').run(Date.now() - 1, EMAIL);
    expect((await browser.request('POST', '/auth/mfa/enable', {
      code: generateTotpCode(second.secret), challenge: second.challenge, password: OLD_PASSWORD,
    })).status).toBe(400);
  });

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

  it('consumes recovery codes against current state even with stale account snapshots', async () => {
    const browser = new Browser();
    await browser.signup();
    const { recoveryCodes } = await browser.enableMfa();
    const snapshot = findUserByEmail(EMAIL)!;

    verifyMfaCode(snapshot, recoveryCodes[0]);
    expect(() => verifyMfaCode(snapshot, recoveryCodes[0])).toThrow('That code is not correct.');
    verifyMfaCode(snapshot, recoveryCodes[1]);
    expect(() => verifyMfaCode(snapshot, recoveryCodes[0])).toThrow('That code is not correct.');
    expect(() => verifyMfaCode(snapshot, recoveryCodes[1])).toThrow('That code is not correct.');
  });

  it('rejects a repeated authenticator step with a stale account snapshot', async () => {
    const browser = new Browser();
    await browser.signup();
    const { secret } = await browser.enableMfa();
    const snapshot = findUserByEmail(EMAIL)!;
    const code = generateTotpCode(secret);
    verifyMfaCode(snapshot, code);
    expect(() => verifyMfaCode(snapshot, code)).toThrow('That code is not correct.');
  });

  it('counts failures and preserves locks against stale account snapshots', async () => {
    const browser = new Browser();
    await browser.signup();
    const { recoveryCodes } = await browser.enableMfa();
    const snapshot = findUserByEmail(EMAIL)!;
    for (let i = 0; i < 5; i += 1) {
      expect(() => verifyMfaCode(snapshot, 'wrong')).toThrow('That code is not correct.');
    }
    const lockedUntil = findUserByEmail(EMAIL)!.mfa_locked_until;
    expect(lockedUntil).toBeGreaterThan(Date.now());
    try {
      verifyMfaCode(snapshot, recoveryCodes[0]);
      throw new Error('Expected lockout');
    } catch (error) {
      expect(error).toBeInstanceOf(MfaError);
      expect((error as MfaError).status).toBe(429);
    }
    expect(findUserByEmail(EMAIL)!.mfa_locked_until).toBe(lockedUntil);
  });

  it('rejects stale account snapshots after the account version changes', async () => {
    const browser = new Browser();
    await browser.signup();
    const { recoveryCodes } = await browser.enableMfa();
    const snapshot = findUserByEmail(EMAIL)!;
    getDb().prepare('UPDATE users SET token_version = token_version + 1 WHERE id = ?').run(snapshot.id);
    expect(() => verifyMfaCode(snapshot, recoveryCodes[0])).toThrow('Your session or account changed.');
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
    expect((await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).status).toBe(503);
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
    expect((await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).status).toBe(200);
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
    expect((await browser.request('POST', '/auth/mfa/setup', { password: OLD_PASSWORD })).status).toBe(401);
    expect((await browser.request('POST', '/auth/mfa/enable', {
      code: '123456', challenge: '0'.repeat(64), password: OLD_PASSWORD,
    })).status).toBe(401);
    await browser.request('POST', '/auth/forgot-password', { email: EMAIL });
    await browser.request('POST', '/auth/reset-password', { token: lastToken(), password: NEW_PASSWORD });
    await browser.login(NEW_PASSWORD);
    await browser.enableMfa(NEW_PASSWORD);
    const other = new Browser();
    expect((await other.oauth(EMAIL)).location).toBe('/#mfa');
    expect((await other.request('GET', '/auth/me')).status).toBe(401);
  });
});
