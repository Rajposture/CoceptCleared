'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  BookOpen,
  Brain,
  CheckCircle2,
  Circle,
  Flame,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Timer,
  Trophy,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';

interface DailyPyqItem {
  id: string;
  subject: 'Physics' | 'Chemistry' | 'Maths' | 'Biology';
  chapter: string;
  question: string;
  options: [string, string, string, string];
  correctIdx: 0 | 1 | 2 | 3;
  explanation: string;
}

const DAILY_PYQ_BANK: DailyPyqItem[] = [
  {
    id: 'phy-rot-1',
    subject: 'Physics',
    chapter: 'Rotational Dynamics',
    question: 'Moment of inertia of a solid sphere of mass M and radius R about its diameter is:',
    options: ['(1/2) MR²', '(2/5) MR²', '(2/3) MR²', '(7/5) MR²'],
    correctIdx: 1,
    explanation: 'Solid sphere about diameter: I = (2/5)MR². (Hollow sphere is (2/3)MR².)',
  },
  {
    id: 'chem-thermo-1',
    subject: 'Chemistry',
    chapter: 'Chemical Thermodynamics',
    question: 'For an isothermal reversible expansion of an ideal gas, the change in internal energy (ΔU) is:',
    options: ['Zero', 'Always positive', 'Always negative', 'Equal to w'],
    correctIdx: 0,
    explanation: 'Internal energy U of an ideal gas depends only on temperature T. Constant T ⇒ ΔU = 0.',
  },
  {
    id: 'math-diff-1',
    subject: 'Maths',
    chapter: 'Differentiation',
    question: 'The derivative of sin⁻¹(x) + cos⁻¹(x) with respect to x for x ∈ (-1, 1) is:',
    options: ['2 / √(1 - x²)', '1', '0', 'π / 2'],
    correctIdx: 2,
    explanation: 'Identity: sin⁻¹(x) + cos⁻¹(x) = π/2 (constant), so its derivative is 0.',
  },
  {
    id: 'phy-elec-1',
    subject: 'Physics',
    chapter: 'Electrostatics',
    question: 'An air capacitor has capacitance C. Filling it completely with dielectric K = 4 makes capacitance:',
    options: ['C / 4', '2C', '4C', '16C'],
    correctIdx: 2,
    explanation: 'Dielectric multiplies parallel-plate capacitance by K: C′ = K·C = 4C.',
  },
  {
    id: 'chem-kin-1',
    subject: 'Chemistry',
    chapter: 'Chemical Kinetics',
    question: 'The half-life (t₁/₂) of a first-order reaction is completely independent of:',
    options: ['Rate constant k', 'Initial concentration [A]₀', 'Temperature', 'Catalyst'],
    correctIdx: 1,
    explanation: 'For 1st-order reactions, t₁/₂ = 0.693 / k — independent of initial concentration [A]₀.',
  },
  {
    id: 'math-vec-1',
    subject: 'Maths',
    chapter: 'Vectors',
    question: 'If two non-zero vectors a and b are perpendicular to each other, then a · b equals:',
    options: ['|a||b|', '1', '-1', '0'],
    correctIdx: 3,
    explanation: 'Dot product a·b = |a||b|cos(90°) = 0 for perpendicular vectors.',
  },
  {
    id: 'phy-cur-1',
    subject: 'Physics',
    chapter: 'Current Electricity',
    question: 'Three identical 6 Ω resistors connected in parallel give an equivalent resistance of:',
    options: ['18 Ω', '6 Ω', '2 Ω', '3 Ω'],
    correctIdx: 2,
    explanation: 'For n equal resistors in parallel: Req = R / n = 6 / 3 = 2 Ω.',
  },
  {
    id: 'chem-sol-1',
    subject: 'Chemistry',
    chapter: 'Solutions',
    question: 'Which colligative property is best for finding the molar mass of polymers and proteins?',
    options: ['Boiling point elevation', 'Freezing point depression', 'Osmotic pressure', 'Vapour pressure lowering'],
    correctIdx: 2,
    explanation: 'Osmotic pressure (π = CRT) is measurable at room temperature even for dilute macromolecules.',
  },
  {
    id: 'math-int-1',
    subject: 'Maths',
    chapter: 'Definite Integration',
    question: 'The value of ∫ from -π/2 to π/2 of sin³(x) dx is:',
    options: ['0', '2 / 3', '4 / 3', 'π'],
    correctIdx: 0,
    explanation: 'sin³(x) is an odd function, so its integral over symmetric limits [-a, a] is always 0.',
  },
  {
    id: 'bio-gen-1',
    subject: 'Biology',
    chapter: 'Inheritance & Variation',
    question: 'In a Mendelian monohybrid cross (Tt × Tt), the F₂ genotypic ratio is:',
    options: ['3 : 1', '1 : 2 : 1', '9 : 3 : 3 : 1', '1 : 1'],
    correctIdx: 1,
    explanation: 'F₂ genotypes are 1 TT : 2 Tt : 1 tt (1:2:1), while phenotypic ratio is 3:1.',
  },
  {
    id: 'phy-opt-1',
    subject: 'Physics',
    chapter: 'Wave Optics',
    question: 'When light passes from air into glass, which property remains unchanged?',
    options: ['Speed', 'Wavelength', 'Frequency', 'Direction'],
    correctIdx: 2,
    explanation: 'Frequency depends solely on the source; speed and wavelength decrease in a denser medium.',
  },
  {
    id: 'chem-echem-1',
    subject: 'Chemistry',
    chapter: 'Electrochemistry',
    question: 'The SI unit of molar conductivity (Λm) is:',
    options: ['S m² mol⁻¹', 'S m⁻¹', 'Ω m', 'S cm⁻¹'],
    correctIdx: 0,
    explanation: 'Λm = κ / c ⇒ (S m⁻¹) / (mol m⁻³) = S m² mol⁻¹.',
  },
];

