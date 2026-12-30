import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbForTests } from '../src/db';
import { attachUser } from '../src/auth/middleware';
import { AUTH_COOKIE_NAME, signAuthToken } from '../src/auth/jwt';
import type { Request, Response } from 'express';
import {
  createUser,
  findOrCreateOAuthUser,
  findUserByEmail,
  revokeUserTokens,
} from '../src/auth/userRepository';

const originalJwtSecret = process.env.JWT_SECRET;

describe('userRepository account creation', () => {
  beforeEach(() => {
    process.env.DB_PATH = ':memory:';
    process.env.JWT_SECRET = 'test-secret-with-more-than-16-characters';
    resetDbForTests();
    getDb();
  });

  afterEach(() => {
    resetDbForTests();
    delete process.env.DB_PATH;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  });

  it('does not link OAuth sign-in to an existing password account by email', () => {
    const existing = createUser('person@example.com', 'password-hash');

    expect(
      findOrCreateOAuthUser('google', 'provider-subject', 'person@example.com', 'unused-hash'),
    ).toBeUndefined();
    expect(findUserByEmail('person@example.com')).toMatchObject({
      id: existing.id,
      role: 'user',
      password_hash: 'password-hash',
      oauth_provider: null,
    });
  });

  it('never promotes the first OAuth account to admin', () => {
    const created = findOrCreateOAuthUser(
      'google',
      'provider-subject',
      'person@example.com',
      'unused-hash',
    );

    expect(created?.role).toBe('user');
  });

  it('increments the token version to revoke issued sessions', () => {
    const created = createUser('person@example.com', 'password-hash');

    revokeUserTokens(created.id);

    expect(findUserByEmail('person@example.com')?.token_version).toBe(1);
  });

  it('rejects a token after its user session version changes', () => {
    const user = createUser('person@example.com', 'password-hash');
    const token = signAuthToken({
      userId: user.id,
      email: user.email,
      role: user.role,
      tokenVersion: user.token_version,
    });
    revokeUserTokens(user.id);
    const request = { cookies: { [AUTH_COOKIE_NAME]: token } } as unknown as Request;
    let nextCalled = false;

    attachUser(request, {} as Response, () => {
      nextCalled = true;
    });

    expect(nextCalled).toBe(true);
    expect(request.user).toBeUndefined();
  });
});
