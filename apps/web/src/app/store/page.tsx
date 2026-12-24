'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Eye,
  FileText,
  FolderOpen,
  GraduationCap,
  Lock,
  Play,
  Search,
  Trophy,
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
import { MediaThumbnail } from '@/components/MediaThumbnail';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';
import {
  buildEntitlementLookup,
  isEntitlementActive,
  type FolderNoteInput,
  type PurchaseEntitlementRow,
} from '@/lib/folder-tree';

type StoreTab = 'courses' | 'notes' | 'tests';

interface StoreCourse {
  id: string;
  title: string;
  subtitle: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  academic_programmes?: { name: string; class_level?: string | null } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

interface StoreNote extends FolderNoteInput {
  summary?: string | null;
}

interface StoreTestRow {
  id: string;
  title: string;
  exam_type: string;
  duration_minutes: number;
  total_marks: number;
  is_free: boolean;
}

interface StoreTestSeries {
  id: string;
  title: string;
  description: string | null;
  is_free: boolean;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
  tests: StoreTestRow[];
}

export default function StorePage() {
  const router = useRouter();
  const { profile, ensureDeviceRegistered } = useAuth();
  const [tab, setTab] = useState<StoreTab>('courses');
  const [search, setSearch] = useState('');
  const [courses, setCourses] = useState<StoreCourse[]>([]);
  const [notes, setNotes] = useState<StoreNote[]>([]);
  const [testSeries, setTestSeries] = useState<StoreTestSeries[]>([]);
  const [entitlements, setEntitlements] = useState<PurchaseEntitlementRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [startingTestId, setStartingTestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unlockedBanner, setUnlockedBanner] = useState<{
    tab: StoreTab;
    id: string;
  } | null>(null);
  const [checkoutTarget, setCheckoutTarget] = useState<{
    productId: string;
    title: string;
    priceInr: number;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    const requested = qs.get('tab');
    const resolvedTab: StoreTab =
      requested === 'courses' || requested === 'notes' || requested === 'tests' ? requested : 'courses';
    if (requested === 'courses' || requested === 'notes' || requested === 'tests') {
      setTab(resolvedTab);
    }
    const unlockedParam = qs.get('unlocked');
    if (unlockedParam) {
      setUnlockedBanner({ tab: resolvedTab, id: unlockedParam });
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.allSettled([
      cachedApiRequest<StoreCourse[]>('/courses?limit=50', {
        ttlMs: 15_000,
        onRevalidate: (fresh) => {
          if (active) setCourses((fresh.data as StoreCourse[]) ?? []);
        },
      }),
      cachedApiRequest<StoreNote[]>('/notes?limit=200', {
        ttlMs: 15_000,
        forceRefresh: true,
        staleWhileRevalidate: false,
        onRevalidate: (fresh) => {
          if (active) setNotes((fresh.data as StoreNote[]) ?? []);
        },
      }),
      cachedApiRequest<StoreTestSeries[]>('/test-series', {
        ttlMs: 30_000,
        onRevalidate: (fresh) => {
          if (active) setTestSeries((fresh.data as StoreTestSeries[]) ?? []);
        },
      }),
    ]).then(([cRes, nRes, tRes]) => {
      if (!active) return;
      if (cRes.status === 'fulfilled') setCourses(cRes.value.data ?? []);
      if (nRes.status === 'fulfilled') setNotes(nRes.value.data ?? []);
      if (tRes.status === 'fulfilled') setTestSeries(tRes.value.data ?? []);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!profile) {
      setEntitlements([]);
      return;
    }
    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', {
      auth: true,
      ttlMs: 5_000,
      forceRefresh: true,
      staleWhileRevalidate: false,
      onRevalidate: (fresh) => setEntitlements((fresh.data as PurchaseEntitlementRow[]) ?? []),
    })
      .then((res) => setEntitlements(res.data ?? []))
      .catch(() => setEntitlements([]));
  }, [profile]);

  const entitlementLookup = useMemo(() => buildEntitlementLookup(entitlements), [entitlements]);

  const ownedSeriesKeys = useMemo(() => {
    const owned = new Set<string>();
    for (const ent of entitlements) {
      if (!isEntitlementActive(ent)) continue;
      const pType = ent.products?.product_type || ent.product_type;
      if (pType === 'TEST_SERIES' || pType === 'BUNDLE') {
        if (ent.reference_id) owned.add(ent.reference_id);
        if (ent.products?.reference_id) owned.add(ent.products.reference_id);
        if (ent.product_id) owned.add(`prod:${ent.product_id}`);
        if (ent.products?.id) owned.add(`prod:${ent.products.id}`);
      }
    }
    return owned;
  }, [entitlements]);

  const q = search.trim().toLowerCase();

