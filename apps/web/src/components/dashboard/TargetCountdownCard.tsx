'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  CalendarClock,
  Flame,
  Pencil,
  RotateCcw,
  Target,
  Trophy,
  X,
  Zap,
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

const URGENCY_LINES = [
  'Every second you scroll, 1,000+ MHT-CET aspirants are solving PYQs.',
  'COEP, VJTI & SPIT seats are won in these exact ticking seconds.',
  'Time never pauses — finish 1 chapter PDF or 1 CBT mock right now.',
  '99+ percentile is not luck. It is built while others waste today.',
  'Close distractions. Every 10 minutes saved today boosts your rank.',
];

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

function getPhaseBadge(days: number): { label: string; tip: string } {
  if (days <= 0) {
    return { label: 'EXAM DAY', tip: 'Stay calm, trust your hard work, and dominate the CBT paper!' };
  }
  if (days <= 30) {
    return { label: 'CRITICAL SPRINT', tip: 'Final 30 days — full-length CBT mocks + formula sheets daily!' };
  }
  if (days <= 90) {
    return { label: 'HIGH ALERT', tip: 'Under 90 days left — crush high-weightage chapters & PYQs!' };
  }
  return { label: 'CLOCK TICKING', tip: 'Every hour counts — finish 1 lecture, 1 PDF & 20 MCQs today.' };
}

