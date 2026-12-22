'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Loader2,
  Pencil,
  Save,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { ThumbnailUploader } from '@/components/admin/ThumbnailUploader';

export interface AdminOptionItem {
  id: string;
  name: string;
  programme_id?: string | null;
}

export interface EditableCourse {
  id: string;
  programme_id?: string | null;
  title: string;
  slug: string;
  subtitle?: string | null;
  description?: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  status: string;
  products?: { id: string; price_inr: number; mrp_inr?: number; is_active?: boolean } | null;
}

interface EditableLesson {
  id: string;
  title: string;
  description?: string | null;
  video_provider: 'YOUTUBE_UNLISTED' | 'VIMEO' | 'SUPABASE_STORAGE' | 'CUSTOM';
  video_reference: string;
  duration_seconds: number;
  is_free_preview: boolean;
  display_order: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
}

interface EditableModule {
  id: string;
  title: string;
  description?: string | null;
  subject_id?: string | null;
  display_order: number;
  subjects?: { id: string; name: string; code?: string } | null;
  lessons?: EditableLesson[];
}

export function AdminCourseEditPanel({
  course,
  programmes,
  subjects,
  onSaved,
  onThumbnailSaved,
  onClose,
  onSuccess,
  onError,
}: {
  course: EditableCourse;
  programmes: AdminOptionItem[];
  subjects: AdminOptionItem[];
  onSaved: (updated: EditableCourse) => void;
  onThumbnailSaved?: (updated: EditableCourse) => void;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [title, setTitle] = useState(course.title);
  const [subtitle, setSubtitle] = useState(course.subtitle ?? '');
  const [description, setDescription] = useState(course.description ?? '');
  const [programmeId, setProgrammeId] = useState(course.programme_id ?? programmes[0]?.id ?? '');
  const [status, setStatus] = useState<'PUBLISHED' | 'DRAFT'>(
    course.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED'
  );
  const [isFree, setIsFree] = useState(Boolean(course.is_free));
  const [priceInr, setPriceInr] = useState(
    course.products?.price_inr ? String(course.products.price_inr) : '999'
  );
  const [mrpInr, setMrpInr] = useState(
    course.products?.mrp_inr ? String(course.products.mrp_inr) : ''
  );
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(course.thumbnail_url ?? null);
  const [thumbUploading, setThumbUploading] = useState(false);
  const [autoSavingThumb, setAutoSavingThumb] = useState(false);
  const [saving, setSaving] = useState(false);

  // Curriculum editing (Modules & Video Lessons)
  const [curriculumOpen, setCurriculumOpen] = useState(false);
  const [loadingCurriculum, setLoadingCurriculum] = useState(false);
  const [modules, setModules] = useState<EditableModule[]>([]);
  const [editingModId, setEditingModId] = useState<string | null>(null);
  const [modDraftTitle, setModDraftTitle] = useState('');
  const [modDraftSubjectId, setModDraftSubjectId] = useState('');
  const [savingModId, setSavingModId] = useState<string | null>(null);
  const [deletingModId, setDeletingModId] = useState<string | null>(null);

  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [lessonDraftTitle, setLessonDraftTitle] = useState('');
  const [lessonDraftProvider, setLessonDraftProvider] =
    useState<EditableLesson['video_provider']>('YOUTUBE_UNLISTED');
  const [lessonDraftRef, setLessonDraftRef] = useState('');
  const [lessonDraftMinutes, setLessonDraftMinutes] = useState('30');
  const [lessonDraftFreePreview, setLessonDraftFreePreview] = useState(false);
  const [lessonDraftStatus, setLessonDraftStatus] = useState<'PUBLISHED' | 'DRAFT'>('PUBLISHED');
  const [savingLessonId, setSavingLessonId] = useState<string | null>(null);
  const [deletingLessonId, setDeletingLessonId] = useState<string | null>(null);

  const filteredSubjects = useMemo(() => {
    if (!programmeId) return subjects;
    const matched = subjects.filter((s) => s.programme_id === programmeId);
    return matched.length > 0 ? matched : subjects;
  }, [programmeId, subjects]);

  const loadCurriculum = useCallback(async () => {
    setLoadingCurriculum(true);
    try {
      const res = await apiRequest<{ course_modules?: EditableModule[] }>(
        `/admin/courses/${course.id}`,
        { auth: true }
      );
      const sortedMods = [...(res.data.course_modules ?? [])]
        .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
        .map((m) => ({
          ...m,
          lessons: [...(m.lessons ?? [])].sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0)),
        }));
      setModules(sortedMods);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to load course modules & lessons');
    } finally {
      setLoadingCurriculum(false);
    }
  }, [course.id, onError]);

  useEffect(() => {
    if (curriculumOpen) {
      void loadCurriculum();
    }
  }, [curriculumOpen, loadCurriculum]);

  const handleThumbnailChange = async (nextUrl: string | null) => {
    setThumbnailUrl(nextUrl);
    setAutoSavingThumb(true);
    try {
      const res = await apiRequest<EditableCourse>(`/admin/courses/${course.id}`, {
        method: 'PATCH',
        auth: true,
        body: { thumbnailUrl: nextUrl },
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      onThumbnailSaved?.(res.data);
      onSuccess(nextUrl ? 'Course cover thumbnail saved & live!' : 'Course cover thumbnail removed.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to save course thumbnail');
    } finally {
      setAutoSavingThumb(false);
    }
  };

  const handleSaveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      onError('Course title must be at least 3 characters.');
      return;
    }

    const parsedPrice = isFree ? 0 : Math.max(0, Number(priceInr));
    if (!isFree && (!Number.isFinite(parsedPrice) || parsedPrice < 1)) {
      onError('Paid courses must have a price of at least ₹1.');
      return;
    }
    const rawMrp = mrpInr.trim() ? Number(mrpInr) : parsedPrice;
    const parsedMrp = isFree ? 0 : Math.max(parsedPrice, Number.isFinite(rawMrp) ? rawMrp : parsedPrice);

    setSaving(true);
    try {
      const res = await apiRequest<EditableCourse>(`/admin/courses/${course.id}`, {
        method: 'PATCH',
        auth: true,
        body: {
          programmeId: programmeId || undefined,
          title: cleanTitle,
          subtitle: subtitle.trim() || null,
          description: description.trim() || null,
          thumbnailUrl,
          isFree,
          priceInr: parsedPrice,
          mrpInr: parsedMrp,
          status,
        },
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      onSaved(res.data);
      onSuccess(`Saved changes to "${res.data.title}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to update course');
    } finally {
      setSaving(false);
    }
  };

  const startEditModule = (mod: EditableModule) => {
    setEditingModId(mod.id);
    setModDraftTitle(mod.title);
    setModDraftSubjectId(mod.subject_id ?? '');
  };

  const handleSaveModule = async (modId: string) => {
    if (modDraftTitle.trim().length < 2) {
      onError('Module title must be at least 2 characters.');
      return;
    }
    setSavingModId(modId);
    try {
      const res = await apiRequest<EditableModule>(`/admin/course-modules/${modId}`, {
        method: 'PATCH',
        auth: true,
        body: {
          title: modDraftTitle.trim(),
          subjectId: modDraftSubjectId || null,
        },
      });
      invalidateCache('pub:');
      setModules((prev) =>
        prev.map((m) =>
          m.id === modId
            ? { ...m, title: res.data.title, subject_id: res.data.subject_id, subjects: res.data.subjects }
            : m
        )
      );
      setEditingModId(null);
      onSuccess(`Updated module "${res.data.title}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to update module');
    } finally {
      setSavingModId(null);
    }
  };

  const handleDeleteModule = async (mod: EditableModule) => {
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Delete module "${mod.title}" and its video lessons?`);
    if (!confirmed) return;
    setDeletingModId(mod.id);
    try {
      await apiRequest(`/admin/course-modules/${mod.id}`, { method: 'DELETE', auth: true });
      invalidateCache('pub:');
      setModules((prev) => prev.filter((m) => m.id !== mod.id));
      onSuccess(`Deleted module "${mod.title}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete module');
    } finally {
      setDeletingModId(null);
    }
  };

  const startEditLesson = (lesson: EditableLesson) => {
    setEditingLessonId(lesson.id);
    setLessonDraftTitle(lesson.title);
    setLessonDraftProvider(lesson.video_provider || 'YOUTUBE_UNLISTED');
    setLessonDraftRef(lesson.video_reference || '');
    setLessonDraftMinutes(String(Math.max(0, Math.round((lesson.duration_seconds || 0) / 60))));
    setLessonDraftFreePreview(Boolean(lesson.is_free_preview));
    setLessonDraftStatus(lesson.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED');
  };

  const handleSaveLesson = async (modId: string, lessonId: string) => {
    if (lessonDraftTitle.trim().length < 2 || lessonDraftRef.trim().length < 3) {
      onError('Lesson title and video URL/ID are required.');
      return;
    }
    setSavingLessonId(lessonId);
    try {
      const res = await apiRequest<EditableLesson>(`/admin/lessons/${lessonId}`, {
        method: 'PATCH',
        auth: true,
        body: {
          title: lessonDraftTitle.trim(),
          videoProvider: lessonDraftProvider,
          videoReference: lessonDraftRef.trim(),
          durationSeconds: Math.max(0, Math.round(Number(lessonDraftMinutes || 0) * 60)),
          isFreePreview: lessonDraftFreePreview,
          status: lessonDraftStatus,
        },
      });
      invalidateCache('pub:');
      setModules((prev) =>
        prev.map((m) =>
          m.id === modId
            ? {
                ...m,
                lessons: (m.lessons ?? []).map((l) => (l.id === lessonId ? res.data : l)),
              }
            : m
        )
      );
      setEditingLessonId(null);
      onSuccess(`Updated lesson "${res.data.title}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to update lesson');
    } finally {
      setSavingLessonId(null);
    }
  };

  const handleDeleteLesson = async (modId: string, lesson: EditableLesson) => {
    const confirmed =
      typeof window === 'undefined' ||
      window.confirm(`Delete video lesson "${lesson.title}"?`);
    if (!confirmed) return;
    setDeletingLessonId(lesson.id);
    try {
      await apiRequest(`/admin/lessons/${lesson.id}`, { method: 'DELETE', auth: true });
      invalidateCache('pub:');
      setModules((prev) =>
        prev.map((m) =>
          m.id === modId
            ? { ...m, lessons: (m.lessons ?? []).filter((l) => l.id !== lesson.id) }
            : m
        )
      );
      onSuccess(`Deleted lesson "${lesson.title}".`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to delete lesson');
    } finally {
      setDeletingLessonId(null);
    }
  };

  return (
    <div className="space-y-4 rounded-2xl border border-baby-200/90 bg-slate-50/80 p-3.5 dark:border-baby-800/60 dark:bg-slate-950/70 sm:p-4">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <Pencil className="h-3.5 w-3.5 text-baby-500" />
          Edit Course Details, Pricing &amp; Content
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close course editor"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <form onSubmit={handleSaveCourse} className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Course Title *
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Programme
            </label>
            <select
              value={programmeId}
              onChange={(e) => setProgrammeId(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
            >
              {programmes.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Visibility Status
            </label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'PUBLISHED' | 'DRAFT')}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
            >
              <option value="PUBLISHED">Published (Visible to Students)</option>
              <option value="DRAFT">Draft (Hidden from Students)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Pricing
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <div className="grid w-40 grid-cols-2 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setIsFree(false)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    !isFree ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  Paid
                </button>
                <button
                  type="button"
                  onClick={() => setIsFree(true)}
                  className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                    isFree ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white' : 'text-slate-500'
                  }`}
                >
                  Free
                </button>
              </div>
              {!isFree && (
                <>
                  <div className="relative w-32">
                    <span className="pointer-events-none absolute left-3 top-2 text-xs font-semibold text-slate-400">
                      ₹
                    </span>
                    <input
                      type="number"
                      min={1}
                      required
                      value={priceInr}
                      onChange={(e) => setPriceInr(e.target.value)}
                      placeholder="Price"
                      className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-7 pr-2.5 text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div className="relative w-36">
                    <span className="pointer-events-none absolute left-3 top-2 text-[11px] font-medium text-slate-400">
                      MRP ₹
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={mrpInr}
                      onChange={(e) => setMrpInr(e.target.value)}
                      placeholder="Optional"
                      className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-14 pr-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </>
              )}
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Subtitle
            </label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Short tagline shown under course title"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Course Overview &amp; Syllabus
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe chapters covered, validity, and features"
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
            />
          </div>

          <div className="md:col-span-2">
            <ThumbnailUploader
              scope="courses"
              value={thumbnailUrl}
              onChange={(nextUrl) => void handleThumbnailChange(nextUrl)}
              onUploadingChange={setThumbUploading}
              compact
              label={
                autoSavingThumb
                  ? 'Saving course cover thumbnail...'
                  : 'Course Cover Thumbnail (16:9 — Saves automatically on upload!)'
              }
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="submit"
            disabled={saving || thumbUploading || autoSavingThumb}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-600 dark:hover:bg-baby-500"
          >
            {saving || thumbUploading || autoSavingThumb ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            {thumbUploading || autoSavingThumb
              ? 'Saving Thumbnail...'
              : saving
                ? 'Saving...'
                : 'Save Course Changes'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
          >
            Cancel
          </button>
        </div>
      </form>

      {/* Expandable Modules & Video Lectures Manager */}
      <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => setCurriculumOpen((open) => !open)}
          className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-bold text-slate-800 hover:bg-slate-50 dark:text-slate-100 dark:hover:bg-slate-800/60"
        >
          <span className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-baby-500" />
            Edit Existing Modules &amp; Video Lessons
          </span>
          {curriculumOpen ? (
            <ChevronDown className="h-4 w-4 text-slate-400" />
          ) : (
            <ChevronRight className="h-4 w-4 text-slate-400" />
          )}
        </button>

        {curriculumOpen && (
          <div className="space-y-3 border-t border-slate-100 p-3 dark:border-slate-800">
            {loadingCurriculum ? (
              <div className="flex items-center gap-2 py-3 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-baby-500" />
                Loading course modules &amp; lectures...
              </div>
            ) : modules.length === 0 ? (
              <p className="py-2 text-xs text-slate-400">
                No modules yet for this course. Add modules in Step 2 above.
              </p>
            ) : (
              modules.map((mod) => {
                const isEditingMod = editingModId === mod.id;
                return (
                  <div
                    key={mod.id}
                    className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    {isEditingMod ? (
                      <div className="space-y-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            type="text"
                            value={modDraftTitle}
                            onChange={(e) => setModDraftTitle(e.target.value)}
                            placeholder="Module title"
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900"
                          />
                          <select
                            value={modDraftSubjectId}
                            onChange={(e) => setModDraftSubjectId(e.target.value)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                          >
                            <option value="">No Subject Tag</option>
                            {filteredSubjects.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={savingModId === mod.id}
                            onClick={() => void handleSaveModule(mod.id)}
                            className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white dark:bg-baby-600"
                          >
                            {savingModId === mod.id ? 'Saving...' : 'Save Module'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingModId(null)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold text-slate-900 dark:text-white">
                            {mod.title}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {mod.subjects?.name || 'General'} • {(mod.lessons ?? []).length} lecture
                            {(mod.lessons ?? []).length === 1 ? '' : 's'}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditModule(mod)}
                            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={deletingModId === mod.id}
                            onClick={() => void handleDeleteModule(mod)}
                            aria-label={`Delete module ${mod.title}`}
                            className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Lessons under this Module */}
                    {(mod.lessons ?? []).length > 0 && (
                      <div className="space-y-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800">
                        {(mod.lessons ?? []).map((lesson) => {
                          const isEditingLesson = editingLessonId === lesson.id;
                          return (
                            <div
                              key={lesson.id}
                              className="rounded-lg border border-slate-200/70 bg-white p-2 dark:border-slate-800 dark:bg-slate-900"
                            >
                              {isEditingLesson ? (
                                <div className="space-y-2">
                                  <input
                                    type="text"
                                    value={lessonDraftTitle}
                                    onChange={(e) => setLessonDraftTitle(e.target.value)}
                                    placeholder="Lesson title"
                                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                                  />
                                  <div className="grid gap-2 sm:grid-cols-3">
                                    <select
                                      value={lessonDraftProvider}
                                      onChange={(e) =>
                                        setLessonDraftProvider(
                                          e.target.value as EditableLesson['video_provider']
                                        )
                                      }
                                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                    >
                                      <option value="YOUTUBE_UNLISTED">YouTube Unlisted</option>
                                      <option value="VIMEO">Vimeo</option>
                                      <option value="SUPABASE_STORAGE">Supabase Storage</option>
                                      <option value="CUSTOM">Custom Stream URL</option>
                                    </select>
                                    <input
                                      type="number"
                                      min={0}
                                      value={lessonDraftMinutes}
                                      onChange={(e) => setLessonDraftMinutes(e.target.value)}
                                      placeholder="Min"
                                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                    />
                                    <select
                                      value={lessonDraftStatus}
                                      onChange={(e) =>
                                        setLessonDraftStatus(e.target.value as 'PUBLISHED' | 'DRAFT')
                                      }
                                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                    >
                                      <option value="PUBLISHED">Published</option>
                                      <option value="DRAFT">Draft</option>
                                    </select>
                                  </div>
                                  <input
                                    type="text"
                                    value={lessonDraftRef}
                                    onChange={(e) => setLessonDraftRef(e.target.value)}
                                    placeholder="Video URL or YouTube ID"
                                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="flex items-center gap-1.5 text-[11px] font-medium">
                                      <input
                                        type="checkbox"
                                        checked={lessonDraftFreePreview}
                                        onChange={(e) => setLessonDraftFreePreview(e.target.checked)}
                                      />
                                      Free Preview Lecture
                                    </label>
                                    <div className="flex gap-1.5">
                                      <button
                                        type="button"
                                        disabled={savingLessonId === lesson.id}
                                        onClick={() => void handleSaveLesson(mod.id, lesson.id)}
                                        className="rounded-lg bg-slate-900 px-3 py-1 text-[11px] font-semibold text-white dark:bg-baby-600"
                                      >
                                        {savingLessonId === lesson.id ? 'Saving...' : 'Save'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingLessonId(null)}
                                        className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <Video className="h-3.5 w-3.5 shrink-0 text-baby-500" />
                                    <div className="min-w-0">
                                      <div className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                                        {lesson.title}
                                      </div>
                                      <div className="truncate text-[10px] text-slate-500">
                                        {Math.max(1, Math.round((lesson.duration_seconds || 0) / 60))}m •{' '}
                                        {lesson.is_free_preview ? 'Free Preview' : 'Enrolled'} • {lesson.status}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => startEditLesson(lesson)}
                                      className="rounded-lg px-2 py-1 text-[11px] font-semibold text-baby-700 hover:bg-baby-50 dark:text-baby-300 dark:hover:bg-baby-950/50"
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      disabled={deletingLessonId === lesson.id}
                                      onClick={() => void handleDeleteLesson(mod.id, lesson)}
                                      aria-label={`Delete lesson ${lesson.title}`}
                                      className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                                    >
                                      <Trash2 className="h-3 w-3" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
}
