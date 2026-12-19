'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Cpu,
  FileLock2,
  GraduationCap,
  Lock,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { BlurText, FadeInView } from '@/components/motion/MotionPrimitives';

interface Programme {
  id: string;
  name: string;
  class_level: string;
}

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
  products?: { price_inr: number } | null;
}

export default function HomePage() {
  const [apiHealthy, setApiHealthy] = useState<boolean | null>(null);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [notes, setNotes] = useState<NoteItem[]>([]);

  useEffect(() => {
    Promise.allSettled([
      cachedApiRequest<{ status: string }>('/health', { ttlMs: 30_000, persist: false }),
      cachedApiRequest<Programme[]>('/academics/programmes', { ttlMs: 15 * 60_000 }),
      cachedApiRequest<CourseItem[]>('/courses?limit=3', { ttlMs: 2 * 60_000 }),
      cachedApiRequest<NoteItem[]>('/notes?limit=3', { ttlMs: 2 * 60_000 }),
    ]).then(([healthRes, progRes, courseRes, noteRes]) => {
      setApiHealthy(healthRes.status === 'fulfilled' && healthRes.value.data.status === 'ok');
      if (progRes.status === 'fulfilled') setProgrammes(progRes.value.data.slice(0, 6));
      if (courseRes.status === 'fulfilled') setCourses(courseRes.value.data.slice(0, 3));
      if (noteRes.status === 'fulfilled') setNotes(noteRes.value.data.slice(0, 3));
    });
  }, []);

  return (
    <div className="space-y-14">
      {/* Executive Asymmetric Split Hero */}
      <FadeInView y={10}>
        <section className="relative overflow-hidden rounded-3xl border border-slate-200/85 bg-white/80 p-7 shadow-[0_8px_30px_rgb(15,23,42,0.04)] backdrop-blur-2xl dark:border-slate-800/85 dark:bg-slate-950/75 sm:p-10 lg:p-12">
          <div className="grid items-center gap-10 lg:grid-cols-[1.22fr_0.88fr]">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-baby-200 bg-baby-50/90 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-baby-700 dark:border-baby-700/50 dark:bg-baby-700/20 dark:text-baby-300">
                  <Sparkles className="h-3 w-3" />
                  JEE Main &amp; Advanced 2026–27
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                    apiHealthy
                      ? 'border-emerald-200 bg-emerald-50/90 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300'
                      : apiHealthy === false
                        ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      apiHealthy ? 'animate-pulse bg-emerald-500' : apiHealthy === false ? 'bg-amber-500' : 'bg-slate-400'
                    }`}
                  />
                  {apiHealthy ? 'Core Engine Live' : apiHealthy === false ? 'API Offline' : 'Connecting...'}
                </span>
              </div>

              <h1 className="mt-5 text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-5xl sm:leading-[1.08]">
                <BlurText text="Master JEE with" />{' '}
                <span className="bg-gradient-to-r from-baby-500 via-sky-500 to-baby-700 bg-clip-text text-transparent dark:from-baby-300 dark:via-sky-300 dark:to-baby-500">
                  zero-noise precision.
                </span>
              </h1>

              <p className="mt-4 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
                Structured batch lectures, AES-256 encrypted study notes in private Supabase Storage, and an
                NTA-calibrated CBT examination engine with real-time weak-topic diagnostics.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <Link
                  href="/courses"
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:scale-[1.01] hover:opacity-95 active:scale-[0.99]"
                >
                  Explore Courses <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/notes"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-5 py-3 text-sm font-semibold text-slate-800 transition hover:border-baby-300 hover:bg-baby-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  Study Notes
                </Link>
                <Link
                  href="/tests"
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white/90 px-5 py-3 text-sm font-semibold text-slate-800 transition hover:border-baby-300 hover:bg-baby-50/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  CBT Test Series
                </Link>
              </div>

              {programmes.length > 0 && (
                <div className="mt-7 flex flex-wrap gap-2">
                  {programmes.map((p) => (
                    <span
                      key={p.id}
                      className="rounded-lg border border-slate-200/90 bg-slate-50/90 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                    >
                      {p.name} ({p.class_level})
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Right Telemetry / Architecture Panel */}
            <SpotlightCard
              spotlightColor="rgba(56, 189, 248, 0.18)"
              className="border-slate-800 bg-slate-950/95 p-5 text-slate-100 shadow-2xl dark:bg-slate-950/95"
            >
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-baby-400">
                  <Cpu className="h-4 w-4" />
                  Platform Telemetry
                </span>
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  VERIFIED
                </span>
              </div>

              <div className="mt-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-900/80 px-3.5 py-2.5">
                  <span className="flex items-center gap-2 text-slate-300">
                    <Lock className="h-3.5 w-3.5 text-baby-400" />
                    Supabase Private Buckets
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400">3 Isolated</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-900/80 px-3.5 py-2.5">
                  <span className="flex items-center gap-2 text-slate-300">
                    <FileLock2 className="h-3.5 w-3.5 text-baby-400" />
                    PDF DRM Processor
                  </span>
                  <span className="font-mono text-[11px] text-baby-300">AES-256 + Stamp</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-900/80 px-3.5 py-2.5">
                  <span className="flex items-center gap-2 text-slate-300">
                    <ShieldCheck className="h-3.5 w-3.5 text-baby-400" />
                    Access Enforcement
                  </span>
                  <span className="font-mono text-[11px] text-baby-300">Single-Device + RLS</span>
                </div>
                <div className="flex items-center justify-between rounded-xl border border-slate-800/90 bg-slate-900/80 px-3.5 py-2.5">
                  <span className="flex items-center gap-2 text-slate-300">
                    <Zap className="h-3.5 w-3.5 text-baby-400" />
                    Edge SWR &amp; ETag Cache
                  </span>
                  <span className="font-mono text-[11px] text-emerald-400">Low-Load Active</span>
                </div>
              </div>
            </SpotlightCard>
          </div>
        </section>
      </FadeInView>

      {/* Precision Bento Pillars */}
      <section className="grid gap-4 md:grid-cols-3">
        {[
          {
            icon: GraduationCap,
            title: 'Structured Video Courses',
            desc: 'Chapter-wise modules, lesson progress tracking, and batch-aligned access control.',
          },
          {
            icon: FileLock2,
            title: 'Protected Supabase PDFs',
            desc: 'Private buckets, single-device binding, dynamic watermarking, and AES-256 encryption.',
          },
          {
            icon: Trophy,
            title: 'Server-Timed CBT Tests',
            desc: 'Single/Multiple MCQ + Numerical evaluation with instant rank, accuracy, and weak-topic insights.',
          },
        ].map((item, idx) => {
          const Icon = item.icon;
          return (
            <FadeInView key={item.title} delay={idx * 0.06}>
              <SpotlightCard className="h-full p-6">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-baby-50 text-baby-600 dark:bg-baby-700/20 dark:text-baby-300">
                  <Icon className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-base font-semibold">{item.title}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-400">{item.desc}</p>
              </SpotlightCard>
            </FadeInView>
          );
        })}
      </section>

      {/* Live Catalog Preview */}
      <section className="grid gap-8 lg:grid-cols-2">
        <FadeInView delay={0.05} className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Latest Courses</h2>
            <Link href="/courses" className="text-xs font-semibold text-baby-600 hover:underline dark:text-baby-400">
              View all &rarr;
            </Link>
          </div>
          {courses.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
              No published courses yet. Run `seed.sql` or publish from Admin Console.
            </div>
          ) : (
            <div className="space-y-3">
              {courses.map((c) => (
                <Link key={c.id} href={`/courses/${c.id}`} className="block">
                  <SpotlightCard className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white">{c.title}</span>
                      <span className="rounded-full bg-baby-100 px-2.5 py-0.5 text-xs font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                        {c.is_free ? 'Free' : `₹${c.products?.price_inr ?? 0}`}
                      </span>
                    </div>
                    {c.subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{c.subtitle}</p>}
                  </SpotlightCard>
                </Link>
              ))}
            </div>
          )}
        </FadeInView>

        <FadeInView delay={0.1} className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Featured Study Notes</h2>
            <Link href="/notes" className="text-xs font-semibold text-baby-600 hover:underline dark:text-baby-400">
              View all &rarr;
            </Link>
          </div>
          {notes.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
              No published notes yet. Upload master PDFs from the Admin Console.
            </div>
          ) : (
            <div className="space-y-3">
              {notes.map((n) => (
                <Link key={n.id} href="/notes" className="block">
                  <SpotlightCard className="p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white">
                        <BookOpen className="h-4 w-4 text-baby-500" />
                        {n.title}
                      </span>
                      <span className="rounded-full bg-baby-100 px-2.5 py-0.5 text-xs font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                        {n.is_free ? 'Free' : `₹${n.products?.price_inr ?? 0}`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {n.page_count} pages •{' '}
                      {n.access_mode === 'VIEW_ONLY' ? 'Browser View-Only' : 'Watermarked AES-256 PDF'}
                    </p>
                  </SpotlightCard>
                </Link>
              ))}
            </div>
          )}
        </FadeInView>
      </section>
    </div>
  );
}
