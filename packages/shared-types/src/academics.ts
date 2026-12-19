export type ContentStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface ExamCategory {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
  createdAt: string;
}

export interface AcademicProgramme {
  id: string;
  examCategoryId: string;
  slug: string;
  name: string;
  classLevel: 'CLASS_11' | 'CLASS_12' | 'DROPPER' | 'TARGET';
  defaultValidityDays: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface AcademicBatch {
  id: string;
  programmeId: string;
  name: string;
  code: string;
  academicYear: string;
  startsAt: string;
  endsAt: string;
  isEnrollmentOpen: boolean;
  createdAt: string;
}

export interface Subject {
  id: string;
  programmeId: string;
  code: string;
  name: string;
  displayOrder: number;
  isActive: boolean;
}

export interface Chapter {
  id: string;
  subjectId: string;
  chapterNumber: number;
  name: string;
  slug: string;
  weightagePercent: number | null;
  isActive: boolean;
}

export interface Topic {
  id: string;
  chapterId: string;
  name: string;
  slug: string;
  displayOrder: number;
  isActive: boolean;
}
