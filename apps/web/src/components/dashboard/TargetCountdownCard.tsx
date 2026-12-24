'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  Pencil,
  RotateCcw,
  Target,
  Trophy,
  X,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';

interface ExamSchedulePayload {
  examTitle: string;
  targetDate: string;
  subtitle?: string;
  targetGoal?: string;
}

interface CustomCountdownOverride {
  examTitle: string;
  targetDate: string; // YYYY-MM-DD
  targetGoal: string;
}

interface TargetCountdownCardProps {
  userId?: string | null;
  targetExam?: string | null;
  targetYear?: number | null;
  variant?: 'full' | 'compact';
}

function formatCetStreamSuffix(targetExam?: string | null): string {
  if (targetExam === 'MHT_CET_PCB') return 'PCB';
  if (targetExam === 'MHT_CET_PCMB') return 'PCMB';
  return 'PCM';
}

function formatExamLabel(targetExam?: string | null, year?: number | null): string {
  const y = year || 2027;
  return `MHT-CET ${y} (${formatCetStreamSuffix(targetExam)})`;
}

function getSmartDefaultDateIso(targetYear?: number | null): string {
  const now = new Date();
  let year = targetYear && targetYear >= now.getFullYear() ? targetYear : now.getFullYear() + 1;
  let candidate = new Date(`${year}-04-18T09:00:00+05:30`);
  if (candidate.getTime() <= now.getTime()) {
    year += 1;
    candidate = new Date(`${year}-04-18T09:00:00+05:30`);
  }
  return candidate.toISOString();
}

