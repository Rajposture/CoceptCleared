import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { requireAuth } from '../../middleware/auth';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination';
import { assertValidUuid, sanitizeSearchQuery } from '../../utils/sanitize';
import { getCoursePdfLinkMap, getNoteIdsForCourse } from '../../services/course-links.service';

export const coursesRouter = Router();

coursesRouter.get('/', async (req, res, next) => {
  try {
    const { page, limit, from, to } = parsePagination(req.query);
    let query = supabaseAdmin
      .from('courses')
      .select('*, academic_programmes(name, class_level)', { count: 'exact' })
      .eq('status', 'PUBLISHED');

    if (req.query.programmeId) query = query.eq('programme_id', assertValidUuid(req.query.programmeId, 'programmeId'));
    const cleanSearch = sanitizeSearchQuery(req.query.search);
    if (cleanSearch) query = query.ilike('title', `%${cleanSearch}%`);

    const [{ data, count, error }, linkMap] = await Promise.all([
      query.order('created_at', { ascending: false }).range(from, to),
      getCoursePdfLinkMap(),
    ]);
    if (error) return next(error);

    const productIds = (data ?? []).map((c) => c.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    const allLinkedIds = Array.from(new Set((data ?? []).flatMap((c) => linkMap[c.id] ?? [])));
    let publishedNoteIds = new Set<string>();
    if (allLinkedIds.length > 0) {
      const { data: pubNotes } = await supabaseAdmin
        .from('notes')
        .select('id')
        .in('id', allLinkedIds)
        .eq('status', 'PUBLISHED');
      publishedNoteIds = new Set((pubNotes ?? []).map((n) => n.id));
    }

    const enriched = (data ?? []).map((c) => ({
      ...c,
      products: c.product_id ? productMap.get(c.product_id) ?? null : null,
      pdf_count: (linkMap[c.id] ?? []).filter((id) => publishedNoteIds.has(id)).length,
    }));

    return sendSuccess(res, enriched, undefined, 200, buildPaginationMeta(page, limit, count ?? 0));
  } catch (err) {
    return next(err);
  }
});

coursesRouter.get('/:id', async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const { data: course, error } = await supabaseAdmin
      .from('courses')
      .select(
        '*, academic_programmes(name, class_level), course_modules(id, title, description, subject_id, display_order, subjects(id, name, code), lessons(id, title, duration_seconds, is_free_preview, display_order, status))'
      )
      .eq('id', courseId)
      .eq('status', 'PUBLISHED')
      .single();

    if (error || !course) return next(Errors.notFound('Course not found'));
    let product = null;
    if (course.product_id) {
      const { data: prod } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .eq('id', course.product_id)
        .maybeSingle();
      product = prod ?? null;
    }

    // Fetch all PUBLISHED study PDFs explicitly attached to this course (never leaks across unrelated courses,
    // and works even if the course's programme or the PDF's subject is edited later)
    let relatedNotes: Array<Record<string, unknown>> = [];
    const explicitNoteIds = await getNoteIdsForCourse(course.id);
    if (explicitNoteIds.length > 0) {
      const { data: linkedNotes } = await supabaseAdmin
        .from('notes')
        .select(
          'id, product_id, programme_id, subject_id, chapter_id, title, summary, preview_object_key, is_free, access_mode, page_count, current_version, subjects(name, code), chapters(name)'
        )
        .in('id', explicitNoteIds)
        .eq('status', 'PUBLISHED');

      const noteProdIds = (linkedNotes ?? [])
        .map((n) => n.product_id)
        .filter((id): id is string => Boolean(id));
      let noteProdMap = new Map<string, { id: string; price_inr: number; mrp_inr: number }>();
      if (noteProdIds.length > 0) {
        const { data: nProds } = await supabaseAdmin
          .from('products')
          .select('id, price_inr, mrp_inr')
          .in('id', noteProdIds);
        noteProdMap = new Map((nProds ?? []).map((p) => [p.id, p]));
      }

      const byId = new Map(
        (linkedNotes ?? []).map((n) => [
          n.id,
          {
            ...n,
            thumbnail_url: n.preview_object_key ?? null,
            products: n.product_id ? noteProdMap.get(n.product_id) ?? null : null,
          },
        ])
      );

      relatedNotes = explicitNoteIds
        .map((id) => byId.get(id))
        .filter((item): item is NonNullable<typeof item> => Boolean(item));
    }

    // Fetch published CBT tests under the same programme so Course Content shows video(s), file(s), AND test(s)
    let relatedTests: Array<Record<string, unknown>> = [];
    if (course.programme_id) {
      const { data: progTests } = await supabaseAdmin
        .from('tests')
        .select('id, title, exam_type, duration_minutes, total_marks, is_free')
        .eq('programme_id', course.programme_id)
        .eq('status', 'PUBLISHED')
        .order('created_at', { ascending: false })
        .limit(50);
      relatedTests = progTests ?? [];
    }

    return sendSuccess(res, {
      ...course,
      products: product,
      related_notes: relatedNotes,
      related_tests: relatedTests,
    });
  } catch (err) {
    return next(err);
  }
});

coursesRouter.post('/:id/enroll', requireAuth, async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const { data: course } = await supabaseAdmin
      .from('courses')
      .select('id, title, is_free, status, programme_id, academic_programmes(default_validity_days)')
      .eq('id', courseId)
      .eq('status', 'PUBLISHED')
      .single();

    if (!course) return next(Errors.notFound('Course not found'));
    if (!course.is_free) {
      return next(Errors.forbidden('Paid courses require verified UPI payment activation'));
    }

    const prog = Array.isArray(course.academic_programmes)
      ? course.academic_programmes[0]
      : (course.academic_programmes as { default_validity_days?: number } | null);
    const days = prog?.default_validity_days ?? 365;
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();

    const { data: enrollment, error } = await supabaseAdmin
      .from('enrollments')
      .upsert(
        {
          user_id: req.user!.id,
          course_id: course.id,
          status: 'ACTIVE',
          expires_at: expiresAt,
        },
        { onConflict: 'user_id,course_id' }
      )
      .select('*')
      .single();

    if (error) return next(error);
    return sendSuccess(res, enrollment, 'Enrolled in free course', 201);
  } catch (err) {
    return next(err);
  }
});
