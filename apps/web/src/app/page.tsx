'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useSpring,
  useTransform,
  animate,
  AnimatePresence,
} from 'framer-motion';
import {
  ArrowRight,
  Atom,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  FileLock2,
  FolderOpen,
  GraduationCap,
  LineChart,
  Lock,
  Microscope,
  PlayCircle,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { cachedApiRequest, isCapacitorNativeApp } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { LandingFooter } from '@/components/LandingFooter';
import {
  getBaseSubjectName,
  getEntitlementTargetHref,
  isEntitlementActive,
  type PurchaseEntitlementRow,
} from '@/lib/folder-tree';

/* ----------------------------------------------------------------------------
 * Types & Config — update when Maharashtra CET Cell announces official dates
 * ------------------------------------------------------------------------- */
interface CourseItem {
  id: string;
  title: string;
  subtitle: string | null;
  is_free: boolean;
  products?: { price_inr: number; mrp_inr: number } | null;
}

interface NoteItem {
  id: string;
  title: string;
  summary: string | null;
  is_free: boolean;
  access_mode: string;
  page_count: number;
  subjects?: { name: string } | null;
  chapters?: { name: string } | null;
  products?: { price_inr: number } | null;
}

const EXAM_LABEL = 'MHT-CET 2027 · PCM & PCB';
const EXAM_DATE = new Date('2027-04-15T09:00:00+05:30');
const APK_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '/downloads/ConceptCleared.apk';
const EASE = [0.22, 1, 0.36, 1] as const;

/* ----------------------------------------------------------------------------
 * Motion primitives
 * ------------------------------------------------------------------------- */
function ScrollProgressBar() {
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 24, restDelta: 0.001 });
  if (reduce) return null;
  return (
    <motion.div
      aria-hidden
      style={{ scaleX }}
      className="pointer-events-none fixed inset-x-0 top-0 z-50 h-[2px] origin-left bg-gradient-to-r from-sky-400 via-indigo-500 to-cyan-400"
    />
  );
}

function MagneticWrap({
  children,
  strength = 0.18,
  className = 'inline-block',
}: {
  children: React.ReactNode;
  strength?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const x = useSpring(0, { stiffness: 260, damping: 18 });
  const y = useSpring(0, { stiffness: 260, damping: 18 });

  if (reduce) return <div className={className}>{children}</div>;

  return (
    <motion.div
      style={{ x, y }}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        x.set((e.clientX - (r.left + r.width / 2)) * strength);
        y.set((e.clientY - (r.top + r.height / 2)) * strength);
      }}
      onMouseLeave={() => {
        x.set(0);
        y.set(0);
      }}
      whileHover={{ scale: 1.02 }}
      whileTap={{ scale: 0.98 }}
      className={className}
    >
      {children}
    </motion.div>
  );
}

function Reveal({
  children,
  delay = 0,
  y = 16,
  className,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y, filter: 'blur(4px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.55, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function CountUp({ value, suffix = '' }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const controls = animate(0, value, {
      duration: 1.3,
      ease: EASE,
      onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [inView, value]);
  return (
    <span ref={ref} className="tabular-nums">
      {display}
      {suffix}
    </span>
  );
}

function GlowCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const mx = useMotionValue(-240);
  const my = useMotionValue(-240);
  const bg = useMotionTemplate`radial-gradient(340px circle at ${mx}px ${my}px, rgba(56,189,248,0.13), transparent 70%)`;
  return (
    <motion.div
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mx.set(e.clientX - r.left);
        my.set(e.clientY - r.top);
      }}
      onMouseLeave={() => {
        mx.set(-240);
        my.set(-240);
      }}
      whileHover={{ y: -3 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white/85 backdrop-blur-xl transition-colors hover:border-sky-300/70 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-sky-400/35 ${className}`}
    >
      <motion.div className="pointer-events-none absolute inset-0" style={{ background: bg }} />
      <div className="relative h-full min-w-0">{children}</div>
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------
 * Study Category Quick Cards ("What do you want to study?")
 * ------------------------------------------------------------------------- */
const STUDY_TRACKS = [
  {
    title: 'MHT-CET (PCM)',
    subtitle: 'Physics · Chem · Maths',
    href: '/courses',
    icon: Atom,
    accent: 'from-sky-500 to-blue-600',
    badge: 'Engineering',
  },
  {
    title: 'MHT-CET (PCB)',
    subtitle: 'Physics · Chem · Biology',
    href: '/courses',
    icon: Microscope,
    accent: 'from-teal-500 to-emerald-600',
    badge: 'Pharmacy & Agri',
  },
  {
    title: 'Chapter PDF Notes',
    subtitle: 'Subject → Class → Chapter',
    href: '/notes',
    icon: FolderOpen,
    accent: 'from-amber-500 to-orange-500',
    badge: 'Folders',
  },
  {
    title: 'CET Mock Tests',
    subtitle: 'Timed CBT · No −ve Marking',
    href: '/tests',
    icon: Trophy,
    accent: 'from-indigo-500 to-violet-600',
    badge: 'CET Pattern',
  },
];

function StudyCategoryGrid() {
  return (
    <section className="space-y-3.5 sm:space-y-4">
      <div className="flex items-end justify-between px-0.5">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-600 dark:text-sky-400">
            Quick Access
          </p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            What do you want to study?
          </h2>
        </div>
        <Link
          href="/notes"
          className="inline-flex items-center gap-1 text-xs font-semibold text-sky-600 dark:text-sky-400 sm:text-sm"
        >
          Browse folders <ChevronRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {STUDY_TRACKS.map((track, idx) => {
          const Icon = track.icon;
          return (
            <Reveal key={track.title} delay={idx * 0.05} y={12}>
              <Link href={track.href} className="block h-full">
                <motion.div
                  whileHover={{ y: -3 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 340, damping: 24 }}
                  className="group relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-slate-200/80 bg-white/90 p-4 shadow-sm backdrop-blur-xl transition-colors hover:border-sky-300 dark:border-white/10 dark:bg-slate-900/70 dark:hover:border-sky-500/40 sm:p-5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${track.accent} text-white shadow-sm transition-transform duration-300 group-hover:scale-105`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-white/10 dark:text-slate-300 sm:inline-block">
                      {track.badge}
                    </span>
                  </div>

                  <div className="mt-3.5 min-w-0">
                    <h3 className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-base">
                      {track.title}
                    </h3>
                    <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">
                      {track.subtitle}
                    </p>
                  </div>
                </motion.div>
              </Link>
            </Reveal>
          );
        })}
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------------------
 * Bento micro-visualizations (MHT-CET HSC + CET syllabus)
 * ------------------------------------------------------------------------- */
