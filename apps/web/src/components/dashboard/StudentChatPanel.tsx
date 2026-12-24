'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Lock,
  ShieldCheck,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest, ApiClientError, getApiBaseUrl, getValidAccessToken } from '@/lib/api';
import { prepareChatImageFile } from '@/lib/chat-image';
import { encodeQuotedReply, type ReplyTarget } from '@/lib/chat-quote';
import { useMobileChatViewport } from '@/lib/use-mobile-chat-viewport';
import { ImageLightbox } from '@/components/chat/ImageLightbox';
import {
  WhatsAppMessageList,
  type WhatsAppMessageListHandle,
} from '@/components/chat/WhatsAppMessageList';
import { WhatsAppComposer } from '@/components/chat/WhatsAppComposer';

export interface ChatMessage {
  id: string;
  thread_id: string;
  sender_id: string;
  sender_role: 'STUDENT' | 'ADMIN';
  body: string;
  attachment_url?: string | null;
  read_at: string | null;
  created_at: string;
  /** True only while an optimistic message is still in flight */
  pending?: boolean;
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
  /** Retained for backward compatibility; mobile always opens as a locked full-screen chat */
  embeddedTab?: boolean;
}

const STARTER_PROMPTS = [
  'I have a doubt in a chapter PDF',
  'Need help choosing the right MHT-CET batch',
  'I need assistance with a recent UPI payment',
];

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
}: StudentChatPanelProps) {
  const [thread, setThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ReplyTarget | null>(null);
  const [pendingImage, setPendingImage] = useState<{ file: File; previewUrl: string } | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [liveConnected, setLiveConnected] = useState(false);
  const [adminTyping, setAdminTyping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const messageListRef = useRef<WhatsAppMessageListHandle | null>(null);
  const pendingPreviewUrlRef = useRef<string | null>(null);
  const lastCreatedAtRef = useRef<string | null>(null);
  const liveConnectedRef = useRef(false);
  const onUnreadClearedRef = useRef(onUnreadCleared);
  const adminTypingTimerRef = useRef<number | null>(null);
  const lastTypingEmitRef = useRef<number>(0);
  const stopTypingTimerRef = useRef<number | null>(null);
  const isLocallyTypingRef = useRef(false);

  liveConnectedRef.current = liveConnected;
  onUnreadClearedRef.current = onUnreadCleared;

  const handleKeyboardShrink = useCallback(() => {
    messageListRef.current?.scrollToBottomIfNear();
  }, []);

  const handleInputFocus = useCallback(() => {
    window.setTimeout(() => {
      messageListRef.current?.scrollToBottomIfNear();
    }, 260);
  }, []);

  const { isKeyboardOpen, mobileContainerStyle } = useMobileChatViewport(true, handleKeyboardShrink);

  const emitTypingStatus = useCallback((isTyping: boolean) => {
    if (isTyping) {
      const now = Date.now();
      if (isLocallyTypingRef.current && now - lastTypingEmitRef.current < 2200) {
        return;
      }
      isLocallyTypingRef.current = true;
      lastTypingEmitRef.current = now;
    } else {
      if (!isLocallyTypingRef.current) return;
      isLocallyTypingRef.current = false;
    }
    void apiRequest('/chat/my-thread/typing', {
      method: 'POST',
      auth: true,
      body: { isTyping },
    }).catch(() => undefined);
  }, []);

  const handleDraftChange = useCallback(
    (nextVal: string) => {
      setDraft(nextVal);
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
      }
      if (nextVal.trim().length > 0) {
        emitTypingStatus(true);
        stopTypingTimerRef.current = window.setTimeout(() => {
          emitTypingStatus(false);
        }, 2600);
      } else {
        emitTypingStatus(false);
      }
    },
    [emitTypingStatus]
  );

  const handleInputBlur = useCallback(() => {
    if (stopTypingTimerRef.current !== null) {
      window.clearTimeout(stopTypingTimerRef.current);
      stopTypingTimerRef.current = null;
    }
    emitTypingStatus(false);
  }, [emitTypingStatus]);

  const clearPendingImage = useCallback(() => {
    if (pendingPreviewUrlRef.current) {
      URL.revokeObjectURL(pendingPreviewUrlRef.current);
      pendingPreviewUrlRef.current = null;
    }
    setPendingImage(null);
  }, []);

  useEffect(() => {
    return () => {
      if (pendingPreviewUrlRef.current) {
        URL.revokeObjectURL(pendingPreviewUrlRef.current);
        pendingPreviewUrlRef.current = null;
      }
      if (adminTypingTimerRef.current !== null) {
        window.clearTimeout(adminTypingTimerRef.current);
      }
      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
      }
      if (isLocallyTypingRef.current) {
        void apiRequest('/chat/my-thread/typing', {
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

  const loadThread = useCallback(async (incremental = false) => {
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
        const confirmed = next.filter((m) => !m.pending);
        if (confirmed.length > 0) {
          lastCreatedAtRef.current = confirmed[confirmed.length - 1].created_at;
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
  }, []);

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
            isTyping?: boolean;
            senderRole?: 'STUDENT' | 'ADMIN';
          };

          if (payload.type === 'TYPING' && payload.senderRole === 'ADMIN') {
            if (adminTypingTimerRef.current !== null) {
              window.clearTimeout(adminTypingTimerRef.current);
              adminTypingTimerRef.current = null;
            }
            if (payload.isTyping) {
              setAdminTyping(true);
              adminTypingTimerRef.current = window.setTimeout(() => {
                setAdminTyping(false);
              }, 4500);
            } else {
              setAdminTyping(false);
            }
          } else if (payload.type === 'NEW_MESSAGE' && payload.message) {
            const incomingMsg = payload.message;
            if (incomingMsg.sender_role === 'ADMIN') {
              setAdminTyping(false);
              if (adminTypingTimerRef.current !== null) {
                window.clearTimeout(adminTypingTimerRef.current);
                adminTypingTimerRef.current = null;
              }
            }
            setMessages((prev) => {
              // Remove at most ONE matching optimistic bubble so rapid identical messages aren't both dropped
              let removedPending = false;
              const withoutOneMatchingPending =
                incomingMsg.sender_role === 'STUDENT'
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
                lastCreatedAtRef.current = confirmed[confirmed.length - 1].created_at;
              }
              return next;
            });
            if (incomingMsg.sender_role === 'ADMIN') {
              void apiRequest(`/chat/my-thread?after=${encodeURIComponent(incomingMsg.created_at)}`, {
                auth: true,
              }).catch(() => undefined);
              onUnreadClearedRef.current?.();
            }
          } else if (
            payload.type === 'MESSAGES_READ' &&
            payload.readByRole === 'ADMIN' &&
            payload.readAt
          ) {
            const readAtIso = payload.readAt;
            setMessages((prev) =>
              prev.map((m) =>
                m.sender_role === 'STUDENT' && !m.read_at ? { ...m, read_at: readAtIso } : m
              )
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

  const sendMessage = useCallback(
    async (textToSend?: string) => {
      const rawText = (textToSend ?? draft).trim();
      const activeReply = textToSend ? null : replyTo;
      const bodyText = encodeQuotedReply(activeReply, rawText);
      const imageToUpload = textToSend ? null : pendingImage;
      if ((!bodyText && !imageToUpload) || sending) return;

      if (stopTypingTimerRef.current !== null) {
        window.clearTimeout(stopTypingTimerRef.current);
        stopTypingTimerRef.current = null;
      }
      isLocallyTypingRef.current = false;

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: ChatMessage = {
        id: tempId,
        thread_id: thread?.id || 'pending',
        sender_id: 'self',
        sender_role: 'STUDENT',
        body: bodyText,
        attachment_url: imageToUpload?.previewUrl ?? null,
        read_at: null,
        created_at: new Date().toISOString(),
        pending: true,
      };

      setSending(true);
      setError(null);
      if (!textToSend) {
        setDraft('');
        setReplyTo(null);
      }
      setMessages((prev) => [...prev, optimisticMsg]);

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

        const res = await apiRequest<{ message: ChatMessage; thread: ChatThread }>(
          '/chat/my-thread/messages',
          {
            method: 'POST',
            auth: true,
            body: requestBody,
          }
        );

        if (imageToUpload) clearPendingImage();
        setThread(res.data.thread);
        setMessages((prev) => {
          const cleaned = prev.filter((m) => m.id !== tempId);
          const next = mergeUniqueMessages(cleaned, [res.data.message]);
          const confirmed = next.filter((m) => !m.pending);
          if (confirmed.length > 0) {
            lastCreatedAtRef.current = confirmed[confirmed.length - 1].created_at;
          }
          return next;
        });
      } catch (err) {
        setMessages((prev) => prev.filter((m) => m.id !== tempId));
        if (!textToSend) {
          setDraft(rawText);
          if (activeReply) setReplyTo(activeReply);
        }
        setError(err instanceof ApiClientError ? err.message : 'Failed to send message');
      } finally {
        setSending(false);
      }
    },
    [draft, replyTo, pendingImage, sending, thread?.id, clearPendingImage]
  );

  return (
    <div
      style={mobileContainerStyle}
      className="fixed inset-x-0 top-0 z-[70] flex h-[100dvh] touch-none overscroll-none flex-col overflow-hidden bg-[#F3F8FF] dark:bg-[#0B1120] md:static md:z-auto md:h-[660px] md:touch-auto md:rounded-2xl md:border md:border-sky-200/80 md:shadow-md md:dark:border-slate-800"
    >
      {/* ConceptCleared Blue & White Native Top App Bar */}
      <header className="flex shrink-0 select-none items-center justify-between gap-2 bg-gradient-to-r from-baby-600 to-baby-500 px-2 pb-2.5 pt-[max(0.6rem,env(safe-area-inset-top))] text-white shadow-sm dark:border-b dark:border-slate-800 dark:from-slate-900 dark:to-slate-900 md:px-4 md:py-3">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white transition active:bg-white/15 md:hidden"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
          )}

          <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/20 text-white ring-1 ring-white/30 dark:bg-baby-500/20 dark:text-baby-300 dark:ring-baby-400/30">
            <ShieldCheck className="h-5 w-5" />
            <span
              className={`absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-baby-600 dark:ring-slate-900 ${
                liveConnected ? 'bg-emerald-400' : 'bg-amber-300'
              }`}
            />
          </div>

          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-tight tracking-tight text-white">
              ConceptCleared Mentors
            </h2>
            <p className="truncate text-[11.5px] leading-snug text-sky-100/95 dark:text-slate-400">
              {adminTyping ? (
                <span className="inline-flex items-center gap-1 font-semibold text-white dark:text-baby-300 animate-pulse">
                  typing...
                </span>
              ) : liveConnected ? (
                'online • real-time support'
              ) : (
                'connecting...'
              )}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 pr-1">
          {thread?.status === 'RESOLVED' && (
            <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-white">
              Resolved
            </span>
          )}
          <span
            className={`hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold md:inline-flex ${
              liveConnected ? 'bg-white/15 text-white' : 'bg-black/20 text-white/75'
            }`}
          >
            {liveConnected ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
            {liveConnected ? 'Live' : 'Syncing'}
          </span>
        </div>
      </header>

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

      {/* Blue & White Message Feed with Live Typing Bubble & Quote Reply */}
      <WhatsAppMessageList
        ref={messageListRef}
        messages={messages}
        viewerRole="STUDENT"
        loading={loading}
        loadingLabel="Loading your messages..."
        incomingSenderLabel="ConceptCleared Mentor"
        conversationKey={thread?.id || 'student-chat'}
        isOtherTyping={adminTyping}
        onReplySelect={setReplyTo}
        onImageClick={(url) => setLightboxUrl(url || null)}
        emptyContent={
          <div className="mx-auto flex max-w-sm flex-col items-center text-center">
            <div className="inline-flex items-center gap-2 rounded-2xl bg-white/95 px-4 py-2.5 text-[11.5px] leading-relaxed text-slate-600 shadow-sm ring-1 ring-sky-200/80 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800">
              <Lock className="h-3.5 w-3.5 shrink-0 text-baby-600 dark:text-baby-400" />
              <span>
                Direct private chat with ConceptCleared Mentors. Ask chapter doubts or send screenshots — replies arrive live.
              </span>
            </div>

            <div className="mt-4 flex w-full flex-col gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={sending}
                  onClick={() => void sendMessage(prompt)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white px-4 py-2.5 text-xs font-semibold text-baby-700 shadow-sm ring-1 ring-sky-200/80 transition active:scale-[0.98] hover:bg-sky-50 dark:bg-slate-800 dark:text-baby-300 dark:ring-slate-700 dark:hover:bg-slate-700/80"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-baby-500" />
                  <span>{prompt}</span>
                </button>
              ))}
            </div>
          </div>
        }
      />

      {/* Keyboard-Lifting Floating Pill Composer */}
      <WhatsAppComposer
        draft={draft}
        onDraftChange={handleDraftChange}
        onSend={() => void sendMessage()}
        onAttachFile={(file) => void handleAttachFile(file)}
        pendingImage={pendingImage}
        onClearPendingImage={clearPendingImage}
        replyTo={replyTo}
        onCancelReply={() => setReplyTo(null)}
        sending={sending}
        placeholder="Message"
        sendAriaLabel="Send message"
        isKeyboardOpen={isKeyboardOpen}
        onInputFocus={handleInputFocus}
        onInputBlur={handleInputBlur}
      />

      <ImageLightbox src={lightboxUrl} onClose={() => setLightboxUrl(null)} />
    </div>
  );
}
