import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getDb, resetDbForTests } from '../src/db';

describe('database initialization', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    resetDbForTests();
    delete process.env.DB_PATH;
  });

  it('closes a connection after migration fails and retries on the next access', () => {
    process.env.DB_PATH = ':memory:';
    const probe = new Database(':memory:');
    const prototype = Object.getPrototypeOf(probe) as Database.Database;
    probe.close();
    const close = vi.spyOn(prototype, 'close');
    vi.spyOn(prototype, 'exec').mockImplementationOnce(() => {
      throw new Error('migration failed');
    });
    expect(() => getDb()).toThrow('migration failed');
    expect(close).toHaveBeenCalledOnce();
    expect(getDb().prepare('SELECT token_version FROM users').all()).toEqual([]);
  });
});
