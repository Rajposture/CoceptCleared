'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCheck,
  ImagePlus,
  Loader2,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError, getApiBaseUrl, getValidAccessToken } from '@/lib/api';
import { formatChatDateLabel, isDifferentDay, prepareChatImageFile } from '@/lib/chat-image';
import { ImageLightbox } from '@/components/chat/ImageLightbox';

export interface ChatMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role: 'STUDENT' | 'ADMIN';
  body: string;
  attachment_url?: string | null;
  read_at: string | null;
  created_at: string;
}

interface ChatThread {
  id: string;
  student_id: string;
  status: 'OPEN' | 'RESOLVED';
  last_message_preview: string | null;
  last_message_at: string;
  student_unread_count: number;
  admin_unread_count: number;
}

interface StudentChatPanelProps {
  onUnreadCleared?: () => void;
  onBack?: () => void;
  /** When mounted on the dedicated /chat tab, stays cleanly framed above the 3-tab bottom bar */
  embeddedTab?: boolean;
}

const STARTER_PROMPTS = [
  'I have a doubt in a chapter PDF',
  'Need help choosing the right MHT-CET batch',
  'I need assistance with a recent UPI payment',
];

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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

export function StudentChatPanel({
  onUnreadCleared,
  onBack,
  embeddedTab = false,
}: StudentChatPanelProps) {
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastCreatedAtRef = useRef<string | null>(null);
  const liveConnectedRef = useRef(false);
  const onUnreadClearedRef = useRef(onUnreadCleared);
  liveConnectedRef.current = liveConnected;
  onUnreadClearedRef.current = onUnreadCleared;

  const scrollToBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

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

  const loadThread = useCallback(
    async (incremental = false) => {
      try {
        const afterParam =
          incremental && lastCreatedAtRef.current
            ? `?after=${encodeURIComponent(lastCreatedAtRef.current)}`
            : '';
        const res = await apiRequest<{ thread: ChatThread; messages: ChatMessage[] }>(
          `/chat/my-thread${afterParam}`,
          { auth: true }
        );
        setThread(res.data.thread);
        setMessages((prev) => {
          const next = incremental
            ? mergeUniqueMessages(prev, res.data.messages)
            : res.data.messages;
          if (next.length > 0) {
            lastCreatedAtRef.current = next[next.length - 1].created_at;
          }
          return next;
        });
        setError(null);
        onUnreadClearedRef.current?.();
      } catch (err) {
        if (!incremental) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to load chat');
        }
      } finally {
        if (!incremental) setLoading(false);
      }
    },
    []
  );

  // Initial load + resilient auto-reconnecting SSE stream with fresh JWT refresh + adaptive polling
  useEffect(() => {
    let active = true;
    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;

    void loadThread(false);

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
            message?: ChatMessage;
            status?: 'OPEN' | 'RESOLVED';
            readByRole?: 'STUDENT' | 'ADMIN';
            readAt?: string;
          };

          if (payload.type === 'NEW_MESSAGE' && payload.message) {
            const incomingMsg = payload.message;
            setMessages((prev) => {
              const next = mergeUniqueMessages(prev, [incomingMsg]);
              if (next.length > 0) {
                lastCreatedAtRef.current = next[next.length - 1].created_at;
              }
              return next;
            });
            if (incomingMsg.sender_role === 'ADMIN') {
              void apiRequest(`/chat/my-thread?after=${encodeURIComponent(incomingMsg.created_at)}`, {
                auth: true,
              }).catch(() => undefined);
              onUnreadClearedRef.current?.();
            }
          } else if (payload.type === 'MESSAGES_READ' && payload.readByRole === 'ADMIN' && payload.readAt) {
            const readAtIso = payload.readAt;
            setMessages((prev) =>
              prev.map((m) => (m.sender_role === 'STUDENT' && !m.read_at ? { ...m, read_at: readAtIso } : m))
            );
          } else if (payload.type === 'THREAD_UPDATED' && payload.status) {
            setThread((prev) => (prev ? { ...prev, status: payload.status! } : prev));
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
      // Poll every 4s when SSE is disconnected; light reconciliation every 16s when live
      if (!liveConnectedRef.current || ticks % 4 === 0) {
        void loadThread(true);
      }
    }, 4000);

    return () => {
      active = false;
      es?.close();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      window.clearInterval(pollId);
    };
  }, [loadThread]);

  useEffect(() => {
    scrollToBottom();
  }, [messages.length, scrollToBottom]);

  const sendMessage = async (textToSend?: string) => {
    const bodyText = (textToSend ?? draft).trim();
    const imageToUpload = textToSend ? null : pendingImage;
    if ((!bodyText && !imageToUpload) || sending) return;

    setSending(true);
    setError(null);
    if (!textToSend) setDraft('');

    try {
      let requestBody: Record<string, unknown> | FormData;
      if (imageToUpload) {
        const fd = new FormData();
        fd.append('image', imageToUpload.file, imageToUpload.file.name);
        if (bodyText) fd.append('body', bodyText);
        requestBody = fd;
      } else {
        requestBody = { body: bodyText };
      }

      const res = await apiRequest<{ message: ChatMessage; thread: ChatThread }>('/chat/my-thread/messages', {
        method: 'POST',
        auth: true,
        body: requestBody,
      });

      if (imageToUpload) clearPendingImage();
      setThread(res.data.thread);
      setMessages((prev) => {
        const next = mergeUniqueMessages(prev, [res.data.message]);
        if (next.length > 0) {
          lastCreatedAtRef.current = next[next.length - 1].created_at;
        }
        return next;
      });
    } catch (err) {
      if (!textToSend) setDraft(bodyText);
      setError(err instanceof ApiClientError ? err.message : 'Failed to send message');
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

  const shellClass = embeddedTab
    ? 'flex h-[calc(100dvh-8.25rem)] flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-[#f4f7fb] shadow-sm dark:border-slate-800 dark:bg-slate-950 md:h-[calc(100dvh-7.5rem)] lg:h-[640px] lg:bg-white lg:dark:bg-slate-900'
    : 'fixed inset-0 z-50 flex h-[100dvh] flex-col overflow-hidden bg-[#f4f7fb] dark:bg-slate-950 lg:static lg:z-auto lg:h-[620px] lg:rounded-2xl lg:border lg:border-slate-200 lg:bg-white lg:shadow-sm lg:dark:border-slate-800 lg:dark:bg-slate-900';

  return (
    <div className={shellClass}>
      {/* Native Android Top App Bar (Full-Screen on Mobile, Card Header on Desktop) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 pb-2.5 pt-[max(0.65rem,env(safe-area-inset-top))] shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:bg-slate-50/70 lg:px-4 lg:py-3 lg:shadow-none lg:dark:bg-slate-950/60">
        <div className="flex min-w-0 items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to dashboard"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-700 transition active:bg-slate-100 dark:text-slate-200 dark:active:bg-slate-800 lg:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-baby-500 to-baby-600 text-white shadow-sm lg:h-10 lg:w-10 lg:rounded-xl">
            <ShieldCheck className="h-4 w-4 lg:h-5 lg:w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-bold text-slate-900 dark:text-slate-100">
              Mentor &amp; Admin Desk
            </h2>
            <p className="flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
              <span
                className={`inline-block h-1.5 w-1.5 rounded-full ${
                  liveConnected ? 'bg-emerald-500' : 'bg-amber-400'
                }`}
              />
              {liveConnected ? 'Online • Real-time support' : 'Reconnecting...'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {thread?.status === 'RESOLVED' && (
            <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              Resolved
            </span>
          )}
          <span
            className={`hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold lg:inline-flex ${
              liveConnected
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            {liveConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {liveConnected ? 'Live' : 'Syncing'}
          </span>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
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

      {/* Messages Area */}
      <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {loading ? (
          <div className="flex h-full items-center justify-center text-sm text-slate-400">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading your conversation...
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-baby-50 text-baby-600 dark:bg-baby-950/40 dark:text-baby-300">
              <MessageSquare className="h-6 w-6" />
            </div>
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">
              Start a conversation with Admin
            </h3>
            <p className="mt-1 max-w-xs text-xs text-slate-500 dark:text-slate-400">
              Ask doubts or attach a screenshot / photo of any question — replies appear here in real time.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(prompt)}
                  className="inline-flex items-center gap-1 rounded-full border border-baby-200 bg-baby-50/70 px-3 py-1.5 text-xs font-medium text-baby-700 transition hover:bg-baby-100 dark:border-baby-800/60 dark:bg-baby-950/40 dark:text-baby-300"
                >
                  <Sparkles className="h-3 w-3" />
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isStudent = msg.sender_role === 'STUDENT';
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
                <div className={`flex ${isStudent ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[84%] rounded-2xl px-3.5 py-2.5 text-sm shadow-xs sm:max-w-[72%] ${
                      isStudent
                        ? 'rounded-br-md bg-gradient-to-r from-baby-500 to-baby-600 text-white'
                        : 'rounded-bl-md border border-slate-200 bg-slate-50 text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {!isStudent && (
                      <div className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-baby-600 dark:text-baby-300">
                        <ShieldCheck className="h-3 w-3" />
                        Admin Team
                      </div>
                    )}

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
                        isStudent ? 'text-white/80' : 'text-slate-400'
                      }`}
                    >
                      <span>{formatTime(msg.created_at)}</span>
                      {isStudent &&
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
              alt="Selected screenshot preview"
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

      {/* Native Android Sticky Bottom Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
        className="shrink-0 border-t border-slate-200/80 bg-white px-2.5 pb-[max(0.65rem,env(safe-area-inset-bottom))] pt-2 dark:border-slate-800 dark:bg-slate-900 lg:bg-slate-50/70 lg:p-3 lg:dark:bg-slate-950/60"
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
            title="Attach photo or screenshot (PNG, JPG, WebP)"
            aria-label="Attach photo or screenshot"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-slate-50 text-slate-600 transition active:scale-95 hover:border-baby-300 hover:bg-baby-50 hover:text-baby-600 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 lg:h-[42px] lg:w-[42px] lg:rounded-xl lg:bg-white lg:dark:bg-slate-900"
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
                void sendMessage();
              }
            }}
            placeholder={
              pendingImage
                ? 'Add a caption (optional)...'
                : 'Message Admin or attach screenshot...'
            }
            className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-baby-400 focus:bg-white focus:ring-2 focus:ring-baby-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:focus:bg-slate-900 lg:min-h-[42px] lg:rounded-xl lg:bg-white lg:py-2.5 lg:dark:bg-slate-900"
          />
          <button
            type="submit"
            disabled={sending || (draft.trim().length === 0 && !pendingImage)}
            aria-label="Send message"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-baby-500 text-sm font-semibold text-white shadow-sm transition active:scale-95 hover:bg-baby-600 disabled:cursor-not-allowed disabled:opacity-50 lg:h-[42px] lg:w-auto lg:rounded-xl lg:px-4"
          >
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span className="hidden lg:inline">Send</span>
          </button>
        </div>
      </form>

      <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
