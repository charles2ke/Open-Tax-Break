import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

/**
 * Path to the SQLite database file. Defaults to `<repo>/server/data/tax-break.sqlite3` so it
 * survives across restarts in development; override with DB_PATH in production. Use `:memory:`
 * for ephemeral storage (useful in tests).
 */
function resolveDbPath(): string {
  const configured = process.env.DB_PATH;
  if (configured === ':memory:') return configured;
  const resolved = configured
    ? path.resolve(process.cwd(), configured)
    : path.join(__dirname, '..', '..', 'data', 'tax-break.sqlite3');
  const dataDir = path.dirname(resolved);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  return resolved;
}

let dbInstance: Database.Database | undefined;

export function getDb(): Database.Database {
  if (!dbInstance) {
    dbInstance = new Database(resolveDbPath());
    dbInstance.pragma('journal_mode = WAL');
    migrate(dbInstance);
  }
  return dbInstance;
}

function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'user',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS tax_returns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      assessment_year TEXT NOT NULL,
      label TEXT,
      input_json TEXT NOT NULL,
      result_json TEXT NOT NULL,
      efiling_status TEXT,
      efiling_ack_number TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_tax_returns_user_id ON tax_returns(user_id);

    CREATE TABLE IF NOT EXISTS fx_rates (
      rate_date TEXT NOT NULL,
      base_currency TEXT NOT NULL,
      rates_json TEXT NOT NULL,
      fetched_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (rate_date, base_currency)
    );

    CREATE TABLE IF NOT EXISTS config_overrides (
      assessment_year TEXT PRIMARY KEY,
      config_json TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS email_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
  `);

  addColumnIfMissing(db, 'users', 'oauth_provider', 'TEXT');
  addColumnIfMissing(db, 'users', 'oauth_subject', 'TEXT');
  addColumnIfMissing(db, 'tax_returns', 'efiling_provider', 'TEXT');
  addColumnIfMissing(db, 'tax_returns', 'efiling_checked_at', 'TEXT');
  addColumnIfMissing(db, 'tax_returns', 'reconciliation_issues_json', 'TEXT');
  addColumnIfMissing(db, 'tax_returns', 'effective_config_json', 'TEXT');
  addColumnIfMissing(db, 'users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'mfa_enabled', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'mfa_secret', 'TEXT');
  addColumnIfMissing(db, 'users', 'mfa_last_step', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'mfa_recovery_codes', 'TEXT');
  addColumnIfMissing(db, 'users', 'mfa_failed_attempts', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'users', 'mfa_locked_until', 'INTEGER');
  addColumnIfMissing(db, 'users', 'mfa_setup_session', 'TEXT');
  addColumnIfMissing(db, 'users', 'mfa_setup_challenge', 'TEXT');
  addColumnIfMissing(db, 'users', 'mfa_setup_expires', 'INTEGER');
  addColumnIfMissing(db, 'users', 'enrollment_binding', 'TEXT');
  if (addColumnIfMissing(db, 'users', 'email_verified', 'INTEGER NOT NULL DEFAULT 0')) {
    // OAuth sign-in only ever accepted addresses the provider had verified.
    db.exec('UPDATE users SET email_verified = 1 WHERE oauth_provider IS NOT NULL');
  }
}

/**
 * Adds a column to an existing table, so databases created by an earlier version keep working.
 * Returns whether the column was added.
 */
function addColumnIfMissing(
  db: Database.Database,
  table: string,
  column: string,
  definition: string,
): boolean {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (columns.some((entry) => entry.name === column)) return false;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  return true;
}

/** Test-only helper to reset module state between test files that use in-memory databases. */
export function resetDbForTests(): void {
  dbInstance = undefined;
}
