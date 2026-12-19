import { ContentStatus } from './academics';

export type VideoProvider = 'YOUTUBE_UNLISTED' | 'VIMEO' | 'SUPABASE_STORAGE' | 'CUSTOM';

export interface Course {
  id: string;
  productId: string | null;
  programmeId: string;
  batchId: string | null;
  title: string;
  slug: string;
  subtitle: string | null;
  description: string | null;
  thumbnailUrl: string | null;
  isFree: boolean;
  status: ContentStatus;
  priceInr?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CourseModule {
  id: string;
  courseId: string;
  subjectId: string | null;
  title: string;
  description: string | null;
  displayOrder: number;
}

export interface Lesson {
  id: string;
  moduleId: string;
  chapterId: string | null;
  topicId: string | null;
  title: string;
  description: string | null;
  videoProvider: VideoProvider;
  videoReference: string;
  durationSeconds: number;
  isFreePreview: boolean;
  displayOrder: number;
  status: ContentStatus;
}

export interface LessonProgress {
  id: string;
  userId: string;
  lessonId: string;
  watchedSeconds: number;
  completionPercent: number;
  isCompleted: boolean;
  lastPositionSeconds: number;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  programmeId: string;
  batchId: string | null;
  subjectId: string;
  chapterId: string | null;
  title: string;
  instructions: string;
  attachmentObjectKey: string | null;
  maxMarks: number;
  dueAt: string;
  status: ContentStatus;
  createdAt: string;
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  userId: string;
  answerText: string | null;
  submissionObjectKey: string | null;
  marksAwarded: number | null;
  adminFeedback: string | null;
  status: 'SUBMITTED' | 'GRADED' | 'RESUBMISSION_REQUESTED';
  submittedAt: string;
  gradedAt: string | null;
}
