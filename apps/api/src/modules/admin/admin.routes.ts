import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import {
  adminRejectPaymentSchema,
  adminVerifyPaymentSchema,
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
} from '../../validators/courses.schema';
import { createNoteMetadataSchema, updateNoteThumbnailSchema } from '../../validators/notes.schema';
import { createTestSchema, createTestSeriesSchema } from '../../validators/exams.schema';
import { createAssignmentSchema, gradeAssignmentSchema } from '../../validators/assignments.schema';
import { adminApprovePaymentOrder, adminRejectPaymentOrder } from '../../services/payment.service';
import {
  deleteManagedThumbnailByUrl,
  deletePrivateMasterObject,
  deleteSupabaseGeneratedFile,
  getStorageUsageStats,
  optimizeMasterPdfViaProcessor,
  parseManagedThumbnailUrl,
  runSmartStorageCleanup,
  uploadPrivateMasterPdf,
  uploadPublicThumbnail,
} from '../../services/storage.service';
import { evictThumbnailFromCache } from '../media/media.routes';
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
      { count: publishedNotes },
      { count: pendingPayments },
      { data: approvedOrders },
      { count: totalAttempts },
      { count: unresolvedSecurityEvents },
    ] = await Promise.all([
      supabaseAdmin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'STUDENT'),
      supabaseAdmin.from('courses').select('id', { count: 'exact', head: true }).eq('status', 'PUBLISHED'),
      supabaseAdmin.from('notes').select('id', { count: 'exact', head: true }).eq('status', 'PUBLISHED'),
      supabaseAdmin.from('payment_orders').select('id', { count: 'exact', head: true }).eq('status', 'UNDER_REVIEW'),
      supabaseAdmin.from('payment_orders').select('final_amount_inr').eq('status', 'APPROVED'),
      supabaseAdmin.from('test_attempts').select('id', { count: 'exact', head: true }),
      supabaseAdmin.from('security_events').select('id', { count: 'exact', head: true }).eq('resolved', false),
    ]);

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
      .eq('id', req.params.id)
      .eq('role', 'STUDENT')
      .select('*')
      .single();

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: `STUDENT_${status}`,
      entityType: 'PROFILE',
      entityId: req.params.id,
      metadata: { reason },
    });

    return sendSuccess(res, data, `Student status updated to ${status}`);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/students/:id/reset-device', async (req, res, next) => {
  try {
    const { reason } = req.body as { reason?: string };
    await supabaseAdmin
      .from('devices')
      .update({
        is_active: false,
        revoked_at: new Date().toISOString(),
        revoked_by: req.user!.id,
        revoked_reason: reason || 'Admin-assisted device reset',
      })
      .eq('user_id', req.params.id)
      .eq('is_active', true);

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'STUDENT_DEVICE_RESET',
      entityType: 'PROFILE',
      entityId: req.params.id,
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
adminRouter.post('/courses', validateBody(createCourseSchema), async (req, res, next) => {
  try {
    const { data: course, error } = await supabaseAdmin
      .from('courses')
      .insert({
        programme_id: req.body.programmeId,
        batch_id: req.body.batchId ?? null,
        title: req.body.title,
        slug: req.body.slug,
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
      const { data: product } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'COURSE',
          reference_id: course.id,
          programme_id: course.programme_id,
          batch_id: course.batch_id,
          title: course.title,
          description: course.subtitle,
          price_inr: req.body.priceInr,
          mrp_inr: Math.max(req.body.mrpInr, req.body.priceInr),
        })
        .select('id')
        .single();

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
      .select('id, title, thumbnail_url, product_id')
      .eq('id', courseId)
      .maybeSingle();

    if (!existing) {
      return next(Errors.notFound('Course not found'));
    }

    const updates: Record<string, unknown> = {};
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.subtitle !== undefined) updates.subtitle = req.body.subtitle;
    if (req.body.description !== undefined) updates.description = req.body.description;
    if (req.body.thumbnailUrl !== undefined) updates.thumbnail_url = req.body.thumbnailUrl;
    if (req.body.status !== undefined) updates.status = req.body.status;

    if (Object.keys(updates).length === 0) {
      return next(Errors.badRequest('No course fields provided to update'));
    }

    const { data: updated, error } = await supabaseAdmin
      .from('courses')
      .update(updates)
      .eq('id', courseId)
      .select('*')
      .single();

    if (error || !updated) return next(error);

    if (req.body.title !== undefined && existing.product_id) {
      await supabaseAdmin.from('products').update({ title: req.body.title }).eq('id', existing.product_id);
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
      metadata: { updatedFields: Object.keys(updates) },
    });

    return sendSuccess(res, updated, 'Course updated');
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

// Notes & Private Supabase Storage Master PDF Upload
adminRouter.post('/notes', upload.single('pdfFile'), async (req, res, next) => {
  try {
    const meta = createNoteMetadataSchema.parse(req.body);
    if (!req.file) {
      return next(Errors.badRequest('Master PDF file (pdfFile) is required'));
    }

    const { data: note, error } = await supabaseAdmin
      .from('notes')
      .insert({
        programme_id: meta.programmeId,
        subject_id: meta.subjectId,
        chapter_id: meta.chapterId ?? null,
        topic_id: meta.topicId ?? null,
        title: meta.title,
        slug: meta.slug,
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

    const detectedPageCount = optimized.pageCount ?? (Number(req.body.pageCount) || 1);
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

    if (!meta.isFree) {
      const { data: product } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'NOTE',
          reference_id: note.id,
          programme_id: note.programme_id,
          title: note.title,
          description: note.summary,
          price_inr: meta.priceInr,
          mrp_inr: Math.max(meta.mrpInr, meta.priceInr),
        })
        .select('id')
        .single();

      if (product) {
        await supabaseAdmin.from('notes').update({ product_id: product.id }).eq('id', note.id);
      }
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'NOTE_UPLOADED_TO_PRIVATE_STORAGE',
      entityType: 'NOTE',
      entityId: note.id,
      metadata: { sha256Hash, objectKey },
    });

    return sendSuccess(res, { note, version }, 'Study note uploaded to private storage', 201);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/notes/:id/versions', upload.single('pdfFile'), async (req, res, next) => {
  try {
    if (!req.file) {
      return next(Errors.badRequest('Master PDF file (pdfFile) is required'));
    }

    const { data: note } = await supabaseAdmin
      .from('notes')
      .select('id, current_version')
      .eq('id', req.params.id)
      .single();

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

    const pageCount = optimized.pageCount ?? (Number(req.body.pageCount) || 1);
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

// Manual UPI Payments Verification & Entitlement Management
adminRouter.get('/payments', async (req, res, next) => {
  try {
    let query = supabaseAdmin
      .from('payment_orders')
      .select('*, profiles(id, full_name, email), products(id, title, product_type)');
    if (req.query.status) query = query.eq('status', String(req.query.status));
    const { data } = await query.order('created_at', { ascending: false }).limit(100);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/payments/:id/verify', validateBody(adminVerifyPaymentSchema), async (req, res, next) => {
  try {
    const result = await adminApprovePaymentOrder({
      orderId: req.params.id,
      adminId: req.user!.id,
      verifiedAmountInr: req.body.verifiedAmountInr,
      notes: req.body.notes,
    });
    return sendSuccess(res, result, 'Payment verified and entitlement activated');
  } catch (err) {
    return next(err);
  }
});

adminRouter.post('/payments/:id/reject', validateBody(adminRejectPaymentSchema), async (req, res, next) => {
  try {
    await adminRejectPaymentOrder({
      orderId: req.params.id,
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
      .eq('id', req.params.id)
      .select('*')
      .single();

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'ENTITLEMENT_UPDATED',
      entityType: 'ENTITLEMENT',
      entityId: req.params.id,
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
      await supabaseAdmin
        .from('entitlements')
        .update({ status: 'REVOKED', revoked_by: req.user!.id, revoked_reason: `Refunded: ${req.body.reason}` })
        .eq('purchase_id', purchase.id);
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'REFUND_RECORDED',
      entityType: 'PURCHASE',
      entityId: purchase.id,
      metadata: { refundAmountInr: req.body.refundAmountInr },
    });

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
      const { data: product } = await supabaseAdmin
        .from('products')
        .insert({
          product_type: 'TEST_SERIES',
          reference_id: series.id,
          programme_id: series.programme_id,
          title: series.title,
          description: series.description,
          price_inr: req.body.priceInr,
          mrp_inr: Math.max(req.body.mrpInr, req.body.priceInr),
        })
        .select('id')
        .single();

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
    const { data } = await supabaseAdmin
      .from('assignment_submissions')
      .update({
        marks_awarded: req.body.marksAwarded,
        admin_feedback: req.body.adminFeedback ?? null,
        status: req.body.status,
        graded_by: req.user!.id,
        graded_at: new Date().toISOString(),
      })
      .eq('id', req.params.id)
      .select('*')
      .single();

    if (data) {
      await createInAppNotification({
        userId: data.user_id,
        category: 'ASSIGNMENT',
        title: 'Assignment Graded',
        message: `Your assignment submission received ${req.body.marksAwarded} marks.`,
        actionUrl: '/assignments',
      });
    }

    return sendSuccess(res, data, 'Submission graded');
  } catch (err) {
    return next(err);
  }
});

// Announcements, Audit Logs, Security Events, Platform Settings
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
    const { data } = await supabaseAdmin.from('platform_settings').select('*');
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

adminRouter.put('/settings/:key', async (req, res, next) => {
  try {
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
    const forceAllGenerated = Boolean(req.body?.forceAllGenerated);
    const result = await runSmartStorageCleanup({ forceAllGenerated, limit: 200 });

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'SMART_STORAGE_CLEANUP_EXECUTED',
      entityType: 'STORAGE',
      metadata: { forceAllGenerated, ...result },
    });

    const stats = await getStorageUsageStats();
    return sendSuccess(
      res,
      { ...result, stats },
      `Cleaned ${result.purgedGeneratedFiles} generated PDF(s) and ${result.purgedTempFiles} temp file(s).`
    );
  } catch (err) {
    return next(err);
  }
});
