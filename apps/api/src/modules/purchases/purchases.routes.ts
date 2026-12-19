import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const purchasesRouter = Router();

purchasesRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('purchases')
      .select('*, products(id, title, product_type, reference_id)')
      .eq('user_id', req.user!.id)
      .order('purchased_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

purchasesRouter.get('/entitlements', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('entitlements')
      .select('*, products(id, title, product_type, reference_id)')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
