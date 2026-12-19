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
  BookOpen,
  CheckCircle2,
  Clock,
  FileLock2,
  GraduationCap,
  LineChart,
  Lock,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { LandingFooter } from '@/components/LandingFooter';

/* ----------------------------------------------------------------------------
 * Types
 * ------------------------------------------------------------------------- */
interface Programme { id: string; name: string; class_level: string }
interface CourseItem {
  id: string; title: string; subtitle: string | null; is_free: boolean;
  products?: { price_inr: number; mrp_inr: number } | null;
}
interface NoteItem {
  id: string; title: string; summary: string | null; is_free: boolean;
  access_mode: string; page_count: number;
  products?: { price_inr: number } | null;
}

/* ----------------------------------------------------------------------------
 * Config — update when NTA announces official dates
 * ------------------------------------------------------------------------- */
const EXAM_LABEL = 'JEE Main 2027 · Session 1';
const EXAM_DATE = new Date('2027-01-21T09:00:00+05:30');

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
  strength = 0.2,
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
  children, delay = 0, y = 18, className,
}: { children: React.ReactNode; delay?: number; y?: number; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y, filter: 'blur(5px)' }}
      whileInView={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.6, delay, ease: EASE }}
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
      duration: 1.3, ease: EASE, onUpdate: (v) => setDisplay(Math.round(v)),
    });
    return () => controls.stop();
  }, [inView, value]);
  return <span ref={ref} className="tabular-nums">{display}{suffix}</span>;
}

/** Card with cursor-tracked spotlight + hairline border glow + subtle spring lift */
function GlowCard({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  const mx = useMotionValue(-240);
  const my = useMotionValue(-240);
  const bg = useMotionTemplate`radial-gradient(340px circle at ${mx}px ${my}px, rgba(56,189,248,0.15), transparent 70%)`;
  return (
    <motion.div
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mx.set(e.clientX - r.left); my.set(e.clientY - r.top);
      }}
      onMouseLeave={() => { mx.set(-240); my.set(-240); }}
      whileHover={{ y: -3 }}
      transition={{ type: 'spring', stiffness: 300, damping: 24 }}
      className={`group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white/70 backdrop-blur-xl transition-colors hover:border-sky-300/70 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-sky-400/35 ${className}`}
    >
      <motion.div className="pointer-events-none absolute inset-0" style={{ background: bg }} />
      <div className="relative h-full">{children}</div>
    </motion.div>
  );
}

/* ----------------------------------------------------------------------------
 * Bento micro-visualizations (scroll-animated, compact on mobile)
 * ------------------------------------------------------------------------- */
const SYLLABUS_TRACKS = [
  { subject: 'Physics · Mechanics & EM', pct: 86, color: 'from-sky-500 to-cyan-400' },
  { subject: 'Chemistry · Physical & Organic', pct: 74, color: 'from-indigo-500 to-sky-400' },
  { subject: 'Maths · Calculus & Algebra', pct: 91, color: 'from-emerald-500 to-teal-400' },
];

