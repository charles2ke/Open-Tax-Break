import { createApp } from './app';
import { validateJwtSecret } from './auth/jwt';
import { closeDb } from './db';
import { logger } from './services/logger';
import { getShutdownTimeoutMs } from './shutdown';

const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;

validateJwtSecret();
const shutdownTimeoutMs = getShutdownTimeoutMs();
const app = createApp();

const server = app.listen(PORT, () => {
  logger.info('server.listening', { port: PORT });
});

let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  const timeout = setTimeout(() => {
    logger.error('server.shutdown_timeout', { timeoutMs: shutdownTimeoutMs });
    process.exit(1);
  }, shutdownTimeoutMs);
  timeout.unref();
  server.close((error) => {
    clearTimeout(timeout);
    if (error) {
      logger.error('server.shutdown_failed', { message: error.message });
      process.exitCode = 1;
    }
    closeDb();
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
