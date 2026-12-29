/** Single-use, expiring tokens sent by email. Only their hash is stored. */

import crypto from 'crypto';
import { getDb } from '../db';

export type EmailTokenPurpose = 'verifyEmail' | 'resetPassword';

const TTL_MS: Record<EmailTokenPurpose, number> = {
  verifyEmail: 24 * 60 * 60 * 1000,
  resetPassword: 60 * 60 * 1000,
};

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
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
