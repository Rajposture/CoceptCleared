import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { markReviewSchema, saveAttemptAnswerSchema } from '../../validators/exams.schema';
import { finalizeExamAttempt, saveAttemptAnswer, startExamAttempt } from '../../services/exam.service';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const examinationsRouter = Router();

examinationsRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('tests')
      .select('id, test_series_id, programme_id, title, exam_type, duration_minutes, total_marks, instructions, is_free, scheduled_at, status')
      .eq('status', 'PUBLISHED')
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

examinationsRouter.post('/:id/start', requireAuth, async (req, res, next) => {
  try {
    const payload = await startExamAttempt(req.user!.id, req.params.id, req.user!.role);
    return sendSuccess(res, payload, 'Examination started', 201);
  } catch (err) {
    return next(err);
  }
});

examinationsRouter.patch(
  '/attempts/:id/save-answer',
  requireAuth,
  validateBody(saveAttemptAnswerSchema),
  async (req, res, next) => {
    try {
      const updated = await saveAttemptAnswer({
        attemptId: req.params.id,
        userId: req.user!.id,
        questionId: req.body.questionId,
        selectedOptions: req.body.selectedOptions,
        numericalResponse: req.body.numericalResponse,
        isMarkedForReview: req.body.isMarkedForReview,
        timeSpentDeltaSeconds: req.body.timeSpentDeltaSeconds,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  }
);

examinationsRouter.post(
  '/attempts/:id/mark-review',
  requireAuth,
  validateBody(markReviewSchema),
  async (req, res, next) => {
    try {
      const { data: current } = await supabaseAdmin
        .from('attempt_responses')
        .select('selected_options, numerical_response')
        .eq('attempt_id', req.params.id)
        .eq('question_id', req.body.questionId)
        .single();

      const updated = await saveAttemptAnswer({
        attemptId: req.params.id,
        userId: req.user!.id,
        questionId: req.body.questionId,
        selectedOptions: current?.selected_options ?? [],
        numericalResponse: current?.numerical_response ?? null,
        isMarkedForReview: req.body.isMarkedForReview,
        timeSpentDeltaSeconds: 0,
      });
      return sendSuccess(res, updated);
    } catch (err) {
      return next(err);
    }
  }
);

examinationsRouter.post('/attempts/:id/submit', requireAuth, async (req, res, next) => {
  try {
    const result = await finalizeExamAttempt(req.params.id, req.user!.id, false);
    return sendSuccess(res, result, 'Examination submitted and evaluated');
  } catch (err) {
    return next(err);
  }
});

examinationsRouter.get('/attempts/:id/status', requireAuth, async (req, res, next) => {
  try {
    const { data: attempt } = await supabaseAdmin
      .from('test_attempts')
      .select('id, test_id, status, started_at, must_submit_by, submitted_at')
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id)
      .single();

    if (!attempt) return next(Errors.notFound('Attempt not found'));
    const remainingSeconds = Math.max(
      0,
      Math.floor((new Date(attempt.must_submit_by).getTime() - Date.now()) / 1000)
    );
    return sendSuccess(res, { ...attempt, serverRemainingSeconds: remainingSeconds });
  } catch (err) {
    return next(err);
  }
});
