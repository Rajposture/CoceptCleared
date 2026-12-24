'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  FileText,
  GraduationCap,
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
import { StoryCirclesBar } from '@/components/home/StoryCirclesBar';
import {
  ContinueWatchingCard,
  type LastWatchedLesson,
} from '@/components/dashboard/ContinueWatchingCard';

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
    id: 'cet-batches',
    badge: 'MHT-CET 2027 • PCM & PCB',
    title: 'Structured Batches & Chapter PDFs',
    subtitle: 'Organized lectures, chapter folders, and instant UPI unlock inside one app.',
    cta: 'Explore Batches',
    href: '/store?tab=courses',
    surface: 'bg-baby-600 dark:bg-baby-700',
    badgeStyle: 'bg-white/15 text-white',
    ctaStyle: 'bg-white text-baby-700 hover:bg-baby-50',
    icon: GraduationCap,
  },
  {
    id: 'cbt-engine',
    badge: 'REAL EXAM INTERFACE',
    title: 'CBT Mock Tests & Solutions',
    subtitle: 'Timed chapter and full-length MHT-CET papers with instant accuracy review.',
    cta: 'Practice Tests',
    href: '/store?tab=tests',
    surface: 'bg-slate-900 dark:bg-slate-800',
    badgeStyle: 'bg-white/15 text-slate-100',
    ctaStyle: 'bg-baby-500 text-white hover:bg-baby-600',
    icon: Trophy,
  },
  {
    id: 'help-chat',
    badge: 'MENTOR SUPPORT',
    title: 'Direct Doubt & Mentor Chat',
    subtitle: 'Share chapter doubts or question screenshots right inside the app.',
    cta: 'Open Chats',
    href: '/chat',
    surface: 'bg-baby-700 dark:bg-[#0B2A4A]',
    badgeStyle: 'bg-white/15 text-sky-100',
    ctaStyle: 'bg-white text-baby-700 hover:bg-sky-50',
    icon: MessageSquare,
  },
];

const STUDY_CATEGORIES = [
  {
    title: 'Courses',
    subtitle: 'PCM & PCB Batches',
    href: '/store?tab=courses',
    icon: GraduationCap,
    iconWrap: 'bg-baby-50 text-baby-600 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20',
  },
  {
    title: 'Study PDFs',
    subtitle: 'Protected Chapter Notes',
    href: '/store?tab=notes',
    icon: BookOpen,
    iconWrap: 'bg-sky-50 text-sky-700 ring-1 ring-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/20',
  },
  {
    title: 'CBT Tests',
    subtitle: 'Timed Mock Exam Series',
    href: '/store?tab=tests',
    icon: Trophy,
    iconWrap: 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/20',
  },
  {
    title: 'Mentor Chat',
    subtitle: 'Doubts & Screenshots',
    href: '/chat',
    icon: MessageSquare,
    iconWrap: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/20',
  },
];

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function getExamTag(targetExam?: string | null, targetYear?: number | null): string {
  const year = targetYear || 2027;
  if (targetExam === 'MHT_CET_PCB') return `MHT-CET ${year} • PCB`;
  if (targetExam === 'MHT_CET_PCMB') return `MHT-CET ${year} • PCMB`;
  return `MHT-CET ${year} • PCM`;
}

