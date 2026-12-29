/** Optional TOTP second factor: enrolment, verification, recovery codes and lockout. */

import crypto from 'crypto';
import { getDb } from '../db';
import { buildTotpUri, encodeBase32, generateTotpSecret, verifyTotpCode } from './totp';
import { UserRecord } from './userRepository';

const RECOVERY_CODE_COUNT = 10;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const MIN_KEY_LENGTH = 32;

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

/** Starts enrolment. The factor is not active until `enableMfa` confirms a code. */
export function beginMfaSetup(user: UserRecord): { secret: string; otpauthUri: string } {
  if (user.mfa_enabled) throw new MfaError('Two-factor sign-in is already on.', 409);
  const secret = generateTotpSecret();
  getDb().prepare('UPDATE users SET mfa_secret = ? WHERE id = ?').run(encryptSecret(secret), user.id);
  return { secret, otpauthUri: buildTotpUri(secret, user.email) };
}

/** Confirms enrolment and returns the recovery codes, which are shown only this once. */
export function enableMfa(user: UserRecord, code: string): string[] {
  if (user.mfa_enabled) throw new MfaError('Two-factor sign-in is already on.', 409);
  if (!user.mfa_secret) throw new MfaError('Start the two-factor setup first.');
  const step = verifyTotpCode(decryptSecret(user.mfa_secret), code);
  if (step === undefined) throw new MfaError('That code is not correct. Try the next one shown.');

  const codes = Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    encodeBase32(crypto.randomBytes(10)),
  );
  getDb()
    .prepare(
      `UPDATE users SET mfa_enabled = 1, mfa_last_step = ?, mfa_recovery_codes = ?,
         mfa_failed_attempts = 0, mfa_locked_until = NULL, token_version = token_version + 1
       WHERE id = ?`,
    )
    .run(step, JSON.stringify(codes.map(hashRecoveryCode)), user.id);
  return codes;
}

/** Checks an authenticator or recovery code; throws when it is wrong or the account is locked. */
export function verifyMfaCode(user: UserRecord, input: string): void {
  const db = getDb();
  if ((user.mfa_locked_until ?? 0) > Date.now()) {
    throw new MfaError('Too many incorrect codes. Wait 15 minutes and try again.', 429);
  }

  const code = input.replace(/[\s-]/g, '').toUpperCase();
  const recoveryHashes = JSON.parse(user.mfa_recovery_codes ?? '[]') as string[];
  const recoveryHash = hashRecoveryCode(code);
  if (recoveryHashes.includes(recoveryHash)) {
    db.prepare(
      `UPDATE users SET mfa_recovery_codes = ?, mfa_failed_attempts = 0, mfa_locked_until = NULL
       WHERE id = ?`,
    ).run(JSON.stringify(recoveryHashes.filter((hash) => hash !== recoveryHash)), user.id);
    return;
  }

  const step = user.mfa_secret
    ? verifyTotpCode(decryptSecret(user.mfa_secret), code, user.mfa_last_step)
    : undefined;
  if (step !== undefined) {
    db.prepare(
      `UPDATE users SET mfa_last_step = ?, mfa_failed_attempts = 0, mfa_locked_until = NULL
       WHERE id = ?`,
    ).run(step, user.id);
    return;
  }

  const attempts = user.mfa_failed_attempts + 1;
  const locked = attempts >= MAX_FAILED_ATTEMPTS;
  db.prepare('UPDATE users SET mfa_failed_attempts = ?, mfa_locked_until = ? WHERE id = ?').run(
    locked ? 0 : attempts,
    locked ? Date.now() + LOCKOUT_MS : null,
    user.id,
  );
  throw new MfaError('That code is not correct.');
}

export function disableMfa(user: UserRecord, code: string): void {
  if (!user.mfa_enabled) throw new MfaError('Two-factor sign-in is already off.', 409);
  verifyMfaCode(user, code);
  getDb()
    .prepare(
      `UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_recovery_codes = NULL,
         mfa_last_step = 0 WHERE id = ?`,
    )
    .run(user.id);
}
