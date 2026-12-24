import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { assertValidUuid } from '../../utils/sanitize';
import { deleteUserPushToken, isPushConfigured, saveUserPushToken } from '../../services/push.service';

export const notificationsRouter = Router();

const pushTokenSchema = z.object({
  token: z.string().trim().min(20).max(512),
  platform: z.enum(['web', 'android', 'ios']).default('web'),
});

const createBookmarkSchema = z.object({
  bookmarkType: z.enum(['LESSON', 'QUESTION', 'NOTE']),
  referenceId: z.string().uuid('referenceId must be a valid UUID'),
  personalTag: z.string().trim().max(80).nullable().optional(),
});

async function getSubmittedAttemptIdsForUser(userId: string): Promise<string[]> {
  const { data } = await supabaseAdmin
    .from('test_attempts')
    .select('id')
    .eq('user_id', userId)
    .in('status', ['SUBMITTED', 'AUTO_SUBMITTED'])
    .order('submitted_at', { ascending: false })
    .limit(50);
  return (data ?? []).map((a) => a.id as string).filter(Boolean);
}

// Public non-PII Story Circles feed derived from global announcements (batch-private notices excluded)
notificationsRouter.get('/stories', async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .select('id, title, body, is_pinned, publish_at')
      .is('target_batch_id', null)
      .lte('publish_at', new Date().toISOString())
      .order('is_pinned', { ascending: false })
      .order('publish_at', { ascending: false })
      .limit(10);

    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/push-status', requireAuth, async (_req, res) => {
  return sendSuccess(res, { enabled: isPushConfigured() });
});

