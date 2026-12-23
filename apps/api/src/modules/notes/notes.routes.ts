import { Router } from 'express';
import { supabaseAdmin } from '../../config/supabase';
import { requireAuth } from '../../middleware/auth';
import { enforceSingleDevice } from '../../middleware/device';
import { pdfDownloadRateLimiter } from '../../middleware/rateLimit';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination';
import { downloadPrivateMasterBuffer } from '../../services/storage.service';
import { watermarkPdfInNode } from '../../utils/pdfWatermark';
import { assertValidUuid, sanitizeSearchQuery } from '../../utils/sanitize';
import { recordAuditLog } from '../../utils/audit';
import { getAllCourseLinkedNoteIds, getCourseIdsForNote } from '../../services/course-links.service';
import { env } from '../../config/env';
import { filterStandaloneStudyPdfs } from '../../services/study-pdf-catalog';

export const notesRouter = Router();

notesRouter.get('/', async (req, res, next) => {
  try {
    const { page, limit, from, to } = parsePagination(req.query);
    const courseLinkedNoteIds = await getAllCourseLinkedNoteIds();

    let query = supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(name, class_level), subjects(name, code), chapters(name)',
        { count: 'exact' }
      )
      .eq('status', 'PUBLISHED')
      // Paid standalone Master PDFs always have a commerce product_id; paid notes with product_id IS NULL are course-only PDFs
      .or('is_free.eq.true,product_id.not.is.null');

    if (courseLinkedNoteIds.size > 0) {
      query = query.not('id', 'in', `(${Array.from(courseLinkedNoteIds).join(',')})`);
    }

    if (req.query.programmeId) query = query.eq('programme_id', assertValidUuid(req.query.programmeId, 'programmeId'));
    if (req.query.subjectId) query = query.eq('subject_id', assertValidUuid(req.query.subjectId, 'subjectId'));
    if (req.query.chapterId) query = query.eq('chapter_id', assertValidUuid(req.query.chapterId, 'chapterId'));
    const cleanSearch = sanitizeSearchQuery(req.query.search);
    if (cleanSearch) query = query.ilike('title', `%${cleanSearch}%`);

    const { data, count, error } = await query.order('created_at', { ascending: false }).range(from, to);
    if (error) return next(error);

    const standaloneNotes = filterStandaloneStudyPdfs(data ?? [], courseLinkedNoteIds);
    const productIds = standaloneNotes.map((n) => n.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    const enriched = standaloneNotes.map((n) => ({
      ...n,
      thumbnail_url: n.preview_object_key ?? null,
      products: n.product_id ? productMap.get(n.product_id) ?? null : null,
    }));

    return sendSuccess(res, enriched, undefined, 200, buildPaginationMeta(page, limit, count ?? 0));
  } catch (err) {
    return next(err);
  }
});

notesRouter.get('/:id', async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    const { data: note, error } = await supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(name, class_level), subjects(name, code), chapters(name)'
      )
      .eq('id', noteId)
      .eq('status', 'PUBLISHED')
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
    return sendSuccess(res, { ...note, thumbnail_url: note.preview_object_key ?? null, products: product });
  } catch (err) {
    return next(err);
  }
});

