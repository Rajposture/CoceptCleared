'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookPlus,
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  FolderPlus,
  GraduationCap,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Unlink,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { ThumbnailUploader } from '@/components/admin/ThumbnailUploader';
import { MediaThumbnail } from '@/components/MediaThumbnail';
import { AdminCourseEditPanel, type EditableCourse } from '@/components/admin/AdminCourseEditPanel';
import { AdminNoteEditPanel, type EditableNote } from '@/components/admin/AdminNoteEditPanel';
import { AdminContextHint } from '@/components/admin/AdminGuidedTour';

interface OptionItem {
  id: string;
  name: string;
  programme_id?: string | null;
}

interface CourseSummary extends EditableCourse {
  pdf_count?: number;
  video_count?: number;
  attached_pdf_ids?: string[];
}

interface ModuleOption {
  id: string;
  title: string;
}

interface QueuedPdfItem {
  localId: string;
  file: File;
  title: string;
  status: 'queued' | 'uploading' | 'done' | 'error';
  errorMsg?: string;
}

type AttachedCoursePdf = EditableNote;

function cleanPdfFilenameToTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.pdf$/i, '');
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced.length >= 3 ? spaced.slice(0, 180) : `${spaced || 'Study Note'} PDF`;
}

function makeUniqueSlug(label: string, index = 0): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 140) || 'item';
  return `${base}-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

export function AdminCoursesTab({
  programmes,
  subjects,
  allNotes,
  onOpenGuide,
  onSuccess,
  onError,
}: {
  programmes: OptionItem[];
  subjects: OptionItem[];
  allNotes: EditableNote[];
  onOpenGuide: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const studioTopRef = useRef<HTMLDivElement | null>(null);
  const [activeStep, setActiveStep] = useState<'create' | 'pdfs' | 'videos'>('create');
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [modules, setModules] = useState<ModuleOption[]>([]);
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);
  const [editingCourseId, setEditingCourseId] = useState<string | null>(null);
  const [editingAttachedPdfId, setEditingAttachedPdfId] = useState<string | null>(null);
  const [justPublished, setJustPublished] = useState<{
    courseId: string;
    title: string;
    pdfCount: number;
  } | null>(null);

  // =========================================================================
  // STEP 1: Create Course (+ Optional Immediate PDF Attachment!)
  // =========================================================================
  const step1PdfInputRef = useRef<HTMLInputElement | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [programmeId, setProgrammeId] = useState(programmes[0]?.id ?? '');
  const [isFree, setIsFree] = useState(false);
  const [priceInr, setPriceInr] = useState('499');
  const [mrpInr, setMrpInr] = useState('');
  const [step1SubjectId, setStep1SubjectId] = useState(subjects[0]?.id ?? '');
  const [step1Chapters, setStep1Chapters] = useState<OptionItem[]>([]);
  const [step1ChapterId, setStep1ChapterId] = useState('');
  const [step1NewChapter, setStep1NewChapter] = useState('');
  const [creatingStep1Chapter, setCreatingStep1Chapter] = useState(false);
  const [step1PdfQueue, setStep1PdfQueue] = useState<QueuedPdfItem[]>([]);
  const [step1ProgressLabel, setStep1ProgressLabel] = useState<string | null>(null);
  const [submittingCourse, setSubmittingCourse] = useState(false);

  // =========================================================================
  // STEP 2: Manage Course PDFs (Upload New OR Attach Existing Master PDF)
  // =========================================================================
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const [pdfCourseId, setPdfCourseId] = useState('');
  const [pdfSubjectId, setPdfSubjectId] = useState(subjects[0]?.id ?? '');
  const [pdfChapters, setPdfChapters] = useState<OptionItem[]>([]);
  const [pdfChapterId, setPdfChapterId] = useState('');
  const [newPdfChapterName, setNewPdfChapterName] = useState('');
  const [creatingPdfChapter, setCreatingPdfChapter] = useState(false);
  const [pdfIsFree, setPdfIsFree] = useState(false);
  const [pdfPriceInr, setPdfPriceInr] = useState('99');
  const [pdfThumbnailUrl, setPdfThumbnailUrl] = useState<string | null>(null);
  const [pdfQueue, setPdfQueue] = useState<QueuedPdfItem[]>([]);
  const [attachedPdfs, setAttachedPdfs] = useState<AttachedCoursePdf[]>([]);
  const [existingPdfToAttach, setExistingPdfToAttach] = useState('');
  const [attachingExisting, setAttachingExisting] = useState(false);
  const [detachingPdfId, setDetachingPdfId] = useState<string | null>(null);
  const [deletingPdfId, setDeletingPdfId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [submittingPdf, setSubmittingPdf] = useState(false);

  // =========================================================================
  // STEP 3: Video Lectures (Unified Module + Lesson Creator)
  // =========================================================================
  const [lessonCourseId, setLessonCourseId] = useState('');
  const [lessonModuleId, setLessonModuleId] = useState('');
  const [showNewModuleBox, setShowNewModuleBox] = useState(false);
  const [modSubjectId, setModSubjectId] = useState('');
  const [modTitle, setModTitle] = useState('');
  const [submittingModule, setSubmittingModule] = useState(false);
  const [lessonTitle, setLessonTitle] = useState('');
  const [videoProvider, setVideoProvider] = useState<
    'YOUTUBE_UNLISTED' | 'VIMEO' | 'SUPABASE_STORAGE' | 'CUSTOM'
  >('YOUTUBE_UNLISTED');
  const [videoReference, setVideoReference] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [isFreePreview, setIsFreePreview] = useState(false);
  const [submittingLesson, setSubmittingLesson] = useState(false);

  useEffect(() => {
    if (!programmeId && programmes[0]) setProgrammeId(programmes[0].id);
  }, [programmeId, programmes]);

  useEffect(() => {
    if (!step1SubjectId && subjects[0]) setStep1SubjectId(subjects[0].id);
    if (!pdfSubjectId && subjects[0]) setPdfSubjectId(subjects[0].id);
  }, [step1SubjectId, pdfSubjectId, subjects]);

  const loadCourses = useCallback(async () => {
    try {
      const res = await apiRequest<CourseSummary[]>('/admin/courses', { auth: true }).catch(() =>
        apiRequest<CourseSummary[]>('/courses?limit=100')
      );
      setCourses(res.data);
      if (res.data[0]) {
        const firstId = res.data[0].id;
        setLessonCourseId((prev) => prev || firstId);
        setPdfCourseId((prev) => prev || firstId);
      }
    } catch {
      setCourses([]);
    }
  }, []);

  // Sort subjects so those matching the selected programme appear first, while keeping ALL subjects selectable
  const sortedStep1Subjects = useMemo(() => {
    if (!programmeId) return subjects;
    return [...subjects].sort((a, b) => {
      const aMatch = a.programme_id === programmeId ? 0 : 1;
      const bMatch = b.programme_id === programmeId ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [programmeId, subjects]);

  const selectedPdfCourse = courses.find((c) => c.id === pdfCourseId) ?? null;
  const sortedPdfSubjects = useMemo(() => {
    const pid = selectedPdfCourse?.programme_id;
    if (!pid) return subjects;
    return [...subjects].sort((a, b) => {
      const aMatch = a.programme_id === pid ? 0 : 1;
      const bMatch = b.programme_id === pid ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [selectedPdfCourse?.programme_id, subjects]);

  const selectedLessonCourse = courses.find((c) => c.id === lessonCourseId) ?? null;
  const sortedModSubjects = useMemo(() => {
    const pid = selectedLessonCourse?.programme_id;
    if (!pid) return subjects;
    return [...subjects].sort((a, b) => {
      const aMatch = a.programme_id === pid ? 0 : 1;
      const bMatch = b.programme_id === pid ? 0 : 1;
      if (aMatch !== bMatch) return aMatch - bMatch;
      return a.name.localeCompare(b.name);
    });
  }, [selectedLessonCourse?.programme_id, subjects]);

  useEffect(() => {
    if (!step1SubjectId) {
      setStep1Chapters([]);
      setStep1ChapterId('');
      return;
    }
    apiRequest<OptionItem[]>(`/academics/chapters?subjectId=${encodeURIComponent(step1SubjectId)}`)
      .then((res) => {
        setStep1Chapters(res.data ?? []);
        setStep1ChapterId('');
      })
      .catch(() => setStep1Chapters([]));
  }, [step1SubjectId]);

  useEffect(() => {
    if (!pdfSubjectId) {
      setPdfChapters([]);
      setPdfChapterId('');
      return;
    }
    apiRequest<OptionItem[]>(`/academics/chapters?subjectId=${encodeURIComponent(pdfSubjectId)}`)
      .then((res) => {
        setPdfChapters(res.data ?? []);
        setPdfChapterId('');
      })
      .catch(() => setPdfChapters([]));
  }, [pdfSubjectId]);

  const loadAttachedPdfs = useCallback(async (courseId: string) => {
    if (!courseId) {
      setAttachedPdfs([]);
      return;
    }
    try {
      const res = await apiRequest<{ related_notes?: AttachedCoursePdf[] }>(`/admin/courses/${courseId}`, {
        auth: true,
      }).catch(() => apiRequest<{ related_notes?: AttachedCoursePdf[] }>(`/courses/${courseId}`));
      setAttachedPdfs(res.data.related_notes ?? []);
    } catch {
      setAttachedPdfs([]);
    }
  }, []);

  const loadCourseModules = useCallback(async (courseId: string) => {
    if (!courseId) {
      setModules([]);
      setLessonModuleId('');
      return;
    }
    try {
      const res = await apiRequest<{ course_modules?: ModuleOption[] }>(`/admin/courses/${courseId}`, {
        auth: true,
      }).catch(() => apiRequest<{ course_modules?: ModuleOption[] }>(`/courses/${courseId}`));
      const mods = res.data.course_modules ?? [];
      setModules(mods);
      setLessonModuleId((prev) => (mods.some((m) => m.id === prev) ? prev : mods[0]?.id ?? ''));
    } catch {
      setModules([]);
      setLessonModuleId('');
    }
  }, []);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    void loadAttachedPdfs(pdfCourseId);
  }, [pdfCourseId, loadAttachedPdfs]);

  useEffect(() => {
    void loadCourseModules(lessonCourseId);
  }, [lessonCourseId, loadCourseModules]);

  const attachableExistingNotes = useMemo(() => {
    const alreadyIds = new Set(attachedPdfs.map((p) => p.id));
    return allNotes.filter((n) => !alreadyIds.has(n.id));
  }, [allNotes, attachedPdfs]);

  // Helper to upload a PDF file directly bound to a specific courseId
  const uploadSingleCoursePdf = async (params: {
    file: File;
    title: string;
    courseId: string;
    programmeId: string;
    subjectId: string;
    chapterId?: string;
    thumbnailUrl?: string | null;
    isFree: boolean;
    priceInr: string;
    index: number;
  }) => {
    const safeTitle =
      params.title.trim().length >= 3 ? params.title.trim() : cleanPdfFilenameToTitle(params.file.name);
    const form = new FormData();
    form.append('pdfFile', params.file);
    form.append('courseId', params.courseId);
    form.append('programmeId', params.programmeId);
    form.append('subjectId', params.subjectId);
    if (params.chapterId) form.append('chapterId', params.chapterId);
    if (params.thumbnailUrl) form.append('thumbnailUrl', params.thumbnailUrl);
    form.append('title', safeTitle);
    form.append('slug', makeUniqueSlug(safeTitle, params.index));
    form.append('isFree', String(params.isFree));
    form.append('accessMode', 'WATERMARKED_DOWNLOAD');
    form.append('priceInr', params.isFree ? '0' : params.priceInr);
    form.append('mrpInr', params.isFree ? '0' : params.priceInr);
    form.append('status', 'PUBLISHED');

    await apiRequest('/admin/notes', {
      method: 'POST',
      auth: true,
      body: form,
    });
  };

  const handleAddStep1Pdfs = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validPdfs = Array.from(files).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (validPdfs.length === 0) {
      onError('Please choose valid PDF files (.pdf).');
      return;
    }
    const items: QueuedPdfItem[] = validPdfs.map((file, idx) => ({
      localId: `s1-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      title: cleanPdfFilenameToTitle(file.name),
      status: 'queued',
    }));
    setStep1PdfQueue((prev) => [...prev, ...items]);
    if (step1PdfInputRef.current) step1PdfInputRef.current.value = '';
  };

  const handleCreateStep1Chapter = async () => {
    const trimmed = step1NewChapter.trim();
    if (!step1SubjectId || trimmed.length < 2) return;
    setCreatingStep1Chapter(true);
    try {
      const created = await apiRequest<OptionItem>('/admin/chapters', {
        method: 'POST',
        auth: true,
        body: {
          subjectId: step1SubjectId,
          chapterNumber: step1Chapters.length + 1,
          name: trimmed,
          slug: makeUniqueSlug(trimmed),
        },
      });
      setStep1Chapters((prev) => [...prev, created.data]);
      setStep1ChapterId(created.data.id);
      setStep1NewChapter('');
      onSuccess(`Chapter folder "${trimmed}" created and selected.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create chapter folder');
    } finally {
      setCreatingStep1Chapter(false);
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      onError('Course name must be at least 3 characters.');
      return;
    }
    if (!programmeId) {
      onError('Please select a Target Class / Batch.');
      return;
    }
    const parsedPrice = isFree ? 0 : Number(priceInr);
    if (!isFree && (!Number.isFinite(parsedPrice) || parsedPrice < 1)) {
      onError('Paid courses must have a price of at least ₹1.');
      return;
    }
    if (step1PdfQueue.length > 0 && !step1SubjectId) {
      onError('Please select a Subject for your attached Course PDFs.');
      return;
    }

    const parsedMrp = isFree
      ? 0
      : Math.max(parsedPrice, mrpInr.trim() ? Number(mrpInr) || parsedPrice : parsedPrice);

    setSubmittingCourse(true);
    setStep1ProgressLabel('Creating course...');
    setJustPublished(null);

    try {
      const createdRes = await apiRequest<{ id: string; programme_id: string }>('/admin/courses', {
        method: 'POST',
        auth: true,
        body: {
          programmeId,
          title: cleanTitle,
          slug: makeUniqueSlug(cleanTitle),
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          thumbnailUrl,
          isFree,
          priceInr: parsedPrice,
          mrpInr: parsedMrp,
          status: 'PUBLISHED',
        },
      });

      const newCourseId = createdRes.data.id;
      let uploadedCount = 0;
      let failedCount = 0;

      if (step1PdfQueue.length > 0) {
        for (let i = 0; i < step1PdfQueue.length; i += 1) {
          const item = step1PdfQueue[i];
          setStep1ProgressLabel(`Uploading PDF ${i + 1} of ${step1PdfQueue.length}...`);
          setStep1PdfQueue((prev) =>
            prev.map((q) => (q.localId === item.localId ? { ...q, status: 'uploading', errorMsg: undefined } : q))
          );
          try {
            await uploadSingleCoursePdf({
              file: item.file,
              title: item.title,
              courseId: newCourseId,
              programmeId,
              subjectId: step1SubjectId,
              chapterId: step1ChapterId || undefined,
              isFree,
              priceInr: isFree ? '0' : String(Math.min(parsedPrice, 99) || 49),
              index: i,
            });
            uploadedCount += 1;
            setStep1PdfQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, status: 'done' } : q))
            );
          } catch (err) {
            failedCount += 1;
            const msg = err instanceof ApiClientError ? err.message : 'Upload failed';
            setStep1PdfQueue((prev) =>
              prev.map((q) => (q.localId === item.localId ? { ...q, status: 'error', errorMsg: msg } : q))
            );
          }
        }
      }

      invalidateCache('pub:');
      invalidateCache('auth:');

      setTitle('');
      setSubtitle('');
      setDescription('');
      setMrpInr('');
      setThumbnailUrl(null);
      setStep1PdfQueue([]);
      setLessonCourseId(newCourseId);
      setPdfCourseId(newCourseId);
      setJustPublished({ courseId: newCourseId, title: cleanTitle, pdfCount: uploadedCount });

      await Promise.all([loadCourses(), loadAttachedPdfs(newCourseId), loadCourseModules(newCourseId)]);

      if (uploadedCount > 0 && failedCount === 0) {
        onSuccess(
          `Course "${cleanTitle}" published with ${uploadedCount} PDF${uploadedCount > 1 ? 's' : ''} inside its Content tab!`
        );
      } else if (uploadedCount > 0 && failedCount > 0) {
        onSuccess(
          `Course "${cleanTitle}" published with ${uploadedCount} PDF(s); ${failedCount} PDF failed — you can re-upload in Step 2.`
        );
        setActiveStep('pdfs');
      } else {
        onSuccess(`Course "${cleanTitle}" published! Next: add PDFs in Step 2 or Video Lectures in Step 3.`);
        setActiveStep('pdfs');
      }
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create course');
    } finally {
      setSubmittingCourse(false);
      setStep1ProgressLabel(null);
    }
  };

  const handleAddPdfFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const validPdfs = Array.from(files).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (validPdfs.length === 0) {
      onError('Please select one or more valid PDF files (.pdf).');
      return;
    }
    const items: QueuedPdfItem[] = validPdfs.map((file, idx) => ({
      localId: `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      file,
      title: cleanPdfFilenameToTitle(file.name),
      status: 'queued',
    }));
    setPdfQueue((prev) => [...prev, ...items]);
    if (pdfInputRef.current) pdfInputRef.current.value = '';
  };

  const handleCreatePdfChapter = async () => {
    const trimmed = newPdfChapterName.trim();
    if (!pdfSubjectId || trimmed.length < 2) return;
    setCreatingPdfChapter(true);
    try {
      const created = await apiRequest<OptionItem>('/admin/chapters', {
        method: 'POST',
        auth: true,
        body: {
          subjectId: pdfSubjectId,
          chapterNumber: pdfChapters.length + 1,
          name: trimmed,
          slug: makeUniqueSlug(trimmed),
        },
      });
      setPdfChapters((prev) => [...prev, created.data]);
      setPdfChapterId(created.data.id);
      setNewPdfChapterName('');
      onSuccess(`Chapter folder "${trimmed}" created and selected.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create chapter folder');
    } finally {
      setCreatingPdfChapter(false);
    }
  };

  const handleUploadCoursePdfs = async (e: React.FormEvent) => {
    e.preventDefault();
    const pendingItems = pdfQueue.filter((item) => item.status !== 'done');
    if (!selectedPdfCourse) {
      onError('Please choose a Course first.');
      return;
    }
    if (!pdfSubjectId) {
      onError('Please choose a Subject for these PDFs.');
      return;
    }
    if (pendingItems.length === 0) {
      onError('Tap the upload area to select at least one PDF file.');
      return;
    }

    const effectiveProgId = selectedPdfCourse.programme_id || programmes[0]?.id || '';
    setSubmittingPdf(true);
    setUploadProgress({ current: 0, total: pendingItems.length });
    let successCount = 0;
    let failCount = 0;

    for (let i = 0; i < pendingItems.length; i += 1) {
      const item = pendingItems[i];
      setUploadProgress({ current: i + 1, total: pendingItems.length });
      setPdfQueue((prev) =>
        prev.map((q) => (q.localId === item.localId ? { ...q, status: 'uploading', errorMsg: undefined } : q))
      );

      try {
        await uploadSingleCoursePdf({
          file: item.file,
          title: item.title,
          courseId: selectedPdfCourse.id,
          programmeId: effectiveProgId,
          subjectId: pdfSubjectId,
          chapterId: pdfChapterId || undefined,
          thumbnailUrl: pdfThumbnailUrl,
          isFree: pdfIsFree,
          priceInr: pdfPriceInr,
          index: i,
        });
        successCount += 1;
        setPdfQueue((prev) => prev.map((q) => (q.localId === item.localId ? { ...q, status: 'done' } : q)));
      } catch (err) {
        failCount += 1;
        const msg = err instanceof ApiClientError ? err.message : 'Upload failed';
        setPdfQueue((prev) =>
          prev.map((q) => (q.localId === item.localId ? { ...q, status: 'error', errorMsg: msg } : q))
        );
      }
    }

    invalidateCache('pub:');
    invalidateCache('auth:');
    setSubmittingPdf(false);
    setUploadProgress(null);

    if (successCount > 0) {
      setPdfQueue((prev) => prev.filter((q) => q.status === 'error'));
      if (failCount === 0) setPdfThumbnailUrl(null);
      await Promise.all([loadAttachedPdfs(selectedPdfCourse.id), loadCourses()]);
      onSuccess(
        failCount === 0
          ? `Added ${successCount} PDF${successCount > 1 ? 's' : ''} directly into "${selectedPdfCourse.title}" Content tab!`
          : `Added ${successCount} PDF(s); ${failCount} failed (kept below to retry).`
      );
    } else if (failCount > 0) {
      onError(`All ${failCount} PDF upload(s) failed. Please verify the PDF file and try again.`);
    }
  };

  const handleAttachExistingPdf = async () => {
    if (!pdfCourseId || !existingPdfToAttach) return;
    setAttachingExisting(true);
    try {
      const res = await apiRequest('/admin/courses/' + pdfCourseId + '/notes', {
        method: 'POST',
        auth: true,
        body: { noteId: existingPdfToAttach },
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      setExistingPdfToAttach('');
      await Promise.all([loadAttachedPdfs(pdfCourseId), loadCourses()]);
      onSuccess(res.message || 'Existing PDF attached to course content.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to attach existing PDF');
    } finally {
      setAttachingExisting(false);
    }
  };

  const handleDetachPdfFromCourse = async (noteId: string, noteTitle: string) => {
    if (!pdfCourseId) return;
    setDetachingPdfId(noteId);
    try {
      await apiRequest(`/admin/courses/${pdfCourseId}/notes/${noteId}`, {
        method: 'DELETE',
        auth: true,
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      setAttachedPdfs((prev) => prev.filter((p) => p.id !== noteId));
      if (editingAttachedPdfId === noteId) setEditingAttachedPdfId(null);
      await loadCourses();
      onSuccess(`Removed "${noteTitle}" from this course (still saved in Master PDFs library).`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to unlink PDF');
    } finally {
      setDetachingPdfId(null);
    }
  };

  const handleDeleteAttachedPdf = async (noteId: string, noteTitle: string) => {
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Permanently delete "${noteTitle}" from both this course and Master PDFs?`);
    if (!confirmed) return;
    setDeletingPdfId(noteId);
    try {
      await apiRequest(`/admin/notes/${noteId}`, { method: 'DELETE', auth: true });
      invalidateCache('pub:');
      invalidateCache('auth:');
      setAttachedPdfs((prev) => prev.filter((p) => p.id !== noteId));
      if (editingAttachedPdfId === noteId) setEditingAttachedPdfId(null);
      await loadCourses();
      onSuccess(`Deleted "${noteTitle}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete PDF');
    } finally {
      setDeletingPdfId(null);
    }
  };

  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonCourseId || modTitle.trim().length < 2) return;
    setSubmittingModule(true);
    try {
      const created = await apiRequest<ModuleOption>('/admin/course-modules', {
        method: 'POST',
        auth: true,
        body: {
          courseId: lessonCourseId,
          subjectId: modSubjectId || null,
          title: modTitle.trim(),
          displayOrder: modules.length + 1,
        },
      });
      invalidateCache('pub:');
      setModTitle('');
      setShowNewModuleBox(false);
      await loadCourseModules(lessonCourseId);
      if (created.data?.id) setLessonModuleId(created.data.id);
      onSuccess(`Module "${created.data.title}" created and selected.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to add module');
    } finally {
      setSubmittingModule(false);
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonModuleId) {
      onError('Create or select a Module first.');
      return;
    }
    setSubmittingLesson(true);
    try {
      await apiRequest('/admin/lessons', {
        method: 'POST',
        auth: true,
        body: {
          moduleId: lessonModuleId,
          title: lessonTitle.trim(),
          videoProvider,
          videoReference: videoReference.trim(),
          durationSeconds: Math.max(0, Number(durationMinutes) * 60),
          isFreePreview,
          displayOrder: 1,
          status: 'PUBLISHED',
        },
      });
      invalidateCache('pub:');
      setLessonTitle('');
      setVideoReference('');
      await loadCourses();
      onSuccess('Video lecture published to course.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to add video lesson');
    } finally {
      setSubmittingLesson(false);
    }
  };

  const handleDeleteCourse = async (course: CourseSummary) => {
    if (deletingCourseId) return;
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Delete "${course.title}"? Its modules and video lessons will be removed from the catalog.`);
    if (!confirmed) return;

    setDeletingCourseId(course.id);
    try {
      await apiRequest(`/admin/courses/${course.id}`, {
        method: 'DELETE',
        auth: true,
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      const remaining = courses.filter((c) => c.id !== course.id);
      setCourses(remaining);
      const nextId = remaining[0]?.id ?? '';
      if (lessonCourseId === course.id) setLessonCourseId(nextId);
      if (pdfCourseId === course.id) setPdfCourseId(nextId);
      if (justPublished?.courseId === course.id) setJustPublished(null);
      onSuccess(`Course "${course.title}" deleted successfully.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete course');
    } finally {
      setDeletingCourseId(null);
    }
  };

  const jumpToCoursePdfs = (courseId: string) => {
    setPdfCourseId(courseId);
    setActiveStep('pdfs');
    studioTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const stepsMeta = [
    {
      id: 'create' as const,
      num: 1,
      title: 'Create Course',
      hint: 'Name, Price & PDFs',
      icon: BookPlus,
    },
    {
      id: 'pdfs' as const,
      num: 2,
      title: 'Course PDFs',
      hint: `${attachedPdfs.length} attached`,
      icon: FileUp,
    },
    {
      id: 'videos' as const,
      num: 3,
      title: 'Video Lectures',
      hint: 'Optional',
      icon: Video,
    },
  ];

  return (
    <div ref={studioTopRef} className="space-y-4 md:space-y-5">
      {/* RailOne-style Plain-English Contextual Guidance */}
      <AdminContextHint
        title="Easy Course Publishing"
        message="Create a course and attach its PDFs in Step 1, or manage PDFs & Videos anytime in Steps 2–3. Every attached PDF appears automatically inside that Course's Content tab."
        onOpenGuide={onOpenGuide}
      />

      {/* Celebration / Next-Step Guidance Banner right after publishing a Course */}
      {justPublished && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-3.5 text-xs dark:border-emerald-900/60 dark:bg-emerald-950/40">
          <div className="flex min-w-0 items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <p className="font-bold text-emerald-950 dark:text-emerald-100">
                &ldquo;{justPublished.title}&rdquo; is LIVE for students!
              </p>
              <p className="mt-0.5 text-emerald-800/90 dark:text-emerald-300">
                {justPublished.pdfCount > 0
                  ? `${justPublished.pdfCount} PDF${justPublished.pdfCount > 1 ? 's are' : ' is'} already linked inside its Content tab.`
                  : 'Next suggested step: attach Course PDFs below so students see study notes inside this course.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={`/courses/${justPublished.courseId}`}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
            >
              Preview Student View
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <button
              type="button"
              onClick={() => jumpToCoursePdfs(justPublished.courseId)}
              className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
            >
              + Add PDFs
            </button>
            <button
              type="button"
              onClick={() => {
                setLessonCourseId(justPublished.courseId);
                setActiveStep('videos');
              }}
              className="rounded-xl border border-emerald-300 bg-white px-3 py-1.5 font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
            >
              + Add Videos
            </button>
            <button
              type="button"
              onClick={() => setJustPublished(null)}
              aria-label="Dismiss banner"
              className="rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Clean Unified 3-Step Course Studio Card */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        {/* Visual Stepper Header */}
        <div className="grid grid-cols-3 border-b border-slate-100 bg-slate-50/70 p-1.5 dark:border-slate-800 dark:bg-slate-950/60">
          {stepsMeta.map((s) => {
            const active = activeStep === s.id;
            const Icon = s.icon;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveStep(s.id)}
                className={`flex items-center justify-center gap-2 rounded-xl px-2.5 py-2.5 text-left transition sm:justify-start sm:px-3.5 ${
                  active
                    ? 'bg-slate-900 text-white shadow-xs dark:bg-baby-600'
                    : 'text-slate-600 hover:bg-white/80 dark:text-slate-400 dark:hover:bg-slate-900'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {s.num}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1 truncate text-xs font-bold">
                    <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:inline" />
                    <span className="truncate">{s.title}</span>
                  </div>
                  <div
                    className={`hidden truncate text-[10px] sm:block ${
                      active ? 'text-white/75' : 'text-slate-400'
                    }`}
                  >
                    {s.hint}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* =================================================================
            STEP 1: CREATE COURSE (+ ATTACH PDFS RIGHT AWAY!)
           ================================================================= */}
        {activeStep === 'create' && (
          <form onSubmit={handleCreateCourse} className="space-y-4 p-4 sm:p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Step 1: Course Info &amp; Cover
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Fill the basics below. You can attach Course PDFs right here so everything publishes together in 1 click!
              </p>
            </div>

            <div className="grid gap-3.5 md:grid-cols-2">
              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Course Name *
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Toppers PCM MHT-CET 2027 Batch"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Target Class / Batch *
                </label>
                <select
                  required
                  value={programmeId}
                  onChange={(e) => setProgrammeId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select Class / Batch</option>
                  {programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Pricing *
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid w-36 grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setIsFree(false)}
                      className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                        !isFree
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsFree(true)}
                      className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                        isFree
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                          : 'text-slate-500'
                      }`}
                    >
                      Free
                    </button>
                  </div>
                  {!isFree && (
                    <>
                      <div className="relative w-28">
                        <span className="pointer-events-none absolute left-3 top-2.5 text-xs font-semibold text-slate-400">
                          ₹
                        </span>
                        <input
                          type="number"
                          min={1}
                          required
                          value={priceInr}
                          onChange={(e) => setPriceInr(e.target.value)}
                          placeholder="499"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-7 pr-2.5 text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                      <div className="relative w-32">
                        <span className="pointer-events-none absolute left-2.5 top-2.5 text-[10px] font-semibold text-slate-400">
                          MRP ₹
                        </span>
                        <input
                          type="number"
                          min={0}
                          value={mrpInr}
                          onChange={(e) => setMrpInr(e.target.value)}
                          placeholder="Optional"
                          className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-12 pr-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-950"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Short Tagline (Optional)
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="e.g. Complete Physics + Chemistry + Maths Formula Sheets & PYQs"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="md:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Course Overview &amp; Syllabus (Optional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Explain what students will get inside this course"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div className="md:col-span-2">
                <ThumbnailUploader
                  scope="courses"
                  value={thumbnailUrl}
                  onChange={setThumbnailUrl}
                  compact
                  label="Course Cover Thumbnail (16:9 — Shown on Student Home & Store)"
                />
              </div>

              {/* Built-In Direct Course PDF Attachment Box */}
              <div className="space-y-3 rounded-2xl border border-sky-200/80 bg-sky-50/40 p-3.5 dark:border-sky-900/50 dark:bg-sky-950/20 md:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                      Attach Course PDFs Now (Recommended — Goes Directly into Course Content)
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Pick a subject and select 1 or multiple PDFs. You can also add or edit PDFs anytime later in Step 2.
                    </p>
                  </div>
                  {step1PdfQueue.length > 0 && (
                    <span className="rounded-full bg-sky-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                      {step1PdfQueue.length} PDF{step1PdfQueue.length > 1 ? 's' : ''} ready
                    </span>
                  )}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <select
                    value={step1SubjectId}
                    onChange={(e) => setStep1SubjectId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">Select Subject for PDFs</option>
                    {sortedStep1Subjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={step1ChapterId}
                    onChange={(e) => setStep1ChapterId(e.target.value)}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">Direct PDF inside Subject (or pick Chapter)</option>
                    {step1Chapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.name}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={step1NewChapter}
                      onChange={(e) => setStep1NewChapter(e.target.value)}
                      placeholder="Quick add chapter folder (optional)"
                      className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button
                      type="button"
                      disabled={creatingStep1Chapter || !step1SubjectId || step1NewChapter.trim().length < 2}
                      onClick={() => void handleCreateStep1Chapter()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-200 bg-white px-2.5 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add
                    </button>
                  </div>
                  <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-dashed border-sky-400 bg-white px-3.5 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-50 dark:border-sky-700 dark:bg-slate-900 dark:text-sky-300">
                    <span className="truncate">
                      {step1PdfQueue.length > 0
                        ? `+ Add More PDFs (${step1PdfQueue.length} selected)`
                        : 'Select PDF file(s) to include...'}
                    </span>
                    <FileUp className="h-4 w-4 shrink-0" />
                    <input
                      ref={step1PdfInputRef}
                      type="file"
                      accept="application/pdf"
                      multiple
                      disabled={submittingCourse}
                      onChange={(e) => handleAddStep1Pdfs(e.target.files)}
                      className="sr-only"
                    />
                  </label>
                </div>

                {step1PdfQueue.length > 0 && (
                  <div className="max-h-48 space-y-1.5 overflow-y-auto pt-1">
                    {step1PdfQueue.map((item, idx) => (
                      <div
                        key={item.localId}
                        className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-[10px] font-bold text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                          {idx + 1}
                        </span>
                        <input
                          type="text"
                          value={item.title}
                          disabled={submittingCourse}
                          onChange={(e) =>
                            setStep1PdfQueue((prev) =>
                              prev.map((q) => (q.localId === item.localId ? { ...q, title: e.target.value } : q))
                            )
                          }
                          className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50/50 px-2 py-1 text-xs font-semibold outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                        />
                        <span className="hidden shrink-0 text-[10px] text-slate-400 sm:inline">
                          {(item.file.size / 1024).toFixed(0)} KB
                        </span>
                        {!submittingCourse && (
                          <button
                            type="button"
                            onClick={() =>
                              setStep1PdfQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                            }
                            aria-label={`Remove ${item.title}`}
                            className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={submittingCourse}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition active:scale-[0.99] hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-500 dark:hover:bg-baby-600 sm:w-auto"
              >
                {submittingCourse ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {step1ProgressLabel || 'Publishing...'}
                  </>
                ) : step1PdfQueue.length > 0 ? (
                  <>
                    Publish Course + Upload {step1PdfQueue.length} PDF{step1PdfQueue.length > 1 ? 's' : ''}
                    <ArrowRight className="h-4 w-4" />
                  </>
                ) : (
                  <>
                    Create Course &amp; Next: Add PDFs
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
              {courses.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveStep('pdfs')}
                  className="text-xs font-semibold text-baby-600 hover:underline dark:text-baby-400"
                >
                  Already have a course? Manage Course PDFs &rarr;
                </button>
              )}
            </div>
          </form>
        )}

        {/* =================================================================
            STEP 2: MANAGE COURSE PDFS (UPLOAD NEW + ATTACH EXISTING!)
           ================================================================= */}
        {activeStep === 'pdfs' && (
          <div className="space-y-5 p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Step 2: Add &amp; Manage PDFs Inside a Course
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Every PDF added here is linked directly to the selected course&apos;s Content tab and auto-unlocks for
                  enrolled students.
                </p>
              </div>
              {pdfQueue.length > 0 && (
                <span className="rounded-full bg-baby-50 px-2.5 py-1 text-[11px] font-bold text-baby-700 dark:bg-baby-500/15 dark:text-baby-300">
                  {pdfQueue.length} PDF{pdfQueue.length > 1 ? 's' : ''} queued
                </span>
              )}
            </div>

            {courses.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                <span>First create a course in Step 1 — then you can attach unlimited PDFs to it here.</span>
                <button
                  type="button"
                  onClick={() => setActiveStep('create')}
                  className="rounded-xl bg-amber-600 px-3.5 py-1.5 font-bold text-white hover:bg-amber-500"
                >
                  Go to Step 1
                </button>
              </div>
            ) : (
              <>
                {/* Target Course Selector */}
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Choose Which Course to Add PDFs Into *
                  </label>
                  <select
                    required
                    value={pdfCourseId}
                    onChange={(e) => setPdfCourseId(e.target.value)}
                    className="w-full rounded-xl border-2 border-baby-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-900 outline-none focus:border-baby-500 dark:border-baby-700 dark:bg-slate-950 dark:text-white"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title} ({c.pdf_count ?? 0} PDFs • {c.status})
                      </option>
                    ))}
                  </select>
                </div>

                {/* Option A: Upload Brand-New PDFs */}
                <form onSubmit={handleUploadCoursePdfs} className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40 sm:p-4">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Option A — Upload New PDFs into &ldquo;{selectedPdfCourse?.title}&rdquo;
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Subject Folder *
                      </label>
                      <select
                        required
                        value={pdfSubjectId}
                        onChange={(e) => setPdfSubjectId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">Select Subject</option>
                        {sortedPdfSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Chapter Folder (Optional)
                      </label>
                      <select
                        value={pdfChapterId}
                        onChange={(e) => setPdfChapterId(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">Direct PDF (No Chapter Sub-folder)</option>
                        {pdfChapters.map((ch) => (
                          <option key={ch.id} value={ch.id}>
                            {ch.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={newPdfChapterName}
                        onChange={(e) => setNewPdfChapterName(e.target.value)}
                        placeholder="Create new chapter folder (optional)"
                        className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button
                        type="button"
                        disabled={creatingPdfChapter || !pdfSubjectId || newPdfChapterName.trim().length < 2}
                        onClick={() => void handleCreatePdfChapter()}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-baby-200 bg-baby-50 px-3 py-2 text-xs font-semibold text-baby-700 hover:bg-baby-100 disabled:opacity-50 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        {creatingPdfChapter ? 'Adding...' : 'Add Folder'}
                      </button>
                    </div>

                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={pdfIsFree}
                          onChange={(e) => setPdfIsFree(e.target.checked)}
                        />
                        Free Preview PDF
                      </label>
                      {!pdfIsFree && (
                        <input
                          type="number"
                          min={0}
                          value={pdfPriceInr}
                          onChange={(e) => setPdfPriceInr(e.target.value)}
                          placeholder="Standalone ₹"
                          className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                        />
                      )}
                    </div>

                    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-baby-400 bg-white px-3.5 py-3 text-xs transition hover:bg-baby-50/50 dark:border-baby-700 dark:bg-slate-900 md:col-span-2">
                      <span className="truncate font-semibold text-baby-700 dark:text-baby-300">
                        {pdfQueue.length > 0
                          ? `+ Add More PDFs (${pdfQueue.length} selected)`
                          : 'Tap here to pick one or multiple PDF files...'}
                      </span>
                      <FileUp className="h-4 w-4 shrink-0 text-baby-500" />
                      <input
                        ref={pdfInputRef}
                        type="file"
                        accept="application/pdf"
                        multiple
                        disabled={submittingPdf}
                        onChange={(e) => handleAddPdfFiles(e.target.files)}
                        className="sr-only"
                      />
                    </label>

                    {pdfQueue.length > 0 && (
                      <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900 md:col-span-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                            Ready to Upload ({pdfQueue.length})
                          </span>
                          {!submittingPdf && (
                            <button
                              type="button"
                              onClick={() => setPdfQueue([])}
                              className="text-[11px] font-semibold text-rose-600 hover:underline"
                            >
                              Clear All
                            </button>
                          )}
                        </div>
                        <div className="max-h-60 space-y-2 overflow-y-auto">
                          {pdfQueue.map((item, idx) => (
                            <div
                              key={item.localId}
                              className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/50 p-2 text-xs dark:border-slate-800 dark:bg-slate-950"
                            >
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-[10px] font-bold text-rose-600">
                                {idx + 1}
                              </span>
                              <div className="min-w-[160px] flex-1">
                                <input
                                  type="text"
                                  required
                                  minLength={3}
                                  disabled={submittingPdf || item.status === 'done'}
                                  value={item.title}
                                  onChange={(e) =>
                                    setPdfQueue((prev) =>
                                      prev.map((q) =>
                                        q.localId === item.localId ? { ...q, title: e.target.value } : q
                                      )
                                    )
                                  }
                                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                                />
                                {item.errorMsg && (
                                  <p className="mt-0.5 text-[10px] font-medium text-rose-600">{item.errorMsg}</p>
                                )}
                              </div>
                              {item.status === 'uploading' && (
                                <Loader2 className="h-4 w-4 animate-spin text-sky-500" />
                              )}
                              {item.status === 'done' && (
                                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                              )}
                              {!submittingPdf && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPdfQueue((prev) => prev.filter((q) => q.localId !== item.localId))
                                  }
                                  className="rounded-lg p-1 text-slate-400 hover:text-rose-600"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="md:col-span-2">
                      <ThumbnailUploader
                        scope="notes"
                        value={pdfThumbnailUrl}
                        onChange={setPdfThumbnailUrl}
                        label="Optional PDF Cover Thumbnail"
                        compact
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingPdf || !pdfCourseId || !pdfSubjectId || pdfQueue.length === 0}
                    className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600 dark:hover:bg-baby-500"
                  >
                    {submittingPdf && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {submittingPdf && uploadProgress
                      ? `Uploading ${uploadProgress.current} of ${uploadProgress.total}...`
                      : pdfQueue.length > 1
                        ? `Upload All ${pdfQueue.length} PDFs to Course`
                        : 'Upload PDF to Course Content'}
                  </button>
                </form>

                {/* Option B: 1-Click Attach an Existing Master PDF */}
                {attachableExistingNotes.length > 0 && (
                  <div className="space-y-2.5 rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 dark:border-indigo-900/50 dark:bg-indigo-950/20 sm:p-4">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                      <Link2 className="h-3.5 w-3.5 text-indigo-500" />
                      Option B — Attach an Already-Uploaded Master PDF (No Re-upload Needed!)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={existingPdfToAttach}
                        onChange={(e) => setExistingPdfToAttach(e.target.value)}
                        className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">Pick an existing Master PDF from your library...</option>
                        {attachableExistingNotes.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.title} ({n.subjects?.name || 'Subject'} • {n.is_free ? 'Free' : `₹${n.products?.price_inr ?? 0}`})
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!existingPdfToAttach || attachingExisting}
                        onClick={() => void handleAttachExistingPdf()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-50"
                      >
                        {attachingExisting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Link2 className="h-3.5 w-3.5" />}
                        Attach to Course
                      </button>
                    </div>
                  </div>
                )}

                {/* Currently Attached PDFs Inside This Course */}
                {selectedPdfCourse && (
                  <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                        PDFs Live Inside &ldquo;{selectedPdfCourse.title}&rdquo; ({attachedPdfs.length})
                      </span>
                      <Link
                        href={`/courses/${selectedPdfCourse.id}`}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-baby-600 hover:underline dark:text-baby-400"
                      >
                        Preview Student View <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>

                    {attachedPdfs.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                        No PDFs inside this course yet. Upload new PDFs in Option A or attach an existing Master PDF in
                        Option B above.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {attachedPdfs.map((pdf) => {
                          const isEditingPdf = editingAttachedPdfId === pdf.id;
                          return (
                            <div
                              key={pdf.id}
                              className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/60 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-2.5">
                                  <FileText className="h-4 w-4 shrink-0 text-rose-500" />
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate font-semibold text-slate-900 dark:text-white">
                                        {pdf.title}
                                      </span>
                                      {pdf.status === 'DRAFT' && (
                                        <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold text-amber-800">
                                          DRAFT
                                        </span>
                                      )}
                                    </div>
                                    <div className="truncate text-[10px] text-slate-500">
                                      {pdf.subjects?.name || 'Subject'}
                                      {pdf.chapters?.name ? ` • ${pdf.chapters.name}` : ' • Direct'} •{' '}
                                      {pdf.is_free ? 'Free' : `₹${pdf.products?.price_inr ?? 0}`} • v
                                      {pdf.current_version}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setEditingAttachedPdfId(isEditingPdf ? null : pdf.id)}
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                                      isEditingPdf
                                        ? 'border-baby-400 bg-baby-50 text-baby-700'
                                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                    }`}
                                  >
                                    <Pencil className="h-3 w-3" />
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    disabled={detachingPdfId === pdf.id}
                                    onClick={() => void handleDetachPdfFromCourse(pdf.id, pdf.title)}
                                    title="Remove from this course only"
                                    className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-700 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300"
                                  >
                                    <Unlink className="h-3 w-3" />
                                    <span className="hidden sm:inline">Unlink</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingPdfId === pdf.id}
                                    onClick={() => void handleDeleteAttachedPdf(pdf.id, pdf.title)}
                                    aria-label={`Delete ${pdf.title}`}
                                    className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                              {isEditingPdf && (
                                <AdminNoteEditPanel
                                  note={pdf}
                                  programmes={programmes}
                                  subjects={subjects}
                                  onClose={() => setEditingAttachedPdfId(null)}
                                  onSaved={(updated) => {
                                    setAttachedPdfs((prev) =>
                                      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                                    );
                                    setEditingAttachedPdfId(null);
                                  }}
                                  onSuccess={onSuccess}
                                  onError={onError}
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* =================================================================
            STEP 3: ADD VIDEO LECTURES (UNIFIED MODULE + LESSON!)
           ================================================================= */}
        {activeStep === 'videos' && (
          <div className="space-y-4 p-4 sm:p-6">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Step 3: Add Video Lectures (Optional)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Organize recorded YouTube Unlisted or Vimeo lectures inside chapter modules.
              </p>
            </div>

            {courses.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-200">
                <span>Create your course in Step 1 before adding video lectures.</span>
                <button
                  type="button"
                  onClick={() => setActiveStep('create')}
                  className="rounded-xl bg-amber-600 px-3.5 py-1.5 font-bold text-white"
                >
                  Go to Step 1
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Course *
                    </label>
                    <select
                      value={lessonCourseId}
                      onChange={(e) => setLessonCourseId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      {courses.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Module Folder *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowNewModuleBox((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-baby-600 hover:underline dark:text-baby-400"
                      >
                        <FolderPlus className="h-3 w-3" />
                        {showNewModuleBox ? 'Close' : '+ New Module'}
                      </button>
                    </div>
                    <select
                      value={lessonModuleId}
                      onChange={(e) => setLessonModuleId(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">
                        {modules.length === 0 ? 'No modules yet — tap "+ New Module"' : 'Select Module'}
                      </option>
                      {modules.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Inline New Module Creator (auto-shown when course has 0 modules) */}
                {(showNewModuleBox || modules.length === 0) && (
                  <form
                    onSubmit={handleCreateModule}
                    className="space-y-2.5 rounded-2xl border border-baby-200 bg-baby-50/40 p-3.5 dark:border-baby-800/50 dark:bg-baby-950/20"
                  >
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Create a Module Folder for Lectures
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={modTitle}
                        onChange={(e) => setModTitle(e.target.value)}
                        placeholder="e.g. Module 1: Rotational Dynamics"
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <select
                        value={modSubjectId}
                        onChange={(e) => setModSubjectId(e.target.value)}
                        className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                      >
                        <option value="">Subject Tag (Recommended)</option>
                        {sortedModSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={submittingModule || !lessonCourseId}
                      className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
                    >
                      {submittingModule ? 'Creating...' : 'Create Module'}
                    </button>
                  </form>
                )}

                {/* Add Video Lesson Form */}
                <form onSubmit={handleCreateLesson} className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3.5 dark:border-slate-800 dark:bg-slate-950/40">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Publish Video Lesson</div>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={lessonTitle}
                    onChange={(e) => setLessonTitle(e.target.value)}
                    placeholder="Lecture title (e.g. Lecture 1: Moment of Inertia)"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <select
                      value={videoProvider}
                      onChange={(e) => setVideoProvider(e.target.value as typeof videoProvider)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    >
                      <option value="YOUTUBE_UNLISTED">YouTube Unlisted</option>
                      <option value="VIMEO">Vimeo</option>
                      <option value="SUPABASE_STORAGE">Supabase Storage</option>
                      <option value="CUSTOM">Custom Stream URL</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={durationMinutes}
                      onChange={(e) => setDurationMinutes(e.target.value)}
                      placeholder="Duration (minutes)"
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={videoReference}
                    onChange={(e) => setVideoReference(e.target.value)}
                    placeholder="Paste YouTube Unlisted URL or Video ID"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="flex items-center gap-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={isFreePreview}
                        onChange={(e) => setIsFreePreview(e.target.checked)}
                      />
                      Allow as Free Demo Lecture
                    </label>
                    <button
                      type="submit"
                      disabled={submittingLesson || !lessonModuleId}
                      className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
                    >
                      {submittingLesson ? 'Publishing...' : 'Publish Video Lecture'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>

      {/* =====================================================================
          YOUR COURSES LIST (With Exact Live PDF & Video Badges + 1-Tap Edit!)
         ===================================================================== */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-0.5">
          <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <GraduationCap className="h-4 w-4 text-baby-500" />
            Your Courses ({courses.length})
          </h3>
        </div>
        {courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
            No courses yet. Fill Step 1 above to publish your first course with PDFs!
          </div>
        ) : (
          courses.map((c) => {
            const isEditing = editingCourseId === c.id;
            const pdfCount = c.pdf_count ?? 0;
            const videoCount = c.video_count ?? 0;
            return (
              <div
                key={c.id}
                className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                      <MediaThumbnail
                        src={c.thumbnail_url}
                        alt={c.title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 to-sky-800 text-sky-300">
                            <GraduationCap className="h-5 w-5" />
                          </div>
                        }
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {c.title}
                        </span>
                        {c.status === 'DRAFT' && (
                          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                            DRAFT
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {c.is_free ? 'Free' : `₹${c.products?.price_inr ?? 0}`}
                        </span>
                        <span>•</span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            pdfCount > 0
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          <FileText className="h-3 w-3" />
                          {pdfCount > 0 ? `${pdfCount} PDF${pdfCount > 1 ? 's' : ''}` : '0 PDFs'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          <Video className="h-3 w-3" />
                          {videoCount} Video{videoCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => jumpToCoursePdfs(c.id)}
                      className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-700 transition active:scale-95 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300"
                    >
                      <FileUp className="h-3.5 w-3.5" />
                      <span>+ PDFs</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCourseId(isEditing ? null : c.id)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-semibold transition active:scale-95 ${
                        isEditing
                          ? 'border-baby-400 bg-baby-50 text-baby-700 dark:border-baby-500/50 dark:bg-baby-500/15 dark:text-baby-300'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{isEditing ? 'Close' : 'Edit'}</span>
                    </button>
                    {c.status === 'PUBLISHED' && (
                      <Link
                        href={`/courses/${c.id}`}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                      >
                        <span className="hidden sm:inline">View</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    )}
                    <button
                      type="button"
                      disabled={deletingCourseId === c.id}
                      onClick={() => void handleDeleteCourse(c)}
                      aria-label={`Delete ${c.title}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-2.5 py-1.5 font-semibold text-red-600 transition active:scale-95 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">
                        {deletingCourseId === c.id ? 'Deleting...' : 'Delete'}
                      </span>
                    </button>
                  </div>
                </div>

                {isEditing && (
                  <AdminCourseEditPanel
                    course={c}
                    programmes={programmes}
                    subjects={subjects}
                    onClose={() => setEditingCourseId(null)}
                    onSaved={(updated) => {
                      setCourses((prev) =>
                        prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                      );
                      setEditingCourseId(null);
                    }}
                    onSuccess={onSuccess}
                    onError={onError}
                  />
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
