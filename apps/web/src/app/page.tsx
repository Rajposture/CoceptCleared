'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  ChevronRight,
  FileText,
  GraduationCap,
  MessageSquare,
  PlayCircle,
  Trophy,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { AndroidAppDownloadButton } from '@/components/AndroidAppDownloadButton';
import { TargetCountdownCard } from '@/components/dashboard/TargetCountdownCard';
import { MediaThumbnail } from '@/components/MediaThumbnail';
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

const QUICK_ACTIONS = [
  {
    title: 'Courses',
    href: '/store?tab=courses',
    icon: GraduationCap,
    iconWrap: 'bg-baby-50 text-baby-600 dark:bg-baby-500/15 dark:text-baby-300',
  },
  {
    title: 'Study PDFs',
    href: '/store?tab=notes',
    icon: BookOpen,
    iconWrap: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  {
    title: 'CBT Tests',
    href: '/store?tab=tests',
    icon: Trophy,
    iconWrap: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  {
    title: 'Doubt Chat',
    href: '/chat',
    icon: MessageSquare,
    iconWrap: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
];

export default function AppHomePage() {
  const { profile } = useAuth();
  const [courses, setCourses] = useState<HomeCourse[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementItem[]>([]);
  const [lastWatched, setLastWatched] = useState<LastWatchedLesson | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    cachedApiRequest<HomeCourse[]>('/courses?limit=8', {
      ttlMs: 15_000,
      onRevalidate: (fresh) => {
        if (active) setCourses((fresh.data as HomeCourse[]) ?? []);
      },
    })
      .then((res) => {
        if (active) setCourses(res.data ?? []);
      })
      .catch(() => {
        if (active) setCourses([]);
      })
      .finally(() => {
        if (active) setLoading(false);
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

  const getEntitlementHref = (item: EntitlementItem): string => {
    const pType = item.products?.product_type || item.product_type;
    const refId = item.products?.reference_id || item.reference_id;
    if (pType === 'COURSE' && refId) return `/courses/${refId}`;
    if (pType === 'NOTE' && item.purchase_id) return `/viewer/${item.purchase_id}`;
    if (pType === 'TEST_SERIES') return '/tests';
    return '/dashboard?tab=library';
  };

  const firstName = profile?.full_name?.trim().split(/\s+/)[0];

  return (
    <div className="mx-auto max-w-5xl space-y-5 pb-6 sm:space-y-6">
      {/* 1. Android APK Download Strip (website only; auto-hides inside installed APK/PWA) */}
      <AndroidAppDownloadButton variant="banner" />

      {/* Simple 1-line greeting for signed-in users */}
      {firstName && (
        <div className="px-0.5">
          <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
            Hi, {firstName}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            What would you like to study today?
          </p>
        </div>
      )}

      {/* 2. Live MHT-CET Countdown */}
      {profile?.role !== 'ADMIN' && (
        <TargetCountdownCard
          userId={profile?.id}
          targetExam={profile?.target_exam}
          targetYear={profile?.target_year}
          variant="compact"
        />
      )}

      {/* 3. Just 4 Clear Shortcuts (everything else lives in Store / Profile) */}
      <section aria-label="Quick actions">
        <div className="grid grid-cols-4 gap-2.5 sm:gap-3">
          {QUICK_ACTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.title}
                href={item.href}
                className="flex flex-col items-center gap-2 rounded-2xl border border-slate-200/90 bg-white px-2 py-3.5 text-center shadow-2xs transition active:scale-95 hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900 sm:py-4"
              >
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${item.iconWrap}`}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.9} />
                </span>
                <span className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-200 sm:text-xs">
                  {item.title}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 4. Resume & My Library (only shown when student actually has progress or purchases) */}
      {profile?.role === 'STUDENT' && lastWatched && (
        <ContinueWatchingCard item={lastWatched} />
      )}

      {entitlements.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold tracking-tight text-slate-900 dark:text-white sm:text-base">
              My Learning
            </h2>
            <Link
              href="/dashboard?tab=library"
              className="inline-flex items-center gap-0.5 text-xs font-semibold text-baby-600 hover:text-baby-700 dark:text-baby-400"
            >
              See All
              <ChevronRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-0.5 sm:grid sm:grid-cols-2 sm:overflow-visible">
            {entitlements.slice(0, 4).map((item) => {
              const pType = item.products?.product_type || item.product_type;
              const title =
                item.products?.title ||
                (pType === 'COURSE' ? 'MHT-CET Course' : 'Protected Study PDF');
              return (
                <div
                  key={item.id}
                  className="flex w-[88%] shrink-0 snap-start items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:w-auto sm:p-3.5"
                >
                  <div className="h-16 w-20 shrink-0 overflow-hidden rounded-xl border border-slate-100 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
                    <MediaThumbnail
                      src={item.thumbnail_url}
                      alt={title}
                      className="h-full w-full object-cover"
                      fallback={
                        <div
                          className={`flex h-full w-full flex-col items-center justify-center p-1.5 text-center ${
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
                        </div>
                      }
                    />
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                    <p className="line-clamp-1 text-sm font-bold text-slate-900 dark:text-white">
                      {title}
                    </p>
                    <Link
                      href={getEntitlementHref(item)}
                      className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-baby-600 px-3 py-1.5 text-xs font-semibold text-white transition active:scale-95 hover:bg-baby-700"
                    >
                      <PlayCircle className="h-3.5 w-3.5" />
                      Open
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 5. Popular Batches */}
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
                className="h-56 animate-pulse rounded-2xl border border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900"
              />
            ))}
          </div>
        ) : courses.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/60">
            New batches coming soon.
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
    </div>
  );
}
