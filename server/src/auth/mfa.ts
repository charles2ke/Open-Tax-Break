/** Optional TOTP second factor: enrolment, verification, recovery codes and lockout. */

import crypto from 'crypto';
import { getDb } from '../db';
import { buildTotpUri, encodeBase32, generateTotpSecret, verifyTotpCode } from './totp';
import { UserRecord } from './userRepository';

const RECOVERY_CODE_COUNT = 10;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MIN_KEY_LENGTH = 32;
const SETUP_TTL_MS = 10 * 60 * 1000;

export class MfaError extends Error {
  readonly status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'MfaError';
    this.status = status;
  }
}

/**
 * Key that encrypts TOTP secrets at rest. It has no fallback, because losing an implicit key would
 * lock every enrolled user out of their authenticator.
 */
function getEncryptionKey(): Buffer {
  const configured = process.env.MFA_ENCRYPTION_KEY;
  if (!configured || configured.length < MIN_KEY_LENGTH) {
    throw new MfaError(
      'Two-factor sign-in is not available: the server needs MFA_ENCRYPTION_KEY ' +
        `(at least ${MIN_KEY_LENGTH} characters).`,
      503,
    );
  }
  return Buffer.from(crypto.hkdfSync('sha256', configured, '', 'tax-break-mfa', 32));
}

function encryptSecret(secret: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64')).join('.');
}

function decryptSecret(stored: string): string {
  const [iv, tag, encrypted] = stored.split('.').map((part) => Buffer.from(part, 'base64'));
  const key = getEncryptionKey();
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    throw new MfaError(
      'The authenticator secret cannot be read with the current MFA_ENCRYPTION_KEY. ' +
        'Use a recovery code instead.',
      503,
    );
  }
}

function hashRecoveryCode(code: string): string {
  return crypto.createHash('sha256').update(code).digest('hex');
}

function hashBinding(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Starts enrolment. The factor is not active until `enableMfa` confirms a code. */
export function beginMfaSetup(
  user: UserRecord,
  session: string,
): { secret: string; otpauthUri: string; challenge: string } {
  if (user.mfa_enabled) throw new MfaError('Two-factor sign-in is already on.', 409);
  const secret = generateTotpSecret();
  const challenge = crypto.randomBytes(32).toString('hex');
  const result = getDb()
    .prepare(
      `UPDATE users SET mfa_secret = ?, mfa_setup_session = ?, mfa_setup_challenge = ?,
         mfa_setup_expires = ? WHERE id = ? AND mfa_enabled = 0 AND token_version = ?
         AND password_hash = ?`,
    )
    .run(
      encryptSecret(secret),
      hashBinding(session),
      hashBinding(challenge),
      Date.now() + SETUP_TTL_MS,
      user.id,
      user.token_version,
      user.password_hash,
    );
  if (!result.changes) throw new MfaError('Your session or account changed. Please start again.', 401);
  return { secret, otpauthUri: buildTotpUri(secret, user.email), challenge };
}

/** Confirms enrolment and returns the recovery codes, which are shown only this once. */
export function enableMfa(
  user: UserRecord,
  code: string,
  session: string,
  challenge: string,
): string[] {
  if (user.mfa_enabled) throw new MfaError('Two-factor sign-in is already on.', 409);
  const db = getDb();
  const pending = db
    .prepare(
      `SELECT mfa_secret FROM users WHERE id = ? AND mfa_enabled = 0 AND token_version = ?
         AND password_hash = ? AND mfa_setup_session = ? AND mfa_setup_challenge = ?
         AND mfa_setup_expires > ?`,
    )
    .get(
      user.id,
      user.token_version,
      user.password_hash,
      hashBinding(session),
      hashBinding(challenge),
      Date.now(),
    ) as { mfa_secret: string | null } | undefined;
  if (!pending?.mfa_secret) throw new MfaError('Two-factor setup expired or changed. Please start again.');
  const step = verifyTotpCode(decryptSecret(pending.mfa_secret), code);
  if (step === undefined) throw new MfaError('That code is not correct. Try the next one shown.');

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    encodeBase32(crypto.randomBytes(10)),
  );
  const result = db
    .prepare(
      `UPDATE users SET mfa_enabled = 1, mfa_last_step = ?, mfa_recovery_codes = ?,
         mfa_failed_attempts = 0, mfa_locked_until = NULL, token_version = token_version + 1,
         mfa_setup_session = NULL, mfa_setup_challenge = NULL, mfa_setup_expires = NULL
       WHERE id = ? AND mfa_enabled = 0 AND token_version = ? AND password_hash = ?
         AND mfa_secret = ? AND mfa_setup_session = ? AND mfa_setup_challenge = ?
         AND mfa_setup_expires > ?`,
    )
    .run(
      step,
      JSON.stringify(codes.map(hashRecoveryCode)),
      user.id,
      user.token_version,
      user.password_hash,
      pending.mfa_secret,
      hashBinding(session),
      hashBinding(challenge),
      Date.now(),
    );
  if (!result.changes) throw new MfaError('Two-factor setup expired or changed. Please start again.');
  return codes;
}

