'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  Bell,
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
  Share2,
  ShieldCheck,
  Trophy,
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
import { MediaThumbnail } from '@/components/MediaThumbnail';
import { BookmarkButton } from '@/components/BookmarkButton';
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
  subject_id?: string | null;
  subjects?: { id: string; name: string; code?: string | null } | null;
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

interface RelatedTestRow {
  id: string;
  title: string;
  exam_type: string;
  duration_minutes: number;
  total_marks: number;
  is_free: boolean;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  publish_at: string;
}

interface CourseDetail {
  id: string;
  title: string;
  subtitle?: string | null;
  description: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  academic_programmes?: { name: string; class_level?: string | null } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
  course_modules: ModuleRow[];
  related_notes?: RelatedNoteRow[];
  related_tests?: RelatedTestRow[];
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

type CourseTab = 'overview' | 'content' | 'notices';

type ContentLevel =
  | { kind: 'root' }
  | { kind: 'subject'; subject: string }
  | { kind: 'subject_videos'; subject: string }
  | { kind: 'subject_pdfs'; subject: string }
  | { kind: 'subject_chapter_pdfs'; subject: string; chapter: string }
  | { kind: 'module'; moduleId: string }
  | { kind: 'tests' };

const EASE = [0.22, 1, 0.36, 1] as const;

function normalizeSubjectLabel(raw?: string | null): string {
  const cleaned = (raw || 'General')
    .replace(/\s*\(Class\s*\d+\)\s*/gi, '')
    .replace(/\s*Class\s*\d+\s*/gi, '')
    .trim();
  return cleaned || 'General';
}

function FolderListRow({
  title,
  subtitle,
  onClick,
}: {
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.99 }}
      className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3.5 text-left shadow-2xs transition hover:border-sky-300 hover:bg-sky-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-sky-500/40"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 ring-1 ring-amber-200/60 dark:bg-amber-500/15 dark:ring-amber-500/25">
          <Folder className="h-6 w-6 fill-amber-400 text-amber-500 dark:fill-amber-400/80 dark:text-amber-300" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-bold tracking-tight text-slate-900 dark:text-white">
            {title}
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-sky-500" />
    </motion.button>
  );
}

