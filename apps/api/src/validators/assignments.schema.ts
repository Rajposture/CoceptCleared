import { z } from 'zod';

export const createAssignmentSchema = z.object({
  programmeId: z.string().uuid(),
  batchId: z.string().uuid().nullable().optional(),
  subjectId: z.string().uuid(),
  chapterId: z.string().uuid().nullable().optional(),
  title: z.string().min(3).max(200),
  instructions: z.string().min(5),
  maxMarks: z.coerce.number().positive().default(100),
  dueAt: z.string().datetime(),
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).default('PUBLISHED'),
});

export const submitAssignmentSchema = z.object({
  answerText: z.string().min(1).max(20000).optional(),
  submissionObjectKey: z.string().min(3).optional(),
});

export const gradeAssignmentSchema = z.object({
  marksAwarded: z.coerce.number().min(0),
  adminFeedback: z.string().max(2000).optional(),
  status: z.enum(['GRADED', 'RESUBMISSION_REQUESTED']).default('GRADED'),
});
