'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BookPlus,
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  FolderPlus,
  GraduationCap,
  Image as ImageIcon,
  Loader2,
  Plus,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { ThumbnailUploader } from '@/components/admin/ThumbnailUploader';
import { MediaThumbnail } from '@/components/MediaThumbnail';

interface OptionItem {
  id: string;
  name: string;
  programme_id?: string | null;
}

interface CourseSummary {
  id: string;
  programme_id?: string | null;
  title: string;
  slug: string;
  thumbnail_url?: string | null;
  is_free: boolean;
  status: string;
  products?: { id: string; price_inr: number } | null;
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

interface AttachedCoursePdf {
  id: string;
  title: string;
  is_free: boolean;
  page_count: number;
  subjects?: { name: string } | null;
  chapters?: { name: string } | null;
  products?: { price_inr: number } | null;
}

function cleanPdfFilenameToTitle(fileName: string): string {
  const withoutExt = fileName.replace(/\.pdf$/i, '');
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return spaced.length >= 3 ? spaced.slice(0, 180) : `${spaced || 'Study Note'} PDF`;
}

export function AdminCoursesTab({
  programmes,
  subjects,
  onSuccess,
  onError,
}: {
  programmes: OptionItem[];
  subjects: OptionItem[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [modules, setModules] = useState<ModuleOption[]>([]);
  const [deletingCourseId, setDeletingCourseId] = useState<string | null>(null);
  const [editingThumbCourseId, setEditingThumbCourseId] = useState<string | null>(null);
  const [savingThumbCourseId, setSavingThumbCourseId] = useState<string | null>(null);
  const [mobileSection, setMobileSection] = useState<'course' | 'module' | 'lesson' | 'pdf'>('course');

  // Course form
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(null);
  const [programmeId, setProgrammeId] = useState(programmes[0]?.id ?? '');
  const [isFree, setIsFree] = useState(false);
  const [priceInr, setPriceInr] = useState('1499');
  const [submittingCourse, setSubmittingCourse] = useState(false);

  // Module form
  const [modCourseId, setModCourseId] = useState('');
  const [modSubjectId, setModSubjectId] = useState('');
  const [modTitle, setModTitle] = useState('');
  const [submittingModule, setSubmittingModule] = useState(false);

  // Lesson form
  const [lessonCourseId, setLessonCourseId] = useState('');
  const [lessonModuleId, setLessonModuleId] = useState('');
  const [lessonTitle, setLessonTitle] = useState('');
  const [videoProvider, setVideoProvider] = useState<'YOUTUBE_UNLISTED' | 'VIMEO' | 'SUPABASE_STORAGE' | 'CUSTOM'>(
    'YOUTUBE_UNLISTED'
  );
  const [videoReference, setVideoReference] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('45');
  const [isFreePreview, setIsFreePreview] = useState(false);
  const [submittingLesson, setSubmittingLesson] = useState(false);

  // Course PDF form (attaches unlimited PDFs in batch into the selected course's Content folders)
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const [pdfCourseId, setPdfCourseId] = useState('');
  const [pdfSubjectId, setPdfSubjectId] = useState('');
  const [pdfChapters, setPdfChapters] = useState<OptionItem[]>([]);
  const [pdfChapterId, setPdfChapterId] = useState('');
  const [newPdfChapterName, setNewPdfChapterName] = useState('');
  const [creatingPdfChapter, setCreatingPdfChapter] = useState(false);
  const [pdfIsFree, setPdfIsFree] = useState(false);
  const [pdfPriceInr, setPdfPriceInr] = useState('99');
  const [pdfThumbnailUrl, setPdfThumbnailUrl] = useState<string | null>(null);
  const [pdfQueue, setPdfQueue] = useState<QueuedPdfItem[]>([]);
  const [attachedPdfs, setAttachedPdfs] = useState<AttachedCoursePdf[]>([]);
  const [deletingPdfId, setDeletingPdfId] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [submittingPdf, setSubmittingPdf] = useState(false);

  useEffect(() => {
    if (!programmeId && programmes[0]) setProgrammeId(programmes[0].id);
  }, [programmeId, programmes]);

  const loadCourses = useCallback(async () => {
    try {
      const res = await apiRequest<CourseSummary[]>('/courses?limit=50');
      setCourses(res.data);
      if (res.data[0]) {
        const firstId = res.data[0].id;
        setModCourseId((prev) => prev || firstId);
        setLessonCourseId((prev) => prev || firstId);
        setPdfCourseId((prev) => prev || firstId);
      }
    } catch {
      setCourses([]);
    }
  }, []);

  const selectedModCourse = courses.find((c) => c.id === modCourseId) ?? null;
  const modFilteredSubjects = React.useMemo(() => {
    const pid = selectedModCourse?.programme_id;
    if (!pid) return subjects;
    const matched = subjects.filter((s) => s.programme_id === pid);
    return matched.length > 0 ? matched : subjects;
  }, [selectedModCourse?.programme_id, subjects]);

  const selectedPdfCourse = courses.find((c) => c.id === pdfCourseId) ?? null;
  const pdfFilteredSubjects = React.useMemo(() => {
    const pid = selectedPdfCourse?.programme_id;
    if (!pid) return subjects;
    const matched = subjects.filter((s) => s.programme_id === pid);
    return matched.length > 0 ? matched : subjects;
  }, [selectedPdfCourse?.programme_id, subjects]);

  useEffect(() => {
    if (pdfFilteredSubjects.length > 0 && !pdfFilteredSubjects.some((s) => s.id === pdfSubjectId)) {
      setPdfSubjectId(pdfFilteredSubjects[0].id);
    }
  }, [pdfFilteredSubjects, pdfSubjectId]);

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
      const res = await apiRequest<{ related_notes?: AttachedCoursePdf[] }>(`/courses/${courseId}`);
      setAttachedPdfs(res.data.related_notes ?? []);
    } catch {
      setAttachedPdfs([]);
    }
  }, []);

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

