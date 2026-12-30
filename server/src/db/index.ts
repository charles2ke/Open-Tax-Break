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
    const db = new Database(resolveDbPath());
    try {
      db.pragma('journal_mode = WAL');
      migrate(db);
    } catch (err) {
      try {
        db.close();
      } catch {
        // Preserve the initialization error.
      }
      throw err;
    }
    dbInstance = db;
  }
  return dbInstance;
}

/** Check that the tables and columns used by the application are accessible. */
export function checkDbReadiness(): void {
  const db = getDb();
  for (const query of [
    'SELECT id, email, password_hash, role, created_at, oauth_provider, oauth_subject, token_version FROM users LIMIT 1',
    `SELECT id, user_id, assessment_year, label, input_json, result_json, efiling_status,
      efiling_ack_number, created_at, updated_at, efiling_provider, efiling_checked_at FROM tax_returns LIMIT 1`,
    'SELECT rate_date, base_currency, rates_json, fetched_at FROM fx_rates LIMIT 1',
    'SELECT assessment_year, config_json, updated_by, updated_at FROM config_overrides LIMIT 1',
  ]) {
    db.prepare(query).get();
  }
}

export function closeDb(): void {
  dbInstance?.close();
  dbInstance = undefined;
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
  `);

  addColumnIfMissing(db, 'users', 'oauth_provider', 'TEXT');
  addColumnIfMissing(db, 'users', 'oauth_subject', 'TEXT');
  addColumnIfMissing(db, 'users', 'token_version', 'INTEGER NOT NULL DEFAULT 0');
  addColumnIfMissing(db, 'tax_returns', 'efiling_provider', 'TEXT');
  addColumnIfMissing(db, 'tax_returns', 'efiling_checked_at', 'TEXT');
}

/** Adds a column to an existing table, so databases created by an earlier version keep working. */
function addColumnIfMissing(
  db: Database.Database,
  table: string,
  column: string,
  definition: string,
): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (columns.some((entry) => entry.name === column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

/** Test-only helper to reset module state between test files that use in-memory databases. */
export function resetDbForTests(): void {
  closeDb();
}
