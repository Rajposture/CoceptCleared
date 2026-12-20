'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Eye,
  FileText,
  Folder,
  GraduationCap,
  Lock,
  PlayCircle,
  Search,
  ShieldCheck,
  Video,
  X,
} from 'lucide-react';
import {
  apiRequest,
  cachedApiRequest,
  ApiClientError,
  fetchAuthenticatedBlob,
  openPdfBlobCrossPlatform,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';
import {
  buildEntitlementLookup,
  getBaseSubjectName,
  getChapterFolderName,
  type PurchaseEntitlementRow,
} from '@/lib/folder-tree';

interface LessonRow {
  id: string;
  title: string;
  duration_seconds: number;
  is_free_preview: boolean;
}

interface ModuleRow {
  id: string;
  title: string;
  description: string | null;
  lessons: LessonRow[];
}

interface RelatedNoteRow {
  id: string;
  product_id: string | null;
  title: string;
  summary: string | null;
  is_free: boolean;
  access_mode: 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';
  page_count: number;
  current_version: number;
  subjects?: { name: string; code?: string | null } | null;
  chapters?: { name: string } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

interface CourseDetail {
  id: string;
  title: string;
  subtitle?: string | null;
  description: string | null;
  is_free: boolean;
  academic_programmes?: { name: string; class_level?: string | null } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
  course_modules: ModuleRow[];
  related_notes?: RelatedNoteRow[];
}

interface ActiveLessonData {
  lesson: {
    id: string;
    title: string;
    description: string | null;
    video_provider: string;
    video_reference: string;
  };
  progress: { completion_percent: number; is_completed: boolean } | null;
}

type ContentFolder =
  | { kind: 'root' }
  | { kind: 'module'; moduleId: string }
  | { kind: 'notes_subject'; subject: string }
  | { kind: 'notes_chapter'; subject: string; chapter: string };

const EASE = [0.22, 1, 0.36, 1] as const;

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { profile, activeDevice, registerDevice } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [notePurchaseMap, setNotePurchaseMap] = useState<Record<string, string>>({});
  const [isCourseOwned, setIsCourseOwned] = useState(false);
  const [tab, setTab] = useState<'overview' | 'content'>('content');
  const [folder, setFolder] = useState<ContentFolder>({ kind: 'root' });
  const [navDir, setNavDir] = useState<1 | -1>(1);
  const [search, setSearch] = useState('');
  const [activeLesson, setActiveLesson] = useState<ActiveLessonData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    productId: string;
    title: string;
    priceInr: number;
  } | null>(null);

  useEffect(() => {
    apiRequest<CourseDetail>(`/courses/${params.id}`)
      .then((res) => setCourse(res.data))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Unable to load course'));
  }, [params.id]);

  useEffect(() => {
    if (!profile) {
      setNotePurchaseMap({});
      setIsCourseOwned(false);
      return;
    }
    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', { auth: true, ttlMs: 60_000 })
      .then((res) => {
        const lookup = buildEntitlementLookup(res.data ?? []);
        setNotePurchaseMap(lookup.notePurchaseByKey);
        const owned =
          lookup.ownedCourseKeys.has(params.id) ||
          Boolean(course?.products?.id && lookup.ownedCourseKeys.has(`prod:${course.products.id}`));
        setIsCourseOwned(owned);
      })
      .catch(() => {
        setNotePurchaseMap({});
        setIsCourseOwned(false);
      });
  }, [profile, params.id, course?.products?.id]);

  const getNotePurchaseId = (n: RelatedNoteRow) =>
    notePurchaseMap[n.id] || (n.product_id ? notePurchaseMap[`prod:${n.product_id}`] : undefined);

  const openLesson = async (lessonId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    try {
      const res = await apiRequest<ActiveLessonData>(`/lessons/${lessonId}`, { auth: true });
      setActiveLesson(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Cannot open lesson');
    }
  };

  const openFreeNote = async (noteId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    try {
      const targetNote = (course?.related_notes ?? []).find((n) => n.id === noteId);
      // Auto-bind study device for paid course-unlocked PDFs so enforceSingleDevice succeeds immediately
      if (!targetNote?.is_free && !activeDevice && profile.role === 'STUDENT') {
        await registerDevice('Primary Study Device');
      }
      const blob = await fetchAuthenticatedBlob(`/notes/${noteId}/access`, {
        method: 'POST',
        includeDeviceToken: true,
      });
      openPdfBlobCrossPlatform(blob, targetNote?.title || 'ConceptCleared_Course_PDF');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to stream PDF');
    }
  };

  const markComplete = async (lessonId: string) => {
    try {
      await apiRequest(`/lessons/${lessonId}/progress`, {
        method: 'PATCH',
        auth: true,
        body: {
          watchedSeconds: 300,
          lastPositionSeconds: 300,
          completionPercent: 100,
          isCompleted: true,
        },
      });
      setActiveLesson((prev) =>
        prev ? { ...prev, progress: { completion_percent: 100, is_completed: true } } : prev
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update progress');
    }
  };

  const modules = course?.course_modules ?? [];
  const relatedNotes = course?.related_notes ?? [];

  const totalVideos = useMemo(
    () => modules.reduce((sum, m) => sum + (m.lessons?.length ?? 0), 0),
    [modules]
  );

  // Group course-related PDFs by Subject -> Chapter (normalized base subject names)
  const noteSubjects = useMemo(() => {
    const map = new Map<string, { files: number; chapters: Set<string> }>();
    for (const n of relatedNotes) {
      const subj = getBaseSubjectName(n);
      const entry = map.get(subj) || { files: 0, chapters: new Set<string>() };
      entry.files += 1;
      if (n.chapters?.name?.trim()) {
        entry.chapters.add(getChapterFolderName(n));
      }
      map.set(subj, entry);
    }
    return Array.from(map.entries())
      .map(([name, meta]) => ({ name, files: meta.files, chapterCount: meta.chapters.size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [relatedNotes]);

  const activeNoteChapters = useMemo(() => {
    if (folder.kind !== 'notes_subject') return [];
    const map = new Map<string, number>();
    for (const n of relatedNotes) {
      if (getBaseSubjectName(n) !== folder.subject) continue;
      if (!n.chapters?.name?.trim()) continue;
      const ch = getChapterFolderName(n);
      map.set(ch, (map.get(ch) || 0) + 1);
    }
    return Array.from(map.entries())
      .map(([name, files]) => ({ name, files }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [relatedNotes, folder]);

  // Direct PDFs inside a subject that don't belong to a chapter (shown alongside chapter folders, just like the video)
  const directSubjectPdfs = useMemo(() => {
    if (folder.kind !== 'notes_subject') return [];
    return relatedNotes.filter(
      (n) => getBaseSubjectName(n) === folder.subject && !n.chapters?.name?.trim()
    );
  }, [relatedNotes, folder]);

  const activeChapterPdfs = useMemo(() => {
    if (folder.kind !== 'notes_chapter') return [];
    return relatedNotes.filter(
      (n) => getBaseSubjectName(n) === folder.subject && getChapterFolderName(n) === folder.chapter
    );
  }, [relatedNotes, folder]);

  const activeModule = useMemo(() => {
    if (folder.kind !== 'module') return null;
    return modules.find((m) => m.id === folder.moduleId) ?? null;
  }, [modules, folder]);

  const isSearching = search.trim().length > 0;
  const searchMatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return { lessons: [] as Array<{ moduleTitle: string; lesson: LessonRow }>, notes: [] as RelatedNoteRow[] };
    const matchedLessons: Array<{ moduleTitle: string; lesson: LessonRow }> = [];
    for (const m of modules) {
      for (const l of m.lessons ?? []) {
        if (`${l.title} ${m.title}`.toLowerCase().includes(q)) {
          matchedLessons.push({ moduleTitle: m.title, lesson: l });
        }
      }
    }
    const matchedNotes = relatedNotes.filter((n) =>
      `${n.title} ${n.subjects?.name || ''} ${n.chapters?.name || ''}`.toLowerCase().includes(q)
    );
    return { lessons: matchedLessons, notes: matchedNotes };
  }, [search, modules, relatedNotes]);

  const goBackFolder = () => {
    setNavDir(-1);
    if (folder.kind === 'notes_chapter') {
      setFolder({ kind: 'notes_subject', subject: folder.subject });
    } else {
      setFolder({ kind: 'root' });
    }
  };

  if (!course) {
    return <div className="text-sm text-slate-500">{error || 'Loading course...'}</div>;
  }

  const totalItems = totalVideos + relatedNotes.length;
  const folderTitle =
    folder.kind === 'module'
      ? activeModule?.title || 'Module'
      : folder.kind === 'notes_subject'
        ? `${folder.subject} · PDF Notes`
        : folder.kind === 'notes_chapter'
          ? folder.chapter
          : `${totalItems} Study Material${totalItems === 1 ? '' : 's'}`;

  return (
    <div className="space-y-5">
      {/* Course Header + Overview / Content Tabs (Matching client video flow) */}
      <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white/95 shadow-xs dark:border-white/10 dark:bg-slate-900/90">
        <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-start sm:p-6">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
              <GraduationCap className="h-3.5 w-3.5" />
              {course.academic_programmes?.name || 'MHT-CET Course'}
            </span>
            <h1 className="mt-2 text-xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              {course.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Video className="h-3.5 w-3.5 text-sky-500" /> {totalVideos} Videos
              </span>
              <span className="inline-flex items-center gap-1">
                <FileText className="h-3.5 w-3.5 text-rose-500" /> {relatedNotes.length} PDFs
              </span>
              <span className="inline-flex items-center gap-1">
                <BookOpen className="h-3.5 w-3.5 text-amber-500" /> {modules.length} Modules
              </span>
            </div>
          </div>

          {isCourseOwned ? (
            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" /> Enrolled · Active
            </span>
          ) : !course.is_free && course.products ? (
            <button
              type="button"
              onClick={() =>
                profile
                  ? setCheckoutTarget({
                      productId: course.products!.id,
                      title: course.title,
                      priceInr: course.products!.price_inr,
                    })
                  : router.push('/login')
              }
              className="shrink-0 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-500"
            >
              Enroll via UPI (₹{course.products.price_inr})
            </button>
          ) : (
            <span className="inline-flex shrink-0 items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
              Free Access
            </span>
          )}
        </div>

        {/* Overview | Content tab bar */}
        <div className="flex border-t border-slate-100 px-4 dark:border-white/10 sm:px-6">
          {(['overview', 'content'] as const).map((t) => {
            const active = tab === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`relative px-4 py-3 text-sm font-semibold capitalize transition-colors ${
                  active
                    ? 'text-sky-600 dark:text-sky-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {t}
                {active && (
                  <motion.span
                    layoutId="course-tab-underline"
                    className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-sky-600 dark:bg-sky-400"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Active Lesson Player Card */}
      {activeLesson && (
        <div className="rounded-2xl border border-sky-200 bg-white p-5 shadow-xs dark:border-sky-500/30 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-600">
                {activeLesson.lesson.video_provider}
              </span>
              <h2 className="truncate text-base font-semibold text-slate-900 dark:text-white">
                {activeLesson.lesson.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => markComplete(activeLesson.lesson.id)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <CheckCircle2 className="h-4 w-4" />
              {activeLesson.progress?.is_completed ? 'Completed' : 'Mark Complete'}
            </button>
          </div>
          <p className="mt-2 break-all text-xs text-slate-500">
            Video Reference: {activeLesson.lesson.video_reference}
          </p>
        </div>
      )}

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-4 rounded-3xl border border-slate-200/80 bg-white/95 p-6 dark:border-white/10 dark:bg-slate-900/80">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">About This Course</h2>
          <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {course.description ||
              'Structured MHT-CET batch with chapter-wise video lectures, protected PDF notes, and exam-oriented practice.'}
          </p>
          <div className="grid grid-cols-3 gap-3 pt-2">
            <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-center dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-lg font-bold text-slate-900 dark:text-white">{totalVideos}</p>
              <p className="text-[11px] text-slate-500">Video Lectures</p>
            </div>
            <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-center dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-lg font-bold text-slate-900 dark:text-white">{relatedNotes.length}</p>
              <p className="text-[11px] text-slate-500">Protected PDFs</p>
            </div>
            <div className="rounded-2xl border border-slate-200/70 bg-slate-50/70 p-3.5 text-center dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-lg font-bold text-slate-900 dark:text-white">{modules.length}</p>
              <p className="text-[11px] text-slate-500">Chapters / Modules</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTab('content')}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-white dark:text-slate-900"
          >
            Open Course Content Folders <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* CONTENT TAB (Hierarchical Folder Drill-Down) */}
      {tab === 'content' && (
        <div className="space-y-4">
          {/* Folder bar + Search */}
          <div className="rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-xs dark:border-white/10 dark:bg-slate-900/80">
            <div className="flex items-center gap-2.5">
              {folder.kind !== 'root' && !isSearching && (
                <button
                  type="button"
                  onClick={goBackFolder}
                  aria-label="Back to parent folder"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <h2 className="truncate text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                {isSearching ? 'Search Results' : folderTitle}
              </h2>
            </div>

            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search content in this course..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-slate-950 dark:text-white"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {isSearching ? (
            <div className="space-y-2.5">
              {searchMatches.lessons.length === 0 && searchMatches.notes.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-white/10">
                  No matching videos or PDFs found.
                </div>
              ) : (
                <>
                  {searchMatches.lessons.map(({ moduleTitle, lesson }) => (
                    <button
                      key={lesson.id}
                      type="button"
                      onClick={() => openLesson(lesson.id)}
                      className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/80"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <PlayCircle className="h-5 w-5 shrink-0 text-sky-500" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{lesson.title}</p>
                          <p className="truncate text-xs text-slate-500">{moduleTitle}</p>
                        </div>
                      </div>
                      <span className="shrink-0 text-xs text-slate-500">
                        {lesson.is_free_preview ? 'Free' : `${Math.round(lesson.duration_seconds / 60)} min`}
                      </span>
                    </button>
                  ))}
                  {searchMatches.notes.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 dark:border-white/10 dark:bg-slate-900/80"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 flex-col items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400">
                          <FileText className="h-4 w-4" />
                          <span className="text-[8px] font-extrabold">PDF</span>
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                          <p className="truncate text-xs text-slate-500">
                            {n.subjects?.name || 'MHT-CET'} · {n.chapters?.name || 'Notes'} · {n.page_count}p
                          </p>
                        </div>
                      </div>
                      {n.is_free || isCourseOwned ? (
                        <button
                          type="button"
                          onClick={() => openFreeNote(n.id)}
                          className="shrink-0 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          Open PDF
                        </button>
                      ) : getNotePurchaseId(n) ? (
                        <button
                          type="button"
                          onClick={() => router.push(`/viewer/${getNotePurchaseId(n)}`)}
                          className="shrink-0 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white"
                        >
                          View PDF
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            profile
                              ? n.products
                                ? setCheckoutTarget({
                                    productId: n.products.id,
                                    title: n.title,
                                    priceInr: n.products.price_inr,
                                  })
                                : router.push('/notes')
                              : router.push('/login')
                          }
                          className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700"
                        >
                          ₹{n.products?.price_inr ?? 0}
                        </button>
                      )}
                    </div>
                  ))}
                </>
              )}
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={JSON.stringify(folder)}
                initial={reduce ? false : { opacity: 0, x: navDir * 16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduce ? undefined : { opacity: 0, x: navDir * -16 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="space-y-2.5"
              >
                {/* ROOT: Video Module Folders + Subject PDF Note Folders */}
                {folder.kind === 'root' && (
                  <>
                    {modules.map((mod) => (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => {
                          setNavDir(1);
                          setFolder({ kind: 'module', moduleId: mod.id });
                        }}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/80"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 ring-1 ring-amber-200/70 dark:bg-amber-500/15 dark:ring-amber-500/25">
                            <Folder className="h-6 w-6 fill-amber-400/80 text-amber-500 dark:fill-amber-400/70 dark:text-amber-300" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-300">
                              {mod.title}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {mod.lessons?.length ?? 0} video{(mod.lessons?.length ?? 0) === 1 ? '' : 's'}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-sky-500" />
                      </button>
                    ))}

                    {noteSubjects.map((subj) => (
                      <button
                        key={subj.name}
                        type="button"
                        onClick={() => {
                          setNavDir(1);
                          setFolder({ kind: 'notes_subject', subject: subj.name });
                        }}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/80"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 ring-1 ring-amber-200/70 dark:bg-amber-500/15 dark:ring-amber-500/25">
                            <Folder className="h-6 w-6 fill-amber-400/80 text-amber-500 dark:fill-amber-400/70 dark:text-amber-300" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-300">
                              PDF Notes · {subj.name}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {subj.files} file{subj.files === 1 ? '' : 's'}
                              {subj.chapterCount > 0
                                ? ` · ${subj.chapterCount} chapter${subj.chapterCount === 1 ? '' : 's'}`
                                : ''}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-sky-500" />
                      </button>
                    ))}

                    {modules.length === 0 && noteSubjects.length === 0 && (
                      <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-white/10">
                        Study materials are being added to this batch.
                      </div>
                    )}
                  </>
                )}

                {/* MODULE LESSONS */}
                {folder.kind === 'module' && activeModule && (
                  <>
                    {(activeModule.lessons ?? []).map((lesson) => (
                      <button
                        key={lesson.id}
                        type="button"
                        onClick={() => openLesson(lesson.id)}
                        className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/80"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300">
                            <PlayCircle className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {lesson.title}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {lesson.is_free_preview
                                ? 'Free Preview Lecture'
                                : `${Math.max(1, Math.round(lesson.duration_seconds / 60))} min video`}
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:bg-white/10 dark:text-slate-300">
                          Play
                        </span>
                      </button>
                    ))}
                  </>
                )}

                {/* SUBJECT -> CHAPTER FOLDERS + DIRECT SUBJECT PDFs (matching video layout) */}
                {folder.kind === 'notes_subject' && (
                  <>
                    {activeNoteChapters.map((ch) => (
                      <button
                        key={ch.name}
                        type="button"
                        onClick={() => {
                          setNavDir(1);
                          setFolder({ kind: 'notes_chapter', subject: folder.subject, chapter: ch.name });
                        }}
                        className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/80"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 ring-1 ring-amber-200/70 dark:bg-amber-500/15 dark:ring-amber-500/25">
                            <Folder className="h-6 w-6 fill-amber-400/80 text-amber-500 dark:fill-amber-400/70 dark:text-amber-300" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-300">
                              {ch.name}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500">
                              {ch.files} PDF file{ch.files === 1 ? '' : 's'}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-sky-500" />
                      </button>
                    ))}
                    {directSubjectPdfs.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 dark:border-white/10 dark:bg-slate-900/80"
                      >
                        <div className="flex min-w-0 items-center gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-400 dark:ring-rose-500/25">
                            <FileText className="h-5 w-5" />
                            <span className="mt-0.5 text-[8px] font-extrabold leading-none">PDF</span>
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                              <span>{n.page_count} pages</span>
                              <span>•</span>
                              <ShieldCheck className="h-3 w-3 text-emerald-500" />
                              <span>{n.access_mode === 'VIEW_ONLY' ? 'View-only' : 'Protected PDF'}</span>
                            </p>
                          </div>
                        </div>
                        {n.is_free || isCourseOwned ? (
                          <button
                            type="button"
                            onClick={() => openFreeNote(n.id)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                          >
                            <Eye className="h-3.5 w-3.5" /> Open
                          </button>
                        ) : getNotePurchaseId(n) ? (
                          <button
                            type="button"
                            onClick={() => router.push(`/viewer/${getNotePurchaseId(n)}`)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                          >
                            <Eye className="h-3.5 w-3.5" /> View PDF
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              profile
                                ? n.products
                                  ? setCheckoutTarget({
                                      productId: n.products.id,
                                      title: n.title,
                                      priceInr: n.products.price_inr,
                                    })
                                  : router.push('/notes')
                                : router.push('/login')
                            }
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
                          >
                            <Lock className="h-3.5 w-3.5" /> ₹{n.products?.price_inr ?? 0}
                          </button>
                        )}
                      </div>
                    ))}
                  </>
                )}

                {/* CHAPTER -> PDF FILES */}
                {folder.kind === 'notes_chapter' &&
                  activeChapterPdfs.map((n) => (
                    <div
                      key={n.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 dark:border-white/10 dark:bg-slate-900/80"
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <div className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-400 dark:ring-rose-500/25">
                          <FileText className="h-5 w-5" />
                          <span className="mt-0.5 text-[8px] font-extrabold leading-none">PDF</span>
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                            <span>{n.page_count} pages</span>
                            <span>•</span>
                            <ShieldCheck className="h-3 w-3 text-emerald-500" />
                            <span>{n.access_mode === 'VIEW_ONLY' ? 'View-only' : 'Protected PDF'}</span>
                          </p>
                        </div>
                      </div>

                      {n.is_free || isCourseOwned ? (
                        <button
                          type="button"
                          onClick={() => openFreeNote(n.id)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-500"
                        >
                          <Eye className="h-3.5 w-3.5" /> Open
                        </button>
                      ) : getNotePurchaseId(n) ? (
                        <button
                          type="button"
                          onClick={() => router.push(`/viewer/${getNotePurchaseId(n)}`)}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
                        >
                          <Eye className="h-3.5 w-3.5" /> View PDF
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            profile
                              ? n.products
                                ? setCheckoutTarget({
                                    productId: n.products.id,
                                    title: n.title,
                                    priceInr: n.products.price_inr,
                                  })
                                : router.push('/notes')
                              : router.push('/login')
                          }
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
                        >
                          <Lock className="h-3.5 w-3.5" /> ₹{n.products?.price_inr ?? 0}
                        </button>
                      )}
                    </div>
                  ))}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      )}

      {checkoutTarget && (
        <UpiPaymentModal
          productId={checkoutTarget.productId}
          title={checkoutTarget.title}
          priceInr={checkoutTarget.priceInr}
          onClose={() => setCheckoutTarget(null)}
        />
      )}
    </div>
  );
}
