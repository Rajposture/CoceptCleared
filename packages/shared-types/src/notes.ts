import { ContentStatus } from './academics';

export type PdfAccessMode = 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';

export interface StudyNote {
  id: string;
  productId: string | null;
  programmeId: string;
  subjectId: string;
  chapterId: string | null;
  topicId: string | null;
  title: string;
  slug: string;
  summary: string | null;
  isFree: boolean;
  accessMode: PdfAccessMode;
  pageCount: number;
  currentVersion: number;
  status: ContentStatus;
  previewObjectKey: string | null;
  priceInr?: number;
  createdAt: string;
  updatedAt: string;
}

export interface NoteVersion {
  id: string;
  noteId: string;
  versionNumber: number;
  storageObjectKey: string;
  sha256Hash: string;
  fileSizeBytes: number;
  pageCount: number;
  changelog: string | null;
  uploadedBy: string;
  createdAt: string;
}

export interface GeneratedPdfArtifact {
  id: string;
  purchaseId: string;
  noteId: string;
  noteVersionId: string;
  userId: string;
  supabaseObjectPath: string;
  sha256Hash: string;
  watermarkText: string;
  expiresAt: string;
  downloadCount: number;
  createdAt: string;
}
