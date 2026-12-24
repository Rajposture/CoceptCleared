'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Flame,
  GraduationCap,
  Megaphone,
  MessageSquare,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { cachedApiRequest } from '@/lib/api';

interface ApiStory {
  id: string;
  title: string;
  body: string;
  is_pinned: boolean;
  publish_at: string;
}

interface StoryItem {
  id: string;
  label: string;
  title: string;
  body: string;
  ctaLabel: string;
  ctaHref: string;
  isPinned: boolean;
  gradient: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SEEN_KEY = 'cc_seen_stories_v1';

const FALLBACK_STORIES: StoryItem[] = [
  {
    id: 'builtin-cet-2027',
    label: 'CET 2027',
    title: 'MHT-CET 2027 Prep Roadmap',
    body: 'Focus on high-weightage chapters first: Rotational Dynamics, Electrostatics, Chemical Thermodynamics, Integration & Vectors. Solve 1 timed CBT mock every week!',
    ctaLabel: 'Open CBT Tests',
    ctaHref: '/store?tab=tests',
    isPinned: true,
    gradient: 'from-baby-600 via-blue-600 to-indigo-700',
    icon: Flame,
  },
  {
    id: 'builtin-batches',
    label: 'Batches',
    title: 'Structured PCM & PCB Batches',
    body: 'All courses include organized video lectures, subject-wise PDF folders, and instant UPI unlock — no waiting for manual approvals.',
    ctaLabel: 'Browse Courses',
    ctaHref: '/store?tab=courses',
    isPinned: false,
    gradient: 'from-sky-500 via-blue-500 to-cyan-600',
    icon: GraduationCap,
  },
  {
    id: 'builtin-pdfs',
    label: 'PDF Vault',
    title: 'Protected Chapter Notes & Formula Sheets',
    body: 'Download or read watermarked study PDFs and chapter formula books directly inside the ConceptCleared Store.',
    ctaLabel: 'Explore PDFs',
    ctaHref: '/store?tab=notes',
    isPinned: false,
    gradient: 'from-indigo-600 via-blue-600 to-sky-600',
    icon: BookOpen,
  },
  {
    id: 'builtin-mocks',
    label: 'Mocks',
    title: 'Full Solutions & Mistake Notebook',
    body: 'After every CBT mock test, review every explanation, check subject accuracy, and re-attempt wrong questions from your Mistake Notebook.',
    ctaLabel: 'View Mistakes',
    ctaHref: '/dashboard?tab=mistakes',
    isPinned: false,
    gradient: 'from-teal-600 via-cyan-600 to-baby-600',
    icon: Trophy,
  },
  {
    id: 'builtin-doubts',
    label: 'Doubts',
    title: 'Ask Mentors Directly in App',
    body: 'Stuck on a question? Send a photo or screenshot inside Chats and get real-time help from ConceptCleared Mentors.',
    ctaLabel: 'Open Mentor Chat',
    ctaHref: '/chat',
    isPinned: false,
    gradient: 'from-blue-600 via-baby-600 to-sky-500',
    icon: MessageSquare,
  },
];

const STORY_GRADIENTS = [
  'from-baby-600 via-blue-600 to-indigo-700',
  'from-sky-600 via-baby-500 to-cyan-600',
  'from-indigo-600 via-violet-600 to-blue-700',
  'from-cyan-600 via-teal-600 to-baby-600',
];

function shortLabel(title: string): string {
  const cleaned = title.replace(/[^\w\s-]/g, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'Update';
  return words[0].length <= 10 ? words[0] : `${words[0].slice(0, 9)}…`;
}

function readSeenIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as unknown;
    return Array.isArray(arr) ? new Set(arr.filter((v): v is string => typeof v === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveSeenId(id: string) {
  if (typeof window === 'undefined') return;
  try {
    const next = readSeenIds();
    next.add(id);
    window.localStorage.setItem(SEEN_KEY, JSON.stringify(Array.from(next).slice(-50)));
  } catch {
    // Ignore storage quota errors
  }
}

export function StoryCirclesBar() {
  const [announcements, setAnnouncements] = useState<ApiStory[]>([]);
  const [seenIds, setSeenIds] = useState<Set<string>>(() => new Set());
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    setSeenIds(readSeenIds());
    cachedApiRequest<ApiStory[]>('/notifications/stories', { ttlMs: 120_000 })
      .then((res) => setAnnouncements(res.data ?? []))
      .catch(() => setAnnouncements([]));
  }, []);

  const stories = useMemo<StoryItem[]>(() => {
    const liveStories: StoryItem[] = announcements.slice(0, 5).map((ann, idx) => ({
      id: `ann-${ann.id}`,
      label: shortLabel(ann.title),
      title: ann.title,
      body: ann.body,
      ctaLabel: 'Open Alerts',
      ctaHref: '/dashboard?tab=notifications',
      isPinned: Boolean(ann.is_pinned),
      gradient: STORY_GRADIENTS[idx % STORY_GRADIENTS.length],
      icon: ann.is_pinned ? Megaphone : Bell,
    }));

    if (liveStories.length === 0) return FALLBACK_STORIES;
    return [...liveStories, ...FALLBACK_STORIES.slice(0, Math.max(2, 5 - liveStories.length))];
  }, [announcements]);

  const markSeen = useCallback((id: string) => {
    saveSeenId(id);
    setSeenIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

  const openStory = useCallback(
    (index: number) => {
      setActiveIndex(index);
      setProgress(0);
      const item = stories[index];
      if (item) markSeen(item.id);
    },
    [stories, markSeen]
  );

  const closeStory = useCallback(() => {
    setActiveIndex(null);
    setProgress(0);
  }, []);

  const goNext = useCallback(() => {
    if (activeIndex === null) return;
    const next = activeIndex + 1;
    if (next >= stories.length) {
      setActiveIndex(null);
      setProgress(0);
      return;
    }
    setActiveIndex(next);
    setProgress(0);
    const item = stories[next];
    if (item) markSeen(item.id);
  }, [activeIndex, stories, markSeen]);

  const goPrev = useCallback(() => {
    if (activeIndex === null) return;
    setActiveIndex(Math.max(0, activeIndex - 1));
    setProgress(0);
  }, [activeIndex]);

  // Auto-advance progress bar purely (no nested setState inside updater!)
  useEffect(() => {
    if (activeIndex === null) return;
    const stepMs = 100;
    const durationMs = 5500;
    const timer = window.setInterval(() => {
      setProgress((p) => Math.min(100, p + (stepMs / durationMs) * 100));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeIndex]);

  // Advance to the next story once progress hits 100%
  useEffect(() => {
    if (activeIndex !== null && progress >= 100) {
      goNext();
    }
  }, [activeIndex, progress, goNext]);

  // Escape & Arrow keys inside Story Viewer
  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeStory();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, closeStory, goNext, goPrev]);

  const activeStory = activeIndex !== null ? stories[activeIndex] : null;
  const ActiveIcon = activeStory?.icon ?? Sparkles;

  return (
    <>
      <section aria-label="Study updates and stories" className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
        {stories.map((story, idx) => {
          const Icon = story.icon;
          const isSeen = seenIds.has(story.id);
          return (
            <button
              key={story.id}
              type="button"
              onClick={() => openStory(idx)}
              className="group flex shrink-0 flex-col items-center gap-1.5 text-center transition active:scale-95"
            >
              <span
                className={`relative flex h-16 w-16 items-center justify-center rounded-full p-[2.5px] ${
                  isSeen
                    ? 'bg-slate-200 dark:bg-slate-700'
                    : 'bg-gradient-to-tr from-baby-600 via-sky-400 to-indigo-500 shadow-sm'
                }`}
              >
                <span
                  className={`flex h-full w-full items-center justify-center rounded-full border-2 border-white bg-gradient-to-br ${story.gradient} text-white dark:border-slate-950`}
                >
                  <Icon className="h-6 w-6 transition-transform duration-200 group-hover:scale-110" />
                </span>
                {story.isPinned && (
                  <span className="absolute -bottom-0.5 rounded-full bg-amber-400 px-1.5 py-[1px] text-[8px] font-black uppercase tracking-wider text-slate-950 ring-2 ring-white dark:ring-slate-950">
                    NEW
                  </span>
                )}
              </span>
              <span className="max-w-[68px] truncate text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                {story.label}
              </span>
            </button>
          );
        })}
      </section>

      {activeStory && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeStory.title}
          className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-950/90 p-3 backdrop-blur-sm sm:p-6"
          onClick={closeStory}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`relative flex h-[min(560px,86dvh)] w-full max-w-sm flex-col justify-between overflow-hidden rounded-3xl bg-gradient-to-br ${activeStory.gradient} p-5 text-white shadow-2xl`}
          >
            {/* Top progress bars & header */}
            <div className="space-y-3">
              <div className="flex gap-1">
                {stories.map((s, idx) => (
                  <div key={s.id} className="h-1 flex-1 overflow-hidden rounded-full bg-white/30">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-100"
                      style={{
                        width:
                          idx < activeIndex ? '100%' : idx === activeIndex ? `${progress}%` : '0%',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider backdrop-blur-sm">
                  <ActiveIcon className="h-3.5 w-3.5" />
                  {activeStory.label}
                </span>
                <button
                  type="button"
                  onClick={closeStory}
                  aria-label="Close story"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/25 text-white transition hover:bg-black/40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Tap navigation zones */}
            <button
              type="button"
              onClick={goPrev}
              aria-label="Previous story"
              className="absolute inset-y-20 left-0 w-1/4"
            />
            <button
              type="button"
              onClick={goNext}
              aria-label="Next story"
              className="absolute inset-y-20 right-0 w-1/4"
            />

            {/* Story Body */}
            <div className="relative z-10 space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20 ring-1 ring-white/30 backdrop-blur-sm">
                <ActiveIcon className="h-6 w-6 text-white" />
              </div>
              <h3 className="text-2xl font-extrabold leading-tight tracking-tight">
                {activeStory.title}
              </h3>
              <p className="text-sm leading-relaxed text-white/90">{activeStory.body}</p>
            </div>

            {/* Bottom controls */}
            <div className="relative z-10 flex items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={goPrev}
                  disabled={activeIndex === 0}
                  aria-label="Previous"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white disabled:opacity-35"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={goNext}
                  aria-label="Next"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/20 text-white"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <Link
                href={activeStory.ctaHref}
                onClick={closeStory}
                className="inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-slate-900 shadow-sm transition active:scale-95 hover:bg-sky-50"
              >
                <span>{activeStory.ctaLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
