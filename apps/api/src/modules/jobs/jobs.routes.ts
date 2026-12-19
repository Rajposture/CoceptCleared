import crypto from 'crypto';
import { Router } from 'express';
import { env } from '../../config/env';
import { Errors } from '../../utils/errors';
import { processPendingBackgroundJobs } from '../../services/jobs.service';
import { sendSuccess } from '../../utils/response';

export const jobsRouter = Router();

jobsRouter.post('/run', async (req, res, next) => {
  try {
    const secret = String(req.headers['x-job-secret'] || '');
    const a = Buffer.from(secret);
    const b = Buffer.from(env.JOB_SECRET);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return next(Errors.unauthorized('Invalid background job runner secret'));
    }

    const summary = await processPendingBackgroundJobs();
    return sendSuccess(res, summary, 'Background jobs executed');
  } catch (err) {
    return next(err);
  }
});