// Authorized free-note or PAID-enrolled-course PDF stream (ALWAYS student-watermarked; never exposes raw master PDF)
notesRouter.post('/:id/access', requireAuth, pdfDownloadRateLimiter, async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    const { data: note } = await supabaseAdmin
      .from('notes')
      .select('id, product_id, title, programme_id, is_free, status')
      .eq('id', noteId)
      .eq('status', 'PUBLISHED')
      .single();

    if (!note) return next(Errors.notFound('Note not found'));

    let authorized = Boolean(note.is_free) || req.user!.role === 'ADMIN';
    let licenseRef = note.is_free ? `FREE-${note.id.slice(0, 8).toUpperCase()}` : 'ADMIN-PREVIEW';
    let requiresStrictDeviceCheck = false;

    // For non-free notes, ONLY grant access if explicitly attached to a published course the student owns:
    // - Paid linked course -> requires an ACTIVE, NON-EXPIRED PAID COURSE ENTITLEMENT + strict single-device lock.
    // - Free linked course -> ONLY for course-exclusive PDFs (product_id IS NULL), never for standalone paid Master PDFs!
    // Standalone paid Master PDFs (unlinked / product_id !== null) can NEVER be bypassed via another course in the same programme.
    if (!authorized) {
      const nowIso = new Date().toISOString();
      const linkedCourseIds = await getCourseIdsForNote(note.id);

      if (linkedCourseIds.length > 0) {
        const { data: linkedCourses } = await supabaseAdmin
          .from('courses')
          .select('id, is_free')
          .in('id', linkedCourseIds)
          .eq('status', 'PUBLISHED');

        const paidCourseIds = (linkedCourses ?? []).filter((c) => !c.is_free).map((c) => c.id);
        const freeCourseIds = (linkedCourses ?? []).filter((c) => Boolean(c.is_free)).map((c) => c.id);

        if (paidCourseIds.length > 0) {
          const { data: activeCourseEnt } = await supabaseAdmin
            .from('entitlements')
            .select('id, purchase_id, expires_at')
            .eq('user_id', req.user!.id)
            .eq('product_type', 'COURSE')
            .eq('status', 'ACTIVE')
            .in('reference_id', paidCourseIds)
            .gt('expires_at', nowIso)
            .limit(1)
            .maybeSingle();

          if (activeCourseEnt) {
            authorized = true;
            requiresStrictDeviceCheck = true;
            licenseRef = `CRS-${String(activeCourseEnt.purchase_id || activeCourseEnt.id).slice(0, 8).toUpperCase()}`;
          }
        }

        // Course-exclusive PDF attached inside a published Free Course
        if (!authorized && !note.product_id && freeCourseIds.length > 0) {
          const { data: activeFreeEnrollment } = await supabaseAdmin
            .from('enrollments')
            .select('id, course_id')
            .eq('user_id', req.user!.id)
            .eq('status', 'ACTIVE')
            .in('course_id', freeCourseIds)
            .limit(1)
            .maybeSingle();

          if (activeFreeEnrollment) {
            authorized = true;
            licenseRef = `FCRS-${String(activeFreeEnrollment.course_id).slice(0, 8).toUpperCase()}`;
          }
        }
      }
    }

    if (!authorized) {
      return next(Errors.forbidden('Paid notes require an active note purchase or paid course enrollment'));
    }

    // Paid course-unlocked notes enforce verified email + single-device lock
    if (requiresStrictDeviceCheck) {
      if (!req.user!.emailVerified) {
        return next(Errors.forbidden('Email verification is required before accessing paid study material.'));
      }
      await new Promise<void>((resolve, reject) => {
        enforceSingleDevice(req, res, (err) => (err ? reject(err) : resolve()));
      });
    }

    const { data: noteFile } = await supabaseAdmin
      .from('note_files')
      .select('note_versions(storage_object_key)')
      .eq('note_id', note.id)
      .single();

    const ver = Array.isArray(noteFile?.note_versions) ? noteFile?.note_versions[0] : noteFile?.note_versions;
    if (!ver?.storage_object_key) return next(Errors.notFound('PDF binary not uploaded yet'));

    const masterBuf = await downloadPrivateMasterBuffer(ver.storage_object_key);

    // ALWAYS stamp per-student forensic watermark for students (zero raw master PDF leaks)
    let outputBuf = masterBuf;
    if (req.user!.role !== 'ADMIN') {
      try {
        const wm = await watermarkPdfInNode({
          masterPdfBuffer: masterBuf,
          purchaseCode: licenseRef,
          noteTitle: note.title,
        });
        outputBuf = wm.buffer;
      } catch (wmErr) {
        if (env.NODE_ENV !== 'test') {
          return next(
            Errors.serviceUnavailable('Protected PDF could not be personalized right now. Please try again.')
          );
        }
        throw wmErr;
      }
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: note.is_free ? 'FREE_NOTE_WATERMARKED_ACCESSED' : 'COURSE_NOTE_WATERMARKED_ACCESSED',
      entityType: 'NOTE',
      entityId: note.id,
      metadata: { licenseRef, deviceId: req.deviceId ?? null },
      ipAddress: req.ip,
    });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(outputBuf);
  } catch (err) {
    return next(err);
  }
});
