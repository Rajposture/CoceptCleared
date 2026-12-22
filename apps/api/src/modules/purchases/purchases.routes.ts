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

    const rows = data ?? [];
    const courseIds = new Set<string>();
    const noteIds = new Set<string>();

    for (const row of rows) {
      const prod = Array.isArray(row.products) ? row.products[0] : row.products;
      const pType = prod?.product_type || row.product_type;
      const refId = prod?.reference_id || row.reference_id;
      if (!refId) continue;
      if (pType === 'COURSE') courseIds.add(refId);
      if (pType === 'NOTE') noteIds.add(refId);
    }

    const [courseThumbsRes, noteThumbsRes] = await Promise.all([
      courseIds.size > 0
        ? supabaseAdmin.from('courses').select('id, thumbnail_url').in('id', Array.from(courseIds))
        : Promise.resolve({ data: [] as Array<{ id: string; thumbnail_url: string | null }> }),
      noteIds.size > 0
        ? supabaseAdmin.from('notes').select('id, preview_object_key').in('id', Array.from(noteIds))
        : Promise.resolve({ data: [] as Array<{ id: string; preview_object_key: string | null }> }),
    ]);

    const thumbMap = new Map<string, string | null>();
    for (const c of courseThumbsRes.data ?? []) thumbMap.set(`COURSE:${c.id}`, c.thumbnail_url ?? null);
    for (const n of noteThumbsRes.data ?? []) thumbMap.set(`NOTE:${n.id}`, n.preview_object_key ?? null);

    const enriched = rows.map((row) => {
      const prod = Array.isArray(row.products) ? row.products[0] : row.products;
      const pType = prod?.product_type || row.product_type;
      const refId = prod?.reference_id || row.reference_id;
      return {
        ...row,
        thumbnail_url: refId ? thumbMap.get(`${pType}:${refId}`) ?? null : null,
      };
    });

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});
