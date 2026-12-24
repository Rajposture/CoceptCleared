import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { assertValidUuid } from '../../utils/sanitize';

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

// Mistake Notebook: collects unique incorrect questions ONLY from the student's SUBMITTED / AUTO_SUBMITTED attempts
resultsRouter.get('/mistakes', requireAuth, async (req, res, next) => {
  try {
    const { data: attempts, error: attErr } = await supabaseAdmin
      .from('test_attempts')
      .select('id, test_id, submitted_at, tests(title)')
      .eq('user_id', req.user!.id)
      .in('status', ['SUBMITTED', 'AUTO_SUBMITTED'])
      .order('submitted_at', { ascending: false })
      .limit(30);

    if (attErr) return next(attErr);
    const attemptRows = attempts ?? [];
    if (attemptRows.length === 0) {
      return sendSuccess(res, []);
    }

    const attemptMap = new Map(
      attemptRows.map((a) => {
        const testObj = Array.isArray(a.tests) ? a.tests[0] : a.tests;
        return [
          a.id as string,
          {
            testTitle: String((testObj as { title?: string } | null)?.title || 'Mock Test'),
            submittedAt: String(a.submitted_at || ''),
          },
        ];
      })
    );

    const { data: wrongResponses, error: respErr } = await supabaseAdmin
      .from('attempt_responses')
      .select(
        'attempt_id, question_id, display_order, question_snapshot, answer_key_snapshot, selected_options, numerical_response, marks_awarded'
      )
      .in('attempt_id', Array.from(attemptMap.keys()))
      .eq('is_correct', false)
      .lte('marks_awarded', 0)
      .limit(200);

    if (respErr) return next(respErr);

    // Deduplicate by question_id (keep the most recent submitted attempt's wrong entry)
    const rows = (wrongResponses ?? []).sort((a, b) => {
      const ta = attemptMap.get(a.attempt_id as string)?.submittedAt || '';
      const tb = attemptMap.get(b.attempt_id as string)?.submittedAt || '';
      return tb.localeCompare(ta);
    });

    const uniqueByQuestion = new Map<string, (typeof rows)[number]>();
    for (const row of rows) {
      const qid = row.question_id as string;
      if (qid && !uniqueByQuestion.has(qid)) {
        uniqueByQuestion.set(qid, row);
      }
    }

    const subjectIds = Array.from(
      new Set(
        Array.from(uniqueByQuestion.values())
          .map((r) => (r.question_snapshot as { subjectId?: string } | null)?.subjectId)
          .filter((id): id is string => Boolean(id))
      )
    );

    let subjectNameMap = new Map<string, string>();
    if (subjectIds.length > 0) {
      const { data: subjects } = await supabaseAdmin
        .from('subjects')
        .select('id, name')
        .in('id', subjectIds);
      subjectNameMap = new Map((subjects ?? []).map((s) => [s.id as string, s.name as string]));
    }

    const mistakes = Array.from(uniqueByQuestion.values()).map((row) => {
      const meta = attemptMap.get(row.attempt_id as string);
      const qSnap = row.question_snapshot as { subjectId?: string } | null;
      return {
        ...row,
        test_title: meta?.testTitle ?? 'Mock Test',
        submitted_at: meta?.submittedAt ?? null,
        subject_name: qSnap?.subjectId ? subjectNameMap.get(qSnap.subjectId) || 'General' : 'General',
      };
    });

    return sendSuccess(res, mistakes);
  } catch (err) {
    return next(err);
  }
});

// Answer keys & explanations are strictly revealed ONLY after attempt submission
resultsRouter.get('/attempts/:id/result', requireAuth, async (req, res, next) => {
  try {
    const attemptId = assertValidUuid(req.params.id, 'attempt ID');
    const { data: attempt } = await supabaseAdmin
      .from('test_attempts')
      .select('*')
      .eq('id', attemptId)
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
        .select('question_id, display_order, question_snapshot, answer_key_snapshot, selected_options, numerical_response, is_correct, marks_awarded, time_spent_seconds')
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
