import crypto from 'crypto';
import { Response, Router } from 'express';
import {
  clearEnrollmentBinding,
  completeEmailVerification,
  completePasswordReset,
  hashEnrollmentBinding,
  verificationPasswordHash,
} from '../auth/emailTokens';
import {
  AUTH_COOKIE_MAX_AGE_MS,
  AUTH_COOKIE_NAME,
  MFA_COOKIE_MAX_AGE_MS,
  MFA_COOKIE_NAME,
  signAuthToken,
  signMfaToken,
  verifyAuthToken,
  verifyMfaToken,
} from '../auth/jwt';
import { beginMfaSetup, disableMfa, enableMfa, MfaError, verifyMfaCode } from '../auth/mfa';
import { requireAuth } from '../auth/middleware';
import { hashPassword, verifyPassword } from '../auth/password';
import {
  countUsers,
  createUser,
  findOrCreateOAuthUser,
  findUserByEmail,
  findUserById,
  toPublicUser,
  UserRecord,
} from '../auth/userRepository';
import { isEmailConfigured, sendAccountEmail } from '../services/accountEmails';
import {
  OAuthError,
  buildAuthorizationUrl,
  exchangeCodeForProfile,
  isOAuthProviderName,
  listEnabledOAuthProviders,
} from '../services/oauthProviders';
import { ValidationError } from '../validation';

const EMAIL_REGEX = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{1,63}$/;
const MIN_PASSWORD_LENGTH = 8;
const ENROLLMENT_COOKIE_NAME = 'tax_break_enrollment';

function isValidEmail(email: string): boolean {
  if (email.length === 0 || email.length > 254) return false;
  return EMAIL_REGEX.test(email);
}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

const EMAIL_NOT_CONFIGURED =
  'Email delivery is not configured on this server, so no link was sent. Ask the administrator ' +
  'to set MAIL_PROVIDER.';

function assertPassword(password: unknown): asserts password is string {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new ValidationError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  }
}

function readCode(body: unknown): string {
  const code = (body as { code?: unknown } | undefined)?.code;
  if (typeof code !== 'string' || !code || code.length > 64) {
    throw new ValidationError('code is required');
  }
  return code;
}

function startSession(res: Response, user: UserRecord): void {
  const token = signAuthToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    tokenVersion: user.token_version,
  });
  res.cookie(AUTH_COOKIE_NAME, token, authCookieOptions());
}

function startMfaStep(res: Response, user: UserRecord): void {
  res.cookie(MFA_COOKIE_NAME, signMfaToken(user.id, user.token_version), {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    maxAge: MFA_COOKIE_MAX_AGE_MS,
  });
}

function findPendingMfaUser(token: unknown): UserRecord | undefined {
  if (typeof token !== 'string') return undefined;
  try {
    const payload = verifyMfaToken(token);
    const user = findUserById(payload.userId);
    return user?.mfa_enabled && user.token_version === payload.tokenVersion ? user : undefined;
  } catch {
    return undefined;
  }
}

function currentUser(id: number): UserRecord {
  return findUserById(id) as UserRecord;
}

export const authRouter = Router();

authRouter.post('/signup', async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || !isValidEmail(email)) {
      throw new ValidationError('A valid email address is required');
    }
    assertPassword(password);
    if (findUserByEmail(email)) {
      throw new ValidationError('An account with this email already exists');
    }

    // The very first registered account is granted the admin role so the admin config panel is
    // reachable without manual database access.
    const role = countUsers() === 0 ? 'admin' : 'user';
    const passwordHash = await hashPassword(password);
    const binding = crypto.randomBytes(32).toString('hex');
    const user = createUser(email, passwordHash, role, hashEnrollmentBinding(binding));
    clearEnrollmentBinding(req.cookies?.[ENROLLMENT_COOKIE_NAME]);
    sendAccountEmail(user, 'verifyEmail');

    startSession(res, user);
    res.cookie(ENROLLMENT_COOKIE_NAME, binding, authCookieOptions());
    res.status(201).json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      throw new ValidationError('email and password are required');
    }
    const user = findUserByEmail(email);
    const passwordMatches = user ? await verifyPassword(password, user.password_hash) : false;
    if (!user || !passwordMatches) {
      throw new ValidationError('Invalid email or password');
    }

    clearEnrollmentBinding(req.cookies?.[ENROLLMENT_COOKIE_NAME]);
    res.clearCookie(ENROLLMENT_COOKIE_NAME);
    if (user.mfa_enabled) {
      startMfaStep(res, user);
      res.json({ mfaRequired: true });
      return;
    }
    startSession(res, user);
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
});