/** Checks an authenticator or recovery code; throws when it is wrong or the account is locked. */
export function verifyMfaCode(user: UserRecord, input: string): void {
  const db = getDb();
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  const result = db.transaction(() => {
    const current = db.prepare(
      `SELECT * FROM users WHERE id = ? AND mfa_enabled = 1 AND token_version = ?
       AND password_hash = ? AND mfa_secret IS ?`,
    ).get(user.id, user.token_version, user.password_hash, user.mfa_secret) as UserRecord | undefined;
    if (!current) return 'changed';
    const now = Date.now();
    if ((current.mfa_locked_until ?? 0) > now) return 'locked';

    const recoveryHashes = JSON.parse(current.mfa_recovery_codes ?? '[]') as string[];
    const recoveryHash = hashRecoveryCode(code);
    if (recoveryHashes.includes(recoveryHash)) {
      db.prepare(
        `UPDATE users SET mfa_recovery_codes = ?, mfa_failed_attempts = 0, mfa_locked_until = NULL
         WHERE id = ?`,
      ).run(JSON.stringify(recoveryHashes.filter((hash) => hash !== recoveryHash)), user.id);
      return 'ok';
    }

    const step = current.mfa_secret
      ? verifyTotpCode(decryptSecret(current.mfa_secret), code, current.mfa_last_step)
      : undefined;
    if (step !== undefined) {
      db.prepare(
        `UPDATE users SET mfa_last_step = ?, mfa_failed_attempts = 0, mfa_locked_until = NULL
         WHERE id = ?`,
      ).run(step, user.id);
      return 'ok';
    }

    const attempts = current.mfa_failed_attempts + 1;
    const locked = attempts >= MAX_FAILED_ATTEMPTS;
    db.prepare('UPDATE users SET mfa_failed_attempts = ?, mfa_locked_until = ? WHERE id = ?').run(
      locked ? 0 : attempts,
      locked ? now + LOCKOUT_MS : null,
      user.id,
    );
    return 'incorrect';
  }).immediate();

  if (result === 'changed') throw new MfaError('Your session or account changed. Please start again.', 401);
  if (result === 'locked') throw new MfaError('Too many incorrect codes. Wait 15 minutes and try again.', 429);
  if (result === 'incorrect') throw new MfaError('That code is not correct.');
}

export function disableMfa(user: UserRecord, code: string): void {
  if (!user.mfa_enabled) throw new MfaError('Two-factor sign-in is already off.', 409);
  verifyMfaCode(user, code);
  const result = getDb()
    .prepare(
      `UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_recovery_codes = NULL,
         mfa_last_step = 0 WHERE id = ? AND mfa_enabled = 1 AND token_version = ?
         AND password_hash = ? AND mfa_secret IS ?`,
    )
    .run(user.id, user.token_version, user.password_hash, user.mfa_secret);
  if (!result.changes) throw new MfaError('Your session or account changed. Please start again.', 401);
}
