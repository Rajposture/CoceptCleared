'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  BellRing,
  Check,
  CreditCard,
  FileText,
  GraduationCap,
  HardDrive,
  MessageSquare,
  RefreshCw,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Trophy,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, cachedApiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { CountUpNumber } from '@/components/motion/MotionPrimitives';
import { AdminCoursesTab } from '@/components/admin/AdminCoursesTab';
import { AdminTestsTab } from '@/components/admin/AdminTestsTab';
import { AdminChatPanel } from '@/components/admin/AdminChatPanel';

type AdminTab = 'overview' | 'courses' | 'tests' | 'notes' | 'payments' | 'chat' | 'students' | 'security';

interface OverviewStats {
  totalStudents: number;
  activeCourses: number;
  publishedNotes: number;
  pendingPayments: number;
  totalRevenueInr: number;
  totalAttempts: number;
  unresolvedSecurityEvents: number;
}

interface AdminPaymentRow {
  id: string;
  order_number: string;
  final_amount_inr: number;
  utr_number: string | null;
  status: string;
  profiles?: { full_name: string; email: string } | null;
  products?: { title: string } | null;
}

interface AdminStudentRow {
  id: string;
  full_name: string;
  email: string;
  status: 'ACTIVE' | 'SUSPENDED';
  devices?: Array<{ id: string; device_label: string; is_active: boolean }>;
}

interface AdminNoteRow {
  id: string;
  title: string;
  is_free: boolean;
  access_mode: string;
  page_count: number;
  current_version: number;
  status: string;
}

interface AuditLogRow {
  id: string;
  action: string;
  entity_type: string;
  actor_role: string | null;
  created_at: string;
}

interface SecurityEventRow {
  id: string;
  event_type: string;
  severity: string;
  description: string;
  resolved: boolean;
  created_at: string;
}

interface OptionItem {
  id: string;
  name: string;
  programme_id?: string | null;
}

