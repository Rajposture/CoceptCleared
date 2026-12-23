'use client';

import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  Compass,
  CreditCard,
  FileText,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  MessageSquare,
  Pencil,
  Sparkles,
  X,
} from 'lucide-react';

export type GuideAdminTab =
  | 'overview'
  | 'courses'
  | 'tests'
  | 'notes'
  | 'payments'
  | 'chat'
  | 'students'
  | 'security';

export interface GuideStep {
  id: string;
  targetTab: GuideAdminTab;
  badge: string;
  title: string;
  subtitle: string;
  bullets: string[];
  tip: string;
  ctaLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
}

export const ADMIN_GUIDE_STEPS: GuideStep[] = [
  {
    id: 'welcome',
    targetTab: 'overview',
    badge: 'Start Here',
    title: 'Welcome to Your Easy Admin Control Center',
    subtitle: 'Everything is organized into simple tasks — no technical setup needed.',
    bullets: [
      'Overview shows live revenue, active students, exam countdown, and storage health.',
      'Use the left menu (or bottom bar on mobile) to jump between Courses, Master PDFs, Payments, and Chat.',
      'Tap "Admin Guide" anytime at the top if you ever want a quick refresher.',
    ],
    tip: 'Set your official MHT-CET Exam Date under Overview so every student sees the live countdown.',
    ctaLabel: 'Explore Overview',
    icon: Compass,
    accentClass: 'from-sky-500 to-blue-600',
  },
  {
    id: 'courses',
    targetTab: 'courses',
    badge: 'Step-by-Step Course Upload',
    title: 'How to Publish a Course With Exclusive PDFs',
    subtitle: 'PDFs uploaded inside a Course stay 100% inside that Course (never mixed into Study PDFs).',
    bullets: [
      'Step 1 — Enter Course Name, Price (or Free), Cover Image, and optionally drop Course PDFs right away.',
      'Step 2 — Add more Course PDFs anytime, edit them, or replace them with v2.',
      'Step 3 — Optionally add Video Lectures inside modules. Enrolled students see everything under Course Content.',
    ],
    tip: 'Every Course card shows exact "X PDFs • Y Videos" badges. Tap "+ PDFs" on any course to add files anytime.',
    ctaLabel: 'Open Course Studio',
    icon: GraduationCap,
    accentClass: 'from-indigo-500 to-sky-600',
  },
  {
    id: 'notes',
    targetTab: 'notes',
    badge: 'Master PDFs Library',
    title: 'Fully Segregated Master PDFs vs. Course PDFs',
    subtitle: 'Master PDFs showcase ONLY in Student Store → Study PDFs; Course PDFs stay ONLY inside Courses.',
    bullets: [
      'Publish here whenever you want to sell or offer standalone PDFs in the Study PDFs section.',
      'Leave "Placement" as Standalone PDF to show directly outside folders, or pick a Chapter Folder.',
      'PDFs attached inside Courses will never clutter your standalone Study PDFs section.',
    ],
    tip: 'Every student copy is automatically marked with ConceptCleared branding and a non-personal purchase reference.',
    ctaLabel: 'Go to Master PDFs',
    icon: FileText,
    accentClass: 'from-rose-500 to-pink-600',
  },
  {
    id: 'edit',
    targetTab: 'courses',
    badge: 'Edit Anytime',
    title: 'Change Name, Price, Cover, or Replace PDF Anytime',
    subtitle: 'Made a typo or want to update notes after publishing? Zero need to delete and re-upload.',
    bullets: [
      'Tap the "Edit" button on any Course to rename, change price/Free, switch Draft/Published, or edit videos.',
      'Tap "Edit" on any Master PDF to change title, folder, price, cover, or upload a newer PDF file (v2).',
      'Students who already unlocked a PDF automatically receive the updated version with their watermark.',
    ],
    tip: 'Use "Draft" status if you want to temporarily hide a Course or PDF from students while preparing it.',
    ctaLabel: 'Manage Published Items',
    icon: Pencil,
    accentClass: 'from-amber-500 to-orange-600',
  },
  {
    id: 'payments',
    targetTab: 'payments',
    badge: 'Automatic Payments',
    title: 'ConceptCleared Pay — 100% Independent UPI',
    subtitle: 'Your own direct UPI ID + instant full-price unlock — zero external gateways and zero discounts.',
    bullets: [
      'Zero external payment gateways, zero student UTR entry, zero UPI ID entry, and zero admin approvals.',
      'Save your own Merchant UPI ID and paste the 1-click Free Gmail Script (or Android Bridge) inside Payments.',
      'Every completed order unlocks Courses & Master PDFs automatically and logs straight into your ledger.',
    ],
    tip: 'Search completed payments anytime by student email, reference, or course name.',
    ctaLabel: 'Open UPI Ledger',
    icon: CreditCard,
    accentClass: 'from-emerald-500 to-teal-600',
  },
  {
    id: 'chat',
    targetTab: 'chat',
    badge: 'Direct Mentorship',
    title: 'Live Student Chat & Doubts Inbox',
    subtitle: 'Answer doubts and payment questions directly inside the app — with image/screenshot support.',
    bullets: [
      'Red unread badges alert you whenever a student sends a new message or question screenshot.',
      'Send text replies or tap the image icon to send handwritten solutions directly to any student.',
      'Check "Students & Devices" anytime to reset a student’s device lock if they change phones.',
    ],
    tip: 'You can reopen this guide anytime by tapping "Admin Guide" in the top bar.',
    ctaLabel: 'Open Student Chat',
    icon: MessageSquare,
    accentClass: 'from-violet-500 to-purple-600',
  },
];

