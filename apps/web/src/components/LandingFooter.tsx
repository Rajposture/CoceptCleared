'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useScroll,
  useTransform,
} from 'framer-motion';
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  Download,
  FileLock2,
  GraduationCap,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Target,
} from 'lucide-react';
import { BrandLogo } from '@/components/BrandLogo';
import { buildWhatsAppMaterialUrl } from '@/lib/whatsapp';
import { isCapacitorNativeApp } from '@/lib/api';

const EASE = [0.22, 1, 0.36, 1] as const;
const APK_DOWNLOAD_URL =
  process.env.NEXT_PUBLIC_APK_DOWNLOAD_URL || '/downloads/ConceptCleared.apk';

interface LandingFooterProps {
  apiHealthy: boolean | null;
}

const PLATFORM_LINKS = [
  { label: 'Structured Courses', href: '/courses' },
  { label: 'Protected Notes', href: '/notes' },
  { label: 'CBT Mock Arena', href: '/tests' },
  { label: 'Student Dashboard', href: '/dashboard' },
];

const EXAM_LINKS = [
  { label: 'MHT-CET PCM', href: '/courses' },
  { label: 'MHT-CET PCB', href: '/courses' },
  { label: 'HSC + CET PDFs', href: '/notes' },
  { label: 'CET Cell Mocks', href: '/tests' },
];

const ACCOUNT_LINKS = [
  { label: 'Sign in', href: '/login' },
  { label: 'Create account', href: '/register' },
  { label: 'Reset password', href: '/forgot-password' },
];

const TRUST_PILLS = [
  { icon: FileLock2, label: 'AES-256 PDFs' },
  { icon: Target, label: 'CET Cell CBT' },
  { icon: ShieldCheck, label: 'Private Vault' },
];

function FooterLink({ href, label }: { href: string; label: string }) {
  return (
    <li>
      <Link
        href={href}
        className="group inline-flex items-center gap-1.5 text-xs text-slate-600 transition-colors hover:text-slate-950 dark:text-slate-400 dark:hover:text-white sm:text-sm"
      >
        <span className="h-1 w-1 rounded-full bg-slate-300 transition-all duration-300 group-hover:w-2.5 group-hover:bg-sky-500 dark:bg-slate-700 dark:group-hover:bg-sky-400" />
        <span>{label}</span>
        <ArrowUpRight className="h-3 w-3 -translate-x-1 text-sky-500 opacity-0 transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 sm:h-3.5 sm:w-3.5" />
      </Link>
    </li>
  );
}