interface StorageStats {
  quotaLimitBytes: number;
  totalBytes: number;
  usagePercent: number;
  reclaimableBytes: number;
  reclaimableFiles: number;
  generatedTtlHours: number;
  buckets: {
    masters: { files: number; bytes: number };
    generated: { files: number; bytes: number };
    temp: { files: number; bytes: number };
  };
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminConsolePage() {
  const { profile, loading: authLoading } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [payments, setPayments] = useState<AdminPaymentRow[]>([]);
  const [students, setStudents] = useState<AdminStudentRow[]>([]);
  const [notes, setNotes] = useState<AdminNoteRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [securityEvents, setSecurityEvents] = useState<SecurityEventRow[]>([]);
  const [programmes, setProgrammes] = useState<OptionItem[]>([]);
  const [subjects, setSubjects] = useState<OptionItem[]>([]);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [chatUnread, setChatUnread] = useState(0);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [merchantUpiId, setMerchantUpiId] = useState('conceptcleared@okaxis');
  const [merchantName, setMerchantName] = useState('ConceptCleared Education');
  const [savingUpi, setSavingUpi] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Master PDF upload state
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapters, setChapters] = useState<OptionItem[]>([]);
  const [chapterId, setChapterId] = useState('');
  const [newChapterName, setNewChapterName] = useState('');
  const [creatingChapter, setCreatingChapter] = useState(false);
  const [isFree, setIsFree] = useState(false);
  const [accessMode, setAccessMode] = useState<'WATERMARKED_DOWNLOAD' | 'VIEW_ONLY'>('WATERMARKED_DOWNLOAD');
  const [priceInr, setPriceInr] = useState('199');
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [ov, pay, stu, nRes, aud, sec, prog, subj, settingsRes, storageRes, chatUnreadRes] = await Promise.all([
        apiRequest<OverviewStats>('/admin/overview', { auth: true }),
        apiRequest<AdminPaymentRow[]>('/admin/payments', { auth: true }),
        apiRequest<AdminStudentRow[]>('/admin/students', { auth: true }),
        apiRequest<AdminNoteRow[]>('/notes?limit=50'),
        apiRequest<AuditLogRow[]>('/admin/audit-logs', { auth: true }),
        apiRequest<SecurityEventRow[]>('/admin/security-events', { auth: true }),
        cachedApiRequest<OptionItem[]>('/academics/programmes', { ttlMs: 15 * 60_000 }),
        cachedApiRequest<OptionItem[]>('/academics/subjects', { ttlMs: 15 * 60_000 }),
        apiRequest<Array<{ key: string; value: { upiId?: string; merchantName?: string } }>>('/admin/settings', {
          auth: true,
        }),
        apiRequest<StorageStats>('/admin/storage/stats', { auth: true }),
        apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true }).catch(() => ({
          data: { unreadCount: 0 },
        })),
      ]);
      setOverview(ov.data);
      setChatUnread(chatUnreadRes.data.unreadCount);
      setPayments(pay.data);
      setStudents(stu.data);
      setNotes(nRes.data);
      setAuditLogs(aud.data.slice(0, 20));
      setSecurityEvents(sec.data.slice(0, 20));
      setProgrammes(prog.data);
      setSubjects(subj.data);
      setStorageStats(storageRes.data);
      const upiSetting = settingsRes.data.find((s) => s.key === 'merchant_upi');
      if (upiSetting?.value?.upiId) setMerchantUpiId(upiSetting.value.upiId);
      if (upiSetting?.value?.merchantName) setMerchantName(upiSetting.value.merchantName);
      if (prog.data[0]) setProgrammeId((prev) => prev || prog.data[0].id);
      if (subj.data[0]) setSubjectId((prev) => prev || subj.data[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load admin console');
    }
  }, []);

  useEffect(() => {
    if (profile?.role === 'ADMIN') {
      void loadData();
    }
  }, [profile, loadData]);

  const filteredSubjects = React.useMemo(() => {
    if (!programmeId) return subjects;
    const matched = subjects.filter((s) => s.programme_id === programmeId);
    return matched.length > 0 ? matched : subjects;
  }, [programmeId, subjects]);

  useEffect(() => {
    if (filteredSubjects.length > 0 && !filteredSubjects.some((s) => s.id === subjectId)) {
      setSubjectId(filteredSubjects[0].id);
    }
  }, [filteredSubjects, subjectId]);

  useEffect(() => {
    if (!subjectId) {
      setChapters([]);
      setChapterId('');
      return;
    }
    apiRequest<OptionItem[]>(`/academics/chapters?subjectId=${encodeURIComponent(subjectId)}`)
      .then((res) => {
        setChapters(res.data ?? []);
        setChapterId((prev) => ((res.data ?? []).some((c) => c.id === prev) ? prev : ''));
      })
      .catch(() => setChapters([]));
  }, [subjectId]);

  // Keep Admin Chat unread badge fresh while managing other admin tabs
  useEffect(() => {
    if (!profile || profile.role !== 'ADMIN' || tab === 'chat') return;
    const id = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      void apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true })
        .then((res) => setChatUnread(res.data.unreadCount))
        .catch(() => undefined);
    }, 20_000);
    return () => window.clearInterval(id);
  }, [profile, tab]);

  if (authLoading) {
    return <div className="h-48 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />;
  }

  if (!profile || profile.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
        <div className="font-semibold">Administrator access required</div>
        <p className="mt-1 text-xs">
          Your current account ({profile?.email || 'not signed in'}) does not have the `ADMIN` role. Promote your
          profile in Supabase SQL Editor and sign in again.
        </p>
      </div>
    );
  }

  const handleVerifyPayment = async (order: AdminPaymentRow) => {
    setError(null);
    try {
      await apiRequest(`/admin/payments/${order.id}/verify`, {
        method: 'POST',
        auth: true,
        body: { verifiedAmountInr: order.final_amount_inr },
      });
      setStatusMsg(`Approved order ${order.order_number}`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Verification failed');
    }
  };

  const handleRejectPayment = async (order: AdminPaymentRow) => {
    setError(null);
    try {
      await apiRequest(`/admin/payments/${order.id}/reject`, {
        method: 'POST',
        auth: true,
        body: { rejectionReason: 'UTR mismatch during bank reconciliation' },
      });
      setStatusMsg(`Rejected order ${order.order_number}`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Rejection failed');
    }
  };

  const handleResetDevice = async (studentId: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/students/${studentId}/reset-device`, {
        method: 'POST',
        auth: true,
        body: { reason: 'Admin console reset' },
      });
      setStatusMsg('Student active device binding cleared.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Device reset failed');
    }
  };

  const handleToggleStudentStatus = async (stu: AdminStudentRow) => {
    const nextStatus = stu.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setError(null);
    try {
      await apiRequest(`/admin/students/${stu.id}/status`, {
        method: 'PATCH',
        auth: true,
        body: { status: nextStatus, reason: nextStatus === 'SUSPENDED' ? 'Suspended from Admin Console' : undefined },
      });
      setStatusMsg(`Updated ${stu.email} to ${nextStatus}`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update student status');
    }
  };

  const handleCreateChapter = async () => {
    const trimmed = newChapterName.trim();
    if (!subjectId || trimmed.length < 2) return;
    setCreatingChapter(true);
    setError(null);
    try {
      const created = await apiRequest<OptionItem>('/admin/chapters', {
        method: 'POST',
        auth: true,
        body: {
          subjectId,
          chapterNumber: chapters.length + 1,
          name: trimmed,
          slug: `${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
        },
      });
      setChapters((prev) => [...prev, created.data]);
      setChapterId(created.data.id);
      setNewChapterName('');
      setStatusMsg(`Chapter folder "${trimmed}" created and selected.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to create chapter');
    } finally {
      setCreatingChapter(false);
    }
  };

  const handleUploadNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pdfFile) return;
    setError(null);
    setStatusMsg(null);
    try {
      const form = new FormData();
      form.append('pdfFile', pdfFile);
      form.append('programmeId', programmeId);
      form.append('subjectId', subjectId);
      if (chapterId) form.append('chapterId', chapterId);
      form.append('title', title);
      form.append('slug', slug || title.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
      form.append('isFree', String(isFree));
      form.append('accessMode', accessMode);
      form.append('priceInr', isFree ? '0' : priceInr);
      form.append('mrpInr', isFree ? '0' : priceInr);
      form.append('status', 'PUBLISHED');

      await apiRequest('/admin/notes', {
        method: 'POST',
        auth: true,
        body: form,
      });
      setTitle('');
      setSlug('');
      setPdfFile(null);
      setStatusMsg('Master PDF uploaded to private Supabase Storage and published.');
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Upload failed');
    }
  };

  const handleDeleteNote = async (noteId: string, noteTitle: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/notes/${noteId}`, { method: 'DELETE', auth: true });
      setStatusMsg(`Deleted storage files and archived "${noteTitle}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete failed');
    }
  };

  const handleSaveUpiSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingUpi(true);
    setError(null);
    setStatusMsg(null);
    try {
      await apiRequest('/admin/settings/merchant_upi', {
        method: 'PUT',
        auth: true,
        body: {
          value: {
            upiId: merchantUpiId.trim(),
            merchantName: merchantName.trim(),
          },
          description: 'Merchant UPI ID & display name for student checkout QR codes',
        },
      });
      setStatusMsg(`Updated Merchant UPI ID to ${merchantUpiId.trim()}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save UPI settings');
    } finally {
      setSavingUpi(false);
    }
  };

  const handleSmartCleanup = async (forceAllGenerated: boolean) => {
    setCleaningStorage(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{
        purgedGeneratedFiles: number;
        purgedTempFiles: number;
        stats: StorageStats;
      }>('/admin/storage/cleanup', {
        method: 'POST',
        auth: true,
        body: { forceAllGenerated },
      });
      setStorageStats(res.data.stats);
      setStatusMsg(res.message || 'Smart storage cleanup completed.');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Storage cleanup failed');
    } finally {
      setCleaningStorage(false);
    }
  };

  const pendingReviewCount = payments.filter(
    (p) => p.status === 'UNDER_REVIEW' || p.status === 'PENDING_PAYMENT'
  ).length;

  const tabs: Array<{
    id: AdminTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Overview', shortLabel: 'Overview', icon: Activity },
    { id: 'courses', label: 'Courses', shortLabel: 'Courses', icon: GraduationCap },
    { id: 'tests', label: 'CBT Tests', shortLabel: 'Tests', icon: Trophy },
    { id: 'notes', label: 'Master PDFs', shortLabel: 'PDFs', icon: FileText },
    { id: 'payments', label: 'UPI Payments', shortLabel: 'Payments', icon: CreditCard, badge: pendingReviewCount },
    { id: 'chat', label: 'Student Chat', shortLabel: 'Chat', icon: MessageSquare, badge: chatUnread },
    { id: 'students', label: 'Students & Devices', shortLabel: 'Students', icon: Users },
    { id: 'security', label: 'Audit & Security', shortLabel: 'Security', icon: ShieldAlert },
  ];

  const activeAdminTab = tabs.find((t) => t.id === tab) ?? tabs[0];

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Mobile Native Android Sub-Screen Top Bar (shown when drilled into Courses/Tests/PDFs/Payments/Students/Security) */}
      {tab !== 'overview' && tab !== 'chat' && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-white px-3 py-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 md:hidden">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className="inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-xs font-semibold text-baby-600 active:bg-baby-50 dark:text-baby-400"
          >
            <ArrowLeft className="h-4 w-4" />
            Admin
          </button>
          <span className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
            {activeAdminTab.label}
          </span>
          <button
            type="button"
            onClick={() => void loadData()}
            aria-label="Refresh data"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 active:bg-slate-100 dark:text-slate-300 dark:active:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Desktop Header + Mobile Overview Compact Header */}
      <div
        className={`flex items-center justify-between gap-3 sm:gap-4 ${
          tab !== 'overview' ? 'hidden md:flex' : 'flex'
        }`}
      >
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-lg font-bold sm:text-2xl">
            <ShieldCheck className="h-5 w-5 shrink-0 text-baby-500 sm:h-6 sm:w-6" />
            Admin Console
          </h1>
          <p className="hidden text-xs text-slate-500 sm:block sm:text-sm">
            Private Supabase Storage PDFs, instant UPI ledger, real-time student chat, device controls, and audit logs.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Refresh Data</span>
        </button>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
          {statusMsg}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {pendingReviewCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          <div className="flex items-center gap-2.5">
            <BellRing className="h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>{pendingReviewCount}</strong> student UPI payment{pendingReviewCount > 1 ? 's' : ''} submitted
              with UTR and waiting for verification.
            </span>
          </div>
          {tab !== 'payments' && (
            <button
              type="button"
              onClick={() => setTab('payments')}
              className="rounded-xl bg-amber-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700"
            >
              Review Pending Payments
            </button>
          )}
        </div>
      )}

      {/* Mobile: Native Android 4x2 App Launcher Grid (shown ONLY on Overview so sub-screens get 100% height) */}
      {tab === 'overview' && (
        <div className="grid grid-cols-4 gap-2 md:hidden">
          {tabs.filter((t) => t.id !== 'overview').map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="relative flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white px-1.5 py-3 text-[11px] font-semibold text-slate-800 shadow-2xs transition active:scale-[0.96] dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-baby-950/60 dark:text-baby-300">
                  <Icon className="h-4 w-4 shrink-0" />
                </span>
                <span className="truncate">{t.shortLabel}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Desktop: Single-row pill navigation */}
      <div className="hidden flex-wrap gap-1.5 md:flex">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                active
                  ? 'bg-baby-500 text-white shadow-sm'
                  : 'bg-white text-slate-700 hover:bg-baby-50 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
              {t.badge !== undefined && t.badge > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-500 text-white'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {tab === 'overview' && overview && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <SpotlightCard className="p-5">
              <div className="text-xs text-slate-500">Total Students</div>
              <div className="mt-1 text-2xl font-bold">
                <CountUpNumber value={overview.totalStudents} />
              </div>
            </SpotlightCard>
            <SpotlightCard className="p-5">
              <div className="text-xs text-slate-500">Pending UPI Review</div>
              <div className="mt-1 text-2xl font-bold">
                <CountUpNumber value={overview.pendingPayments} />
              </div>
            </SpotlightCard>
            <SpotlightCard className="p-5">
              <div className="text-xs text-slate-500">Approved Revenue</div>
              <div className="mt-1 text-2xl font-bold">
                <CountUpNumber value={overview.totalRevenueInr} prefix="₹" />
              </div>
            </SpotlightCard>
            <SpotlightCard className="p-5">
              <div className="text-xs text-slate-500">Published Notes / Courses</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">
                {overview.publishedNotes} / {overview.activeCourses}
              </div>
            </SpotlightCard>
          </div>

          {storageStats && (
            <SpotlightCard className="p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <HardDrive className="h-4 w-4 text-baby-500" />
                    Smart Storage Manager (Supabase Free 1 GB)
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Used <strong>{formatMb(storageStats.totalBytes)}</strong> of 1,024 MB ({storageStats.usagePercent}%)
                    • Auto-clean runs every 30 min (generated PDFs expire in {storageStats.generatedTtlHours}h and
                    regenerate on demand).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={cleaningStorage}
                    onClick={() => void handleSmartCleanup(false)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-baby-300 bg-baby-50 px-3.5 py-2 text-xs font-semibold text-baby-700 hover:bg-baby-100 disabled:opacity-50 dark:border-baby-700 dark:bg-baby-700/20 dark:text-baby-300"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {cleaningStorage ? 'Cleaning...' : `Clean Expired (${storageStats.reclaimableFiles})`}
                  </button>
                  <button
                    type="button"
                    disabled={cleaningStorage || storageStats.buckets.generated.files === 0}
                    onClick={() => void handleSmartCleanup(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Purge All Cached Copies ({storageStats.buckets.generated.files})
                  </button>
                </div>
              </div>

              <div className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${
                    storageStats.usagePercent > 80
                      ? 'bg-red-500'
                      : storageStats.usagePercent > 55
                        ? 'bg-amber-500'
                        : 'bg-gradient-to-r from-baby-400 to-baby-600'
                  }`}
                  style={{ width: `${Math.max(1, Math.min(100, storageStats.usagePercent))}%` }}
                />
              </div>

              <div className="mt-4 grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-slate-500">Master PDFs (Protected)</div>
                  <div className="mt-0.5 font-semibold">
                    {storageStats.buckets.masters.files} files • {formatMb(storageStats.buckets.masters.bytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-slate-500">Generated Copies (Reclaimable)</div>
                  <div className="mt-0.5 font-semibold">
                    {storageStats.buckets.generated.files} files • {formatMb(storageStats.buckets.generated.bytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="text-slate-500">Temp Files (Auto-Purged)</div>
                  <div className="mt-0.5 font-semibold">
                    {storageStats.buckets.temp.files} files • {formatMb(storageStats.buckets.temp.bytes)}
                  </div>
                </div>
              </div>
            </SpotlightCard>
          )}
        </div>
      )}

      {tab === 'courses' && (
        <AdminCoursesTab
          programmes={programmes}
          subjects={subjects}
          onSuccess={(msg) => {
            setError(null);
            setStatusMsg(msg);
            void loadData();
          }}
          onError={(msg) => {
            setStatusMsg(null);
            setError(msg);
          }}
        />
      )}

      {tab === 'tests' && (
        <AdminTestsTab
          programmes={programmes}
          subjects={subjects}
          onSuccess={(msg) => {
            setError(null);
            setStatusMsg(msg);
            void loadData();
          }}
          onError={(msg) => {
            setStatusMsg(null);
            setError(msg);
          }}
        />
      )}

      {tab === 'notes' && (
        <div className="space-y-6">
          <form
            onSubmit={handleUploadNote}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Upload className="h-5 w-5 text-baby-500" />
              Upload Master PDF to Private Supabase Storage
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Note title (e.g. Rotational Motion Formula Sheet)"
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
                value={programmeId}
                onChange={(e) => setProgrammeId(e.target.value)}
                required
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select Programme</option>
                {programmes.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                required
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Select Subject</option>
                {filteredSubjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <select
                value={chapterId}
                onChange={(e) => setChapterId(e.target.value)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Standalone PDF (No Folder — shows directly)</option>
                {chapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newChapterName}
                  onChange={(e) => setNewChapterName(e.target.value)}
                  placeholder="Or create new chapter (e.g. Limits)"
                  className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="button"
                  disabled={creatingChapter || !subjectId || newChapterName.trim().length < 2}
                  onClick={() => void handleCreateChapter()}
                  className="shrink-0 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
                >
                  {creatingChapter ? 'Adding...' : '+ Chapter'}
                </button>
              </div>
              <select
                value={accessMode}
                onChange={(e) => setAccessMode(e.target.value as typeof accessMode)}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="WATERMARKED_DOWNLOAD">Watermarked + AES-256 Download</option>
                <option value="VIEW_ONLY">Strict Browser View-Only</option>
              </select>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={isFree} onChange={(e) => setIsFree(e.target.checked)} />
                  Free Note
                </label>
                {!isFree && (
                  <input
                    type="number"
                    value={priceInr}
                    onChange={(e) => setPriceInr(e.target.value)}
                    placeholder="Price INR"
                    className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                )}
              </div>
              <input
                type="file"
                accept="application/pdf"
                required
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                className="text-sm md:col-span-2"
              />
            </div>
            <button
              type="submit"
              className="rounded-xl bg-baby-500 px-5 py-2 text-sm font-semibold text-white hover:bg-baby-600"
            >
              Upload &amp; Publish Note
            </button>
          </form>

          <div className="space-y-2">
            {notes.map((n) => (
              <div
                key={n.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="text-sm font-semibold">{n.title}</div>
                  <div className="text-slate-500">
                    v{n.current_version} • {n.access_mode} • {n.is_free ? 'Free' : 'Paid'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteNote(n.id, n.title)}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50 dark:border-red-900/50 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete &amp; Archive
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveUpiSettings}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Merchant UPI Scanner Settings</h2>
                <p className="text-xs text-slate-500">
                  All new student UPI checkout QR codes will use this UPI ID and display name.
                </p>
              </div>
              <button
                type="submit"
                disabled={savingUpi}
                className="inline-flex items-center gap-1.5 rounded-xl bg-baby-500 px-4 py-2 text-xs font-semibold text-white hover:bg-baby-600 disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" />
                {savingUpi ? 'Saving...' : 'Save UPI ID'}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Merchant UPI ID</label>
                <input
                  type="text"
                  required
                  value={merchantUpiId}
                  onChange={(e) => setMerchantUpiId(e.target.value)}
                  placeholder="yourname@okaxis"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Merchant Display Name</label>
                <input
                  type="text"
                  required
                  value={merchantName}
                  onChange={(e) => setMerchantName(e.target.value)}
                  placeholder="ConceptCleared Education"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>
          </form>

          <div className="space-y-2">
          {payments.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
              No payment orders yet.
            </div>
          ) : (
            payments.map((ord) => (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="text-sm font-semibold">
                    {ord.order_number} • ₹{ord.final_amount_inr}
                  </div>
                  <div className="text-slate-500">
                    {ord.profiles?.email} • UTR: {ord.utr_number || 'Pending'} • {ord.status}
                  </div>
                </div>
                {(ord.status === 'UNDER_REVIEW' || ord.status === 'PENDING_PAYMENT') && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleVerifyPayment(ord)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 font-semibold text-white hover:bg-emerald-500"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve &amp; Unlock
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRejectPayment(ord)}
                      className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-500"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
                {ord.status === 'APPROVED' && (
                  <button
                    type="button"
                    onClick={() => void handleRejectPayment(ord)}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300"
                  >
                    <X className="h-3.5 w-3.5" />
                    Revoke Access
                  </button>
                )}
              </div>
            ))
          )}
          </div>
        </div>
      )}

      {tab === 'students' && (
        <div className="space-y-2">
          {students.map((stu) => {
            const activeDev = stu.devices?.find((d) => d.is_active);
            return (
              <div
                key={stu.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <div className="text-sm font-semibold">{stu.full_name}</div>
                  <div className="text-slate-500">
                    {stu.email} • Status: {stu.status} •{' '}
                    {activeDev ? `Device: ${activeDev.device_label}` : 'No active device'}
                  </div>
                </div>
                <div className="flex gap-2">
                  {activeDev && (
                    <button
                      type="button"
                      onClick={() => void handleResetDevice(stu.id)}
                      className="rounded-lg border border-amber-300 px-3 py-1.5 font-semibold text-amber-700 dark:border-amber-700 dark:text-amber-300"
                    >
                      Reset Device
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleToggleStudentStatus(stu)}
                    className={`rounded-lg px-3 py-1.5 font-semibold ${
                      stu.status === 'ACTIVE'
                        ? 'border border-red-200 text-red-600 dark:border-red-900/50 dark:text-red-400'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {stu.status === 'ACTIVE' ? 'Suspend' : 'Activate'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'chat' && (
        <AdminChatPanel
          students={students}
          onUnreadChange={setChatUnread}
          onBack={() => setTab('overview')}
        />
      )}

      {tab === 'security' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Recent Audit Logs</h2>
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <span className="font-medium">{log.action}</span>
                <span className="text-slate-500">{new Date(log.created_at).toLocaleString()}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <h2 className="text-sm font-semibold">Security Events</h2>
            {securityEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{ev.event_type}</span>
                  <span>{ev.severity}</span>
                </div>
                <div className="mt-0.5 text-slate-500">{ev.description}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
