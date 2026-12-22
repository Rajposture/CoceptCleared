import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { assertValidUuid } from '../../utils/sanitize';

export const academicsRouter = Router();

academicsRouter.get('/exam-schedule', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('platform_settings')
      .select('value, updated_at')
      .eq('key', 'exam_countdown')
      .maybeSingle();

    const value = (data?.value ?? {}) as {
      examTitle?: string;
      targetDate?: string;
      subtitle?: string;
      targetGoal?: string;
    };

    return sendSuccess(res, {
      examTitle: value.examTitle || 'MHT-CET 2027',
      targetDate: value.targetDate || '2027-04-18T09:00:00+05:30',
      subtitle: value.subtitle || 'Maharashtra State Engineering & Pharmacy Entrance Exam',
      targetGoal: value.targetGoal || '99+ Percentile',
      updatedAt: data?.updated_at ?? null,
    });
  } catch (err) {
    return next(err);
  }
});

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
    if (req.query.categoryId) query = query.eq('exam_category_id', assertValidUuid(req.query.categoryId, 'categoryId'));
    const { data } = await query.order('created_at', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/batches', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('academic_batches').select('*, academic_programmes(name, class_level)');
    if (req.query.programmeId) query = query.eq('programme_id', assertValidUuid(req.query.programmeId, 'programmeId'));
    const { data } = await query.order('starts_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/subjects', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('subjects').select('*').eq('is_active', true);
    if (req.query.programmeId) query = query.eq('programme_id', assertValidUuid(req.query.programmeId, 'programmeId'));
    const { data } = await query.order('display_order', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/chapters', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('chapters').select('*').eq('is_active', true);
    if (req.query.subjectId) query = query.eq('subject_id', assertValidUuid(req.query.subjectId, 'subjectId'));
    const { data } = await query.order('chapter_number', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

academicsRouter.get('/topics', async (req, res, next) => {
  try {
    let query = supabaseAdmin.from('topics').select('*').eq('is_active', true);
    if (req.query.chapterId) query = query.eq('chapter_id', assertValidUuid(req.query.chapterId, 'chapterId'));
    const { data } = await query.order('display_order', { ascending: true });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
