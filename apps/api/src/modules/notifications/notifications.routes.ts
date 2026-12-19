import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const notificationsRouter = Router();

notificationsRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(50);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.patch('/:id/read', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('notifications')
      .update({ is_read: true, read_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id)
      .select('*')
      .single();
    return sendSuccess(res, data);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/announcements', requireAuth, async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('announcements')
      .select('*')
      .lte('publish_at', new Date().toISOString())
      .order('is_pinned', { ascending: false })
      .order('publish_at', { ascending: false })
      .limit(20);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.get('/bookmarks', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('student_bookmarks')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

notificationsRouter.post('/bookmarks', requireAuth, async (req, res, next) => {
  try {
    const { bookmarkType, referenceId, personalTag } = req.body;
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
