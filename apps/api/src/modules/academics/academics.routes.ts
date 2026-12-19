import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';

export const academicsRouter = Router();

academicsRouter.get('/exam-categories', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('exam_categories')
      .select('*')
      .eq('is_active', true)
      .order('display_order', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/programmes', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('academic_programmes').select('*, exam_categories(name, slug)').eq('is_active', true);
    if (req.query.categoryId) query = query.eq('exam_category_id', String(req.query.categoryId));
    const { data } = await query.order('created_at', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/batches', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('academic_batches').select('*, academic_programmes(name, class_level)');
    if (req.query.programmeId) query = query.eq('programme_id', String(req.query.programmeId));
    const { data } = await query.order('starts_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/subjects', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('subjects').select('*').eq('is_active', true);
    if (req.query.programmeId) query = query.eq('programme_id', String(req.query.programmeId));
    const { data } = await query.order('display_order', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/chapters', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('chapters').select('*').eq('is_active', true);
    if (req.query.subjectId) query = query.eq('subject_id', String(req.query.subjectId));
    const { data } = await query.order('chapter_number', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/topics', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('topics').select('*').eq('is_active', true);
    if (req.query.chapterId) query = query.eq('chapter_id', String(req.query.chapterId));
    const { data } = await query.order('display_order', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
