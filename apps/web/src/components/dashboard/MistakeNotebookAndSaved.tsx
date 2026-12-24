'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  BookOpen,
  CheckCircle2,
  FileText,
  HelpCircle,
  PlayCircle,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '@/lib/api';
import { BookmarkButton } from '@/components/BookmarkButton';

export interface MistakeItem {
  attempt_id: string;
  question_id: string;
  display_order: number;
  test_title: string;
  subject_name: string;
  submitted_at: string | null;
  selected_options: string[];
  numerical_response: number | null;
  marks_awarded: number;
  question_snapshot: {
    questionType: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
    promptText: string;
    options?: Array<{ key?: string; text?: string; option_key?: string; option_text?: string }>;
  };
  answer_key_snapshot: {
    correctOptionKeys?: string[];
    numericalAnswer?: number | null;
    numericalTolerance?: number;
    explanationText?: string;
    solutionImageUrl?: string | null;
  };
}

export interface SavedBookmarkItem {
  id: string;
  bookmark_type: 'NOTE' | 'LESSON' | 'QUESTION';
  reference_id: string;
  personal_tag: string | null;
  title: string;
  subtitle: string;
  href: string;
  created_at: string;
}

export function MistakeNotebookTab({
  mistakes,
  bookmarkedQuestionIds,
  onBookmarkChanged,
}: {
  mistakes: MistakeItem[];
  bookmarkedQuestionIds: Set<string>;
  onBookmarkChanged: () => void;
}) {
  const [subjectFilter, setSubjectFilter] = useState<string>('ALL');
  const [retrySelection, setRetrySelection] = useState<Record<string, string[]>>({});
  const [retryNumeric, setRetryNumeric] = useState<Record<string, string>>({});
  const [checkedIds, setCheckedIds] = useState<Record<string, boolean>>({});

  const subjects = useMemo(() => {
    const unique = Array.from(new Set(mistakes.map((m) => m.subject_name || 'General')));
    return ['ALL', ...unique];
  }, [mistakes]);

  const filtered = useMemo(() => {
    if (subjectFilter === 'ALL') return mistakes;
    return mistakes.filter((m) => (m.subject_name || 'General') === subjectFilter);
  }, [mistakes, subjectFilter]);

  if (mistakes.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
        <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-500" />
        <h3 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
          Your Mistake Notebook is clean!
        </h3>
        <p className="mx-auto mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
          Every wrong question from your submitted CBT mock tests is automatically saved here so you can re-attempt it and master the concept.
        </p>
        <Link
          href="/store?tab=tests"
          className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-baby-600 px-4 py-2 text-xs font-semibold text-white hover:bg-baby-700"
        >
          Practice CBT Tests
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            Mistake Notebook ({mistakes.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Re-attempt your wrong mock-test questions and reveal step-by-step solutions.
          </p>
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {subjects.map((sub) => (
            <button
              key={sub}
              type="button"
              onClick={() => setSubjectFilter(sub)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                subjectFilter === sub
                  ? 'bg-baby-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {sub === 'ALL' ? 'All Subjects' : sub}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3.5">
        {filtered.map((item) => {
          const qType = item.question_snapshot.questionType;
          const opts = (item.question_snapshot.options ?? []).map((o) => ({
            key: String(o.key ?? o.option_key ?? ''),
            text: String(o.text ?? o.option_text ?? ''),
          }));
          const picked = retrySelection[item.question_id] ?? [];
          const numText = retryNumeric[item.question_id] ?? '';
          const isChecked = Boolean(checkedIds[item.question_id]);

          const correctKeys = item.answer_key_snapshot.correctOptionKeys ?? [];
          const correctNum = item.answer_key_snapshot.numericalAnswer;
          const tol = item.answer_key_snapshot.numericalTolerance ?? 0.01;

          const isRetryCorrect = (() => {
            if (!isChecked) return false;
            if (qType === 'NUMERICAL') {
              const parsed = Number(numText);
              return numText.trim() !== '' && correctNum !== null && correctNum !== undefined && Math.abs(parsed - Number(correctNum)) <= tol;
            }
            const a = [...picked].sort().join(',');
            const b = [...correctKeys].sort().join(',');
            return a.length > 0 && a === b;
          })();

          return (
            <div
              key={item.question_id}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    {item.subject_name}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {item.test_title}
                  </span>
                </div>
                <BookmarkButton
                  bookmarkType="QUESTION"
                  referenceId={item.question_id}
                  initialBookmarked={bookmarkedQuestionIds.has(item.question_id)}
                  onChange={() => onBookmarkChanged()}
                />
              </div>

              <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                {item.question_snapshot.promptText}
              </p>

              {qType === 'NUMERICAL' ? (
                <input
                  type="number"
                  step="any"
                  disabled={isChecked}
                  value={numText}
                  onChange={(e) =>
                    setRetryNumeric((prev) => ({ ...prev, [item.question_id]: e.target.value }))
                  }
                  placeholder="Try entering the numerical answer..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-baby-500 dark:border-slate-700 dark:bg-slate-950 sm:w-64"
                />
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {opts.map((opt) => {
                    const isPicked = picked.includes(opt.key);
                    const isCorrectOpt = correctKeys.includes(opt.key);
                    let cls =
                      'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-baby-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200';
                    if (isChecked && isCorrectOpt) {
                      cls =
                        'border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300';
                    } else if (isChecked && isPicked && !isCorrectOpt) {
                      cls =
                        'border-rose-500 bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300';
                    } else if (isPicked) {
                      cls =
                        'border-baby-500 bg-baby-50 text-baby-800 dark:bg-baby-500/20 dark:text-baby-200';
                    }

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={isChecked}
                        onClick={() => {
                          setRetrySelection((prev) => {
                            const curr = prev[item.question_id] ?? [];
                            if (qType === 'SINGLE_MCQ') {
                              return { ...prev, [item.question_id]: [opt.key] };
                            }
                            const next = curr.includes(opt.key)
                              ? curr.filter((k) => k !== opt.key)
                              : [...curr, opt.key];
                            return { ...prev, [item.question_id]: next };
                          });
                        }}
                        className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-left text-xs transition ${cls}`}
                      >
                        <span className="font-bold">{opt.key}.</span>
                        <span className="flex-1">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  {!isChecked ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCheckedIds((prev) => ({ ...prev, [item.question_id]: true }))
                      }
                      className="rounded-xl bg-baby-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-baby-700"
                    >
                      Check Answer &amp; Solution
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckedIds((prev) => {
                          const next = { ...prev };
                          delete next[item.question_id];
                          return next;
                        });
                        setRetrySelection((prev) => {
                          const next = { ...prev };
                          delete next[item.question_id];
                          return next;
                        });
                        setRetryNumeric((prev) => {
                          const next = { ...prev };
                          delete next[item.question_id];
                          return next;
                        });
                      }}
                      className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Retry
                    </button>
                  )}
                </div>

                {isChecked && (
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold ${
                      isRetryCorrect ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {isRetryCorrect ? (
                      <>
                        <CheckCircle2 className="h-4 w-4" /> Fixed! Correct
                      </>
                    ) : (
                      <>
                        <XCircle className="h-4 w-4" /> Review Solution Below
                      </>
                    )}
                  </span>
                )}
              </div>

              {isChecked && (
                <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
                  <p className="font-bold text-baby-700 dark:text-baby-300">
                    Correct Answer:{' '}
                    {qType === 'NUMERICAL' ? correctNum : correctKeys.join(', ')}
                  </p>
                  {item.answer_key_snapshot.explanationText && (
                    <p className="mt-1">{item.answer_key_snapshot.explanationText}</p>
                  )}
                  {item.answer_key_snapshot.solutionImageUrl && (
                    <img
                      src={item.answer_key_snapshot.solutionImageUrl}
                      alt="Solution diagram"
                      className="mt-2 max-h-56 rounded-lg border border-slate-200 object-contain"
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SavedBookmarksTab({
  bookmarks,
  onRemoved,
}: {
  bookmarks: SavedBookmarkItem[];
  onRemoved: (bookmarkId: string) => void;
}) {
  const [filter, setFilter] = useState<'ALL' | 'NOTE' | 'LESSON' | 'QUESTION'>('ALL');
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const visible = useMemo(() => {
    if (filter === 'ALL') return bookmarks;
    return bookmarks.filter((b) => b.bookmark_type === filter);
  }, [bookmarks, filter]);

  const handleRemove = async (id: string) => {
    setRemovingId(id);
    setRemoveError(null);
    try {
      await apiRequest(`/notifications/bookmarks/${id}`, { method: 'DELETE', auth: true });
      onRemoved(id);
    } catch {
      setRemoveError('Could not remove bookmark right now. Please try again.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {removeError && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {removeError}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Bookmark className="h-4 w-4 text-baby-600" />
            Saved Bookmarks ({bookmarks.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Quick access to your bookmarked PDFs, video lessons, and mock-test questions.
          </p>
        </div>

        <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'NOTE', label: 'PDFs' },
              { id: 'LESSON', label: 'Lessons' },
              { id: 'QUESTION', label: 'Questions' },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                filter === f.id
                  ? 'bg-baby-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
          <BookOpen className="mx-auto h-9 w-9 text-slate-400" />
          <p className="mt-2.5 text-sm font-semibold text-slate-700 dark:text-slate-200">
            No saved items here yet
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Tap the Bookmark icon on any Study PDF, Lesson, or Test Solution to save it for quick revision.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {visible.map((bm) => {
            const Icon =
              bm.bookmark_type === 'NOTE'
                ? FileText
                : bm.bookmark_type === 'LESSON'
                  ? PlayCircle
                  : HelpCircle;
            const iconTint =
              bm.bookmark_type === 'NOTE'
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
                : bm.bookmark_type === 'LESSON'
                  ? 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300'
                  : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300';

            return (
              <div
                key={bm.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <Link href={bm.href} className="flex min-w-0 flex-1 items-center gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTint}`}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 hover:text-baby-600 dark:text-white">
                      {bm.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {bm.subtitle}
                    </p>
                  </div>
                </Link>

                <button
                  type="button"
                  disabled={removingId === bm.id}
                  onClick={() => void handleRemove(bm.id)}
                  aria-label="Remove bookmark"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