const TOUR_STORAGE_KEY = 'cc_admin_guide_seen_v1';

export function hasSeenAdminGuide(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markAdminGuideSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
  } catch {
    // Ignore private browsing storage restrictions
  }
}

export function AdminGuidedTour({
  open,
  initialStepIndex = 0,
  onClose,
  onNavigateTab,
}: {
  open: boolean;
  initialStepIndex?: number;
  onClose: () => void;
  onNavigateTab: (tab: GuideAdminTab) => void;
}) {
  const [stepIndex, setStepIndex] = useState(initialStepIndex);

  useEffect(() => {
    if (open) {
      setStepIndex(Math.max(0, Math.min(ADMIN_GUIDE_STEPS.length - 1, initialStepIndex)));
    }
  }, [open, initialStepIndex]);

  if (!open) return null;

  const step = ADMIN_GUIDE_STEPS[stepIndex] ?? ADMIN_GUIDE_STEPS[0];
  const Icon = step.icon;
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === ADMIN_GUIDE_STEPS.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / ADMIN_GUIDE_STEPS.length) * 100);

  const handleFinish = (navigateTarget?: GuideAdminTab) => {
    markAdminGuideSeen();
    if (navigateTarget) {
      onNavigateTab(navigateTarget);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Quick Start Guide"
    >
      <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* RailOne-style Visual Gradient Header */}
        <div className={`relative bg-gradient-to-br ${step.accentClass} p-5 text-white`}>
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold tracking-wide backdrop-blur-xs">
              <Sparkles className="h-3 w-3" />
              {step.badge} • {stepIndex + 1} of {ADMIN_GUIDE_STEPS.length}
            </span>
            <button
              type="button"
              onClick={() => handleFinish()}
              aria-label="Close guide"
              className="rounded-full bg-white/15 p-1.5 text-white transition hover:bg-white/25"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4 flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30 backdrop-blur-xs">
              <Icon className="h-6 w-6 text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold leading-snug tracking-tight">{step.title}</h2>
              <p className="mt-1 text-xs leading-relaxed text-white/90">{step.subtitle}</p>
            </div>
          </div>

          {/* Smooth Step Progress Bar */}
          <div className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-white/25">
            <div
              className="h-full rounded-full bg-white transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Step Checklist Body */}
        <div className="space-y-4 p-5">
          <ul className="space-y-2.5">
            {step.bullets.map((line, i) => (
              <li key={i} className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-700 dark:text-slate-200 sm:text-[13px]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          {/* RailOne-style Smart Tip Pill */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200/80 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800/50 dark:bg-amber-950/35 dark:text-amber-200">
            <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
            <span>
              <strong>Quick Tip:</strong> {step.tip}
            </span>
          </div>

          {/* Step Dots */}
          <div className="flex items-center justify-center gap-1.5 pt-1">
            {ADMIN_GUIDE_STEPS.map((s, idx) => (
              <button
                key={s.id}
                type="button"
                aria-label={`Jump to step ${idx + 1}: ${s.title}`}
                onClick={() => setStepIndex(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === stepIndex
                    ? 'w-6 bg-slate-900 dark:bg-baby-400'
                    : 'w-2 bg-slate-300 hover:bg-slate-400 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>

          {/* Bottom Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              {!isFirst ? (
                <button
                  type="button"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => handleFinish()}
                  className="rounded-xl px-3 py-2 text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  Skip Tour
                </button>
              )}
              <button
                type="button"
                onClick={() => handleFinish(step.targetTab)}
                className="inline-flex items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 dark:border-sky-800/60 dark:bg-sky-950/50 dark:text-sky-300"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {step.ctaLabel}
              </button>
            </div>

            {isLast ? (
              <button
                type="button"
                onClick={() => handleFinish()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-slate-800 dark:bg-baby-500 dark:hover:bg-baby-600"
              >
                Got It — Start Working
                <CheckCircle2 className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStepIndex((i) => Math.min(ADMIN_GUIDE_STEPS.length - 1, i + 1))}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-slate-800 dark:bg-baby-500 dark:hover:bg-baby-600"
              >
                Next
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact RailOne-style contextual suggestion strip shown at the top of each Admin workspace section.
 * Guides Admin in plain English without cluttering the screen.
 */
export function AdminContextHint({
  title,
  message,
  onOpenGuide,
}: {
  title: string;
  message: string;
  onOpenGuide: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-sky-200/80 bg-gradient-to-r from-sky-50/90 via-white to-indigo-50/70 px-3.5 py-2.5 text-xs shadow-2xs dark:border-sky-900/50 dark:from-sky-950/40 dark:via-slate-900 dark:to-indigo-950/30">
      <div className="flex min-w-0 items-start gap-2.5 sm:items-center">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300">
          <Lightbulb className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <span className="font-bold text-slate-900 dark:text-white">{title}: </span>
          <span className="text-slate-600 dark:text-slate-300">{message}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onOpenGuide}
        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 transition hover:bg-sky-50 dark:border-sky-800 dark:bg-slate-900 dark:text-sky-300"
      >
        <HelpCircle className="h-3.5 w-3.5" />
        Step-by-Step Guide
      </button>
    </div>
  );
}
