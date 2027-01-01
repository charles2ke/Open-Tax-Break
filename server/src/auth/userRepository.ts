import { getDb } from '../db';

export interface UserRecord {
  id: number;
  email: string;
  password_hash: string;
  role: 'user' | 'admin';
  /** Name of the OAuth provider the account was created with, when it was not a password signup. */
  oauth_provider: string | null;
  /** Stable account identifier at the OAuth provider. */
  oauth_subject: string | null;
  /** 1 once the user has proved they own the email address. */
  email_verified: number;
  /** Increased to end every existing session. */
  token_version: number;
  mfa_enabled: number;
  mfa_secret: string | null;
  mfa_last_step: number;
  mfa_recovery_codes: string | null;
  mfa_failed_attempts: number;
  mfa_locked_until: number | null;
  enrollment_binding: string | null;
  created_at: string;
}

export interface PublicUser {
  id: number;
  email: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  mfaEnabled: boolean;
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    emailVerified: Boolean(user.email_verified),
    mfaEnabled: Boolean(user.mfa_enabled),
  };
}

/** Sets a new password, ends sessions and removes MFA from previously unverified accounts. */
export function resetPassword(id: number, passwordHash: string): void {
  getDb()
    .prepare(
      `UPDATE users SET password_hash = ?, email_verified = 1,
         mfa_enabled = CASE WHEN email_verified = 0 THEN 0 ELSE mfa_enabled END,
         mfa_secret = CASE WHEN email_verified = 0 OR mfa_enabled = 0 THEN NULL ELSE mfa_secret END,
         mfa_last_step = CASE WHEN email_verified = 0 THEN 0 ELSE mfa_last_step END,
         mfa_recovery_codes = CASE WHEN email_verified = 0 THEN NULL ELSE mfa_recovery_codes END,
         mfa_failed_attempts = CASE WHEN email_verified = 0 THEN 0 ELSE mfa_failed_attempts END,
         mfa_locked_until = CASE WHEN email_verified = 0 THEN NULL ELSE mfa_locked_until END,
         mfa_setup_session = NULL, mfa_setup_challenge = NULL, mfa_setup_expires = NULL,
         enrollment_binding = NULL,
         token_version = token_version + 1
       WHERE id = ?`,
    )
    .run(passwordHash, id);
}

export function findUserByEmail(email: string): UserRecord | undefined {
  return getDb()
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.toLowerCase()) as UserRecord | undefined;
}

export function findUserById(id: number): UserRecord | undefined {
  return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRecord | undefined;
}

export function createUser(
  email: string,
  passwordHash: string,
  role: 'user' | 'admin' = 'user',
  enrollmentBinding?: string,
): UserRecord {
  const result = getDb()
    .prepare('INSERT INTO users (email, password_hash, role, enrollment_binding) VALUES (?, ?, ?, ?)')
    .run(email.toLowerCase(), passwordHash, role, enrollmentBinding ?? null);
  return findUserById(Number(result.lastInsertRowid)) as UserRecord;
}

/**
 * Finds the account for an OAuth sign-in, linking the provider to an existing account with the
 * same (provider-verified) email address, and creating the account on first sign-in.
 *
 * When the existing account never verified that address, whoever created it may not own the
 * mailbox, so its password, sessions and second factor are cleared before linking.
 */
export function findOrCreateOAuthUser(
  provider: string,
  subject: string,
  email: string,
  unusablePasswordHash: string,
): UserRecord {
  const db = getDb();
  return db.transaction(() => {
    const existingBySubject = db
      .prepare('SELECT * FROM users WHERE oauth_provider = ? AND oauth_subject = ?')
      .get(provider, subject) as UserRecord | undefined;
    if (existingBySubject) return existingBySubject;

    const existingByEmail = findUserByEmail(email);
    if (existingByEmail) {
      if (!existingByEmail.email_verified) {
        resetPassword(existingByEmail.id, unusablePasswordHash);
        db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(existingByEmail.id);
      }
      db.prepare('UPDATE users SET oauth_provider = ?, oauth_subject = ? WHERE id = ?').run(
        provider,
        subject,
        existingByEmail.id,
      );
      return findUserById(existingByEmail.id) as UserRecord;
    }

    const role = countUsers() === 0 ? 'admin' : 'user';
    const result = db
      .prepare(
        `INSERT INTO users (email, password_hash, role, oauth_provider, oauth_subject, email_verified)
         VALUES (?, ?, ?, ?, ?, 1)`,
      )
      .run(email.toLowerCase(), unusablePasswordHash, role, provider, subject);
    return findUserById(Number(result.lastInsertRowid)) as UserRecord;
  }).immediate();
}

export function countUsers(): number {
  const row = getDb().prepare('SELECT COUNT(*) as count FROM users').get() as { count: number };
  return row.count;
}
