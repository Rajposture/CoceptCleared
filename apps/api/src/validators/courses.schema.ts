import { z } from 'zod';

const MANAGED_THUMBNAIL_REGEX = /^\/api\/v1\/media\/thumbnails\/(courses|notes)\/[a-z0-9][a-z0-9_-]{4,120}\.(jpg|png|webp)$/;

export const safeThumbnailUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((val) => {
    if (MANAGED_THUMBNAIL_REGEX.test(val)) return true;
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'https:' && !/[<>"']/.test(val);
    } catch {
      return false;
    }
  }, 'Thumbnail must be an uploaded image or a valid HTTPS image URL');

export const createCourseSchema = z.object({
  programmeId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200),
  slug: z.string().min(3).max(200),
  subtitle: z.string().max(300).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  thumbnailUrl: safeThumbnailUrlSchema.nullable().optional(),
  isFree: z.boolean().default(false),
  priceInr: z.coerce.number().min(0).default(0),
  mrpInr: z.coerce.number().min(0).default(0),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

export const updateCourseSchema = z.object({
  programmeId: z.string().uuid().optional(),
  title: z.string().trim().min(3).max(200).optional(),
  subtitle: z.string().trim().max(300).nullable().optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  thumbnailUrl: safeThumbnailUrlSchema.nullable().optional(),
  isFree: z.boolean().optional(),
  priceInr: z.coerce.number().min(0).optional(),
  mrpInr: z.coerce.number().min(0).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
});

export const createModuleSchema = z.object({
  courseId: z.string().uuid(),
  subjectId: z.string().uuid().nullable().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).nullable().optional(),
  displayOrder: z.coerce.number().int().default(1),
});

export const updateModuleSchema = z.object({
  subjectId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  displayOrder: z.coerce.number().int().optional(),
});

export const createLessonSchema = z.object({
  moduleId: z.string().uuid(),
  chapterId: z.string().uuid().nullable().optional(),
  topicId: z.string().uuid().nullable().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(4000).nullable().optional(),
  videoProvider: z.enum(['YOUTUBE_UNLISTED', 'VIMEO', 'SUPABASE_STORAGE', 'CUSTOM']).default('YOUTUBE_UNLISTED'),
  videoReference: z.string().min(3).max(500),
  durationSeconds: z.coerce.number().int().min(0).default(0),
  isFreePreview: z.boolean().default(false),
  displayOrder: z.coerce.number().int().default(1),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('PUBLISHED'),
});

export const updateLessonSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  videoProvider: z.enum(['YOUTUBE_UNLISTED', 'VIMEO', 'SUPABASE_STORAGE', 'CUSTOM']).optional(),
  videoReference: z.string().trim().min(3).max(500).optional(),
  durationSeconds: z.coerce.number().int().min(0).optional(),
  isFreePreview: z.boolean().optional(),
  displayOrder: z.coerce.number().int().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
});

export const updateLessonProgressSchema = z.object({
  watchedSeconds: z.coerce.number().int().min(0),
  lastPositionSeconds: z.coerce.number().int().min(0),
  completionPercent: z.coerce.number().min(0).max(100),
  isCompleted: z.boolean().optional(),
});
