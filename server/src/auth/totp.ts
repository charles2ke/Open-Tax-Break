/** Time-based one-time passwords (RFC 6238): SHA-1, six digits, 30-second steps. */

import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;
/** Steps accepted either side of the current one, to allow for clock drift. */
const DRIFT_STEPS = 1;

export function encodeBase32(bytes: Buffer): string {
  let bits = '';
  for (const byte of bytes) bits += byte.toString(2).padStart(8, '0');
  let encoded = '';
  for (let i = 0; i < bits.length; i += 5) {
    encoded += BASE32_ALPHABET[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)];
  }
  return encoded;
}

export function decodeBase32(value: string): Buffer {
  let bits = '';
  for (const char of value) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 value');
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

function codeForStep(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const digest = crypto.createHmac('sha1', decodeBase32(secret)).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS;
  return value.toString().padStart(DIGITS, '0');
}

export function generateTotpCode(secret: string, now = Date.now()): string {
  return codeForStep(secret, Math.floor(now / 1000 / STEP_SECONDS));
}

/**
 * Returns the time step the code belongs to, or undefined when it is wrong. Steps up to
 * `lastUsedStep` are rejected so a code that was observed cannot be replayed.
 */
export function verifyTotpCode(
  secret: string,
  code: string,
  lastUsedStep = 0,
  now = Date.now(),
): number | undefined {
  if (!/^\d{6}$/.test(code)) return undefined;
  const current = Math.floor(now / 1000 / STEP_SECONDS);
  for (let step = current - DRIFT_STEPS; step <= current + DRIFT_STEPS; step += 1) {
    if (step <= lastUsedStep) continue;
    if (crypto.timingSafeEqual(Buffer.from(codeForStep(secret, step)), Buffer.from(code))) {
      return step;
    }
  }
  return undefined;
}

export function buildTotpUri(secret: string, email: string): string {
  const issuer = 'Tax Break';
  const label = encodeURIComponent(`${issuer}:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`;
}