/** Second sign-in step, after a password or OAuth sign-in to an account with two-factor on. */
authRouter.post('/mfa/verify', (req, res, next) => {
  try {
    const user = findPendingMfaUser(req.cookies?.[MFA_COOKIE_NAME]);
    if (!user) throw new MfaError('Your sign-in has expired. Please start again.', 401);
    verifyMfaCode(user, readCode(req.body));
    res.clearCookie(MFA_COOKIE_NAME);
    startSession(res, user);
    res.json({ user: toPublicUser(user) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/setup', requireAuth, async (req, res, next) => {
  try {
    const user = currentUser(req.user!.id);
    if (typeof req.body?.password !== 'string' ||
        !(await verifyPassword(req.body.password, user.password_hash))) {
      throw new MfaError('Your password is incorrect.', 401);
    }
    res.set('Cache-Control', 'no-store');
    res.json(beginMfaSetup(user, req.cookies[AUTH_COOKIE_NAME]));
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/enable', requireAuth, async (req, res, next) => {
  try {
    const user = currentUser(req.user!.id);
    if (typeof req.body?.password !== 'string' ||
        !(await verifyPassword(req.body.password, user.password_hash))) {
      throw new MfaError('Your password is incorrect.', 401);
    }
    const challenge = req.body?.challenge;
    if (typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge)) {
      throw new MfaError('Two-factor setup expired or changed. Please start again.');
    }
    const recoveryCodes = enableMfa(user, readCode(req.body), req.cookies[AUTH_COOKIE_NAME], challenge);
    // Enabling ends the other sessions, so this one needs a new cookie.
    const updatedUser = currentUser(req.user!.id);
    startSession(res, updatedUser);
    res.set('Cache-Control', 'no-store');
    res.json({ user: toPublicUser(updatedUser), recoveryCodes });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/mfa/disable', requireAuth, (req, res, next) => {
  try {
    disableMfa(currentUser(req.user!.id), readCode(req.body));
    res.json({ user: toPublicUser(currentUser(req.user!.id)) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/verify-email', async (req, res, next) => {
  try {
    const password = req.body?.password;
    let passwordHash: string | undefined;
    if (password !== undefined) {
      assertPassword(password);
      const oldHash = verificationPasswordHash(req.body?.token);
      if (!oldHash) throw new ValidationError('This confirmation link is invalid or has expired.');
      if (await verifyPassword(password, oldHash)) {
        throw new ValidationError('Choose a password different from the current password.');
      }
      passwordHash = await hashPassword(password);
    }
    let session;
    try {
      session = verifyAuthToken(req.cookies?.[AUTH_COOKIE_NAME]);
    } catch {
      // An absent or invalid session can still reclaim the account with a new password.
    }
    const result = completeEmailVerification(
      req.body?.token, req.cookies?.[ENROLLMENT_COOKIE_NAME], session, passwordHash,
    );
    if (result === 'invalid') {
      throw new ValidationError('This confirmation link is invalid or has expired.');
    }
    if (result === 'passwordRequired') {
      res.status(409).json({
        code: 'PASSWORD_REQUIRED',
        error: 'Choose a new password to confirm this address and secure the account.',
      });
      return;
    }
    res.clearCookie(ENROLLMENT_COOKIE_NAME);
    if (result === 'reclaimed') {
      res.clearCookie(AUTH_COOKIE_NAME);
      res.clearCookie(MFA_COOKIE_NAME);
    }
    res.json({
      message: result === 'reclaimed'
        ? 'Your email is confirmed and your account is secured. You can now log in.'
        : 'Your email address is confirmed.',
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/resend-verification', requireAuth, (req, res) => {
  if (req.user!.emailVerified) {
    res.json({ message: 'Your email address is already confirmed.' });
    return;
  }
  sendAccountEmail(req.user!, 'verifyEmail');
  res.json({
    message: isEmailConfigured() ? 'Check your inbox for the link.' : EMAIL_NOT_CONFIGURED,
  });
});

/** Answers the same way for unknown addresses, so it cannot be used to find accounts. */
authRouter.post('/forgot-password', (req, res, next) => {
  try {
    const email = req.body?.email;
    if (typeof email !== 'string' || !isValidEmail(email)) {
      throw new ValidationError('A valid email address is required');
    }
    const user = findUserByEmail(email);
    if (user) sendAccountEmail(user, 'resetPassword');
    res.json({
      message: isEmailConfigured()
        ? 'If an account uses this address, a reset link is on its way.'
        : EMAIL_NOT_CONFIGURED,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body ?? {};
    // Checked before the token is consumed, so a weak password does not waste the link.
    assertPassword(password);
    const passwordHash = await hashPassword(password);
    if (!completePasswordReset(token, passwordHash)) {
      throw new ValidationError('This reset link is invalid or has expired.');
    }
    res.clearCookie(AUTH_COOKIE_NAME);
    res.clearCookie(MFA_COOKIE_NAME);
    res.clearCookie(ENROLLMENT_COOKIE_NAME);
    res.json({ message: 'Your password has been changed. You can now log in.' });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', (req, res) => {
  clearEnrollmentBinding(req.cookies?.[ENROLLMENT_COOKIE_NAME]);
  res.clearCookie(AUTH_COOKIE_NAME);
  res.clearCookie(MFA_COOKIE_NAME);
  res.clearCookie(ENROLLMENT_COOKIE_NAME);
  res.status(204).send();
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

// --- OAuth sign-in ---

const OAUTH_STATE_COOKIE = 'tax_break_oauth_state';
const OAUTH_STATE_MAX_AGE_MS = 10 * 60 * 1000;

function authCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isProduction(),
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  };
}

/** Constant-time comparison of the state parameter with the value stored in the cookie. */
function statesMatch(expected: unknown, received: unknown): boolean {
  if (typeof expected !== 'string' || typeof received !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Lists the OAuth providers this server is configured for, so the UI can show the buttons. */
authRouter.get('/oauth/providers', (_req, res) => {
  res.json({ providers: listEnabledOAuthProviders() });
});

authRouter.get('/oauth/:provider/start', (req, res, next) => {
  try {
    const provider = req.params.provider;
    if (!isOAuthProviderName(provider)) {
      throw new OAuthError('Unknown sign-in provider.', 404);
    }
    const state = crypto.randomBytes(16).toString('hex');
    res.cookie(OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction(),
      maxAge: OAUTH_STATE_MAX_AGE_MS,
    });
    res.redirect(buildAuthorizationUrl(provider, state));
  } catch (err) {
    next(err);
  }
});

authRouter.get('/oauth/:provider/callback', async (req, res, next) => {
  try {
    const provider = req.params.provider;
    if (!isOAuthProviderName(provider)) {
      throw new OAuthError('Unknown sign-in provider.', 404);
    }
    const { code, state } = req.query;
    if (typeof code !== 'string' || !code) {
      throw new OAuthError('The sign-in was cancelled or returned no authorization code.');
    }
    if (!statesMatch(req.cookies?.[OAUTH_STATE_COOKIE], state)) {
      throw new OAuthError('The sign-in request could not be verified. Please try again.');
    }
    res.clearCookie(OAUTH_STATE_COOKIE);

    const profile = await exchangeCodeForProfile(provider, code);
    // OAuth accounts never sign in with a password, so an unguessable hash is stored instead.
    const unusablePasswordHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
    const user = findOrCreateOAuthUser(
      provider,
      profile.subject,
      profile.email,
      unusablePasswordHash,
    );

    const successUrl = process.env.OAUTH_SUCCESS_REDIRECT_URL ?? '/';
    if (user.mfa_enabled) {
      startMfaStep(res, user);
      res.redirect(`${successUrl}#mfa`);
      return;
    }
    startSession(res, user);
    res.redirect(successUrl);
  } catch (err) {
    next(err);
  }
});
