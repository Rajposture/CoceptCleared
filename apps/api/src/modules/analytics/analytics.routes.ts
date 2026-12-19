import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { getStudentAnalyticsOverview } from '../../services/analytics.service';
import { sendSuccess } from '../../utils/response';

export const analyticsRouter = Router();

analyticsRouter.get('/overview', requireAuth, async (req, res, next) => {
  try {
    const overview = await getStudentAnalyticsOverview(req.user!.id);
    return sendSuccess(res, overview);
  } catch (err) {
    return next(err);
  }
});

analyticsRouter.get('/subjects', requireAuth, async (req, res, next) => {
  try {
    const overview = await getStudentAnalyticsOverview(req.user!.id);
    return sendSuccess(res, overview.subjectAccuracy);
  } catch (err) {
    return next(err);
  }
});

analyticsRouter.get('/topics', requireAuth, async (req, res, next) => {
  try {
    const overview = await getStudentAnalyticsOverview(req.user!.id);
    return sendSuccess(res, overview.weakTopics);
  } catch (err) {
    return next(err);
  }
});
