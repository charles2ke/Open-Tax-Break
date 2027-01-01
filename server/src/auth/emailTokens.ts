/** Single-use, expiring tokens sent by email. Only their hash is stored. */

import crypto from 'crypto';
import { getDb } from '../db';
import { resetPassword } from './userRepository';

export type EmailTokenPurpose = 'verifyEmail' | 'resetPassword';

const TTL_MS: Record<EmailTokenPurpose, number> = {
  verifyEmail: 24 * 60 * 60 * 1000,
  resetPassword: 60 * 60 * 1000,
};

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashEnrollmentBinding(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function clearEnrollmentBinding(binding: unknown): void {
  if (typeof binding !== 'string' || !/^[0-9a-f]{64}$/.test(binding)) return;
  getDb().prepare('UPDATE users SET enrollment_binding = NULL WHERE enrollment_binding = ?')
    .run(hashEnrollmentBinding(binding));
}

/** Issues a token, replacing any earlier one the user holds for the same purpose. */
export function issueEmailToken(userId: number, purpose: EmailTokenPurpose): string {
  const token = crypto.randomBytes(32).toString('hex');
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM email_tokens WHERE (user_id = ? AND purpose = ?) OR expires_at < ?').run(
      userId,
      purpose,
      Date.now(),
    );
    db.prepare(
      'INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)',
    ).run(hashToken(token), userId, purpose, Date.now() + TTL_MS[purpose]);
  })();
  return token;
}

/** Consumes a token and returns its user, or undefined when it is unknown, used or expired. */
export function consumeEmailToken(token: unknown, purpose: EmailTokenPurpose): number | undefined {
  if (typeof token !== 'string' || !token) return undefined;
  const row = getDb()
    .prepare('DELETE FROM email_tokens WHERE token_hash = ? AND purpose = ? RETURNING *')
    .get(hashToken(token), purpose) as { user_id: number; expires_at: number } | undefined;
  return row && row.expires_at >= Date.now() ? row.user_id : undefined;
}

type VerificationResult = 'invalid' | 'passwordRequired' | 'verified' | 'reclaimed';

export function verificationPasswordHash(token: unknown): string | undefined {
  if (typeof token !== 'string' || !token) return undefined;
  const row = getDb().prepare(
    `SELECT u.password_hash FROM email_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = ? AND t.purpose = 'verifyEmail' AND t.expires_at >= ?
       AND u.email_verified = 0`,
  ).get(hashToken(token), Date.now()) as { password_hash: string } | undefined;
  return row?.password_hash;
}

/**
 * Check the enrollment binding and consume the link in the same write transaction as the account
 * change. Legacy accounts have no binding and therefore always take the reclaim path.
 */
export function completeEmailVerification(
  token: unknown,
  binding: unknown,
  session: { userId: number; tokenVersion?: number } | undefined,
  passwordHash?: string,
): VerificationResult {
  if (typeof token !== 'string' || !token) return 'invalid';
  const db = getDb();
  return db.transaction((): VerificationResult => {
    const row = db.prepare(
      `SELECT u.id, u.email_verified, u.enrollment_binding, u.token_version
       FROM email_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.purpose = 'verifyEmail' AND t.expires_at >= ?`,
    ).get(hashToken(token), Date.now()) as {
      id: number; email_verified: number; enrollment_binding: string | null; token_version: number;
    } | undefined;
    if (!row || row.email_verified) return 'invalid';
    const bound = typeof binding === 'string' && /^[0-9a-f]{64}$/.test(binding) &&
      row.enrollment_binding !== null && hashEnrollmentBinding(binding) === row.enrollment_binding &&
      session?.userId === row.id && (session.tokenVersion ?? 0) === row.token_version;
    if (!bound && !passwordHash) return 'passwordRequired';
    const reclaim = passwordHash !== undefined;
    if (!reclaim) {
      db.prepare('UPDATE users SET email_verified = 1, enrollment_binding = NULL WHERE id = ?')
        .run(row.id);
    } else {
      resetPassword(row.id, passwordHash!);
    }
    db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(row.id);
    return reclaim ? 'reclaimed' : 'verified';
  }).immediate();
}

/** Reset and token consumption must commit or roll back together. */
export function completePasswordReset(token: unknown, passwordHash: string): boolean {
  const db = getDb();
  return db.transaction(() => {
    const userId = consumeEmailToken(token, 'resetPassword');
    if (userId === undefined) return false;
    resetPassword(userId, passwordHash);
    db.prepare('DELETE FROM email_tokens WHERE user_id = ?').run(userId);
    return true;
  }).immediate();
}