export default function CourseDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const reduce = useReducedMotion();
  const { profile, ensureDeviceRegistered } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [notePurchaseMap, setNotePurchaseMap] = useState<Record<string, string>>({});
  const [bookmarkedLessonIds, setBookmarkedLessonIds] = useState<Set<string>>(() => new Set());
  const [isCourseOwned, setIsCourseOwned] = useState(false);
  const [tab, setTab] = useState<CourseTab>('overview');
  const [level, setLevel] = useState<ContentLevel>({ kind: 'root' });
  const [navDir, setNavDir] = useState<1 | -1>(1);
  const [search, setSearch] = useState('');
  const [expandedDesc, setExpandedDesc] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);
  const [activeLesson, setActiveLesson] = useState<ActiveLessonData | null>(null);
  const [enrollingFree, setEnrollingFree] = useState(false);
  const [requestedUnlockedToast, setRequestedUnlockedToast] = useState(false);
  const [justUnlockedBanner, setJustUnlockedBanner] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    productId: string;
    title: string;
    priceInr: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const requestedTab = qs.get('tab');
    if (requestedTab === 'content' || requestedTab === 'notices' || requestedTab === 'overview') {
      setTab(requestedTab);
    }
    if (qs.get('unlocked') === '1') {
      setRequestedUnlockedToast(true);
      setTab('content');
    }
  }, []);

  useEffect(() => {
    apiRequest<CourseDetail>(`/courses/${params.id}`)
      .then((res) => setCourse(res.data))
      .catch((err) => setError(err instanceof ApiClientError ? err.message : 'Unable to load course'));
  }, [params.id]);

  useEffect(() => {
    if (!profile) {
      setNotePurchaseMap({});
      setBookmarkedLessonIds(new Set());
      setIsCourseOwned(false);
      setAnnouncements([]);
      return;
    }
    cachedApiRequest<Array<{ bookmark_type: string; reference_id: string }>>('/notifications/bookmarks', {
      auth: true,
      ttlMs: 30_000,
    })
      .then((res) => {
        setBookmarkedLessonIds(
          new Set(
            (res.data ?? []).filter((b) => b.bookmark_type === 'LESSON').map((b) => b.reference_id)
          )
        );
      })
      .catch(() => setBookmarkedLessonIds(new Set()));
    const checkOwned = (entitlementRows: PurchaseEntitlementRow[]) => {
      const lookup = buildEntitlementLookup(entitlementRows);
      setNotePurchaseMap(lookup.notePurchaseByKey);
      const ownedViaEnt =
        lookup.ownedCourseKeys.has(params.id) ||
        Boolean(course?.products?.id && lookup.ownedCourseKeys.has(`prod:${course.products.id}`));
      if (ownedViaEnt) {
        setIsCourseOwned(true);
        if (requestedUnlockedToast) setJustUnlockedBanner(true);
        return;
      }
      if (course?.is_free) {
        apiRequest<{ enrollments: Array<{ course_id: string }> }>('/students/progress', { auth: true })
          .then((prog) => {
            const enrolledFree = (prog.data.enrollments ?? []).some((e) => e.course_id === params.id);
            setIsCourseOwned(enrolledFree);
          })
          .catch(() => setIsCourseOwned(false));
      } else {
        setIsCourseOwned(false);
      }
    };

    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', {
      auth: true,
      ttlMs: 5_000,
      forceRefresh: true,
      staleWhileRevalidate: false,
      onRevalidate: (fresh) => {
        checkOwned((fresh.data as PurchaseEntitlementRow[]) ?? []);
      },
    })
      .then((res) => {
        checkOwned(res.data ?? []);
      })
      .catch(() => {
        setNotePurchaseMap({});
        setIsCourseOwned(false);
      });

    cachedApiRequest<AnnouncementRow[]>('/notifications/announcements', { auth: true, ttlMs: 180_000 })
      .then((res) => setAnnouncements(res.data ?? []))
      .catch(() => setAnnouncements([]));
  }, [profile, params.id, course?.products?.id, course?.is_free, requestedUnlockedToast]);

  const getNotePurchaseId = (n: RelatedNoteRow) =>
    notePurchaseMap[n.id] || (n.product_id ? notePurchaseMap[`prod:${n.product_id}`] : undefined);

  const navigateLevel = (next: ContentLevel, dir: 1 | -1 = 1) => {
    setNavDir(dir);
    setLevel(next);
    setSearch('');
  };

  const handleBackFromContent = () => {
    if (level.kind === 'subject_chapter_pdfs') {
      navigateLevel({ kind: 'subject_pdfs', subject: level.subject }, -1);
    } else if (level.kind === 'subject_videos' || level.kind === 'subject_pdfs') {
      const bucket = subjectBuckets.find((b) => b.subject === level.subject);
      const hasBoth = Boolean(bucket && bucket.videoCount > 0 && bucket.notes.length > 0);
      navigateLevel(hasBoth ? { kind: 'subject', subject: level.subject } : { kind: 'root' }, -1);
    } else if (level.kind === 'subject' || level.kind === 'module' || level.kind === 'tests') {
      navigateLevel({ kind: 'root' }, -1);
    } else {
      router.push('/courses');
    }
  };

  const handleShare = async () => {
    if (typeof window === 'undefined' || !course) return;
    const shareUrl = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title: course.title, url: shareUrl });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareCopied(true);
      window.setTimeout(() => setShareCopied(false), 2000);
    } catch {
      // Ignore
    }
  };

  const handleFreeEnroll = async () => {
    if (!profile) {
      router.push('/login');
      return;
    }
    if (!course) return;
    setEnrollingFree(true);
    setError(null);
    try {
      await apiRequest(`/courses/${course.id}/enroll`, { method: 'POST', auth: true });
      setIsCourseOwned(true);
      setTab('content');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to enroll');
    } finally {
      setEnrollingFree(false);
    }
  };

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

  const openProtectedNote = async (noteId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    const targetNote = (course?.related_notes ?? []).find((n) => n.id === noteId);
    const fetchAndOpen = async () => {
      const blob = await fetchAuthenticatedBlob(`/notes/${noteId}/access`, {
        method: 'POST',
        includeDeviceToken: true,
      });
      openPdfBlobCrossPlatform(blob, targetNote?.title || 'ConceptCleared_Course_PDF');
    };

    try {
      if (!targetNote?.is_free && profile.role === 'STUDENT') {
        await ensureDeviceRegistered(false);
      }
      await fetchAndOpen();
    } catch (err) {
      // Auto-transfer device binding if this APK/browser had a missing or stale device token
      if (
        profile.role === 'STUDENT' &&
        err instanceof ApiClientError &&
        err.status === 403 &&
        /device/i.test(err.message)
      ) {
        try {
          await ensureDeviceRegistered(true);
          await fetchAndOpen();
          return;
        } catch (retryErr) {
          setError(retryErr instanceof ApiClientError ? retryErr.message : 'Unable to stream PDF');
          return;
        }
      }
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
  const relatedTests = course?.related_tests ?? [];

  const totalVideos = useMemo(
    () => modules.reduce((sum, m) => sum + (m.lessons?.length ?? 0), 0),
    [modules]
  );
  const totalStudyMaterials = totalVideos + relatedNotes.length + relatedTests.length;

  // Build unified Subject Folders combining Modules (Videos) + Related Notes (PDFs) just like Screenshot 3 & 4
  const subjectBuckets = useMemo(() => {
    const map = new Map<
      string,
      {
        subject: string;
        modules: ModuleRow[];
        videoCount: number;
        notes: RelatedNoteRow[];
      }
    >();

    const ensure = (subject: string) => {
      let bucket = map.get(subject);
      if (!bucket) {
        bucket = { subject, modules: [], videoCount: 0, notes: [] };
        map.set(subject, bucket);
      }
      return bucket;
    };

    for (const mod of modules) {
      const subjName = mod.subjects?.name ? normalizeSubjectLabel(mod.subjects.name) : null;
      if (subjName) {
        const b = ensure(subjName);
        b.modules.push(mod);
        b.videoCount += mod.lessons?.length ?? 0;
      }
    }

    for (const note of relatedNotes) {
      const subjName = getBaseSubjectName(note);
      const b = ensure(subjName);
      b.notes.push(note);
    }

    return Array.from(map.values()).sort((a, b) => a.subject.localeCompare(b.subject));
  }, [modules, relatedNotes]);

  const ungroupedModules = useMemo(
    () => modules.filter((m) => !m.subjects?.name),
    [modules]
  );

  const activeSubjectBucket = useMemo(() => {
    if (
      level.kind === 'subject' ||
      level.kind === 'subject_videos' ||
      level.kind === 'subject_pdfs' ||
      level.kind === 'subject_chapter_pdfs'
    ) {
      return subjectBuckets.find((b) => b.subject === level.subject) ?? null;
    }
    return null;
  }, [level, subjectBuckets]);

  const activeSubjectChapters = useMemo(() => {
    if (!activeSubjectBucket) return { chapters: [] as Array<{ name: string; count: number }>, directPdfs: [] as RelatedNoteRow[] };
    const chapterMap = new Map<string, number>();
    const directPdfs: RelatedNoteRow[] = [];
    for (const n of activeSubjectBucket.notes) {
      if (n.chapters?.name?.trim()) {
        const ch = getChapterFolderName(n);
        chapterMap.set(ch, (chapterMap.get(ch) ?? 0) + 1);
      } else {
        directPdfs.push(n);
      }
    }
    return {
      chapters: Array.from(chapterMap.entries())
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      directPdfs,
    };
  }, [activeSubjectBucket]);

  const searchQ = search.trim().toLowerCase();

  const searchResults = useMemo(() => {
    if (!searchQ) return null;
    const matchedLessons: Array<{ moduleTitle: string; lesson: LessonRow }> = [];
    for (const m of modules) {
      for (const l of m.lessons ?? []) {
        if (l.title.toLowerCase().includes(searchQ) || m.title.toLowerCase().includes(searchQ)) {
          matchedLessons.push({ moduleTitle: m.title, lesson: l });
        }
      }
    }
    const matchedNotes = relatedNotes.filter(
      (n) =>
        n.title.toLowerCase().includes(searchQ) ||
        (n.subjects?.name || '').toLowerCase().includes(searchQ) ||
        (n.chapters?.name || '').toLowerCase().includes(searchQ)
    );
    const matchedTests = relatedTests.filter((t) => t.title.toLowerCase().includes(searchQ));
    return { matchedLessons, matchedNotes, matchedTests };
  }, [searchQ, modules, relatedNotes, relatedTests]);

  if (!course) {
    return (
      <div className="mx-auto max-w-3xl space-y-3">
        <div className="h-12 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="h-56 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    );
  }

  const isDrilledIn = tab === 'content' && level.kind !== 'root';
  const drilledTitle =
    level.kind === 'subject'
      ? `${level.subject.toUpperCase()} COURSE`
      : level.kind === 'subject_videos'
        ? `VIDEO LECTURES (${level.subject.toUpperCase()})`
        : level.kind === 'subject_pdfs'
          ? `PDF NOTES (${level.subject.toUpperCase()})`
          : level.kind === 'subject_chapter_pdfs'
            ? level.chapter
            : level.kind === 'module'
              ? modules.find((m) => m.id === level.moduleId)?.title || 'Module'
              : level.kind === 'tests'
                ? 'CBT MOCK TESTS'
                : course.title;

  const renderNoteAction = (n: RelatedNoteRow) => {
    const purchaseId = getNotePurchaseId(n);
    if (n.is_free || isCourseOwned) {
      return (
        <button
          type="button"
          onClick={() => void openProtectedNote(n.id)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 hover:bg-sky-500"
        >
          <Eye className="h-3.5 w-3.5" /> Open
        </button>
      );
    }
    if (purchaseId) {
      return (
        <button
          type="button"
          onClick={() => router.push(`/viewer/${purchaseId}`)}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 hover:bg-emerald-500"
        >
          <Eye className="h-3.5 w-3.5" /> View PDF
        </button>
      );
    }
    if (course.is_free) {
      return (
        <button
          type="button"
          onClick={() => void handleFreeEnroll()}
          className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
        >
          Enroll Free
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() =>
          profile
            ? course.products
              ? setCheckoutTarget({
                  productId: course.products.id,
                  title: course.title,
                  priceInr: course.products.price_inr,
                })
              : setError('Pricing not configured yet for this course.')
            : router.push('/login')
        }
        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
      >
        <Lock className="h-3.5 w-3.5" /> Unlock Course
      </button>
    );
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4 pb-24 md:pb-10">
      {/* Native Android Top App Bar (Blue bar when drilled into Subject Folder like Screenshot 4, clean white bar otherwise like Screenshot 2 & 3) */}
      <div
        className={`-mx-3 -mt-3.5 flex items-center justify-between gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] shadow-2xs sm:mx-0 sm:mt-0 sm:rounded-2xl sm:px-4 sm:py-3 ${
          isDrilledIn
            ? 'bg-sky-500 text-white'
            : 'border-b border-slate-200/80 bg-white text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white sm:border'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={isDrilledIn ? handleBackFromContent : () => router.back()}
            aria-label="Go back"
            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:scale-95 ${
              isDrilledIn
                ? 'text-white hover:bg-white/15'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="truncate text-sm font-bold tracking-tight sm:text-base">
            {isDrilledIn ? drilledTitle : course.title}
          </h1>
        </div>

        {!isDrilledIn && (
          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Share course"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Share2 className="h-4 w-4" />
            {shareCopied && <span className="text-[11px] text-emerald-600">Copied</span>}
          </button>
        )}
      </div>

      {/* Horizontal Pill Tab Bar matching Screenshots 2 & 3 (hidden when drilled into a sub-folder like Screenshot 4) */}
      {!isDrilledIn && (
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'content', label: `Content (${totalStudyMaterials})` },
              { id: 'notices', label: 'Notice Board' },
            ] as const
          ).map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  if (t.id === 'content') setLevel({ kind: 'root' });
                }}
                className={`shrink-0 rounded-full px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
      )}

      {justUnlockedBanner && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 text-emerald-900 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-100">
          <div className="flex min-w-0 items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold sm:text-sm">
                Payment Confirmed! This course and all its study PDFs are unlocked.
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Tap any folder or PDF below to start studying immediately.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setJustUnlockedBanner(false)}
            aria-label="Dismiss unlocked notification"
            className="shrink-0 rounded-lg p-1 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* =====================================================================
          TAB 1: OVERVIEW (Exact Screenshot 2 Anatomy — Clean & Simple)
         ===================================================================== */}
      {tab === 'overview' && (
        <div className="space-y-5">
          <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <div>
              <h2 className="text-xl font-extrabold leading-snug tracking-tight text-slate-900 dark:text-white sm:text-2xl">
                {course.title}
              </h2>
              <p className="mt-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
                {course.academic_programmes?.name || 'MHT-CET'} • ALL SUBJECTS
              </p>
            </div>

            {/* 3 Content-Type Badges (TEST | PDFS | VIDEOS — matching Screenshot 2) */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setTab('content');
                  setLevel(relatedTests.length > 0 ? { kind: 'tests' } : { kind: 'root' });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-1.5 text-xs font-bold text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-300"
              >
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                {relatedTests.length} TESTS
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('content');
                  if (subjectBuckets.length === 1 && subjectBuckets[0].notes.length > 0) {
                    setLevel({ kind: 'subject_pdfs', subject: subjectBuckets[0].subject });
                  } else {
                    setLevel({ kind: 'root' });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200/80 bg-rose-50/70 px-3 py-1.5 text-xs font-bold text-rose-800 dark:border-rose-800/50 dark:bg-rose-950/40 dark:text-rose-300"
              >
                <FileText className="h-3.5 w-3.5 text-rose-500" />
                {relatedNotes.length} PDFS
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('content');
                  setLevel({ kind: 'root' });
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-1.5 text-xs font-bold text-sky-800 dark:border-sky-800/50 dark:bg-sky-950/40 dark:text-sky-300"
              >
                <Video className="h-3.5 w-3.5 text-sky-500" />
                {totalVideos} VIDEOS
              </button>
            </div>

            {/* Course Cover Thumbnail (Admin-uploaded 16:9 image OR branded ConceptCleared fallback) */}
            {course.thumbnail_url ? (
              <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-slate-950 shadow-md dark:border-slate-800">
                <div className="aspect-video w-full overflow-hidden">
                  <MediaThumbnail
                    src={course.thumbnail_url}
                    alt={course.title}
                    className="h-full w-full object-cover"
                    fallback={
                      <div className="flex h-full w-full flex-col justify-between bg-gradient-to-br from-slate-950 via-sky-950 to-blue-900 p-5 text-white sm:p-7">
                        <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                          <GraduationCap className="h-3.5 w-3.5" />
                          ConceptCleared Batch
                        </span>
                        <h3 className="text-lg font-extrabold tracking-tight sm:text-2xl">{course.title}</h3>
                      </div>
                    }
                  />
                </div>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 bg-gradient-to-t from-slate-950/90 via-slate-950/40 to-transparent px-4 pb-3 pt-10 text-white">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-300 backdrop-blur-sm">
                    <GraduationCap className="h-3 w-3" />
                    ConceptCleared
                  </span>
                  <span className="rounded-full bg-white/20 px-3 py-0.5 text-xs font-bold backdrop-blur-sm">
                    {course.is_free ? 'FREE ACCESS' : `₹${course.products?.price_inr ?? 0}`}
                  </span>
                </div>
              </div>
            ) : (
              <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-slate-950 via-sky-950 to-blue-900 p-5 text-white shadow-md sm:p-7">
                <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-sky-400/20 blur-3xl" />
                <div className="relative flex flex-wrap items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                    <GraduationCap className="h-3.5 w-3.5" />
                    ConceptCleared Batch
                  </span>
                  <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">
                    {course.is_free ? 'FREE ACCESS' : `₹${course.products?.price_inr ?? 0}`}
                  </span>
                </div>
                <h3 className="relative mt-4 text-lg font-extrabold tracking-tight sm:text-2xl">
                  {course.title}
                </h3>
                {course.subtitle && (
                  <p className="relative mt-1 text-xs text-sky-100/90 sm:text-sm">{course.subtitle}</p>
                )}
                <div className="relative mt-4 flex flex-wrap gap-2">
                  {(subjectBuckets.length > 0
                    ? subjectBuckets.map((b) => b.subject)
                    : ['Physics', 'Chemistry', 'Mathematics']
                  ).map((s) => (
                    <span
                      key={s}
                      className="rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white backdrop-blur-sm"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* About This Course */}
            <div className="space-y-1.5 pt-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">About This Course</h3>
              <p
                className={`text-sm leading-relaxed text-slate-600 dark:text-slate-300 ${
                  expandedDesc ? '' : 'line-clamp-3'
                }`}
              >
                {course.description ||
                  course.subtitle ||
                  'Complete HSC-aligned MHT-CET preparation featuring structured subject folders, recorded video lectures, watermarked chapter PDFs, and timed CBT mock tests with instant activation.'}
              </p>
              {(course.description?.length ?? 0) > 120 && (
                <button
                  type="button"
                  onClick={() => setExpandedDesc((e) => !e)}
                  className="text-xs font-semibold text-sky-600 hover:underline dark:text-sky-400"
                >
                  {expandedDesc ? 'Show Less' : 'Read More'}
                </button>
              )}
            </div>

            {/* Desktop Inline Action CTA */}
            <div className="hidden flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800 md:flex">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
                <span>Instant UPI activation • Zero approval wait</span>
              </div>
              {isCourseOwned ? (
                <button
                  type="button"
                  onClick={() => setTab('content')}
                  className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
                >
                  <PlayCircle className="h-4 w-4" />
                  Start Learning (Open Content)
                </button>
              ) : course.is_free ? (
                <button
                  type="button"
                  disabled={enrollingFree}
                  onClick={() => void handleFreeEnroll()}
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-500 disabled:opacity-60"
                >
                  {enrollingFree ? 'Enrolling...' : 'Enroll Free & Open Content'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    profile
                      ? course.products
                        ? setCheckoutTarget({
                            productId: course.products.id,
                            title: course.title,
                            priceInr: course.products.price_inr,
                          })
                        : setError('Pricing not configured yet for this course.')
                      : router.push('/login')
                  }
                  className="inline-flex items-center gap-2 rounded-xl bg-sky-600 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-sky-500"
                >
                  Buy Course • ₹{course.products?.price_inr ?? 0} (Instant Unlock)
                </button>
              )}
            </div>
          </div>

          {/* Mobile Sticky Action Bar (Just above 3-tab bottom bar) */}
          <div className="fixed inset-x-0 bottom-[62px] z-30 border-t border-slate-200/90 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur-xl dark:border-slate-800 dark:bg-slate-950/95 md:hidden">
            <div className="mx-auto flex max-w-md items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-semibold uppercase text-slate-400">
                  {isCourseOwned ? 'Active Batch' : 'Instant Unlock'}
                </div>
                <div className="text-base font-extrabold tabular-nums text-slate-900 dark:text-white">
                  {isCourseOwned ? 'Enrolled ✓' : course.is_free ? 'Free' : `₹${course.products?.price_inr ?? 0}`}
                </div>
              </div>
              {isCourseOwned ? (
                <button
                  type="button"
                  onClick={() => setTab('content')}
                  className="flex-1 rounded-xl bg-emerald-600 py-2.5 text-center text-sm font-bold text-white shadow-sm active:scale-[0.98]"
                >
                  Open Content →
                </button>
              ) : course.is_free ? (
                <button
                  type="button"
                  disabled={enrollingFree}
                  onClick={() => void handleFreeEnroll()}
                  className="flex-1 rounded-xl bg-sky-600 py-2.5 text-center text-sm font-bold text-white shadow-sm active:scale-[0.98] disabled:opacity-60"
                >
                  {enrollingFree ? 'Unlocking...' : 'Start Free Course'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    profile
                      ? course.products
                        ? setCheckoutTarget({
                            productId: course.products.id,
                            title: course.title,
                            priceInr: course.products.price_inr,
                          })
                        : setError('Pricing not configured yet for this course.')
                      : router.push('/login')
                  }
                  className="flex-1 rounded-xl bg-sky-600 py-2.5 text-center text-sm font-bold text-white shadow-sm active:scale-[0.98]"
                >
                  Buy Now • Instant Access
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: CONTENT (Exact Screenshots 3 & 4 Subject Folder Drill-Down!)
         ===================================================================== */}
      {tab === 'content' && (
        <div className="space-y-4">
          {/* Active Video Player Panel */}
          {activeLesson && (
            <div className="space-y-3 rounded-2xl border border-sky-200 bg-white p-4 shadow-sm dark:border-sky-800/60 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    Now Playing
                  </span>
                  <h3 className="truncate text-sm font-bold text-slate-900 dark:text-white">
                    {activeLesson.lesson.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveLesson(null)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="relative overflow-hidden rounded-xl bg-slate-950">
                {activeLesson.lesson.video_provider === 'YOUTUBE_UNLISTED' ? (
                  <iframe
                    title={activeLesson.lesson.title}
                    src={(() => {
                      const raw = activeLesson.lesson.video_reference.trim();
                      if (!raw.startsWith('http')) {
                        return `https://www.youtube.com/embed/${encodeURIComponent(raw)}`;
                      }
                      try {
                        const u = new URL(raw);
                        let videoId = u.searchParams.get('v');
                        if (!videoId && u.hostname.includes('youtu.be')) {
                          videoId = u.pathname.replace(/^\/+/, '').split('/')[0];
                        } else if (!videoId && (u.pathname.includes('/shorts/') || u.pathname.includes('/embed/'))) {
                          videoId = u.pathname.split('/').filter(Boolean)[1] || null;
                        }
                        return videoId
                          ? `https://www.youtube.com/embed/${encodeURIComponent(videoId)}`
                          : raw;
                      } catch {
                        return raw;
                      }
                    })()}
                    className="aspect-video w-full"
                    allowFullScreen
                  />
                ) : activeLesson.lesson.video_provider === 'VIMEO' ? (
                  <iframe
                    title={activeLesson.lesson.title}
                    src={(() => {
                      const raw = activeLesson.lesson.video_reference.trim();
                      const idMatch = raw.match(/(\d{6,12})/);
                      return idMatch ? `https://player.vimeo.com/video/${idMatch[1]}` : raw;
                    })()}
                    className="aspect-video w-full"
                    allowFullScreen
                  />
                ) : (
                  <video
                    controls
                    controlsList="nodownload noplaybackrate"
                    disablePictureInPicture
                    onContextMenu={(e) => e.preventDefault()}
                    src={activeLesson.lesson.video_reference}
                    className="aspect-video w-full"
                  />
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500">
                  {activeLesson.progress?.is_completed ? 'Completed ✓' : 'Mark lesson complete to track progress'}
                </span>
                <div className="flex items-center gap-2">
                  <BookmarkButton
                    bookmarkType="LESSON"
                    referenceId={activeLesson.lesson.id}
                    initialBookmarked={bookmarkedLessonIds.has(activeLesson.lesson.id)}
                    onChange={(nextSaved) => {
                      setBookmarkedLessonIds((prev) => {
                        const next = new Set(prev);
                        if (nextSaved) next.add(activeLesson.lesson.id);
                        else next.delete(activeLesson.lesson.id);
                        return next;
                      });
                    }}
                    label="Save"
                  />
                  {!activeLesson.progress?.is_completed && (
                    <button
                      type="button"
                      onClick={() => void markComplete(activeLesson.lesson.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Complete
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Clean Search Bar matching Screenshot 3 & 4 */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search content"
              className="w-full rounded-2xl border border-slate-200/90 bg-white py-2.5 pl-10 pr-9 text-sm outline-none focus:border-sky-400 dark:border-slate-800 dark:bg-slate-900"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {searchResults ? (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-500">
                Found {searchResults.matchedLessons.length + searchResults.matchedNotes.length + searchResults.matchedTests.length}{' '}
                item(s)
              </p>
              {searchResults.matchedLessons.map(({ moduleTitle, lesson }) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => void openLesson(lesson.id)}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-left dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlayCircle className="h-5 w-5 shrink-0 text-sky-500" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{lesson.title}</p>
                      <p className="truncate text-xs text-slate-500">{moduleTitle}</p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
              {searchResults.matchedNotes.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                      <p className="truncate text-xs text-slate-500">{n.page_count} pages • Protected PDF</p>
                    </div>
                  </div>
                  {renderNoteAction(n)}
                </div>
              ))}
              {searchResults.matchedTests.map((t) => (
                <Link
                  key={t.id}
                  href="/tests"
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <Trophy className="h-5 w-5 shrink-0 text-amber-500" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{t.title}</p>
                      <p className="text-xs text-slate-500">
                        {t.duration_minutes} min • {t.total_marks} marks
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                </Link>
              ))}
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={JSON.stringify(level)}
                initial={reduce ? undefined : { opacity: 0, x: navDir * 20 }}
                animate={reduce ? undefined : { opacity: 1, x: 0 }}
                exit={reduce ? undefined : { opacity: 0, x: navDir * -20 }}
                transition={{ duration: 0.18, ease: EASE }}
                className="space-y-3"
              >
                {/* ROOT LEVEL (Screenshot 3: "N Study Materials" + Orange Subject Folders) */}
                {level.kind === 'root' && (
                  <>
                    <div className="flex items-center justify-between px-0.5">
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {totalStudyMaterials} Study Material{totalStudyMaterials === 1 ? '' : 's'}
                      </h2>
                      {!isCourseOwned && !course.is_free && (
                        <button
                          type="button"
                          onClick={() =>
                            profile
                              ? course.products &&
                                setCheckoutTarget({
                                  productId: course.products.id,
                                  title: course.title,
                                  priceInr: course.products.price_inr,
                                })
                              : router.push('/login')
                          }
                          className="rounded-full bg-sky-100 px-3 py-1 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300"
                        >
                          Unlock All • ₹{course.products?.price_inr ?? 0}
                        </button>
                      )}
                    </div>

                    {totalStudyMaterials === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                        <BookOpen className="mx-auto h-8 w-8 text-slate-300" />
                        <p className="mt-2 font-semibold text-slate-700 dark:text-slate-200">
                          Course content is being uploaded
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          Lectures, chapter PDFs, and tests added by Admin appear here automatically.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        {/* Subject Folders (Physics, Chemistry, Maths, Biology...) */}
                        {subjectBuckets.map((bucket) => {
                          const parts: string[] = [];
                          if (bucket.videoCount > 0) parts.push(`${bucket.videoCount} video(s)`);
                          if (bucket.notes.length > 0) parts.push(`${bucket.notes.length} PDF(s)`);
                          const targetLevel: ContentLevel =
                            bucket.videoCount > 0 && bucket.notes.length > 0
                              ? { kind: 'subject', subject: bucket.subject }
                              : bucket.notes.length > 0
                                ? { kind: 'subject_pdfs', subject: bucket.subject }
                                : { kind: 'subject_videos', subject: bucket.subject };
                          return (
                            <FolderListRow
                              key={bucket.subject}
                              title={`${bucket.subject.toUpperCase()} CET COURSE`}
                              subtitle={parts.join(', ') || 'Open folder'}
                              onClick={() => navigateLevel(targetLevel, 1)}
                            />
                          );
                        })}

                        {/* General Course Video Modules (not tagged to a specific subject) */}
                        {ungroupedModules.map((mod) => (
                          <FolderListRow
                            key={mod.id}
                            title={mod.title.toUpperCase()}
                            subtitle={`${mod.lessons?.length ?? 0} video(s)`}
                            onClick={() => navigateLevel({ kind: 'module', moduleId: mod.id }, 1)}
                          />
                        ))}

                        {/* Programme CBT Tests Folder */}
                        {relatedTests.length > 0 && (
                          <FolderListRow
                            title="MHT-CET CBT TEST SERIES"
                            subtitle={`${relatedTests.length} test(s)`}
                            onClick={() => navigateLevel({ kind: 'tests' }, 1)}
                          />
                        )}
                      </div>
                    )}
                  </>
                )}

                {/* SUBJECT DRILL-DOWN (Screenshot 4: VIDEO LECTURES + PDF NOTES sub-folders) */}
                {level.kind === 'subject' && activeSubjectBucket && (
                  <div className="space-y-2.5">
                    {activeSubjectBucket.videoCount > 0 && (
                      <FolderListRow
                        title={`VIDEO LECTURES (${activeSubjectBucket.subject.toUpperCase()})`}
                        subtitle={`${activeSubjectBucket.videoCount} video(s)`}
                        onClick={() =>
                          navigateLevel({ kind: 'subject_videos', subject: activeSubjectBucket.subject }, 1)
                        }
                      />
                    )}
                    {activeSubjectBucket.notes.length > 0 && (
                      <FolderListRow
                        title={`PDF NOTES & CHAPTER SHEETS (${activeSubjectBucket.subject.toUpperCase()})`}
                        subtitle={`${activeSubjectBucket.notes.length} file(s)`}
                        onClick={() =>
                          navigateLevel({ kind: 'subject_pdfs', subject: activeSubjectBucket.subject }, 1)
                        }
                      />
                    )}
                  </div>
                )}

                {/* SUBJECT VIDEO LECTURES LIST */}
                {level.kind === 'subject_videos' && activeSubjectBucket && (
                  <div className="space-y-3">
                    {activeSubjectBucket.modules.map((mod) => (
                      <div key={mod.id} className="space-y-2">
                        <h3 className="px-1 text-xs font-bold uppercase tracking-wider text-slate-400">
                          {mod.title}
                        </h3>
                        {(mod.lessons ?? []).map((lesson) => {
                          const canWatch = lesson.is_free_preview || course.is_free || isCourseOwned;
                          return (
                            <button
                              key={lesson.id}
                              type="button"
                              onClick={() =>
                                canWatch
                                  ? void openLesson(lesson.id)
                                  : profile
                                    ? course.products &&
                                      setCheckoutTarget({
                                        productId: course.products.id,
                                        title: course.title,
                                        priceInr: course.products.price_inr,
                                      })
                                    : router.push('/login')
                              }
                              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                {canWatch ? (
                                  <PlayCircle className="h-5 w-5 shrink-0 text-sky-500" />
                                ) : (
                                  <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                                )}
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                    {lesson.title}
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    {Math.max(1, Math.round((lesson.duration_seconds || 0) / 60))} min
                                    {lesson.is_free_preview ? ' • Free Preview' : ''}
                                  </p>
                                </div>
                              </div>
                              <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}

                {/* SUBJECT PDF NOTES (Chapter Folders + Direct PDFs) */}
                {level.kind === 'subject_pdfs' && activeSubjectBucket && (
                  <div className="space-y-2.5">
                    {activeSubjectChapters.chapters.map((ch) => (
                      <FolderListRow
                        key={ch.name}
                        title={ch.name}
                        subtitle={`${ch.count} file(s)`}
                        onClick={() =>
                          navigateLevel(
                            { kind: 'subject_chapter_pdfs', subject: activeSubjectBucket.subject, chapter: ch.name },
                            1
                          )
                        }
                      />
                    ))}
                    {activeSubjectChapters.directPdfs.map((n) => (
                      <div
                        key={n.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                            <FileText className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                            <p className="mt-0.5 text-xs text-slate-500">{n.page_count} pages • Protected PDF</p>
                          </div>
                        </div>
                        {renderNoteAction(n)}
                      </div>
                    ))}
                  </div>
                )}

                {/* CHAPTER PDF LIST */}
                {level.kind === 'subject_chapter_pdfs' && activeSubjectBucket && (
                  <div className="space-y-2.5">
                    {activeSubjectBucket.notes
                      .filter((n) => getChapterFolderName(n) === level.chapter)
                      .map((n) => (
                        <div
                          key={n.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                              <FileText className="h-5 w-5" />
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                              <p className="mt-0.5 text-xs text-slate-500">{n.page_count} pages • Protected PDF</p>
                            </div>
                          </div>
                          {renderNoteAction(n)}
                        </div>
                      ))}
                  </div>
                )}

                {/* GENERAL MODULE LECTURES LIST */}
                {level.kind === 'module' && (
                  <div className="space-y-2.5">
                    {(modules.find((m) => m.id === level.moduleId)?.lessons ?? []).map((lesson) => {
                      const canWatch = lesson.is_free_preview || course.is_free || isCourseOwned;
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() =>
                            canWatch
                              ? void openLesson(lesson.id)
                              : profile
                                ? course.products &&
                                  setCheckoutTarget({
                                    productId: course.products.id,
                                    title: course.title,
                                    priceInr: course.products.price_inr,
                                  })
                                : router.push('/login')
                          }
                          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 text-left transition hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            {canWatch ? (
                              <PlayCircle className="h-5 w-5 shrink-0 text-sky-500" />
                            ) : (
                              <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {lesson.title}
                              </p>
                              <p className="text-xs text-slate-500">
                                {Math.max(1, Math.round((lesson.duration_seconds || 0) / 60))} min
                                {lesson.is_free_preview ? ' • Free Preview' : ''}
                              </p>
                            </div>
                          </div>
                          <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* CBT TESTS LIST */}
                {level.kind === 'tests' && (
                  <div className="space-y-2.5">
                    {relatedTests.map((t) => (
                      <Link
                        key={t.id}
                        href="/tests"
                        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 transition hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300">
                            <Trophy className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{t.title}</p>
                            <p className="text-xs text-slate-500">
                              {t.duration_minutes} min • {t.total_marks} marks • {t.is_free ? 'Free' : 'CBT Series'}
                            </p>
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                      </Link>
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      )}

      {/* =====================================================================
          TAB 3: NOTICE BOARD (Real Announcements)
         ===================================================================== */}
      {tab === 'notices' && (
        <div className="space-y-3">
          {announcements.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
              <Bell className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2 font-semibold text-slate-700 dark:text-slate-200">No batch notices yet</p>
              <p className="mt-1 text-xs text-slate-500">
                Important MHT-CET schedule updates and batch announcements will appear here.
              </p>
            </div>
          ) : (
            announcements.map((a) => (
              <div
                key={a.id}
                className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{a.title}</h3>
                  <span className="text-[11px] text-slate-400">
                    {new Date(a.publish_at).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{a.body}</p>
              </div>
            ))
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
