'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BookPlus, ExternalLink, FolderPlus, GraduationCap, Video } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';

interface OptionItem {
  id: string;
  name: string;
}

interface CourseSummary {
  id: string;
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

  useEffect(() => {
    if (!programmeId && programmes[0]) setProgrammeId(programmes[0].id);
  }, [programmes, programmeId]);

  const loadCourses = useCallback(async () => {
    try {
      const res = await apiRequest<CourseSummary[]>('/courses?limit=50');
      setCourses(res.data);
      if (!modCourseId && res.data[0]) setModCourseId(res.data[0].id);
      if (!lessonCourseId && res.data[0]) setLessonCourseId(res.data[0].id);
    } catch {
      setCourses([]);
    }
  }, [modCourseId, lessonCourseId]);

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

  return (
    <div className="space-y-6">
      {/* 1. Create Course */}
      <form
        onSubmit={handleCreateCourse}
        className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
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
            placeholder="Course title (e.g. Complete JEE Physics Mechanics)"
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
      <div className="grid gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleCreateModule}
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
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
          className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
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
