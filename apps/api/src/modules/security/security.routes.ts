import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const securityRouter = Router();

securityRouter.get('/devices', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('devices')
      .select('id, device_label, user_agent_summary, is_active, registered_at, last_seen_at, revoked_at, revoked_reason')
      .eq('user_id', req.user!.id)
      .order('registered_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
