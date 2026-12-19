import { z } from 'zod';

export const createQuestionSchema = z.object({
  subjectId: z.string().uuid(),
  chapterId: z.string().uuid(),
  topicId: z.string().uuid().nullable().optional(),
  questionType: z.enum(['SINGLE_MCQ', 'MULTIPLE_MCQ', 'NUMERICAL']),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD', 'ADVANCED']).default('MEDIUM'),
  examTarget: z.enum(['JEE_MAIN', 'JEE_ADVANCED', 'BOTH']).default('JEE_MAIN'),
  promptText: z.string().min(5),
  diagramUrl: z.string().url().nullable().optional(),
  positiveMarks: z.coerce.number().positive().default(4),
  negativeMarks: z.coerce.number().min(0).default(1),
  tags: z.array(z.string().min(1).max(60)).default([]),
  options: z
    .array(
      z.object({
        optionKey: z.enum(['A', 'B', 'C', 'D']),
        optionText: z.string().min(1),
        imageUrl: z.string().url().nullable().optional(),
      })
    )
    .default([]),
  correctOptionKeys: z.array(z.enum(['A', 'B', 'C', 'D'])).default([]),
  numericalAnswer: z.coerce.number().nullable().optional(),
  numericalTolerance: z.coerce.number().min(0).default(0.01),
  explanationText: z.string().min(2),
});

export const bulkImportQuestionsSchema = z.object({
  questions: z.array(createQuestionSchema).min(1).max(200),
});
