import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const resultsRouter = Router();

resultsRouter.get('/my-results', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('test_results')
      .select('*, tests(title, exam_type)')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

// Answer keys & explanations are strictly revealed ONLY after attempt submission
resultsRouter.get('/attempts/:id/result', requireAuth, async (req, res, next) => {
  try {
    const { data: attempt } = await supabaseAdmin
      .from('test_attempts')
      .select('*')
      .eq('id', req.params.id)
      .single();

    if (!attempt) return next(Errors.notFound('Attempt not found'));
    if (attempt.user_id !== req.user!.id && req.user!.role !== 'ADMIN') {
      return next(Errors.forbidden());
    }
    if (attempt.status === 'IN_PROGRESS') {
      return next(Errors.forbidden('Answer keys and results are locked until the examination is submitted.'));
    }

    const [{ data: result }, { data: responses }] = await Promise.all([
      supabaseAdmin.from('test_results').select('*, tests(title, exam_type)').eq('attempt_id', attempt.id).single(),
      supabaseAdmin
        .from('attempt_responses')
        .select('question_id, display_order, question_snapshot, answer_key_snapshot, selected_options, numerical_response, is_correct, marks_awarded')
        .eq('attempt_id', attempt.id)
        .order('display_order', { ascending: true }),
    ]);

    return sendSuccess(res, {
      attempt,
      result,
      answerReview: responses ?? [],
    });
  } catch (err) {
    return next(err);
  }
});
