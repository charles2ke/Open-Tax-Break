const DEFAULT_HTTP_TIMEOUT_MS = 10_000;
const DEFAULT_SHUTDOWN_TIMEOUT_MS = 45_000;
const HTTP_REQUEST_RETRIES = 1;
const HTTP_RETRY_DELAY_MS = 250;
const EFILING_OUTBOUND_REQUESTS = 2;
const MAX_NODE_TIMEOUT_MS = 2_147_483_647;
const MAX_HTTP_TIMEOUT_MS = Math.floor(
  (MAX_NODE_TIMEOUT_MS - EFILING_OUTBOUND_REQUESTS * HTTP_RETRY_DELAY_MS) /
    (EFILING_OUTBOUND_REQUESTS * (HTTP_REQUEST_RETRIES + 1)),
);

function positiveEnvNumber(name: string, fallback: number, max: number): number {
  const value = Number(process.env[name]);
  if (!Number.isFinite(value) || value <= 0) return fallback;
  if (value > max) {
    throw new RangeError(`${name} must not exceed ${max} milliseconds`);
  }
  return value;
}

export function getShutdownTimeoutMs(): number {
  const httpTimeoutMs = positiveEnvNumber(
    'HTTP_TIMEOUT_MS',
    DEFAULT_HTTP_TIMEOUT_MS,
    MAX_HTTP_TIMEOUT_MS,
  );
  const requestBudgetMs =
    EFILING_OUTBOUND_REQUESTS *
    ((HTTP_REQUEST_RETRIES + 1) * httpTimeoutMs + HTTP_RETRY_DELAY_MS);
  const timeoutMs = positiveEnvNumber(
    'SHUTDOWN_TIMEOUT_MS',
    DEFAULT_SHUTDOWN_TIMEOUT_MS,
    MAX_NODE_TIMEOUT_MS,
  );

  return Math.max(timeoutMs, requestBudgetMs);
}
