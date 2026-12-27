import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb, resetDbForTests } from '../src/db';
import { createUser, findOrCreateOAuthUser, findUserByEmail } from '../src/auth/userRepository';

describe('userRepository account creation', () => {
  beforeEach(() => {
    process.env.DB_PATH = ':memory:';
    resetDbForTests();
    getDb();
  });

  afterEach(() => {
    resetDbForTests();
    delete process.env.DB_PATH;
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
});
