'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  BellRing,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CreditCard,
  ExternalLink,
  FileText,
  GraduationCap,
  HardDrive,
  HelpCircle,
  Layers,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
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
import { invalidateCache } from '@/lib/cache';
import { useAuth } from '@/lib/auth-context';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { CountUpNumber } from '@/components/motion/MotionPrimitives';
import { AdminCoursesTab } from '@/components/admin/AdminCoursesTab';
import { AdminTestsTab } from '@/components/admin/AdminTestsTab';
import { AdminChatPanel } from '@/components/admin/AdminChatPanel';
import { ThumbnailUploader } from '@/components/admin/ThumbnailUploader';
import { MediaThumbnail } from '@/components/MediaThumbnail';
import { AdminNoteEditPanel, type EditableNote } from '@/components/admin/AdminNoteEditPanel';
import {
  AdminContextHint,
  AdminGuidedTour,
  hasSeenAdminGuide,
} from '@/components/admin/AdminGuidedTour';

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

type AdminNoteRow = EditableNote;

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
  const [adminCourses, setAdminCourses] = useState<Array<{ id: string; title: string; status: string }>>([]);
  const [storageStats, setStorageStats] = useState<StorageStats | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [guideStep, setGuideStep] = useState(0);
  const [chatUnread, setChatUnread] = useState(0);
  const [cleaningStorage, setCleaningStorage] = useState(false);
  const [merchantUpiId, setMerchantUpiId] = useState('conceptcleared@okaxis');
  const [merchantName, setMerchantName] = useState('ConceptCleared Education');
  const [savingUpi, setSavingUpi] = useState(false);
  const [upiSettingsOpen, setUpiSettingsOpen] = useState(false);
  const [examCountdownOpen, setExamCountdownOpen] = useState(false);
  const [examTitleSetting, setExamTitleSetting] = useState('MHT-CET 2027');
  const [examDateSetting, setExamDateSetting] = useState('2027-04-18');
  const [examGoalSetting, setExamGoalSetting] = useState('99+ Percentile');
  const [savingExamCountdown, setSavingExamCountdown] = useState(false);
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'APPROVED' | 'PENDING' | 'REJECTED'>('ALL');
  const [paymentSearch, setPaymentSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [securitySubTab, setSecuritySubTab] = useState<'events' | 'audit'>('events');
  const [refreshing, setRefreshing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Master PDF upload state
  const [title, setTitle] = useState('');
  const [programmeId, setProgrammeId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [chapters, setChapters] = useState<OptionItem[]>([]);
  const [chapterId, setChapterId] = useState('');
  const [attachCourseId, setAttachCourseId] = useState('');
  const [newChapterName, setNewChapterName] = useState('');
  const [creatingChapter, setCreatingChapter] = useState(false);
  const [isFree, setIsFree] = useState(false);
  const [accessMode, setAccessMode] = useState<'WATERMARKED_DOWNLOAD' | 'VIEW_ONLY'>('WATERMARKED_DOWNLOAD');
  const [priceInr, setPriceInr] = useState('199');
  const [noteThumbnailUrl, setNoteThumbnailUrl] = useState<string | null>(null);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const requestedTab = new URLSearchParams(window.location.search).get('tab');
    if (
      requestedTab === 'overview' ||
      requestedTab === 'courses' ||
      requestedTab === 'tests' ||
      requestedTab === 'notes' ||
      requestedTab === 'payments' ||
      requestedTab === 'chat' ||
      requestedTab === 'students' ||
      requestedTab === 'security'
    ) {
      setTab(requestedTab);
    }
  }, []);

  const loadData = useCallback(async () => {
    setRefreshing(true);
    try {
      const [ov, pay, stu, nRes, crsRes, aud, sec, prog, subj, settingsRes, storageRes, chatUnreadRes] = await Promise.all([
        apiRequest<OverviewStats>('/admin/overview', { auth: true }),
        apiRequest<AdminPaymentRow[]>('/admin/payments', { auth: true }),
        apiRequest<AdminStudentRow[]>('/admin/students', { auth: true }),
        apiRequest<AdminNoteRow[]>('/admin/notes', { auth: true }).catch(() =>
          apiRequest<AdminNoteRow[]>('/notes?limit=100')
        ),
        apiRequest<Array<{ id: string; title: string; status: string }>>('/admin/courses', { auth: true }).catch(() =>
          apiRequest<Array<{ id: string; title: string; status: string }>>('/courses?limit=100').catch(() => ({
            data: [],
          }))
        ),
        apiRequest<AuditLogRow[]>('/admin/audit-logs', { auth: true }),
        apiRequest<SecurityEventRow[]>('/admin/security-events', { auth: true }),
        cachedApiRequest<OptionItem[]>('/academics/programmes', { ttlMs: 15 * 60_000 }),
        cachedApiRequest<OptionItem[]>('/academics/subjects', { ttlMs: 15 * 60_000 }),
        apiRequest<
          Array<{
            key: string;
            value: {
              upiId?: string;
              merchantName?: string;
              examTitle?: string;
              targetDate?: string;
              targetGoal?: string;
            };
          }>
        >('/admin/settings', {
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
      setAdminCourses(crsRes.data);
      setAuditLogs(aud.data.slice(0, 20));
      setSecurityEvents(sec.data.slice(0, 20));
      setProgrammes(prog.data);
      setSubjects(subj.data);
      setStorageStats(storageRes.data);
      const upiSetting = settingsRes.data.find((s) => s.key === 'merchant_upi');
      if (upiSetting?.value?.upiId) setMerchantUpiId(upiSetting.value.upiId);
      if (upiSetting?.value?.merchantName) setMerchantName(upiSetting.value.merchantName);
      const countdownSetting = settingsRes.data.find((s) => s.key === 'exam_countdown');
      if (countdownSetting?.value?.examTitle) setExamTitleSetting(countdownSetting.value.examTitle);
      if (countdownSetting?.value?.targetDate) {
        const parsedDate = countdownSetting.value.targetDate.slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(parsedDate)) setExamDateSetting(parsedDate);
      }
      if (countdownSetting?.value?.targetGoal) setExamGoalSetting(countdownSetting.value.targetGoal);
      if (prog.data[0]) setProgrammeId((prev) => prev || prog.data[0].id);
      if (subj.data[0]) setSubjectId((prev) => prev || subj.data[0].id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load admin console');
    } finally {
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (profile?.role === 'ADMIN') {
      void loadData();
      if (!hasSeenAdminGuide()) {
        setGuideStep(0);
        setGuideOpen(true);
      }
    }
  }, [profile, loadData]);

  const openGuideAt = useCallback((stepIdx: number) => {
    setGuideStep(stepIdx);
    setGuideOpen(true);
  }, []);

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

  const filteredPayments = React.useMemo(() => {
    const q = paymentSearch.trim().toLowerCase();
    return payments.filter((ord) => {
      if (paymentFilter === 'APPROVED' && ord.status !== 'APPROVED') return false;
      if (paymentFilter === 'PENDING' && ord.status !== 'UNDER_REVIEW' && ord.status !== 'PENDING_PAYMENT') {
        return false;
      }
      if (paymentFilter === 'REJECTED' && ord.status !== 'REJECTED' && ord.status !== 'EXPIRED') return false;
      if (!q) return true;
      return (
        ord.order_number.toLowerCase().includes(q) ||
        (ord.profiles?.email || '').toLowerCase().includes(q) ||
        (ord.profiles?.full_name || '').toLowerCase().includes(q) ||
        (ord.utr_number || '').toLowerCase().includes(q) ||
        (ord.products?.title || '').toLowerCase().includes(q)
      );
    });
  }, [payments, paymentFilter, paymentSearch]);

  const filteredStudents = React.useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.full_name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)
    );
  }, [students, studentSearch]);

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
      if (attachCourseId) form.append('courseId', attachCourseId);
      if (noteThumbnailUrl) form.append('thumbnailUrl', noteThumbnailUrl);
      form.append('title', title.trim());
      form.append(
        'slug',
        `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'study-pdf'}-${Date.now().toString(36)}`
      );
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
      invalidateCache('pub:');
      invalidateCache('auth:');
      const linkedCourse = adminCourses.find((c) => c.id === attachCourseId);
      setTitle('');
      setAttachCourseId('');
      setNoteThumbnailUrl(null);
      setPdfFile(null);
      setStatusMsg(
        linkedCourse
          ? `Master PDF uploaded & linked directly inside "${linkedCourse.title}" Content tab!`
          : 'Master PDF uploaded to private Supabase Storage and published.'
      );
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Upload failed');
    }
  };

  const handleDeleteNote = async (noteId: string, noteTitle: string) => {
    setError(null);
    try {
      await apiRequest(`/admin/notes/${noteId}`, { method: 'DELETE', auth: true });
      invalidateCache('pub:');
      invalidateCache('auth:');
      if (editingNoteId === noteId) setEditingNoteId(null);
      setStatusMsg(`Deleted storage files and archived "${noteTitle}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Delete failed');
    }
  };

  const handleSaveExamCountdown = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingExamCountdown(true);
    setError(null);
    setStatusMsg(null);
    try {
      await apiRequest('/admin/settings/exam_countdown', {
        method: 'PUT',
        auth: true,
        body: {
          value: {
            examTitle: examTitleSetting.trim() || 'MHT-CET 2027',
            targetDate: `${examDateSetting}T09:00:00+05:30`,
            targetGoal: examGoalSetting.trim() || '99+ Percentile',
          },
          description: 'Official target exam countdown displayed on student dashboard',
        },
      });
      invalidateCache('pub:');
      setStatusMsg(`Official exam countdown updated to ${examTitleSetting.trim()} (${examDateSetting}).`);
      setExamCountdownOpen(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to save exam countdown');
    } finally {
      setSavingExamCountdown(false);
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

  const isContentGroup = tab === 'notes' || tab === 'courses' || tab === 'tests';
  const isPeopleGroup = tab === 'students' || tab === 'security';

  const sidebarGroups: Array<{ label: string; ids: AdminTab[] }> = [
    { label: 'Operations', ids: ['overview', 'payments', 'chat'] },
    { label: 'Content Studio', ids: ['courses', 'notes', 'tests'] },
    { label: 'Trust & People', ids: ['students', 'security'] },
  ];

  return (
    <div className="space-y-4 pb-4 md:space-y-6 md:pb-6">
      {/* Desktop Header */}
      <div className="hidden items-center justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white/90 px-5 py-4 shadow-2xs backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/90 md:flex">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-baby-950/60 dark:text-baby-300">
              <ShieldCheck className="h-4.5 w-4.5" />
            </span>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              ConceptCleared Admin Workspace
            </h1>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Manage courses, cover thumbnails, protected PDFs, official exam countdown, UPI ledger &amp; live student chat.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => openGuideAt(0)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 transition hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Admin Guide
          </button>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <ExternalLink className="h-3.5 w-3.5 text-baby-500" />
            Student App
          </Link>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-slate-800 dark:bg-baby-600 dark:hover:bg-baby-500"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Sync Data
          </button>
        </div>
      </div>

      {/* Mobile Compact Header + Native Segmented Sub-Switchers */}
      <div className="space-y-2.5 md:hidden">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-baby-600 dark:text-baby-400">
              Operations
            </p>
            <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              {tab === 'overview'
                ? 'Admin Overview'
                : isContentGroup
                  ? 'Content Studio'
                  : tab === 'payments'
                    ? 'UPI Ledger'
                    : isPeopleGroup
                      ? 'Students & Security'
                      : 'Student Chat'}
            </h1>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => openGuideAt(0)}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-3 text-xs font-bold text-sky-700 shadow-2xs transition active:scale-95 dark:border-sky-800 dark:bg-sky-950/60 dark:text-sky-300"
            >
              <HelpCircle className="h-3.5 w-3.5" />
              Guide
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              aria-label="Refresh admin data"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-2xs transition active:scale-95 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Native 3-way Segmented Control for Content Studio */}
        {isContentGroup && (
          <div className="grid grid-cols-3 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
            {(
              [
                { id: 'notes', label: 'Master PDFs' },
                { id: 'courses', label: 'Courses' },
                { id: 'tests', label: 'CBT Tests' },
              ] as const
            ).map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => setTab(seg.id)}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  tab === seg.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {seg.label}
              </button>
            ))}
          </div>
        )}

        {/* Native 2-way Segmented Control for People & Security */}
        {isPeopleGroup && (
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
            {(
              [
                { id: 'students', label: `Students (${students.length})` },
                { id: 'security', label: 'Audit & Security' },
              ] as const
            ).map((seg) => (
              <button
                key={seg.id}
                type="button"
                onClick={() => setTab(seg.id)}
                className={`rounded-lg py-2 text-xs font-semibold transition ${
                  tab === seg.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {seg.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {statusMsg && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300 sm:text-sm">
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {error && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:text-sm">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="shrink-0 opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {pendingReviewCount > 0 && tab !== 'payments' && (
        <button
          type="button"
          onClick={() => {
            setPaymentFilter('PENDING');
            setTab('payments');
          }}
          className="flex w-full items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-left text-xs text-amber-900 transition active:scale-[0.99] dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <span className="flex items-center gap-2">
            <BellRing className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              <strong>{pendingReviewCount}</strong> pending UPI order{pendingReviewCount > 1 ? 's' : ''} to inspect
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-amber-600" />
        </button>
      )}

      {/* Tablet (md only): Single-row pill navigation */}
      <div className="hidden flex-wrap gap-1.5 md:flex lg:hidden">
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

      {/* Responsive Workspace Shell: Sticky Left Sidebar on Desktop (lg+), Full-Width Canvas on Mobile/Tablet */}
      <div className="grid gap-5 lg:grid-cols-[240px_1fr] lg:items-start lg:gap-6">
        <aside className="hidden lg:sticky lg:top-20 lg:flex lg:flex-col lg:gap-4">
          <div className="space-y-4 rounded-2xl border border-slate-200/85 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            {sidebarGroups.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="px-2.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                  {group.label}
                </div>
                {group.ids.map((id) => {
                  const t = tabs.find((item) => item.id === id);
                  if (!t) return null;
                  const Icon = t.icon;
                  const active = tab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTab(t.id)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold transition ${
                        active
                          ? 'bg-slate-900 text-white shadow-xs dark:bg-baby-600'
                          : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-slate-400'}`} />
                        <span className="truncate">{t.label}</span>
                      </span>
                      {t.badge !== undefined && t.badge > 0 && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                            active ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                          }`}
                        >
                          {t.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {storageStats && (
            <div className="rounded-2xl border border-slate-200/85 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                <span className="flex items-center gap-1.5">
                  <HardDrive className="h-3.5 w-3.5 text-baby-500" />
                  Storage Quota
                </span>
                <span className="tabular-nums text-slate-500">{storageStats.usagePercent}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-baby-400 to-baby-600"
                  style={{ width: `${Math.max(2, Math.min(100, storageStats.usagePercent))}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10px] text-slate-400 tabular-nums">
                {formatMb(storageStats.totalBytes)} / 1,024 MB used
              </p>
            </div>
          )}
        </aside>

        <div className="min-w-0 space-y-5">

      {tab === 'overview' && overview && (
        <div className="space-y-4 md:space-y-6">
          <AdminContextHint
            title="New here?"
            message="Follow our 60-second step-by-step walkthrough to publish courses with PDFs, manage UPI orders, and reply to students effortlessly."
            onOpenGuide={() => openGuideAt(0)}
          />
          {/* Mobile Stripe-Style Executive Revenue & Ops Card */}
          <div className="space-y-3 md:hidden">
            <div className="relative overflow-hidden rounded-3xl bg-slate-950 p-5 text-white shadow-lg ring-1 ring-white/10">
              <div className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-baby-500/20 blur-2xl" />
              <div className="relative flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-slate-400">
                  Total Revenue
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Instant UPI Active
                </span>
              </div>
              <div className="relative mt-2 text-3xl font-bold tracking-tight tabular-nums">
                <CountUpNumber value={overview.totalRevenueInr} prefix="₹" />
              </div>
              <p className="relative mt-0.5 text-[11px] text-slate-400">
                {payments.filter((p) => p.status === 'APPROVED').length} confirmed orders • Zero-wait auto unlock
              </p>

              <div className="relative mt-4 grid grid-cols-3 divide-x divide-white/10 border-t border-white/10 pt-3.5 text-center">
                <div>
                  <div className="text-base font-bold tabular-nums">{overview.totalStudents}</div>
                  <div className="text-[10px] text-slate-400">Students</div>
                </div>
                <div>
                  <div className="text-base font-bold tabular-nums">
                    {overview.publishedNotes + overview.activeCourses}
                  </div>
                  <div className="text-[10px] text-slate-400">Published</div>
                </div>
                <div>
                  <div className="text-base font-bold tabular-nums">{chatUnread}</div>
                  <div className="text-[10px] text-slate-400">Unread Chat</div>
                </div>
              </div>
            </div>

            {/* Compact 1-Tap Quick Actions Row */}
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: '+ PDF', tab: 'notes' as AdminTab, icon: FileText },
                { label: '+ Course', tab: 'courses' as AdminTab, icon: GraduationCap },
                { label: '+ Test', tab: 'tests' as AdminTab, icon: Trophy },
                { label: 'Inbox', tab: 'chat' as AdminTab, icon: MessageSquare, badge: chatUnread },
              ].map((qa) => {
                const Icon = qa.icon;
                return (
                  <button
                    key={qa.label}
                    type="button"
                    onClick={() => setTab(qa.tab)}
                    className="relative flex flex-col items-center justify-center gap-1 rounded-2xl border border-slate-200/80 bg-white py-2.5 text-[11px] font-semibold text-slate-800 shadow-2xs transition active:scale-95 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Icon className="h-4 w-4 text-baby-600 dark:text-baby-400" />
                    <span>{qa.label}</span>
                    {qa.badge !== undefined && qa.badge > 0 && (
                      <span className="absolute right-2 top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                        {qa.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Recent UPI Activity Snapshot on Mobile */}
            <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">Recent UPI Transactions</span>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-[11px] font-semibold text-baby-600 dark:text-baby-400"
                >
                  View all
                </button>
              </div>
              {payments.length === 0 ? (
                <p className="mt-2 text-xs text-slate-400">No UPI transactions yet.</p>
              ) : (
                <div className="mt-2.5 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {payments.slice(0, 3).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setTab('payments')}
                      className="flex w-full items-center justify-between gap-2 py-2 text-left"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {ord.products?.title || ord.order_number}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          {ord.profiles?.email} • {ord.utr_number ? `UTR ${ord.utr_number}` : ord.status}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                          ₹{ord.final_amount_inr}
                        </div>
                        <span
                          className={`text-[9px] font-bold uppercase ${
                            ord.status === 'APPROVED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ord.status === 'REJECTED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {ord.status === 'APPROVED' ? 'Unlocked' : ord.status.replace('_', ' ')}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Desktop 4-Column KPI Grid */}
          <div className="hidden grid-cols-2 gap-3 sm:gap-4 md:grid lg:grid-cols-4">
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

          {/* Desktop Quick Studio Actions + Recent UPI Transactions */}
          <div className="hidden gap-4 md:grid lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Quick Studio Actions</span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">Instant Publishing</span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: 'Add Course & Cover', desc: 'Upload 16:9 thumbnail', tab: 'courses' as AdminTab, icon: GraduationCap },
                  { label: 'Upload Master PDF', desc: 'Private watermarked', tab: 'notes' as AdminTab, icon: FileText },
                  { label: 'Create CBT Test', desc: 'Timed CET mock exam', tab: 'tests' as AdminTab, icon: Trophy },
                  { label: 'Student Inbox', desc: `${chatUnread} unread messages`, tab: 'chat' as AdminTab, icon: MessageSquare },
                ].map((qa) => {
                  const Icon = qa.icon;
                  return (
                    <button
                      key={qa.label}
                      type="button"
                      onClick={() => setTab(qa.tab)}
                      className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 text-left transition hover:border-baby-300 hover:bg-baby-50/40 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-baby-700"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-baby-600 shadow-2xs dark:bg-slate-900 dark:text-baby-400">
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-slate-900 dark:text-white">{qa.label}</div>
                        <div className="truncate text-[10px] text-slate-500">{qa.desc}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Recent UPI Orders</span>
                <button
                  type="button"
                  onClick={() => setTab('payments')}
                  className="text-xs font-semibold text-baby-600 hover:underline dark:text-baby-400"
                >
                  Open Ledger &rarr;
                </button>
              </div>
              {payments.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-400">No UPI transactions yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {payments.slice(0, 4).map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => setTab('payments')}
                      className="flex w-full items-center justify-between gap-2 py-2 text-left transition hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-slate-900 dark:text-white">
                          {ord.products?.title || ord.order_number}
                        </p>
                        <p className="truncate text-[10px] text-slate-500">
                          {ord.profiles?.email} • {ord.utr_number ? `UTR ${ord.utr_number}` : ord.status}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-xs font-bold tabular-nums">₹{ord.final_amount_inr}</div>
                        <span
                          className={`text-[9px] font-bold uppercase ${
                            ord.status === 'APPROVED'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : ord.status === 'REJECTED'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {ord.status === 'APPROVED' ? 'Unlocked' : ord.status.replace('_', ' ')}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Official Student Target Exam Countdown Control */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setExamCountdownOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-300">
                  <CalendarClock className="h-4.5 w-4.5" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    Student Dashboard Target Countdown
                  </div>
                  <div className="truncate text-[11px] text-slate-500">
                    {examTitleSetting} • Target Date: {examDateSetting} • Goal: {examGoalSetting}
                  </div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-baby-600 dark:text-baby-400">
                {examCountdownOpen ? 'Close' : 'Configure'}
                <ChevronDown className={`h-4 w-4 transition-transform ${examCountdownOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {examCountdownOpen && (
              <form
                onSubmit={handleSaveExamCountdown}
                className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Official Exam Name
                    </label>
                    <input
                      type="text"
                      required
                      value={examTitleSetting}
                      onChange={(e) => setExamTitleSetting(e.target.value)}
                      placeholder="MHT-CET 2027"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Official Exam Date
                    </label>
                    <input
                      type="date"
                      required
                      value={examDateSetting}
                      onChange={(e) => setExamDateSetting(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Default Motivation Goal
                    </label>
                    <input
                      type="text"
                      required
                      value={examGoalSetting}
                      onChange={(e) => setExamGoalSetting(e.target.value)}
                      placeholder="99+ Percentile"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingExamCountdown}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-600"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingExamCountdown ? 'Saving...' : 'Save Official Exam Countdown'}
                </button>
              </form>
            )}
          </div>

          {storageStats && (
            <SpotlightCard className="p-4 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold sm:text-sm">
                    <HardDrive className="h-4 w-4 text-baby-500" />
                    Storage Health (Free 1 GB)
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 sm:text-xs">
                    <strong>{formatMb(storageStats.totalBytes)}</strong> / 1,024 MB ({storageStats.usagePercent}%) •
                    Auto-purge every {storageStats.generatedTtlHours}h
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    disabled={cleaningStorage}
                    onClick={() => void handleSmartCleanup(false)}
                    className="inline-flex items-center gap-1 rounded-xl border border-baby-300 bg-baby-50 px-3 py-1.5 text-[11px] font-semibold text-baby-700 hover:bg-baby-100 disabled:opacity-50 dark:border-baby-700 dark:bg-baby-700/20 dark:text-baby-300 sm:px-3.5 sm:py-2 sm:text-xs"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {cleaningStorage ? 'Cleaning...' : `Clean (${storageStats.reclaimableFiles})`}
                  </button>
                  <button
                    type="button"
                    disabled={cleaningStorage || storageStats.buckets.generated.files === 0}
                    onClick={() => void handleSmartCleanup(true)}
                    className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-baby-600 sm:px-3.5 sm:py-2 sm:text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Purge Cache ({storageStats.buckets.generated.files})
                  </button>
                </div>
              </div>

              <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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

              <div className="mt-3 grid grid-cols-3 gap-2 text-[11px] sm:gap-3 sm:text-xs">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3">
                  <div className="truncate text-slate-500">Masters</div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {storageStats.buckets.masters.files} • {formatMb(storageStats.buckets.masters.bytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3">
                  <div className="truncate text-slate-500">Cached</div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {storageStats.buckets.generated.files} • {formatMb(storageStats.buckets.generated.bytes)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/60 sm:p-3">
                  <div className="truncate text-slate-500">Chat / Temp</div>
                  <div className="mt-0.5 font-semibold tabular-nums">
                    {storageStats.buckets.temp.files} • {formatMb(storageStats.buckets.temp.bytes)}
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
          allNotes={notes}
          onOpenGuide={() => openGuideAt(1)}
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
        <div className="space-y-5">
          <AdminContextHint
            title="Master PDFs Tip"
            message="Publish standalone PDFs directly in the Student Store, or select a Course below to also include this PDF inside that Course's Content tab."
            onOpenGuide={() => openGuideAt(2)}
          />
          <form
            onSubmit={handleUploadNote}
            className="space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="flex items-center gap-2 text-sm font-bold sm:text-base">
                  <Upload className="h-4 w-4 text-baby-500 sm:h-5 sm:w-5" />
                  Publish Protected Master PDF
                </h2>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Stored privately in Supabase Storage • Automatically stamped per student
                </p>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  PDF Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Rotational Motion Formula Sheet"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Also Include Inside a Course? (Optional)
                </label>
                <select
                  value={attachCourseId}
                  onChange={(e) => setAttachCourseId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Standalone Study PDF only (Not inside a course)</option>
                  {adminCourses.map((c) => (
                    <option key={c.id} value={c.id}>
                      Attach to Course: {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Programme *
                </label>
                <select
                  value={programmeId}
                  onChange={(e) => setProgrammeId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select Programme</option>
                  {programmes.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Subject *
                </label>
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Select Subject</option>
                  {filteredSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Placement / Chapter Folder
                </label>
                <select
                  value={chapterId}
                  onChange={(e) => setChapterId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="">Standalone PDF (Shows directly outside folders)</option>
                  {chapters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Quick Add Chapter
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newChapterName}
                    onChange={(e) => setNewChapterName(e.target.value)}
                    placeholder="e.g. Limits & Continuity"
                    className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={creatingChapter || !subjectId || newChapterName.trim().length < 2}
                    onClick={() => void handleCreateChapter()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-baby-200 bg-baby-50 px-3 py-2 text-xs font-semibold text-baby-700 hover:bg-baby-100 disabled:opacity-50 dark:border-baby-500/30 dark:bg-baby-500/15 dark:text-baby-300"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingChapter ? 'Adding...' : 'Add'}
                  </button>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Protection Mode
                </label>
                <select
                  value={accessMode}
                  onChange={(e) => setAccessMode(e.target.value as typeof accessMode)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="WATERMARKED_DOWNLOAD">Watermarked PDF Download</option>
                  <option value="VIEW_ONLY">Strict Browser View-Only</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Pricing
                </label>
                <div className="flex items-center gap-2">
                  <div className="grid flex-1 grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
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
                    <div className="relative w-28">
                      <span className="pointer-events-none absolute left-3 top-2.5 text-xs font-semibold text-slate-400">
                        ₹
                      </span>
                      <input
                        type="number"
                        min={1}
                        value={priceInr}
                        onChange={(e) => setPriceInr(e.target.value)}
                        placeholder="199"
                        className="w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-7 pr-2.5 text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Tactile PDF Upload Drop Zone */}
              <label className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-4 py-4 text-center transition hover:border-baby-400 hover:bg-baby-50/30 dark:border-slate-700 dark:bg-slate-950/60 md:col-span-2">
                <Upload className="h-5 w-5 text-baby-500" />
                {pdfFile ? (
                  <div>
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">{pdfFile.name}</p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {(pdfFile.size / 1024).toFixed(0)} KB • Tap to change file
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Tap to select PDF file
                    </p>
                    <p className="text-[11px] text-slate-400">PDF only • Encrypted in private storage</p>
                  </div>
                )}
                <input
                  type="file"
                  accept="application/pdf"
                  required
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>

              <div className="md:col-span-2">
                <ThumbnailUploader
                  scope="notes"
                  value={noteThumbnailUrl}
                  onChange={setNoteThumbnailUrl}
                  label="Optional PDF Cover Thumbnail (16:9 — Shown in Student Notes & App Home)"
                  compact
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.99] hover:bg-slate-800 dark:bg-baby-500 dark:hover:bg-baby-600 sm:w-auto"
            >
              Upload &amp; Publish PDF
            </button>
          </form>

          <div className="space-y-2">
            <h3 className="px-0.5 text-xs font-bold uppercase tracking-wider text-slate-400">
              Manage Master PDFs ({notes.length})
            </h3>
            {notes.map((n) => {
              const isEditing = editingNoteId === n.id;
              return (
                <div
                  key={n.id}
                  className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="h-11 w-14 shrink-0 overflow-hidden rounded-xl">
                        <MediaThumbnail
                          src={n.thumbnail_url}
                          alt={n.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <span className="flex h-full w-full items-center justify-center bg-baby-50 text-baby-600 dark:bg-baby-950/60 dark:text-baby-300">
                              <FileText className="h-4 w-4" />
                            </span>
                          }
                        />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {n.title}
                          </span>
                          {n.status === 'DRAFT' && (
                            <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:bg-amber-950/70 dark:text-amber-300">
                              DRAFT
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>v{n.current_version}</span>
                          <span>•</span>
                          <span>
                            {n.is_free ? 'Free' : `₹${n.products?.price_inr ?? 0}`}
                          </span>
                          <span>•</span>
                          <span>{n.subjects?.name || 'Subject'}</span>
                          <span>•</span>
                          <span>{n.chapters?.name || 'Standalone'}</span>
                          <span>•</span>
                          <span>{n.access_mode === 'VIEW_ONLY' ? 'View-Only' : 'Watermarked'}</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(isEditing ? null : n.id)}
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-semibold transition active:scale-95 ${
                          isEditing
                            ? 'border-baby-400 bg-baby-50 text-baby-700 dark:border-baby-500/50 dark:bg-baby-500/15 dark:text-baby-300'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">{isEditing ? 'Close' : 'Edit'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteNote(n.id, n.title)}
                        aria-label={`Delete ${n.title}`}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-200 bg-red-50/70 px-2.5 py-1.5 font-semibold text-red-600 transition active:scale-95 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Delete</span>
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <AdminNoteEditPanel
                      note={n}
                      programmes={programmes}
                      subjects={subjects}
                      onClose={() => setEditingNoteId(null)}
                      onSaved={(updated) => {
                        setNotes((prev) =>
                          prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
                        );
                        setEditingNoteId(null);
                      }}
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
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'payments' && (
        <div className="space-y-4">
          <AdminContextHint
            title="UPI Auto-Unlock"
            message="Orders unlock automatically upon student UPI confirmation. Verify UTR numbers here and tap Revoke Access anytime if a payment looks suspicious."
            onOpenGuide={() => openGuideAt(4)}
          />
          {/* Collapsible Merchant UPI Scanner Settings Accordion */}
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setUpiSettingsOpen((o) => !o)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <Settings2 className="h-4 w-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">Merchant UPI ID</div>
                  <div className="truncate font-mono text-[11px] text-slate-500">{merchantUpiId}</div>
                </div>
              </div>
              <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-baby-600 dark:text-baby-400">
                {upiSettingsOpen ? 'Close' : 'Edit'}
                <ChevronDown className={`h-4 w-4 transition-transform ${upiSettingsOpen ? 'rotate-180' : ''}`} />
              </span>
            </button>

            {upiSettingsOpen && (
              <form
                onSubmit={handleSaveUpiSettings}
                className="space-y-3 border-t border-slate-100 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Merchant UPI ID
                    </label>
                    <input
                      type="text"
                      required
                      value={merchantUpiId}
                      onChange={(e) => setMerchantUpiId(e.target.value)}
                      placeholder="yourname@okaxis"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Merchant Display Name
                    </label>
                    <input
                      type="text"
                      required
                      value={merchantName}
                      onChange={(e) => setMerchantName(e.target.value)}
                      placeholder="ConceptCleared Education"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={savingUpi}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-500"
                >
                  <Save className="h-3.5 w-3.5" />
                  {savingUpi ? 'Saving...' : 'Save UPI Settings'}
                </button>
              </form>
            )}
          </div>

          {/* Search & Status Filters */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={paymentSearch}
                onChange={(e) => setPaymentSearch(e.target.value)}
                placeholder="Search by email, UTR, product, or order #..."
                className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3.5 text-xs outline-none focus:border-baby-400 dark:border-slate-800 dark:bg-slate-900 sm:text-sm"
              />
            </div>

            <div className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-900">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'APPROVED', label: 'Unlocked' },
                  { id: 'PENDING', label: 'Pending' },
                  { id: 'REJECTED', label: 'Revoked' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setPaymentFilter(f.id)}
                  className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
                    paymentFilter === f.id
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            {filteredPayments.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-slate-700">
                No matching UPI orders found.
              </div>
            ) : (
              filteredPayments.map((ord) => (
                <div
                  key={ord.id}
                  className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:flex sm:items-center sm:justify-between sm:space-y-0 sm:p-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                        ₹{ord.final_amount_inr}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {ord.products?.title || ord.order_number}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          ord.status === 'APPROVED'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                            : ord.status === 'REJECTED' || ord.status === 'EXPIRED'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                        }`}
                      >
                        {ord.status === 'APPROVED' ? 'Instant Unlocked' : ord.status.replace('_', ' ')}
                      </span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {ord.profiles?.email || 'Student'} •{' '}
                      <span className="font-mono text-slate-700 dark:text-slate-300">
                        UTR: {ord.utr_number || 'Pending'}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-400">{ord.order_number}</div>
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-1.5">
                    {(ord.status === 'UNDER_REVIEW' || ord.status === 'PENDING_PAYMENT') && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleVerifyPayment(ord)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 sm:flex-none"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRejectPayment(ord)}
                          className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-500 sm:flex-none"
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </button>
                      </>
                    )}
                    {ord.status === 'APPROVED' && (
                      <button
                        type="button"
                        onClick={() => void handleRejectPayment(ord)}
                        className="inline-flex w-full items-center justify-center gap-1 rounded-xl border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 transition active:scale-95 hover:bg-red-100 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:w-auto"
                      >
                        <X className="h-3.5 w-3.5" />
                        Revoke Access
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'students' && (
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search student by name or email..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3.5 text-xs outline-none focus:border-baby-400 dark:border-slate-800 dark:bg-slate-900 sm:text-sm"
            />
          </div>

          <div className="space-y-2.5">
            {filteredStudents.map((stu) => {
              const activeDev = stu.devices?.find((d) => d.is_active);
              return (
                <div
                  key={stu.id}
                  className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:flex sm:items-center sm:justify-between sm:space-y-0 sm:p-4"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-sm font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      {stu.full_name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900 dark:text-white">
                          {stu.full_name}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                            stu.status === 'ACTIVE'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {stu.status}
                        </span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">{stu.email}</div>
                      <div className="mt-0.5 text-[10px] text-slate-400">
                        {activeDev ? `Bound: ${activeDev.device_label}` : 'No device bound yet'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    {activeDev && (
                      <button
                        type="button"
                        onClick={() => void handleResetDevice(stu.id)}
                        className="flex-1 rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-1.5 font-semibold text-amber-800 transition active:scale-95 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-300 sm:flex-none"
                      >
                        Reset Device
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleToggleStudentStatus(stu)}
                      className={`flex-1 rounded-xl px-3 py-1.5 font-semibold transition active:scale-95 sm:flex-none ${
                        stu.status === 'ACTIVE'
                          ? 'border border-red-200 bg-red-50/70 text-red-600 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-400'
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
        <div className="space-y-4">
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1 dark:bg-slate-900 lg:hidden">
            <button
              type="button"
              onClick={() => setSecuritySubTab('events')}
              className={`rounded-lg py-1.5 text-xs font-semibold ${
                securitySubTab === 'events'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              Security Alerts ({securityEvents.length})
            </button>
            <button
              type="button"
              onClick={() => setSecuritySubTab('audit')}
              className={`rounded-lg py-1.5 text-xs font-semibold ${
                securitySubTab === 'audit'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500'
              }`}
            >
              Audit Trail ({auditLogs.length})
            </button>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className={`space-y-2 ${securitySubTab !== 'events' ? 'hidden lg:block' : ''}`}>
              <h2 className="hidden text-sm font-semibold lg:block">Security Events</h2>
              {securityEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-2xl border border-slate-200/80 bg-white p-3.5 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between gap-2 font-semibold">
                    <span className="truncate text-slate-900 dark:text-white">{ev.event_type}</span>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        ev.severity === 'HIGH'
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                          : ev.severity === 'MEDIUM'
                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {ev.severity}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-500">{ev.description}</div>
                </div>
              ))}
            </div>
            <div className={`space-y-2 ${securitySubTab !== 'audit' ? 'hidden lg:block' : ''}`}>
              <h2 className="hidden text-sm font-semibold lg:block">Recent Audit Logs</h2>
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-3.5 py-3 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="truncate font-semibold text-slate-800 dark:text-slate-200">{log.action}</span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {new Date(log.created_at).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
        </div>
      </div>

      {/* Native Material-3 Mobile Admin Bottom Navigation Bar (hidden during full-screen Chat) */}
      {tab !== 'chat' && (
        <nav
          aria-label="Admin mobile navigation"
          className="fixed inset-x-0 bottom-0 z-40 select-none border-t border-slate-200/80 bg-white/95 px-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-4px_20px_-6px_rgba(15,23,42,0.08)] backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-950/95 md:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-5">
            {(
              [
                { id: 'overview', label: 'Home', icon: Activity, active: tab === 'overview' },
                { id: 'notes', label: 'Content', icon: Layers, active: isContentGroup },
                {
                  id: 'payments',
                  label: 'Payments',
                  icon: CreditCard,
                  active: tab === 'payments',
                  badge: pendingReviewCount,
                },
                {
                  id: 'chat',
                  label: 'Chat',
                  icon: MessageSquare,
                  active: false,
                  badge: chatUnread,
                },
                { id: 'students', label: 'People', icon: Users, active: isPeopleGroup },
              ] as Array<{
                id: AdminTab;
                label: string;
                icon: React.ComponentType<{ className?: string }>;
                active: boolean;
                badge?: number;
              }>
            ).map((nav) => {
              const Icon = nav.icon;
              return (
                <button
                  key={nav.label}
                  type="button"
                  onClick={() => setTab(nav.id)}
                  className="relative flex flex-col items-center justify-center gap-0.5 py-0.5 text-[10px] font-semibold transition active:scale-95"
                >
                  <span
                    className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors ${
                      nav.active
                        ? 'bg-baby-100 text-baby-700 dark:bg-baby-600/25 dark:text-baby-300'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                    {nav.badge !== undefined && nav.badge > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                        {nav.badge}
                      </span>
                    )}
                  </span>
                  <span
                    className={
                      nav.active ? 'font-bold text-baby-700 dark:text-baby-300' : 'text-slate-500 dark:text-slate-400'
                    }
                  >
                    {nav.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}

      <AdminGuidedTour
        open={guideOpen}
        initialStepIndex={guideStep}
        onClose={() => setGuideOpen(false)}
        onNavigateTab={(targetTab) => setTab(targetTab)}
      />
    </div>
  );
}
