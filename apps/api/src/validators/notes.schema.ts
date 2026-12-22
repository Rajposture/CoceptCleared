import { z } from 'zod';
import { safeThumbnailUrlSchema } from './courses.schema';

export const createNoteMetadataSchema = z.object({
  programmeId: z.string().uuid(),
  subjectId: z.string().uuid(),
  chapterId: z.string().uuid().nullable().optional(),
  topicId: z.string().uuid().nullable().optional(),
  courseId: z
    .preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().uuid().nullable().optional()),
  title: z.string().min(3).max(220),
  slug: z.string().min(3).max(220),
  summary: z.string().max(3000).nullable().optional(),
  thumbnailUrl: safeThumbnailUrlSchema.nullable().optional(),
  isFree: z
    .union([z.boolean(), z.string()])
    .transform((val) => (typeof val === 'boolean' ? val : val.toLowerCase() === 'true' || val === '1'))
    .default(false),
  accessMode: z.enum(['VIEW_ONLY', 'WATERMARKED_DOWNLOAD']).default('WATERMARKED_DOWNLOAD'),
  priceInr: z.coerce.number().min(0).default(0),
  mrpInr: z.coerce.number().min(0).default(0),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
  changelog: z.string().max(500).optional(),
});

export const updateNoteSchema = z.object({
  programmeId: z.string().uuid().optional(),
  subjectId: z.string().uuid().optional(),
  chapterId: z.string().uuid().nullable().optional(),
  title: z.string().trim().min(3).max(220).optional(),
  summary: z.string().trim().max(3000).nullable().optional(),
  thumbnailUrl: safeThumbnailUrlSchema.nullable().optional(),
  isFree: z.boolean().optional(),
  accessMode: z.enum(['VIEW_ONLY', 'WATERMARKED_DOWNLOAD']).optional(),
  priceInr: z.coerce.number().min(0).optional(),
  mrpInr: z.coerce.number().min(0).optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
});

export const updateNoteThumbnailSchema = z.object({
  thumbnailUrl: safeThumbnailUrlSchema.nullable(),
});
