'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  Search,
  ShieldCheck,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError, getApiBaseUrl, getValidAccessToken } from '@/lib/api';
import { prepareChatImageFile } from '@/lib/chat-image';
import { encodeQuotedReply, stripQuotePrefix, type ReplyTarget } from '@/lib/chat-quote';
import { useMobileChatViewport } from '@/lib/use-mobile-chat-viewport';
import { ImageLightbox } from '@/components/chat/ImageLightbox';
import {
  WhatsAppMessageList,
  type WhatsAppMessageListHandle,
} from '@/components/chat/WhatsAppMessageList';
import { WhatsAppComposer } from '@/components/chat/WhatsAppComposer';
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

type ThreadFilter = 'ALL' | 'UNREAD' | 'OPEN' | 'RESOLVED';

const AVATAR_TONES = [
  'bg-sky-100 text-sky-700 dark:bg-sky-950/70 dark:text-sky-300',
  'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300',
  'bg-cyan-100 text-cyan-700 dark:bg-cyan-950/70 dark:text-cyan-300',
  'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300',
  'bg-violet-100 text-violet-700 dark:bg-violet-950/70 dark:text-violet-300',
  'bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300',
];

function getAvatarTone(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'S';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function formatInboxTime(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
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
  const [selectedThreadSnapshot, setSelectedThreadSnapshot] = useState<AdminChatThread | null>(null);
  const [globalUnread, setGlobalUnread] = useState<number | null>(null);
  const [typingThreads, setTypingThreads] = useState<Record<string, boolean>>({});
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ThreadFilter>('ALL');
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [showNewChatSheet, setShowNewChatSheet] = useState(false);
  const [studentPickerQuery, setStudentPickerQuery] = useState('');
  const [startingThread, setStartingThread] = useState(false);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageListRef = useRef<WhatsAppMessageListHandle | null>(null);
  const pendingPreviewUrlRef = useRef<string | null>(null);
  const selectedThreadIdRef = useRef<string | null>(null);
  const lastMsgTimeRef = useRef<string | null>(null);
  const liveConnectedRef = useRef(false);
  const onUnreadChangeRef = useRef(onUnreadChange);
  const typingTimersRef = useRef<Map<string, number>>(new Map());
  const lastTypingEmitRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<number | null>(null);
  const typingActiveThreadRef = useRef<string | null>(null);

  selectedThreadIdRef.current = selectedThreadId;
  liveConnectedRef.current = liveConnected;
  onUnreadChangeRef.current = onUnreadChange;

  const handleKeyboardShrink = useCallback(() => {
    messageListRef.current?.scrollToBottomIfNear();
  }, []);

  const handleInputFocus = useCallback(() => {
    window.setTimeout(() => {
      messageListRef.current?.scrollToBottomIfNear();
    }, 260);
  }, []);

  const { isKeyboardOpen, mobileContainerStyle } = useMobileChatViewport(true, handleKeyboardShrink);

  const selectedThread = useMemo(() => {
    if (!selectedThreadId) return null;
    return (
      threads.find((t) => t.id === selectedThreadId) ||
      (selectedThreadSnapshot?.id === selectedThreadId ? selectedThreadSnapshot : null)
    );
  }, [threads, selectedThreadId, selectedThreadSnapshot]);

  const isUnfiltered = !search.trim() && filter === 'ALL';

  const totalUnread = useMemo(() => {
    if (isUnfiltered) {
      return threads.reduce((sum, t) => sum + Number(t.admin_unread_count || 0), 0);
    }
    return globalUnread ?? threads.reduce((sum, t) => sum + Number(t.admin_unread_count || 0), 0);
  }, [threads, isUnfiltered, globalUnread]);

  useEffect(() => {
    if (selectedThread) {
      setSelectedThreadSnapshot(selectedThread);
    } else if (!selectedThreadId) {
      setSelectedThreadSnapshot(null);
    }
  }, [selectedThread, selectedThreadId]);

  const visibleThreads = useMemo(() => {
    if (filter === 'UNREAD') {
      return threads.filter((t) => Number(t.admin_unread_count || 0) > 0);
    }
    return threads;
  }, [threads, filter]);

  const filteredStudents = useMemo(() => {
    const q = studentPickerQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) => s.full_name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q)
    );
  }, [students, studentPickerQuery]);

  // Report unread total to parent strictly AFTER render via effect (never inside a state updater)
  useEffect(() => {
    onUnreadChangeRef.current?.(totalUnread);
  }, [totalUnread]);

  const emitAdminTyping = useCallback((threadId: string | null, isTyping: boolean) => {
    if (!threadId) return;
    if (isTyping) {
      const now = Date.now();
      if (typingActiveThreadRef.current === threadId && now - lastTypingEmitRef.current < 2200) {
        return;
      }
      typingActiveThreadRef.current = threadId;
      lastTypingEmitRef.current = now;
    } else {
      if (typingActiveThreadRef.current !== threadId) return;
      typingActiveThreadRef.current = null;
    }
    void apiRequest(`/chat/admin/threads/${threadId}/typing`, {
      method: 'POST',
      auth: true,
      body: { isTyping },
    }).catch(() => undefined);
  }, []);

  const handleDraftChange = useCallback(
    (nextVal: string) => {
      setDraft(nextVal);
      const currentTid = selectedThreadIdRef.current;
      if (!currentTid) return;
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
      }
      if (nextVal.trim().length > 0) {
        emitAdminTyping(currentTid, true);
        stopTypingTimerRef.current = window.setTimeout(() => {
          emitAdminTyping(currentTid, false);
        }, 2600);
      } else {
        emitAdminTyping(currentTid, false);
      }
    },
    [emitAdminTyping]
  );

  const handleInputBlur = useCallback(() => {
    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = null;
    }
    emitAdminTyping(typingActiveThreadRef.current, false);
  }, [emitAdminTyping]);

  const clearPendingImage = useCallback(() => {
    if (pendingPreviewUrlRef.current) {
      URL.revokeObjectURL(pendingPreviewUrlRef.current);
      pendingPreviewUrlRef.current = null;
    }
    setPendingImage(null);
  }, []);

  useEffect(() => {
    const timersMap = typingTimersRef.current;
    return () => {
      if (pendingPreviewUrlRef.current) {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
        pendingPreviewUrlRef.current = null;
      }
      for (const timerId of timersMap.values()) {
        window.clearTimeout(timerId);
      }
      timersMap.clear();
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
      }
      if (typingActiveThreadRef.current) {
        void apiRequest(`/chat/admin/threads/${typingActiveThreadRef.current}/typing`, {
          method: 'POST',
          auth: true,
          body: { isTyping: false },
        }).catch(() => undefined);
      }
    };
  }, []);

  const handleAttachFile = useCallback(async (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const prepared = await prepareChatImageFile(file);
      const previewUrl = URL.createObjectURL(prepared);
      if (pendingPreviewUrlRef.current) {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
      }
      pendingPreviewUrlRef.current = previewUrl;
      setPendingImage({ file: prepared, previewUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to attach image');
    }
  }, []);

  const apiStatusFilter = filter === 'OPEN' || filter === 'RESOLVED' ? filter : 'ALL';

  const loadGlobalUnread = useCallback(async () => {
    try {
      const res = await apiRequest<{ unreadCount: number }>('/chat/unread-count', { auth: true });
      setGlobalUnread(Number(res.data.unreadCount || 0));
    } catch {
      // Ignore transient unread polling errors
    }
  }, []);

  const loadThreads = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingThreads(true);
      try {
        const params = new URLSearchParams();
        if (search.trim()) params.set('search', search.trim());
        if (apiStatusFilter !== 'ALL') params.set('status', apiStatusFilter);
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await apiRequest<AdminChatThread[]>(`/chat/admin/threads${qs}`, { auth: true });
        setThreads(res.data);
        if (!search.trim() && apiStatusFilter === 'ALL') {
          setGlobalUnread(res.data.reduce((sum, t) => sum + Number(t.admin_unread_count || 0), 0));
        } else {
          void loadGlobalUnread();
        }
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load student chats');
        }
      } finally {
        if (!silent) setLoadingThreads(false);
      }
    },
    [search, apiStatusFilter, loadGlobalUnread]
  );

  const loadMessages = useCallback(
    async (threadId: string, incremental = false) => {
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
        if (selectedThreadIdRef.current !== threadId) return;

        setSelectedThreadSnapshot(res.data.thread);
        setMessages((prev) => {
          const next = incremental
            ? mergeUniqueMessages(prev, res.data.messages)
            : res.data.messages;
          const confirmed = next.filter((m) => !m.pending);
          if (confirmed.length > 0) {
            lastMsgTimeRef.current = confirmed[confirmed.length - 1].created_at;
          }
          return next;
        });
        setThreads((prev) =>
          prev.map((t) => (t.id === threadId ? { ...t, admin_unread_count: 0 } : t))
        );
        void loadGlobalUnread();
        setError(null);
      } catch (err) {
        if (!incremental && selectedThreadIdRef.current === threadId) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load conversation');
        }
      } finally {
        if (!incremental && selectedThreadIdRef.current === threadId) {
          setLoadingMessages(false);
        }
      }
    },
    [loadGlobalUnread]
  );

  const loadThreadsRef = useRef(loadThreads);
  const loadMessagesRef = useRef(loadMessages);
  loadThreadsRef.current = loadThreads;
  loadMessagesRef.current = loadMessages;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadThreads(false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadThreads]);

  useEffect(() => {
    if (typingActiveThreadRef.current && typingActiveThreadRef.current !== selectedThreadId) {
      emitAdminTyping(typingActiveThreadRef.current, false);
    }
    lastMsgTimeRef.current = null;
    clearPendingImage();
    setDraft('');
    setReplyTo(null);
    if (selectedThreadId) {
      void loadMessages(selectedThreadId, false);
    } else {
      setMessages([]);
    }
  }, [selectedThreadId, loadMessages, clearPendingImage, emitAdminTyping]);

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
            isTyping?: boolean;
            senderRole?: 'STUDENT' | 'ADMIN';
          };

          if (payload.type === 'TYPING' && payload.senderRole === 'STUDENT' && payload.threadId) {
            const tid = payload.threadId;
            const prevTimer = typingTimersRef.current.get(tid);
            if (prevTimer !== undefined) {
              window.clearTimeout(prevTimer);
              typingTimersRef.current.delete(tid);
            }
            if (payload.isTyping) {
              setTypingThreads((prev) => (prev[tid] ? prev : { ...prev, [tid]: true }));
              const nextTimer = window.setTimeout(() => {
                typingTimersRef.current.delete(tid);
                setTypingThreads((prev) => {
                  if (!prev[tid]) return prev;
                  const copy = { ...prev };
                  delete copy[tid];
                  return copy;
                });
              }, 4500);
              typingTimersRef.current.set(tid, nextTimer);
            } else {
              setTypingThreads((prev) => {
                if (!prev[tid]) return prev;
                const copy = { ...prev };
                delete copy[tid];
                return copy;
              });
            }
          } else if (payload.type === 'NEW_MESSAGE' && payload.message) {
            const incomingMsg = payload.message;
            if (incomingMsg.sender_role === 'STUDENT' && payload.threadId) {
              const tid = payload.threadId;
              const prevTimer = typingTimersRef.current.get(tid);
              if (prevTimer !== undefined) {
                window.clearTimeout(prevTimer);
                typingTimersRef.current.delete(tid);
              }
              setTypingThreads((prev) => {
                if (!prev[tid]) return prev;
                const copy = { ...prev };
                delete copy[tid];
                return copy;
              });
            }

            if (selectedThreadIdRef.current === payload.threadId) {
              setMessages((prev) => {
                let removedPending = false;
                const withoutOneMatchingPending =
                  incomingMsg.sender_role === 'ADMIN'
                    ? prev.filter((m) => {
                        if (!removedPending && m.pending && m.body === incomingMsg.body) {
                          removedPending = true;
                          return false;
                        }
                        return true;
                      })
                    : prev;
                const next = mergeUniqueMessages(withoutOneMatchingPending, [incomingMsg]);
                const confirmed = next.filter((m) => !m.pending);
                if (confirmed.length > 0) {
                  lastMsgTimeRef.current = confirmed[confirmed.length - 1].created_at;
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
            void loadThreadsRef.current(true);
          } else if (
            payload.type === 'MESSAGES_READ' &&
            payload.readByRole === 'STUDENT' &&
            payload.readAt &&
            selectedThreadIdRef.current === payload.threadId
          ) {
            const readAtIso = payload.readAt;
            setMessages((prev) =>
              prev.map((m) =>
                m.sender_role === 'ADMIN' && !m.read_at ? { ...m, read_at: readAtIso } : m
              )
            );
          } else if (payload.type === 'THREAD_UPDATED') {
            if (selectedThreadIdRef.current === payload.threadId && payload.status) {
              setSelectedThreadSnapshot((prev) =>
                prev && prev.id === payload.threadId ? { ...prev, status: payload.status! } : prev
              );
            }
            void loadThreadsRef.current(true);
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
        void loadThreadsRef.current(true);
        if (selectedThreadIdRef.current) {
          void loadMessagesRef.current(selectedThreadIdRef.current, true);
        }
      }
    }, 4500);

    return () => {
      active = false;
      es?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollId);
    };
  }, []);

  const handleStartStudentChat = useCallback(
    async (studentId: string) => {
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
        setShowNewChatSheet(false);
        setStudentPickerQuery('');
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Unable to start conversation');
      } finally {
        setStartingThread(false);
      }
    },
    [startingThread]
  );

  const handleSendReply = useCallback(async () => {
    const rawText = draft.trim();
    const activeReply = replyTo;
    const bodyText = encodeQuotedReply(activeReply, rawText);
    const targetThreadId = selectedThreadId;
    if ((!bodyText && !pendingImage) || !targetThreadId || sending) return;

    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = null;
    }
    typingActiveThreadRef.current = null;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticMsg: ChatMessage = {
      id: tempId,
      thread_id: targetThreadId,
      sender_id: 'self',
      sender_role: 'ADMIN',
      body: bodyText,
      attachment_url: pendingImage?.previewUrl ?? null,
      read_at: null,
      created_at: new Date().toISOString(),
      pending: true,
    };

    setSending(true);
    setDraft('');
    setReplyTo(null);
    setError(null);
    setMessages((prev) => [...prev, optimisticMsg]);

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
        `/chat/admin/threads/${targetThreadId}/messages`,
        {
          method: 'POST',
          auth: true,
          body: requestBody,
        }
      );

      if (pendingImage) clearPendingImage();
      if (selectedThreadIdRef.current === targetThreadId) {
        setMessages((prev) => {
          const cleaned = prev.filter((m) => m.id !== tempId);
          const next = mergeUniqueMessages(cleaned, [res.data.message]);
          const confirmed = next.filter((m) => !m.pending);
          if (confirmed.length > 0) {
            lastMsgTimeRef.current = confirmed[confirmed.length - 1].created_at;
          }
          return next;
        });
      }

      const cleanPreviewBase = stripQuotePrefix(bodyText);
      const preview = res.data.message.attachment_url
        ? cleanPreviewBase
          ? `📷 ${cleanPreviewBase}`.slice(0, 140)
          : '📷 Sent a solution / screenshot'
        : cleanPreviewBase.slice(0, 140);

      setThreads((prev) =>
        prev
          .map((t) =>
            t.id === targetThreadId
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
      if (selectedThreadIdRef.current === targetThreadId) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        setDraft(rawText);
        if (activeReply) setReplyTo(activeReply);
      }
      setError(err instanceof ApiClientError ? err.message : 'Failed to send reply');
    } finally {
      setSending(false);
    }
  }, [draft, replyTo, pendingImage, selectedThreadId, sending, clearPendingImage]);

  const handleToggleStatus = useCallback(async () => {
    if (!selectedThread || updatingStatus) return;
    const nextStatus = selectedThread.status === 'OPEN' ? 'RESOLVED' : 'OPEN';
    setUpdatingStatus(true);
    try {
      await apiRequest(`/chat/admin/threads/${selectedThread.id}/status`, {
        method: 'PATCH',
        auth: true,
        body: { status: nextStatus },
      });
      setSelectedThreadSnapshot((prev) =>
        prev && prev.id === selectedThread.id ? { ...prev, status: nextStatus } : prev
      );
      setThreads((prev) =>
        prev.map((t) => (t.id === selectedThread.id ? { ...t, status: nextStatus } : t))
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to update conversation status');
    } finally {
      setUpdatingStatus(false);
    }
  }, [selectedThread, updatingStatus]);

  const isSelectedStudentTyping = Boolean(selectedThread && typingThreads[selectedThread.id]);

  return (
    <div
      style={mobileContainerStyle}
      className="fixed inset-x-0 top-0 z-[70] flex h-[100dvh] touch-none overscroll-none flex-col overflow-hidden bg-white dark:bg-slate-950 md:static md:z-auto md:h-[680px] md:touch-auto md:rounded-2xl md:border md:border-sky-200/80 md:shadow-md md:dark:border-slate-800"
    >
      {error && (
        <div className="flex shrink-0 items-center justify-between gap-2 bg-red-600 px-3.5 py-2 text-xs font-medium text-white">
          <span className="truncate">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="rounded-full p-0.5 hover:bg-white/15"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:grid md:grid-cols-[350px_1fr]">
        {/* SCREEN 1 (Mobile) / LEFT PANE (Desktop): ConceptCleared Chats Inbox */}
        <section
          className={`relative min-h-0 flex-1 flex-col overflow-hidden bg-white dark:bg-slate-950 md:border-r md:border-slate-200/80 md:dark:border-slate-800 ${
            selectedThreadId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* ConceptCleared Blue Chats Header */}
          <header className="flex shrink-0 select-none items-center justify-between gap-2 bg-gradient-to-r from-baby-600 to-baby-500 px-3 pb-3 pt-[max(0.65rem,env(safe-area-inset-top))] text-white dark:border-b dark:border-slate-800 dark:from-slate-900 dark:to-slate-900 md:px-4 md:py-3">
            <div className="flex min-w-0 items-center gap-2">
              {onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  aria-label="Back to Admin Console"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15 md:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
              )}
              <h2 className="truncate text-[18px] font-bold tracking-tight text-white md:text-[16px]">
                Chats
              </h2>
              {totalUnread > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1.5 text-[11px] font-bold text-baby-700 dark:bg-baby-500 dark:text-white">
                  {totalUnread > 99 ? '99+' : totalUnread}
                </span>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold ${
                  liveConnected ? 'bg-white/20 text-white' : 'bg-black/20 text-white/80'
                }`}
              >
                {liveConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
                {liveConnected ? 'Live' : 'Sync'}
              </span>

              {students.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowNewChatSheet(true)}
                  aria-label="Start new student chat"
                  title="New student chat"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white transition active:scale-90 hover:bg-white/30"
                >
                  <MessageSquarePlus className="h-[18px] w-[18px]" />
                </button>
              )}
            </div>
          </header>

          {/* Search Pill + Blue/White Filter Chips */}
          <div className="shrink-0 space-y-2 border-b border-slate-100 bg-white px-3 pb-2.5 pt-2.5 dark:border-slate-800 dark:bg-slate-950">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student name or email..."
                className="w-full rounded-full bg-sky-50/80 py-2 pl-10 pr-9 text-[15px] text-slate-900 outline-none ring-1 ring-sky-100 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-baby-400 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-800 dark:placeholder:text-slate-500 md:text-xs"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="no-scrollbar flex touch-pan-x items-center gap-1.5 overflow-x-auto">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'UNREAD', label: totalUnread > 0 ? `Unread (${totalUnread})` : 'Unread' },
                  { id: 'OPEN', label: 'Open' },
                  { id: 'RESOLVED', label: 'Resolved' },
                ] as const
              ).map((chip) => {
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setFilter(chip.id)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? 'bg-baby-600 text-white shadow-sm dark:bg-baby-500'
                        : 'bg-sky-50 text-slate-600 hover:bg-sky-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Conversation List */}
          <div className="wa-scroll min-h-0 flex-1 overflow-y-auto bg-white pb-20 dark:bg-slate-950 md:pb-2">
            {loadingThreads ? (
              <div className="flex h-44 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-baby-600" />
                Loading chats...
              </div>
            ) : visibleThreads.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-50 text-baby-600 dark:bg-slate-900 dark:text-baby-400">
                  <MessageSquarePlus className="h-5 w-5" />
                </div>
                <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {filter === 'UNREAD' ? 'All caught up!' : 'No conversations found'}
                </p>
                <p className="mt-1 max-w-[230px] text-xs text-slate-500 dark:text-slate-400">
                  {filter === 'UNREAD'
                    ? 'You have zero unread student messages right now.'
                    : 'Tap the blue button to start a new chat with any student.'}
                </p>
              </div>
            ) : (
              visibleThreads.map((t) => {
                const active = t.id === selectedThreadId;
                const name = t.student?.full_name || 'Student';
                const unread = Number(t.admin_unread_count || 0);
                const isRowTyping = Boolean(typingThreads[t.id]);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedThreadId(t.id)}
                    className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition active:bg-sky-50 dark:active:bg-slate-900 ${
                      active
                        ? 'bg-sky-50/90 dark:bg-slate-900'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/60'
                    }`}
                  >
                    {t.student?.avatar_url ? (
                      <img
                        src={t.student.avatar_url}
                        alt={name}
                        className="h-12 w-12 shrink-0 rounded-full object-cover ring-1 ring-sky-200/70"
                      />
                    ) : (
                      <div
                        className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-bold ${getAvatarTone(
                          t.student?.email || name
                        )}`}
                      >
                        {getInitials(name)}
                      </div>
                    )}

                    <div className="min-w-0 flex-1 border-b border-slate-100 py-1 dark:border-slate-800/80">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[15px] font-semibold text-slate-900 dark:text-slate-100 md:text-[14px]">
                          {name}
                        </p>
                        <span
                          className={`shrink-0 text-[11px] font-medium ${
                            unread > 0 || isRowTyping
                              ? 'font-semibold text-baby-600 dark:text-baby-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {formatInboxTime(t.last_message_at)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        {isRowTyping ? (
                          <p className="truncate text-[13px] font-semibold text-baby-600 dark:text-baby-400 md:text-xs animate-pulse">
                            typing...
                          </p>
                        ) : (
                          <p className="truncate text-[13px] text-slate-500 dark:text-slate-400 md:text-xs">
                            {t.last_message_preview || t.student?.email || 'Started a conversation'}
                          </p>
                        )}
                        <div className="flex shrink-0 items-center gap-1.5">
                          {t.status === 'RESOLVED' && unread === 0 && !isRowTyping && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-baby-700 dark:bg-baby-500/15 dark:text-baby-300">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Done
                            </span>
                          )}
                          {unread > 0 && (
                            <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-baby-600 px-1.5 text-[11px] font-bold text-white dark:bg-baby-500">
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Mobile Floating Blue New-Chat FAB */}
          {students.length > 0 && (
            <button
              type="button"
              onClick={() => setShowNewChatSheet(true)}
              aria-label="New student chat"
              className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-4 z-10 flex h-14 w-14 items-center justify-center rounded-2xl bg-baby-600 text-white shadow-[0_6px_18px_rgba(2,132,199,0.42)] transition active:scale-95 hover:bg-baby-700 dark:bg-baby-500 dark:hover:bg-baby-600 md:hidden"
            >
              <MessageSquarePlus className="h-6 w-6" />
            </button>
          )}

          {/* New Chat Student Picker Overlay (inside Inbox pane) */}
          {showNewChatSheet && (
            <div className="absolute inset-0 z-20 flex flex-col bg-white dark:bg-slate-950">
              <header className="flex shrink-0 items-center gap-2 bg-gradient-to-r from-baby-600 to-baby-500 px-3 pb-3 pt-[max(0.65rem,env(safe-area-inset-top))] text-white dark:border-b dark:border-slate-800 dark:from-slate-900 dark:to-slate-900 md:py-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowNewChatSheet(false);
                    setStudentPickerQuery('');
                  }}
                  aria-label="Close student picker"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h3 className="truncate text-[16px] font-bold leading-tight text-white">
                    Select Student
                  </h3>
                  <p className="text-[11px] text-sky-100/90 dark:text-slate-400">
                    {students.length} registered student{students.length === 1 ? '' : 's'}
                  </p>
                </div>
              </header>

              <div className="shrink-0 border-b border-slate-100 p-3 dark:border-slate-800">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    autoFocus
                    value={studentPickerQuery}
                    onChange={(e) => setStudentPickerQuery(e.target.value)}
                    placeholder="Type student name or email..."
                    className="w-full rounded-full bg-sky-50/80 py-2 pl-10 pr-4 text-[15px] text-slate-900 outline-none ring-1 ring-sky-100 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-baby-400 dark:bg-slate-900 dark:text-slate-100 dark:ring-slate-800 md:text-xs"
                  />
                </div>
              </div>

              <div className="wa-scroll min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800/80">
                {filteredStudents.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No matching students found.
                  </p>
                ) : (
                  filteredStudents.map((stu) => (
                    <button
                      key={stu.id}
                      type="button"
                      disabled={startingThread}
                      onClick={() => void handleStartStudentChat(stu.id)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition active:bg-sky-50 hover:bg-slate-50 disabled:opacity-50 dark:active:bg-slate-900 dark:hover:bg-slate-900"
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${getAvatarTone(
                          stu.email || stu.full_name
                        )}`}
                      >
                        {getInitials(stu.full_name)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {stu.full_name}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {stu.email}
                        </p>
                      </div>
                      {startingThread && (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin text-baby-600" />
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </section>

        {/* SCREEN 2 (Mobile) / RIGHT PANE (Desktop): Active Conversation */}
        <section
          className={`min-h-0 flex-1 flex-col overflow-hidden bg-[#F3F8FF] dark:bg-[#0B1120] ${
            selectedThreadId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedThread ? (
            <div className="wa-chat-bg flex h-full flex-col items-center justify-center p-8 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white text-baby-600 shadow-sm ring-1 ring-sky-100 dark:bg-slate-900 dark:text-baby-400 dark:ring-slate-800">
                <ShieldCheck className="h-8 w-8" />
              </div>
              <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-slate-100">
                ConceptCleared Mentor Desk
              </h3>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Select any student conversation from the left list to reply live with text, solution photos, or screenshots.
              </p>
              <div className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11px] font-medium text-slate-600 shadow-sm ring-1 ring-sky-100 dark:bg-slate-900 dark:text-slate-400 dark:ring-slate-800">
                <Lock className="h-3 w-3 text-baby-600 dark:text-baby-400" />
                Real-time SSE delivery &amp; read receipts enabled
              </div>
            </div>
          ) : (
            <>
              {/* ConceptCleared Blue Active Chat Top Bar */}
              <header className="flex shrink-0 select-none items-center justify-between gap-2 bg-gradient-to-r from-baby-600 to-baby-500 px-2 pb-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] text-white shadow-sm dark:border-b dark:border-slate-800 dark:from-slate-900 dark:to-slate-900 md:px-4 md:py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedThreadId(null)}
                    aria-label="Back to chats list"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15 md:hidden"
                  >
                    <ArrowLeft className="h-5 w-5" />
                  </button>

                  {selectedThread.student?.avatar_url ? (
                    <img
                      src={selectedThread.student.avatar_url}
                      alt={selectedThread.student.full_name}
                      className="h-9 w-9 shrink-0 rounded-full object-cover ring-1 ring-white/30"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/20 text-xs font-bold text-white ring-1 ring-white/30">
                      {getInitials(selectedThread.student?.full_name || 'Student')}
                    </div>
                  )}

                  <div className="min-w-0">
                    <h3 className="truncate text-[15px] font-semibold leading-tight text-white">
                      {selectedThread.student?.full_name || 'Student'}
                    </h3>
                    <p className="truncate text-[11.5px] leading-snug text-sky-100/90 dark:text-slate-400">
                      {isSelectedStudentTyping ? (
                        <span className="font-semibold text-white dark:text-baby-300 animate-pulse">
                          typing...
                        </span>
                      ) : (
                        <>
                          {selectedThread.student?.email}
                          {selectedThread.student?.target_exam
                            ? ` • ${selectedThread.student.target_exam.replace(/_/g, ' ')}`
                            : ''}
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={updatingStatus}
                  onClick={() => void handleToggleStatus()}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-xs font-semibold transition active:scale-95 disabled:opacity-50 ${
                    selectedThread.status === 'OPEN'
                      ? 'bg-white/20 text-white hover:bg-white/30'
                      : 'bg-white text-baby-700 hover:bg-sky-50 dark:bg-baby-500 dark:text-white'
                  }`}
                >
                  {selectedThread.status === 'OPEN' ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Resolve</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reopen</span>
                    </>
                  )}
                </button>
              </header>

              {/* Message Feed with Live Typing Bubble & Quote Reply */}
              <WhatsAppMessageList
                ref={messageListRef}
                messages={messages}
                viewerRole="ADMIN"
                loading={loadingMessages}
                loadingLabel="Loading messages..."
                incomingSenderLabel={selectedThread.student?.full_name || 'Student'}
                conversationKey={selectedThread.id}
                isOtherTyping={isSelectedStudentTyping}
                onReplySelect={setReplyTo}
                onImageClick={(url) => setLightboxUrl(url || null)}
                emptyContent={
                  <div className="rounded-2xl bg-white/95 px-4 py-2.5 text-center text-xs text-slate-600 shadow-sm ring-1 ring-sky-200/80 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800">
                    No messages yet. Type a message or attach a solution photo below.
                  </div>
                }
              />

              {/* Keyboard-Lifting Floating Pill Composer */}
              <WhatsAppComposer
                draft={draft}
                onDraftChange={handleDraftChange}
                onSend={() => void handleSendReply()}
                onAttachFile={(file) => void handleAttachFile(file)}
                pendingImage={pendingImage}
                onClearPendingImage={clearPendingImage}
                replyTo={replyTo}
                onCancelReply={() => setReplyTo(null)}
                sending={sending}
                placeholder={`Reply to ${selectedThread.student?.full_name?.split(' ')[0] || 'student'}`}
                sendAriaLabel="Send reply"
                isKeyboardOpen={isKeyboardOpen}
                onInputFocus={handleInputFocus}
                onInputBlur={handleInputBlur}
              />
            </>
          )}
        </section>
      </div>

      <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
