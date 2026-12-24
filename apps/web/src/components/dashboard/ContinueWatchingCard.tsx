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
      className="group flex items-center gap-3.5 rounded-2xl border border-baby-200/80 bg-gradient-to-r from-white to-sky-50/70 p-3 shadow-sm transition active:scale-[0.99] hover:border-baby-400 dark:border-slate-800 dark:from-slate-900 dark:to-slate-900/90 sm:p-4"
    >
      <div className="relative h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-900 sm:h-20 sm:w-28">
        <MediaThumbnail
          src={item.courseThumbnailUrl}
          alt={item.courseTitle}
          className="h-full w-full object-cover opacity-90 transition group-hover:scale-105"
          fallback={
            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-baby-600 to-indigo-700 text-white">
              <PlayCircle className="h-7 w-7" />
            </div>
          }
        />
        <span className="absolute inset-0 flex items-center justify-center bg-black/25">
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-baby-600 shadow-md">
            <PlayCircle className="h-5 w-5 fill-baby-100" />
          </span>
        </span>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full bg-baby-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-baby-700 dark:bg-baby-500/20 dark:text-baby-300">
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

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-sky-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-gradient-to-r from-baby-500 to-baby-600 transition-all duration-300"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
      </div>
    </Link>
  );
}
