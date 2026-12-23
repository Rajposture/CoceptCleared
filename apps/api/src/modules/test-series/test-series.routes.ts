import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';

export const testSeriesRouter = Router();

testSeriesRouter.get('/', async (_req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('test_series')
      .select(
        '*, academic_programmes(name, class_level), tests(id, title, exam_type, duration_minutes, total_marks, is_free, status)'
      )
      .eq('status', 'PUBLISHED')
      .order('created_at', { ascending: false });

    if (error) return next(error);

    const productIds = (data ?? []).map((ts) => ts.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    const enriched = (data ?? []).map((ts) => ({
      ...ts,
      tests: Array.isArray(ts.tests)
        ? (ts.tests as Array<{ status?: string }>).filter((t) => t.status === 'PUBLISHED')
        : [],
      products: ts.product_id ? productMap.get(ts.product_id) ?? null : null,
    }));

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});

testSeriesRouter.get('/:id', async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('test_series')
      .select('*, academic_programmes(name, class_level), tests(*)')
      .eq('id', req.params.id)
      .eq('status', 'PUBLISHED')
      .single();

    if (error || !data) return next(Errors.notFound('Test series not found'));
    let product = null;
    if (data.product_id) {
      const { data: prod } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .eq('id', data.product_id)
        .maybeSingle();
      product = prod ?? null;
    }
    const publishedTests = Array.isArray(data.tests)
      ? (data.tests as Array<{ status?: string }>).filter((t) => t.status === 'PUBLISHED')
      : [];
    return sendSuccess(res, { ...data, tests: publishedTests, products: product });
  } catch (err) {
    return next(err);
  }
});
