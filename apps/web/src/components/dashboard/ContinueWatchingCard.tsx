'use client';

import React from 'react';
import Link from 'next/link';
import { PlayCircle } from 'lucide-react';
import { MediaThumbnail } from '@/components/MediaThumbnail';

export interface LastWatchedLesson {
  lessonId: string;
  lessonTitle: string;
  courseId: string;
  courseTitle: string;
  courseThumbnailUrl: string | null;
  completionPercent: number;
  isCompleted: boolean;
  lastPositionSeconds: number;
  updatedAt: string;
}

export function ContinueWatchingCard({ item }: { item: LastWatchedLesson }) {
  const pct = Math.max(0, Math.min(100, item.isCompleted ? 100 : item.completionPercent));

  return (
    <Link
      href={`/courses/${item.courseId}?tab=content`}
      className="group flex items-center gap-3.5 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.99] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900 sm:p-3.5"
    >
      <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-900 sm:h-20 sm:w-28">
        <MediaThumbnail
          src={item.courseThumbnailUrl}
          alt={item.courseTitle}
          className="h-full w-full object-cover opacity-90"
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-slate-900 text-baby-400">
              <PlayCircle className="h-7 w-7" />
            </div>
          }
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-baby-600 shadow-sm">
            <PlayCircle className="h-5 w-5 fill-baby-50" />
          </span>
        </span>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-md bg-baby-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-baby-700 dark:bg-baby-500/15 dark:text-baby-300">
            Continue Watching
          </span>
          <span className="text-[11px] font-bold tabular-nums text-baby-700 dark:text-baby-400">
            {pct}%
          </span>
        </div>

        <div>
          <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
            {item.lessonTitle}
          </p>
          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
            {item.courseTitle}
          </p>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-baby-600 transition-all duration-300 dark:bg-baby-500"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </div>
    </Link>
  );
}
