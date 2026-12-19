import { createApp } from './app';
import { env } from './config/env';
import { logger } from './middleware/requestLogger';
import { runSmartStorageCleanup } from './services/storage.service';

const app = createApp();

app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ConceptCleared JEE LMS API server running');

  // Automatic zero-cost background storage sweep every 30 minutes
  if (env.NODE_ENV !== 'test') {
    const cleanupTimer = setInterval(() => {
      void runSmartStorageCleanup({ forceAllGenerated: false, limit: 50 })
        .then((res) => {
          if (res.purgedGeneratedFiles > 0 || res.purgedTempFiles > 0) {
            logger.info(res, 'Smart storage cleanup reclaimed Supabase Storage');
          }
        })
        .catch((err) => logger.warn({ err }, 'Scheduled smart storage cleanup skipped'));
    }, 30 * 60 * 1000);
    cleanupTimer.unref();
  }
});
