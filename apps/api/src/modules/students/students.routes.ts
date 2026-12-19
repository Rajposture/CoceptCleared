import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { updateProfileSchema } from '../../validators/auth.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const studentsRouter = Router();

studentsRouter.get('/profile', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select('*, academic_batches(id, name, code, ends_at, academic_programmes(id, name, class_level))')
      .eq('id', req.user!.id)
      .single();
    return sendSuccess(res, data);
  } catch (err) {
    return next(err);
  }
});

studentsRouter.patch('/profile', requireAuth, validateBody(updateProfileSchema), async (req, res, next) => {
  try {
    // Strictly allow only safe self-editable fields; never role/status/email_verified
    const updates: Record<string, unknown> = {};
    if (req.body.fullName !== undefined) updates.full_name = req.body.fullName;
    if (req.body.phone !== undefined) updates.phone = req.body.phone;
    if (req.body.targetExam !== undefined) updates.target_exam = req.body.targetExam;
    if (req.body.targetYear !== undefined) updates.target_year = req.body.targetYear;
    if (req.body.avatarUrl !== undefined) updates.avatar_url = req.body.avatarUrl;

    const { data, error } = await supabaseAdmin
      .from('profiles')
      .update(updates)
      .eq('id', req.user!.id)
      .select('*')
      .single();

    if (error) return next(error);
    return sendSuccess(res, data, 'Profile updated');
  } catch (err) {
    return next(err);
  }
});

studentsRouter.get('/progress', requireAuth, async (req, res, next) => {
  try {
    const [{ data: enrollments }, { data: lessonProgress }, { data: recentResults }, { data: upcomingAssignments }] =
      await Promise.all([
        supabaseAdmin
          .from('enrollments')
          .select('*, courses(id, title, slug, thumbnail_url)')
          .eq('user_id', req.user!.id)
          .eq('status', 'ACTIVE'),
        supabaseAdmin.from('lesson_progress').select('*').eq('user_id', req.user!.id),
        supabaseAdmin
          .from('test_results')
          .select('*, tests(title, exam_type)')
          .eq('user_id', req.user!.id)
          .order('created_at', { ascending: false })
          .limit(5),
        supabaseAdmin
          .from('assignments')
          .select('id, title, due_at, max_marks, subjects(name)')
          .eq('status', 'PUBLISHED')
          .gte('due_at', new Date().toISOString())
          .order('due_at', { ascending: true })
          .limit(5),
      ]);

    return sendSuccess(res, {
      enrollments: enrollments ?? [],
      lessonProgress: lessonProgress ?? [],
      recentResults: recentResults ?? [],
      upcomingAssignments: upcomingAssignments ?? [],
    });
  } catch (err) {
    return next(err);
  }
});
