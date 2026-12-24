import { Router } from 'express';
import { z } from 'zod';
import { authRouter } from '../modules/auth/auth.routes';
import { studentsRouter } from '../modules/students/students.routes';
import { academicsRouter } from '../modules/academics/academics.routes';
import { coursesRouter } from '../modules/courses/courses.routes';
import { lessonsRouter } from '../modules/lessons/lessons.routes';
import { notesRouter } from '../modules/notes/notes.routes';
import { documentsRouter } from '../modules/documents/documents.routes';
import { paymentsRouter } from '../modules/payments/payments.routes';
import { purchasesRouter } from '../modules/purchases/purchases.routes';
import { questionBankRouter } from '../modules/question-bank/question-bank.routes';
import { quizzesRouter } from '../modules/quizzes/quizzes.routes';
import { testSeriesRouter } from '../modules/test-series/test-series.routes';
import { examinationsRouter } from '../modules/examinations/examinations.routes';
import { resultsRouter } from '../modules/results/results.routes';
import { assignmentsRouter } from '../modules/assignments/assignments.routes';
import { analyticsRouter } from '../modules/analytics/analytics.routes';
import { notificationsRouter } from '../modules/notifications/notifications.routes';
import { securityRouter } from '../modules/security/security.routes';
import { jobsRouter } from '../modules/jobs/jobs.routes';
import { adminRouter } from '../modules/admin/admin.routes';
import { chatRouter } from '../modules/chat/chat.routes';
import { mediaRouter } from '../modules/media/media.routes';
import { referralsRouter } from '../modules/referrals/referrals.routes';
import { invalidateCatalogOnAdminWrite, publicResponseCache } from '../middleware/cache';
import { authRateLimiter } from '../middleware/rateLimit';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { reportProductionError } from '../services/error-alert.service';

export const apiV1Router = Router();

const clientErrorSchema = z.object({
  message: z.string().trim().min(1).max(500),
  path: z.string().trim().max(240).optional(),
  digest: z.string().trim().max(80).optional(),
});

apiV1Router.get('/health', (_req, res) => {
  res.json({ success: true, data: { status: 'ok', version: 'v1', timestamp: new Date().toISOString() } });
});

// Public Android APK latest version check for in-app update prompts
apiV1Router.get('/app-version', publicResponseCache(300, 600), (_req, res) => {
  res.json({
    success: true,
    data: {
      latestVersionCode: env.APK_LATEST_VERSION_CODE,
      latestVersionName: env.APK_LATEST_VERSION_NAME,
      minVersionCode: env.APK_MIN_VERSION_CODE,
      downloadUrl: env.APK_DOWNLOAD_URL,
      releaseNotes: env.APK_RELEASE_NOTES,
    },
  });
});

// Rate-limited client crash/error reporter for Next.js error boundaries
apiV1Router.post('/telemetry/client-error', authRateLimiter, (req, res) => {
  const parsed = clientErrorSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: { code: 'INVALID_TELEMETRY', message: 'Invalid error report payload' },
    });
  }
  void reportProductionError({
    source: 'CLIENT_RUNTIME',
    message: parsed.data.message,
    path: parsed.data.path || '/',
    digest: parsed.data.digest,
    userAgent: req.headers['user-agent'],
  });
  return res.status(202).json({ success: true, data: { recorded: true } });
});

// Lightweight DB connectivity & Supabase keepalive probe (prevents 7-day free-tier auto-pause)
apiV1Router.get('/health/db', async (_req, res) => {
  try {
    const { error } = await supabaseAdmin.from('platform_settings').select('key').limit(1);
    if (error) {
      return res.status(503).json({ success: false, error: { code: 'DB_UNAVAILABLE', message: error.message } });
    }
    return res.json({
      success: true,
      data: { status: 'ok', database: 'connected', timestamp: new Date().toISOString() },
    });
  } catch (err) {
    return res.status(503).json({
      success: false,
      error: { code: 'DB_UNAVAILABLE', message: err instanceof Error ? err.message : 'Database ping failed' },
    });
  }
});

apiV1Router.use('/auth', authRouter);
apiV1Router.use('/students', studentsRouter);
apiV1Router.use('/academics', publicResponseCache(300, 600), academicsRouter);
apiV1Router.use('/courses', publicResponseCache(60, 120), coursesRouter);
apiV1Router.use('/lessons', lessonsRouter);
apiV1Router.use('/notes', publicResponseCache(60, 120), notesRouter);
apiV1Router.use('/documents', documentsRouter);
apiV1Router.use('/payments', paymentsRouter);
apiV1Router.use('/purchases', purchasesRouter);
apiV1Router.use('/question-bank', questionBankRouter);
apiV1Router.use('/quizzes', quizzesRouter);
apiV1Router.use('/test-series', publicResponseCache(60, 120), testSeriesRouter);
apiV1Router.use('/exams', examinationsRouter);
apiV1Router.use('/results', resultsRouter);
apiV1Router.use('/assignments', assignmentsRouter);
apiV1Router.use('/analytics', analyticsRouter);
apiV1Router.use('/notifications', notificationsRouter);
apiV1Router.use('/security', securityRouter);
apiV1Router.use('/jobs', jobsRouter);
apiV1Router.use('/chat', chatRouter);
apiV1Router.use('/media', mediaRouter);
apiV1Router.use('/referrals', referralsRouter);
apiV1Router.use('/admin', invalidateCatalogOnAdminWrite, adminRouter);