function toDateInputValue(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '2027-04-18';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function computeRemaining(targetMs: number, nowMs: number) {
  const diff = Math.max(0, targetMs - nowMs);
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((diff / (1000 * 60)) % 60);
  const seconds = Math.floor((diff / 1000) % 60);
  return { diff, days, hours, minutes, seconds };
}

function getPhaseLabel(days: number): { label: string; tip: string } {
  if (days <= 0) {
    return { label: 'Exam Day', tip: 'Stay calm and trust your preparation.' };
  }
  if (days <= 30) {
    return { label: 'Final Sprint', tip: 'Daily full-length CBT mocks & formula revision.' };
  }
  if (days <= 90) {
    return { label: '90-Day Push', tip: 'Prioritize high-weightage chapters & PYQs.' };
  }
  return { label: 'On Track', tip: 'Aim for 1 lecture, 1 chapter PDF & 20 MCQs daily.' };
}

function DigitCell({
  value,
  label,
  highlight = false,
  compact = false,
}: {
  value: string;
  label: string;
  highlight?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border text-center ${
        highlight
          ? 'border-baby-200 bg-baby-50/80 dark:border-baby-500/30 dark:bg-baby-500/15'
          : 'border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/50'
      } ${compact ? 'px-1.5 py-2' : 'px-2 py-3'}`}
    >
      <div
        className={`font-bold leading-none tracking-tight tabular-nums ${
          highlight ? 'text-baby-700 dark:text-baby-300' : 'text-slate-900 dark:text-white'
        } ${compact ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl'}`}
      >
        {value}
      </div>
      <div
        className={`mt-1 font-semibold uppercase tracking-wider ${
          highlight ? 'text-baby-600/80 dark:text-baby-400' : 'text-slate-500 dark:text-slate-400'
        } ${compact ? 'text-[9px]' : 'text-[10px]'}`}
      >
        {label}
      </div>
    </div>
  );
}

export function TargetCountdownCard({
  userId,
  targetExam,
  targetYear,
  variant = 'full',
}: TargetCountdownCardProps) {
  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [officialSchedule, setOfficialSchedule] = useState<ExamSchedulePayload | null>(null);
  const [custom, setCustom] = useState<CustomCountdownOverride | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftGoal, setDraftGoal] = useState('99+ Percentile');

  const storageKey = userId ? `cc_target_countdown_${userId}` : 'cc_target_countdown_guest';

  useEffect(() => {
    setMounted(true);
    setNowMs(Date.now());

    try {
      const savedRaw = window.localStorage.getItem(storageKey);
      if (savedRaw) {
        const parsed = JSON.parse(savedRaw) as CustomCountdownOverride;
        if (parsed?.examTitle && parsed?.targetDate) {
          setCustom(parsed);
        }
      }
    } catch {
      // Ignore corrupt localStorage
    }

    const secId = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => window.clearInterval(secId);
  }, [storageKey]);

  useEffect(() => {
    cachedApiRequest<ExamSchedulePayload>('/academics/exam-schedule', { ttlMs: 5 * 60_000 })
      .then((res) => setOfficialSchedule(res.data))
      .catch(() => undefined);
  }, []);

  const effective = useMemo(() => {
    if (custom) {
      const targetIso = `${custom.targetDate}T09:00:00+05:30`;
      return {
        examTitle: custom.examTitle,
        targetIso,
        targetGoal: custom.targetGoal || '99+ Percentile',
        isCustom: true,
      };
    }

    if (officialSchedule?.targetDate) {
      const officialMs = new Date(officialSchedule.targetDate).getTime();
      if (!Number.isNaN(officialMs) && (!mounted || officialMs > nowMs)) {
        const stream = formatCetStreamSuffix(targetExam);
        const baseTitle = officialSchedule.examTitle || `MHT-CET ${targetYear || 2027}`;
        const hasStream = /\((PCM|PCB|PCMB)\)/i.test(baseTitle);
        return {
          examTitle: hasStream ? baseTitle : `${baseTitle} (${stream})`,
          targetIso: officialSchedule.targetDate,
          targetGoal: officialSchedule.targetGoal || '99+ Percentile',
          isCustom: false,
        };
      }
    }

    return {
      examTitle: formatExamLabel(targetExam, targetYear),
      targetIso: getSmartDefaultDateIso(targetYear),
      targetGoal: '99+ Percentile',
      isCustom: false,
    };
  }, [custom, officialSchedule, targetExam, targetYear, mounted, nowMs]);

  const targetMs = new Date(effective.targetIso).getTime();
  const remaining =
    mounted && !Number.isNaN(targetMs)
      ? computeRemaining(targetMs, nowMs)
      : { diff: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };

  const phase = getPhaseLabel(remaining.days);
  const cycleProgressPercent = mounted
    ? Math.max(4, Math.min(100, Math.round(((365 - Math.min(365, remaining.days)) / 365) * 100)))
    : 25;

  const openEditor = () => {
    setDraftTitle(effective.examTitle);
    setDraftDate(toDateInputValue(effective.targetIso));
    setDraftGoal(effective.targetGoal);
    setEditing(true);
  };

  const handleSaveCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() || !draftDate) return;
    const next: CustomCountdownOverride = {
      examTitle: draftTitle.trim().slice(0, 60),
      targetDate: draftDate,
      targetGoal: draftGoal.trim().slice(0, 40) || '99+ Percentile',
    };
    setCustom(next);
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Ignore storage quota issues
    }
    setEditing(false);
  };

  const handleResetCustom = () => {
    setCustom(null);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // Ignore
    }
    setEditing(false);
  };

  const daysStr = mounted ? String(remaining.days) : '--';
  const hrsStr = mounted ? String(remaining.hours).padStart(2, '0') : '--';
  const minStr = mounted ? String(remaining.minutes).padStart(2, '0') : '--';
  const secStr = mounted ? String(remaining.seconds).padStart(2, '0') : '--';

  /* =========================================================================
     COMPACT VARIANT (Home Screen — Clean Elevated Exam Tracker Strip)
     ========================================================================= */
  if (variant === 'compact') {
    return (
      <Link
        href="/dashboard"
        className="group block rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition active:scale-[0.99] hover:border-baby-300 dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-baby-50 text-baby-600 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20">
              <CalendarClock className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900 dark:text-white">
                {effective.examTitle}
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Target: {effective.targetGoal}
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
            <span className="h-1.5 w-1.5 rounded-full bg-baby-600 dark:bg-baby-400" />
            {phase.label}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-4 gap-2">
          <DigitCell value={daysStr} label="Days" highlight compact />
          <DigitCell value={hrsStr} label="Hrs" compact />
          <DigitCell value={minStr} label="Min" compact />
          <DigitCell value={secStr} label="Sec" compact />
        </div>

        <div className="mt-3 flex items-center justify-between gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-baby-600 transition-all duration-300 dark:bg-baby-500"
              style={{ width: `${cycleProgressPercent}%` }}
            />
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold text-baby-600 group-hover:underline dark:text-baby-400">
            Track Progress <ArrowRight className="h-3 w-3" />
          </span>
        </div>
      </Link>
    );
  }

  /* =========================================================================
     FULL VARIANT (Student Dashboard — Clean Target Planner Card)
     ========================================================================= */
  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:border-slate-800 dark:bg-slate-900 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-baby-50 px-2.5 py-0.5 text-[10.5px] font-bold text-baby-700 ring-1 ring-baby-100 dark:bg-baby-500/15 dark:text-baby-300 dark:ring-baby-500/20">
              <span className="h-1.5 w-1.5 rounded-full bg-baby-600 dark:bg-baby-400" />
              {phase.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Target className="h-3 w-3" />
              {effective.targetGoal}
            </span>
          </div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
            {effective.examTitle}
          </h2>
          <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <CalendarClock className="h-3.5 w-3.5 shrink-0" />
            <span>
              Exam date:{' '}
              <strong className="font-semibold text-slate-700 dark:text-slate-200">
                {mounted && !Number.isNaN(targetMs)
                  ? new Date(targetMs).toLocaleDateString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Scheduled'}
              </strong>
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => (editing ? setEditing(false) : openEditor())}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          {editing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
          {editing ? 'Close' : 'Edit'}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-4 gap-2.5">
        <DigitCell value={daysStr} label="Days" highlight />
        <DigitCell value={hrsStr} label="Hours" />
        <DigitCell value={minStr} label="Mins" />
        <DigitCell value={secStr} label="Secs" />
      </div>

      <div className="mt-4 space-y-2.5 border-t border-slate-100 pt-3.5 dark:border-slate-800">
        <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
          <span>{cycleProgressPercent}% of prep year completed</span>
          <span className="font-bold tabular-nums text-slate-700 dark:text-slate-200">
            {mounted ? `${remaining.days} days left` : 'Syncing...'}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-baby-600 transition-all duration-300 dark:bg-baby-500"
            style={{ width: `${cycleProgressPercent}%` }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-xs text-slate-500 dark:text-slate-400">{phase.tip}</span>
          <Link
            href="/store?tab=tests"
            className="inline-flex items-center gap-1.5 rounded-xl bg-baby-600 px-3.5 py-2 text-xs font-bold text-white transition active:scale-95 hover:bg-baby-700"
          >
            <Trophy className="h-3.5 w-3.5" />
            Take CBT Mock
          </Link>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveCustom}
          className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-700 dark:bg-slate-950/60"
        >
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Exam Title
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="MHT-CET 2027 (PCM)"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-baby-500 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Exam Date
              </label>
              <input
                type="date"
                required
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-baby-500 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Score / Percentile Goal
              </label>
              <input
                type="text"
                maxLength={40}
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                placeholder="99.5+ Percentile"
                className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-baby-500 dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {effective.isCustom ? (
              <button
                type="button"
                onClick={handleResetCustom}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset to Official Date
              </button>
            ) : (
              <span className="text-[11px] text-slate-500">Saved locally on this device</span>
            )}
            <button
              type="submit"
              className="rounded-lg bg-baby-600 px-4 py-1.5 text-xs font-bold text-white transition hover:bg-baby-700"
            >
              Save Target
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
