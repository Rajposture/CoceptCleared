'use client';

import React from 'react';

export interface ScoreTrendPoint {
  date: string;
  label: string;
  scorePercent: number;
  accuracyPercent: number;
}

export interface SubjectAccuracyItem {
  subjectId: string;
  subjectName: string;
  attempted: number;
  correct: number;
  accuracyPercent: number;
}

export function ScoreTrendChart({ data }: { data: ScoreTrendPoint[] }) {
  if (data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-slate-200 text-xs text-slate-500 dark:border-slate-800">
        Complete at least one CBT exam to visualize your score &amp; accuracy trend.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-end gap-2 pt-2" style={{ height: '160px' }}>
        {data.map((point, idx) => {
          const scoreH = Math.max(6, Math.min(100, point.scorePercent));
          const accH = Math.max(6, Math.min(100, point.accuracyPercent));
          return (
            <div key={`${point.date}-${idx}`} className="group flex flex-1 flex-col items-center gap-1.5">
              <div className="flex h-32 w-full items-end justify-center gap-1">
                <div
                  title={`Score: ${point.scorePercent}%`}
                  className="w-2.5 rounded-t bg-baby-500 transition-all group-hover:bg-baby-600 sm:w-3.5"
                  style={{ height: `${scoreH}%` }}
                />
                <div
                  title={`Accuracy: ${point.accuracyPercent}%`}
                  className="w-2.5 rounded-t bg-emerald-400/80 transition-all group-hover:bg-emerald-500 sm:w-3.5"
                  style={{ height: `${accH}%` }}
                />
              </div>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">{point.label}</span>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-baby-500" /> Score %
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-400" /> Accuracy %
        </span>
      </div>
    </div>
  );
}

export function SubjectAccuracyList({ subjects }: { subjects: SubjectAccuracyItem[] }) {
  if (subjects.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
        No subject-level exam data recorded yet.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {subjects.map((sub) => (
        <div key={sub.subjectId} className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-slate-800 dark:text-slate-200">{sub.subjectName}</span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              {sub.correct}/{sub.attempted} ({sub.accuracyPercent}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-baby-400 to-baby-600 transition-all"
              style={{ width: `${Math.max(2, Math.min(100, sub.accuracyPercent))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