  useEffect(() => {
    void loadAttachedPdfs(pdfCourseId);
  }, [pdfCourseId, loadAttachedPdfs]);

  useEffect(() => {
    if (!lessonCourseId) {
      setModules([]);
      setLessonModuleId('');
      return;
    }
    apiRequest<{ course_modules?: ModuleOption[] }>(`/courses/${lessonCourseId}`)
      .then((res) => {
        const mods = res.data.course_modules ?? [];
        setModules(mods);
        setLessonModuleId(mods[0]?.id ?? '');
      })
      .catch(() => {
        setModules([]);
        setLessonModuleId('');
      });
  }, [lessonCourseId]);

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingCourse(true);
    try {
      const generatedSlug =
        slug.trim() || `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
      const createdRes = await apiRequest<{ id: string }>('/admin/courses', {
        method: 'POST',
        auth: true,
        body: {
          programmeId,
          title: title.trim(),
          slug: generatedSlug,
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          thumbnailUrl,
          isFree,
          priceInr: isFree ? 0 : Number(priceInr),
          mrpInr: isFree ? 0 : Number(priceInr),
          status: 'PUBLISHED',
        },
      });
      invalidateCache('pub:');
      setTitle('');
      setSlug('');
      setSubtitle('');
      setDescription('');
      setThumbnailUrl(null);
      if (createdRes.data?.id) {
        setModCourseId(createdRes.data.id);
        setLessonCourseId(createdRes.data.id);
        setPdfCourseId(createdRes.data.id);
      }
      onSuccess('Course created and published.');
      await loadCourses();
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create course');
    } finally {
      setSubmittingCourse(false);
    }
  };

  const handleCreateModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modCourseId) return;
    setSubmittingModule(true);
    try {
      await apiRequest('/admin/course-modules', {
        method: 'POST',
        auth: true,
        body: {
          courseId: modCourseId,
          subjectId: modSubjectId || null,
          title: modTitle.trim(),
          displayOrder: 1,
        },
      });
      invalidateCache('pub:');
      setModTitle('');
      onSuccess('Module added to course.');
      if (modCourseId === lessonCourseId) {
        const res = await apiRequest<{ course_modules?: ModuleOption[] }>(`/courses/${lessonCourseId}`);
        const mods = res.data.course_modules ?? [];
        setModules(mods);
        if (mods.length > 0) setLessonModuleId(mods[mods.length - 1].id);
      }
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to add module');
    } finally {
      setSubmittingModule(false);
    }
  };

  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonModuleId) return;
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
      onSuccess('Video lesson published to module.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to add lesson');
    } finally {
      setSubmittingLesson(false);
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

  const handleUpdateQueuedTitle = (localId: string, nextTitle: string) => {
    setPdfQueue((prev) => prev.map((item) => (item.localId === localId ? { ...item, title: nextTitle } : item)));
  };

  const handleRemoveQueuedPdf = (localId: string) => {
    setPdfQueue((prev) => prev.filter((item) => item.localId !== localId));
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
          slug: `${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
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
    if (pendingItems.length === 0 || !selectedPdfCourse?.programme_id || !pdfSubjectId) return;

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

      const safeTitle = item.title.trim().length >= 3 ? item.title.trim() : cleanPdfFilenameToTitle(item.file.name);
      const uniqueSlug = `${safeTitle
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 140) || 'course-pdf'}-${Date.now().toString(36)}-${i}-${Math.random().toString(36).slice(2, 6)}`;

      try {
        const form = new FormData();
        form.append('pdfFile', item.file);
        form.append('programmeId', selectedPdfCourse.programme_id);
        form.append('subjectId', pdfSubjectId);
        if (pdfChapterId) form.append('chapterId', pdfChapterId);
        if (pdfThumbnailUrl) form.append('thumbnailUrl', pdfThumbnailUrl);
        form.append('title', safeTitle);
        form.append('slug', uniqueSlug);
        form.append('isFree', String(pdfIsFree));
        form.append('accessMode', 'WATERMARKED_DOWNLOAD');
        form.append('priceInr', pdfIsFree ? '0' : pdfPriceInr);
        form.append('mrpInr', pdfIsFree ? '0' : pdfPriceInr);
        form.append('status', 'PUBLISHED');

        await apiRequest('/admin/notes', {
          method: 'POST',
          auth: true,
          body: form,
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
    setSubmittingPdf(false);
    setUploadProgress(null);

    if (successCount > 0) {
      // Keep only failed items in the queue so Admin can 1-click retry if any failed
      setPdfQueue((prev) => prev.filter((q) => q.status === 'error'));
      if (failCount === 0) setPdfThumbnailUrl(null);
      await loadAttachedPdfs(selectedPdfCourse.id);
      onSuccess(
        failCount === 0
          ? `Uploaded ${successCount} PDF${successCount > 1 ? 's' : ''} into "${selectedPdfCourse.title}" content folders.`
          : `Uploaded ${successCount} PDF${successCount > 1 ? 's' : ''}; ${failCount} failed (kept below to retry).`
      );
    } else if (failCount > 0) {
      onError(`All ${failCount} PDF upload(s) failed. Check file validity and retry.`);
    }
  };

  const handleDeleteAttachedPdf = async (noteId: string, noteTitle: string) => {
    setDeletingPdfId(noteId);
    try {
      await apiRequest(`/admin/notes/${noteId}`, { method: 'DELETE', auth: true });
      invalidateCache('pub:');
      setAttachedPdfs((prev) => prev.filter((p) => p.id !== noteId));
      onSuccess(`Removed "${noteTitle}" from course content.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete PDF');
    } finally {
      setDeletingPdfId(null);
    }
  };

  const handleUpdateCourseThumbnail = async (courseId: string, nextUrl: string | null) => {
    setSavingThumbCourseId(courseId);
    try {
      await apiRequest(`/admin/courses/${courseId}`, {
        method: 'PATCH',
        auth: true,
        body: { thumbnailUrl: nextUrl },
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      setCourses((prev) =>
        prev.map((c) => (c.id === courseId ? { ...c, thumbnail_url: nextUrl } : c))
      );
      onSuccess(nextUrl ? 'Course cover thumbnail updated.' : 'Course thumbnail removed.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to update course thumbnail');
    } finally {
      setSavingThumbCourseId(null);
    }
  };

  const handleDeleteCourse = async (course: CourseSummary) => {
    if (deletingCourseId) return;
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Delete "${course.title}"? Its modules and lessons will be removed from the catalog.`);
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
      if (modCourseId === course.id) setModCourseId(nextId);
      if (lessonCourseId === course.id) setLessonCourseId(nextId);
      if (pdfCourseId === course.id) setPdfCourseId(nextId);
      onSuccess(`Course "${course.title}" deleted successfully.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete course');
    } finally {
      setDeletingCourseId(null);
    }
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Mobile Compact Workflow Selector (eliminates 4-form endless scroll wall) */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900 md:hidden">
        {(
          [
            { id: 'course', label: 'Course' },
            { id: 'module', label: 'Modules' },
            { id: 'lesson', label: 'Lectures' },
            { id: 'pdf', label: 'PDFs' },
          ] as const
        ).map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setMobileSection(sec.id)}
            className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
              mobileSection === sec.id
                ? 'bg-slate-900 text-white dark:bg-baby-500'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {sec.label}
          </button>
        ))}
      </div>

      {/* 1. Create Course */}
      <form
        onSubmit={handleCreateCourse}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'course' ? 'hidden md:block' : 'block'
        }`}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <BookPlus className="h-5 w-5 text-baby-500" />
          1. Create &amp; Publish Course
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <input
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Course title (e.g. Toppers PCM MHT-CET 2027 Batch)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            type="text"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="Slug (auto-generated if blank)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            required
            value={programmeId}
            onChange={(e) => setProgrammeId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Programme</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isFree} onChange={(e) => setIsFree(e.target.checked)} />
              Free Course
            </label>
            {!isFree && (
              <input
                type="number"
                min={1}
                value={priceInr}
                onChange={(e) => setPriceInr(e.target.value)}
                placeholder="Price INR"
                className="w-36 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            )}
          </div>
          <input
            type="text"
            value={subtitle}
            onChange={(e) => setSubtitle(e.target.value)}
            placeholder="Short subtitle (optional)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 md:col-span-2"
          />
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Course syllabus & overview (optional)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 md:col-span-2"
          />
          <div className="md:col-span-2">
            <ThumbnailUploader
              scope="courses"
              value={thumbnailUrl}
              onChange={setThumbnailUrl}
              label="Course Cover Thumbnail (16:9 — Shown on Student Home, Catalog & Course Overview)"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={submittingCourse}
          className="rounded-xl bg-baby-500 px-5 py-2 text-sm font-semibold text-white hover:bg-baby-600 disabled:opacity-60"
        >
          {submittingCourse ? 'Creating...' : 'Create & Publish Course'}
        </button>
      </form>

      {/* 2. Add Module & Video Lesson */}
      <div
        className={`grid gap-4 md:gap-6 lg:grid-cols-2 ${
          mobileSection !== 'module' && mobileSection !== 'lesson' ? 'hidden md:grid' : 'grid'
        }`}
      >
        <form
          onSubmit={handleCreateModule}
          className={`space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-5 ${
            mobileSection !== 'module' ? 'hidden md:block' : 'block'
          }`}
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <FolderPlus className="h-4 w-4 text-baby-500" />
            2. Add Module to Course
          </h3>
          <select
            required
            value={modCourseId}
            onChange={(e) => setModCourseId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Course</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            value={modSubjectId}
            onChange={(e) => setModSubjectId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Subject (Optional)</option>
            {modFilteredSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            minLength={2}
            value={modTitle}
            onChange={(e) => setModTitle(e.target.value)}
            placeholder="Module title (e.g. Module 1: Kinematics)"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <button
            type="submit"
            disabled={submittingModule || !modCourseId}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
          >
            {submittingModule ? 'Adding...' : 'Add Module'}
          </button>
        </form>

        <form
          onSubmit={handleCreateLesson}
          className={`space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-5 ${
            mobileSection !== 'lesson' ? 'hidden md:block' : 'block'
          }`}
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <Video className="h-4 w-4 text-baby-500" />
            3. Add Video Lesson
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select
              required
              value={lessonCourseId}
              onChange={(e) => setLessonCourseId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Select Course</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <select
              required
              value={lessonModuleId}
              onChange={(e) => setLessonModuleId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="">Select Module</option>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            minLength={2}
            value={lessonTitle}
            onChange={(e) => setLessonTitle(e.target.value)}
            placeholder="Lesson title (e.g. Lecture 1: Relative Motion)"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={videoProvider}
              onChange={(e) => setVideoProvider(e.target.value as typeof videoProvider)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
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
              placeholder="Duration (min)"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <input
            type="text"
            required
            minLength={3}
            value={videoReference}
            onChange={(e) => setVideoReference(e.target.value)}
            placeholder="Video URL or YouTube ID"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={isFreePreview}
                onChange={(e) => setIsFreePreview(e.target.checked)}
              />
              Free Preview
            </label>
            <button
              type="submit"
              disabled={submittingLesson || !lessonModuleId}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
            >
              {submittingLesson ? 'Publishing...' : 'Add Lesson'}
            </button>
          </div>
        </form>
      </div>

      {/* 4. Upload Multiple PDFs into Course Content */}
      <form
        onSubmit={handleUploadCoursePdfs}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'pdf' ? 'hidden md:block' : 'block'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <FileUp className="h-4 w-4 text-rose-500" />
              4. Attach Multiple PDFs to Course Content (Subject &rarr; Chapter Folder)
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Select as many PDFs as you want at once — all attached PDFs appear inside the Course&apos;s Content tab and
              auto-unlock for enrolled students.
            </p>
          </div>
          {pdfQueue.length > 0 && (
            <span className="rounded-full bg-baby-50 px-2.5 py-1 text-[11px] font-bold text-baby-700 dark:bg-baby-500/15 dark:text-baby-300">
              {pdfQueue.length} PDF{pdfQueue.length > 1 ? 's' : ''} queued
            </span>
          )}
        </div>

        {courses.length === 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-300">
            Create and publish a course in <strong>Step 1</strong> first, then select it below to attach unlimited PDFs.
          </div>
        )}

        <div className="grid gap-3 md:grid-cols-2">
          <select
            required
            value={pdfCourseId}
            onChange={(e) => setPdfCourseId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Course</option>
            {courses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <select
            required
            value={pdfSubjectId}
            onChange={(e) => setPdfSubjectId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Subject</option>
            {pdfFilteredSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            value={pdfChapterId}
            onChange={(e) => setPdfChapterId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Direct PDF (or pick Chapter Folder)</option>
            {pdfChapters.map((ch) => (
              <option key={ch.id} value={ch.id}>
                {ch.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="text"
              value={newPdfChapterName}
              onChange={(e) => setNewPdfChapterName(e.target.value)}
              placeholder="New chapter folder (optional)"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <button
              type="button"
              disabled={creatingPdfChapter || !pdfSubjectId || newPdfChapterName.trim().length < 2}
              onClick={() => void handleCreatePdfChapter()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-baby-200 bg-baby-50 px-3 py-2 text-xs font-semibold text-baby-700 hover:bg-baby-100 disabled:opacity-50 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
            >
              <Plus className="h-3.5 w-3.5" />
              {creatingPdfChapter ? 'Adding...' : 'Folder'}
            </button>
          </div>

          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={pdfIsFree}
                onChange={(e) => setPdfIsFree(e.target.checked)}
              />
              Free Preview PDFs
            </label>
            {!pdfIsFree && (
              <input
                type="number"
                min={0}
                value={pdfPriceInr}
                onChange={(e) => setPdfPriceInr(e.target.value)}
                placeholder="Standalone ₹"
                className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            )}
          </div>

          {/* Multi-file PDF Picker (can select multiple at once & keep adding more!) */}
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-baby-300 bg-baby-50/40 px-3.5 py-2.5 text-xs transition hover:border-baby-500 hover:bg-baby-50/70 dark:border-baby-700/60 dark:bg-baby-950/20">
            <span className="truncate font-semibold text-baby-700 dark:text-baby-300">
              {pdfQueue.length > 0
                ? `+ Add More PDFs (${pdfQueue.length} selected)`
                : 'Tap to select one or multiple PDFs...'}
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

          {/* Queued PDFs List with Editable Titles & Individual Status */}
          {pdfQueue.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60 md:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Queued PDFs to Upload ({pdfQueue.length})
                </span>
                {!submittingPdf && (
                  <button
                    type="button"
                    onClick={() => setPdfQueue([])}
                    className="text-[11px] font-semibold text-rose-600 hover:underline dark:text-rose-400"
                  >
                    Clear All
                  </button>
                )}
              </div>
              <div className="max-h-72 space-y-2 overflow-y-auto pr-0.5">
                {pdfQueue.map((item, idx) => (
                  <div
                    key={item.localId}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-[11px] font-bold text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                      {idx + 1}
                    </span>
                    <div className="min-w-[160px] flex-1">
                      <input
                        type="text"
                        required
                        minLength={3}
                        disabled={submittingPdf || item.status === 'done'}
                        value={item.title}
                        onChange={(e) => handleUpdateQueuedTitle(item.localId, e.target.value)}
                        placeholder="PDF title"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-2.5 py-1.5 text-xs font-semibold outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                      />
                      <div className="mt-0.5 flex items-center gap-2 text-[10px] text-slate-400">
                        <span className="truncate">{item.file.name}</span>
                        <span>•</span>
                        <span className="shrink-0">{(item.file.size / 1024).toFixed(0)} KB</span>
                      </div>
                      {item.errorMsg && (
                        <p className="mt-0.5 text-[10px] font-medium text-rose-600 dark:text-rose-400">
                          {item.errorMsg}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.status === 'uploading' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                          <Loader2 className="h-3 w-3 animate-spin" /> Uploading
                        </span>
                      )}
                      {item.status === 'done' && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" /> Uploaded
                        </span>
                      )}
                      {item.status === 'error' && (
                        <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                          Failed
                        </span>
                      )}
                      {!submittingPdf && (
                        <button
                          type="button"
                          onClick={() => handleRemoveQueuedPdf(item.localId)}
                          aria-label={`Remove ${item.title}`}
                          className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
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
              label="Optional Cover Thumbnail (applied to this PDF batch)"
              compact
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={submittingPdf || !pdfCourseId || !pdfSubjectId || pdfQueue.length === 0}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600 dark:hover:bg-baby-500"
          >
            {submittingPdf && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {submittingPdf && uploadProgress
              ? `Uploading ${uploadProgress.current} of ${uploadProgress.total} PDFs...`
              : pdfQueue.length > 1
                ? `Upload All ${pdfQueue.length} PDFs to Course Content`
                : 'Upload PDF to Course Content'}
          </button>
          {pdfQueue.length > 0 && !submittingPdf && (
            <button
              type="button"
              onClick={() => pdfInputRef.current?.click()}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <Plus className="h-3.5 w-3.5" />
              Attach More PDFs
            </button>
          )}
        </div>

        {/* Already Attached PDFs inside the Selected Course */}
        {selectedPdfCourse && (
          <div className="space-y-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                PDFs Currently in &ldquo;{selectedPdfCourse.title}&rdquo; ({attachedPdfs.length})
              </span>
            </div>
            {attachedPdfs.length === 0 ? (
              <p className="text-xs text-slate-400">
                No PDFs attached to this course yet. Select one or multiple PDFs above to attach them.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {attachedPdfs.map((pdf) => (
                  <div
                    key={pdf.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-rose-500" />
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-slate-900 dark:text-white">{pdf.title}</div>
                        <div className="truncate text-[10px] text-slate-500">
                          {pdf.subjects?.name || 'Subject'}
                          {pdf.chapters?.name ? ` • ${pdf.chapters.name}` : ' • Direct'} •{' '}
                          {pdf.is_free ? 'Free' : `₹${pdf.products?.price_inr ?? 0}`}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={deletingPdfId === pdf.id}
                      onClick={() => void handleDeleteAttachedPdf(pdf.id, pdf.title)}
                      aria-label={`Remove ${pdf.title}`}
                      className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </form>

      {/* Published Courses List */}
      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <GraduationCap className="h-4 w-4 text-baby-500" />
          Published Courses ({courses.length})
        </h3>
        {courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-slate-700">
            No published courses yet. Create your first course above.
          </div>
        ) : (
          courses.map((c) => {
            const isEditingThumb = editingThumbCourseId === c.id;
            return (
              <div
                key={c.id}
                className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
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
                      <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">{c.title}</div>
                      <div className="mt-0.5 text-slate-500">
                        {c.is_free ? 'Free' : `₹${c.products?.price_inr ?? 0}`} • {c.status}
                        {c.thumbnail_url ? ' • Thumbnail active' : ' • Default cover'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setEditingThumbCourseId(isEditingThumb ? null : c.id)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-semibold transition active:scale-95 ${
                        isEditingThumb
                          ? 'border-baby-400 bg-baby-50 text-baby-700 dark:border-baby-500/50 dark:bg-baby-500/15 dark:text-baby-300'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{c.thumbnail_url ? 'Cover' : 'Add Cover'}</span>
                    </button>
                    <Link
                      href={`/courses/${c.id}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      <span className="hidden sm:inline">View</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      disabled={deletingCourseId === c.id}
                      onClick={() => void handleDeleteCourse(c)}
                      aria-label={`Delete ${c.title}`}
                      className="inline-flex items-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-2.5 py-1.5 font-semibold text-red-600 transition active:scale-95 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">{deletingCourseId === c.id ? 'Deleting...' : 'Delete'}</span>
                    </button>
                  </div>
                </div>

                {isEditingThumb && (
                  <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
                    <ThumbnailUploader
                      scope="courses"
                      value={c.thumbnail_url ?? null}
                      compact
                      label={
                        savingThumbCourseId === c.id
                          ? 'Saving course thumbnail...'
                          : `Update Cover Thumbnail for "${c.title}"`
                      }
                      onChange={(nextUrl) => void handleUpdateCourseThumbnail(c.id, nextUrl)}
                    />
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
