import { z } from 'zod';

export const createQuizSchema = z.object({
  programmeId: z.string().uuid(),
  subjectId: z.string().uuid().nullable().optional(),
  chapterId: z.string().uuid().nullable().optional(),
  topicId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200),
  description: z.string().max(2000).nullable().optional(),
  durationMinutes: z.coerce.number().int().positive().default(30),
  maxAttempts: z.coerce.number().int().positive().nullable().optional(),
  shuffleQuestions: z.boolean().default(true),
  instantFeedback: z.boolean().default(true),
  isFree: z.boolean().default(true),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('PUBLISHED'),
  questionIds: z.array(z.string().uuid()).min(1),
});

export const submitQuizSchema = z.object({
  responses: z.array(
    z.object({
      questionId: z.string().uuid(),
      selectedOptions: z.array(z.enum(['A', 'B', 'C', 'D'])).default([]),
      numericalResponse: z.coerce.number().nullable().optional(),
    })
  ),
});

export const createTestSeriesSchema = z.object({
  programmeId: z.string().uuid(),
  title: z.string().min(3).max(200),
  slug: z.string().min(3).max(200),
  description: z.string().max(3000).nullable().optional(),
  isFree: z.boolean().default(false),
  priceInr: z.coerce.number().min(0).default(0),
  mrpInr: z.coerce.number().min(0).default(0),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
});

export const createTestSchema = z.object({
  testSeriesId: z.string().uuid().nullable().optional(),
  programmeId: z.string().uuid(),
  subjectId: z.string().uuid().nullable().optional(),
  chapterId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200),
  examType: z.enum(['FULL_MOCK', 'SUBJECT_TEST', 'CHAPTER_TEST', 'PART_TEST']),
  durationMinutes: z.coerce.number().int().positive().default(180),
  totalMarks: z.coerce.number().positive().default(300),
  instructions: z.string().default('Read instructions carefully before starting.'),
  markingScheme: z
    .object({
      version: z.number().int().default(1),
      singleMcq: z.object({ positive: z.number(), negative: z.number() }),
      multipleMcq: z.object({
        positive: z.number(),
        negative: z.number(),
        partialPerOption: z.number(),
        allowPartial: z.boolean(),
      }),
      numerical: z.object({ positive: z.number(), negative: z.number(), tolerance: z.number() }),
    })
    .optional(),
  isFree: z.boolean().default(false),
  scheduledAt: z.string().datetime().nullable().optional(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('DRAFT'),
  questionIds: z.array(z.string().uuid()).min(1),
});

export const saveAttemptAnswerSchema = z.object({
  questionId: z.string().uuid(),
  selectedOptions: z.array(z.enum(['A', 'B', 'C', 'D'])).default([]),
  numericalResponse: z.coerce.number().nullable().optional(),
  isMarkedForReview: z.boolean().default(false),
  timeSpentDeltaSeconds: z.coerce.number().int().min(0).max(3600).default(0),
});

export const markReviewSchema = z.object({
  questionId: z.string().uuid(),
  isMarkedForReview: z.boolean(),
});
