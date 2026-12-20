'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  ImagePlus,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Search,
  Send,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError, getApiBaseUrl, getValidAccessToken } from '@/lib/api';
import { formatChatDateLabel, isDifferentDay, prepareChatImageFile } from '@/lib/chat-image';
import { ImageLightbox } from '@/components/chat/ImageLightbox';
import type { ChatMessage } from '@/components/dashboard/StudentChatPanel';

interface AdminChatStudent {
  id: string;
  full_name: string;
  email: string;
  avatar_url?: string | null;
  target_exam?: string | null;
  target_year?: number | null;
}

interface AdminChatThread {
  id: string;
  student_id: string;
  status: 'OPEN' | 'RESOLVED';
  last_message_preview: string | null;
  last_message_at: string;
  student_unread_count: number;
  admin_unread_count: number;
  student: AdminChatStudent | null;
}

interface AdminChatPanelProps {
  students?: Array<{ id: string; full_name: string; email: string }>;
  onUnreadChange?: (unreadCount: number) => void;
  onBack?: () => void;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    return sameDay
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
}

function mergeUniqueMessages(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return existing;
  const map = new Map<string, ChatMessage>();
  for (const m of existing) map.set(m.id, m);
  for (const m of incoming) map.set(m.id, m);
  return Array.from(map.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export function AdminChatPanel({ students = [], onUnreadChange, onBack }: AdminChatPanelProps) {
  const [threads, setThreads] = useState<AdminChatThread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'RESOLVED'>('ALL');
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showNewChatPicker, setShowNewChatPicker] = useState(false);
  const [startingThread, setStartingThread] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedThreadIdRef = useRef<string | null>(null);
  const lastMsgTimeRef = useRef<string | null>(null);
  const liveConnectedRef = useRef(false);
  const onUnreadChangeRef = useRef(onUnreadChange);

  selectedThreadIdRef.current = selectedThreadId;
  liveConnectedRef.current = liveConnected;
  onUnreadChangeRef.current = onUnreadChange;

  const selectedThread = threads.find((t) => t.id === selectedThreadId) || null;

  // Report unread total to parent strictly AFTER render via effect (never inside a state updater)
  useEffect(() => {
    const total = threads.reduce((sum, t) => sum + Number(t.admin_unread_count || 0), 0);
    onUnreadChangeRef.current?.(total);
  }, [threads]);

  const clearPendingImage = useCallback(() => {
    setPendingImage((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  useEffect(() => {
    return () => {
      setPendingImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return null;
      });
    };
  }, []);

  const handleAttachFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const prepared = await prepareChatImageFile(file);
      const previewUrl = URL.createObjectURL(prepared);
      setPendingImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl);
        return { file: prepared, previewUrl };
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach image');
    }
  }, []);

  const loadThreads = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingThreads(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (statusFilter !== 'ALL') params.set('status', statusFilter);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await apiRequest<AdminChatThread[]>(`/chat/admin/threads${qs}`, { auth: true });
        setThreads(res.data);
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load student chats');
        }
      } finally {
        if (!silent) setLoadingThreads(false);
      }
    },
    [search, statusFilter]
  );

  const loadMessages = useCallback(async (threadId: string, incremental = false) => {
    if (!incremental) setLoadingMessages(true);
    try {
      const afterParam =
        incremental && lastMsgTimeRef.current
          ? `?after=${encodeURIComponent(lastMsgTimeRef.current)}`
          : '';
      const res = await apiRequest<{ thread: AdminChatThread; messages: ChatMessage[] }>(
        `/chat/admin/threads/${threadId}/messages${afterParam}`,
        { auth: true }
      );
      setMessages((prev) => {
        const next = incremental
          ? mergeUniqueMessages(prev, res.data.messages)
          : res.data.messages;
        if (next.length > 0) {
          lastMsgTimeRef.current = next[next.length - 1].created_at;
        }
        return next;
      });
      setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, admin_unread_count: 0 } : t)));
      setError(null);
    } catch (err) {
      if (!incremental) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to load conversation');
      }
    } finally {
      if (!incremental) setLoadingMessages(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadThreads(false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadThreads]);

  useEffect(() => {
    lastMsgTimeRef.current = null;
    clearPendingImage();
    if (selectedThreadId) {
      void loadMessages(selectedThreadId, false);
    } else {
      setMessages([]);
    }
  }, [selectedThreadId, loadMessages, clearPendingImage]);

  // Resilient auto-reconnecting SSE stream with fresh JWT refresh + adaptive polling
  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;

    const connectStream = async () => {
      if (!active || typeof window === 'undefined' || typeof EventSource === 'undefined') return;
      const token = await getValidAccessToken();
      if (!active || !token) return;

      es?.close();
      const streamUrl = `${getApiBaseUrl()}/api/v1/chat/stream?token=${encodeURIComponent(token)}`;
      es = new EventSource(streamUrl);

      es.addEventListener('connected', () => {
        if (!active) return;
        reconnectAttempt = 0;
        setLiveConnected(true);
      });

      es.addEventListener('chat', (ev) => {
        if (!active) return;
        try {
          const payload = JSON.parse((ev as MessageEvent).data) as {
            type: string;
            threadId: string;
            message?: ChatMessage;
            status?: 'OPEN' | 'RESOLVED';
            readByRole?: 'STUDENT' | 'ADMIN';
            readAt?: string;
          };

          if (payload.type === 'NEW_MESSAGE' && payload.message) {
            const incomingMsg = payload.message;
            if (selectedThreadIdRef.current === payload.threadId) {
              setMessages((prev) => {
                const next = mergeUniqueMessages(prev, [incomingMsg]);
                if (next.length > 0) {
                  lastMsgTimeRef.current = next[next.length - 1].created_at;
                }
                return next;
              });
              if (incomingMsg.sender_role === 'STUDENT') {
                void apiRequest(
                  `/chat/admin/threads/${payload.threadId}/messages?after=${encodeURIComponent(incomingMsg.created_at)}`,
                  { auth: true }
                ).catch(() => undefined);
              }
            }
            void loadThreads(true);
          } else if (
            payload.type === 'MESSAGES_READ' &&
            payload.readByRole === 'STUDENT' &&
            payload.readAt &&
            selectedThreadIdRef.current === payload.threadId
          ) {
            const readAtIso = payload.readAt;
            setMessages((prev) =>
              prev.map((m) => (m.sender_role === 'ADMIN' && !m.read_at ? { ...m, read_at: readAtIso } : m))
            );
          } else if (payload.type === 'THREAD_UPDATED') {
            void loadThreads(true);
          }
        } catch {
          // Ignore malformed event
        }
      });

      es.onerror = () => {
        if (!active) return;
        setLiveConnected(false);
        es?.close();
        es = null;
        const delayMs = Math.min(15_000, 3000 * Math.pow(1.6, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(() => {
          void connectStream();
        }, delayMs);
      };
    };

    void connectStream();

    let ticks = 0;
    const pollId = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      ticks += 1;
      if (!liveConnectedRef.current || ticks % 4 === 0) {
        void loadThreads(true);
        if (selectedThreadIdRef.current) {
          void loadMessages(selectedThreadIdRef.current, true);
        }
      }
    }, 4500);

    return () => {
      active = false;
      es?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollId);
    };
  }, [loadThreads, loadMessages]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, selectedThreadId]);

  const handleStartStudentChat = async (studentId: string) => {
    if (!studentId || startingThread) return;
    setStartingThread(true);
    setError(null);
    try {
      const res = await apiRequest<AdminChatThread>('/chat/admin/threads/start', {
        method: 'POST',
        auth: true,
        body: { studentId },
      });
      setThreads((prev) => {
        const exists = prev.some((t) => t.id === res.data.id);
        return exists ? prev : [res.data, ...prev];
      });
      setSelectedThreadId(res.data.id);
      setShowNewChatPicker(false);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start conversation');
    } finally {
      setStartingThread(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const bodyText = draft.trim();
    if ((!bodyText && !pendingImage) || !selectedThreadId || sending) return;

    setSending(true);
    setDraft('');
    setError(null);

    try {
      let requestBody: Record<string, unknown> | FormData;
      if (pendingImage) {
        const fd = new FormData();
        fd.append('image', pendingImage.file, pendingImage.file.name);
        if (bodyText) fd.append('body', bodyText);
        requestBody = fd;
      } else {
        requestBody = { body: bodyText };
      }

      const res = await apiRequest<{ message: ChatMessage; thread: AdminChatThread }>(
        `/chat/admin/threads/${selectedThreadId}/messages`,
        {
          method: 'POST',
          auth: true,
          body: requestBody,
        }
      );
      if (pendingImage) clearPendingImage();
      setMessages((prev) => {
        const next = mergeUniqueMessages(prev, [res.data.message]);
        if (next.length > 0) {
          lastMsgTimeRef.current = next[next.length - 1].created_at;
        }
        return next;
      });
      const preview = res.data.message.attachment_url
        ? bodyText
          ? `📷 ${bodyText}`.slice(0, 140)
          : '📷 Sent a solution / screenshot'
        : bodyText.slice(0, 140);

      setThreads((prev) =>
        prev
          .map((t) =>
            t.id === selectedThreadId
              ? {
                  ...t,
                  last_message_preview: preview,
                  last_message_at: res.data.message.created_at,
                  admin_unread_count: 0,
                }
              : t
          )
          .sort((a, b) => new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
      );
    } catch (err) {
      setDraft(bodyText);
      setError(err instanceof ApiClientError ? err.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleAttachFile(file);
          return;
        }
      }
    }
  };

  const handleToggleStatus = async () => {
    if (!selectedThread || updatingStatus) return;
    const nextStatus = selectedThread.status === 'OPEN' ? 'RESOLVED' : 'OPEN';
    setUpdatingStatus(true);
    try {
      await apiRequest(`/chat/admin/threads/${selectedThread.id}/status`, {
        method: 'PATCH',
        auth: true,
        body: { status: nextStatus },
      });
      setThreads((prev) => prev.map((t) => (t.id === selectedThread.id ? { ...t, status: nextStatus } : t)));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update conversation status');
    } finally {
      setUpdatingStatus(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-white dark:bg-slate-950 md:static md:z-auto md:block md:h-auto md:rounded-2xl md:border md:border-slate-200 md:bg-white md:shadow-sm md:dark:border-slate-800 md:dark:bg-slate-900">
      {error && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/50"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:grid md:h-[620px] md:grid-cols-[320px_1fr]">
        {/* Left Pane: Student Inbox */}
        <div
          className={`min-h-0 flex-1 flex-col border-slate-200 dark:border-slate-800 md:border-r ${
            selectedThreadId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="shrink-0 space-y-2.5 border-b border-slate-100 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-slate-800 md:p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {onBack && (
                  <button
                    type="button"
                    onClick={onBack}
                    aria-label="Back to admin console"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-700 transition active:bg-slate-100 dark:text-slate-200 dark:active:bg-slate-800 md:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>
                )}
                <h2 className="text-base font-bold md:text-sm">Student Inbox</h2>
              </div>
              <div className="flex items-center gap-1.5">
                {students.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowNewChatPicker((s) => !s)}
                    className="inline-flex items-center gap-1 rounded-lg border border-baby-200 bg-baby-50 px-2 py-0.5 text-[11px] font-semibold text-baby-700 hover:bg-baby-100 dark:border-baby-800 dark:bg-baby-950/40 dark:text-baby-300"
                  >
                    <Plus className="h-3 w-3" />
                    New
                  </button>
                )}
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    liveConnected
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                  }`}
                >
                  {liveConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                  {liveConnected ? 'Live' : 'Sync'}
                </span>
              </div>
            </div>

            {showNewChatPicker && students.length > 0 && (
              <div className="rounded-xl border border-baby-200 bg-baby-50/70 p-2 dark:border-baby-800/60 dark:bg-slate-950">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-baby-700 dark:text-baby-300">
                  Message a student
                </label>
                <select
                  defaultValue=""
                  disabled={startingThread}
                  onChange={(e) => {
                    if (e.target.value) void handleStartStudentChat(e.target.value);
                  }}
                  className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="">Select student...</option>
                  {students.map((stu) => (
                    <option key={stu.id} value={stu.id}>
                      {stu.full_name} ({stu.email})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or email..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs outline-none focus:border-baby-400 focus:bg-white dark:border-slate-700 dark:bg-slate-950"
              />
            </div>

            <div className="grid grid-cols-3 gap-1">
              {(['ALL', 'OPEN', 'RESOLVED'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                    statusFilter === s
                      ? 'bg-baby-500 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {s === 'ALL' ? 'All' : s === 'OPEN' ? 'Open' : 'Resolved'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
            {loadingThreads ? (
              <div className="flex h-40 items-center justify-center text-xs text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading threads...
              </div>
            ) : threads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No student conversations yet. Click <strong>+ New</strong> above or wait for students to message from their dashboard.
              </div>
            ) : (
              threads.map((t) => {
                const active = t.id === selectedThreadId;
                const name = t.student?.full_name || 'Student';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedThreadId(t.id)}
                    className={`flex w-full items-start gap-3 px-3.5 py-3 text-left transition ${
                      active
                        ? 'bg-baby-50/90 dark:bg-baby-950/40'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    {t.student?.avatar_url ? (
                      <img
                        src={t.student.avatar_url}
                        alt={name}
                        className="h-9 w-9 shrink-0 rounded-full object-cover"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-baby-100 text-xs font-bold text-baby-700 dark:bg-baby-900/50 dark:text-baby-300">
                        {name.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">{name}</p>
                        <span className="shrink-0 text-[10px] text-slate-400">
                          {formatShortTime(t.last_message_at)}
                        </span>
                      </div>
                      <p className="truncate text-[11px] text-slate-500">{t.student?.email}</p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="truncate text-xs text-slate-600 dark:text-slate-300">
                          {t.last_message_preview || 'Started a conversation'}
                        </p>
                        {t.admin_unread_count > 0 && (
                          <span className="flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-white">
                            {t.admin_unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Conversation View */}
        <div
          className={`min-h-0 flex-1 flex-col bg-[#f4f7fb] dark:bg-slate-950 md:bg-transparent ${
            selectedThreadId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedThread ? (
            <div className="flex h-full flex-col items-center justify-center p-6 text-center text-slate-400">
              <MessageSquare className="h-10 w-10 text-slate-300 dark:text-slate-700" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-300">
                Select a student conversation
              </p>
              <p className="mt-1 max-w-xs text-xs text-slate-500">
                Reply in real time with text, screenshots, or solution photos directly inside your console.
              </p>
            </div>
          ) : (
            <>
              {/* Active Thread Header */}
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] dark:border-slate-800 dark:bg-slate-900 md:bg-slate-50/70 md:px-4 md:py-3 md:dark:bg-slate-950/60">
                <div className="flex min-w-0 items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSelectedThreadId(null)}
                    aria-label="Back to student inbox"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 md:hidden dark:hover:bg-slate-800"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                      {selectedThread.student?.full_name || 'Student'}
                    </h3>
                    <p className="truncate text-[11px] text-slate-500">
                      {selectedThread.student?.email}
                      {selectedThread.student?.target_exam
                        ? ` • ${selectedThread.student.target_exam.replace(/_/g, ' ')}`
                        : ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => void handleToggleStatus()}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    selectedThread.status === 'OPEN'
                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {selectedThread.status === 'OPEN' ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Resolve
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Reopen
                    </>
                  )}
                </button>
              </div>

              {/* Messages */}
              <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {loadingMessages ? (
                  <div className="flex h-full items-center justify-center text-xs text-slate-400">
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Loading messages...
                  </div>
                ) : messages.length === 0 ? (
                  <p className="text-center text-xs text-slate-400">
                    No messages in this thread yet. Send a message or image below.
                  </p>
                ) : (
                  messages.map((msg, idx) => {
                    const isAdmin = msg.sender_role === 'ADMIN';
                    const showDate = isDifferentDay(messages[idx - 1]?.created_at, msg.created_at);
                    return (
                      <React.Fragment key={msg.id}>
                        {showDate && (
                          <div className="my-2 flex justify-center">
                            <span className="rounded-full bg-slate-100 px-3 py-0.5 text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {formatChatDateLabel(msg.created_at)}
                            </span>
                          </div>
                        )}
                        <div className={`flex ${isAdmin ? 'justify-end' : 'justify-start'}`}>
                          <div
                            className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[74%] ${
                              isAdmin
                                ? 'rounded-br-md bg-gradient-to-r from-baby-500 to-baby-600 text-white'
                                : 'rounded-bl-md border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                            }`}
                          >
                            {msg.attachment_url && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(msg.attachment_url || null)}
                                className="mb-2 block overflow-hidden rounded-xl border border-black/10 bg-black/5 text-left transition hover:opacity-95"
                              >
                                <img
                                  src={msg.attachment_url}
                                  alt="Chat attachment"
                                  loading="lazy"
                                  className="max-h-64 w-full max-w-[280px] object-cover sm:max-w-[320px]"
                                />
                              </button>
                            )}
                            {msg.body && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>
                            )}
                            <div
                              className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                                isAdmin ? 'text-white/80' : 'text-slate-400'
                              }`}
                            >
                              <span>{formatShortTime(msg.created_at)}</span>
                              {isAdmin &&
                                (msg.read_at ? (
                                  <CheckCheck className="h-3 w-3 text-white" aria-label="Read" />
                                ) : (
                                  <Check className="h-3 w-3 text-white/75" aria-label="Sent" />
                                ))}
                            </div>
                          </div>
                        </div>
                      </React.Fragment>
                    );
                  })
                )}
              </div>

              {/* Pending Image Preview Bar */}
              {pendingImage && (
                <div className="flex items-center justify-between gap-3 border-t border-slate-200 bg-baby-50/60 px-3.5 py-2 dark:border-slate-800 dark:bg-slate-950/80">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <img
                      src={pendingImage.previewUrl}
                      alt="Selected solution photo preview"
                      className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {pendingImage.file.name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {(pendingImage.file.size / 1024).toFixed(0)} KB • Ready to send
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearPendingImage}
                    aria-label="Remove attached image"
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              )}

              {/* Admin Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="shrink-0 border-t border-slate-200/80 bg-white px-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 dark:border-slate-800 dark:bg-slate-900 md:bg-slate-50/70 md:p-3 md:dark:bg-slate-950/60"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => void handleAttachFile(e.target.files?.[0])}
                />
                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach solution photo or screenshot (PNG, JPG, WebP)"
                    aria-label="Attach solution photo or screenshot"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition active:scale-95 hover:border-baby-300 hover:bg-baby-50 hover:text-baby-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 md:h-[42px] md:w-[42px] md:rounded-xl md:bg-white md:dark:bg-slate-900"
                  >
                    <ImagePlus className="h-4 w-4" />
                  </button>
                  <textarea
                    rows={1}
                    maxLength={1850}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onPaste={handlePaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendReply(e);
                      }
                    }}
                    placeholder={
                      pendingImage
                        ? 'Add a caption (optional)...'
                        : `Reply to ${selectedThread.student?.full_name || 'student'}...`
                    }
                    className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-baby-400 focus:bg-white focus:ring-2 focus:ring-baby-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900 md:min-h-[42px] md:rounded-xl md:bg-white md:py-2.5 md:dark:bg-slate-900"
                  />
                  <button
                    type="submit"
                    disabled={sending || (draft.trim().length === 0 && !pendingImage)}
                    aria-label="Send reply"
                    className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-baby-500 text-sm font-semibold text-white shadow-sm transition active:scale-95 hover:bg-baby-600 disabled:cursor-not-allowed disabled:opacity-50 md:h-[42px] md:w-auto md:rounded-xl md:px-4"
                  >
                    {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                    <span className="hidden md:inline">Reply</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