notificationsRouter.post('/push-token', requireAuth, validateBody(pushTokenSchema), async (req, res, next) => {
  try {
    const { token, platform } = req.body as z.infer<typeof pushTokenSchema>;
    await saveUserPushToken(req.user!.id, token, platform);
    return sendSuccess(res, { saved: true }, 'Push notification alerts enabled', 201);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.delete('/push-token', requireAuth, async (req, res, next) => {
  try {
    await deleteUserPushToken(req.user!.id);
    return sendSuccess(res, { removed: true }, 'Push notification alerts disabled');
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.patch('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const notifId = assertValidUuid(req.params.id, 'notification ID');
    const { data, error } = await supabaseAdmin
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', notifId)
      .eq('user_id', req.user!.id)
      .select('*')
      .maybeSingle();
    if (error) return next(error);
    if (!data) return next(Errors.notFound('Notification not found'));
    return sendSuccess(res, data);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/announcements', requireAuth, async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .select('*')
      .lte('publish_at', new Date().toISOString())
      .order('is_pinned', { ascending: false })
      .order('publish_at', { ascending: false })
      .limit(20);
    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/bookmarks', requireAuth, async (req, res, next) => {
  try {
    const { data: rows, error } = await supabaseAdmin
      .from('student_bookmarks')
      .select('id, bookmark_type, reference_id, personal_tag, created_at')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(200);

    if (error) return next(error);
    const bookmarks = rows ?? [];

    const noteIds = bookmarks.filter((b) => b.bookmark_type === 'NOTE').map((b) => b.reference_id as string);
    const lessonIds = bookmarks.filter((b) => b.bookmark_type === 'LESSON').map((b) => b.reference_id as string);
    const questionIds = bookmarks.filter((b) => b.bookmark_type === 'QUESTION').map((b) => b.reference_id as string);

    // Strictly authorize saved QUESTION lookups against only the student's own submitted attempts
    const submittedAttemptIds =
      questionIds.length > 0 && req.user!.role !== 'ADMIN'
        ? await getSubmittedAttemptIdsForUser(req.user!.id)
        : [];

    const [notesRes, lessonsRes, authorizedQuestionsRes] = await Promise.all([
      noteIds.length > 0
        ? supabaseAdmin
            .from('notes')
            .select('id, title, page_count, is_free, status, subjects(name)')
            .in('id', noteIds)
            .eq('status', 'PUBLISHED')
        : Promise.resolve({ data: [], error: null }),
      lessonIds.length > 0
        ? supabaseAdmin
            .from('lessons')
            .select('id, title, status, course_modules(course_id, title, courses(title, status))')
            .in('id', lessonIds)
            .eq('status', 'PUBLISHED')
        : Promise.resolve({ data: [], error: null }),
      questionIds.length > 0
        ? req.user!.role === 'ADMIN'
          ? supabaseAdmin
              .from('questions')
              .select('id, prompt_text, question_type, subjects(name)')
              .in('id', questionIds)
          : submittedAttemptIds.length > 0
            ? supabaseAdmin
                .from('attempt_responses')
                .select('question_id, question_snapshot')
                .in('attempt_id', submittedAttemptIds)
                .in('question_id', questionIds)
            : Promise.resolve({ data: [], error: null })
        : Promise.resolve({ data: [], error: null }),
    ]);

    if (notesRes.error) return next(notesRes.error);
    if (lessonsRes.error) return next(lessonsRes.error);
    if (authorizedQuestionsRes.error) return next(authorizedQuestionsRes.error);

    const noteMap = new Map(
      (notesRes.data ?? []).map((n: Record<string, unknown>) => {
        const subj = Array.isArray(n.subjects) ? n.subjects[0] : n.subjects;
        return [
          n.id as string,
          {
            title: String(n.title || 'Study PDF'),
            subtitle: `${(subj as { name?: string } | null)?.name || 'Study Note'} • ${n.page_count ?? 1}p`,
            href: '/notes',
          },
        ];
      })
    );

    const lessonMap = new Map<string, { title: string; subtitle: string; href: string }>();
    for (const l of (lessonsRes.data ?? []) as Array<Record<string, unknown>>) {
      const mod = Array.isArray(l.course_modules) ? l.course_modules[0] : l.course_modules;
      const modObj = mod as {
        course_id?: string;
        title?: string;
        courses?: { title?: string; status?: string } | Array<{ title?: string; status?: string }>;
      } | null;
      const courseObj = Array.isArray(modObj?.courses) ? modObj?.courses[0] : modObj?.courses;
      if (courseObj?.status && courseObj.status !== 'PUBLISHED' && req.user!.role !== 'ADMIN') {
        continue;
      }
      lessonMap.set(l.id as string, {
        title: String(l.title || 'Video Lesson'),
        subtitle: courseObj?.title || modObj?.title || 'Course Lesson',
        href: modObj?.course_id ? `/courses/${modObj.course_id}?tab=content` : '/store?tab=courses',
      });
    }

    const questionMap = new Map<string, { title: string; subtitle: string; href: string }>();
    if (req.user!.role === 'ADMIN') {
      for (const q of (authorizedQuestionsRes.data ?? []) as Array<Record<string, unknown>>) {
        const subj = Array.isArray(q.subjects) ? q.subjects[0] : q.subjects;
        questionMap.set(q.id as string, {
          title: String(q.prompt_text || 'Saved Question').slice(0, 160),
          subtitle: `${(subj as { name?: string } | null)?.name || 'Question Bank'} • ${String(q.question_type || 'MCQ').replace(/_/g, ' ')}`,
          href: '/dashboard?tab=mistakes',
        });
      }
    } else {
      for (const r of (authorizedQuestionsRes.data ?? []) as Array<{
        question_id: string;
        question_snapshot?: { promptText?: string; questionType?: string };
      }>) {
        if (!questionMap.has(r.question_id)) {
          questionMap.set(r.question_id, {
            title: String(r.question_snapshot?.promptText || 'Saved Question').slice(0, 160),
            subtitle: `Mock Test • ${String(r.question_snapshot?.questionType || 'MCQ').replace(/_/g, ' ')}`,
            href: '/dashboard?tab=mistakes',
          });
        }
      }
    }

    const enriched = bookmarks
      .map((b) => {
        const meta =
          b.bookmark_type === 'NOTE'
            ? noteMap.get(b.reference_id as string)
            : b.bookmark_type === 'LESSON'
              ? lessonMap.get(b.reference_id as string)
              : questionMap.get(b.reference_id as string);

        if (!meta) return null;
        return {
          ...b,
          title: meta.title,
          subtitle: meta.subtitle,
          href: meta.href,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.post('/bookmarks', requireAuth, validateBody(createBookmarkSchema), async (req, res, next) => {
  try {
    const { bookmarkType, referenceId, personalTag } = req.body as z.infer<typeof createBookmarkSchema>;

    // Enforce publication & ownership authorization before persisting bookmark
    if (bookmarkType === 'NOTE') {
      const { data: note } = await supabaseAdmin
        .from('notes')
        .select('id, status')
        .eq('id', referenceId)
        .eq('status', 'PUBLISHED')
        .maybeSingle();
      if (!note) return next(Errors.notFound('Study PDF not found or not published'));
    } else if (bookmarkType === 'LESSON') {
      const { data: lesson } = await supabaseAdmin
        .from('lessons')
        .select('id, status, course_modules(courses(status))')
        .eq('id', referenceId)
        .eq('status', 'PUBLISHED')
        .maybeSingle();
      if (!lesson) return next(Errors.notFound('Lesson not found or not published'));
      const mod = Array.isArray(lesson.course_modules) ? lesson.course_modules[0] : lesson.course_modules;
      const modObj = mod as { courses?: { status?: string } | Array<{ status?: string }> } | null;
      const courseObj = Array.isArray(modObj?.courses) ? modObj?.courses[0] : modObj?.courses;
      if (courseObj?.status && courseObj.status !== 'PUBLISHED' && req.user!.role !== 'ADMIN') {
        return next(Errors.notFound('Lesson not found or not published'));
      }
    } else if (bookmarkType === 'QUESTION' && req.user!.role !== 'ADMIN') {
      const submittedAttemptIds = await getSubmittedAttemptIdsForUser(req.user!.id);
      if (submittedAttemptIds.length === 0) {
        return next(Errors.forbidden('Only questions from submitted mock tests can be bookmarked.'));
      }
      const { data: seenResp } = await supabaseAdmin
        .from('attempt_responses')
        .select('question_id')
        .in('attempt_id', submittedAttemptIds)
        .eq('question_id', referenceId)
        .limit(1)
        .maybeSingle();
      if (!seenResp) {
        return next(Errors.forbidden('Only questions from your submitted mock tests can be bookmarked.'));
      }
    }

    const { data, error } = await supabaseAdmin
      .from('student_bookmarks')
      .upsert(
        {
          user_id: req.user!.id,
          bookmark_type: bookmarkType,
          reference_id: referenceId,
          personal_tag: personalTag ?? null,
        },
        { onConflict: 'user_id,bookmark_type,reference_id' }
      )
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Bookmark saved', 201);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.delete('/bookmarks/:type/:referenceId', requireAuth, async (req, res, next) => {
  try {
    const rawType = String(req.params.type || '').toUpperCase();
    const safeType = rawType === 'LESSON' || rawType === 'QUESTION' || rawType === 'NOTE' ? rawType : null;
    if (!safeType) {
      return next(Errors.badRequest('Invalid bookmark type. Expected LESSON, QUESTION, or NOTE.'));
    }
    const referenceId = assertValidUuid(req.params.referenceId, 'bookmark reference ID');

    const { error } = await supabaseAdmin
      .from('student_bookmarks')
      .delete()
      .eq('user_id', req.user!.id)
      .eq('bookmark_type', safeType)
      .eq('reference_id', referenceId);

    if (error) return next(error);
    return sendSuccess(res, { removed: true }, 'Bookmark removed');
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.delete('/bookmarks/:id', requireAuth, async (req, res, next) => {
  try {
    const bookmarkId = assertValidUuid(req.params.id, 'bookmark ID');
    const { error } = await supabaseAdmin
      .from('student_bookmarks')
      .delete()
      .eq('id', bookmarkId)
      .eq('user_id', req.user!.id);

    if (error) return next(error);
    return sendSuccess(res, { removed: true }, 'Bookmark removed');
  } catch (err) {
    return next(err);
  }
});