function SyllabusTrackPreview() {
  const reduce = useReducedMotion();
  return (
    <div className="mt-3.5 space-y-2 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-slate-900/50 sm:mt-5 sm:space-y-2.5 sm:p-3.5">
      {SYLLABUS_TRACKS.map((track, idx) => (
        <div key={track.subject}>
          <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 dark:text-slate-300 sm:text-[11px]">
            <span className="truncate pr-2">{track.subject}</span>
            <span className="tabular-nums text-slate-500 dark:text-slate-400">{track.pct}%</span>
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
  { topic: 'Kinematics', score: 88, weak: false },
  { topic: 'Electro', score: 79, weak: false },
  { topic: 'GOC', score: 42, weak: true },
  { topic: 'Thermo', score: 84, weak: false },
  { topic: 'Calculus', score: 93, weak: false },
  { topic: 'Optics', score: 51, weak: true },
];

function WeakTopicSparkline() {
  const reduce = useReducedMotion();
  return (
    <div className="mt-3.5 rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-white/10 dark:bg-slate-900/50 sm:mt-5 sm:p-3.5">
      <div className="mb-2 flex items-center justify-between text-[10px] sm:mb-2.5 sm:text-[11px]">
        <span className="font-medium text-slate-600 dark:text-slate-300">Topic Accuracy Map</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 font-medium text-amber-600 dark:text-amber-300">
          2 weak flagged
        </span>
      </div>
      <div className="grid grid-cols-6 items-end gap-1.5 pt-1 sm:gap-2 sm:pt-2">
        {TOPIC_BARS.map((bar, idx) => (
          <div key={bar.topic} className="flex flex-col items-center gap-1">
            <div className="flex h-10 w-full items-end overflow-hidden rounded-md bg-slate-200/60 p-0.5 dark:bg-white/[0.06] sm:h-14">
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
 * Real-time: exam countdown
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
    ['Days', t?.days], ['Hrs', t?.hours], ['Min', t?.minutes], ['Sec', t?.seconds],
  ];
  return (
    <div className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-white/70 px-3.5 py-2.5 backdrop-blur-xl dark:border-white/10 dark:bg-white/[0.04] sm:inline-flex sm:w-auto sm:gap-4 sm:rounded-2xl sm:px-4 sm:py-3">
      <div>
        <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400 sm:text-[10px]">
          Countdown
        </p>
        <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200 sm:text-xs">{EXAM_LABEL}</p>
      </div>
      <div className="h-7 w-px bg-slate-200 dark:bg-white/10 sm:h-8" />
      <div className="flex gap-2.5 sm:gap-3">
        {units.map(([label, v]) => (
          <div key={label} className="text-center">
            <div className="text-sm font-semibold text-slate-900 dark:text-white sm:text-lg">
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
 * Real-time: live CBT preview card (compact 2x2 options on mobile, 3D tilt)
 * ------------------------------------------------------------------------- */
const DEMO_OPTIONS = ['2√2 m/s', '4 m/s', '√10 m/s', '5 m/s'];

function CbtPreview() {
  const reduce = useReducedMotion();
  const [secs, setSecs] = useState(178);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => setSecs((s) => (s <= 0 ? 180 : s - 1)), 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const seq = [null, 0, 2, 2, null];
    let i = 0;
    const id = setInterval(() => { i = (i + 1) % seq.length; setPicked(seq[i]); }, 1600);
    return () => clearInterval(id);
  }, []);

  const rx = useSpring(0, { stiffness: 150, damping: 18 });
  const ry = useSpring(0, { stiffness: 150, damping: 18 });

  const mm = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss = String(secs % 60).padStart(2, '0');
  const progressPct = ((180 - secs) / 180) * 100;

  return (
    <motion.div
      style={{ rotateX: rx, rotateY: ry, transformPerspective: 1000 }}
      onMouseMove={(e) => {
        if (reduce) return;
        const r = e.currentTarget.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 10);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 10);
      }}
      onMouseLeave={() => { rx.set(0); ry.set(0); }}
      className="relative"
    >
      {/* animated glow halo */}
      <motion.div
        animate={reduce ? undefined : { opacity: [0.55, 0.85, 0.55], scale: [0.98, 1.03, 0.98] }}
        transition={{ duration: 6, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -inset-4 -z-10 rounded-[2rem] bg-gradient-to-tr from-sky-400/25 via-indigo-400/15 to-cyan-300/25 blur-2xl sm:-inset-6 sm:blur-3xl"
      />

      <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-950/95 text-slate-100 shadow-2xl ring-1 ring-black/5">
        {/* live timer progress hairline */}
        <div className="h-[2px] w-full bg-white/5">
          <motion.div
            className="h-full bg-gradient-to-r from-sky-400 via-indigo-400 to-cyan-300"
            animate={{ width: `${Math.max(4, progressPct)}%` }}
            transition={{ duration: 0.6, ease: 'linear' }}
          />
        </div>

        {/* window bar */}
        <div className="flex items-center justify-between border-b border-white/5 px-3.5 py-2.5 sm:px-4 sm:py-3">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-400/80 sm:h-2.5 sm:w-2.5" />
            <span className="h-2 w-2 rounded-full bg-amber-400/80 sm:h-2.5 sm:w-2.5" />
            <span className="h-2 w-2 rounded-full bg-emerald-400/80 sm:h-2.5 sm:w-2.5" />
          </div>
          <span className="text-[10px] font-medium text-slate-400 sm:text-[11px]">Physics · Kinematics · Q12/30</span>
          <span className={`flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] sm:text-[11px] ${secs < 30 ? 'bg-rose-500/15 text-rose-300' : 'bg-sky-500/15 text-sky-300'}`}>
            <Clock className="h-3 w-3" /> {mm}:{ss}
          </span>
        </div>

        <div className="p-3.5 sm:p-5">
          <p className="text-xs leading-relaxed text-slate-200 sm:text-sm">
            A particle moves with velocity <span className="font-mono text-sky-300">v = (3î + 4ĵ)</span> m/s for 2 s, then
            <span className="font-mono text-sky-300"> (î − 2ĵ)</span> m/s for 2 s. Find the magnitude of average velocity.
          </p>

          {/* 2x2 grid on mobile for compact height, stacked on sm+ */}
          <div className="mt-3 grid grid-cols-2 gap-1.5 sm:mt-4 sm:grid-cols-1 sm:gap-2">
            {DEMO_OPTIONS.map((opt, i) => {
              const active = picked === i;
              return (
                <motion.div
                  key={opt}
                  animate={{
                    borderColor: active ? 'rgba(56,189,248,0.65)' : 'rgba(255,255,255,0.06)',
                    backgroundColor: active ? 'rgba(56,189,248,0.12)' : 'rgba(255,255,255,0.02)',
                    x: active && !reduce ? 3 : 0,
                  }}
                  transition={{ type: 'spring', stiffness: 320, damping: 24 }}
                  className="flex items-center justify-between rounded-xl border px-2.5 py-2 text-xs sm:px-3.5 sm:py-2.5 sm:text-sm"
                >
                  <div className="flex items-center gap-2 sm:gap-3">
                    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-semibold transition-colors sm:h-5 sm:w-5 sm:text-[10px] ${active ? 'border-sky-400 bg-sky-400 text-slate-950' : 'border-white/20 text-slate-400'}`}>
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

          {/* live analytics strip */}
          <div className="mt-3.5 grid grid-cols-3 gap-1.5 border-t border-white/5 pt-3 text-center sm:mt-5 sm:gap-2 sm:pt-4">
            {[
              { k: 'Accuracy', v: '82%' },
              { k: 'Avg / Q', v: '1m 46s' },
              { k: 'Weak topic', v: 'Rel. motion' },
            ].map((s) => (
              <div key={s.k} className="rounded-lg bg-white/[0.03] px-1.5 py-1.5 sm:px-2 sm:py-2">
                <p className="text-[9px] uppercase tracking-wider text-slate-500 sm:text-[10px]">{s.k}</p>
                <p className="mt-0.5 text-[11px] font-semibold text-slate-100 sm:text-xs">{s.v}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* floating badge bottom-left */}
      <motion.div
        animate={reduce ? undefined : { y: [0, -8, 0] }}
        transition={{ duration: 4.2, repeat: Infinity, ease: 'easeInOut' }}
        className="absolute -bottom-5 -left-5 hidden items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 shadow-xl dark:border-white/10 dark:bg-slate-900 dark:text-slate-100 sm:flex"
      >
        <CheckCircle2 className="h-4 w-4 text-emerald-500" /> NTA-pattern marking
      </motion.div>

      {/* floating badge top-right */}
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
 * Background: animated mesh + cursor glow + grid + traveling light beams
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
        className="absolute -top-40 left-1/4 h-[22rem] w-[22rem] rounded-full bg-sky-400/20 blur-[110px] sm:h-[28rem] sm:w-[28rem] sm:blur-[120px]"
        animate={reduce ? undefined : { x: [0, 60, 0], y: [0, 40, 0] }}
        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="absolute -bottom-40 right-0 h-[20rem] w-[20rem] rounded-full bg-indigo-400/15 blur-[110px] sm:h-[26rem] sm:w-[26rem] sm:blur-[120px]"
        animate={reduce ? undefined : { x: [0, -50, 0], y: [0, -30, 0] }}
        transition={{ duration: 22, repeat: Infinity, ease: 'easeInOut' }}
      />
      <div
        className="absolute inset-0 opacity-[0.35] dark:opacity-[0.15]"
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
            className="absolute top-[96px] h-px w-40 bg-gradient-to-r from-transparent via-sky-400/70 to-transparent"
            animate={{ x: ['-15%', '115%'] }}
            transition={{ duration: 7.5, repeat: Infinity, ease: 'easeInOut', repeatDelay: 2 }}
          />
          <motion.div
            className="absolute bottom-[96px] h-px w-44 bg-gradient-to-r from-transparent via-indigo-400/60 to-transparent"
            animate={{ x: ['115%', '-20%'] }}
            transition={{ duration: 9, repeat: Infinity, ease: 'easeInOut', delay: 2.5, repeatDelay: 2.5 }}
          />
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Word-by-word headline
 * ------------------------------------------------------------------------- */
function Headline() {
  const words = ['Crack', 'JEE', 'with'];
  return (
    <h1 className="text-[2rem] font-semibold leading-[1.08] tracking-[-0.035em] text-slate-900 dark:text-white sm:text-5xl lg:text-6xl sm:leading-[1.04]">
      {words.map((w, i) => (
        <motion.span
          key={w}
          className="mr-[0.25em] inline-block"
          initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
          transition={{ duration: 0.55, delay: 0.08 + i * 0.07, ease: EASE }}
        >
          {w}
        </motion.span>
      ))}
      <br />
      <motion.span
        className="inline-block bg-[linear-gradient(110deg,#0ea5e9,45%,#6366f1,55%,#0ea5e9)] bg-[length:200%_100%] bg-clip-text text-transparent"
        initial={{ opacity: 0, y: 14, filter: 'blur(6px)' }}
        animate={{ opacity: 1, y: 0, filter: 'blur(0px)', backgroundPosition: ['100% 0', '0% 0'] }}
        transition={{
          opacity: { duration: 0.55, delay: 0.35 }, y: { duration: 0.55, delay: 0.35 }, filter: { duration: 0.55, delay: 0.35 },
          backgroundPosition: { duration: 6, repeat: Infinity, ease: 'linear' },
        }}
      >
        focused precision.
      </motion.span>
    </h1>
  );
}

/* ----------------------------------------------------------------------------
 * Marquee of programmes
 * ------------------------------------------------------------------------- */
function ProgrammeMarquee({ items }: { items: Programme[] }) {
  const reduce = useReducedMotion();
  if (!items.length) return null;
  const loop = [...items, ...items, ...items];
  return (
    <div className="relative overflow-hidden py-1 [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)] sm:py-2">
      <motion.div
        className="flex w-max gap-2 sm:gap-3"
        animate={reduce ? undefined : { x: ['0%', '-33.333%'] }}
        transition={{ duration: 28, repeat: Infinity, ease: 'linear' }}
      >
        {loop.map((p, i) => (
          <span
            key={`${p.id}-${i}`}
            className="whitespace-nowrap rounded-full border border-slate-200/80 bg-white/70 px-3 py-1 text-[11px] font-medium text-slate-700 backdrop-blur transition-colors hover:border-sky-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 sm:px-4 sm:py-1.5 sm:text-xs"
          >
            {p.name} <span className="text-slate-400">· {p.class_level}</span>
          </span>
        ))}
      </motion.div>
    </div>
  );
}

/* ----------------------------------------------------------------------------
 * Interactive Final CTA banner with cursor spotlight + orbital glow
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
        className="relative isolate overflow-hidden rounded-2xl border border-white/10 bg-slate-950 px-5 py-9 text-center shadow-2xl sm:rounded-[2rem] sm:px-14 sm:py-14 lg:px-16 lg:py-16"
      >
        <motion.div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10"
          style={{ background: spotlight }}
        />

        {/* Animated top aura */}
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
          <motion.div
            animate={reduce ? undefined : { rotate: -360 }}
            transition={{ duration: 64, repeat: Infinity, ease: 'linear' }}
            className="absolute left-1/2 top-1/2 h-[17rem] w-[17rem] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-sky-400/10 sm:h-[22rem] sm:w-[22rem]"
          />
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[10px] font-medium text-sky-300 backdrop-blur sm:text-[11px]">
          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
          Instant weak-topic report · Free mock
        </div>

        <h2 className="mx-auto mt-3.5 max-w-2xl text-2xl font-semibold tracking-tight text-white sm:mt-5 sm:text-4xl">
          Your rank is built one focused hour at a time.
        </h2>
        <p className="mx-auto mt-2.5 max-w-xl text-xs text-slate-400 sm:mt-4 sm:text-base">
          Start with a free mock test and get your first weak-topic report in under a minute.
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:justify-center sm:gap-3">
          <MagneticWrap className="w-full sm:w-auto">
            <Link
              href="/tests"
              className="group relative inline-flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 shadow-lg shadow-sky-500/15 sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
            >
              <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-sky-200/60 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
              Take a free mock
              <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4" />
            </Link>
          </MagneticWrap>
          <MagneticWrap strength={0.14} className="w-full sm:w-auto">
            <Link
              href="/courses"
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.03] px-4 py-2.5 text-xs font-semibold text-white backdrop-blur transition hover:border-white/30 hover:bg-white/[0.08] sm:w-auto sm:px-6 sm:py-3.5 sm:text-sm"
            >
              Browse courses
            </Link>
          </MagneticWrap>
        </div>
      </section>
    </Reveal>
  );
}

/* ----------------------------------------------------------------------------
 * Skeleton
 * ------------------------------------------------------------------------- */
const Skeleton = () => (
  <div className="space-y-2 sm:space-y-3">
    {[0, 1, 2].map((i) => (
      <div key={i} className="h-[60px] animate-pulse rounded-2xl border border-slate-200/70 bg-slate-100/70 dark:border-white/5 dark:bg-white/[0.03] sm:h-[76px]" />
    ))}
  </div>
);

/* ----------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------- */
export default function HomePage() {
  const reduce = useReducedMotion();
  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const previewParallaxY = useTransform(heroScroll, [0, 1], reduce ? [0, 0] : [0, -24]);

  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.allSettled([
      cachedApiRequest<{ status: string }>('/health', { ttlMs: 30_000, persist: false }),
      cachedApiRequest<Programme[]>('/academics/programmes', { ttlMs: 15 * 60_000 }),
      cachedApiRequest<CourseItem[]>('/courses?limit=3', { ttlMs: 2 * 60_000 }),
      cachedApiRequest<NoteItem[]>('/notes?limit=3', { ttlMs: 2 * 60_000 }),
    ]).then(([healthRes, progRes, courseRes, noteRes]) => {
      setApiHealthy(healthRes.status === 'fulfilled' && healthRes.value.data.status === 'ok');
      if (progRes.status === 'fulfilled') setProgrammes(progRes.value.data.slice(0, 8));
      if (courseRes.status === 'fulfilled') setCourses(courseRes.value.data.slice(0, 3));
      if (noteRes.status === 'fulfilled') setNotes(noteRes.value.data.slice(0, 3));
      setLoading(false);
    });
  }, []);

  const stats = useMemo(
    () => [
      { label: 'Programmes', value: programmes.length || 6, suffix: '+' },
      { label: 'Question types', value: 3, suffix: '' },
      { label: 'Encryption', value: 256, suffix: '-bit' },
      { label: 'Result latency', value: 1, suffix: 's' },
    ],
    [programmes.length],
  );

  const features = [
    {
      icon: GraduationCap,
      title: 'Structured video courses',
      desc: 'Chapter-wise modules with progress tracking, aligned to your batch and syllabus.',
      span: 'col-span-2 md:col-span-2',
      visual: <SyllabusTrackPreview />,
    },
    {
      icon: FileLock2,
      title: 'Protected notes',
      desc: 'Watermarked, AES-256 PDFs bound to your device.',
      span: 'col-span-1',
      visual: null,
    },
    {
      icon: Trophy,
      title: 'Real CBT arena',
      desc: 'Server-timed tests in the exact NTA exam interface.',
      span: 'col-span-1',
      visual: null,
    },
    {
      icon: LineChart,
      title: 'Weak-topic diagnostics',
      desc: 'Every attempt maps accuracy and time per topic, so you know what to revise next.',
      span: 'col-span-2 md:col-span-2',
      visual: <WeakTopicSparkline />,
    },
  ];

  return (
    <div className="space-y-10 pb-2 sm:space-y-16 lg:space-y-24 lg:pb-4">
      <ScrollProgressBar />

      {/* ================= HERO ================= */}
      <section
        ref={heroRef}
        className="relative isolate overflow-hidden rounded-2xl border border-slate-200/70 bg-white/50 px-4 py-6 dark:border-white/10 dark:bg-slate-950/40 sm:rounded-[2rem] sm:px-10 sm:py-14 lg:px-14 lg:py-20"
      >
        <HeroBackground />

        <div className="grid items-center gap-7 sm:gap-10 lg:grid-cols-[1.15fr_0.85fr] lg:gap-14">
          <div>
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.45, ease: EASE }}
              className="flex flex-wrap items-center gap-2"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50/80 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300 sm:px-3 sm:py-1 sm:text-[11px]">
                <Sparkles className="h-3 w-3" /> JEE 2026–27
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white/70 px-2.5 py-0.5 text-[10px] font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400 sm:px-3 sm:py-1 sm:text-[11px]">
                <span className="relative flex h-1.5 w-1.5">
                  {apiHealthy && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />}
                  <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${apiHealthy ? 'bg-emerald-500' : apiHealthy === false ? 'bg-amber-500' : 'bg-slate-400'}`} />
                </span>
                {apiHealthy ? 'All systems operational' : apiHealthy === false ? 'Limited availability' : 'Connecting…'}
              </span>
            </motion.div>

            <div className="mt-4 sm:mt-6"><Headline /></div>

            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.45, ease: EASE }}
              className="mt-3 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-5 sm:text-base lg:text-lg"
            >
              Batch lectures, secure study notes, and an exam-grade CBT engine that tells you exactly
              where you’re losing marks — all in one calm workspace.
            </motion.p>

            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.6, ease: EASE }}
              className="mt-5 grid grid-cols-2 gap-2.5 sm:mt-8 sm:flex sm:flex-wrap sm:items-center sm:gap-3"
            >
              <MagneticWrap className="w-full sm:w-auto">
                <Link
                  href="/courses"
                  className="group relative inline-flex w-full items-center justify-center gap-1.5 overflow-hidden rounded-xl bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg shadow-slate-900/20 dark:bg-white dark:text-slate-900 sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
                >
                  <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
                  Start learning
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 sm:h-4 sm:w-4" />
                </Link>
              </MagneticWrap>
              <MagneticWrap strength={0.14} className="w-full sm:w-auto">
                <Link
                  href="/tests"
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white/70 px-3.5 py-2.5 text-xs font-semibold text-slate-800 backdrop-blur transition hover:border-slate-300 hover:bg-white dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-100 dark:hover:bg-white/[0.08] sm:w-auto sm:gap-2 sm:px-6 sm:py-3.5 sm:text-sm"
                >
                  <Target className="h-3.5 w-3.5 sm:h-4 sm:w-4" /> Free mock
                </Link>
              </MagneticWrap>
            </motion.div>

            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.55, delay: 0.75 }}
              className="mt-5 sm:mt-8"
            >
              <Countdown />
            </motion.div>
          </div>

          <motion.div
            style={{ y: previewParallaxY }}
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.8, delay: 0.25, ease: EASE }}
          >
            <CbtPreview />
          </motion.div>
        </div>

        {programmes.length > 0 && (
          <div className="mt-6 sm:mt-10 lg:mt-14"><ProgrammeMarquee items={programmes} /></div>
        )}
      </section>

      {/* ================= STATS ================= */}
      <Reveal>
        <section className="grid grid-cols-2 divide-x divide-y divide-slate-200/80 rounded-2xl border border-slate-200/80 bg-white/60 backdrop-blur dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.02] md:grid-cols-4 md:divide-y-0">
          {stats.map((s) => (
            <motion.div
              key={s.label}
              whileHover={reduce ? undefined : { y: -2 }}
              transition={{ type: 'spring', stiffness: 300, damping: 22 }}
              className="group px-3 py-4 text-center sm:px-6 sm:py-7"
            >
              <p className="text-2xl font-semibold tracking-tight text-slate-900 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-3xl">
                <CountUp value={s.value} suffix={s.suffix} />
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-slate-500 sm:mt-1 sm:text-xs">
                {s.label}
              </p>
            </motion.div>
          ))}
        </section>
      </Reveal>

      {/* ================= FEATURES (Bento) ================= */}
      <section>
        <Reveal className="mx-auto max-w-2xl text-center">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-600 dark:text-sky-400 sm:text-xs">
            Everything you need
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-3 sm:text-4xl">
            Built for serious aspirants.
          </h2>
          <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 sm:mt-3 sm:text-base">
            No clutter, no noise. Just the tools that actually move your rank.
          </p>
        </Reveal>

        <div className="mt-6 grid grid-cols-2 gap-2.5 sm:mt-10 sm:gap-4 md:grid-cols-3 lg:mt-12">
          {features.map((f, i) => {
            const Icon = f.icon;
            return (
              <Reveal key={f.title} delay={i * 0.06} className={f.span}>
                <GlowCard className="h-full p-4 sm:p-7">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-sky-200/70 bg-gradient-to-b from-sky-50 to-white text-sky-600 shadow-sm transition-transform duration-300 group-hover:scale-105 group-hover:-rotate-3 dark:border-sky-400/20 dark:from-sky-400/10 dark:to-transparent dark:text-sky-300 sm:h-11 sm:w-11">
                    <Icon className="h-4 w-4 sm:h-5 sm:w-5" />
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white sm:mt-5 sm:text-lg">
                    {f.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-2 sm:text-sm">
                    {f.desc}
                  </p>
                  {f.visual}
                </GlowCard>
              </Reveal>
            );
          })}
        </div>
      </section>

      {/* ================= CATALOG ================= */}
      <section className="grid gap-6 sm:gap-8 lg:grid-cols-2 lg:gap-10">
        {/* Courses */}
        <Reveal className="space-y-3 sm:space-y-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 sm:text-xs">Courses</p>
              <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-1 sm:text-2xl">
                Latest batches
              </h2>
            </div>
            <Link href="/courses" className="group inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 sm:text-sm">
              View all <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {loading ? <Skeleton /> : courses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-white/10 sm:p-8 sm:text-sm">
              New batches are launching soon.
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-3">
              {courses.map((c, i) => (
                <Reveal key={c.id} delay={i * 0.05} y={10}>
                  <Link href={`/courses/${c.id}`} className="block">
                    <GlowCard className="p-3.5 sm:p-5">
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
                                <p className="text-[11px] text-slate-400 line-through sm:text-xs">₹{c.products.mrp_inr}</p>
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
        <Reveal delay={0.06} className="space-y-3 sm:space-y-5">
          <div className="flex items-end justify-between">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 sm:text-xs">Study notes</p>
              <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-slate-900 dark:text-white sm:mt-1 sm:text-2xl">
                Featured notes
              </h2>
            </div>
            <Link href="/notes" className="group inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 sm:text-sm">
              View all <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
          {loading ? <Skeleton /> : notes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500 dark:border-white/10 sm:p-8 sm:text-sm">
              Fresh notes are being prepared.
            </div>
          ) : (
            <div className="space-y-2 sm:space-y-3">
              {notes.map((n, i) => (
                <Reveal key={n.id} delay={i * 0.05} y={10}>
                  <Link href="/notes" className="block">
                    <GlowCard className="p-3.5 sm:p-5">
                      <div className="flex items-start justify-between gap-3 sm:gap-4">
                        <div className="flex min-w-0 gap-2.5 sm:gap-3">
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-600 transition-transform duration-300 group-hover:scale-105 dark:bg-sky-400/10 dark:text-sky-300 sm:h-9 sm:w-9">
                            <BookOpen className="h-4 w-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900 transition-colors group-hover:text-sky-600 dark:text-white dark:group-hover:text-sky-400 sm:text-base">
                              {n.title}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 sm:mt-1 sm:text-xs">
                              {n.page_count} pages
                              <span className="h-1 w-1 rounded-full bg-slate-300" />
                              <ShieldCheck className="h-3 w-3" />
                              {n.access_mode === 'VIEW_ONLY' ? 'View-only' : 'Secure PDF'}
                            </p>
                          </div>
                        </div>
                        <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:py-1 sm:text-xs ${n.is_free ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-400/10 dark:text-emerald-300' : 'bg-slate-100 text-slate-800 dark:bg-white/10 dark:text-white'}`}>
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