export function LandingFooter({ apiHealthy }: LandingFooterProps) {
  const reduce = useReducedMotion();
  const footerRef = useRef<HTMLElement>(null);
  const [isNativeApp, setIsNativeApp] = useState(false);

  useEffect(() => {
    setIsNativeApp(isCapacitorNativeApp());
  }, []);

  const mx = useMotionValue(-400);
  const my = useMotionValue(-400);
  const spotlight = useMotionTemplate`radial-gradient(480px circle at ${mx}px ${my}px, rgba(14,165,233,0.11), transparent 65%)`;

  const { scrollYProgress } = useScroll({
    target: footerRef,
    offset: ['start end', 'end end'],
  });
  const watermarkY = useTransform(scrollYProgress, [0, 1], reduce ? [0, 0] : [20, 0]);
  const watermarkOpacity = useTransform(scrollYProgress, [0, 0.85, 1], [0.02, 0.06, 0.09]);

  const studyDeskUrl = buildWhatsAppMaterialUrl({
    materialName: 'Custom MHT-CET Study Material / Chapter PDF',
    subject: 'Physics / Chemistry / Maths / Biology',
    examLevel: 'MHT-CET (PCM & PCB)',
  });

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <footer
      ref={footerRef}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        mx.set(e.clientX - r.left);
        my.set(e.clientY - r.top);
      }}
      onMouseLeave={() => {
        mx.set(-400);
        my.set(-400);
      }}
      className="relative isolate overflow-hidden rounded-3xl border border-slate-200/80 bg-white/80 backdrop-blur-2xl dark:border-white/10 dark:bg-slate-950/75 sm:rounded-[2rem]"
    >
      {/* Cursor-reactive ambient spotlight */}
      <motion.div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10"
        style={{ background: spotlight }}
      />

      {/* Animated top border shimmer beam */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
        <motion.div
          className="h-full w-1/3 bg-gradient-to-r from-transparent via-sky-500 to-transparent"
          animate={reduce ? undefined : { x: ['-100%', '400%'] }}
          transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut', repeatDelay: 1.5 }}
        />
      </div>

      {/* Subtle ambient corner glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -right-24 -top-24 -z-10 h-60 w-60 rounded-full bg-sky-400/10 blur-[80px] dark:bg-sky-500/15 sm:h-72 sm:w-72"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -bottom-24 -left-24 -z-10 h-60 w-60 rounded-full bg-indigo-400/10 blur-[80px] dark:bg-indigo-500/15 sm:h-72 sm:w-72"
      />

      {/* Main grid — clean and airy on mobile, 4-column on desktop */}
      <div className="px-5 pb-6 pt-8 sm:px-10 sm:pb-8 sm:pt-12 lg:px-14 lg:pt-14">
        <div className="grid gap-7 sm:gap-10 lg:grid-cols-[1.45fr_1fr_1fr_1.1fr]">
          {/* Col 1: Brand + Telemetry + Trust */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.55, ease: EASE }}
            className="space-y-3.5 sm:space-y-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link href="/" className="group inline-flex items-center gap-2.5 sm:gap-3">
                <motion.div
                  whileHover={reduce ? undefined : { rotate: -6, scale: 1.05 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 18 }}
                >
                  <BrandLogo size={34} />
                </motion.div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white sm:text-base">
                      ConceptCleared
                    </span>
                    <span className="rounded-md border border-sky-200/80 bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-sky-700 dark:border-sky-400/20 dark:bg-sky-400/10 dark:text-sky-300 sm:text-[10px]">
                      MHT-CET
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">
                    MHT-CET Learning &amp; CBT Engine
                  </p>
                </div>
              </Link>

              {/* Compact inline status pill on mobile */}
              <div className="inline-flex items-center gap-2 rounded-full border border-slate-200/80 bg-slate-50/80 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 lg:hidden">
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
                <span>{apiHealthy ? 'Online' : apiHealthy === false ? 'Reconnecting' : 'Checking'}</span>
              </div>
            </div>

            <p className="max-w-sm text-xs leading-relaxed text-slate-600 dark:text-slate-400 sm:text-sm">
              HSC-aligned MHT-CET batches, per-student watermarked PDFs, and real CET Cell CBT diagnostics.
            </p>

            {/* Desktop status pill */}
            <div className="hidden items-center gap-2.5 rounded-full border border-slate-200/80 bg-slate-50/80 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300 lg:inline-flex">
              <span className="relative flex h-2 w-2">
                {apiHealthy && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    apiHealthy ? 'bg-emerald-500' : apiHealthy === false ? 'bg-amber-500' : 'bg-slate-400'
                  }`}
                />
              </span>
              <span>
                {apiHealthy
                  ? 'Platform & CBT Engine Operational'
                  : apiHealthy === false
                    ? 'Connecting to API'
                    : 'Checking system status…'}
              </span>
            </div>

            {/* Trust badges */}
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {TRUST_PILLS.map((pill) => {
                const Icon = pill.icon;
                return (
                  <span
                    key={pill.label}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200/70 bg-white/80 px-2.5 py-1 text-[10px] font-medium text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400 sm:gap-1.5 sm:text-[11px]"
                  >
                    <Icon className="h-3 w-3 text-sky-500" />
                    {pill.label}
                  </span>
                );
              })}
            </div>

            {/* Android APK Download Pill (hidden when already inside the installed Android APK) */}
            {!isNativeApp && (
              <div className="pt-0.5">
                <a
                  href={APK_DOWNLOAD_URL}
                  download="ConceptCleared.apk"
                  target={APK_DOWNLOAD_URL.startsWith('http') ? '_blank' : undefined}
                  rel={APK_DOWNLOAD_URL.startsWith('http') ? 'noopener noreferrer' : undefined}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 dark:border-white/15 dark:bg-white dark:text-slate-900 dark:hover:bg-slate-100"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Download Android App</span>
                  <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300 dark:bg-emerald-600/15 dark:text-emerald-700">
                    <Download className="h-2.5 w-2.5" /> APK
                  </span>
                </a>
              </div>
            )}
          </motion.div>

          {/* Cols 2 & 3 side-by-side on mobile */}
          <div className="grid grid-cols-2 gap-6 lg:contents">
            <motion.div
              initial={reduce ? false : { opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.55, delay: 0.06, ease: EASE }}
            >
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-900 dark:text-white sm:text-xs">
                <GraduationCap className="h-3.5 w-3.5 text-sky-500" />
                Platform
              </h3>
              <ul className="mt-3 space-y-2.5 sm:mt-4 sm:space-y-3">
                {PLATFORM_LINKS.map((item) => (
                  <FooterLink key={item.label} {...item} />
                ))}
              </ul>
            </motion.div>

            <motion.div
              initial={reduce ? false : { opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-40px' }}
              transition={{ duration: 0.55, delay: 0.12, ease: EASE }}
            >
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-900 dark:text-white sm:text-xs">
                <BookOpen className="h-3.5 w-3.5 text-sky-500" />
                MHT-CET Tracks
              </h3>
              <ul className="mt-3 space-y-2.5 sm:mt-4 sm:space-y-3">
                {EXAM_LINKS.map((item) => (
                  <FooterLink key={item.label} {...item} />
                ))}
              </ul>
            </motion.div>
          </div>

          {/* Col 4: Account & Study Material Desk */}
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-40px' }}
            transition={{ duration: 0.55, delay: 0.16, ease: EASE }}
            className="space-y-4 sm:space-y-5"
          >
            <div>
              <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.15em] text-slate-900 dark:text-white sm:text-xs">
                <Sparkles className="h-3.5 w-3.5 text-sky-500" />
                Account
              </h3>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 sm:mt-4 sm:block sm:space-y-3">
                {ACCOUNT_LINKS.map((item) => (
                  <FooterLink key={item.label} {...item} />
                ))}
              </ul>
            </div>

            {/* Study Material Desk CTA (strictly no personal number shown) */}
            <div className="flex flex-col justify-between gap-2.5 rounded-2xl border border-emerald-200/70 bg-emerald-50/50 p-3.5 dark:border-emerald-500/20 dark:bg-emerald-500/[0.06] sm:p-4">
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  Need a specific CET chapter PDF?
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400 sm:mt-1 sm:text-xs">
                  Request formula sheets, CET PYQs, or DPPs from our academic desk.
                </p>
              </div>
              <motion.a
                href={studyDeskUrl}
                target="_blank"
                rel="noopener noreferrer"
                whileHover={reduce ? undefined : { scale: 1.02 }}
                whileTap={reduce ? undefined : { scale: 0.98 }}
                className="group inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white shadow-sm shadow-emerald-600/20 transition-colors hover:bg-emerald-500"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>Request via Study Desk</span>
                <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </motion.a>
            </div>
          </motion.div>
        </div>

        {/* Bottom bar */}
        <div className="mt-7 flex items-center justify-between gap-3 border-t border-slate-200/80 pt-5 text-[11px] text-slate-500 dark:border-white/10 dark:text-slate-400 sm:mt-10 sm:pt-6 sm:text-xs">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <span>© {new Date().getFullYear()} ConceptCleared</span>
            <span className="hidden h-1 w-1 rounded-full bg-slate-300 dark:bg-slate-700 sm:inline-block" />
            <span className="hidden sm:inline">Engineered for MHT-CET Aspirants</span>
          </div>

          <div className="flex items-center gap-4">
            <span className="hidden text-[11px] text-slate-400 dark:text-slate-500 md:inline">
              Device-bound sessions · Per-student watermarking
            </span>
            <motion.button
              type="button"
              onClick={scrollToTop}
              whileHover={reduce ? undefined : { y: -2 }}
              whileTap={reduce ? undefined : { scale: 0.96 }}
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-200/80 bg-white/80 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm transition-colors hover:border-sky-300 hover:text-sky-600 dark:border-white/10 dark:bg-white/[0.05] dark:text-slate-300 dark:hover:border-sky-400/40 dark:hover:text-sky-300 sm:gap-1.5 sm:text-xs"
            >
              <span>Top</span>
              <ArrowUp className="h-3 w-3 sm:h-3.5 sm:w-3.5" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* Architectural scroll-linked watermark band */}
      <div
        aria-hidden
        className="pointer-events-none select-none overflow-hidden px-3 pb-2 pt-0.5 text-center sm:px-4"
      >
        <motion.p
          style={{ y: watermarkY, opacity: watermarkOpacity }}
          className="text-[clamp(1.85rem,9.2vw,7.25rem)] font-bold leading-none tracking-[-0.05em] text-slate-900 dark:text-white"
        >
          CONCEPTCLEARED
        </motion.p>
      </div>
    </footer>
  );
}
