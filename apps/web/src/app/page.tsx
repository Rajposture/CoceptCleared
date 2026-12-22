'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  FileText,
  GraduationCap,
  Lock,
  MessageSquare,
  PlayCircle,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { AndroidAppDownloadButton } from '@/components/AndroidAppDownloadButton';
import { TargetCountdownCard } from '@/components/dashboard/TargetCountdownCard';
import { MediaThumbnail } from '@/components/MediaThumbnail';

interface HomeCourse {
  id: string;
  title: string;
  subtitle: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  academic_programmes?: { name: string; class_level?: string | null } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

interface HomeNote {
  id: string;
  title: string;
  thumbnail_url?: string | null;
  is_free: boolean;
  page_count: number;
  subjects?: { name: string } | null;
  products?: { id: string; price_inr: number } | null;
}

interface EntitlementItem {
  id: string;
  purchase_id: string;
  product_type: 'NOTE' | 'COURSE' | 'TEST_SERIES' | 'BUNDLE';
  reference_id: string;
  thumbnail_url?: string | null;
  status: string;
  expires_at: string;
  products?: { id: string; title: string; product_type: string; reference_id: string } | null;
}

const PROMO_BANNERS = [
  {
    id: 'help-chat',
    badge: 'CONCEPTCLEARED SUPPORT',
    title: 'Instant Mentor & Doubt Chat',
    subtitle: 'Send chapter doubts, payment queries, or question screenshots right inside the app.',
    cta: 'Open Chats',
    href: '/chat',
    gradient: 'from-slate-950 via-slate-900 to-sky-950',
    accent: 'text-amber-300',
    pillBg: 'bg-emerald-500/20 text-emerald-300',
    icon: MessageSquare,
  },
  {
    id: 'cet-batches',
    badge: 'MHT-CET 2027 • PCM & PCB',
    title: 'Structured Courses & Chapter PDFs',
    subtitle: 'Recorded video lectures, subject folders, and instant UPI unlock with zero waiting.',
    cta: 'Explore Courses',
    href: '/courses',
    gradient: 'from-sky-600 via-blue-600 to-indigo-700',
    accent: 'text-sky-100',
    pillBg: 'bg-white/20 text-white',
    icon: GraduationCap,
  },
  {
    id: 'cbt-engine',
    badge: 'REAL CET EXAM INTERFACE',
    title: 'CBT Mock Tests & Analytics',
    subtitle: 'Practice timed chapter & full-length MHT-CET mock papers with zero negative marking.',
    cta: 'Practice Tests',
    href: '/tests',
    gradient: 'from-emerald-600 via-teal-600 to-cyan-700',
    accent: 'text-emerald-100',
    pillBg: 'bg-white/20 text-white',
    icon: Trophy,
  },
];

const STUDY_CATEGORIES = [
  {
    title: 'Courses',
    subtitle: 'MHT-CET PCM & PCB Batches',
    href: '/courses',
    icon: GraduationCap,
    gradient: 'from-sky-500 to-blue-600',
  },
  {
    title: 'Study Notes',
    subtitle: 'Protected Chapter PDFs',
    href: '/notes',
    icon: BookOpen,
    gradient: 'from-teal-500 to-cyan-600',
  },
  {
    title: 'CBT Tests',
    subtitle: 'Timed Mock Exam Series',
    href: '/tests',
    icon: Trophy,
    gradient: 'from-indigo-500 to-violet-600',
  },
  {
    title: 'Mentor Chat',
    subtitle: 'Ask Doubts & Share Photos',
    href: '/chat',
    icon: MessageSquare,
    gradient: 'from-emerald-500 to-teal-600',
  },
];

export default function AppHomePage() {
  const { profile } = useAuth();
  const [courses, setCourses] = useState<HomeCourse[]>([]);
  const [notes, setNotes] = useState<HomeNote[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementItem[]>([]);
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [activePurchaseIdx, setActivePurchaseIdx] = useState(0);
  const [loading, setLoading] = useState(true);

  const bannerRef = useRef<HTMLDivElement | null>(null);
  const purchaseRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      cachedApiRequest<HomeCourse[]>('/courses?limit=8', { ttlMs: 120_000 }),
      cachedApiRequest<HomeNote[]>('/notes?limit=6', { ttlMs: 120_000 }),
    ]).then(([cRes, nRes]) => {
      if (!active) return;
      if (cRes.status === 'fulfilled') setCourses(cRes.value.data ?? []);
      if (nRes.status === 'fulfilled') setNotes(nRes.value.data ?? []);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!profile || profile.role !== 'STUDENT') {
      setEntitlements([]);
      return;
    }
    const nowIso = new Date().toISOString();
    cachedApiRequest<EntitlementItem[]>('/purchases/entitlements', { auth: true, ttlMs: 60_000 })
      .then((res) => {
        const activeItems = (res.data ?? []).filter(
          (e) => e.status === 'ACTIVE' && (!e.expires_at || e.expires_at > nowIso)
        );
        setEntitlements(activeItems);
      })
      .catch(() => setEntitlements([]));
  }, [profile]);

  const handleBannerScroll = () => {
    const el = bannerRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / (el.clientWidth * 0.85));
    setActiveBannerIdx(Math.max(0, Math.min(PROMO_BANNERS.length - 1, idx)));
  };

  const handlePurchaseScroll = () => {
    const el = purchaseRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / (el.clientWidth * 0.9));
    setActivePurchaseIdx(Math.max(0, Math.min(Math.max(0, entitlements.length - 1), idx)));
  };

  const getEntitlementHref = (item: EntitlementItem): string => {
    const pType = item.products?.product_type || item.product_type;
    const refId = item.products?.reference_id || item.reference_id;
    if (pType === 'COURSE' && refId) return `/courses/${refId}`;
    if (pType === 'NOTE' && item.purchase_id) return `/viewer/${item.purchase_id}`;
    if (pType === 'TEST_SERIES') return '/tests';
    return '/dashboard?tab=library';
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-4 sm:space-y-6">
      {/* 0. Bold Top Android APK Download Banner (auto-hides inside installed Capacitor APK / PWA) */}
      <AndroidAppDownloadButton variant="banner" />

      {/* 1. Horizontal Swipeable App Promo Banner Carousel (Screenshot 1 Top Anatomy) */}
      <section aria-label="Featured highlights" className="space-y-2.5">
        <div
          ref={bannerRef}
          onScroll={handleBannerScroll}
          className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 md:grid md:grid-cols-3 md:overflow-visible"
        >
          {PROMO_BANNERS.map((banner) => {
            const Icon = banner.icon;
            return (
              <Link
                key={banner.id}
                href={banner.href}
                className={`relative flex min-h-[168px] w-[88%] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${banner.gradient} p-4 text-white shadow-md transition active:scale-[0.99] sm:p-5 md:w-auto`}
              >
                <div className="pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full bg-white/10 blur-2xl" />
                <div className="relative space-y-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${banner.pillBg}`}
                  >
                    <Icon className="h-3 w-3" />
                    {banner.badge}
                  </span>
                  <h2 className="text-lg font-extrabold leading-snug tracking-tight sm:text-xl">
                    {banner.title}
                  </h2>
                  <p className={`line-clamp-2 text-xs leading-relaxed ${banner.accent}`}>
                    {banner.subtitle}
                  </p>
                </div>
                <div className="relative mt-3 inline-flex items-center gap-1 text-xs font-bold text-white">
                  <span>{banner.cta}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </Link>
            );
          })}
        </div>

        {/* Mobile Banner Dots */}
        <div className="flex items-center justify-center gap-1.5 md:hidden">
          {PROMO_BANNERS.map((b, i) => (
            <span
              key={b.id}
              className={`h-1.5 rounded-full transition-all ${
                i === activeBannerIdx ? 'w-5 bg-baby-600 dark:bg-baby-400' : 'w-1.5 bg-slate-300 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>
      </section>

      {/* Motivating Live Target Exam Countdown Strip for Students */}
      {profile?.role !== 'ADMIN' && (
        <TargetCountdownCard
          userId={profile?.id}
          targetExam={profile?.target_exam}
          targetYear={profile?.target_year}
          variant="compact"
        />
      )}

      {/* 2. Purchased Courses & Study Library (Screenshot 1 Middle Anatomy) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
            Purchased Courses &amp; Notes
          </h2>
          <Link
            href={profile ? '/dashboard?tab=library' : '/courses'}
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400"
          >
            See All
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {entitlements.length > 0 ? (
          <div className="space-y-2.5">
            <div
              ref={purchaseRef}
              onScroll={handlePurchaseScroll}
              className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible"
            >
              {entitlements.map((item) => {
                const pType = item.products?.product_type || item.product_type;
                const title = item.products?.title || (pType === 'COURSE' ? 'MHT-CET Course' : 'Protected Study PDF');
                return (
                  <div
                    key={item.id}
                    className="flex w-[92%] shrink-0 snap-start items-center gap-3.5 rounded-2xl border border-slate-200/85 bg-white p-3 shadow-xs dark:border-slate-800 dark:bg-slate-900 sm:w-auto sm:p-3.5"
                  >
                    <div className="h-20 w-24 shrink-0 overflow-hidden rounded-xl shadow-inner">
                      <MediaThumbnail
                        src={item.thumbnail_url}
                        alt={title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div
                            className={`flex h-full w-full flex-col items-center justify-center p-2 text-center text-white ${
                              pType === 'COURSE'
                                ? 'bg-gradient-to-br from-slate-900 via-sky-900 to-sky-700'
                                : 'bg-gradient-to-br from-rose-600 to-orange-500'
                            }`}
                          >
                            {pType === 'COURSE' ? (
                              <GraduationCap className="h-6 w-6 text-amber-300" />
                            ) : (
                              <FileText className="h-6 w-6 text-white" />
                            )}
                            <span className="mt-1 text-[9px] font-extrabold uppercase tracking-wider text-white/90">
                              {pType === 'COURSE' ? 'MHT-CET' : 'PDF NOTE'}
                            </span>
                          </div>
                        }
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div>
                        <p className="line-clamp-2 text-sm font-bold leading-snug text-slate-900 dark:text-white">
                          {title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Valid till {new Date(item.expires_at).toLocaleDateString()}
                        </p>
                      </div>
                      <Link
                        href={getEntitlementHref(item)}
                        className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition active:scale-95 hover:bg-sky-600"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Start Learning
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>

            {entitlements.length > 1 && (
              <div className="flex items-center justify-center gap-1.5 sm:hidden">
                {entitlements.map((e, i) => (
                  <span
                    key={e.id}
                    className={`h-1.5 rounded-full transition-all ${
                      i === activePurchaseIdx
                        ? 'w-4 bg-sky-600 dark:bg-sky-400'
                        : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300">
                <Sparkles className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {profile ? 'Start your MHT-CET batch today' : 'Sign in to access your courses'}
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  {profile
                    ? 'Unlock courses & watermarked PDFs instantly via UPI.'
                    : 'View your enrolled courses, PDFs & CBT results.'}
                </p>
              </div>
            </div>
            <Link
              href={profile ? '/courses' : '/login'}
              className="shrink-0 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition active:scale-95 hover:bg-sky-600"
            >
              {profile ? 'Explore' : 'Sign in'}
            </Link>
          </div>
        )}
      </section>

      {/* 3. "What do you want to study?" 2x2 Native App Study Grid (Screenshot 1 Bottom Anatomy) */}
      <section className="space-y-3">
        <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
          What do you want to study?
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STUDY_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <Link
                key={cat.title}
                href={cat.href}
                className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br ${cat.gradient} p-4 text-white shadow-sm transition active:scale-[0.98] hover:shadow-md`}
              >
                <div className="pointer-events-none absolute -bottom-4 -right-4 h-16 w-16 rounded-full bg-white/15 blur-lg" />
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/20 backdrop-blur-sm">
                  <Icon className="h-5 w-5 text-white" />
                </div>
                <div className="mt-3">
                  <p className="text-sm font-bold leading-tight">{cat.title}</p>
                  <p className="mt-0.5 text-[11px] text-white/85">{cat.subtitle}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 4. Popular Courses Feed (Direct 1-Tap Access to Course Overview & Content) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
            Popular MHT-CET Courses
          </h2>
          <Link
            href="/courses"
            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400"
          >
            All Courses
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
            New MHT-CET batches coming soon. Explore Study Notes &amp; CBT Tests meanwhile!
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {courses.slice(0, 4).map((course) => (
              <Link
                key={course.id}
                href={`/courses/${course.id}`}
                className="flex items-center gap-3.5 rounded-2xl border border-slate-200/85 bg-white p-3.5 shadow-2xs transition active:scale-[0.99] hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                  <MediaThumbnail
                    src={course.thumbnail_url}
                    alt={course.title}
                    className="h-full w-full object-cover"
                    fallback={
                      <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-slate-900 to-sky-800 text-white">
                        <GraduationCap className="h-5 w-5 text-sky-300" />
                        <span className="mt-0.5 text-[9px] font-bold uppercase tracking-wider text-sky-200">
                          BATCH
                        </span>
                      </div>
                    }
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-sm font-bold text-slate-900 dark:text-white">
                    {course.title}
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {course.academic_programmes?.name || 'MHT-CET • Videos & PDFs'}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-bold text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
                      {course.is_free ? 'Free' : `₹${course.products?.price_inr ?? 0}`}
                    </span>
                    <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400">
                      View Content →
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 5. Quick Access Study Notes Preview */}
      {notes.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
              Latest Protected Notes
            </h2>
            <Link
              href="/notes"
              className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 hover:text-sky-700 dark:text-sky-400"
            >
              All Notes
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {notes.slice(0, 4).map((note) => (
              <Link
                key={note.id}
                href="/notes"
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/85 bg-white px-3.5 py-3 shadow-2xs transition active:scale-[0.99] hover:border-sky-300 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="h-11 w-14 shrink-0 overflow-hidden rounded-xl">
                    <MediaThumbnail
                      src={note.thumbnail_url}
                      alt={note.title}
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300">
                          <FileText className="h-5 w-5" />
                        </div>
                      }
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{note.title}</p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
                      <span>{note.subjects?.name || 'MHT-CET'}</span>
                      <span>•</span>
                      <span>{note.page_count} pages</span>
                    </p>
                  </div>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                  {note.is_free ? (
                    'Free'
                  ) : (
                    <>
                      <Lock className="h-3 w-3 text-sky-600" />₹{note.products?.price_inr ?? 0}
                    </>
                  )}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
