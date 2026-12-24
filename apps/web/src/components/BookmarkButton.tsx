'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Bookmark } from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

export type BookmarkType = 'NOTE' | 'LESSON' | 'QUESTION';

interface BookmarkButtonProps {
  bookmarkType: BookmarkType;
  referenceId: string;
  initialBookmarked?: boolean;
  onChange?: (nextBookmarked: boolean) => void;
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

export function BookmarkButton({
  bookmarkType,
  referenceId,
  initialBookmarked = false,
  onChange,
  size = 'sm',
  label,
  className = '',
}: BookmarkButtonProps) {
  const router = useRouter();
  const { profile } = useAuth();
  const [saved, setSaved] = useState(initialBookmarked);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSaved(initialBookmarked);
  }, [initialBookmarked]);

  const toggle = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    if (!profile) {
      router.push('/login');
      return;
    }
    if (busy || !referenceId) return;

    const next = !saved;
    setSaved(next);
    setBusy(true);
    try {
      if (next) {
        await apiRequest('/notifications/bookmarks', {
          method: 'POST',
          auth: true,
          body: { bookmarkType, referenceId },
        });
      } else {
        await apiRequest(`/notifications/bookmarks/${bookmarkType}/${referenceId}`, {
          method: 'DELETE',
          auth: true,
        });
      }
      onChange?.(next);
    } catch {
      setSaved(!next);
    } finally {
      setBusy(false);
    }
  };

  const iconCls = size === 'sm' ? 'h-4 w-4' : 'h-[18px] w-[18px]';
  const padCls = label
    ? 'inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold'
    : size === 'sm'
      ? 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl'
      : 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl';

  return (
    <button
      type="button"
      disabled={busy}
      onClick={(e) => void toggle(e)}
      aria-label={saved ? 'Remove bookmark' : 'Save bookmark'}
      title={saved ? 'Saved (click to remove)' : 'Save to Bookmarks'}
      className={`${padCls} border transition active:scale-90 disabled:opacity-60 ${
        saved
          ? 'border-baby-300 bg-baby-50 text-baby-700 dark:border-baby-600/50 dark:bg-baby-500/20 dark:text-baby-300'
          : 'border-slate-200 bg-white text-slate-400 hover:border-baby-200 hover:text-baby-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-baby-300'
      } ${className}`}
    >
      <Bookmark className={`${iconCls} ${saved ? 'fill-current' : ''}`} />
      {label && <span>{saved ? 'Saved' : label}</span>}
    </button>
  );
}