  const filteredCourses = useMemo(() => {
    if (!q) return courses;
    return courses.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.subtitle || '').toLowerCase().includes(q) ||
        (c.academic_programmes?.name || '').toLowerCase().includes(q)
    );
  }, [courses, q]);

  const filteredNotes = useMemo(() => {
    if (!q) return notes;
    return notes.filter(
      (n) =>
        n.title.toLowerCase().includes(q) ||
        (n.subjects?.name || '').toLowerCase().includes(q) ||
        (n.chapters?.name || '').toLowerCase().includes(q)
    );
  }, [notes, q]);

  const filteredSeries = useMemo(() => {
    if (!q) return testSeries;
    return testSeries.filter(
      (ts) =>
        ts.title.toLowerCase().includes(q) ||
        (ts.description || '').toLowerCase().includes(q) ||
        (ts.tests ?? []).some((t) => t.title.toLowerCase().includes(q))
    );
  }, [testSeries, q]);

  const isCourseOwned = (c: StoreCourse) =>
    profile?.role === 'ADMIN' ||
    entitlementLookup.ownedCourseKeys.has(c.id) ||
    Boolean(c.products?.id && entitlementLookup.ownedCourseKeys.has(`prod:${c.products.id}`));

  const getNotePurchaseId = (n: StoreNote) =>
    entitlementLookup.notePurchaseByKey[n.id] ||
    (n.product_id ? entitlementLookup.notePurchaseByKey[`prod:${n.product_id}`] : undefined);

  const isSeriesUnlocked = (ts: StoreTestSeries) =>
    ts.is_free ||
    profile?.role === 'ADMIN' ||
    ownedSeriesKeys.has(ts.id) ||
    Boolean(ts.products?.id && ownedSeriesKeys.has(`prod:${ts.products.id}`));

  const openFreeNote = async (note: StoreNote) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    const fetchAndOpen = async () => {
      const blob = await fetchAuthenticatedBlob(`/notes/${note.id}/access`, {
        method: 'POST',
        includeDeviceToken: true,
      });
      openPdfBlobCrossPlatform(blob, note.title || 'ConceptCleared_Notes');
    };

    try {
      if (!note.is_free && profile.role === 'STUDENT') {
        await ensureDeviceRegistered(false);
      }
      await fetchAndOpen();
    } catch (err) {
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
          setError(retryErr instanceof ApiClientError ? retryErr.message : 'Unable to open PDF');
          return;
        }
      }
      setError(err instanceof ApiClientError ? err.message : 'Unable to open PDF');
    }
  };

  const handleStartExam = async (testId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setStartingTestId(testId);
    setError(null);
    try {
      const res = await apiRequest<{ attempt: { id: string }; questions: unknown[] }>(`/exams/${testId}/start`, {
        method: 'POST',
        auth: true,
      });
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(`exam_attempt_${res.data.attempt.id}`, JSON.stringify(res.data));
      }
      router.push(`/exams/${res.data.attempt.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start CBT test');
    } finally {
      setStartingTestId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:space-y-5">
      {unlockedBanner && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 p-3.5 text-emerald-900 shadow-xs dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-100">
          <div className="flex min-w-0 items-center gap-2.5">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <p className="text-xs font-extrabold sm:text-sm">
                Payment Confirmed! Your{' '}
                {unlockedBanner.tab === 'courses'
                  ? 'Course & Course PDFs are'
                  : unlockedBanner.tab === 'notes'
                    ? 'Study PDF is'
                    : 'CBT Test Series is'}{' '}
                now unlocked.
              </p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Tap below to start studying immediately.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {unlockedBanner.tab === 'courses' && unlockedBanner.id !== '1' && (
              <Link
                href={`/courses/${unlockedBanner.id}?tab=content`}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                Open Course Content
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            )}
            {unlockedBanner.tab === 'notes' && unlockedBanner.id !== '1' && (
              <Link
                href={`/viewer/${unlockedBanner.id}`}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs transition hover:bg-emerald-700"
              >
                Open Unlocked PDF
                <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            )}
            <button
              type="button"
              onClick={() => setUnlockedBanner(null)}
              aria-label="Dismiss unlocked banner"
              className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-100 dark:text-emerald-300 dark:hover:bg-emerald-900/60"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Compact Store Header + Search */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
              Store
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">
              Batches, protected chapter PDFs &amp; CBT mock tests
            </p>
          </div>
          {tab === 'notes' && (
            <Link
              href="/notes"
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-baby-200 bg-baby-50 px-3 py-1.5 text-xs font-semibold text-baby-700 transition active:scale-95 hover:bg-baby-100 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              Folders
            </Link>
          )}
        </div>

        {/* Unified Search Bar */}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              tab === 'courses'
                ? 'Search MHT-CET batches...'
                : tab === 'notes'
                  ? 'Search chapter PDFs, subjects, formula sheets...'
                  : 'Search CBT mock test series...'
            }
            className="w-full rounded-xl border border-slate-200/90 bg-white py-2.5 pl-10 pr-9 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] outline-none focus:border-baby-500 dark:border-slate-800 dark:bg-slate-900"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Material-3 Style Clean Underline Tab Bar */}
        <div
          role="tablist"
          aria-label="Store categories"
          className="grid grid-cols-3 border-b border-slate-200 dark:border-slate-800"
        >
          {(
            [
              { id: 'courses', label: 'Courses', count: courses.length, icon: GraduationCap },
              { id: 'notes', label: 'Study PDFs', count: notes.length, icon: BookOpen },
              { id: 'tests', label: 'CBT Tests', count: testSeries.length, icon: Trophy },
            ] as const
          ).map((seg) => {
            const Icon = seg.icon;
            const active = tab === seg.id;
            return (
              <button
                key={seg.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setTab(seg.id)}
                className={`relative flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition sm:text-[13px] ${
                  active
                    ? 'text-baby-600 dark:text-baby-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
                <span className="truncate">{seg.label}</span>
                <span
                  className={`hidden rounded-md px-1.5 py-0.5 text-[10px] font-bold tabular-nums sm:inline-block ${
                    active
                      ? 'bg-baby-50 text-baby-700 dark:bg-baby-500/15 dark:text-baby-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {seg.count}
                </span>
                {active && (
                  <span className="absolute inset-x-3 bottom-0 h-[2.5px] rounded-t-full bg-baby-600 dark:bg-baby-400" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* =====================================================================
          STORE TAB 1: COURSES
         ===================================================================== */}
      {tab === 'courses' && (
        <div className="space-y-3">
          {loading ? (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-64 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
                />
              ))}
            </div>
          ) : filteredCourses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              No matching courses found.
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {filteredCourses.map((course) => {
                const owned = isCourseOwned(course);
                return (
                  <Link
                    key={course.id}
                    href={`/courses/${course.id}`}
                    className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.99] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                      <MediaThumbnail
                        src={course.thumbnail_url}
                        alt={course.title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 p-4 text-center text-white">
                            <GraduationCap className="h-8 w-8 text-baby-400" />
                            <span className="mt-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-300">
                              {course.academic_programmes?.class_level || 'MHT-CET BATCH'}
                            </span>
                          </div>
                        }
                      />
                      <span
                        className={`absolute left-2.5 top-2.5 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                          owned
                            ? 'bg-emerald-600 text-white'
                            : course.is_free
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-950/75 text-white backdrop-blur-sm'
                        }`}
                      >
                        {owned ? 'Enrolled' : course.is_free ? 'Free' : 'MHT-CET'}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-baby-600 dark:text-baby-400">
                          {course.academic_programmes?.name || 'MHT-CET Batch'}
                        </span>
                        <h2 className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-slate-900 dark:text-white">
                          {course.title}
                        </h2>
                        {course.subtitle && (
                          <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                            {course.subtitle}
                          </p>
                        )}
                      </div>
                      <div className="mt-3.5 flex items-center justify-between border-t border-slate-100 pt-3 dark:border-slate-800">
                        <span className="text-[15px] font-extrabold tabular-nums text-slate-900 dark:text-white">
                          {owned ? (
                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              Unlocked
                            </span>
                          ) : course.is_free ? (
                            <span className="text-emerald-600 dark:text-emerald-400">Free</span>
                          ) : (
                            `₹${course.products?.price_inr ?? 0}`
                          )}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg bg-baby-600 px-3.5 py-1.5 text-xs font-bold text-white transition group-hover:bg-baby-700">
                          {owned ? 'Study' : 'Explore'}
                          <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          STORE TAB 2: STUDY NOTES & PROTECTED PDFS
         ===================================================================== */}
      {tab === 'notes' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-xl border border-baby-200/80 bg-baby-50/70 px-3.5 py-2.5 text-xs dark:border-baby-500/30 dark:bg-baby-500/10">
            <span className="font-semibold text-baby-900 dark:text-baby-200">
              Browse chapter-wise folders (Subject &rarr; Class &rarr; Chapter)
            </span>
            <Link
              href="/notes"
              className="inline-flex shrink-0 items-center gap-0.5 font-bold text-baby-700 hover:underline dark:text-baby-300"
            >
              Open Folders <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[74px] animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
              ))}
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              No study notes found.
            </div>
          ) : (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {filteredNotes.map((note) => {
                const purchaseId = getNotePurchaseId(note);
                return (
                  <div
                    key={note.id}
                    className="flex min-w-0 items-center justify-between gap-3 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <div className="h-12 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-100 dark:border-slate-800">
                        <MediaThumbnail
                          src={note.thumbnail_url}
                          alt={note.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full flex-col items-center justify-center bg-baby-50 text-baby-700 dark:bg-baby-500/15 dark:text-baby-300">
                              <FileText className="h-5 w-5" />
                              <span className="mt-0.5 text-[8px] font-bold uppercase leading-none">PDF</span>
                            </div>
                          }
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900 dark:text-white">{note.title}</p>
                        <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {note.subjects?.name || 'MHT-CET'}
                          {note.chapters?.name ? ` • ${note.chapters.name}` : ''} • {note.page_count}p
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      {note.is_free ? (
                        <button
                          type="button"
                          onClick={() => void openFreeNote(note)}
                          className="inline-flex items-center gap-1 rounded-lg bg-baby-600 px-3 py-1.5 text-xs font-bold text-white active:scale-95 hover:bg-baby-700"
                        >
                          <Eye className="h-3.5 w-3.5" /> Open
                        </button>
                      ) : purchaseId ? (
                        <button
                          type="button"
                          onClick={() => router.push(`/viewer/${purchaseId}`)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white active:scale-95 hover:bg-emerald-700"
                        >
                          <Eye className="h-3.5 w-3.5" /> View
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            profile
                              ? note.products
                                ? setCheckoutTarget({
                                    productId: note.products.id,
                                    title: note.title,
                                    priceInr: note.products.price_inr,
                                  })
                                : setError('Pricing not configured yet for this note.')
                              : router.push('/login')
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-baby-200 bg-baby-50 px-3 py-1.5 text-xs font-bold tabular-nums text-baby-700 active:scale-95 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
                        >
                          <Lock className="h-3 w-3" /> ₹{note.products?.price_inr ?? 0}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          STORE TAB 3: CBT TEST SERIES
         ===================================================================== */}
      {tab === 'tests' && (
        <div className="space-y-4">
          {loading ? (
            <div className="space-y-3">
              {[0, 1].map((i) => (
                <div key={i} className="h-40 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900" />
              ))}
            </div>
          ) : filteredSeries.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
              No published CBT test series available yet.
            </div>
          ) : (
            filteredSeries.map((ts) => {
              const unlocked = isSeriesUnlocked(ts);
              return (
                <div
                  key={ts.id}
                  className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-baby-600 dark:text-baby-400">
                        <Trophy className="h-3.5 w-3.5" />
                        CBT Test Series
                      </span>
                      <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                        {ts.title}
                      </h2>
                      {ts.description && (
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          {ts.description}
                        </p>
                      )}
                    </div>
                    {unlocked ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {ts.is_free ? 'Free' : 'Unlocked'}
                      </span>
                    ) : ts.products ? (
                      <button
                        type="button"
                        onClick={() =>
                          profile
                            ? setCheckoutTarget({
                                productId: ts.products!.id,
                                title: ts.title,
                                priceInr: ts.products!.price_inr,
                              })
                            : router.push('/login')
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-baby-600 px-3.5 py-2 text-xs font-bold text-white active:scale-95 hover:bg-baby-700"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        Unlock • ₹{ts.products.price_inr}
                      </button>
                    ) : null}
                  </div>

                  <div className="mt-3.5 grid gap-2.5 md:grid-cols-2">
                    {(ts.tests ?? []).map((t) => {
                      const canStart = unlocked || t.is_free;
                      return (
                        <div
                          key={t.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-slate-900 dark:text-white sm:text-sm">
                              {t.title}
                            </div>
                            <div className="mt-1 flex items-center gap-2.5 text-[11px] text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" /> {t.duration_minutes}m
                              </span>
                              <span>{t.total_marks} marks</span>
                            </div>
                          </div>
                          {canStart ? (
                            <button
                              type="button"
                              disabled={startingTestId === t.id}
                              onClick={() => void handleStartExam(t.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-baby-600 px-3 py-1.5 text-xs font-bold text-white active:scale-95 hover:bg-baby-700 disabled:opacity-60"
                            >
                              <Play className="h-3.5 w-3.5" />
                              {startingTestId === t.id ? 'Starting...' : 'Start'}
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                profile && ts.products
                                  ? setCheckoutTarget({
                                      productId: ts.products.id,
                                      title: ts.title,
                                      priceInr: ts.products.price_inr,
                                    })
                                  : router.push('/login')
                              }
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-baby-200 bg-baby-50 px-3 py-1.5 text-xs font-bold text-baby-700 active:scale-95 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
                            >
                              <Lock className="h-3 w-3" /> Unlock
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })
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