const SYLLABUS_TRACKS = [
  { subject: 'Physics · Rotational & Electrostatics', pct: 86, color: 'from-sky-500 to-cyan-400' },
  { subject: 'Chemistry · HSC Organic & Physical', pct: 78, color: 'from-indigo-500 to-sky-400' },
  { subject: 'Maths / Biology · Full CET Weightage', pct: 92, color: 'from-emerald-500 to-teal-400' },
];

function SyllabusTrackPreview() {
  const reduce = useReducedMotion();
  return (
    <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-slate-900/50">
      {SYLLABUS_TRACKS.map((track, idx) => (
        <div key={track.subject}>
          <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
            <span className="truncate pr-2">{track.subject}</span>
            <span className="shrink-0 tabular-nums text-slate-500 dark:text-slate-400">{track.pct}%</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-200/80 dark:bg-white/10">
            <motion.div
              className={`h-full rounded-full bg-gradient-to-r ${track.color}`}
              initial={reduce ? { width: `${track.pct}%` } : { width: '0%' }}
              whileInView={{ width: `${track.pct}%` }}
              viewport={{ once: true, margin: '-30px' }}
              transition={{ duration: 1, delay: 0.12 + idx * 0.1, ease: EASE }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

const TOPIC_BARS = [
  { topic: 'Rotational', score: 88, weak: false },
  { topic: 'Electro', score: 80, weak: false },
  { topic: 'Aldehydes', score: 44, weak: true },
  { topic: 'Thermo', score: 85, weak: false },
  { topic: 'Vectors', score: 93, weak: false },
  { topic: 'Optics', score: 52, weak: true },
];

function WeakTopicSparkline() {
  const reduce = useReducedMotion();
  return (
    <div className="mt-4 rounded-xl border border-slate-200/70 bg-slate-50/80 p-3.5 dark:border-white/10 dark:bg-slate-900/50">
      <div className="mb-2.5 flex items-center justify-between text-[11px]">
        <span className="font-medium text-slate-600 dark:text-slate-300">Chapter Accuracy Map</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-300">
          2 focus chapters
        </span>
      </div>
      <div className="grid grid-cols-6 items-end gap-1.5 pt-1 sm:gap-2">
        {TOPIC_BARS.map((bar, idx) => (
          <div key={bar.topic} className="flex min-w-0 flex-col items-center gap-1">
            <div className="flex h-12 w-full items-end overflow-hidden rounded-md bg-slate-200/60 p-0.5 dark:bg-white/[0.06] sm:h-14">
              <motion.div
                className={`w-full rounded-sm ${
                  bar.weak
                    ? 'bg-gradient-to-t from-amber-500 to-rose-400'
                    : 'bg-gradient-to-t from-sky-500 to-indigo-400'
                }`}
                initial={reduce ? { height: `${bar.score}%` } : { height: '0%' }}
                whileInView={{ height: `${bar.score}%` }}
                viewport={{ once: true, margin: '-30px' }}
                transition={{ duration: 0.85, delay: 0.08 + idx * 0.07, ease: EASE }}
              />
            </div>
            <span className="max-w-full truncate text-[9px] font-medium text-slate-500 dark:text-slate-400 sm:text-[10px]">
              {bar.topic}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Real-time: MHT-CET exam countdown (zero clipping even on 320px phones!)
 * ------------------------------------------------------------------------- */
function useCountdown(target: Date) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (now === null) return null;
  const diff = Math.max(0, target.getTime() - now);
  return {
    days: Math.floor(diff / 86_400_000),
    hours: Math.floor((diff / 3_600_000) % 24),
    minutes: Math.floor((diff / 60_000) % 60),
    seconds: Math.floor((diff / 1000) % 60),
  };
}

function FlipDigit({ value }: { value: string }) {
  return (
    <span className="relative inline-flex h-[1.15em] overflow-hidden tabular-nums">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ y: '-100%', opacity: 0 }}
          animate={{ y: '0%', opacity: 1 }}
          exit={{ y: '100%', opacity: 0 }}
          transition={{ duration: 0.35, ease: EASE }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function Countdown() {
  const t = useCountdown(EXAM_DATE);
  const units: [string, number | undefined][] = [
    ['Days', t?.days],
    ['Hrs', t?.hours],
    ['Min', t?.minutes],
    ['Sec', t?.seconds],
  ];
  return (
    <div className="flex w-full flex-col gap-2.5 rounded-2xl border border-slate-200/80 bg-white/85 px-4 py-3 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04] sm:inline-flex sm:w-auto sm:flex-row sm:items-center sm:gap-5">
      <div className="flex items-center justify-between sm:block">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sky-600 dark:text-sky-400">
          Target Countdown
        </p>
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">{EXAM_LABEL}</p>
      </div>
      <div className="hidden h-8 w-px shrink-0 bg-slate-200 dark:bg-white/10 sm:block" />
      <div className="grid grid-cols-4 gap-2 border-t border-slate-100 pt-2 dark:border-white/10 sm:flex sm:gap-3.5 sm:border-t-0 sm:pt-0">
        {units.map(([label, v]) => (
          <div key={label} className="text-center">
            <div className="text-base font-semibold text-slate-900 dark:text-white sm:text-lg">
              {v === undefined ? '--' : <FlipDigit value={String(v).padStart(2, '0')} />}
            </div>
            <div className="text-[9px] uppercase tracking-wider text-slate-500 sm:text-[10px]">{label}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Real-time: MHT-CET live CBT preview card
 * ------------------------------------------------------------------------- */
const DEMO_OPTIONS = ['2√2 m/s', '4 m/s', '√10 m/s', '5 m/s'];

function CbtPreview() {
  const reduce = useReducedMotion();
  const [secs, setSecs] = useState(54);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => setSecs((s) => (s <= 0 ? 60 : s - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const seq = [null, 0, 2, 2, null];
    let i = 0;
    const id = setInterval(() => {
      i = (i + 1) % seq.length;
      setPicked(seq[i]);
    }, 1600);
    return () => clearInterval(id);
  }, []);

  const rx = useSpring(0, { stiffness: 150, damping: 18 });
  const ry = useSpring(0, { stiffness: 150, damping: 18 });

  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  const progressPct = ((60 - secs) / 60) * 100;

  return (
    <motion.div
      style={{ rotateX: rx, rotateY: ry, transformPerspective: 1000 }}
      onMouseMove={(e) => {
        if (reduce) return;
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 10);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 10);
      }}
      onMouseLeave={() => {
        rx.set(0);
        ry.set(0);
      }}
      className="relative min-w-0"
    >
      <motion.div
        animate={reduce ? undefined : { opacity: [0.45, 0.75, 0.45], scale: [0.98, 1.02, 0.98] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -inset-3 -z-10 rounded-[2rem] bg-gradient-to-tr from-sky-400/20 via-indigo-400/10 to-cyan-300/20 blur-2xl sm:-inset-6 sm:blur-3xl"
      />

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950/95 text-slate-100 shadow-2xl ring-1 ring-black/5">
        <div className="h-[2px] w-full bg-white/5">
          <motion.div
            className="h-full bg-gradient-to-r from-sky-400 via-indigo-400 to-cyan-300"
            animate={{ width: `${Math.max(4, progressPct)}%` }}
            transition={{ duration: 0.6, ease: 'linear' }}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-b border-white/5 px-4 py-3">
          <div className="hidden items-center gap-1.5 sm:flex">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          </div>
          <span className="truncate text-[11px] font-medium text-slate-300 sm:text-slate-400">
            MHT-CET · Physics · Q12/50
          </span>
          <span
            className={`flex shrink-0 items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] ${
              secs < 15 ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/15 text-sky-300'
            }`}
          >
            <Clock className="h-3 w-3" /> {mm}:{ss}
          </span>
        </div>

        <div className="p-4 sm:p-5">
          <p className="text-[13px] leading-relaxed text-slate-200 sm:text-sm">
            A particle moves with velocity <span className="font-mono text-sky-300">v = (3î + 4ĵ)</span> m/s for 2 s,
            then <span className="font-mono text-sky-300">(î − 2ĵ)</span> m/s for 2 s. Find the magnitude of average
            velocity.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-1">
            {DEMO_OPTIONS.map((opt, i) => {
              const active = picked === i;
              return (
                <motion.div
                  key={opt}
                  animate={{
                    borderColor: active ? 'rgba(56,189,248,0.65)' : 'rgba(255,255,255,0.08)',
                    backgroundColor: active ? 'rgba(56,189,248,0.12)' : 'rgba(255,255,255,0.025)',
                    x: active && !reduce ? 3 : 0,
                  }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                  className="flex min-w-0 items-center justify-between rounded-xl border px-3 py-2.5 text-xs sm:px-3.5 sm:text-sm"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] font-semibold transition-colors ${
                        active ? 'border-sky-400 bg-sky-400 text-slate-950' : 'border-white/20 text-slate-400'
                      }`}
                    >
                      {String.fromCharCode(65 + i)}
                    </span>
                    <span className="truncate font-mono">{opt}</span>
                  </div>
                  <AnimatePresence>
                    {active && (
                      <motion.span
                        initial={{ opacity: 0, scale: 0.7 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.7 }}
                        className="hidden text-[10px] font-medium uppercase tracking-wider text-sky-300 sm:inline"
                      >
                        Saved
                      </motion.span>
                    )}
                  </AnimatePresence>
                </motion.div>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2 border-t border-white/5 pt-3.5 text-center sm:mt-5 sm:pt-4">
            {[
              { k: 'Target', v: '99+ %ile' },
              { k: 'Avg / Q', v: '48 sec' },
              { k: 'Marking', v: 'No −ve' },
            ].map((s) => (
              <div key={s.k} className="rounded-lg bg-white/[0.03] px-2 py-2">
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{s.k}</p>
                <p className="mt-0.5 text-xs font-semibold text-slate-100">{s.v}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <motion.div
        animate={reduce ? undefined : { y: [0, -8, 0] }}
        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-5 -left-5 hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-900 dark:text-slate-100 sm:flex"
      >
        <CheckCircle2 className="h-4 w-4 text-emerald-500" /> CET Cell pattern · No negative marking
      </motion.div>

      <motion.div
        animate={reduce ? undefined : { y: [0, 7, 0] }}
        transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut', delay: 0.8 }}
        className="absolute -right-4 -top-4 hidden items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-lg backdrop-blur dark:border-white/10 dark:bg-slate-900/95 dark:text-slate-200 sm:flex"
      >
        <Lock className="h-3.5 w-3.5 text-sky-500" /> Server-verified timer
      </motion.div>
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------
 * Background: animated mesh + cursor glow + grid
 * ------------------------------------------------------------------------- */
function HeroBackground() {
  const reduce = useReducedMotion();
  const mx = useMotionValue(50);
  const my = useMotionValue(30);
  const sx = useSpring(mx, { stiffness: 60, damping: 20 });
  const sy = useSpring(my, { stiffness: 60, damping: 20 });
  const glow = useMotionTemplate`radial-gradient(600px circle at ${sx}% ${sy}%, rgba(56,189,248,0.16), transparent 60%)`;

  useEffect(() => {
    if (reduce) return;
    const onMove = (e: MouseEvent) => {
      mx.set((e.clientX / window.innerWidth) * 100);
      my.set((e.clientY / window.innerHeight) * 100);
    };
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, [mx, my, reduce]);

  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <motion.div className="absolute inset-0" style={{ background: glow }} />
      <motion.div
        className="absolute -top-36 left-1/4 h-[18rem] w-[18rem] rounded-full bg-sky-400/20 blur-[90px] sm:h-[28rem] sm:w-[28rem] sm:blur-[120px]"
        animate={reduce ? undefined : { x: [0, 50, 0], y: [0, 30, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -bottom-36 right-0 h-[16rem] w-[16rem] rounded-full bg-indigo-400/15 blur-[90px] sm:h-[26rem] sm:w-[26rem] sm:blur-[120px]"
        animate={reduce ? undefined : { x: [0, -40, 0], y: [0, -25, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div
        className="absolute inset-0 opacity-[0.3] dark:opacity-[0.14]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(100,116,139,0.12) 1px, transparent 1px), linear-gradient(to bottom, rgba(100,116,139,0.12) 1px, transparent 1px)',
          backgroundSize: '48px 48px',
          maskImage: 'radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent)',
          WebkitMaskImage: 'radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent)',
        }}
      />
      {!reduce && (
        <>
          <motion.div
            className="hidden sm:block absolute top-[96px] h-px w-40 bg-gradient-to-r from-transparent via-sky-400/70 to-transparent"
            animate={{ x: ['-15%', '115%'] }}
            transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut', repeatDelay: 2 }}
          />
          <motion.div
            className="hidden sm:block absolute bottom-[96px] h-px w-44 bg-gradient-to-r from-transparent via-indigo-400/60 to-transparent"
            animate={{ x: ['115%', '-20%'] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut', delay: 2.5, repeatDelay: 2.5 }}
          />
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Word-by-word headline (sized cleanly so zero overflow on 360px mobile)
 * ------------------------------------------------------------------------- */
function Headline() {
  const words = ['Crack', 'MHT-CET', 'with'];
  return (
    <h1 className="text-[1.75rem] font-semibold leading-[1.12] tracking-[-0.03em] text-slate-900 dark:text-white sm:text-5xl lg:text-6xl sm:leading-[1.04]">
      {words.map((w, i) => (
        <motion.span
          key={w}
          className="mr-[0.22em] inline-block"
          initial={{ opacity: 0, y: 12, filter: 'blur(5px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.5, delay: 0.06 + i * 0.06, ease: EASE }}
        >
          {w}
        </motion.span>
      ))}
      <br />
      <motion.span
        className="inline-block bg-[linear-gradient(110deg,#0ea5e9,45%,#6366f1,55%,#0ea5e9)] bg-[length:200%_100%] bg-clip-text text-transparent"
        initial={{ opacity: 0, y: 12, filter: 'blur(5px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)', backgroundPosition: ['100% 0', '0% 0'] }}
        transition={{
          opacity: { duration: 0.5, delay: 0.3 },
          y: { duration: 0.5, delay: 0.3 },
          filter: { duration: 0.5, delay: 0.3 },
          backgroundPosition: { duration: 6, repeat: Infinity, ease: 'linear' },
        }}
      >
        focused precision.
      </motion.span>
    </h1>
  );
}

/* ----------------------------------------------------------------------------
 * Interactive Final CTA banner
 * ------------------------------------------------------------------------- */
function FinalCtaBanner() {
  const reduce = useReducedMotion();
  const mx = useMotionValue(360);
  const my = useMotionValue(120);
  const spotlight = useMotionTemplate`radial-gradient(460px circle at ${mx}px ${my}px, rgba(56,189,248,0.22), transparent 65%)`;

  return (
    <Reveal>
      <section
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          mx.set(e.clientX - r.left);
          my.set(e.clientY - r.top);
        }}
        className="relative isolate overflow-hidden rounded-3xl border border-white/10 bg-slate-950 px-5 py-9 text-center shadow-2xl sm:rounded-[2rem] sm:px-14 sm:py-14 lg:px-16 lg:py-16"
      >
        <motion.div aria-hidden className="pointer-events-none absolute inset-0 -z-10" style={{ background: spotlight }} />

        <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
          <motion.div
            animate={reduce ? undefined : { scale: [1, 1.12, 1], opacity: [0.22, 0.36, 0.22] }}
            transition={{ duration: 8, repeat: Infinity, ease: 'easeInOut' }}
            className="absolute left-1/2 top-0 h-[24rem] w-[48rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sky-500/30 blur-[110px] sm:h-[30rem] sm:w-[60rem]"
          />
          <motion.div
            animate={reduce ? undefined : { rotate: 360 }}
            transition={{ duration: 48, repeat: Infinity, ease: 'linear' }}
            className="absolute left-1/2 top-1/2 h-[26rem] w-[26rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/[0.06] sm:h-[34rem] sm:w-[34rem]"
          />
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-sky-300 backdrop-blur">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          99+ Percentile Focus · Free MHT-CET Mock
        </div>

        <h2 className="mx-auto mt-4 max-w-2xl text-xl font-semibold tracking-tight text-white sm:mt-5 sm:text-4xl">
          Your COEP / VJTI seat is built one focused hour at a time.
        </h2>
        <p className="mx-auto mt-2.5 max-w-xl text-xs text-slate-400 sm:mt-4 sm:text-base">
          Start with a free MHT-CET mock test and get your chapter-wise accuracy report in under a minute.
        </p>

        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:justify-center sm:gap-3">
          <MagneticWrap className="min-w-0 w-full sm:w-auto">
            <Link
              href="/tests"
              className="group relative inline-flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-white px-3 py-2.5 text-xs font-semibold text-slate-900 shadow-lg shadow-sky-500/15 sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
            >
              <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-sky-200/60 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
              <span className="truncate">Free mock</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4" />
            </Link>
          </MagneticWrap>
          <MagneticWrap strength={0.14} className="min-w-0 w-full sm:w-auto">
            <Link
              href="/courses"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-3 py-2.5 text-xs font-semibold text-white backdrop-blur transition hover:border-white/30 hover:bg-white/[0.08] sm:w-auto sm:px-6 sm:py-3.5 sm:text-sm"
            >
              Browse courses
            </Link>
          </MagneticWrap>
        </div>
      </section>
    </Reveal>
  );
}

const Skeleton = () => (
  <div className="space-y-2.5 sm:space-y-3">
    {[0, 1, 2].map((i) => (
      <div
        key={i}
        className="h-[64px] animate-pulse rounded-2xl border border-slate-200/70 bg-slate-100/70 dark:border-white/5 dark:bg-white/[0.03] sm:h-[76px]"
      />
    ))}
  </div>
);

/* ----------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------- */
export default function HomePage() {
  const { profile } = useAuth();
  const reduce = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const previewParallaxY = useTransform(heroScroll, [0, 1], reduce ? [0, 0] : [0, -24]);

  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [entitlements, setEntitlements] = useState<PurchaseEntitlementRow[]>([]);
  const [loading, setLoading] = useState(true);

  const [isNativeApp, setIsNativeApp] = useState(false);

  useEffect(() => {
    setIsNativeApp(isCapacitorNativeApp());
    Promise.allSettled([
      cachedApiRequest<{ status: string }>('/health', { ttlMs: 30_000, persist: false }),
      cachedApiRequest<CourseItem[]>('/courses?limit=3', { ttlMs: 2 * 60_000 }),
      cachedApiRequest<NoteItem[]>('/notes?limit=3', { ttlMs: 2 * 60_000 }),
    ]).then(([healthRes, courseRes, noteRes]) => {
      setApiHealthy(healthRes.status === 'fulfilled' && healthRes.value.data.status === 'ok');
      if (courseRes.status === 'fulfilled') setCourses(courseRes.value.data.slice(0, 3));
      if (noteRes.status === 'fulfilled') setNotes(noteRes.value.data.slice(0, 3));
      setLoading(false);
    });
  }, []);

  // Load active student purchases for the "Continue Learning" quick card (matching client's video flow)
  useEffect(() => {
    if (!profile || profile.role !== 'STUDENT') {
      setEntitlements([]);
      return;
    }
    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', { auth: true, ttlMs: 60_000 })
      .then((res) => setEntitlements((res.data ?? []).filter((e) => isEntitlementActive(e)).slice(0, 2)))
      .catch(() => setEntitlements([]));
  }, [profile]);

  const stats = useMemo(
    () => [
      { label: 'CET Tracks', value: 2, suffix: ' (PCM/B)' },
      { label: 'Max Marks', value: 200, suffix: '' },
      { label: 'PDF Security', value: 256, suffix: '-bit' },
      { label: 'Report Speed', value: 1, suffix: 's' },
    ],
    [],
  );

  const features = [
    {
      icon: GraduationCap,
      title: 'HSC + MHT-CET video courses',
      desc: 'Structured chapter-wise lectures covering Class 11 (20%) & Class 12 (80%) Maharashtra Board weightage.',
      span: 'md:col-span-2',
      visual: <SyllabusTrackPreview />,
    },
    {
      icon: FileLock2,
      title: 'Folder-organized PDF notes',
      desc: 'Drill down by Subject → Class → Chapter to open watermarked, AES-256 encrypted notes instantly.',
      span: '',
      visual: null,
    },
    {
      icon: Trophy,
      title: 'CET-pattern CBT mocks',
      desc: 'Server-timed PCM & PCB mocks with zero negative marking and real CET Cell navigation.',
      span: '',
      visual: null,
    },
    {
      icon: LineChart,
      title: '99+ percentile diagnostics',
      desc: 'Every mock maps your speed and chapter-wise accuracy so you fix weak chapters fast.',
      span: 'md:col-span-2',
      visual: <WeakTopicSparkline />,
    },
  ];

  return (
    <div className="w-full max-w-full space-y-8 overflow-x-clip pb-2 sm:space-y-14 lg:space-y-20 lg:pb-4">
      <ScrollProgressBar />

      {/* ================= HERO (Zero overflow on 360px mobile; split on desktop) ================= */}
      <section
        ref={heroRef}
        className="relative isolate w-full overflow-hidden rounded-2xl border border-slate-200/75 bg-white/75 px-4 py-6 shadow-sm dark:border-white/10 dark:bg-slate-950/55 sm:rounded-[2rem] sm:px-10 sm:py-14 lg:px-14 lg:py-20"
      >
        <HeroBackground />

        <div className="grid min-w-0 items-center gap-8 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
          <div className="min-w-0 space-y-4 sm:space-y-6">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="flex flex-wrap items-center gap-2"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200/90 bg-sky-50/90 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300">
                <Sparkles className="h-3 w-3 shrink-0" /> MHT-CET 2026–27 · PCM &amp; PCB
              </span>
              <span className="hidden items-center gap-1.5 rounded-full border border-slate-200 bg-white/75 px-3 py-1 text-[11px] font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 sm:inline-flex">
                <span className="relative flex h-1.5 w-1.5">
                  {apiHealthy && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-1.5 w-1.5 rounded-full ${
                      apiHealthy ? 'bg-emerald-500' : apiHealthy === false ? 'bg-amber-500' : 'bg-slate-400'
                    }`}
                  />
                </span>
                {apiHealthy ? 'All systems operational' : apiHealthy === false ? 'Limited availability' : 'Connecting…'}
              </span>
            </motion.div>

            <Headline />

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.35, ease: EASE }}
              className="max-w-xl text-[13px] leading-relaxed text-slate-600 dark:text-slate-400 sm:text-base lg:text-lg"
            >
              HSC-aligned lectures, folder-organized chapter notes, and a CET-pattern CBT engine — built to push your
              score past 99+ percentile.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.45, ease: EASE }}
              className="grid grid-cols-2 gap-2.5 pt-0.5 sm:flex sm:flex-wrap sm:items-center sm:gap-3"
            >
              <MagneticWrap className="min-w-0 w-full sm:w-auto">
                <Link
                  href="/notes"
                  className="group relative inline-flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-slate-900 px-3 py-2.5 text-xs font-semibold text-white shadow-lg shadow-slate-900/15 dark:bg-white dark:text-slate-900 sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
                >
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                  <span className="truncate">Start learning</span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4" />
                </Link>
              </MagneticWrap>
              <MagneticWrap strength={0.14} className="min-w-0 w-full sm:w-auto">
                <Link
                  href="/tests"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/90 px-3 py-2.5 text-xs font-semibold text-slate-800 backdrop-blur transition hover:border-slate-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:hover:bg-white/[0.08] sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
                >
                  <Target className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" />
                  <span className="truncate">Free mock</span>
                </Link>
              </MagneticWrap>
              {!isNativeApp && (
                <MagneticWrap strength={0.14} className="col-span-2 min-w-0 w-full sm:col-span-1 sm:w-auto">
                  <a
                    href={APK_DOWNLOAD_URL}
                    download="ConceptCleared.apk"
                    target={APK_DOWNLOAD_URL.startsWith('http') ? '_blank' : undefined}
                    rel={APK_DOWNLOAD_URL.startsWith('http') ? 'noopener noreferrer' : undefined}
                    className="group inline-flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-200/90 bg-emerald-50/85 px-4 py-2.5 text-xs font-semibold text-emerald-800 backdrop-blur transition hover:border-emerald-300 hover:bg-emerald-100/80 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 sm:w-auto sm:px-5 sm:py-3.5 sm:text-sm"
                  >
                    <Smartphone className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span className="truncate">Download Android App</span>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-emerald-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
                      <Download className="h-2.5 w-2.5" />
                      APK
                    </span>
                  </a>
                </MagneticWrap>
              )}
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.6 }}
              className="pt-0.5"
            >
              <Countdown />
            </motion.div>
          </div>

          {/* Desktop CBT Preview in right column */}
          <motion.div
            style={{ y: previewParallaxY }}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.25, ease: EASE }}
            className="hidden min-w-0 lg:block"
          >
            <CbtPreview />
          </motion.div>
        </div>
      </section>

      {/* ================= CONTINUE LEARNING (Shown for logged-in students with purchases) ================= */}
      {entitlements.length > 0 && (
        <Reveal>
          <section className="space-y-3">
            <div className="flex items-center justify-between px-0.5">
              <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                Purchased Courses &amp; Notes
              </h2>
              <Link
                href="/dashboard"
                className="text-xs font-semibold text-sky-600 dark:text-sky-400"
              >
                See All →
              </Link>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {entitlements.map((ent) => {
                const href = getEntitlementTargetHref(ent);
                return (
                  <Link key={ent.id} href={href} className="block">
                    <GlowCard className="p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-sm">
                            <PlayCircle className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                              {ent.products?.title || 'Active MHT-CET Material'}
                            </p>
                            <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                              Active Access · Tap to resume
                            </p>
                          </div>
                        </div>
                        <span className="shrink-0 rounded-xl bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white">
                          Start Learning
                        </span>
                      </div>
                    </GlowCard>
                  </Link>
                );
              })}
            </div>
          </section>
        </Reveal>
      )}

      {/* ================= WHAT DO YOU WANT TO STUDY? (App-style quick grid) ================= */}
      <StudyCategoryGrid />

      {/* ================= MOBILE CBT PREVIEW ================= */}
      <Reveal className="lg:hidden">
        <div className="mb-2.5 flex items-center justify-between px-0.5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-sky-600 dark:text-sky-400">
            Live CET CBT Preview
          </p>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Zero negative marking
          </span>
        </div>
        <CbtPreview />
      </Reveal>

      {/* ================= STATS ================= */}
      <Reveal>
        <section className="grid grid-cols-2 divide-x divide-y divide-slate-200/80 rounded-2xl border border-slate-200/80 bg-white/75 backdrop-blur dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.02] md:grid-cols-4 md:divide-y-0">
          {stats.map((s) => (
            <motion.div
              key={s.label}
              whileHover={reduce ? undefined : { y: -2 }}
              transition={{ type: 'spring', stiffness: 300, damping: 22 }}
              className="group px-3 py-4 text-center sm:px-6 sm:py-7"
            >
              <p className="text-xl font-semibold tracking-tight text-slate-900 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-3xl">
                <CountUp value={s.value} suffix={s.suffix} />
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 sm:mt-1 sm:text-xs">
                {s.label}
              </p>
            </motion.div>
          ))}
        </section>
      </Reveal>

      {/* ================= FEATURES ================= */}
      <section>
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-600 dark:text-sky-400 sm:text-xs">
            Built for MHT-CET
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-3 sm:text-4xl">
            Everything you need for 99+ percentile.
          </h2>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 sm:mt-3 sm:text-base">
            Clean, fast, and aligned to Maharashtra State Board + CET Cell syllabus.
          </p>
        </Reveal>

        <div className="mt-6 grid grid-cols-1 gap-3 sm:mt-10 sm:gap-4 md:grid-cols-3 lg:mt-12">
          {features.map((f, i) => {
            const Icon = f.icon;
            const isCompact = !f.visual;
            return (
              <Reveal key={f.title} delay={i * 0.06} className={f.span}>
                <GlowCard className="h-full p-5 sm:p-7">
                  <div className={isCompact ? 'flex items-start gap-3.5 sm:block' : ''}>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-200/70 bg-gradient-to-b from-sky-50 to-white text-sky-600 shadow-sm transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-3 dark:border-sky-400/20 dark:from-sky-400/10 dark:to-transparent dark:text-sky-300 sm:h-11 sm:w-11">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3
                        className={`text-base font-semibold text-slate-900 dark:text-white sm:text-lg ${
                          isCompact ? 'sm:mt-5' : 'mt-4 sm:mt-5'
                        }`}
                      >
                        {f.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-2 sm:text-sm">
                        {f.desc}
                      </p>
                    </div>
                  </div>
                  {f.visual}
                </GlowCard>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* ================= CATALOG ================= */}
      <section className="grid gap-7 sm:gap-8 lg:grid-cols-2 lg:gap-10">
        {/* Courses */}
        <Reveal className="min-w-0 space-y-3.5 sm:space-y-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 sm:text-xs">Courses</p>
              <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-1 sm:text-2xl">
                Latest CET batches
              </h2>
            </div>
            <Link
              href="/courses"
              className="group inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 sm:text-sm"
            >
              View all <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {loading ? (
            <Skeleton />
          ) : courses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-white/10 sm:p-8 sm:text-sm">
              New MHT-CET batches are launching soon.
            </div>
          ) : (
            <div className="space-y-2.5 sm:space-y-3">
              {courses.map((c, i) => (
                <Reveal key={c.id} delay={i * 0.05} y={10}>
                  <Link href={`/courses/${c.id}`} className="block">
                    <GlowCard className="p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-3 sm:gap-4">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-base">
                            {c.title}
                          </p>
                          {c.subtitle && (
                            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400 sm:mt-1 sm:text-sm">
                              {c.subtitle}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right">
                          {c.is_free ? (
                            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300 sm:py-1 sm:text-xs">
                              Free
                            </span>
                          ) : (
                            <>
                              <p className="text-xs font-semibold text-slate-900 dark:text-white sm:text-sm">
                                ₹{c.products?.price_inr ?? 0}
                              </p>
                              {c.products?.mrp_inr && c.products.mrp_inr > c.products.price_inr && (
                                <p className="text-[11px] text-slate-400 line-through sm:text-xs">
                                  ₹{c.products.mrp_inr}
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    </GlowCard>
                  </Link>
                </Reveal>
              ))}
            </div>
          )}
        </Reveal>

        {/* Notes */}
        <Reveal delay={0.06} className="min-w-0 space-y-3.5 sm:space-y-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 sm:text-xs">
                Study notes
              </p>
              <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-1 sm:text-2xl">
                Featured CET notes
              </h2>
            </div>
            <Link
              href="/notes"
              className="group inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 sm:text-sm"
            >
              Browse folders <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {loading ? (
            <Skeleton />
          ) : notes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500 dark:border-white/10 sm:p-8 sm:text-sm">
              Fresh MHT-CET notes are being prepared.
            </div>
          ) : (
            <div className="space-y-2.5 sm:space-y-3">
              {notes.map((n, i) => (
                <Reveal key={n.id} delay={i * 0.05} y={10}>
                  <Link href="/notes" className="block">
                    <GlowCard className="p-4 sm:p-5">
                      <div className="flex items-start justify-between gap-3 sm:gap-4">
                        <div className="flex min-w-0 gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 transition-transform duration-300 group-hover:scale-105 dark:bg-rose-500/15 dark:text-rose-300">
                            <BookOpen className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-base">
                              {n.title}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400 sm:mt-1 sm:text-xs">
                              <span>{getBaseSubjectName(n)}</span>
                              {n.chapters?.name && (
                                <>
                                  <span className="h-1 w-1 shrink-0 rounded-full bg-slate-300" />
                                  <span className="truncate">{n.chapters.name}</span>
                                </>
                              )}
                              <span className="h-1 w-1 shrink-0 rounded-full bg-slate-300" />
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                              <span>{n.page_count}p</span>
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:py-1 sm:text-xs ${
                            n.is_free
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-800 dark:bg-white/10 dark:text-white'
                          }`}
                        >
                          {n.is_free ? 'Free' : `₹${n.products?.price_inr ?? 0}`}
                        </span>
                      </div>
                    </GlowCard>
                  </Link>
                </Reveal>
              ))}
            </div>
          )}
        </Reveal>
      </section>

      {/* ================= FINAL CTA ================= */}
      <FinalCtaBanner />

      {/* ================= LANDING FOOTER ================= */}
      <LandingFooter apiHealthy={apiHealthy} />
    </div>
  );
}