export default function AppHomePage() {
  const { profile } = useAuth();
  const [courses, setCourses] = useState<HomeCourse[]>([]);
  const [notes, setNotes] = useState<HomeNote[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementItem[]>([]);
  const [lastWatched, setLastWatched] = useState<LastWatchedLesson | null>(null);
  const [activeBannerIdx, setActiveBannerIdx] = useState(0);
  const [activePurchaseIdx, setActivePurchaseIdx] = useState(0);
  const [greetingText, setGreetingText] = useState('Welcome back');
  const [loading, setLoading] = useState(true);

  const bannerRef = useRef<HTMLDivElement | null>(null);
  const purchaseRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setGreetingText(getTimeGreeting());
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      cachedApiRequest<HomeCourse[]>('/courses?limit=8', {
        ttlMs: 15_000,
        onRevalidate: (fresh) => {
          if (active) setCourses((fresh.data as HomeCourse[]) ?? []);
        },
      }),
      cachedApiRequest<HomeNote[]>('/notes?limit=6', {
        ttlMs: 15_000,
        forceRefresh: true,
        staleWhileRevalidate: false,
        onRevalidate: (fresh) => {
          if (active) setNotes((fresh.data as HomeNote[]) ?? []);
        },
      }),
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
      setLastWatched(null);
      return;
    }
    const filterActive = (rows: EntitlementItem[]) => {
      const nowIso = new Date().toISOString();
      return rows.filter((e) => e.status === 'ACTIVE' && (!e.expires_at || e.expires_at > nowIso));
    };
    cachedApiRequest<EntitlementItem[]>('/purchases/entitlements', {
      auth: true,
      ttlMs: 15_000,
      onRevalidate: (fresh) => setEntitlements(filterActive((fresh.data as EntitlementItem[]) ?? [])),
    })
      .then((res) => setEntitlements(filterActive(res.data ?? [])))
      .catch(() => setEntitlements([]));

    cachedApiRequest<{ lastWatchedLesson?: LastWatchedLesson | null }>('/students/progress', {
      auth: true,
      ttlMs: 30_000,
    })
      .then((res) => setLastWatched(res.data.lastWatchedLesson ?? null))
      .catch(() => setLastWatched(null));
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

  const firstName = profile?.full_name?.trim().split(/\s+/)[0] || '';
  const initial = firstName ? firstName.charAt(0).toUpperCase() : 'C';

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6 sm:space-y-6">
      {/* 0. Clean Android APK Install Strip (website only; auto-hides inside APK/PWA) */}
      <AndroidAppDownloadButton variant="banner" />

      {/* 1. Polished Welcome / Student Greeting Section */}
      <section className="relative overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-baby-600 dark:bg-baby-500"
        />
        <div className="flex items-start justify-between gap-3.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-baby-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-baby-700 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20">
              <Sparkles className="h-3 w-3" />
              {getExamTag(profile?.target_exam, profile?.target_year)}
            </span>

            <h1 className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
              {firstName ? `${greetingText}, ${firstName}` : 'Welcome to ConceptCleared'}
            </h1>

            <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400 sm:text-[13px]">
              {firstName
                ? 'Stay consistent today — pick a batch, revise chapter PDFs, or take a quick CBT mock.'
                : 'Your all-in-one MHT-CET prep app for structured batches, protected notes & timed mocks.'}
            </p>
          </div>

          {profile ? (
            <Link
              href="/dashboard"
              aria-label="Open profile"
              className="shrink-0 transition active:scale-95"
            >
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.full_name}
                  className="h-12 w-12 rounded-2xl border border-slate-200 object-cover dark:border-slate-700 sm:h-14 sm:w-14"
                />
              ) : (
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-baby-600 text-lg font-extrabold text-white shadow-xs sm:h-14 sm:w-14 sm:text-xl">
                  {initial}
                </span>
              )}
            </Link>
          ) : (
            <div className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-baby-50 text-baby-600 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20 sm:flex sm:h-14 sm:w-14">
              <GraduationCap className="h-7 w-7" />
            </div>
          )}
        </div>

        {/* Clean Action / Snapshot Footer */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
              <GraduationCap className="h-3.5 w-3.5 text-baby-600 dark:text-baby-400" />
              <span className="tabular-nums">{loading ? '–' : courses.length}</span> Batches
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-1 dark:bg-slate-800">
              <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
              <span className="tabular-nums">{loading ? '–' : notes.length}</span> PDFs
            </span>
            {profile?.role === 'STUDENT' && entitlements.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                <PlayCircle className="h-3.5 w-3.5" />
                <span className="tabular-nums">{entitlements.length}</span> Active
              </span>
            )}
          </div>

          <Link
            href={profile ? '/dashboard' : '/login'}
            className="inline-flex items-center gap-1 rounded-lg bg-baby-600 px-3.5 py-1.5 text-xs font-bold text-white transition active:scale-95 hover:bg-baby-700"
          >
            {profile ? 'My Dashboard' : 'Sign in'}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>

      {/* 2. Updates & Story Circles */}
      <StoryCirclesBar />

      {/* 3. Featured Spotlight Banner Carousel */}
      <section aria-label="Featured highlights" className="space-y-2">
        <div
          ref={bannerRef}
          onScroll={handleBannerScroll}
          className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-0.5 md:grid md:grid-cols-3 md:overflow-visible"
        >
          {PROMO_BANNERS.map((banner) => {
            const Icon = banner.icon;
            return (
              <Link
                key={banner.id}
                href={banner.href}
                className={`relative flex min-h-[158px] w-[89%] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-2xl ${banner.surface} p-4 text-white shadow-xs transition active:scale-[0.99] sm:p-5 md:w-auto`}
              >
                <div className="pointer-events-none absolute -right-6 -top-6 h-24 w-24 rounded-full border-[16px] border-white/[0.07]" />
                <div className="relative space-y-2">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${banner.badgeStyle}`}
                  >
                    <Icon className="h-3 w-3" />
                    {banner.badge}
                  </span>
                  <h2 className="text-[17px] font-bold leading-snug tracking-tight sm:text-lg">
                    {banner.title}
                  </h2>
                  <p className="line-clamp-2 text-xs leading-relaxed text-white/80">
                    {banner.subtitle}
                  </p>
                </div>
                <div className="relative mt-3.5">
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${banner.ctaStyle}`}
                  >
                    {banner.cta}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-1.5 md:hidden">
          {PROMO_BANNERS.map((b, i) => (
            <span
              key={b.id}
              className={`h-1.5 rounded-full transition-all ${
                i === activeBannerIdx
                  ? 'w-5 bg-baby-600 dark:bg-baby-400'
                  : 'w-1.5 bg-slate-300 dark:bg-slate-700'
              }`}
            />
          ))}
        </div>
      </section>

      {/* 4. Calm Live MHT-CET Countdown */}
      {profile?.role !== 'ADMIN' && (
        <TargetCountdownCard
          userId={profile?.id}
          targetExam={profile?.target_exam}
          targetYear={profile?.target_year}
          variant="compact"
        />
      )}

      {/* 5. Continue Watching (signed-in students with history) */}
      {profile?.role === 'STUDENT' && lastWatched && (
        <ContinueWatchingCard item={lastWatched} />
      )}

      {/* 6. My Batches & Notes */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
            My Batches &amp; Notes
          </h2>
          <Link
            href={profile ? '/dashboard?tab=library' : '/store'}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-baby-600 hover:text-baby-700 dark:text-baby-400"
          >
            See All
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {entitlements.length > 0 ? (
          <div className="space-y-2">
            <div
              ref={purchaseRef}
              onScroll={handlePurchaseScroll}
              className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-2 sm:overflow-visible"
            >
              {entitlements.map((item) => {
                const pType = item.products?.product_type || item.product_type;
                const title =
                  item.products?.title ||
                  (pType === 'COURSE' ? 'MHT-CET Course' : 'Protected Study PDF');
                return (
                  <div
                    key={item.id}
                    className="flex w-[90%] shrink-0 snap-start items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:w-auto sm:p-3.5"
                  >
                    <div className="h-[72px] w-24 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
                      <MediaThumbnail
                        src={item.thumbnail_url}
                        alt={title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div
                            className={`flex h-full w-full flex-col items-center justify-center p-2 text-center ${
                              pType === 'COURSE'
                                ? 'bg-slate-900 text-white'
                                : 'bg-baby-50 text-baby-700 dark:bg-baby-500/15 dark:text-baby-300'
                            }`}
                          >
                            {pType === 'COURSE' ? (
                              <GraduationCap className="h-5 w-5 text-baby-300" />
                            ) : (
                              <FileText className="h-5 w-5" />
                            )}
                            <span className="mt-1 text-[9px] font-bold uppercase tracking-wider opacity-85">
                              {pType === 'COURSE' ? 'BATCH' : 'PDF'}
                            </span>
                          </div>
                        }
                      />
                    </div>

                    <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                      <div>
                        <p className="line-clamp-1 text-sm font-bold text-slate-900 dark:text-white">
                          {title}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          Valid till {new Date(item.expires_at).toLocaleDateString()}
                        </p>
                      </div>
                      <Link
                        href={getEntitlementHref(item)}
                        className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-baby-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 hover:bg-baby-700"
                      >
                        <PlayCircle className="h-3.5 w-3.5" />
                        Resume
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
                        ? 'w-4 bg-baby-600 dark:bg-baby-400'
                        : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                    }`}
                  />
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-4">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-baby-500/15 dark:text-baby-300">
                <GraduationCap className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {profile ? 'Start your MHT-CET batch today' : 'Sign in to access your library'}
                </p>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  {profile
                    ? 'Unlock batches & chapter PDFs instantly via UPI.'
                    : 'Your courses, PDFs & mock analytics sync across devices.'}
                </p>
              </div>
            </div>
            <Link
              href={profile ? '/store' : '/login'}
              className="shrink-0 rounded-lg bg-baby-600 px-3.5 py-2 text-xs font-semibold text-white transition active:scale-95 hover:bg-baby-700"
            >
              {profile ? 'Explore' : 'Sign in'}
            </Link>
          </div>
        )}
      </section>

      {/* 7. "What do you want to study?" — 4 Clear, Clean Category Cards */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
          What do you want to study?
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {STUDY_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <Link
                key={cat.title}
                href={cat.href}
                className="group flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-2xs transition active:scale-[0.98] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900 sm:p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${cat.iconWrap}`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.9} />
                  </span>
                  <ChevronRight className="mt-1 h-4 w-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-baby-600 dark:text-slate-600 dark:group-hover:text-baby-400" />
                </div>
                <div>
                  <p className="text-sm font-bold leading-tight text-slate-900 dark:text-white">
                    {cat.title}
                  </p>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {cat.subtitle}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 8. Popular Batches — Play Store Vertical Batch Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
            Popular Batches
          </h2>
          <Link
            href="/store?tab=courses"
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-baby-600 hover:text-baby-700 dark:text-baby-400"
          >
            View All
            <ChevronRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-60 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
            New MHT-CET batches coming soon. Explore Study PDFs &amp; CBT Tests meanwhile!
          </div>
        ) : (
          <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4">
            {courses.slice(0, 4).map((course) => (
              <Link
                key={course.id}
                href={`/courses/${course.id}`}
                className="group flex w-[76%] shrink-0 snap-start flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs transition active:scale-[0.99] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900 sm:w-auto"
              >
                <div className="relative aspect-video w-full overflow-hidden bg-slate-900">
                  <MediaThumbnail
                    src={course.thumbnail_url}
                    alt={course.title}
                    className="h-full w-full object-cover"
                    fallback={
                      <div className="flex h-full w-full flex-col items-center justify-center bg-slate-900 text-white">
                        <GraduationCap className="h-7 w-7 text-baby-400" />
                        <span className="mt-1 text-[10px] font-bold uppercase tracking-widest text-slate-300">
                          {course.academic_programmes?.class_level || 'MHT-CET'}
                        </span>
                      </div>
                    }
                  />
                  <span
                    className={`absolute left-2.5 top-2.5 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      course.is_free
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-950/75 text-white backdrop-blur-sm'
                    }`}
                  >
                    {course.is_free ? 'Free' : 'MHT-CET'}
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-3.5">
                  <div>
                    <h3 className="line-clamp-2 text-[14px] font-bold leading-snug text-slate-900 dark:text-white">
                      {course.title}
                    </h3>
                    <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {course.academic_programmes?.name || 'Lectures & Chapter PDFs'}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <span className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {course.is_free ? (
                        <span className="text-emerald-600 dark:text-emerald-400">Free</span>
                      ) : (
                        `₹${course.products?.price_inr ?? 0}`
                      )}
                    </span>
                    <span className="rounded-lg bg-baby-600 px-3 py-1.5 text-[11px] font-bold text-white transition group-hover:bg-baby-700">
                      Explore
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* 9. Study PDFs Vault Quick Row */}
      {notes.length > 0 && (
        <Link
          href="/store?tab=notes"
          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-2xs transition active:scale-[0.99] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-baby-500/15 dark:text-baby-300">
              <FileText className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                Study PDFs &amp; Formula Sheets
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {notes.length}+ protected chapter notes inside Store
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-lg border border-baby-200 bg-baby-50 px-3 py-1.5 text-xs font-bold text-baby-700 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300">
            Open <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}
    </div>
  );
}
