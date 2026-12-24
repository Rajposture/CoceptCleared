'use client';

import React, { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Check, CheckCheck, ChevronDown, Clock, Copy, Loader2, Reply } from 'lucide-react';
import { formatChatDateLabel, isDifferentDay } from '@/lib/chat-image';
import { parseQuotedReply, stripQuotePrefix, type ReplyTarget } from '@/lib/chat-quote';
import type { ChatMessage } from '@/components/dashboard/StudentChatPanel';

export interface WhatsAppMessageListHandle {
  scrollToBottom: (behavior?: ScrollBehavior) => void;
  scrollToBottomIfNear: () => void;
}

interface WhatsAppMessageListProps {
  messages: ChatMessage[];
  viewerRole: 'STUDENT' | 'ADMIN';
  loading?: boolean;
  loadingLabel?: string;
  incomingSenderLabel?: string;
  emptyContent?: React.ReactNode;
  onImageClick: (url: string) => void;
  onReplySelect?: (target: ReplyTarget) => void;
  /** True when the remote participant is actively typing */
  isOtherTyping?: boolean;
  /** Changing this key (e.g. thread switch) resets scroll tracking to pin bottom immediately */
  conversationKey?: string;
}

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const WhatsAppMessageList = React.forwardRef<
  WhatsAppMessageListHandle,
  WhatsAppMessageListProps