/** Mechanical rolling counter tile inspired by ReactBits Counter + Framer Motion */
function RollingDigitTile({
  value,
  label,
  tone = 'neutral',
  compact = false,
  reducedMotion = false,
}: {
  value: string;
  label: string;
  tone?: 'gold' | 'urgent' | 'neutral';
  compact?: boolean;
  reducedMotion?: boolean;
}) {
  const boxStyles =
    tone === 'gold'
      ? 'border-amber-400/45 bg-gradient-to-b from-amber-400/20 to-amber-500/5 shadow-[0_0_20px_-6px_rgba(251,191,36,0.45)]'
      : tone === 'urgent'
        ? 'border-rose-500/50 bg-gradient-to-b from-rose-500/25 to-rose-950/30 shadow-[0_0_22px_-6px_rgba(244,63,94,0.55)]'
        : 'border-white/12 bg-white/[0.06]';

  const digitStyles =
    tone === 'gold'
      ? 'text-amber-300'
      : tone === 'urgent'
        ? 'text-rose-300'
        : 'text-white';

  const labelStyles =
    tone === 'gold'
      ? 'text-amber-200/85'
      : tone === 'urgent'
        ? 'text-rose-200/90'
        : 'text-slate-400';

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border text-center backdrop-blur-md ${boxStyles} ${
        compact ? 'px-1.5 py-2.5' : 'px-2 py-3 sm:py-4'
      }`}
    >
      {/* Subtle mechanical split-flap center crease */}
      <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-black/25" />
      <div
        className={`relative flex items-center justify-center overflow-hidden ${
          compact ? 'h-6 sm:h-7' : 'h-7 sm:h-10'
        }`}
      >
        {reducedMotion ? (
          <span
            className={`font-black leading-none tracking-tight tabular-nums ${digitStyles} ${
              compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-3xl'
            }`}
          >
            {value}
          </span>
        ) : (
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={value}
              initial={{ y: -14, opacity: 0, filter: 'blur(3px)' }}
              animate={{ y: 0, opacity: 1, filter: 'blur(0px)' }}
              exit={{ y: 14, opacity: 0, filter: 'blur(3px)' }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className={`inline-block font-black leading-none tracking-tight tabular-nums ${digitStyles} ${
                compact ? 'text-lg sm:text-xl' : 'text-xl sm:text-3xl'
              }`}
            >
              {value}
            </motion.span>
          </AnimatePresence>
        )}
      </div>
      <div
        className={`mt-1 font-extrabold uppercase tracking-widest ${labelStyles} ${
          compact ? 'text-[8px] sm:text-[9px]' : 'text-[9px] sm:text-[10px]'
        }`}
      >
        {label}
      </div>
    </div>
  );
}

/** ReactBits-style ambient sweeping light border + subtle urgency glow */
function UrgencyMotionBackdrop({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <>
      {/* Moving crimson-amber top beam (ReactBits StarBorder effect) */}
      {!reducedMotion && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-rose-500 via-50% to-transparent opacity-90"
          animate={{ x: ['-100%', '100%'] }}
          transition={{ duration: 3.2, repeat: Infinity, ease: 'linear' }}
        />
      )}
      {!reducedMotion && (
        <motion.div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-gradient-to-r from-transparent via-amber-400 via-50% to-transparent opacity-80"
          animate={{ x: ['100%', '-100%'] }}
          transition={{ duration: 4.1, repeat: Infinity, ease: 'linear' }}
        />
      )}
      {/* Pulsing ambient danger-amber radial orbs */}
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-rose-600/25 blur-3xl"
        animate={reducedMotion ? undefined : { scale: [1, 1.18, 1], opacity: [0.22, 0.38, 0.22] }}
        transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-12 -left-8 h-36 w-36 rounded-full bg-amber-500/20 blur-3xl"
        animate={reducedMotion ? undefined : { scale: [1.1, 0.95, 1.1], opacity: [0.18, 0.3, 0.18] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
      />
    </>
  );
}

export function TargetCountdownCard({
  userId,
  targetExam,
  targetYear,
  variant = 'full',
}: TargetCountdownCardProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const [mounted, setMounted] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [officialSchedule, setOfficialSchedule] = useState<ExamSchedulePayload | null>(null);
  const [custom, setCustom] = useState<CustomCountdownOverride | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftGoal, setDraftGoal] = useState('99+ Percentile');

  const storageKey = userId ? `cc_target_countdown_${userId}` : 'cc_target_countdown_guest';

  // Client-only hydration mount, live 1-second timer, and rotating wake-up lines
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

    const quoteId = window.setInterval(() => {
      setQuoteIndex((i) => (i + 1) % URGENCY_LINES.length);
    }, 6500);

    return () => {
      window.clearInterval(secId);
      window.clearInterval(quoteId);
    };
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

    // Always use Admin's official MHT-CET countdown schedule when configured and upcoming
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

  const phase = getPhaseBadge(remaining.days);
  const activeQuote = URGENCY_LINES[quoteIndex];

  // Visual urgency progress across a 365-day prep cycle (shows % of prep year ALREADY GONE!)
  const cycleProgressPercent = mounted
    ? Math.max(8, Math.min(100, Math.round(((365 - Math.min(365, remaining.days)) / 365) * 100)))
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
     COMPACT VARIANT (App Home — High-Urgency Live Flip-Clock With Seconds)
     ========================================================================= */
  if (variant === 'compact') {
    return (
      <Link
        href="/dashboard"
        className="group relative block overflow-hidden rounded-3xl border border-rose-500/30 bg-gradient-to-br from-[#070B14] via-[#111526] to-[#1D0F1D] p-4 text-white shadow-[0_14px_34px_-12px_rgba(15,23,42,0.75)] transition active:scale-[0.99]"
      >
        <UrgencyMotionBackdrop reducedMotion={prefersReducedMotion} />

        {/* Header Row: Pulsing Flame + Shiny Exam Title + Live Ticking Pill */}
        <div className="relative flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <motion.span
              animate={prefersReducedMotion ? undefined : { scale: [1, 1.08, 1] }}
              transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-500/30 to-amber-500/20 text-amber-300 ring-1 ring-amber-400/40"
            >
              <Flame className="h-5 w-5" />
            </motion.span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="cc-shiny-text truncate bg-gradient-to-r from-white via-amber-200 to-rose-300 bg-clip-text text-sm font-black tracking-tight text-transparent sm:text-base">
                  {effective.examTitle}
                </span>
              </div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-rose-300/90">
                Goal: {effective.targetGoal} • Don&apos;t waste today
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-1 text-[9px] font-black uppercase tracking-wider text-rose-200">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-85" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
            </span>
            {phase.label}
          </span>
        </div>

        {/* 4-Column Mechanical Live Countdown (DAYS | HRS | MIN | SEC) */}
        <div className="relative mt-3.5 grid grid-cols-4 gap-2 sm:gap-2.5">
          <RollingDigitTile
            value={daysStr}
            label="Days"
            tone="gold"
            compact
            reducedMotion={prefersReducedMotion}
          />
          <RollingDigitTile
            value={hrsStr}
            label="Hours"
            tone="neutral"
            compact
            reducedMotion={prefersReducedMotion}
          />
          <RollingDigitTile
            value={minStr}
            label="Mins"
            tone="neutral"
            compact
            reducedMotion={prefersReducedMotion}
          />
          <RollingDigitTile
            value={secStr}
            label="Secs"
            tone="urgent"
            compact
            reducedMotion={prefersReducedMotion}
          />
        </div>

        {/* Rotating High-Urgency Wake-Up Quote + Time Gone Meter */}
        <div className="relative mt-3.5 space-y-2">
          <div className="min-h-[28px] overflow-hidden">
            {prefersReducedMotion ? (
              <p className="flex items-center gap-1.5 text-[11px] font-medium leading-snug text-slate-200">
                <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{activeQuote}</span>
              </p>
            ) : (
              <AnimatePresence mode="wait">
                <motion.p
                  key={quoteIndex}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.3 }}
                  className="flex items-center gap-1.5 text-[11px] font-medium leading-snug text-slate-200"
                >
                  <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                  <span>{activeQuote}</span>
                </motion.p>
              </AnimatePresence>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-bold">
              <span className="uppercase tracking-wider text-rose-300/90">
                {cycleProgressPercent}% of prep year already gone
              </span>
              <span className="inline-flex items-center gap-1 text-amber-300 group-hover:translate-x-0.5 transition-transform">
                Dashboard <ArrowRight className="h-3 w-3" />
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${cycleProgressPercent}%` }}
                transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 shadow-[0_0_12px_rgba(244,63,94,0.8)]"
              />
            </div>
          </div>
        </div>
      </Link>
    );
  }

  /* =========================================================================
     FULL VARIANT (Student Dashboard — Command-Center Motivation Clock)
     ========================================================================= */
  return (
    <section className="relative overflow-hidden rounded-3xl border border-rose-500/30 bg-gradient-to-br from-[#070B14] via-[#111526] to-[#1D0F1D] p-4 text-white shadow-[0_18px_42px_-16px_rgba(15,23,42,0.85)] sm:p-6">
      <UrgencyMotionBackdrop reducedMotion={prefersReducedMotion} />

      <div className="relative flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-rose-200">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-85" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
              </span>
              {phase.label}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-[10px] font-bold text-amber-200 ring-1 ring-amber-400/30">
              <Target className="h-3 w-3" />
              Goal: {effective.targetGoal}
            </span>
          </div>
          <h2 className="cc-shiny-text bg-gradient-to-r from-white via-amber-200 to-rose-300 bg-clip-text text-xl font-black tracking-tight text-transparent sm:text-2xl">
            {effective.examTitle} Countdown
          </h2>
          <p className="flex items-center gap-1.5 text-xs text-slate-300">
            <CalendarClock className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span>
              Exam Day:{' '}
              <strong className="text-white">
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
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
        >
          {editing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
          {editing ? 'Close' : 'Edit Target'}
        </button>
      </div>

      {/* Live 4-Unit Mechanical Flip Countdown Grid */}
      <div className="relative mt-4 grid grid-cols-4 gap-2 sm:gap-3">
        <RollingDigitTile
          value={daysStr}
          label="Days"
          tone="gold"
          reducedMotion={prefersReducedMotion}
        />
        <RollingDigitTile
          value={hrsStr}
          label="Hours"
          tone="neutral"
          reducedMotion={prefersReducedMotion}
        />
        <RollingDigitTile
          value={minStr}
          label="Mins"
          tone="neutral"
          reducedMotion={prefersReducedMotion}
        />
        <RollingDigitTile
          value={secStr}
          label="Secs"
          tone="urgent"
          reducedMotion={prefersReducedMotion}
        />
      </div>

      {/* Rotating Reality-Check Quote + Urgency Progress + Instant Action */}
      <div className="relative mt-4 space-y-3">
        <div className="min-h-[22px] overflow-hidden">
          {prefersReducedMotion ? (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-100">
              <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              <span>{activeQuote}</span>
            </p>
          ) : (
            <AnimatePresence mode="wait">
              <motion.p
                key={quoteIndex}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.3 }}
                className="flex items-center gap-1.5 text-xs font-semibold text-amber-100"
              >
                <Zap className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>{activeQuote}</span>
              </motion.p>
            </AnimatePresence>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-bold">
            <span className="uppercase tracking-wider text-rose-300">
              {cycleProgressPercent}% of prep cycle elapsed
            </span>
            <span className="tabular-nums text-amber-300">
              {mounted ? `${remaining.days} days left` : 'Syncing...'}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${cycleProgressPercent}%` }}
              transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
              className="h-full rounded-full bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 shadow-[0_0_14px_rgba(244,63,94,0.8)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-slate-400">{phase.tip}</span>
          <Link
            href="/tests"
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-4 py-2 text-xs font-black text-slate-950 shadow-md transition active:scale-95 hover:from-amber-300 hover:to-orange-400"
          >
            <Trophy className="h-3.5 w-3.5" />
            Take CBT Mock Now
          </Link>
        </div>
      </div>

      {/* Inline Personal Target Editor */}
      {editing && (
        <form
          onSubmit={handleSaveCustom}
          className="relative mt-4 space-y-3 rounded-2xl border border-white/15 bg-slate-950/85 p-3.5 backdrop-blur-md"
        >
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Exam Title
              </label>
              <input
                type="text"
                required
                maxLength={60}
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="MHT-CET 2027 (PCM)"
                className="mt-1 w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-400 outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Exam Date
              </label>
              <input
                type="date"
                required
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white outline-none focus:border-amber-400"
              />
            </div>
            <div>
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Score / Percentile Goal
              </label>
              <input
                type="text"
                maxLength={40}
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                placeholder="99.5+ Percentile"
                className="mt-1 w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white placeholder:text-slate-400 outline-none focus:border-amber-400"
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {effective.isCustom ? (
              <button
                type="button"
                onClick={handleResetCustom}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset to Official Date
              </button>
            ) : (
              <span className="text-[11px] text-slate-400">Saved privately on your device</span>
            )}
            <button
              type="submit"
              className="rounded-xl bg-amber-400 px-4 py-1.5 text-xs font-extrabold text-slate-950 transition hover:bg-amber-300"
            >
              Save Target
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
