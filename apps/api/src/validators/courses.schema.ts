import { z } from 'zod';

export const createCourseSchema = z.object({
  programmeId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200),
  slug: z.string().min(3).max(200),
  subtitle: z.string().max(300).nullable().optional(),
  description: z.string().max(5000).nullable().optional(),
  thumbnailUrl: z.string().url().nullable().optional(),
  isFree: z.boolean().default(false),
  priceInr: z.coerce.number().min(0).default(0),
  mrpInr: z.coerce.number().min(0).default(0),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

export const createModuleSchema = z.object({
  courseId: z.string().uuid(),
  subjectId: z.string().uuid().nullable().optional(),
  title: z.string().min(2).max(200),
  description: z.string().max(2000).nullable().optional(),
  displayOrder: z.coerce.number().int().default(1),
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

export const updateLessonProgressSchema = z.object({
  watchedSeconds: z.coerce.number().int().min(0),
  lastPositionSeconds: z.coerce.number().int().min(0),
  completionPercent: z.coerce.number().min(0).max(100),
  isCompleted: z.boolean().optional(),
});
