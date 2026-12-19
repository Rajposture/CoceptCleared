import { ContentStatus } from './academics';

export type QuestionType = 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
export type DifficultyLevel = 'EASY' | 'MEDIUM' | 'HARD' | 'ADVANCED';
export type ExamTarget = 'JEE_MAIN' | 'JEE_ADVANCED' | 'BOTH';

export interface QuestionOption {
  id: string;
  optionKey: 'A' | 'B' | 'C' | 'D';
  optionText: string;
  imageUrl: string | null;
}

export interface Question {
  id: string;
  subjectId: string;
  chapterId: string;
  topicId: string | null;
  questionType: QuestionType;
  difficulty: DifficultyLevel;
  examTarget: ExamTarget;
  promptText: string;
  diagramUrl: string | null;
  positiveMarks: number;
  negativeMarks: number;
  version: number;
  tags: string[];
  options: QuestionOption[];
  // Only populated for ADMIN or post-submission review
  correctOptionKeys?: string[];
  numericalAnswer?: number | null;
  numericalTolerance?: number;
  explanationText?: string | null;
}

export interface MarkingSchemeConfig {
  version: number;
  singleMcq: { positive: number; negative: number };
  multipleMcq: {
    positive: number;
    negative: number;
    partialPerOption: number;
    allowPartial: boolean;
  };
  numerical: { positive: number; negative: number; tolerance: number };
}

export interface TestSeries {
  id: string;
  productId: string | null;
  programmeId: string;
  title: string;
  slug: string;
  description: string | null;
  isFree: boolean;
  status: ContentStatus;
  priceInr?: number;
}

export interface ExamTest {
  id: string;
  testSeriesId: string | null;
  programmeId: string;
  subjectId: string | null;
  chapterId: string | null;
  title: string;
  examType: 'FULL_MOCK' | 'SUBJECT_TEST' | 'CHAPTER_TEST' | 'PART_TEST';
  durationMinutes: number;
  totalMarks: number;
  instructions: string;
  markingScheme: MarkingSchemeConfig;
  scheduledAt: string | null;
  status: ContentStatus;
}

export type AttemptResponseState =
  | 'NOT_VISITED'
  | 'NOT_ANSWERED'
  | 'ANSWERED'
  | 'MARKED_FOR_REVIEW'
  | 'ANSWERED_AND_MARKED';

export interface TestAttempt {
  id: string;
  testId: string;
  userId: string;
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  startedAt: string;
  mustSubmitBy: string;
  submittedAt: string | null;
  timeSpentSeconds: number;
}

export interface TestResultSummary {
  id: string;
  attemptId: string;
  testId: string;
  userId: string;
  totalScore: number;
  maxScore: number;
  accuracyPercent: number;
  correctCount: number;
  incorrectCount: number;
  unattemptedCount: number;
  subjectBreakdown: Array<{
    subjectId: string;
    subjectName: string;
    score: number;
    maxScore: number;
    accuracyPercent: number;
  }>;
  createdAt: string;
}