interface DailyHabitState {
  lastDate: string; // YYYY-MM-DD (IST)
  streakDays: number;
  todayMissions: {
    pyq: boolean;
    notes: boolean;
    focus: boolean;
  };
  todayPyqChoice: number | null;
  todayFocusMinutes: number;
}

type EngineTab = 'pyq' | 'missions' | 'focus';

const FOCUS_PRESETS = [
  { label: '15m Quick', minutes: 15 },
  { label: '25m Focus', minutes: 25 },
  { label: '45m CET Sprint', minutes: 45 },
] as const;

function getTodayIstDate(): string {
  const istMs = Date.now() + 330 * 60 * 1000;
  return new Date(istMs).toISOString().slice(0, 10);
}

function getYesterdayIstDate(todayIst: string): string {
  const ms = new Date(`${todayIst}T00:00:00Z`).getTime() - 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function getDayIndex(todayIst: string): number {
  const daysSinceEpoch = Math.floor(new Date(`${todayIst}T00:00:00Z`).getTime() / 86_400_000);
  return Math.abs(daysSinceEpoch) % DAILY_PYQ_BANK.length;
}

function createEmptyHabit(todayIst: string, streakDays = 0): DailyHabitState {
  return {
    lastDate: todayIst,
    streakDays,
    todayMissions: { pyq: false, notes: false, focus: false },
    todayPyqChoice: null,
    todayFocusMinutes: 0,
  };
}

export function DailyStudyEngineCard({
  userId,
  isAuthenticated = false,
}: {
  userId?: string | null;
  isAuthenticated?: boolean;
}) {
  const reducedMotion = Boolean(useReducedMotion());
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<EngineTab>('pyq');
  const [todayIst, setTodayIst] = useState('2026-01-01');
  const [habit, setHabit] = useState<DailyHabitState>(() => createEmptyHabit('2026-01-01', 0));

  // Focus timer state
  const [presetMinutes, setPresetMinutes] = useState<number>(25);
  const [secondsLeft, setSecondsLeft] = useState<number>(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [sprintJustCompleted, setSprintJustCompleted] = useState(false);

  const storageKey = userId ? `cc_daily_study_${userId}` : 'cc_daily_study_guest';

  const persistHabit = useCallback(
    (next: DailyHabitState) => {
      setHabit(next);
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
    },
    [storageKey]
  );

  // Sync streak to backend silently so Dashboard Study Streak reflects real daily effort
  const syncBackendSession = useCallback(
    (activityType: 'QUIZ' | 'PDF_STUDY' | 'VIDEO_LESSON', durationSeconds: number) => {
      if (!isAuthenticated) return;
      void apiRequest<{ currentStreakDays: number }>('/students/study-session', {
        method: 'POST',
        auth: true,
        body: { activityType, durationSeconds },
      })
        .then((res) => {
          if (res.data?.currentStreakDays) {
            setHabit((prev) => {
              const updated = {
                ...prev,
                streakDays: Math.max(prev.streakDays, res.data.currentStreakDays),
              };
              try {
                window.localStorage.setItem(storageKey, JSON.stringify(updated));
              } catch {
                // Ignore
              }
              return updated;
            });
          }
        })
        .catch(() => undefined);
    },
    [isAuthenticated, storageKey]
  );

  // Hydrate strictly on client to prevent SSR mismatch
  useEffect(() => {
    const today = getTodayIstDate();
    setTodayIst(today);
    setMounted(true);

    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as DailyHabitState;
        if (saved?.lastDate === today) {
          setHabit(saved);
          return;
        }
        const yesterday = getYesterdayIstDate(today);
        const keptStreak = saved?.lastDate === yesterday ? saved.streakDays : 0;
        const fresh = createEmptyHabit(today, keptStreak);
        setHabit(fresh);
        window.localStorage.setItem(storageKey, JSON.stringify(fresh));
        return;
      }
    } catch {
      // Ignore malformed storage
    }
    setHabit(createEmptyHabit(today, 0));
  }, [storageKey]);

  const markMission = useCallback(
    (
      key: 'pyq' | 'notes' | 'focus',
      options?: { todayPyqChoice?: number | null; addFocusMinutes?: number }
    ) => {
      setHabit((prev) => {
        const hadAnyToday = prev.todayMissions.pyq || prev.todayMissions.notes || prev.todayMissions.focus;
        const nextMissions = { ...prev.todayMissions, [key]: true };
        const nextStreak = hadAnyToday ? Math.max(1, prev.streakDays) : Math.max(1, prev.streakDays + 1);
        const next: DailyHabitState = {
          ...prev,
          lastDate: todayIst,
          streakDays: nextStreak,
          todayMissions: nextMissions,
          todayPyqChoice:
            options?.todayPyqChoice !== undefined ? options.todayPyqChoice : prev.todayPyqChoice,
          todayFocusMinutes: prev.todayFocusMinutes + (options?.addFocusMinutes ?? 0),
        };
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // Ignore
        }
        return next;
      });
    },
    [storageKey, todayIst]
  );

  // Pure 1-second Focus Timer tick (no side effects inside state updater)
  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Handle sprint completion cleanly outside the updater (React 19 StrictMode safe)
  useEffect(() => {
    if (!timerRunning || secondsLeft > 0) return;
    setTimerRunning(false);
    setSprintJustCompleted(true);
    setSecondsLeft(presetMinutes * 60);
    markMission('focus', { addFocusMinutes: presetMinutes });
    syncBackendSession('PDF_STUDY', presetMinutes * 60);
  }, [timerRunning, secondsLeft, presetMinutes, markMission, syncBackendSession]);

  const dailyPyq = DAILY_PYQ_BANK[mounted ? getDayIndex(todayIst) : 0];
  const completedCount =
    Number(habit.todayMissions.pyq) + Number(habit.todayMissions.notes) + Number(habit.todayMissions.focus);
  const allDone = completedCount === 3;

  const handleSelectPyqOption = (idx: number) => {
    if (habit.todayPyqChoice !== null) return;
    markMission('pyq', { todayPyqChoice: idx });
    syncBackendSession('QUIZ', 60);
  };

  const toggleManualMission = (key: 'notes' | 'focus') => {
    const currentlyDone = habit.todayMissions[key];
    if (!currentlyDone) {
      markMission(key);
      syncBackendSession('PDF_STUDY', 300);
    } else {
      persistHabit({
        ...habit,
        todayMissions: { ...habit.todayMissions, [key]: false },
      });
    }
  };

  const selectPreset = (mins: number) => {
    setTimerRunning(false);
    setSprintJustCompleted(false);
    setPresetMinutes(mins);
    setSecondsLeft(mins * 60);
  };

  const timerMins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const timerSecs = String(secondsLeft % 60).padStart(2, '0');
  const timerElapsedPct = Math.round(((presetMinutes * 60 - secondsLeft) / (presetMinutes * 60)) * 100);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      {/* Compact Header Strip: Streak Flame + Today's Progress + 3-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-3 dark:border-slate-800 sm:px-4">
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-extrabold text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/30">
            <Flame className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
            {mounted ? habit.streakDays : 0}d Streak
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              allDone
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {completedCount}/3 Today
          </span>
        </div>

        <div className="grid grid-cols-3 gap-0.5 rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800">
          {(
            [
              { id: 'pyq', label: 'Daily PYQ', icon: Brain },
              { id: 'missions', label: 'Missions', icon: Trophy },
              { id: 'focus', label: 'Focus', icon: Timer },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <Icon className="h-3 w-3" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Content Area */}
      <div className="p-3.5 sm:p-4">
        <AnimatePresence mode="wait">
          {activeTab === 'pyq' && (
            <motion.div
              key="pyq"
              initial={reducedMotion ? undefined : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-sky-600 dark:text-sky-400">
                  <Sparkles className="h-3.5 w-3.5" />
                  MHT-CET Question of the Day • {dailyPyq.subject}
                </span>
                <span className="truncate text-[10px] font-semibold text-slate-400">
                  {dailyPyq.chapter}
                </span>
              </div>

              <p className="text-xs font-bold leading-relaxed text-slate-900 dark:text-white sm:text-sm">
                {dailyPyq.question}
              </p>

              <div className="grid grid-cols-2 gap-2">
                {dailyPyq.options.map((opt, idx) => {
                  const answered = habit.todayPyqChoice !== null;
                  const isPicked = habit.todayPyqChoice === idx;
                  const isCorrect = idx === dailyPyq.correctIdx;

                  let style =
                    'border-slate-200 bg-slate-50/70 text-slate-800 hover:border-sky-300 hover:bg-sky-50/50 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-200';
                  if (answered) {
                    if (isCorrect) {
                      style =
                        'border-emerald-400 bg-emerald-50 text-emerald-800 dark:border-emerald-500/60 dark:bg-emerald-950/50 dark:text-emerald-200';
                    } else if (isPicked) {
                      style =
                        'border-rose-400 bg-rose-50 text-rose-800 dark:border-rose-500/60 dark:bg-rose-950/50 dark:text-rose-200';
                    } else {
                      style = 'border-slate-100 bg-slate-50/40 text-slate-400 dark:border-slate-800/60 dark:bg-slate-950/30';
                    }
                  }

                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={answered}
                      onClick={() => handleSelectPyqOption(idx)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition active:scale-[0.98] ${style}`}
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/80 text-[10px] font-black text-slate-700 shadow-2xs dark:bg-slate-900 dark:text-slate-200">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="min-w-0 truncate">{opt}</span>
                    </button>
                  );
                })}
              </div>

              {habit.todayPyqChoice !== null && (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] leading-relaxed ${
                    habit.todayPyqChoice === dailyPyq.correctIdx
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/50 dark:bg-emerald-950/40 dark:text-emerald-200'
                      : 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/40 dark:text-amber-200'
                  }`}
                >
                  <strong>
                    {habit.todayPyqChoice === dailyPyq.correctIdx ? 'Correct! Streak +1 • ' : 'Concept Check • '}
                  </strong>
                  {dailyPyq.explanation}
                </div>
              )}
            </motion.div>
          )}

          {activeTab === 'missions' && (
            <motion.div
              key="missions"
              initial={reducedMotion ? undefined : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-2.5"
            >
              {/* Completion bar */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-slate-600 dark:text-slate-300">
                    {allDone ? 'All 3 Daily Missions Crushed!' : 'Complete all 3 to lock your daily streak'}
                  </span>
                  <span className="font-bold tabular-nums text-sky-600 dark:text-sky-400">
                    {Math.round((completedCount / 3) * 100)}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      allDone
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                        : 'bg-gradient-to-r from-sky-500 to-indigo-500'
                    }`}
                    style={{ width: `${Math.max(4, Math.round((completedCount / 3) * 100))}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('pyq')}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-left text-xs transition hover:border-sky-200 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <span className="flex items-center gap-2.5">
                    {habit.todayMissions.pyq ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                    <span className={habit.todayMissions.pyq ? 'font-semibold text-slate-400 line-through' : 'font-semibold text-slate-800 dark:text-slate-100'}>
                      Solve Today&apos;s MHT-CET PYQ
                    </span>
                  </span>
                  <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400">
                    {habit.todayMissions.pyq ? 'Done' : 'Solve →'}
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                  <button
                    type="button"
                    onClick={() => toggleManualMission('notes')}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    {habit.todayMissions.notes ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                    <span className={habit.todayMissions.notes ? 'truncate font-semibold text-slate-400 line-through' : 'truncate font-semibold text-slate-800 dark:text-slate-100'}>
                      Revise 1 Chapter PDF or Lecture
                    </span>
                  </button>
                  <Link
                    href="/notes"
                    className="inline-flex shrink-0 items-center gap-1 text-[10px] font-bold text-sky-600 hover:underline dark:text-sky-400"
                  >
                    <BookOpen className="h-3 w-3" /> Notes
                  </Link>
                </div>

                <button
                  type="button"
                  onClick={() => setActiveTab('focus')}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/70 px-3 py-2.5 text-left text-xs transition hover:border-sky-200 dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <span className="flex items-center gap-2.5">
                    {habit.todayMissions.focus ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
                    ) : (
                      <Circle className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" />
                    )}
                    <span className={habit.todayMissions.focus ? 'font-semibold text-slate-400 line-through' : 'font-semibold text-slate-800 dark:text-slate-100'}>
                      Complete 1 Distraction-Free Focus Sprint
                    </span>
                  </span>
                  <span className="text-[10px] font-bold text-sky-600 dark:text-sky-400">
                    {habit.todayMissions.focus ? `${habit.todayFocusMinutes || presetMinutes}m` : 'Start →'}
                  </span>
                </button>
              </div>
            </motion.div>
          )}

          {activeTab === 'focus' && (
            <motion.div
              key="focus"
              initial={reducedMotion ? undefined : { opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reducedMotion ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex gap-1.5">
                  {FOCUS_PRESETS.map((p) => (
                    <button
                      key={p.minutes}
                      type="button"
                      onClick={() => selectPreset(p.minutes)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                        presetMinutes === p.minutes
                          ? 'bg-slate-900 text-white dark:bg-baby-600'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-semibold text-slate-500">
                  Focused today: <strong className="text-slate-900 dark:text-white">{habit.todayFocusMinutes}m</strong>
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                <div>
                  <div className="text-2xl font-black tracking-tight tabular-nums text-slate-900 dark:text-white sm:text-3xl">
                    {timerMins}:{timerSecs}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {timerRunning
                      ? 'Stay off social media — finish this sprint!'
                      : sprintJustCompleted
                        ? 'Sprint completed! Focus mission unlocked.'
                        : 'Put your phone on DND and hit Start'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSprintJustCompleted(false);
                      setTimerRunning((r) => !r);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white shadow-xs transition active:scale-95 ${
                      timerRunning ? 'bg-amber-600 hover:bg-amber-500' : 'bg-sky-600 hover:bg-sky-500'
                    }`}
                  >
                    {timerRunning ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {timerRunning ? 'Pause' : 'Start'}
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPreset(presetMinutes)}
                    aria-label="Reset timer"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-500 to-emerald-500 transition-all duration-500"
                  style={{ width: `${Math.max(2, timerElapsedPct)}%` }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
}
