import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { updateLessonProgressSchema } from '../../validators/courses.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const lessonsRouter = Router();

lessonsRouter.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const { data: lesson } = await supabaseAdmin
      .from('lessons')
      .select('*, lesson_resources(*), course_modules(course_id, courses(is_free, status))')
      .eq('id', req.params.id)
      .single();

    if (!lesson) return next(Errors.notFound('Lesson not found'));

    const mod = Array.isArray(lesson.course_modules) ? lesson.course_modules[0] : lesson.course_modules;
    const courseObj = Array.isArray(mod?.courses) ? mod?.courses[0] : mod?.courses;

    if (req.user!.role !== 'ADMIN' && (lesson.status !== 'PUBLISHED' || courseObj?.status !== 'PUBLISHED')) {
      return next(Errors.notFound('Lesson not found'));
    }

    if (req.user!.role !== 'ADMIN' && !lesson.is_free_preview && !courseObj?.is_free) {
      const nowIso = new Date().toISOString();
      const [{ data: enrollment }, { data: courseEnt }] = await Promise.all([
        supabaseAdmin
          .from('enrollments')
          .select('id')
          .eq('user_id', req.user!.id)
          .eq('course_id', mod?.course_id)
          .eq('status', 'ACTIVE')
          .gt('expires_at', nowIso)
          .maybeSingle(),
        supabaseAdmin
          .from('entitlements')
          .select('id')
          .eq('user_id', req.user!.id)
          .eq('product_type', 'COURSE')
          .eq('reference_id', mod?.course_id)
          .eq('status', 'ACTIVE')
          .gt('expires_at', nowIso)
          .maybeSingle(),
      ]);

      if (!enrollment && !courseEnt) {
        return next(Errors.forbidden('Active course enrollment is required to watch this lesson'));
      }
    }

    const { data: progress } = await supabaseAdmin
      .from('lesson_progress')
      .select('*')
      .eq('user_id', req.user!.id)
      .eq('lesson_id', lesson.id)
      .maybeSingle();

    return sendSuccess(res, { lesson, progress: progress ?? null });
  } catch (err) {
    return next(err);
  }
});

lessonsRouter.patch('/:id/progress', requireAuth, validateBody(updateLessonProgressSchema), async (req, res, next) => {
  try {
    const { data: lesson } = await supabaseAdmin
      .from('lessons')
      .select('id, status, is_free_preview, course_modules(course_id, courses(is_free, status))')
      .eq('id', req.params.id)
      .maybeSingle();

    if (!lesson) return next(Errors.notFound('Lesson not found'));

    const mod = Array.isArray(lesson.course_modules) ? lesson.course_modules[0] : lesson.course_modules;
    const courseObj = Array.isArray(mod?.courses) ? mod?.courses[0] : mod?.courses;

    if (req.user!.role !== 'ADMIN' && !lesson.is_free_preview && !courseObj?.is_free) {
      const nowIso = new Date().toISOString();
      const [{ data: enrollment }, { data: courseEnt }] = await Promise.all([
        supabaseAdmin
          .from('enrollments')
          .select('id')
          .eq('user_id', req.user!.id)
          .eq('course_id', mod?.course_id)
          .eq('status', 'ACTIVE')
          .gt('expires_at', nowIso)
          .maybeSingle(),
        supabaseAdmin
          .from('entitlements')
          .select('id')
          .eq('user_id', req.user!.id)
          .eq('product_type', 'COURSE')
          .eq('reference_id', mod?.course_id)
          .eq('status', 'ACTIVE')
          .gt('expires_at', nowIso)
          .maybeSingle(),
      ]);

      if (!enrollment && !courseEnt) {
        return next(Errors.forbidden('Active course enrollment is required to update lesson progress'));
      }
    }

    const isCompleted = req.body.isCompleted ?? req.body.completionPercent >= 90;
    const { data, error } = await supabaseAdmin
      .from('lesson_progress')
      .upsert(
        {
          user_id: req.user!.id,
          lesson_id: req.params.id,
          watched_seconds: req.body.watchedSeconds,
          last_position_seconds: req.body.lastPositionSeconds,
          completion_percent: req.body.completionPercent,
          is_completed: isCompleted,
          completed_at: isCompleted ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id,lesson_id' }
      )
      .select('*')
      .single();

    if (error) return next(error);
    return sendSuccess(res, data);
  } catch (err) {
    return next(err);
  }
});
