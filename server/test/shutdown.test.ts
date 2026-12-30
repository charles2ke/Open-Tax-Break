import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getShutdownTimeoutMs } from '../src/shutdown';

const MAX_NODE_TIMEOUT_MS = 2_147_483_647;
const MAX_HTTP_TIMEOUT_MS = Math.floor((MAX_NODE_TIMEOUT_MS - 500) / 4);

let originalHttpTimeout: string | undefined;
let originalShutdownTimeout: string | undefined;

beforeEach(() => {
  originalHttpTimeout = process.env.HTTP_TIMEOUT_MS;
  originalShutdownTimeout = process.env.SHUTDOWN_TIMEOUT_MS;
});

afterEach(() => {
  if (originalHttpTimeout === undefined) delete process.env.HTTP_TIMEOUT_MS;
  else process.env.HTTP_TIMEOUT_MS = originalHttpTimeout;
  if (originalShutdownTimeout === undefined) delete process.env.SHUTDOWN_TIMEOUT_MS;
  else process.env.SHUTDOWN_TIMEOUT_MS = originalShutdownTimeout;
});

describe('getShutdownTimeoutMs', () => {
  it('uses the default deadline when no override is set', () => {
    delete process.env.HTTP_TIMEOUT_MS;
    delete process.env.SHUTDOWN_TIMEOUT_MS;

    expect(getShutdownTimeoutMs()).toBe(45_000);
  });

  it('preserves the full token and filing request retry budget', () => {
    process.env.HTTP_TIMEOUT_MS = '30000';
    process.env.SHUTDOWN_TIMEOUT_MS = '10000';

    expect(getShutdownTimeoutMs()).toBe(120_500);
  });

  it('accepts a configured deadline longer than the request budget', () => {
    process.env.HTTP_TIMEOUT_MS = '10000';
    process.env.SHUTDOWN_TIMEOUT_MS = '90000';

    expect(getShutdownTimeoutMs()).toBe(90_000);
  });

  it('keeps the largest allowed HTTP timeout budget within the Node timer limit', () => {
    process.env.HTTP_TIMEOUT_MS = String(MAX_HTTP_TIMEOUT_MS);
    delete process.env.SHUTDOWN_TIMEOUT_MS;

    expect(getShutdownTimeoutMs()).toBe(MAX_HTTP_TIMEOUT_MS * 4 + 500);
    expect(getShutdownTimeoutMs()).toBeLessThanOrEqual(MAX_NODE_TIMEOUT_MS);
  });

  it('rejects an HTTP timeout whose full request budget overflows a Node timer', () => {
    process.env.HTTP_TIMEOUT_MS = String(MAX_HTTP_TIMEOUT_MS + 1);
    delete process.env.SHUTDOWN_TIMEOUT_MS;

    expect(() => getShutdownTimeoutMs()).toThrow(RangeError);
  });

  it('accepts the largest Node timer value as a shutdown timeout', () => {
    delete process.env.HTTP_TIMEOUT_MS;
    process.env.SHUTDOWN_TIMEOUT_MS = String(MAX_NODE_TIMEOUT_MS);

    expect(getShutdownTimeoutMs()).toBe(MAX_NODE_TIMEOUT_MS);
  });

  it('rejects a shutdown timeout that overflows a Node timer', () => {
    delete process.env.HTTP_TIMEOUT_MS;
    process.env.SHUTDOWN_TIMEOUT_MS = String(MAX_NODE_TIMEOUT_MS + 1);

    expect(() => getShutdownTimeoutMs()).toThrow(RangeError);
  });
});
