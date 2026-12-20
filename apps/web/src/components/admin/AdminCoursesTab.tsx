'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookPlus, ExternalLink, FileUp, FolderPlus, GraduationCap, Video } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';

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
  is_free: boolean;
  status: string;
  products?: { id: string; price_inr: number } | null;
}

interface ModuleOption {
  id: string;
  title: string;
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
  const [mobileSection, setMobileSection] = useState<'course' | 'module' | 'lesson' | 'pdf'>('course');

  // Course form
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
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

  // Course PDF form (attaches PDF into the selected course's Content folders)
  const [pdfCourseId, setPdfCourseId] = useState('');
  const [pdfSubjectId, setPdfSubjectId] = useState('');
  const [pdfChapters, setPdfChapters] = useState<OptionItem[]>([]);
  const [pdfChapterId, setPdfChapterId] = useState('');
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfIsFree, setPdfIsFree] = useState(false);
  const [pdfPriceInr, setPdfPriceInr] = useState('99');
  const [pdfFile, setPdfFile] = useState<File | null>(null);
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

  useEffect(() => {
    void loadCourses();
  }, [loadCourses]);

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
      await apiRequest('/admin/courses', {
        method: 'POST',
        auth: true,
        body: {
          programmeId,
          title: title.trim(),
          slug: generatedSlug,
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          isFree,
          priceInr: isFree ? 0 : Number(priceInr),
          mrpInr: isFree ? 0 : Number(priceInr),
          status: 'PUBLISHED',
        },
      });
      setTitle('');
      setSlug('');
      setSubtitle('');
      setDescription('');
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
      setLessonTitle('');
      setVideoReference('');
      onSuccess('Video lesson published to module.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to add lesson');
    } finally {
      setSubmittingLesson(false);
    }
  };

  const handleUploadCoursePdf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile || !selectedPdfCourse?.programme_id || !pdfSubjectId) return;
    setSubmittingPdf(true);
    try {
      const form = new FormData();
      form.append('pdfFile', pdfFile);
      form.append('programmeId', selectedPdfCourse.programme_id);
      form.append('subjectId', pdfSubjectId);
      if (pdfChapterId) form.append('chapterId', pdfChapterId);
      form.append('title', pdfTitle.trim());
      form.append(
        'slug',
        `${pdfTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString(36)}`
      );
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
      setPdfTitle('');
      setPdfFile(null);
      onSuccess(`PDF uploaded into "${selectedPdfCourse.title}" content folders (auto-unlocked for enrolled students).`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to upload course PDF');
    } finally {
      setSubmittingPdf(false);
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
            {subjects.map((s) => (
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

      {/* 4. Upload PDF into Course Content */}
      <form
        onSubmit={handleUploadCoursePdf}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'pdf' ? 'hidden md:block' : 'block'
        }`}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <FileUp className="h-4 w-4 text-rose-500" />
          4. Upload PDF into Course Content (Subject &rarr; Chapter Folder)
        </h3>
        <p className="text-xs text-slate-500">
          PDFs uploaded here appear directly inside the Course&apos;s Content tab AND automatically unlock for enrolled
          course students (while still available individually under Study Notes).
        </p>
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
          <input
            type="text"
            required
            minLength={3}
            value={pdfTitle}
            onChange={(e) => setPdfTitle(e.target.value)}
            placeholder="PDF title (e.g. LIMITS Combined.pdf)"
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs">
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
                className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            )}
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 px-3.5 py-2.5 text-xs transition hover:border-baby-400 dark:border-slate-700 dark:bg-slate-950/60">
            <span className="truncate font-semibold text-slate-700 dark:text-slate-200">
              {pdfFile ? `${pdfFile.name} (${(pdfFile.size / 1024).toFixed(0)} KB)` : 'Tap to choose PDF file...'}
            </span>
            <FileUp className="h-4 w-4 shrink-0 text-baby-500" />
            <input
              type="file"
              accept="application/pdf"
              required
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={submittingPdf || !pdfCourseId || !pdfSubjectId}
          className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
        >
          {submittingPdf ? 'Uploading PDF...' : 'Upload PDF to Course Content'}
        </button>
      </form>

      {/* Published Courses List */}
      <div className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <GraduationCap className="h-4 w-4 text-baby-500" />
          Published Courses ({courses.length})
        </h3>
        {courses.map((c) => (
          <div
            key={c.id}
            className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            <div>
              <div className="text-sm font-semibold">{c.title}</div>
              <div className="text-slate-500">
                {c.is_free ? 'Free' : `₹${c.products?.price_inr ?? 0}`} • {c.status}
              </div>
            </div>
            <Link
              href={`/courses/${c.id}`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 font-semibold hover:bg-slate-50 dark:border-slate-700"
            >
              View <ExternalLink className="h-3.5 w-3.5" />
            </Link>
          </div>
        ))}
      </div>
    </div>
  );
}
