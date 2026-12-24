import { Router } from 'express';
import multer from 'multer';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { broadcastPushToAll, isPushConfigured } from '../../services/push.service';
import {
  adminRejectPaymentSchema,
  createCouponSchema,
  createRefundSchema,
} from '../../validators/payments.schema';
import {
  batchSchema,
  chapterSchema,
  examCategorySchema,
  programmeSchema,
  subjectSchema,
  topicSchema,
} from '../../validators/academics.schema';
import {
  createCourseSchema,
  createLessonSchema,
  createModuleSchema,
  updateCourseSchema,
  updateLessonSchema,
  updateModuleSchema,
} from '../../validators/courses.schema';
import {
  createNoteMetadataSchema,
  updateNoteSchema,
  updateNoteThumbnailSchema,
} from '../../validators/notes.schema';
import { createTestSchema, createTestSeriesSchema } from '../../validators/exams.schema';
import { createAssignmentSchema, gradeAssignmentSchema } from '../../validators/assignments.schema';
import { adminRejectPaymentOrder } from '../../services/payment.service';
import { sendPaymentRefundEmail } from '../../services/email.service';
import {
  getMerchantUpiConfig,
  getOrCreateIndependentBridgeConfig,
  isValidUpiId,
  rotateIndependentBridgeSecret,
} from '../../services/independent-upi.service';
import { parseIndianBankCreditAlert } from '../../services/bank-alert-parser.service';
import {
  deleteManagedThumbnailByUrl,
  deletePrivateMasterObject,
  deleteSupabaseGeneratedFile,
  getStorageUsageStats,
  optimizeMasterPdfViaProcessor,
  parseManagedThumbnailUrl,
  purgeSupersededNoteVersions,
  runSmartStorageCleanup,
  uploadPrivateMasterPdf,
  uploadPublicThumbnail,
} from '../../services/storage.service';
import { evictThumbnailFromCache } from '../media/media.routes';
import {
  attachNoteToCourse,
  detachNoteFromCourse,
  getAllCourseLinkedNoteIds,
  getCourseIdsForNote,
  getCoursePdfLinkMap,
  getNoteIdsForCourse,
  removeCourseFromLinks,
  removeNoteFromAllCourses,
} from '../../services/course-links.service';
import { filterStandaloneStudyPdfs } from '../../services/study-pdf-catalog';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { recordAuditLog } from '../../utils/audit';
import { assertValidUuid, sanitizeSearchQuery } from '../../utils/sanitize';
import { createInAppNotification } from '../../services/notification.service';

export const adminRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
const uploadThumbnail = multer({ storage: multer.memoryStorage(), limits: { fileSize: 4 * 1024 * 1024 } });

// Every single route in adminRouter strictly requires authenticated ADMIN role
adminRouter.use(requireAuth, requireRole('ADMIN'));

// Upload Course or Note Thumbnail (PNG/JPEG/WebP magic-byte validated, stored permanently in Supabase Storage)
adminRouter.post('/thumbnails', uploadThumbnail.single('image'), async (req, res, next) => {
  try {
    if (!req.file) {
      return next(Errors.badRequest('Thumbnail image file (image) is required'));
    }
    const rawScope = typeof req.body?.scope === 'string' ? req.body.scope.trim().toLowerCase() : 'courses';
    const scope: 'courses' | 'notes' = rawScope === 'notes' ? 'notes' : 'courses';

    const uploaded = await uploadPublicThumbnail({
      scope,
      buffer: req.file.buffer,
      uploadedBy: req.user!.id,
    });

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'THUMBNAIL_UPLOADED',
      entityType: scope === 'notes' ? 'NOTE' : 'COURSE',
      metadata: { scope, objectKey: uploaded.objectKey, mimeType: uploaded.mimeType },
    });

    return sendSuccess(
      res,
      {
        thumbnailUrl: uploaded.thumbnailUrl,
        mimeType: uploaded.mimeType,
        sizeBytes: req.file.buffer.length,
      },
      'Thumbnail uploaded',
      201
    );
  } catch (err) {
    return next(err);
  }
});

// Overview dashboard metrics from real database counts
adminRouter.get('/overview', async (_req, res, next) => {
  try {
    const [
      { count: totalStudents },
      { count: activeCourses },
      { data: publishedNoteRows },
      { count: pendingPayments },
      { data: approvedOrders },
      { count: totalAttempts },
      { count: unresolvedSecurityEvents },
      courseLinkedIds,
    ] = await Promise.all([
      supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'STUDENT'),
      supabaseAdmin.from('courses').select('id', { count: 'exact', head: true }).eq('status', 'PUBLISHED'),
      supabaseAdmin.from('notes').select('id').eq('status', 'PUBLISHED'),
      supabaseAdmin.from('payment_orders').select('id', { count: 'exact', head: true }).eq('status', 'UNDER_REVIEW'),
      supabaseAdmin.from('payment_orders').select('final_amount_inr').eq('status', 'APPROVED'),
      supabaseAdmin.from('test_attempts').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('security_events').select('id', { count: 'exact', head: true }).eq('resolved', false),
      getAllCourseLinkedNoteIds(),
    ]);

    const publishedNotes = (publishedNoteRows ?? []).filter((r) => !courseLinkedIds.has(r.id)).length;

    const totalRevenueInr = (approvedOrders ?? []).reduce(
      (sum, row) => sum + Number(row.final_amount_inr || 0),
      0
    );

    return sendSuccess(res, {
      totalStudents: totalStudents ?? 0,
      activeCourses: activeCourses ?? 0,
      publishedNotes: publishedNotes ?? 0,
      pendingPayments: pendingPayments ?? 0,
      totalRevenueInr,
      totalAttempts: totalAttempts ?? 0,
      unresolvedSecurityEvents: unresolvedSecurityEvents ?? 0,
    });
  } catch (err) {
    return next(err);
  }
});

// Students & Device Reset
adminRouter.get('/students', async (req, res, next) => {
  try {
    let query = supabaseAdmin
      .from('profiles')
      .select('*, academic_batches(name, code)')
      .eq('role', 'STUDENT');
    if (req.query.search) {
      const cleanSearch = sanitizeSearchQuery(req.query.search);
      if (cleanSearch) {
        query = query.or(`full_name.ilike.%${cleanSearch}%,email.ilike.%${cleanSearch}%`);
      }
    }
    const { data: students, error } = await query.order('created_at', { ascending: false }).limit(100);
    if (error) return next(error);

    const studentIds = (students ?? []).map((s) => s.id);
    const devicesByUser = new Map<string, Array<{ id: string; device_label: string; is_active: boolean; registered_at: string }>>();
    if (studentIds.length > 0) {
      const { data: deviceRows } = await supabaseAdmin
        .from('devices')
        .select('id, user_id, device_label, is_active, registered_at')
        .in('user_id', studentIds)
        .order('registered_at', { ascending: false });
      for (const dev of deviceRows ?? []) {
        const list = devicesByUser.get(dev.user_id) ?? [];
        list.push(dev);
        devicesByUser.set(dev.user_id, list);
      }
    }

    const enriched = (students ?? []).map((s) => ({
      ...s,
      devices: devicesByUser.get(s.id) ?? [],
    }));
    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/students/:id/status', async (req, res, next) => {
  try {
    const studentId = assertValidUuid(req.params.id, 'student ID');
    const { status, reason } = req.body as { status: 'ACTIVE' | 'SUSPENDED'; reason?: string };
    if (status !== 'ACTIVE' && status !== 'SUSPENDED') {
      return next(Errors.badRequest('Status must be ACTIVE or SUSPENDED'));
    }
    const { data } = await supabaseAdmin
      .from('profiles')
      .update({
        status,
        suspended_reason: status === 'SUSPENDED' ? reason || 'Suspended by Admin' : null,
        suspended_at: status === 'SUSPENDED' ? new Date().toISOString() : null,
      })
      .eq('id', studentId)
      .eq('role', 'STUDENT')
      .select('*')
      .single();

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: `STUDENT_${status}`,
      entityType: 'PROFILE',
      entityId: studentId,
      metadata: { reason },
    });

    return sendSuccess(res, data, `Student status updated to ${status}`);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/students/:id/reset-device', async (req, res, next) => {
  try {
    const studentId = assertValidUuid(req.params.id, 'student ID');
    const { reason } = req.body as { reason?: string };
    await supabaseAdmin
      .from('devices')
      .update({
        is_active: false,
        revoked_at: new Date().toISOString(),
        revoked_by: req.user!.id,
        revoked_reason: reason || 'Admin-assisted device reset',
      })
      .eq('user_id', studentId)
      .eq('is_active', true);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'STUDENT_DEVICE_RESET',
      entityType: 'PROFILE',
      entityId: studentId,
      metadata: { reason },
    });

    return sendSuccess(res, { reset: true }, 'Student device binding cleared');
  } catch (err) {
    return next(err);
  }
});

