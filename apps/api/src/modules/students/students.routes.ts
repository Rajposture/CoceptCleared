import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { updateProfileSchema } from '../../validators/auth.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const studentsRouter = Router();

const recordStudySessionSchema = z.object({
  activityType: z
    .enum(['VIDEO_LESSON', 'PDF_STUDY', 'QUIZ', 'MOCK_EXAM', 'ASSIGNMENT'])
    .default('QUIZ'),
  durationSeconds: z.coerce.number().int().min(10).max(7200).default(60),
});

function getIstDateString(date = new Date()): string {
  // IST is fixed UTC+05:30 with no DST
  const istMs = date.getTime() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getPreviousDateString(isoDate: string): string {
  const ms = new Date(`${isoDate}T00:00:00Z`).getTime() - 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

studentsRouter.post('/study-session', requireAuth, validateBody(recordStudySessionSchema), async (req, res, next) => {
  try {
    const userId = req.user!.id;
    const { activityType, durationSeconds } = req.body as z.infer<typeof recordStudySessionSchema>;
    const todayIst = getIstDateString();
    const yesterdayIst = getPreviousDateString(todayIst);
    const addedMinutes = Math.max(1, Math.round(durationSeconds / 60));

    await supabaseAdmin.from('study_sessions').insert({
      user_id: userId,
      activity_type: activityType,
      duration_seconds: durationSeconds,
      study_date: todayIst,
    });

    const { data: existing } = await supabaseAdmin
      .from('student_progress')
      .select('total_study_minutes, current_streak_days, last_activity_date')
      .eq('user_id', userId)
      .maybeSingle();

    const prevDate = existing?.last_activity_date ? String(existing.last_activity_date).slice(0, 10) : null;
    const prevStreak = Number(existing?.current_streak_days ?? 0);
    const nextStreak =
      prevDate === todayIst
        ? Math.max(1, prevStreak)
        : prevDate === yesterdayIst
          ? prevStreak + 1
          : 1;
    const nextTotalMinutes = Number(existing?.total_study_minutes ?? 0) + addedMinutes;

    await supabaseAdmin.from('student_progress').upsert(
      {
        user_id: userId,
        total_study_minutes: nextTotalMinutes,
        current_streak_days: nextStreak,
        last_activity_date: todayIst,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    );

    return sendSuccess(
      res,
      {
        currentStreakDays: nextStreak,
        totalStudyMinutes: nextTotalMinutes,
        lastActivityDate: todayIst,
      },
      'Study session recorded',
      201
    );
  } catch (err) {
    return next(err);
  }
});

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
    const nowIso = new Date().toISOString();
    const [{ data: enrollments }, { data: lessonProgress }, { data: recentResults }, { data: upcomingAssignments }] =
      await Promise.all([
        supabaseAdmin
          .from('enrollments')
          .select('*, courses(id, title, slug, thumbnail_url)')
          .eq('user_id', req.user!.id)
          .eq('status', 'ACTIVE')
          .or(`expires_at.is.null,expires_at.gt.${nowIso}`),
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
