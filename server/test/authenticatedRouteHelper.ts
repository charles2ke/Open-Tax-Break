import { createApp } from '../src/app';
import { AUTH_COOKIE_NAME, signAuthToken } from '../src/auth/jwt';
import { createUser } from '../src/auth/userRepository';
import { resetDbForTests } from '../src/db';

export async function startAuthenticatedApp() {
  const previousDbPath = process.env.DB_PATH;
  process.env.DB_PATH = ':memory:';
  resetDbForTests();
  const user = createUser('route-test@example.com', 'unused');
  const token = signAuthToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    tokenVersion: user.token_version,
  });
  const server = createApp().listen(0);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');
  const base = `http://127.0.0.1:${address.port}`;
  const initial = await fetch(`${base}/api/config/FY2026-27`);
  const cookies = initial.headers.getSetCookie().map((cookie) => cookie.split(';')[0]);
  const csrf = cookies.find((cookie) => cookie.startsWith('tax_break_csrf='))?.split('=')[1];
  if (!csrf) throw new Error('Expected a CSRF cookie');
  const sessionCookies = cookies.join('; ');
  const authCookie = `${AUTH_COOKIE_NAME}=${token}`;

  return {
    user,
    request(
      path: string,
      options: { method?: string; body?: unknown; authenticated?: boolean } = {},
    ) {
      return fetch(`${base}${path}`, {
        method: options.method ?? 'GET',
        headers: {
          cookie: [sessionCookies, options.authenticated === false ? '' : authCookie]
            .filter(Boolean)
            .join('; '),
          'x-csrf-token': decodeURIComponent(csrf),
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
    },
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
      resetDbForTests();
      if (previousDbPath === undefined) delete process.env.DB_PATH;
      else process.env.DB_PATH = previousDbPath;
    },
  };
}
