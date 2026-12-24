'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Bell,
  Bookmark,
  BookOpen,
  Check,
  ClipboardList,
  CreditCard,
  GraduationCap,
  LayoutDashboard,
  Lock,
  Megaphone,
  MessageSquare,
  RotateCcw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type { StudentAnalyticsOverview } from '@jee/shared-types';
import { apiRequest, cachedApiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { CountUpNumber, FadeInView } from '@/components/motion/MotionPrimitives';
import { ScoreTrendChart, SubjectAccuracyList } from '@/components/dashboard/AnalyticsCharts';
import { SecurityProfileTab, type DeviceHistoryRow } from '@/components/dashboard/SecurityProfileTab';
import { StudentChatPanel } from '@/components/dashboard/StudentChatPanel';
import { TargetCountdownCard } from '@/components/dashboard/TargetCountdownCard';
import { DailyStudyEngineCard } from '@/components/dashboard/DailyStudyEngineCard';
import {
  ContinueWatchingCard,
  type LastWatchedLesson,
} from '@/components/dashboard/ContinueWatchingCard';
import {
  MistakeNotebookTab,
  SavedBookmarksTab,
  type MistakeItem,
  type SavedBookmarkItem,
} from '@/components/dashboard/MistakeNotebookAndSaved';
import { MediaThumbnail } from '@/components/MediaThumbnail';
import {
  AssignmentsTab,
  PaymentsTab,
  type AssignmentRow,
  type PaymentOrderRow,
} from '@/components/dashboard/AssignmentsAndPayments';

type DashboardTab =
  | 'overview'
  | 'library'
  | 'mistakes'
  | 'saved'
  | 'chat'
  | 'assignments'
  | 'payments'
  | 'notifications'
  | 'security';

interface StudentProfileDetail {
  academic_batches?: {
    name: string;
    code: string;
    ends_at: string;
    academic_programmes?: { name: string; class_level: string } | null;
  } | null;
}

interface ProgressPayload {
  enrollments: Array<{
    id: string;
    course_id: string;
    status: string;
    expires_at: string;
    courses?: { id: string; title: string; slug: string; thumbnail_url?: string | null } | null;
  }>;
  recentResults: Array<{
    id: string;
    attempt_id: string;
    total_score: number;
    max_score: number;
    accuracy_percent: number;
    tests?: { title: string; exam_type: string } | null;
  }>;
  courseProgress?: Array<{
    courseId: string;
    completedLessons: number;
    totalLessons: number;
    percentComplete: number;
  }>;
  lastWatchedLesson?: LastWatchedLesson | null;
}

interface EntitlementRow {
  id: string;
  purchase_id: string;
  product_type: string;
  status: string;
  expires_at: string;
  products?: { title: string; product_type: string } | null;
}

interface NotificationRow {
  id: string;
  category: string;
  title: string;
  message: string;
  is_read: boolean;
  action_url?: string | null;
  created_at: string;
}

interface AnnouncementRow {
  id: string;
  title: string;
  body: string;
  is_pinned: boolean;
  publish_at: string;
}

export default function DashboardPage() {
  const router = useRouter();
  const { profile, activeDevice, loading: authLoading, registerDevice, refreshMe } = useAuth();
  const [tab, setTab] = useState<DashboardTab>('overview');
  const [batchInfo, setBatchInfo] = useState<StudentProfileDetail['academic_batches']>(null);
  const [analytics, setAnalytics] = useState<StudentAnalyticsOverview | null>(null);
  const [progress, setProgress] = useState<ProgressPayload | null>(null);
  const [entitlements, setEntitlements] = useState<EntitlementRow[]>([]);
  const [payments, setPayments] = useState<PaymentOrderRow[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRow[]>([]);
  const [bookmarks, setBookmarks] = useState<SavedBookmarkItem[]>([]);
  const [mistakes, setMistakes] = useState<MistakeItem[]>([]);
  const [devices, setDevices] = useState<DeviceHistoryRow[]>([]);
  const [chatUnread, setChatUnread] = useState(0);
  const [loadingData, setLoadingData] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromUrl = (overrideTab?: string | null) => {
      const requestedTab = overrideTab ?? new URLSearchParams(window.location.search).get('tab');
      if (requestedTab === 'chat') {
        // Chats live in their dedicated bottom tab (/chat)
        router.replace('/chat');
        return;
      }
      if (
        requestedTab === 'overview' ||
        requestedTab === 'library' ||
        requestedTab === 'mistakes' ||
        requestedTab === 'saved' ||
        requestedTab === 'assignments' ||
        requestedTab === 'payments' ||
        requestedTab === 'notifications' ||
        requestedTab === 'security'
      ) {
        setTab(requestedTab);
      }
    };

    syncFromUrl();
    const onTabEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      if (detail) syncFromUrl(detail);
    };
    const onPopState = () => syncFromUrl();
    window.addEventListener('cc-dashboard-tab', onTabEvent);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('cc-dashboard-tab', onTabEvent);
      window.removeEventListener('popstate', onPopState);
    };
  }, [router]);

  const loadDashboard = useCallback(async (forceRefresh = false) => {
    if (!profile) return;
    setLoadingData(true);
    try {
      const opts = { auth: true, ttlMs: 15_000, forceRefresh };
      const [profRes, aRes, progRes, entRes, payRes, assRes, notRes, annRes, devRes, chatRes, bmRes, misRes] = await Promise.allSettled([
        cachedApiRequest<StudentProfileDetail>('/students/profile', opts),
        cachedApiRequest<StudentAnalyticsOverview>('/analytics/overview', opts),
        cachedApiRequest<ProgressPayload>('/students/progress', opts),
        cachedApiRequest<EntitlementRow[]>('/purchases/entitlements', opts),
        cachedApiRequest<PaymentOrderRow[]>('/payments/history', opts),
        cachedApiRequest<AssignmentRow[]>('/assignments', opts),
        cachedApiRequest<NotificationRow[]>('/notifications', opts),
        cachedApiRequest<AnnouncementRow[]>('/notifications/announcements', { ...opts, ttlMs: 180_000 }),
        cachedApiRequest<DeviceHistoryRow[]>('/security/devices', opts),
        apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true }),
        cachedApiRequest<SavedBookmarkItem[]>('/notifications/bookmarks', opts),
        cachedApiRequest<MistakeItem[]>('/results/mistakes', opts),
      ]);

      if (profRes.status === 'fulfilled') setBatchInfo(profRes.value.data.academic_batches ?? null);
      if (aRes.status === 'fulfilled') setAnalytics(aRes.value.data);
      if (progRes.status === 'fulfilled') setProgress(progRes.value.data);
      if (entRes.status === 'fulfilled') setEntitlements(entRes.value.data);
      if (payRes.status === 'fulfilled') setPayments(payRes.value.data);
      if (assRes.status === 'fulfilled') setAssignments(assRes.value.data);
      if (notRes.status === 'fulfilled') setNotifications(notRes.value.data);
      if (annRes.status === 'fulfilled') setAnnouncements(annRes.value.data);
      if (devRes.status === 'fulfilled') setDevices(devRes.value.data);
      if (chatRes.status === 'fulfilled') setChatUnread(chatRes.value.data.unreadCount);
      if (bmRes.status === 'fulfilled') setBookmarks(bmRes.value.data ?? []);
      if (misRes.status === 'fulfilled') setMistakes(misRes.value.data ?? []);
    } finally {
      setLoadingData(false);
    }
  }, [profile]);

  useEffect(() => {
    if (!authLoading && profile?.role === 'ADMIN') {
      router.replace('/admin');
      return;
    }
    void loadDashboard();
  }, [authLoading, profile, router, loadDashboard]);

  // Keep chat unread badge fresh even while student browses other dashboard tabs
  useEffect(() => {
    if (!profile || profile.role === 'ADMIN' || tab === 'chat') return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true })
        .then((res) => setChatUnread(res.data.unreadCount))
        .catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [profile, tab]);

  if (authLoading || profile?.role === 'ADMIN') {
    return (
      <div className="space-y-6">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
        <div className="grid gap-4 sm:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <Lock className="mx-auto h-10 w-10 text-baby-500" />
        <h1 className="mt-4 text-lg font-semibold">Authentication Required</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Sign in to access your personalized MHT-CET workspace, protected notes, and exam analytics.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-block rounded-xl bg-baby-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
        >
          Sign in
        </Link>
      </div>
    );
  }

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const navTabs: Array<{
    id: DashboardTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Progress & Daily Study', shortLabel: 'Overview', icon: LayoutDashboard },
    { id: 'library', label: 'My Library', shortLabel: 'Library', icon: BookOpen, badge: entitlements.filter((e) => e.status === 'ACTIVE').length },
    { id: 'mistakes', label: 'Mistake Notebook', shortLabel: 'Mistakes', icon: RotateCcw, badge: mistakes.length },
    { id: 'saved', label: 'Saved Bookmarks', shortLabel: 'Saved', icon: Bookmark, badge: bookmarks.length },
    { id: 'assignments', label: 'Assignments', shortLabel: 'Tasks', icon: ClipboardList },
    { id: 'payments', label: 'Payments & Orders', shortLabel: 'Payments', icon: CreditCard },
    { id: 'notifications', label: 'Alerts', shortLabel: 'Alerts', icon: Bell, badge: unreadCount },
    { id: 'security', label: 'Account & Device', shortLabel: 'Account', icon: ShieldCheck },
  ];

  const markNotificationRead = async (id: string) => {
    try {
      await apiRequest(`/notifications/${id}/read`, { method: 'PATCH', auth: true });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to mark notification read');
    }
  };

  const activeTabMeta = navTabs.find((t) => t.id === tab) ?? navTabs[0];

  const mobileQuickTiles: Array<{
    id: DashboardTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    tint: string;
    badge?: number;
  }> = [
    {
      id: 'library',
      label: 'My Library',
      icon: BookOpen,
      tint: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
      badge: entitlements.filter((e) => e.status === 'ACTIVE').length,
    },
    {
      id: 'mistakes',
      label: 'Mistakes',
      icon: RotateCcw,
      tint: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
      badge: mistakes.length,
    },
    {
      id: 'saved',
      label: 'Saved',
      icon: Bookmark,
      tint: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300',
      badge: bookmarks.length,
    },
    {
      id: 'assignments',
      label: 'Tasks',
      icon: ClipboardList,
      tint: 'bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-300',
    },
    {
      id: 'payments',
      label: 'Payments',
      icon: CreditCard,
      tint: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
    },
    {
      id: 'notifications',
      label: 'Alerts',
      icon: Bell,
      tint: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-300',
      badge: unreadCount,
    },
    {
      id: 'security',
      label: 'Account',
      icon: ShieldCheck,
      tint: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    },
  ];

  return (
    <div className="space-y-4 lg:space-y-6">
      {/* Mobile Native Android Sub-Screen Header (shown ONLY when drilled into a Profile sub-screen) */}
      {tab !== 'overview' && tab !== 'chat' && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:hidden">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-xs font-semibold text-baby-600 active:bg-baby-50 dark:text-baby-400"
          >
            <ArrowLeft className="h-4 w-4" />
            Profile
          </button>
          <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
            {activeTabMeta.label}
          </span>
          <span className="w-12" />
        </div>
      )}

      {/* Mobile Native Android Home Greeting Strip (compact 1-row, ONLY on Overview) */}
      {tab === 'overview' && (
        <div className="space-y-3 lg:hidden">
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setTab('security')}
              className="flex min-w-0 items-center gap-3 text-left"
            >
              {profile.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt={profile.full_name}
                  className="h-11 w-11 shrink-0 rounded-full border border-baby-200 object-cover"
                />
              ) : (
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-baby-400 to-baby-600 text-sm font-bold text-white">
                  {profile.full_name.charAt(0).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold leading-tight text-slate-900 dark:text-slate-100">
                  Hi, {profile.full_name.split(' ')[0]}
                </h1>
                <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {(profile.target_exam?.startsWith('MHT_CET') ? profile.target_exam : 'MHT_CET_PCM').replace(/_/g, ' ')}
                  {profile.target_year ? ` • ${profile.target_year}` : ''}
                </p>
              </div>
            </button>

            {activeDevice ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified
              </span>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  try {
                    await registerDevice('Primary Study Device');
                    await loadDashboard();
                  } catch (err) {
                    setError(err instanceof ApiClientError ? err.message : 'Device registration failed');
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[10px] font-semibold text-white active:scale-95"
              >
                Bind
              </button>
            )}
          </div>

          {/* Native Android Profile Quick-Access Grid (5 Profile Sub-Screens + Store Shortcut) */}
          <div className="grid grid-cols-3 gap-2">
            {mobileQuickTiles.map((tile) => {
              const Icon = tile.icon;
              return (
                <button
                  key={tile.id}
                  type="button"
                  onClick={() => setTab(tile.id)}
                  className="relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-2 py-3 text-center shadow-2xs transition active:scale-[0.97] dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className={`flex h-10 w-10 items-center justify-center rounded-2xl ${tile.tint}`}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                    {tile.label}
                  </span>
                  {tile.badge !== undefined && tile.badge > 0 && (
                    <span className="absolute right-2 top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-baby-500 px-1 text-[9px] font-bold text-white shadow-xs">
                      {tile.badge}
                    </span>
                  )}
                </button>
              );
            })}
            <Link
              href="/chat"
              className="relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-2 py-3 text-center shadow-2xs transition active:scale-[0.97] dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300">
                <MessageSquare className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                Chats
              </span>
              {chatUnread > 0 && (
                <span className="absolute right-2 top-2 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white shadow-xs">
                  {chatUnread}
                </span>
              )}
            </Link>
            <Link
              href="/store"
              className="relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-2 py-3 text-center shadow-2xs transition active:scale-[0.97] dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-baby-50 text-baby-600 dark:bg-baby-950/60 dark:text-baby-300">
                <GraduationCap className="h-5 w-5" />
              </span>
              <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                Store
              </span>
            </Link>
          </div>
        </div>
      )}

      {/* Desktop Top Identity & Security Header */}
      <div className="hidden rounded-3xl border border-baby-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:block">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {profile.avatar_url ? (
              <img
                src={profile.avatar_url}
                alt={profile.full_name}
                className="h-14 w-14 rounded-2xl border border-baby-200 object-cover shadow-sm"
              />
            ) : (
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-baby-400 to-baby-600 text-lg font-bold text-white shadow-sm">
                {profile.full_name.charAt(0).toUpperCase()}
              </div>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full bg-baby-100 px-2.5 py-0.5 text-[11px] font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                  {profile.role}
                </span>
                {batchInfo && (
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {batchInfo.academic_programmes?.name} • {batchInfo.name}
                  </span>
                )}
              </div>
              <h1 className="mt-1.5 text-2xl font-bold tracking-tight">{profile.full_name}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {profile.email} • Target:{' '}
                {(profile.target_exam?.startsWith('MHT_CET') ? profile.target_exam : 'MHT_CET_PCM').replace(/_/g, ' ')}
                {profile.target_year ? ` (${profile.target_year})` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeDevice ? (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                <ShieldCheck className="h-4 w-4" />
                Device Bound: {activeDevice.device_label}
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  try {
                    await registerDevice('Primary Study Browser');
                    await loadDashboard();
                  } catch (err) {
                    setError(err instanceof ApiClientError ? err.message : 'Device registration failed');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600"
              >
                <AlertTriangle className="h-4 w-4" />
                Bind Study Device
              </button>
            )}
          </div>
        </div>

        {!profile.email_verified && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Your email is unverified. Protected PDF viewing and individualized AES-256 downloads are blocked until verification.
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Workspace Layout: Desktop Left Rail + Full-Width Mobile Sub-Screens */}
      <div className="grid gap-5 lg:grid-cols-[230px_1fr] lg:gap-6">
        <aside className="hidden lg:flex lg:flex-col lg:gap-1.5">
          {navTabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative flex items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition active:scale-[0.98] ${
                  active
                    ? 'bg-baby-500 text-white shadow-sm'
                    : 'bg-white text-slate-700 hover:bg-baby-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-baby-100 text-baby-700 dark:bg-slate-800 dark:text-baby-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </aside>

        <div className="min-w-0 space-y-6">
          {loadingData && !analytics ? (
            <div className="h-64 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ) : tab === 'overview' ? (
            <>
              <TargetCountdownCard
                userId={profile.id}
                targetExam={profile.target_exam}
                targetYear={profile.target_year}
                variant="full"
              />

              {progress?.lastWatchedLesson && (
                <ContinueWatchingCard item={progress.lastWatchedLesson} />
              )}

              <DailyStudyEngineCard userId={profile.id} isAuthenticated />

              <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <FadeInView delay={0}>
                  <SpotlightCard className="p-5">
                    <div className="text-xs font-medium text-slate-500">Overall Accuracy</div>
                    <div className="mt-1.5 text-2xl font-bold">
                      <CountUpNumber value={analytics?.overallAccuracyPercent ?? 0} suffix="%" />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {analytics?.totalQuestionsAttempted ?? 0} questions attempted
                    </div>
                  </SpotlightCard>
                </FadeInView>
                <FadeInView delay={0.05}>
                  <SpotlightCard className="p-5">
                    <div className="text-xs font-medium text-slate-500">Avg CBT Score</div>
                    <div className="mt-1.5 text-2xl font-bold">
                      <CountUpNumber value={analytics?.averageTestScorePercent ?? 0} suffix="%" />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">
                      {analytics?.testsCompleted ?? 0} tests • {analytics?.quizzesCompleted ?? 0} quizzes
                    </div>
                  </SpotlightCard>
                </FadeInView>
                <FadeInView delay={0.1}>
                  <SpotlightCard className="p-5">
                    <div className="text-xs font-medium text-slate-500">Course Completion</div>
                    <div className="mt-1.5 text-2xl font-bold">
                      <CountUpNumber value={analytics?.averageCourseCompletionPercent ?? 0} suffix="%" />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">{analytics?.coursesEnrolled ?? 0} active courses</div>
                  </SpotlightCard>
                </FadeInView>
                <FadeInView delay={0.15}>
                  <SpotlightCard className="p-5">
                    <div className="text-xs font-medium text-slate-500">Study Streak</div>
                    <div className="mt-1.5 text-2xl font-bold">
                      <CountUpNumber value={analytics?.studyStreakDays ?? 0} suffix=" days" />
                    </div>
                    <div className="mt-1 text-[11px] text-slate-400">Consistent daily practice</div>
                  </SpotlightCard>
                </FadeInView>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <TrendingUp className="h-4 w-4 text-baby-500" />
                    Recent Score &amp; Accuracy Trend
                  </h2>
                  <ScoreTrendChart data={analytics?.recentScoreTrend ?? []} />
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <Award className="h-4 w-4 text-baby-500" />
                    Subject Accuracy Breakdown
                  </h2>
                  <SubjectAccuracyList subjects={analytics?.subjectAccuracy ?? []} />
                </section>
              </div>

              <div className="grid gap-6 lg:grid-cols-2">
                <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 text-sm font-semibold">Priority Weak Topics</h2>
                  {(analytics?.weakTopics ?? []).length === 0 ? (
                    <p className="text-xs text-slate-500">
                      Weak-topic recommendations unlock after attempting at least 3 questions per topic.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {analytics!.weakTopics.map((wt) => (
                        <div
                          key={wt.topicId}
                          className="flex items-center justify-between rounded-xl border border-slate-100 px-3.5 py-2.5 text-xs dark:border-slate-800"
                        >
                          <div>
                            <div className="font-semibold">{wt.topicName}</div>
                            <div className="text-[11px] text-slate-500">
                              {wt.subjectName} • {wt.chapterName}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="tabular-nums font-medium">{wt.accuracyPercent}%</span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                wt.priority === 'HIGH'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                              }`}
                            >
                              {wt.priority}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                  <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
                    <Megaphone className="h-4 w-4 text-baby-500" />
                    Batch Announcements &amp; Recent Tests
                  </h2>
                  <div className="space-y-2.5">
                    {announcements.slice(0, 3).map((ann) => (
                      <div key={ann.id} className="rounded-xl bg-baby-50/70 p-3 text-xs dark:bg-slate-800/70">
                        <div className="font-semibold text-slate-900 dark:text-white">{ann.title}</div>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-300">{ann.body}</p>
                      </div>
                    ))}
                    {(progress?.recentResults ?? []).slice(0, 3).map((res) => (
                      <Link
                        key={res.id}
                        href={`/exams/${res.attempt_id}`}
                        className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-xs hover:border-baby-300 dark:border-slate-800"
                      >
                        <span className="font-medium">{res.tests?.title || 'CBT Exam'}</span>
                        <span className="font-semibold text-baby-600 dark:text-baby-400">
                          {res.total_score}/{res.max_score} ({res.accuracy_percent}%)
                        </span>
                      </Link>
                    ))}
                    {announcements.length === 0 && (progress?.recentResults?.length ?? 0) === 0 && (
                      <p className="text-xs text-slate-500">No announcements or exam results yet.</p>
                    )}
                  </div>
                </section>
              </div>
            </>
          ) : tab === 'library' ? (
            <div className="space-y-6">
              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <BookOpen className="h-5 w-5 text-baby-500" />
                  Protected Study Notes &amp; Test Series Entitlements
                </h2>
                {entitlements.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
                    No active entitlements yet. Browse <Link href="/notes" className="text-baby-600 underline">Notes</Link> or{' '}
                    <Link href="/tests" className="text-baby-600 underline">Test Series</Link>.
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {entitlements.map((ent) => {
                      const isExpired = ent.status !== 'ACTIVE' || new Date(ent.expires_at) <= new Date();
                      return (
                        <div
                          key={ent.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div>
                            <div className="text-sm font-semibold">{ent.products?.title || ent.product_type}</div>
                            <div className="mt-0.5 text-xs text-slate-500">
                              {isExpired ? 'EXPIRED / REVOKED' : 'ACTIVE'} • Expires{' '}
                              {new Date(ent.expires_at).toLocaleDateString()}
                            </div>
                          </div>
                          {ent.product_type === 'NOTE' && !isExpired && (
                            <Link
                              href={`/viewer/${ent.purchase_id}`}
                              className="rounded-xl bg-baby-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-baby-600"
                            >
                              Open PDF Viewer
                            </Link>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="space-y-3">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <GraduationCap className="h-5 w-5 text-baby-500" />
                  Enrolled Courses
                </h2>
                {(progress?.enrollments ?? []).length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
                    No active course enrollments. Explore <Link href="/courses" className="text-baby-600 underline">Courses</Link>.
                  </div>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {progress!.enrollments.map((enr) => {
                      const cProg = (progress?.courseProgress ?? []).find(
                        (cp) => cp.courseId === enr.course_id
                      );
                      const pct = cProg?.percentComplete ?? 0;
                      return (
                        <Link
                          key={enr.id}
                          href={`/courses/${enr.course_id}`}
                          className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className="h-14 w-20 shrink-0 overflow-hidden rounded-xl bg-slate-900">
                                <MediaThumbnail
                                  src={enr.courses?.thumbnail_url}
                                  alt={enr.courses?.title || 'Enrolled Course'}
                                  className="h-full w-full object-cover"
                                  fallback={
                                    <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-slate-900 to-sky-800 text-sky-300">
                                      <GraduationCap className="h-5 w-5" />
                                    </div>
                                  }
                                />
                              </div>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold">
                                  {enr.courses?.title || 'Enrolled Course'}
                                </div>
                                <div className="text-xs text-slate-500">
                                  Valid until {new Date(enr.expires_at).toLocaleDateString()}
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 text-xs font-semibold text-baby-600 dark:text-baby-400">
                              Resume &rarr;
                            </span>
                          </div>
                          {cProg && cProg.totalLessons > 0 && (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500">
                                <span>
                                  Syllabus: {cProg.completedLessons}/{cProg.totalLessons} lessons
                                </span>
                                <span className="font-bold tabular-nums text-baby-600 dark:text-baby-400">
                                  {pct}%
                                </span>
                              </div>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-100 dark:bg-slate-800">
                                <div
                                  className="h-full rounded-full bg-gradient-to-r from-baby-500 to-baby-600"
                                  style={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }}
                                />
                              </div>
                            </div>
                          )}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          ) : tab === 'mistakes' ? (
            <MistakeNotebookTab
              mistakes={mistakes}
              bookmarkedQuestionIds={
                new Set(
                  bookmarks
                    .filter((b) => b.bookmark_type === 'QUESTION')
                    .map((b) => b.reference_id)
                )
              }
              onBookmarkChanged={() => void loadDashboard(true)}
            />
          ) : tab === 'saved' ? (
            <SavedBookmarksTab
              bookmarks={bookmarks}
              onRemoved={(removedId) =>
                setBookmarks((prev) => prev.filter((b) => b.id !== removedId))
              }
            />
          ) : tab === 'assignments' ? (
            <AssignmentsTab assignments={assignments} onSubmitted={() => loadDashboard(true)} />
          ) : tab === 'payments' ? (
            <PaymentsTab payments={payments} onUpdated={() => loadDashboard(true)} />
          ) : tab === 'notifications' ? (
            <div className="space-y-3">
              {notifications.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
                  You have no notifications.
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`flex items-start justify-between gap-3 rounded-2xl border p-4 ${
                      n.is_read
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        : 'border-baby-300 bg-baby-50/70 dark:border-baby-700/60 dark:bg-slate-900'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-baby-600 dark:text-baby-400">
                        {n.category}
                      </div>
                      <div className="mt-0.5 text-sm font-semibold">{n.title}</div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                      {n.action_url && n.action_url.startsWith('/') && (
                        <Link
                          href={n.action_url}
                          onClick={() => {
                            if (!n.is_read) void markNotificationRead(n.id);
                          }}
                          className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-baby-600 hover:underline dark:text-baby-400"
                        >
                          Open →
                        </Link>
                      )}
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void markNotificationRead(n.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Mark read
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          ) : tab === 'chat' ? (
            <StudentChatPanel
              onUnreadCleared={() => setChatUnread(0)}
              onBack={() => setTab('overview')}
            />
          ) : (
            <SecurityProfileTab
              profile={profile}
              activeDevice={activeDevice}
              devices={devices}
              onRegisterDevice={async (label) => {
                await registerDevice(label);
                await loadDashboard(true);
              }}
              onProfileUpdated={async () => {
                await refreshMe(true);
                await loadDashboard(true);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
