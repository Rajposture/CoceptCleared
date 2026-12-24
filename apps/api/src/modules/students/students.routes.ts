import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { authRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { updateProfileSchema } from '../../validators/auth.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../../utils/audit';
import { sendAccountDeletionRequestEmail } from '../../services/email.service';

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
        supabaseAdmin
          .from('lesson_progress')
          .select('*')
          .eq('user_id', req.user!.id)
          .order('updated_at', { ascending: false }),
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

    const lpRows = lessonProgress ?? [];
    const enrollmentRows = enrollments ?? [];

    // Compute per-course syllabus completion % for every enrolled course
    const enrolledCourseIds = Array.from(
      new Set(enrollmentRows.map((e) => e.course_id as string).filter(Boolean))
    );
    const completedLessonIds = new Set(
      lpRows.filter((p) => Boolean(p.is_completed)).map((p) => p.lesson_id as string)
    );

    const courseProgress: Array<{
      courseId: string;
      completedLessons: number;
      totalLessons: number;
      percentComplete: number;
    }> = [];

    if (enrolledCourseIds.length > 0) {
      const { data: moduleRows } = await supabaseAdmin
        .from('course_modules')
        .select('id, course_id, lessons(id, status)')
        .in('course_id', enrolledCourseIds);

      const totalsByCourse = new Map<string, { total: number; completed: number }>();
      for (const cid of enrolledCourseIds) {
        totalsByCourse.set(cid, { total: 0, completed: 0 });
      }
      for (const mod of moduleRows ?? []) {
        const entry = totalsByCourse.get(mod.course_id as string);
        if (!entry) continue;
        const lessons = Array.isArray(mod.lessons) ? (mod.lessons as Array<{ id: string; status?: string }>) : [];
        for (const l of lessons) {
          if (l.status && l.status !== 'PUBLISHED') continue;
          entry.total += 1;
          if (completedLessonIds.has(l.id)) {
            entry.completed += 1;
          }
        }
      }

      for (const [courseId, stats] of totalsByCourse.entries()) {
        const percentComplete =
          stats.total > 0 ? Math.min(100, Math.round((stats.completed / stats.total) * 100)) : 0;
        courseProgress.push({
          courseId,
          completedLessons: stats.completed,
          totalLessons: stats.total,
          percentComplete,
        });
      }
    }

    // Resolve Continue Watching card strictly from the student's active, PUBLISHED enrolled courses
    let lastWatchedLesson: {
      lessonId: string;
      lessonTitle: string;
      courseId: string;
      courseTitle: string;
      courseThumbnailUrl: string | null;
      completionPercent: number;
      isCompleted: boolean;
      lastPositionSeconds: number;
      updatedAt: string;
    } | null = null;

    if (lpRows.length > 0 && enrolledCourseIds.length > 0) {
      const enrolledSet = new Set(enrolledCourseIds);
      const recentLessonIds = lpRows.slice(0, 15).map((r) => r.lesson_id as string).filter(Boolean);
      const { data: lessonMetaRows } = await supabaseAdmin
        .from('lessons')
        .select('id, title, status, course_modules(course_id, courses(id, title, thumbnail_url, status))')
        .in('id', recentLessonIds)
        .eq('status', 'PUBLISHED');

      const metaByLessonId = new Map(
        (lessonMetaRows ?? []).map((lm) => [lm.id as string, lm])
      );

      for (const lp of lpRows.slice(0, 15)) {
        const lessonMeta = metaByLessonId.get(lp.lesson_id as string);
        if (!lessonMeta) continue;
        const mod = Array.isArray(lessonMeta.course_modules)
          ? lessonMeta.course_modules[0]
          : lessonMeta.course_modules;
        const modObj = mod as {
          course_id?: string;
          courses?: { id?: string; title?: string; thumbnail_url?: string | null; status?: string } | Array<{ id?: string; title?: string; thumbnail_url?: string | null; status?: string }>;
        } | null;
        const courseObj = Array.isArray(modObj?.courses) ? modObj?.courses[0] : modObj?.courses;
        const cid = courseObj?.id || modObj?.course_id;
        if (!cid || !enrolledSet.has(cid)) continue;
        if (courseObj?.status && courseObj.status !== 'PUBLISHED') continue;

        lastWatchedLesson = {
          lessonId: lessonMeta.id as string,
          lessonTitle: String(lessonMeta.title || 'Continue Lesson'),
          courseId: cid,
          courseTitle: String(courseObj?.title || 'Enrolled Course'),
          courseThumbnailUrl: courseObj?.thumbnail_url ?? null,
          completionPercent: Math.min(100, Math.round(Number(lp.completion_percent || 0))),
          isCompleted: Boolean(lp.is_completed),
          lastPositionSeconds: Math.max(0, Math.round(Number(lp.last_position_seconds || 0))),
          updatedAt: String(lp.updated_at || new Date().toISOString()),
        };
        break;
      }
    }

    return sendSuccess(res, {
      enrollments: enrollmentRows,
      lessonProgress: lpRows,
      recentResults: recentResults ?? [],
      upcomingAssignments: upcomingAssignments ?? [],
      courseProgress,
      lastWatchedLesson,
    });
  } catch (err) {
    return next(err);
  }
});

const accountDeletionRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

// Google Play Policy: in-app & web account/data deletion request endpoint
studentsRouter.post(
  '/account-deletion-request',
  authRateLimiter,
  requireAuth,
  validateBody(accountDeletionRequestSchema),
  async (req, res, next) => {
    try {
      const userId = req.user!.id;
      const { reason } = req.body as z.infer<typeof accountDeletionRequestSchema>;

      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('id, email, full_name, role')
        .eq('id', userId)
        .maybeSingle();

      await recordAuditLog({
        actorId: userId,
        actorRole: profile?.role ?? 'STUDENT',
        action: 'ACCOUNT_DELETION_REQUESTED',
        entityType: 'PROFILE',
        entityId: userId,
        metadata: { email: profile?.email ?? null, reason: reason || null },
        ipAddress: req.ip,
      });

      if (profile?.email) {
        void sendAccountDeletionRequestEmail({
          userId: profile.id,
          to: profile.email,
          studentName: profile.full_name,
          reason: reason || null,
        }).catch(() => undefined);
      }

      return sendSuccess(
        res,
        { requested: true, estimatedDays: 7 },
        'Your account deletion request has been logged and will be completed within 7 business days.',
        201
      );
    } catch (err) {
      return next(err);
    }
  }
);
