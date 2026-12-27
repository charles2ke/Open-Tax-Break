import { createApp } from './app';
import { closeDb } from './db';
import { logger } from './services/logger';

const PORT = process.env.PORT ? Number(process.env.PORT) : 4000;

const app = createApp();

const server = app.listen(PORT, () => {
  logger.info('server.listening', { port: PORT });
});

let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  const timeout = setTimeout(() => {
    logger.error('server.shutdown_timeout');
    process.exit(1);
  }, 10_000);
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
