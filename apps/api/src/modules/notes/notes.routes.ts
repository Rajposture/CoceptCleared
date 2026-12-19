import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { requireAuth } from '../../middleware/auth';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination';
import { downloadPrivateMasterBuffer } from '../../services/storage.service';

export const notesRouter = Router();

notesRouter.get('/', async (req, res, next) => {
  try {
    const { page, limit, from, to } = parsePagination(req.query);
    let query = supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(name, class_level), subjects(name, code), chapters(name)',
        { count: 'exact' }
      )
      .eq('status', 'PUBLISHED');

    if (req.query.programmeId) query = query.eq('programme_id', String(req.query.programmeId));
    if (req.query.subjectId) query = query.eq('subject_id', String(req.query.subjectId));
    if (req.query.chapterId) query = query.eq('chapter_id', String(req.query.chapterId));
    if (req.query.search) query = query.ilike('title', `%${String(req.query.search)}%`);

    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) return next(error);

    const productIds = (data ?? []).map((n) => n.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    const enriched = (data ?? []).map((n) => ({
      ...n,
      products: n.product_id ? productMap.get(n.product_id) ?? null : null,
    }));

    return sendSuccess(res, enriched, undefined, 200, buildPaginationMeta(page, limit, count ?? 0));
  } catch (err) {
    return next(err);
  }
});

notesRouter.get('/:id', async (req, res, next) => {
  try {
    const { data: note, error } = await supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(name, class_level), subjects(name, code), chapters(name)'
      )
      .eq('id', req.params.id)
      .single();

    if (error || !note) return next(Errors.notFound('Study note not found'));
    let product = null;
    if (note.product_id) {
      const { data: prod } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .eq('id', note.product_id)
        .maybeSingle();
      product = prod ?? null;
    }
    return sendSuccess(res, { ...note, products: product });
  } catch (err) {
    return next(err);
  }
});

// Free note or enrolled-course PDF stream (authenticated users only; never exposes raw storage key)
notesRouter.post('/:id/access', requireAuth, async (req, res, next) => {
  try {
    const { data: note } = await supabaseAdmin
      .from('notes')
      .select('id, title, programme_id, is_free, status')
      .eq('id', req.params.id)
      .eq('status', 'PUBLISHED')
      .single();

    if (!note) return next(Errors.notFound('Note not found'));

    let authorized = Boolean(note.is_free) || req.user!.role === 'ADMIN';

    // If paid note belongs to a programme, also grant access to students actively enrolled in a course under that programme
    if (!authorized && note.programme_id) {
      const nowIso = new Date().toISOString();
      const { data: progCourses } = await supabaseAdmin
        .from('courses')
        .select('id')
        .eq('programme_id', note.programme_id)
        .eq('status', 'PUBLISHED');

      const courseIds = (progCourses ?? []).map((c) => c.id);
      if (courseIds.length > 0) {
        const [{ data: activeEnrollment }, { data: activeCourseEnt }] = await Promise.all([
          supabaseAdmin
            .from('enrollments')
            .select('id, expires_at')
            .eq('user_id', req.user!.id)
            .eq('status', 'ACTIVE')
            .in('course_id', courseIds)
            .limit(1)
            .maybeSingle(),
          supabaseAdmin
            .from('entitlements')
            .select('id, expires_at')
            .eq('user_id', req.user!.id)
            .eq('product_type', 'COURSE')
            .eq('status', 'ACTIVE')
            .in('reference_id', courseIds)
            .limit(1)
            .maybeSingle(),
        ]);

        if (
          (activeEnrollment && (!activeEnrollment.expires_at || activeEnrollment.expires_at > nowIso)) ||
          (activeCourseEnt && (!activeCourseEnt.expires_at || activeCourseEnt.expires_at > nowIso))
        ) {
          authorized = true;
        }
      }
    }

    if (!authorized) {
      return next(Errors.forbidden('Paid notes require an active note purchase or course enrollment'));
    }

    const { data: noteFile } = await supabaseAdmin
      .from('note_files')
      .select('note_versions(storage_object_key)')
      .eq('note_id', note.id)
      .single();

    const ver = Array.isArray(noteFile?.note_versions) ? noteFile?.note_versions[0] : noteFile?.note_versions;
    if (!ver?.storage_object_key) return next(Errors.notFound('PDF binary not uploaded yet'));

    const pdfBuf = await downloadPrivateMasterBuffer(ver.storage_object_key);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    return res.send(pdfBuf);
  } catch (err) {
    return next(err);
  }
});
