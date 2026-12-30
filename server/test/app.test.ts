import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { AUTH_COOKIE_NAME, signAuthToken } from '../src/auth/jwt';
import * as users from '../src/auth/userRepository';
import { getDb, resetDbForTests } from '../src/db';
import { logger } from '../src/services/logger';

describe('app operational and security defaults', () => {
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeEach(() => {
    process.env.DB_PATH = ':memory:';
    resetDbForTests();
    server = createApp().listen(0);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    resetDbForTests();
    delete process.env.DB_PATH;
  });

  it('reports database readiness and sends baseline security headers', async () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');

    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('x-powered-by')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('ratelimit-policy')).toBeNull();
  });

  it('reports an incomplete database schema as unavailable', async () => {
    getDb().exec('ALTER TABLE users DROP COLUMN token_version');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ status: 'unavailable' });
  });

  it('does not report logout success when loading the authenticated user fails', async () => {
    const user = users.createUser('test@example.com', 'unused');
    const token = signAuthToken({ userId: user.id, email: user.email, role: user.role });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');
    const base = `http://127.0.0.1:${address.port}`;
    const authCookie = `${AUTH_COOKIE_NAME}=${token}`;
    const initial = await fetch(`${base}/api/auth/me`, { headers: { cookie: authCookie } });
    expect(initial.status).toBe(200);
    const cookies = initial.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);
    const csrfCookie = cookies.find((cookie) => cookie.startsWith('tax_break_csrf='));
    expect(csrfCookie).toBeDefined();
    const failure = new Error('database lookup failed');
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    vi.spyOn(users, 'findUserById').mockImplementationOnce(() => { throw failure; });
    const logout = await fetch(`${base}/api/auth/logout`, {
      method: 'POST',
      headers: {
        cookie: [authCookie, ...cookies].join('; '),
        'x-csrf-token': decodeURIComponent(csrfCookie!.slice('tax_break_csrf='.length)),
      },
    });
    expect(logout.status).toBe(500);
    expect(await logout.json()).toEqual({ error: 'Internal server error' });
    expect(log).toHaveBeenCalledWith('request.failed', {
      errorName: failure.name, message: failure.message, stack: failure.stack,
    });
    const stillAuthenticated = await fetch(`${base}/api/auth/me`, { headers: { cookie: authCookie } });
    expect(stillAuthenticated.status).toBe(200);
  });

  it('treats malformed and expired tokens as unauthenticated', async () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');
    const secret = process.env.JWT_SECRET;
    process.env.JWT_SECRET = 'a-secret-for-testing';
    try {
      const expired = jwt.sign({ userId: 1 }, process.env.JWT_SECRET, { expiresIn: -1 });
      for (const token of ['malformed', expired]) {
        const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/me`, {
          headers: { cookie: `${AUTH_COOKIE_NAME}=${token}` },
        });
        expect(response.status).toBe(401);
      }
    } finally {
      if (secret === undefined) delete process.env.JWT_SECRET;
      else process.env.JWT_SECRET = secret;
    }
  });

  it('propagates JWT configuration failures instead of treating them as invalid tokens', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', '');
    const log = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/auth/me`, {
      headers: { cookie: `${AUTH_COOKIE_NAME}=token` },
    });
    expect(response.status).toBe(500);
    expect(log).toHaveBeenCalledWith('request.failed', expect.objectContaining({
      message: expect.stringContaining('JWT_SECRET'),
    }));
  });
});
