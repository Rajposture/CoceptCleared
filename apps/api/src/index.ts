import { createApp } from './app';
import { env } from './config/env';
import { logger } from './middleware/requestLogger';
import { runSmartStorageCleanup } from './services/storage.service';

const app = createApp();

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ConceptCleared JEE LMS API server running');

  // Automatic zero-cost background storage & DB hygiene sweeps (never blocks shutdown or tests)
  if (env.NODE_ENV !== 'test') {
    const runSweep = (deep: boolean) => {
      void runSmartStorageCleanup({
        forceAllGenerated: false,
        purgeExpiredChat: true,
        pruneLogs: deep,
        pruneAbandonedOrders: deep,
        purgeSupersededVersions: deep,
        limit: deep ? 100 : 50,
      })
        .then((res) => {
          const totalCleaned =
            res.purgedGeneratedFiles +
            res.purgedTempFiles +
            res.purgedChatMessages +
            res.purgedChatImages +
            res.prunedLogRows +
            res.purgedAbandonedOrders +
            res.purgedSupersededVersions;
          if (totalCleaned > 0) {
            logger.info({ deep, ...res }, 'Automated storage & database cleanup completed');
          }
        })
        .catch((err) => logger.warn({ err, deep }, 'Scheduled storage cleanup skipped'));
    };

    // Initial deep hygiene sweep 60s after boot, then every 6 hours
    const bootTimer = setTimeout(() => runSweep(true), 60 * 1000);
    bootTimer.unref();

    const deepTimer = setInterval(() => runSweep(true), 6 * 60 * 60 * 1000);
    deepTimer.unref();

    // Fast expired PDF cache + 7-day chat sweep every 30 minutes
    const fastTimer = setInterval(() => runSweep(false), 30 * 60 * 1000);
    fastTimer.unref();
  }
});
