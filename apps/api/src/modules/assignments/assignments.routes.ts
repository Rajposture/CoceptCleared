import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { submitAssignmentSchema } from '../../validators/assignments.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const assignmentsRouter = Router();

assignmentsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const [{ data: assignments }, { data: submissions }] = await Promise.all([
      supabaseAdmin
        .from('assignments')
        .select('*, subjects(name), chapters(name)')
        .eq('status', 'PUBLISHED')
        .order('due_at', { ascending: true }),
      supabaseAdmin.from('assignment_submissions').select('*').eq('user_id', req.user!.id),
    ]);

    const subMap = new Map((submissions ?? []).map((s) => [s.assignment_id, s]));
    const merged = (assignments ?? []).map((a) => ({
      ...a,
      mySubmission: subMap.get(a.id) ?? null,
    }));

    return sendSuccess(res, merged);
  } catch (err) {
    return next(err);
  }
});

assignmentsRouter.post('/:id/submit', requireAuth, validateBody(submitAssignmentSchema), async (req, res, next) => {
  try {
    const { data: assignment } = await supabaseAdmin
      .from('assignments')
      .select('id, status, due_at')
      .eq('id', req.params.id)
      .eq('status', 'PUBLISHED')
      .single();

    if (!assignment) return next(Errors.notFound('Assignment not found'));

    if (assignment.due_at && new Date(assignment.due_at).getTime() < Date.now()) {
      return next(Errors.conflict('The submission deadline for this assignment has passed.'));
    }

    const { data: existingSub } = await supabaseAdmin
      .from('assignment_submissions')
      .select('id, status')
      .eq('assignment_id', assignment.id)
      .eq('user_id', req.user!.id)
      .maybeSingle();

    if (existingSub?.status === 'GRADED') {
      return next(Errors.conflict('This assignment has already been graded and cannot be overwritten.'));
    }

    const { data: submission, error } = await supabaseAdmin
      .from('assignment_submissions')
      .upsert(
        {
          assignment_id: assignment.id,
          user_id: req.user!.id,
          answer_text: req.body.answerText ?? null,
          submission_object_key: req.body.submissionObjectKey ?? null,
          status: 'SUBMITTED',
          submitted_at: new Date().toISOString(),
        },
        { onConflict: 'assignment_id,user_id' }
      )
      .select('*')
      .single();

    if (error) return next(error);
    return sendSuccess(res, submission, 'Assignment submitted', 201);
  } catch (err) {
    return next(err);
  }
});