// Academic Hierarchy CRUD
adminRouter.post('/exam-categories', validateBody(examCategorySchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('exam_categories')
      .insert({
        slug: req.body.slug,
        name: req.body.name,
        description: req.body.description ?? null,
        display_order: req.body.displayOrder,
        is_active: req.body.isActive,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Exam category created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/programmes', validateBody(programmeSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('academic_programmes')
      .insert({
        exam_category_id: req.body.examCategoryId,
        slug: req.body.slug,
        name: req.body.name,
        class_level: req.body.classLevel,
        default_validity_days: req.body.defaultValidityDays,
        description: req.body.description ?? null,
        is_active: req.body.isActive,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Academic programme created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/batches', validateBody(batchSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('academic_batches')
      .insert({
        programme_id: req.body.programmeId,
        name: req.body.name,
        code: req.body.code,
        academic_year: req.body.academicYear,
        starts_at: req.body.startsAt,
        ends_at: req.body.endsAt,
        is_enrollment_open: req.body.isEnrollmentOpen,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Academic batch created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/subjects', validateBody(subjectSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('subjects')
      .insert({
        programme_id: req.body.programmeId,
        code: req.body.code,
        name: req.body.name,
        display_order: req.body.displayOrder,
        is_active: req.body.isActive,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Subject created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/chapters', validateBody(chapterSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('chapters')
      .insert({
        subject_id: req.body.subjectId,
        chapter_number: req.body.chapterNumber,
        name: req.body.name,
        slug: req.body.slug,
        weightage_percent: req.body.weightagePercent ?? null,
        is_active: req.body.isActive,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Chapter created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/topics', validateBody(topicSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('topics')
      .insert({
        chapter_id: req.body.chapterId,
        name: req.body.name,
        slug: req.body.slug,
        display_order: req.body.displayOrder,
        is_active: req.body.isActive,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Topic created', 201);
  } catch (err) {
    return next(err);
  }
});

// Courses, Modules & Lessons
async function ensureUniqueSlug(table: 'courses' | 'notes', desiredSlug: string): Promise<string> {
  const base =
    desiredSlug
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 175) || `${table.slice(0, -1)}-${Date.now().toString(36)}`;

  const { data: existing } = await supabaseAdmin.from(table).select('id').eq('slug', base).maybeSingle();
  if (!existing) return base;
  return `${base}-${Date.now().toString(36).slice(-4)}-${Math.random().toString(36).slice(2, 5)}`;
}

adminRouter.get('/courses', async (_req, res, next) => {
  try {
    const [{ data, error }, linkMap] = await Promise.all([
      supabaseAdmin
        .from('courses')
        .select('*, academic_programmes(id, name, class_level), course_modules(id, lessons(id))')
        .neq('status', 'ARCHIVED')
        .order('created_at', { ascending: false })
        .limit(100),
      getCoursePdfLinkMap(),
    ]);

    if (error) return next(error);

    const productIds = (data ?? []).map((c) => c.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number; is_active: boolean }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr, is_active')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    // Verify linked note IDs exist and are not archived so counts stay 100% accurate
    const allLinkedIds = Array.from(new Set(Object.values(linkMap).flat()));
    let activeNoteIds = new Set<string>();
    if (allLinkedIds.length > 0) {
      const { data: liveNotes } = await supabaseAdmin
        .from('notes')
        .select('id')
        .in('id', allLinkedIds)
        .neq('status', 'ARCHIVED');
      activeNoteIds = new Set((liveNotes ?? []).map((n) => n.id));
    }

    const enriched = (data ?? []).map((c) => {
      const courseModules = Array.isArray(c.course_modules) ? c.course_modules : [];
      const videoCount = courseModules.reduce(
        (sum: number, m: { lessons?: Array<{ id: string }> }) => sum + (Array.isArray(m.lessons) ? m.lessons.length : 0),
        0
      );
      const validNoteIds = (linkMap[c.id] ?? []).filter((id) => activeNoteIds.has(id));
      const { course_modules: _cm, ...rest } = c;
      return {
        ...rest,
        products: c.product_id ? productMap.get(c.product_id) ?? null : null,
        pdf_count: validNoteIds.length,
        video_count: videoCount,
        attached_pdf_ids: validNoteIds,
      };
    });

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});

adminRouter.get('/courses/:id', async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const [{ data: course, error }, explicitNoteIds] = await Promise.all([
      supabaseAdmin
        .from('courses')
        .select(
          '*, academic_programmes(id, name, class_level), course_modules(id, title, description, subject_id, display_order, subjects(id, name, code), lessons(id, title, description, video_provider, video_reference, duration_seconds, is_free_preview, display_order, status))'
        )
        .eq('id', courseId)
        .maybeSingle(),
      getNoteIdsForCourse(courseId),
    ]);

    if (error || !course) return next(Errors.notFound('Course not found'));

    let product = null;
    if (course.product_id) {
      const { data: prod } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr, is_active')
        .eq('id', course.product_id)
        .maybeSingle();
      product = prod ?? null;
    }

    let relatedNotes: Array<Record<string, unknown>> = [];
    if (explicitNoteIds.length > 0) {
      const { data: linkedNotes } = await supabaseAdmin
        .from('notes')
        .select(
          'id, product_id, programme_id, subject_id, chapter_id, title, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, subjects(id, name, code), chapters(id, name)'
        )
        .in('id', explicitNoteIds)
        .neq('status', 'ARCHIVED');

      const noteProdIds = (linkedNotes ?? []).map((n) => n.product_id).filter((id): id is string => Boolean(id));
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

    return sendSuccess(res, { ...course, products: product, related_notes: relatedNotes });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/courses/:id/notes', async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const noteId = assertValidUuid(req.body?.noteId, 'note ID');

    const [{ data: course }, { data: note }] = await Promise.all([
      supabaseAdmin.from('courses').select('id, title').eq('id', courseId).neq('status', 'ARCHIVED').maybeSingle(),
      supabaseAdmin.from('notes').select('id, title').eq('id', noteId).neq('status', 'ARCHIVED').maybeSingle(),
    ]);

    if (!course) return next(Errors.notFound('Course not found'));
    if (!note) return next(Errors.notFound('Study PDF not found'));

    const attachedNoteIds = await attachNoteToCourse(courseId, noteId, req.user!.id);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'COURSE_NOTE_ATTACHED',
      entityType: 'COURSE',
      entityId: courseId,
      metadata: { noteId, noteTitle: note.title },
    });

    return sendSuccess(
      res,
      { courseId, noteId, attachedNoteIds },
      `Attached "${note.title}" to "${course.title}".`,
      201
    );
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete('/courses/:id/notes/:noteId', async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const noteId = assertValidUuid(req.params.noteId, 'note ID');
    const attachedNoteIds = await detachNoteFromCourse(courseId, noteId, req.user!.id);

    // If this PDF was uploaded exclusively for courses (no standalone store product) and is not linked
    // to any remaining course, archive it so it never appears as an orphan in standalone Study PDFs
    const remainingCourses = await getCourseIdsForNote(noteId);
    if (remainingCourses.length === 0) {
      const { data: detachedNote } = await supabaseAdmin
        .from('notes')
        .select('id, is_free, product_id')
        .eq('id', noteId)
        .maybeSingle();
      if (detachedNote && !detachedNote.product_id) {
        await supabaseAdmin.from('notes').update({ status: 'ARCHIVED' }).eq('id', noteId);
      }
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'COURSE_NOTE_DETACHED',
      entityType: 'COURSE',
      entityId: courseId,
      metadata: { noteId },
    });

    return sendSuccess(res, { courseId, noteId, attachedNoteIds }, 'PDF detached from course content');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/courses', validateBody(createCourseSchema), async (req, res, next) => {
  try {
    const safeSlug = await ensureUniqueSlug('courses', req.body.slug);
    const { data: course, error } = await supabaseAdmin
      .from('courses')
      .insert({
        programme_id: req.body.programmeId,
        batch_id: req.body.batchId ?? null,
        title: req.body.title,
        slug: safeSlug,
        subtitle: req.body.subtitle ?? null,
        description: req.body.description ?? null,
        thumbnail_url: req.body.thumbnailUrl ?? null,
        is_free: req.body.isFree,
        status: req.body.status,
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error || !course) return next(error);

    let productId: string | null = course.product_id ?? null;
    if (!req.body.isFree) {
      const safePrice = Math.max(1, Number(req.body.priceInr) || 0);
      const { data: product, error: prodErr } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'COURSE',
          reference_id: course.id,
          programme_id: course.programme_id,
          batch_id: course.batch_id,
          title: course.title,
          description: course.subtitle,
          price_inr: safePrice,
          mrp_inr: Math.max(req.body.mrpInr, safePrice),
          is_active: course.status === 'PUBLISHED',
        })
        .select('id')
        .single();

      if (prodErr) return next(prodErr);
      if (product) {
        productId = product.id;
        await supabaseAdmin.from('courses').update({ product_id: product.id }).eq('id', course.id);
      }
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'COURSE_CREATED',
      entityType: 'COURSE',
      entityId: course.id,
    });

    return sendSuccess(res, { ...course, product_id: productId }, 'Course created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/courses/:id', validateBody(updateCourseSchema), async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const { data: existing } = await supabaseAdmin
      .from('courses')
      .select('id, programme_id, batch_id, title, subtitle, description, thumbnail_url, is_free, status, product_id')
      .eq('id', courseId)
      .maybeSingle();

    if (!existing) {
      return next(Errors.notFound('Course not found'));
    }

    const updates: Record<string, unknown> = {};
    if (req.body.programmeId !== undefined) updates.programme_id = req.body.programmeId;
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.subtitle !== undefined) updates.subtitle = req.body.subtitle;
    if (req.body.description !== undefined) updates.description = req.body.description;
    if (req.body.thumbnailUrl !== undefined) updates.thumbnail_url = req.body.thumbnailUrl;
    if (req.body.isFree !== undefined) updates.is_free = req.body.isFree;
    if (req.body.status !== undefined) updates.status = req.body.status;

    const hasPricingInput = req.body.priceInr !== undefined || req.body.mrpInr !== undefined;
    if (Object.keys(updates).length === 0 && !hasPricingInput) {
      return next(Errors.badRequest('No course fields provided to update'));
    }

    const finalTitle = (req.body.title ?? existing.title) as string;
    const finalSubtitle = (req.body.subtitle !== undefined ? req.body.subtitle : existing.subtitle) as string | null;
    const finalProgrammeId = (req.body.programmeId ?? existing.programme_id) as string;
    const finalIsFree = (req.body.isFree !== undefined ? req.body.isFree : existing.is_free) as boolean;
    const finalStatus = (req.body.status ?? existing.status) as string;

    let linkedProduct: { id: string; price_inr: number; mrp_inr: number; is_active: boolean } | null = null;
    if (existing.product_id) {
      const { data: existingProd } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr, is_active')
        .eq('id', existing.product_id)
        .maybeSingle();
      linkedProduct = existingProd ?? null;
    }

    if (!finalIsFree) {
      const nextPrice = Number(
        req.body.priceInr !== undefined ? req.body.priceInr : linkedProduct?.price_inr ?? 0
      );
      if (nextPrice < 1) {
        return next(Errors.badRequest('Paid courses must have a price of at least ₹1.'));
      }
      const nextMrp = Math.max(
        nextPrice,
        Number(req.body.mrpInr !== undefined ? req.body.mrpInr : linkedProduct?.mrp_inr ?? nextPrice)
      );

      const { data: upsertedProd, error: prodErr } = await supabaseAdmin
        .from('products')
        .upsert(
          {
            product_type: 'COURSE',
            reference_id: courseId,
            programme_id: finalProgrammeId,
            batch_id: existing.batch_id ?? null,
            title: finalTitle,
            description: finalSubtitle,
            price_inr: nextPrice,
            mrp_inr: nextMrp,
            is_active: finalStatus === 'PUBLISHED',
          },
          { onConflict: 'product_type,reference_id' }
        )
        .select('id, price_inr, mrp_inr, is_active')
        .single();

      if (prodErr || !upsertedProd) return next(prodErr);
      linkedProduct = upsertedProd;
      updates.product_id = upsertedProd.id;
    } else if (existing.product_id) {
      // Preserve FK history on past orders while cleanly deactivating product pricing
      await supabaseAdmin
        .from('products')
        .update({
          title: finalTitle,
          description: finalSubtitle,
          programme_id: finalProgrammeId,
          is_active: false,
        })
        .eq('id', existing.product_id);
      linkedProduct = null;
    }

    let updated;
    if (Object.keys(updates).length > 0) {
      const { data, error } = await supabaseAdmin
        .from('courses')
        .update(updates)
        .eq('id', courseId)
        .select('*, academic_programmes(id, name, class_level)')
        .single();
      if (error || !data) return next(error);
      updated = data;
    } else {
      const { data, error } = await supabaseAdmin
        .from('courses')
        .select('*, academic_programmes(id, name, class_level)')
        .eq('id', courseId)
        .single();
      if (error || !data) return next(error);
      updated = data;
    }

    // Clean up replaced managed thumbnail from Supabase Storage & LRU cache
    if (
      req.body.thumbnailUrl !== undefined &&
      existing.thumbnail_url &&
      existing.thumbnail_url !== req.body.thumbnailUrl
    ) {
      const parsedOld = parseManagedThumbnailUrl(existing.thumbnail_url);
      if (parsedOld) evictThumbnailFromCache(parsedOld.scope, parsedOld.fileName);
      await deleteManagedThumbnailByUrl(existing.thumbnail_url);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'COURSE_UPDATED',
      entityType: 'COURSE',
      entityId: courseId,
      metadata: { updatedFields: Object.keys(updates), finalIsFree, finalStatus },
    });

    return sendSuccess(res, { ...updated, products: linkedProduct }, 'Course updated successfully');
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete('/courses/:id', async (req, res, next) => {
  try {
    const courseId = assertValidUuid(req.params.id, 'course ID');
    const { data: course } = await supabaseAdmin
      .from('courses')
      .select('id, title, product_id, thumbnail_url')
      .eq('id', courseId)
      .maybeSingle();

    if (!course) {
      return next(Errors.notFound('Course not found'));
    }

    // Deactivate linked commerce product so no new orders can be placed
    if (course.product_id) {
      await supabaseAdmin.from('products').update({ is_active: false }).eq('id', course.product_id);
    } else {
      await supabaseAdmin
        .from('products')
        .update({ is_active: false })
        .eq('product_type', 'COURSE')
        .eq('reference_id', courseId);
    }

    // Clean up uploaded course thumbnail from storage if present
    if (course.thumbnail_url) {
      const parsedThumb = parseManagedThumbnailUrl(course.thumbnail_url);
      if (parsedThumb) evictThumbnailFromCache(parsedThumb.scope, parsedThumb.fileName);
      await deleteManagedThumbnailByUrl(course.thumbnail_url);
    }

    // Remove course from explicit PDF links map and archive any course-exclusive PDFs so they never leak into Study PDFs
    const exclusiveNoteIds = await removeCourseFromLinks(courseId, req.user!.id);
    if (exclusiveNoteIds.length > 0) {
      const { data: exclusiveNotes } = await supabaseAdmin
        .from('notes')
        .select('id, product_id')
        .in('id', exclusiveNoteIds);
      const orphanProductIds = (exclusiveNotes ?? [])
        .map((n) => n.product_id)
        .filter((id): id is string => Boolean(id));
      if (orphanProductIds.length > 0) {
        await supabaseAdmin.from('products').update({ is_active: false }).in('id', orphanProductIds);
      }
      await supabaseAdmin.from('notes').update({ status: 'ARCHIVED' }).in('id', exclusiveNoteIds);
    }

    // Attempt full deletion; if referenced by legacy records, cleanly archive so it vanishes immediately
    let mode: 'DELETED' | 'ARCHIVED' = 'DELETED';
    const { error: deleteErr } = await supabaseAdmin.from('courses').delete().eq('id', courseId);
    if (deleteErr) {
      mode = 'ARCHIVED';
      const { error: archiveErr } = await supabaseAdmin
        .from('courses')
        .update({ status: 'ARCHIVED', thumbnail_url: null })
        .eq('id', courseId);
      if (archiveErr) return next(archiveErr);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: mode === 'DELETED' ? 'COURSE_DELETED' : 'COURSE_ARCHIVED',
      entityType: 'COURSE',
      entityId: courseId,
      metadata: { title: course.title, mode },
    });

    return sendSuccess(
      res,
      { deleted: true, mode, courseId, title: course.title },
      `Course "${course.title}" deleted successfully.`
    );
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/course-modules', validateBody(createModuleSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('course_modules')
      .insert({
        course_id: req.body.courseId,
        subject_id: req.body.subjectId ?? null,
        title: req.body.title,
        description: req.body.description ?? null,
        display_order: req.body.displayOrder,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Module added', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/course-modules/:id', validateBody(updateModuleSchema), async (req, res, next) => {
  try {
    const moduleId = assertValidUuid(req.params.id, 'module ID');
    const updates: Record<string, unknown> = {};
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.subjectId !== undefined) updates.subject_id = req.body.subjectId;
    if (req.body.description !== undefined) updates.description = req.body.description;
    if (req.body.displayOrder !== undefined) updates.display_order = req.body.displayOrder;

    if (Object.keys(updates).length === 0) {
      return next(Errors.badRequest('No module fields provided to update'));
    }

    const { data, error } = await supabaseAdmin
      .from('course_modules')
      .update(updates)
      .eq('id', moduleId)
      .select('*, subjects(id, name, code)')
      .maybeSingle();

    if (error) return next(error);
    if (!data) return next(Errors.notFound('Course module not found'));
    return sendSuccess(res, data, 'Module updated');
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete('/course-modules/:id', async (req, res, next) => {
  try {
    const moduleId = assertValidUuid(req.params.id, 'module ID');
    const { data, error } = await supabaseAdmin
      .from('course_modules')
      .delete()
      .eq('id', moduleId)
      .select('id, title')
      .maybeSingle();

    if (error) return next(error);
    if (!data) return next(Errors.notFound('Course module not found'));
    return sendSuccess(res, { deleted: true, moduleId: data.id }, 'Module deleted');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/lessons', validateBody(createLessonSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('lessons')
      .insert({
        module_id: req.body.moduleId,
        chapter_id: req.body.chapterId ?? null,
        topic_id: req.body.topicId ?? null,
        title: req.body.title,
        description: req.body.description ?? null,
        video_provider: req.body.videoProvider,
        video_reference: req.body.videoReference,
        duration_seconds: req.body.durationSeconds,
        is_free_preview: req.body.isFreePreview,
        display_order: req.body.displayOrder,
        status: req.body.status,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Lesson created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/lessons/:id', validateBody(updateLessonSchema), async (req, res, next) => {
  try {
    const lessonId = assertValidUuid(req.params.id, 'lesson ID');
    const updates: Record<string, unknown> = {};
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.description !== undefined) updates.description = req.body.description;
    if (req.body.videoProvider !== undefined) updates.video_provider = req.body.videoProvider;
    if (req.body.videoReference !== undefined) updates.video_reference = req.body.videoReference;
    if (req.body.durationSeconds !== undefined) updates.duration_seconds = req.body.durationSeconds;
    if (req.body.isFreePreview !== undefined) updates.is_free_preview = req.body.isFreePreview;
    if (req.body.displayOrder !== undefined) updates.display_order = req.body.displayOrder;
    if (req.body.status !== undefined) updates.status = req.body.status;

    if (Object.keys(updates).length === 0) {
      return next(Errors.badRequest('No lesson fields provided to update'));
    }

    const { data, error } = await supabaseAdmin
      .from('lessons')
      .update(updates)
      .eq('id', lessonId)
      .select('*')
      .maybeSingle();

    if (error) return next(error);
    if (!data) return next(Errors.notFound('Lesson not found'));
    return sendSuccess(res, data, 'Lesson updated');
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete('/lessons/:id', async (req, res, next) => {
  try {
    const lessonId = assertValidUuid(req.params.id, 'lesson ID');
    const { data, error } = await supabaseAdmin
      .from('lessons')
      .delete()
      .eq('id', lessonId)
      .select('id, title')
      .maybeSingle();

    if (error) return next(error);
    if (!data) return next(Errors.notFound('Lesson not found'));
    return sendSuccess(res, { deleted: true, lessonId: data.id }, 'Lesson deleted');
  } catch (err) {
    return next(err);
  }
});

// Notes & Private Supabase Storage Master PDF Upload & Full Management
// Strictly segregated: returns ONLY standalone Master PDFs (excludes Course-only PDFs)
adminRouter.get('/notes', async (req, res, next) => {
  try {
    const includeCoursePdfs = req.query.includeCoursePdfs === 'true';
    const courseLinkedNoteIds = includeCoursePdfs ? new Set<string>() : await getAllCourseLinkedNoteIds();

    let query = supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(id, name), subjects(id, name, code), chapters(id, name)'
      )
      .neq('status', 'ARCHIVED');

    if (!includeCoursePdfs) {
      query = query.or('is_free.eq.true,product_id.not.is.null');
      if (courseLinkedNoteIds.size > 0) {
        query = query.not('id', 'in', `(${Array.from(courseLinkedNoteIds).join(',')})`);
      }
    }

    const { data, error } = await query.order('created_at', { ascending: false }).limit(300);

    if (error) return next(error);

    const visibleNotes = includeCoursePdfs
      ? data ?? []
      : filterStandaloneStudyPdfs(data ?? [], courseLinkedNoteIds);

    const productIds = visibleNotes.map((n) => n.product_id).filter((id): id is string => Boolean(id));
    let productMap = new Map<string, { id: string; price_inr: number; mrp_inr: number; is_active: boolean }>();
    if (productIds.length > 0) {
      const { data: prods } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr, is_active')
        .in('id', productIds);
      productMap = new Map((prods ?? []).map((p) => [p.id, p]));
    }

    const enriched = visibleNotes.map((n) => ({
      ...n,
      thumbnail_url: n.preview_object_key ?? null,
      products: n.product_id ? productMap.get(n.product_id) ?? null : null,
    }));

    return sendSuccess(res, enriched);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/notes/:id', validateBody(updateNoteSchema), async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    const { data: existing } = await supabaseAdmin
      .from('notes')
      .select(
        'id, product_id, programme_id, subject_id, chapter_id, title, summary, preview_object_key, is_free, access_mode, status'
      )
      .eq('id', noteId)
      .maybeSingle();

    if (!existing) {
      return next(Errors.notFound('Study note not found'));
    }

    const updates: Record<string, unknown> = {};
    if (req.body.programmeId !== undefined) updates.programme_id = req.body.programmeId;
    if (req.body.subjectId !== undefined) updates.subject_id = req.body.subjectId;
    if (req.body.chapterId !== undefined) updates.chapter_id = req.body.chapterId;
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.summary !== undefined) updates.summary = req.body.summary;
    if (req.body.thumbnailUrl !== undefined) updates.preview_object_key = req.body.thumbnailUrl;
    if (req.body.isFree !== undefined) updates.is_free = req.body.isFree;
    if (req.body.accessMode !== undefined) updates.access_mode = req.body.accessMode;
    if (req.body.status !== undefined) updates.status = req.body.status;

    const hasPricingInput = req.body.priceInr !== undefined || req.body.mrpInr !== undefined;
    if (Object.keys(updates).length === 0 && !hasPricingInput) {
      return next(Errors.badRequest('No study note fields provided to update'));
    }

    const finalTitle = (req.body.title ?? existing.title) as string;
    const finalSummary = (req.body.summary !== undefined ? req.body.summary : existing.summary) as string | null;
    const finalProgrammeId = (req.body.programmeId ?? existing.programme_id) as string;
    const finalSubjectId = (req.body.subjectId ?? existing.subject_id) as string;
    const finalIsFree = (req.body.isFree !== undefined ? req.body.isFree : existing.is_free) as boolean;
    const finalStatus = (req.body.status ?? existing.status) as string;

    // Ensure chapter folder always matches the final subject (prevents dangling cross-subject chapter links)
    const targetChapterId = (
      req.body.chapterId !== undefined ? req.body.chapterId : existing.chapter_id
    ) as string | null;
    if (targetChapterId) {
      const { data: chapterRow } = await supabaseAdmin
        .from('chapters')
        .select('id, subject_id')
        .eq('id', targetChapterId)
        .maybeSingle();
      if (!chapterRow || chapterRow.subject_id !== finalSubjectId) {
        if (req.body.chapterId !== undefined && req.body.chapterId !== null) {
          return next(Errors.badRequest('Selected chapter folder does not belong to the selected subject.'));
        }
        updates.chapter_id = null;
      }
    }

    const linkedCourseIds = await getCourseIdsForNote(noteId);
    const isCourseExclusive = linkedCourseIds.length > 0;

    let linkedProduct: { id: string; price_inr: number; mrp_inr: number; is_active: boolean } | null = null;
    if (existing.product_id) {
      const { data: existingProd } = await supabaseAdmin
        .from('products')
        .select('id, price_inr, mrp_inr, is_active')
        .eq('id', existing.product_id)
        .maybeSingle();
      linkedProduct = existingProd ?? null;
    }

    if (isCourseExclusive) {
      // Course-exclusive PDFs unlock strictly via their parent Course (never sold as standalone Master PDFs)
      if (existing.product_id) {
        await supabaseAdmin.from('products').update({ is_active: false }).eq('id', existing.product_id);
      }
      linkedProduct = null;
    } else if (!finalIsFree) {
      const nextPrice = Number(
        req.body.priceInr !== undefined ? req.body.priceInr : linkedProduct?.price_inr ?? 0
      );
      if (nextPrice < 1) {
        return next(Errors.badRequest('Paid study PDFs must have a price of at least ₹1.'));
      }
      const nextMrp = Math.max(
        nextPrice,
        Number(req.body.mrpInr !== undefined ? req.body.mrpInr : linkedProduct?.mrp_inr ?? nextPrice)
      );

      const { data: upsertedProd, error: prodErr } = await supabaseAdmin
        .from('products')
        .upsert(
          {
            product_type: 'NOTE',
            reference_id: noteId,
            programme_id: finalProgrammeId,
            title: finalTitle,
            description: finalSummary,
            price_inr: nextPrice,
            mrp_inr: nextMrp,
            is_active: finalStatus === 'PUBLISHED',
          },
          { onConflict: 'product_type,reference_id' }
        )
        .select('id, price_inr, mrp_inr, is_active')
        .single();

      if (prodErr || !upsertedProd) return next(prodErr);
      linkedProduct = upsertedProd;
      updates.product_id = upsertedProd.id;
    } else if (existing.product_id) {
      await supabaseAdmin
        .from('products')
        .update({
          title: finalTitle,
          description: finalSummary,
          programme_id: finalProgrammeId,
          is_active: false,
        })
        .eq('id', existing.product_id);
      linkedProduct = null;
    }

    let updated;
    if (Object.keys(updates).length > 0) {
      const { data, error } = await supabaseAdmin
        .from('notes')
        .update(updates)
        .eq('id', noteId)
        .select(
          'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(id, name), subjects(id, name, code), chapters(id, name)'
        )
        .single();
      if (error || !data) return next(error);
      updated = data;
    } else {
      const { data, error } = await supabaseAdmin
        .from('notes')
        .select(
          'id, product_id, programme_id, subject_id, chapter_id, topic_id, title, slug, summary, preview_object_key, is_free, access_mode, page_count, current_version, status, created_at, academic_programmes(id, name), subjects(id, name, code), chapters(id, name)'
        )
        .eq('id', noteId)
        .single();
      if (error || !data) return next(error);
      updated = data;
    }

    if (
      req.body.thumbnailUrl !== undefined &&
      existing.preview_object_key &&
      existing.preview_object_key !== req.body.thumbnailUrl
    ) {
      const parsedOld = parseManagedThumbnailUrl(existing.preview_object_key);
      if (parsedOld) evictThumbnailFromCache(parsedOld.scope, parsedOld.fileName);
      await deleteManagedThumbnailByUrl(existing.preview_object_key);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_UPDATED',
      entityType: 'NOTE',
      entityId: noteId,
      metadata: { updatedFields: Object.keys(updates), finalIsFree, finalStatus },
    });

    return sendSuccess(
      res,
      {
        ...updated,
        thumbnail_url: updated.preview_object_key ?? null,
        products: linkedProduct,
      },
      'Study note updated successfully'
    );
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/notes', upload.single('pdfFile'), async (req, res, next) => {
  try {
    const meta = createNoteMetadataSchema.parse(req.body);
    if (!req.file) {
      return next(Errors.badRequest('Master PDF file (pdfFile) is required'));
    }
    if (req.file.buffer.length < 5 || req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return next(Errors.badRequest('Uploaded file must be a valid PDF document (.pdf)'));
    }

    let resolvedProgrammeId = meta.programmeId;
    let verifiedCourseId: string | null = null;
    if (meta.courseId) {
      const { data: targetCourse } = await supabaseAdmin
        .from('courses')
        .select('id, programme_id')
        .eq('id', meta.courseId)
        .neq('status', 'ARCHIVED')
        .maybeSingle();
      if (!targetCourse) {
        return next(Errors.notFound('Target course not found for attaching PDF'));
      }
      verifiedCourseId = targetCourse.id;
      if (targetCourse.programme_id) {
        resolvedProgrammeId = targetCourse.programme_id;
      }
    }

    const safeSlug = await ensureUniqueSlug('notes', meta.slug);

    const { data: note, error } = await supabaseAdmin
      .from('notes')
      .insert({
        programme_id: resolvedProgrammeId,
        subject_id: meta.subjectId,
        chapter_id: meta.chapterId ?? null,
        topic_id: meta.topicId ?? null,
        title: meta.title,
        slug: safeSlug,
        summary: meta.summary ?? null,
        preview_object_key: meta.thumbnailUrl ?? null,
        is_free: meta.isFree,
        access_mode: meta.accessMode,
        status: meta.status,
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error || !note) return next(error);

    const optimized = await optimizeMasterPdfViaProcessor(req.file.buffer, req.file.originalname);
    const objectKey = `masters/notes/${note.id}/v1-${Date.now()}.pdf`;
    const { storageObjectId, sha256Hash } = await uploadPrivateMasterPdf({
      objectKey,
      buffer: optimized.buffer,
      uploadedBy: req.user!.id,
    });

    let fallbackPageCount = Number(req.body.pageCount) || 1;
    if (!optimized.pageCount) {
      try {
        const parsedPdf = await PDFDocument.load(optimized.buffer, { ignoreEncryption: true });
        fallbackPageCount = Math.max(1, parsedPdf.getPageCount());
      } catch {
        // Keep fallback
      }
    }
    const detectedPageCount = optimized.pageCount ?? fallbackPageCount;
    await supabaseAdmin.from('notes').update({ page_count: detectedPageCount }).eq('id', note.id);

    const { data: version } = await supabaseAdmin
      .from('note_versions')
      .insert({
        note_id: note.id,
        version_number: 1,
        storage_object_id: storageObjectId,
        storage_object_key: objectKey,
        sha256_hash: sha256Hash,
        file_size_bytes: optimized.buffer.length,
        page_count: detectedPageCount,
        changelog: meta.changelog || 'Initial release',
        uploaded_by: req.user!.id,
      })
      .select('*')
      .single();

    if (version) {
      await supabaseAdmin.from('note_files').insert({
        note_id: note.id,
        active_version_id: version.id,
      });
    }

    // Only create a standalone NOTE commerce product for Master PDFs (NOT for Course-exclusive PDFs,
    // which unlock strictly through their parent Course!)
    if (!meta.isFree && !verifiedCourseId) {
      const safePrice = Math.max(1, Number(meta.priceInr) || 0);
      const { data: product, error: prodErr } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'NOTE',
          reference_id: note.id,
          programme_id: note.programme_id,
          title: note.title,
          description: note.summary,
          price_inr: safePrice,
          mrp_inr: Math.max(meta.mrpInr, safePrice),
          is_active: note.status === 'PUBLISHED',
        })
        .select('id')
        .single();

      if (prodErr) return next(prodErr);
      if (product) {
        await supabaseAdmin.from('notes').update({ product_id: product.id }).eq('id', note.id);
        note.product_id = product.id;
      }
    }
    note.page_count = detectedPageCount;

    if (verifiedCourseId) {
      await attachNoteToCourse(verifiedCourseId, note.id, req.user!.id);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_UPLOADED_TO_PRIVATE_STORAGE',
      entityType: 'NOTE',
      entityId: note.id,
      metadata: { sha256Hash, objectKey, attachedCourseId: verifiedCourseId },
    });

    return sendSuccess(
      res,
      { note, version, attachedCourseId: verifiedCourseId },
      verifiedCourseId
        ? 'Study PDF uploaded and linked directly into course content'
        : 'Study note uploaded to private storage',
      201
    );
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/notes/:id/versions', upload.single('pdfFile'), async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    if (!req.file) {
      return next(Errors.badRequest('Master PDF file (pdfFile) is required'));
    }
    if (req.file.buffer.length < 5 || req.file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      return next(Errors.badRequest('Uploaded file must be a valid PDF document (.pdf)'));
    }

    const { data: note } = await supabaseAdmin
      .from('notes')
      .select('id, current_version')
      .eq('id', noteId)
      .maybeSingle();

    if (!note) {
      return next(Errors.notFound('Study note not found'));
    }

    const nextVersionNumber = (note.current_version ?? 0) + 1;
    const optimized = await optimizeMasterPdfViaProcessor(req.file.buffer, req.file.originalname);
    const objectKey = `masters/notes/${note.id}/v${nextVersionNumber}-${Date.now()}.pdf`;
    const { storageObjectId, sha256Hash } = await uploadPrivateMasterPdf({
      objectKey,
      buffer: optimized.buffer,
      uploadedBy: req.user!.id,
    });

    let fallbackVersionPages = Number(req.body.pageCount) || 1;
    if (!optimized.pageCount) {
      try {
        const parsedPdf = await PDFDocument.load(optimized.buffer, { ignoreEncryption: true });
        fallbackVersionPages = Math.max(1, parsedPdf.getPageCount());
      } catch {
        // Keep fallback
      }
    }
    const pageCount = optimized.pageCount ?? fallbackVersionPages;
    const { data: version, error: versionErr } = await supabaseAdmin
      .from('note_versions')
      .insert({
        note_id: note.id,
        version_number: nextVersionNumber,
        storage_object_id: storageObjectId,
        storage_object_key: objectKey,
        sha256_hash: sha256Hash,
        file_size_bytes: optimized.buffer.length,
        page_count: pageCount,
        changelog: String(req.body.changelog || `Version ${nextVersionNumber} release`),
        uploaded_by: req.user!.id,
      })
      .select('*')
      .single();

    if (versionErr || !version) return next(versionErr);

    await Promise.all([
      supabaseAdmin
        .from('note_files')
        .upsert({ note_id: note.id, active_version_id: version.id }, { onConflict: 'note_id' }),
      supabaseAdmin
        .from('notes')
        .update({ current_version: nextVersionNumber, page_count: pageCount })
        .eq('id', note.id),
    ]);

    // Auto-free previous superseded PDF version(s) so replacing a PDF never doubles Master storage
    void purgeSupersededNoteVersions({ noteId: note.id, limit: 10 }).catch(() => undefined);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_VERSION_UPLOADED_TO_PRIVATE_STORAGE',
      entityType: 'NOTE',
      entityId: note.id,
      metadata: { versionNumber: nextVersionNumber, sha256Hash, objectKey },
    });

    return sendSuccess(res, version, 'New study note version uploaded', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/notes/:id/thumbnail', validateBody(updateNoteThumbnailSchema), async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    const { data: existing } = await supabaseAdmin
      .from('notes')
      .select('id, title, preview_object_key')
      .eq('id', noteId)
      .maybeSingle();

    if (!existing) {
      return next(Errors.notFound('Study note not found'));
    }

    const { data: updated, error } = await supabaseAdmin
      .from('notes')
      .update({ preview_object_key: req.body.thumbnailUrl })
      .eq('id', noteId)
      .select('*')
      .single();

    if (error || !updated) return next(error);

    if (existing.preview_object_key && existing.preview_object_key !== req.body.thumbnailUrl) {
      const parsedOld = parseManagedThumbnailUrl(existing.preview_object_key);
      if (parsedOld) evictThumbnailFromCache(parsedOld.scope, parsedOld.fileName);
      await deleteManagedThumbnailByUrl(existing.preview_object_key);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_THUMBNAIL_UPDATED',
      entityType: 'NOTE',
      entityId: noteId,
    });

    return sendSuccess(
      res,
      { ...updated, thumbnail_url: updated.preview_object_key ?? null },
      'Note thumbnail updated'
    );
  } catch (err) {
    return next(err);
  }
});

adminRouter.delete('/notes/:id', async (req, res, next) => {
  try {
    const noteId = assertValidUuid(req.params.id, 'note ID');
    const { data: note } = await supabaseAdmin
      .from('notes')
      .select('id, title, product_id, preview_object_key')
      .eq('id', noteId)
      .maybeSingle();

    if (!note) {
      return next(Errors.notFound('Study note not found'));
    }

    const [{ data: versions }, { data: generated }] = await Promise.all([
      supabaseAdmin.from('note_versions').select('id, storage_object_key').eq('note_id', note.id),
      supabaseAdmin
        .from('generated_files')
        .select('id, supabase_object_path')
        .eq('note_id', note.id)
        .is('purged_at', null),
    ]);

    for (const gen of generated ?? []) {
      try {
        await deleteSupabaseGeneratedFile(gen.supabase_object_path);
      } catch {
        // Ignore already-purged generated files
      }
    }
    for (const ver of versions ?? []) {
      try {
        await deletePrivateMasterObject(ver.storage_object_key);
      } catch {
        // Ignore already-deleted master objects
      }
    }

    if (note.preview_object_key) {
      const parsedThumb = parseManagedThumbnailUrl(note.preview_object_key);
      if (parsedThumb) evictThumbnailFromCache(parsedThumb.scope, parsedThumb.fileName);
      await deleteManagedThumbnailByUrl(note.preview_object_key);
    }

    if (note.product_id) {
      await supabaseAdmin.from('products').update({ is_active: false }).eq('id', note.product_id);
    }

    await supabaseAdmin
      .from('generated_files')
      .update({ purged_at: new Date().toISOString() })
      .eq('note_id', note.id)
      .is('purged_at', null);

    await removeNoteFromAllCourses(note.id, req.user!.id);
    await supabaseAdmin.from('note_files').delete().eq('note_id', note.id);
    await supabaseAdmin.from('notes').update({ status: 'ARCHIVED', preview_object_key: null }).eq('id', note.id);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_STORAGE_FILES_DELETED',
      entityType: 'NOTE',
      entityId: note.id,
      metadata: {
        deletedVersions: (versions ?? []).length,
        deletedGeneratedArtifacts: (generated ?? []).length,
      },
    });

    return sendSuccess(
      res,
      {
        noteId: note.id,
        archived: true,
        deletedMasterFiles: (versions ?? []).length,
        deletedGeneratedFiles: (generated ?? []).length,
      },
      'Study note storage objects deleted and note archived'
    );
  } catch (err) {
    return next(err);
  }
});

// Completed Payments & Revenue Ledger (Manual admin approval has been permanently removed)
adminRouter.get('/payments', async (req, res, next) => {
  try {
    let query = supabaseAdmin
      .from('payment_orders')
      .select('*, profiles(id, full_name, email), products(id, title, product_type)');

    const requestedStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : '';
    if (requestedStatus === 'APPROVED' || requestedStatus === 'REJECTED') {
      query = query.eq('status', requestedStatus);
    } else {
      // Never clutter Admin with unpaid / abandoned checkout attempts or manual approval requests
      query = query.in('status', ['APPROVED', 'REJECTED']);
    }

    const { data, error } = await query.order('created_at', { ascending: false }).limit(100);
    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.get('/payment-gateway/status', async (_req, res, next) => {
  try {
    const [upiConfig, bridge] = await Promise.all([
      getMerchantUpiConfig(),
      getOrCreateIndependentBridgeConfig({ includeHeartbeat: true }),
    ]);
    return sendSuccess(res, {
      gatewayMode: 'INDEPENDENT_UPI',
      upiConfigured: upiConfig.configured,
      merchantUpiId: upiConfig.upiId,
      merchantName: upiConfig.merchantName,
      bridgeWebhookUrl: bridge.webhookUrl,
      bridgePingUrl: bridge.pingUrl,
      bridgeSecret: bridge.secret,
      bridgeSecretSource: bridge.source,
      bridgeConnected: bridge.bridgeConnected,
      lastBridgeHeartbeatAt: bridge.lastHeartbeatAt,
      lastBridgeSource: bridge.lastHeartbeatSource,
    });
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/payment-gateway/rotate-secret', async (req, res, next) => {
  try {
    const bridge = await rotateIndependentBridgeSecret(req.user!.id);
    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'INDEPENDENT_UPI_BRIDGE_SECRET_ROTATED',
      entityType: 'PLATFORM_SETTING',
      entityId: 'upi_autoverify_bridge',
    });
    return sendSuccess(res, {
      bridgeWebhookUrl: bridge.webhookUrl,
      bridgeSecret: bridge.secret,
      bridgeSecretSource: bridge.source,
    }, 'Bridge secret rotated');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/payment-gateway/test-alert', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as { title?: unknown; text?: unknown };
    const text = typeof body.text === 'string' ? body.text : '';
    const title = typeof body.title === 'string' ? body.title : undefined;
    if (!text.trim()) {
      return next(Errors.badRequest('Sample bank alert text is required.'));
    }
    const parsed = parseIndianBankCreditAlert(title, text.slice(0, 4000));
    return sendSuccess(res, parsed, 'Alert parsed');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/payments/:id/verify', (_req, _res, next) =>
  next(
    Errors.gone(
      'Manual admin payment approval has been removed. All student payments verify and unlock automatically.'
    )
  )
);

adminRouter.post('/payments/:id/reject', validateBody(adminRejectPaymentSchema), async (req, res, next) => {
  try {
    const orderId = assertValidUuid(req.params.id, 'payment order ID');
    await adminRejectPaymentOrder({
      orderId,
      adminId: req.user!.id,
      rejectionReason: req.body.rejectionReason,
    });
    return sendSuccess(res, { rejected: true }, 'Payment order rejected');
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/entitlements/:id', async (req, res, next) => {
  try {
    const entId = assertValidUuid(req.params.id, 'entitlement ID');
    const { status, expiresAt, revokedReason } = req.body as {
      status?: 'ACTIVE' | 'REVOKED';
      expiresAt?: string;
      revokedReason?: string;
    };
    const updates: Record<string, unknown> = {};
    if (status) {
      updates.status = status;
      if (status === 'REVOKED') {
        updates.revoked_by = req.user!.id;
        updates.revoked_reason = revokedReason || 'Revoked by administrator';
      }
    }
    if (expiresAt) updates.expires_at = expiresAt;

    const { data } = await supabaseAdmin
      .from('entitlements')
      .update(updates)
      .eq('id', entId)
      .select('*')
      .single();

    if (status === 'REVOKED' && data) {
      await supabaseAdmin
        .from('enrollments')
        .update({ status: 'REVOKED' })
        .eq('entitlement_id', data.id);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'ENTITLEMENT_UPDATED',
      entityType: 'ENTITLEMENT',
      entityId: entId,
      metadata: updates,
    });

    return sendSuccess(res, data, 'Entitlement updated');
  } catch (err) {
    return next(err);
  }
});

// Coupons & Refunds
adminRouter.get('/coupons', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin.from('coupons').select('*').order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/coupons', validateBody(createCouponSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('coupons')
      .insert({
        code: req.body.code,
        discount_type: req.body.discountType,
        discount_value: req.body.discountValue,
        max_discount_inr: req.body.maxDiscountInr ?? null,
        min_order_inr: req.body.minOrderInr,
        usage_limit: req.body.usageLimit ?? null,
        valid_until: req.body.validUntil ?? null,
        is_active: req.body.isActive,
        created_by: req.user!.id,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Coupon created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/refunds', validateBody(createRefundSchema), async (req, res, next) => {
  try {
    const { data: purchase } = await supabaseAdmin
      .from('purchases')
      .select('*')
      .eq('id', req.body.purchaseId)
      .single();

    if (!purchase) return next(Errors.notFound('Purchase not found'));
    if (Number(req.body.refundAmountInr) > Number(purchase.amount_paid_inr)) {
      return next(Errors.badRequest('Refund amount cannot exceed the original paid amount.'));
    }

    const { data: refund, error } = await supabaseAdmin
      .from('refunds')
      .insert({
        purchase_id: purchase.id,
        payment_order_id: purchase.payment_order_id,
        user_id: purchase.user_id,
        refund_amount_inr: req.body.refundAmountInr,
        upi_refund_utr: req.body.upiRefundUtr ?? null,
        reason: req.body.reason,
        status: req.body.upiRefundUtr ? 'COMPLETED' : 'INITIATED',
        processed_by: req.user!.id,
        completed_at: req.body.upiRefundUtr ? new Date().toISOString() : null,
      })
      .select('*')
      .single();

    if (error) return next(error);

    if (req.body.revokeEntitlement) {
      const { data: revokedEnts } = await supabaseAdmin
        .from('entitlements')
        .update({ status: 'REVOKED', revoked_by: req.user!.id, revoked_reason: `Refunded: ${req.body.reason}` })
        .eq('purchase_id', purchase.id)
        .select('id');

      const entIds = (revokedEnts ?? []).map((e) => e.id as string);
      if (entIds.length > 0) {
        await supabaseAdmin
          .from('enrollments')
          .update({ status: 'REVOKED' })
          .in('entitlement_id', entIds);
      }

      if (purchase.payment_order_id) {
        await supabaseAdmin
          .from('payment_orders')
          .update({ status: 'REFUNDED' })
          .eq('id', purchase.payment_order_id);
      }
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'REFUND_RECORDED',
      entityType: 'PURCHASE',
      entityId: purchase.id,
      metadata: { refundAmountInr: req.body.refundAmountInr },
    });

    void (async () => {
      const { data: student } = await supabaseAdmin
        .from('profiles')
        .select('id, email, full_name')
        .eq('id', purchase.user_id)
        .maybeSingle();
      if (student?.email) {
        await sendPaymentRefundEmail({
          userId: student.id,
          to: student.email,
          studentName: student.full_name,
          purchaseCode: purchase.purchase_code ?? null,
          refundAmountInr: Number(req.body.refundAmountInr),
          upiRefundUtr: req.body.upiRefundUtr ?? null,
          reason: req.body.reason,
          status: req.body.upiRefundUtr ? 'COMPLETED' : 'INITIATED',
          entitlementRevoked: Boolean(req.body.revokeEntitlement),
        });
      }
    })().catch(() => undefined);

    return sendSuccess(res, refund, 'Refund recorded', 201);
  } catch (err) {
    return next(err);
  }
});

// Test Series & Examinations Creation
adminRouter.post('/test-series', validateBody(createTestSeriesSchema), async (req, res, next) => {
  try {
    const { data: series, error } = await supabaseAdmin
      .from('test_series')
      .insert({
        programme_id: req.body.programmeId,
        title: req.body.title,
        slug: req.body.slug,
        description: req.body.description ?? null,
        is_free: req.body.isFree,
        status: req.body.status,
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error || !series) return next(error);

    if (!req.body.isFree) {
      const safePrice = Math.max(1, Number(req.body.priceInr) || 0);
      const { data: product, error: prodErr } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'TEST_SERIES',
          reference_id: series.id,
          programme_id: series.programme_id,
          title: series.title,
          description: series.description,
          price_inr: safePrice,
          mrp_inr: Math.max(req.body.mrpInr, safePrice),
          is_active: series.status === 'PUBLISHED',
        })
        .select('id')
        .single();

      if (prodErr) return next(prodErr);
      if (product) {
        await supabaseAdmin.from('test_series').update({ product_id: product.id }).eq('id', series.id);
      }
    }

    return sendSuccess(res, series, 'Test series created', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/tests', validateBody(createTestSchema), async (req, res, next) => {
  try {
    const { data: test, error } = await supabaseAdmin
      .from('tests')
      .insert({
        test_series_id: req.body.testSeriesId ?? null,
        programme_id: req.body.programmeId,
        subject_id: req.body.subjectId ?? null,
        chapter_id: req.body.chapterId ?? null,
        title: req.body.title,
        exam_type: req.body.examType,
        duration_minutes: req.body.durationMinutes,
        total_marks: req.body.totalMarks,
        instructions: req.body.instructions,
        ...(req.body.markingScheme ? { marking_scheme: req.body.markingScheme } : {}),
        is_free: req.body.isFree,
        scheduled_at: req.body.scheduledAt ?? null,
        status: req.body.status,
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error || !test) return next(error);

    await supabaseAdmin.from('test_questions').insert(
      req.body.questionIds.map((qId: string, idx: number) => ({
        test_id: test.id,
        question_id: qId,
        display_order: idx + 1,
      }))
    );

    return sendSuccess(res, test, 'Examination created', 201);
  } catch (err) {
    return next(err);
  }
});

// Assignments Creation & Grading
adminRouter.post('/assignments', validateBody(createAssignmentSchema), async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('assignments')
      .insert({
        programme_id: req.body.programmeId,
        batch_id: req.body.batchId ?? null,
        subject_id: req.body.subjectId,
        chapter_id: req.body.chapterId ?? null,
        title: req.body.title,
        instructions: req.body.instructions,
        max_marks: req.body.maxMarks,
        due_at: req.body.dueAt,
        status: req.body.status,
        created_by: req.user!.id,
      })
      .select('*')
      .single();
    if (error) return next(error);
    return sendSuccess(res, data, 'Assignment published', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.patch('/assignment-submissions/:id/grade', validateBody(gradeAssignmentSchema), async (req, res, next) => {
  try {
    const submissionId = assertValidUuid(req.params.id, 'submission ID');
    const { data } = await supabaseAdmin
      .from('assignment_submissions')
      .update({
        marks_awarded: req.body.marksAwarded,
        admin_feedback: req.body.adminFeedback ?? null,
        status: req.body.status,
        graded_by: req.user!.id,
        graded_at: new Date().toISOString(),
      })
      .eq('id', submissionId)
      .select('*')
      .single();

    if (data) {
      await createInAppNotification({
        userId: data.user_id,
        category: 'ASSIGNMENT',
        title: 'Assignment Graded',
        message: `Your assignment submission received ${req.body.marksAwarded} marks.`,
        actionUrl: '/dashboard?tab=assignments',
      });
    }

    return sendSuccess(res, data, 'Submission graded');
  } catch (err) {
    return next(err);
  }
});

// Announcements, Push Broadcasts, Audit Logs, Security Events, Platform Settings
const adminPushSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(2).max(240),
  url: z.string().trim().max(200).optional(),
});

adminRouter.get('/push/status', (_req, res) => {
  return sendSuccess(res, { configured: isPushConfigured() });
});

adminRouter.post('/push/broadcast', validateBody(adminPushSchema), async (req, res, next) => {
  try {
    const { title, body, url } = req.body as z.infer<typeof adminPushSchema>;
    const result = await broadcastPushToAll({
      title,
      body,
      url: url || '/',
    });
    return sendSuccess(res, { configured: isPushConfigured(), ...result }, 'Push broadcast processed');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/announcements', async (req, res, next) => {
  try {
    const { title, body, isPinned } = req.body as { title: string; body: string; isPinned?: boolean };
    const { data, error } = await supabaseAdmin
      .from('announcements')
      .insert({
        title,
        body,
        is_pinned: Boolean(isPinned),
        published_by: req.user!.id,
      })
      .select('*')
      .single();
    if (error) return next(error);
    void broadcastPushToAll({
      title: `ConceptCleared: ${String(title || 'New Announcement')}`,
      body: String(body || 'Check the latest update in your app.'),
      url: '/',
    });
    return sendSuccess(res, data, 'Announcement broadcast', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.get('/audit-logs', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.get('/security-events', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('security_events')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.get('/settings', async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('platform_settings')
      .select('*')
      .neq('key', 'upi_autoverify_bridge');
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.put('/settings/:key', async (req, res, next) => {
  try {
    if (req.params.key === 'upi_autoverify_bridge') {
      return next(Errors.forbidden('Use the secret rotation endpoint to manage the bridge secret.'));
    }
    if (req.params.key === 'upi_config') {
      const val = (req.body?.value ?? {}) as { upiId?: unknown; merchantName?: unknown };
      const upiId = typeof val.upiId === 'string' ? val.upiId.trim() : '';
      const merchantName = typeof val.merchantName === 'string' ? val.merchantName.trim() : 'ConceptCleared Education';
      if (!isValidUpiId(upiId)) {
        return next(Errors.badRequest('Please enter a valid Merchant UPI ID (e.g. yourname@okaxis or business@ybl).'));
      }
      if (merchantName.length < 2 || merchantName.length > 80) {
        return next(Errors.badRequest('Merchant display name must be 2 to 80 characters.'));
      }
      req.body.value = { upiId, merchantName };
    }
    const { data, error } = await supabaseAdmin
      .from('platform_settings')
      .upsert(
        {
          key: req.params.key,
          value: req.body.value,
          description: req.body.description ?? null,
          updated_by: req.user!.id,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'key' }
      )
      .select('*')
      .single();

    if (error) return next(error);
    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'PLATFORM_SETTING_UPDATED',
      entityType: 'PLATFORM_SETTING',
      entityId: req.params.key,
    });
    return sendSuccess(res, data, 'Platform setting saved');
  } catch (err) {
    return next(err);
  }
});

// Smart Storage Quota Telemetry & One-Click Cleanup (Zero-Cost Supabase Free Tier Optimization)
adminRouter.get('/storage/stats', async (_req, res, next) => {
  try {
    const stats = await getStorageUsageStats();
    return sendSuccess(res, stats);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/storage/cleanup', async (req, res, next) => {
  try {
    const body = (req.body ?? {}) as {
      forceAllGenerated?: boolean;
      purgeExpiredChat?: boolean;
      forceAllChatMedia?: boolean;
      pruneLogs?: boolean;
      pruneAbandonedOrders?: boolean;
      purgeSupersededVersions?: boolean;
    };
    const hasExplicitFlags =
      body.purgeExpiredChat !== undefined ||
      body.forceAllChatMedia !== undefined ||
      body.pruneLogs !== undefined ||
      body.pruneAbandonedOrders !== undefined ||
      body.purgeSupersededVersions !== undefined;

    const options = {
      forceAllGenerated: Boolean(body.forceAllGenerated),
      purgeExpiredChat: body.purgeExpiredChat ?? true,
      forceAllChatMedia: Boolean(body.forceAllChatMedia),
      pruneLogs: hasExplicitFlags ? Boolean(body.pruneLogs) : true,
      pruneAbandonedOrders: hasExplicitFlags ? Boolean(body.pruneAbandonedOrders) : true,
      purgeSupersededVersions: hasExplicitFlags ? Boolean(body.purgeSupersededVersions) : true,
      limit: 250,
    };

    const result = await runSmartStorageCleanup(options);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'SMART_STORAGE_CLEANUP_EXECUTED',
      entityType: 'STORAGE',
      metadata: { ...options, ...result },
    });

    const stats = await getStorageUsageStats();
    const parts: string[] = [];
    if (result.purgedGeneratedFiles > 0) parts.push(`${result.purgedGeneratedFiles} PDF cache`);
    if (result.purgedTempFiles > 0) parts.push(`${result.purgedTempFiles} temp`);
    if (result.purgedChatMessages > 0) parts.push(`${result.purgedChatMessages} old chat msg`);
    if (result.purgedChatImages > 0) parts.push(`${result.purgedChatImages} chat photo(s)`);
    if (result.prunedLogRows > 0) parts.push(`${result.prunedLogRows} old log row(s)`);
    if (result.purgedAbandonedOrders > 0) parts.push(`${result.purgedAbandonedOrders} unpaid expired order(s)`);
    if (result.purgedSupersededVersions > 0) parts.push(`${result.purgedSupersededVersions} replaced PDF version(s)`);

    const summaryText =
      parts.length > 0
        ? `Cleaned ${parts.join(', ')}.`
        : 'Storage & database are already clean — nothing eligible to remove.';

    return sendSuccess(res, { ...result, stats }, summaryText);
  } catch (err) {
    return next(err);
  }
});
