'use client';

import React, { useEffect, useRef } from 'react';
import { ImagePlus, Loader2, Send, X } from 'lucide-react';
import type { ReplyTarget } from '@/lib/chat-quote';

interface PendingImage {
  file: File;
  previewUrl: string;
}

interface WhatsAppComposerProps {
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onAttachFile: (file: File | null | undefined) => void;
  pendingImage: PendingImage | null;
  onClearPendingImage: () => void;
  replyTo?: ReplyTarget | null;
  onCancelReply?: () => void;
  sending: boolean;
  placeholder: string;
  sendAriaLabel?: string;
  isKeyboardOpen?: boolean;
  onInputFocus?: () => void;
  onInputBlur?: () => void;
}

export function WhatsAppComposer({
  draft,
  onDraftChange,
  onSend,
  onAttachFile,
  pendingImage,
  onClearPendingImage,
  replyTo = null,
  onCancelReply,
  sending,
  placeholder,
  sendAriaLabel = 'Send message',
  isKeyboardOpen = false,
  onInputFocus,
  onInputBlur,
}: WhatsAppComposerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Auto-grow textarea cleanly from 1 line up to ~4 lines (112px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [draft]);

  // Automatically focus input when user taps Reply on any message
  useEffect(() => {
    if (replyTo) {
      textareaRef.current?.focus();
    }
  }, [replyTo]);

  const handleClearImage = () => {
    onClearPendingImage();
    if (fileInputRef.current) fileInputRef.current.value = '';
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
          onAttachFile(file);
          return;
        }
      }
    }
  };

  const canSend = !sending && (draft.trim().length > 0 || Boolean(pendingImage));

  const triggerSend = () => {
    if (!canSend) return;
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      try {
        navigator.vibrate(8);
      } catch {
        // Ignore unsupported haptic
      }
    }
    onSend();
  };

  const charsLeft = 1850 - draft.length;

  return (
    <div className="wa-chat-bg shrink-0">
      {/* Quote Reply Preview Dock */}
      {replyTo && (
        <div className="mx-2.5 mb-1.5 flex items-center justify-between gap-2.5 rounded-2xl border border-sky-200/80 border-l-4 border-l-baby-600 bg-white/95 px-3 py-2 shadow-sm dark:border-slate-700 dark:border-l-baby-500 dark:bg-slate-900">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold text-baby-600 dark:text-baby-400">
              Replying to {replyTo.senderLabel}
            </p>
            <p className="truncate text-xs text-slate-600 dark:text-slate-300">
              {replyTo.snippet}
            </p>
          </div>
          {onCancelReply && (
            <button
              type="button"
              onClick={onCancelReply}
              aria-label="Cancel reply"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition active:bg-slate-200 hover:bg-slate-100 dark:active:bg-slate-800 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Pending Screenshot / Photo Preview Dock */}
      {pendingImage && (
        <div className="mx-2.5 mb-1.5 flex items-center justify-between gap-3 rounded-2xl border border-sky-200/80 bg-white/95 px-3 py-2 shadow-sm dark:border-slate-700 dark:bg-slate-900">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={pendingImage.previewUrl}
              alt="Selected image preview"
              className="h-11 w-11 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
            />
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                {pendingImage.file.name}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {(pendingImage.file.size / 1024).toFixed(0)} KB • Ready to send
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClearImage}
            aria-label="Remove attached image"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition active:bg-slate-200 dark:text-slate-400 dark:active:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Floating Rounded Pill + Circular Blue Send FAB (flush above Android keyboard when open) */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          triggerSend();
        }}
        className={`flex items-end gap-2 px-2 pt-1.5 sm:px-3 sm:pb-2.5 ${
          isKeyboardOpen ? 'pb-1.5' : 'pb-[max(0.55rem,env(safe-area-inset-bottom))]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onAttachFile(file);
            e.target.value = '';
          }}
        />

        <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[24px] bg-white px-2.5 py-1 shadow-[0_1px_3px_rgba(2,132,199,0.12)] ring-1 ring-sky-200/80 transition-shadow focus-within:ring-2 focus-within:ring-baby-400 dark:bg-slate-800 dark:ring-slate-700 dark:focus-within:ring-baby-500">
          <textarea
            ref={textareaRef}
            rows={1}
            maxLength={1850}
            enterKeyHint="send"
            value={draft}
            onChange={(e) => onDraftChange(e.target.value)}
            onFocus={onInputFocus}
            onBlur={onInputBlur}
            onPaste={handlePaste}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                triggerSend();
              }
            }}
            placeholder={pendingImage ? 'Add a caption...' : placeholder}
            className="max-h-28 min-h-[36px] flex-1 resize-none bg-transparent py-1.5 pl-1.5 text-[16px] leading-[1.35] text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100 dark:placeholder:text-slate-400 md:text-[14.5px]"
          />

          {charsLeft <= 300 && (
            <span
              className={`mb-2 shrink-0 text-[10px] font-semibold tabular-nums ${
                charsLeft <= 60 ? 'text-rose-500' : 'text-slate-400'
              }`}
            >
              {charsLeft}
            </span>
          )}

          <button
            type="button"
            disabled={sending}
            onClick={() => fileInputRef.current?.click()}
            title="Attach photo or screenshot (PNG, JPG, WebP)"
            aria-label="Attach photo or screenshot"
            className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-500 transition active:scale-90 active:bg-sky-50 hover:bg-sky-50 hover:text-baby-600 disabled:opacity-40 dark:text-slate-300 dark:active:bg-slate-700 dark:hover:bg-slate-700 dark:hover:text-baby-400"
          >
            <ImagePlus className="h-[20px] w-[20px]" />
          </button>
        </div>

        <button
          type="submit"
          disabled={!canSend}
          onMouseDown={(e) => e.preventDefault()}
          aria-label={sendAriaLabel}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-baby-600 text-white shadow-[0_3px_10px_rgba(2,132,199,0.38)] transition active:scale-90 hover:bg-baby-700 disabled:cursor-not-allowed disabled:opacity-45 disabled:shadow-none dark:bg-baby-500 dark:hover:bg-baby-600"
        >
          {sending ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Send className="h-[19px] w-[19px] translate-x-[1px]" />
          )}
        </button>
      </form>
    </div>
  );
}