>(function WhatsAppMessageList(
  {
    messages,
    viewerRole,
    loading = false,
    loadingLabel = 'Loading conversation...',
    incomingSenderLabel,
    emptyContent,
    onImageClick,
    onReplySelect,
    isOtherTyping = false,
    conversationKey = 'default',
  },
  ref
) {
  const scrollElRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const initializedKeyRef = useRef<string | null>(null);
  const prevCountRef = useRef(0);

  const [showScrollDown, setShowScrollDown] = useState(false);
  const [pendingBelowCount, setPendingBelowCount] = useState(0);
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollElRef.current;
    if (!el) return;
    if (behavior === 'smooth') {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    } else {
      el.scrollTop = el.scrollHeight;
    }
    isNearBottomRef.current = true;
    setShowScrollDown(false);
    setPendingBelowCount(0);
  }, []);

  const scrollToBottomIfNear = useCallback(() => {
    if (isNearBottomRef.current) {
      scrollToBottom('auto');
    }
  }, [scrollToBottom]);

  useImperativeHandle(
    ref,
    () => ({
      scrollToBottom,
      scrollToBottomIfNear,
    }),
    [scrollToBottom, scrollToBottomIfNear]
  );

  // Reset tracking whenever the active conversation changes
  useEffect(() => {
    initializedKeyRef.current = null;
    prevCountRef.current = 0;
    isNearBottomRef.current = true;
    setShowScrollDown(false);
    setPendingBelowCount(0);
    setActiveActionMsgId(null);
  }, [conversationKey]);

  // Auto-scroll on initial load, own sent message, or when already near the bottom
  useEffect(() => {
    if (loading) return;

    const count = messages.length;
    const isFirstPaintForThread = initializedKeyRef.current !== conversationKey;

    if (isFirstPaintForThread) {
      initializedKeyRef.current = conversationKey;
      prevCountRef.current = count;
      window.requestAnimationFrame(() => scrollToBottom('auto'));
      return;
    }

    if (count > prevCountRef.current) {
      const added = count - prevCountRef.current;
      const latest = messages[count - 1];
      const sentByMe = latest?.sender_role === viewerRole;

      if (sentByMe || isNearBottomRef.current) {
        window.requestAnimationFrame(() => scrollToBottom(sentByMe ? 'smooth' : 'auto'));
      } else {
        setPendingBelowCount((c) => c + added);
        setShowScrollDown(true);
      }
    }

    prevCountRef.current = count;
  }, [messages, loading, viewerRole, conversationKey, scrollToBottom]);

  // Gently reveal incoming typing bubble if user is already at/near the bottom
  useEffect(() => {
    if (isOtherTyping && isNearBottomRef.current) {
      window.requestAnimationFrame(() => scrollToBottom('smooth'));
    }
  }, [isOtherTyping, scrollToBottom]);

  const handleScroll = useCallback(() => {
    const el = scrollElRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 110;
    isNearBottomRef.current = nearBottom;
    if (nearBottom) {
      setShowScrollDown(false);
      setPendingBelowCount(0);
    } else if (distanceFromBottom > 180) {
      setShowScrollDown(true);
    }
  }, []);

  const handleCopyMessage = useCallback(async (msg: ChatMessage) => {
    const text = stripQuotePrefix(msg.body || '');
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
        setActiveActionMsgId((prev) => (prev === msg.id ? null : prev));
      }, 1100);
    } catch {
      // Clipboard unavailable
    }
  }, []);

  const triggerReply = useCallback(
    (msg: ChatMessage, isMine: boolean) => {
      if (!onReplySelect) return;
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        try {
          navigator.vibrate(8);
        } catch {
          // Ignore unsupported vibrate
        }
      }
      const cleanText = stripQuotePrefix(msg.body || '');
      onReplySelect({
        id: msg.id,
        senderLabel: isMine
          ? 'You'
          : incomingSenderLabel || (viewerRole === 'STUDENT' ? 'ConceptCleared Mentor' : 'Student'),
        snippet: cleanText || (msg.attachment_url ? '📷 Photo' : 'Message'),
      });
      setActiveActionMsgId(null);
    },
    [onReplySelect, incomingSenderLabel, viewerRole]
  );

  return (
    <div
      className="wa-chat-bg relative flex min-h-0 flex-1 flex-col overflow-hidden"
      onClick={() => {
        if (activeActionMsgId) setActiveActionMsgId(null);
      }}
    >
      <div
        ref={scrollElRef}
        onScroll={handleScroll}
        className="wa-scroll min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/95 px-4 py-2 text-xs font-medium text-slate-600 shadow-sm ring-1 ring-sky-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-baby-600 dark:text-baby-400" />
              {loadingLabel}
            </div>
          </div>
        ) : messages.length === 0 && !isOtherTyping ? (
          <div className="flex min-h-full flex-col items-center justify-center py-6">
            {emptyContent}
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col pb-1">
            <div className="mb-2 flex justify-center">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-3 py-1 text-[10.5px] font-medium text-slate-500 shadow-2xs ring-1 ring-slate-200/80 dark:bg-slate-800/90 dark:text-slate-400 dark:ring-slate-700/80">
                <Clock className="h-3 w-3 text-baby-600 dark:text-baby-400" />
                Messages &amp; photos automatically disappear after 7 days
              </span>
            </div>
            {messages.map((msg, idx) => {
              const isMine = msg.sender_role === viewerRole;
              const isPending = Boolean(msg.pending);
              const prevMsg = messages[idx - 1];
              const showDate = isDifferentDay(prevMsg?.created_at, msg.created_at);
              const isFirstInGroup =
                showDate || !prevMsg || prevMsg.sender_role !== msg.sender_role;
              const parsed = parseQuotedReply(msg.body || '');
              const hasText = Boolean(parsed.text.trim()) || Boolean(parsed.quote);
              const hasImageOnly = Boolean(msg.attachment_url) && !hasText;
              const actionsOpen = activeActionMsgId === msg.id;

              return (
                <React.Fragment key={msg.id}>
                  {showDate && (
                    <div className="sticky top-1 z-[5] my-2.5 flex justify-center">
                      <span className="rounded-full bg-white/95 px-3 py-1 text-[11px] font-semibold tracking-wide text-slate-500 shadow-sm ring-1 ring-sky-100/90 backdrop-blur-sm dark:bg-slate-800/95 dark:text-slate-300 dark:ring-slate-700/80">
                        {formatChatDateLabel(msg.created_at)}
                      </span>
                    </div>
                  )}

                  <div
                    className={`wa-msg-in group flex items-center gap-1.5 ${
                      isMine ? 'justify-end' : 'justify-start'
                    } ${isFirstInGroup ? 'mt-2' : 'mt-[3px]'}`}
                  >
                    {/* Quick Reply/Copy action pill (appears left of outgoing bubbles on hover or tap) */}
                    {isMine && !isPending && (onReplySelect || hasText) && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`flex shrink-0 items-center gap-0.5 rounded-full bg-white/95 p-0.5 shadow-sm ring-1 ring-sky-100 transition-opacity dark:bg-slate-800 dark:ring-slate-700 ${
                          actionsOpen ? 'opacity-100' : 'pointer-events-none opacity-0 md:pointer-events-auto md:group-hover:opacity-100'
                        }`}
                      >
                        {onReplySelect && (
                          <button
                            type="button"
                            onClick={() => triggerReply(msg, isMine)}
                            aria-label="Reply to message"
                            title="Reply"
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-sky-50 hover:text-baby-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {hasText && (
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg)}
                            aria-label="Copy message"
                            title="Copy"
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-sky-50 hover:text-baby-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}

                    <div
                      onClick={(e) => {
                        if (isPending) return;
                        e.stopPropagation();
                        setActiveActionMsgId((prev) => (prev === msg.id ? null : msg.id));
                      }}
                      className={`relative max-w-[84%] min-w-[78px] cursor-pointer shadow-[0_1px_2px_rgba(15,23,42,0.08)] sm:max-w-[72%] ${
                        isMine
                          ? `bg-baby-600 text-white dark:bg-baby-600 dark:text-white ${
                              isFirstInGroup ? 'rounded-xl rounded-tr-[3px]' : 'rounded-xl'
                            }`
                          : `bg-white text-slate-900 ring-1 ring-slate-200/75 dark:bg-slate-800 dark:text-slate-100 dark:ring-slate-700/70 ${
                              isFirstInGroup ? 'rounded-xl rounded-tl-[3px]' : 'rounded-xl'
                            }`
                      } ${hasImageOnly ? 'p-1' : 'px-2.5 pb-1.5 pt-1.5'} ${
                        isPending ? 'opacity-90' : ''
                      }`}
                    >
                      {/* Corner speech-bubble tail on first message of a run */}
                      {isFirstInGroup && isMine && (
                        <svg
                          viewBox="0 0 8 13"
                          width="8"
                          height="13"
                          aria-hidden="true"
                          className="pointer-events-none absolute -right-[7px] top-0 fill-baby-600"
                        >
                          <path d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z" />
                        </svg>
                      )}
                      {isFirstInGroup && !isMine && (
                        <svg
                          viewBox="0 0 8 13"
                          width="8"
                          height="13"
                          aria-hidden="true"
                          className="pointer-events-none absolute -left-[7px] top-0 fill-white dark:fill-slate-800"
                        >
                          <path d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z" />
                        </svg>
                      )}

                      {!isMine && isFirstInGroup && incomingSenderLabel && !hasImageOnly && (
                        <div className="mb-0.5 text-[11px] font-bold leading-tight text-baby-600 dark:text-baby-400">
                          {incomingSenderLabel}
                        </div>
                      )}

                      {/* Embedded WhatsApp-style Quote Reply Card */}
                      {parsed.quote && (
                        <div
                          className={`mb-1.5 rounded-lg border-l-[3px] px-2.5 py-1.5 text-[12px] leading-snug ${
                            isMine
                              ? 'border-white/90 bg-black/15 text-white/95'
                              : 'border-baby-500 bg-sky-50 text-slate-700 dark:bg-slate-900/70 dark:text-slate-300'
                          }`}
                        >
                          <p
                            className={`truncate text-[11px] font-bold ${
                              isMine ? 'text-sky-100' : 'text-baby-600 dark:text-baby-400'
                            }`}
                          >
                            {parsed.quote.sender}
                          </p>
                          <p className="line-clamp-2 opacity-90">{parsed.quote.snippet}</p>
                        </div>
                      )}

                      {msg.attachment_url && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onImageClick(msg.attachment_url || '');
                          }}
                          className={`relative block overflow-hidden rounded-lg bg-black/5 text-left transition active:opacity-90 ${
                            hasText ? 'mb-1.5' : ''
                          }`}
                        >
                          <img
                            src={msg.attachment_url}
                            alt="Chat attachment"
                            loading="lazy"
                            onLoad={scrollToBottomIfNear}
                            className="max-h-64 w-full max-w-[260px] object-cover sm:max-w-[300px]"
                          />
                          {hasImageOnly && (
                            <span className="absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur-sm">
                              <span>{formatMessageTime(msg.created_at)}</span>
                              {isMine &&
                                (isPending ? (
                                  <Clock className="h-3 w-3 text-white/80" aria-label="Sending" />
                                ) : msg.read_at ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-sky-300" aria-label="Read" />
                                ) : (
                                  <Check className="h-3.5 w-3.5 text-white/85" aria-label="Sent" />
                                ))}
                            </span>
                          )}
                        </button>
                      )}

                      {hasText && (
                        <div className="flow-root text-[14.5px] leading-[1.42] sm:text-[14px]">
                          <span className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                            {parsed.text}
                          </span>
                          {/* Inline bottom-right timestamp + sending/sent/read status ticks */}
                          <span
                            className={`float-right ml-2.5 mt-1.5 inline-flex select-none items-center gap-0.5 align-bottom text-[10.5px] leading-none ${
                              isMine ? 'text-sky-100/90' : 'text-slate-400 dark:text-slate-400'
                            }`}
                          >
                            <span>{formatMessageTime(msg.created_at)}</span>
                            {isMine &&
                              (isPending ? (
                                <Clock className="h-3 w-3 text-sky-100/80" aria-label="Sending" />
                              ) : msg.read_at ? (
                                <CheckCheck
                                  className="h-3.5 w-3.5 text-white"
                                  aria-label="Read"
                                />
                              ) : (
                                <Check
                                  className="h-3.5 w-3.5 text-sky-100/80"
                                  aria-label="Sent"
                                />
                              ))}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Quick Reply/Copy action pill (appears right of incoming bubbles on hover or tap) */}
                    {!isMine && (onReplySelect || hasText) && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`flex shrink-0 items-center gap-0.5 rounded-full bg-white/95 p-0.5 shadow-sm ring-1 ring-sky-100 transition-opacity dark:bg-slate-800 dark:ring-slate-700 ${
                          actionsOpen ? 'opacity-100' : 'pointer-events-none opacity-0 md:pointer-events-auto md:group-hover:opacity-100'
                        }`}
                      >
                        {onReplySelect && (
                          <button
                            type="button"
                            onClick={() => triggerReply(msg, isMine)}
                            aria-label="Reply to message"
                            title="Reply"
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-sky-50 hover:text-baby-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            <Reply className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {hasText && (
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg)}
                            aria-label="Copy message"
                            title="Copy"
                            className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 transition hover:bg-sky-50 hover:text-baby-600 dark:text-slate-300 dark:hover:bg-slate-700"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="h-3.5 w-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </React.Fragment>
              );
            })}

            {/* Live Incoming 3-Dot Typing Bubble */}
            {isOtherTyping && (
              <div className="wa-msg-in mt-2 flex justify-start" aria-live="polite" aria-label="Typing">
                <div className="relative inline-flex items-center gap-1.5 rounded-xl rounded-tl-[3px] bg-white px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.08)] ring-1 ring-slate-200/75 dark:bg-slate-800 dark:ring-slate-700/70">
                  <svg
                    viewBox="0 0 8 13"
                    width="8"
                    height="13"
                    aria-hidden="true"
                    className="pointer-events-none absolute -left-[7px] top-0 fill-white dark:fill-slate-800"
                  >
                    <path d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z" />
                  </svg>
                  <span
                    className="wa-typing-dot h-2 w-2 rounded-full bg-baby-500"
                    style={{ animationDelay: '0ms' }}
                  />
                  <span
                    className="wa-typing-dot h-2 w-2 rounded-full bg-baby-500"
                    style={{ animationDelay: '160ms' }}
                  />
                  <span
                    className="wa-typing-dot h-2 w-2 rounded-full bg-baby-500"
                    style={{ animationDelay: '320ms' }}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Floating scroll-to-bottom FAB */}
      {showScrollDown && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            scrollToBottom('smooth');
          }}
          aria-label="Scroll to latest messages"
          className="absolute bottom-3 right-3 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-sky-200/80 bg-white text-baby-700 shadow-md transition active:scale-95 hover:bg-sky-50 dark:border-slate-700 dark:bg-slate-800 dark:text-baby-300"
        >
          <ChevronDown className="h-5 w-5" />
          {pendingBelowCount > 0 && (
            <span className="absolute -top-2 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-baby-600 px-1 text-[10px] font-bold text-white shadow-sm">
              {pendingBelowCount > 99 ? '99+' : pendingBelowCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
});
