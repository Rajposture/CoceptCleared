import { z } from 'zod';

export const examCategorySchema = z.object({
  slug: z.string().min(2).max(80),
  name: z.string().min(2).max(120),
  description: z.string().max(1000).nullable().optional(),
  displayOrder: z.coerce.number().int().default(1),
  isActive: z.boolean().default(true),
});

export const programmeSchema = z.object({
  examCategoryId: z.string().uuid(),
  slug: z.string().min(2).max(100),
  name: z.string().min(2).max(150),
  classLevel: z.enum(['CLASS_11', 'CLASS_12', 'DROPPER', 'TARGET']),
  defaultValidityDays: z.coerce.number().int().positive().default(365),
  description: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const batchSchema = z.object({
  programmeId: z.string().uuid(),
  name: z.string().min(2).max(150),
  code: z.string().min(2).max(40),
  academicYear: z.string().min(4).max(20),
  startsAt: z.string().datetime(),
  endsAt: z.string().datetime(),
  isEnrollmentOpen: z.boolean().default(true),
});

export const subjectSchema = z.object({
  programmeId: z.string().uuid(),
  code: z.string().min(2).max(30),
  name: z.string().min(2).max(120),
  displayOrder: z.coerce.number().int().default(1),
  isActive: z.boolean().default(true),
});

export const chapterSchema = z.object({
  subjectId: z.string().uuid(),
  chapterNumber: z.coerce.number().int().positive().default(1),
  name: z.string().min(2).max(180),
  slug: z.string().min(2).max(180),
  weightagePercent: z.coerce.number().min(0).max(100).nullable().optional(),
  isActive: z.boolean().default(true),
});

export const topicSchema = z.object({
  chapterId: z.string().uuid(),
  name: z.string().min(2).max(180),
  slug: z.string().min(2).max(180),
  displayOrder: z.coerce.number().int().default(1),
  isActive: z.boolean().default(true),
});
