import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetDbForTests } from '../src/db';

describe('app operational and security defaults', () => {
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;

  beforeEach(() => {
    process.env.DB_PATH = ':memory:';
    resetDbForTests();
    server = createApp().listen(0);
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    resetDbForTests();
    delete process.env.DB_PATH;
  });

  it('reports database readiness and sends baseline security headers', async () => {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP port');

    const response = await fetch(`http://127.0.0.1:${address.port}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-frame-options')).toBe('DENY');
    expect(response.headers.get('x-powered-by')).toBeNull();
  });
});
