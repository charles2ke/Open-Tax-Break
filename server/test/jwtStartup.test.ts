import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  createApp: vi.fn(),
  listen: vi.fn(),
  closeDb: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

vi.mock('../src/app', () => ({ createApp: mocks.createApp }));
vi.mock('../src/db', () => ({ closeDb: mocks.closeDb }));
vi.mock('../src/services/logger', () => ({
  logger: { info: mocks.info, warn: mocks.warn, error: mocks.error },
}));

let originalSigint: ReturnType<typeof process.listeners>;
let originalSigterm: ReturnType<typeof process.listeners>;

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.createApp.mockReturnValue({ listen: mocks.listen });
  mocks.listen.mockReturnValue({ close: vi.fn() });
  originalSigint = process.listeners('SIGINT');
  originalSigterm = process.listeners('SIGTERM');
});

afterEach(() => {
  for (const [signal, original] of [
    ['SIGINT', originalSigint],
    ['SIGTERM', originalSigterm],
  ] as const) {
    for (const listener of process.listeners(signal)) {
      if (!original.includes(listener)) process.removeListener(signal, listener as () => void);
    }
  }
  vi.unstubAllEnvs();
});

describe('JWT startup validation', () => {
  it.each([undefined, '', 'short-secret'])(
    'rejects production startup before creating or listening on the app with secret %s',
    async (secret) => {
      vi.stubEnv('NODE_ENV', 'production');
      vi.stubEnv('JWT_SECRET', secret);

      await expect(import('../src/index')).rejects.toThrow(
        'JWT_SECRET environment variable must be set (min 16 characters) in production',
      );
      expect(mocks.createApp).not.toHaveBeenCalled();
      expect(mocks.listen).not.toHaveBeenCalled();
    },
  );

  it('starts in production with a 16-character secret and signs verifiable tokens', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', '1234567890123456');

    await import('../src/index');
    expect(mocks.createApp).toHaveBeenCalledOnce();
    expect(mocks.listen).toHaveBeenCalledOnce();

    const { signAuthToken, verifyAuthToken } = await import('../src/auth/jwt');
    const payload = { userId: 1, email: 'user@example.com', role: 'user' as const };
    expect(verifyAuthToken(signAuthToken(payload))).toMatchObject(payload);
  });

  it('preserves lazy, stable ephemeral secrets for development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('JWT_SECRET', '');

    await import('../src/index');
    expect(mocks.listen).toHaveBeenCalledOnce();
    expect(mocks.warn).not.toHaveBeenCalled();

    const { signAuthToken, verifyAuthToken } = await import('../src/auth/jwt');
    const payload = { userId: 1, email: 'user@example.com', role: 'user' as const };
    const token = signAuthToken(payload);
    vi.stubEnv('JWT_SECRET', 'short-secret');
    expect(verifyAuthToken(token)).toMatchObject(payload);
    expect(mocks.warn).toHaveBeenCalledOnce();
    expect(mocks.warn).toHaveBeenCalledWith('auth.ephemeral_jwt_secret');
  });

  it('uses a configured secret in development', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('JWT_SECRET', 'development-secret');

    await import('../src/index');
    const { signAuthToken, verifyAuthToken } = await import('../src/auth/jwt');
    const token = signAuthToken({ userId: 1, email: 'user@example.com', role: 'user' });
    vi.stubEnv('JWT_SECRET', 'another-development-secret');
    expect(() => verifyAuthToken(token)).toThrow();
    expect(mocks.warn).not.toHaveBeenCalled();
  });
});
