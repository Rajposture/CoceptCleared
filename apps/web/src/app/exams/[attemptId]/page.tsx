'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, BookOpen, CheckCircle2, Clock, Flag, Loader2, Send, XCircle } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { BookmarkButton } from '@/components/BookmarkButton';

interface NormalizedOption {
  key: string;
  text: string;
}

interface QuestionSnapshot {
  questionType: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
  promptText: string;
  options?: NormalizedOption[];
  positiveMarks?: number;
  negativeMarks?: number;
}

interface AttemptQuestion {
  question_id: string;
  display_order: number;
  question_snapshot: QuestionSnapshot;
  selected_options: string[];
  numerical_response: number | null;
  is_marked_for_review: boolean;
}

interface AttemptState {
  attempt: { id: string; must_submit_by: string; status: string };
  questions: AttemptQuestion[];
}

interface SubjectBreakdownRow {
  subjectId: string;
  subjectName: string;
  score: number;
  maxScore: number;
  accuracyPercent: number;
}

interface ResultSummary {
  total_score: number;
  max_score: number;
  accuracy_percent: number;
  correct_count?: number;
  incorrect_count?: number;
  unattempted_count?: number;
  subject_breakdown?: SubjectBreakdownRow[];
}

interface ReviewItem {
  question_id: string;
  display_order: number;
  question_snapshot: QuestionSnapshot;
  answer_key_snapshot?: {
    correctOptionKeys?: string[];
    numericalAnswer?: number | null;
    numericalTolerance?: number;
    explanationText?: string;
    solutionImageUrl?: string | null;
  };
  selected_options: string[];
  numerical_response: number | null;
  is_correct: boolean | null;
  marks_awarded: number;
  time_spent_seconds?: number;
}

function normalizeQuestionRow(raw: Record<string, unknown>): AttemptQuestion {
  const snapRaw = (raw.question_snapshot || raw.question || {}) as Record<string, unknown>;
  const rawOptions = Array.isArray(snapRaw.options)
    ? (snapRaw.options as Array<Record<string, unknown>>)
    : [];
  const options: NormalizedOption[] = rawOptions
    .map((o) => ({
      key: String(o.key ?? o.option_key ?? ''),
      text: String(o.text ?? o.option_text ?? ''),
    }))
    .filter((o) => o.key.length > 0);

  return {
    question_id: String(raw.question_id ?? raw.questionId ?? snapRaw.id ?? ''),
    display_order: Number(raw.display_order ?? raw.displayOrder ?? 1),
    question_snapshot: {
      questionType: (snapRaw.questionType as QuestionSnapshot['questionType']) || 'SINGLE_MCQ',
      promptText: String(snapRaw.promptText ?? ''),
      options,
      positiveMarks: typeof snapRaw.positiveMarks === 'number' ? snapRaw.positiveMarks : undefined,
      negativeMarks: typeof snapRaw.negativeMarks === 'number' ? snapRaw.negativeMarks : undefined,
    },
    selected_options: Array.isArray(raw.selected_options)
      ? (raw.selected_options as string[])
      : Array.isArray(raw.selectedOptions)
        ? (raw.selectedOptions as string[])
        : [],
    numerical_response:
      typeof raw.numerical_response === 'number'
        ? raw.numerical_response
        : typeof raw.numericalResponse === 'number'
          ? raw.numericalResponse
          : null,
    is_marked_for_review: Boolean(raw.is_marked_for_review ?? raw.isMarkedForReview ?? false),
  };
}

export default function ExamSimulatorPage() {
  const params = useParams<{ attemptId: string }>();
  const [state, setState] = useState<AttemptState | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'ALL' | 'CORRECT' | 'INCORRECT' | 'UNATTEMPTED'>('ALL');
  const [bookmarkedQIds, setBookmarkedQIds] = useState<Set<string>>(() => new Set());
  const [submittedResult, setSubmittedResult] = useState<{
    result: ResultSummary;
    answerReview: ReviewItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const numericalTimerRef = useRef<number | null>(null);
  const questionEnterTimeRef = useRef<number>(Date.now());

  useEffect(() => {
    questionEnterTimeRef.current = Date.now();
  }, [activeIdx]);

  useEffect(() => {
    return () => {
      if (numericalTimerRef.current !== null) {
        window.clearTimeout(numericalTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const storageKey = `exam_attempt_${params.attemptId}`;
    const raw = window.sessionStorage.getItem(storageKey);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as {
          attempt: AttemptState['attempt'];
          questions: Array<Record<string, unknown>>;
        };
        const normalized: AttemptState = {
          attempt: parsed.attempt,
          questions: (parsed.questions ?? []).map(normalizeQuestionRow),
        };
        setState(normalized);
        const diff = Math.max(
          0,
          Math.floor((new Date(parsed.attempt.must_submit_by).getTime() - Date.now()) / 1000)
        );
        setSecondsLeft(diff);
        return;
      } catch {
        window.sessionStorage.removeItem(storageKey);
      }
    }

    apiRequest<{
      attempt: AttemptState['attempt'];
      result: ResultSummary;
      answerReview: ReviewItem[];
    }>(`/results/attempts/${params.attemptId}/result`, { auth: true })
      .then((res) => setSubmittedResult({ result: res.data.result, answerReview: res.data.answerReview }))
      .catch(() => setError('Exam session expired from browser memory. Start or resume from Test Series.'));
  }, [params.attemptId]);

  // Fetch saved question bookmarks once results are displayed
  useEffect(() => {
    if (!submittedResult) return;
    apiRequest<Array<{ bookmark_type: string; reference_id: string }>>('/notifications/bookmarks', {
      auth: true,
    })
      .then((res) => {
        const ids = new Set(
          (res.data ?? []).filter((b) => b.bookmark_type === 'QUESTION').map((b) => b.reference_id)
        );
        setBookmarkedQIds(ids);
      })
      .catch(() => undefined);
  }, [submittedResult]);

  const handleSubmitExam = useCallback(async () => {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await apiRequest(`/exams/attempts/${params.attemptId}/submit`, {
        method: 'POST',
        auth: true,
      });
      window.sessionStorage.removeItem(`exam_attempt_${params.attemptId}`);
      const reviewRes = await apiRequest<{
        result: ResultSummary;
        answerReview: ReviewItem[];
      }>(`/results/attempts/${params.attemptId}/result`, { auth: true });
      setSubmittedResult(reviewRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Submission failed');
      submittingRef.current = false;
    } finally {
      setSubmitting(false);
    }
  }, [params.attemptId]);

  const hasActiveState = Boolean(state) && !submittedResult;

  // Stable 1-second timer that does NOT reset on answer clicks
  useEffect(() => {
    if (!hasActiveState) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev === null) return null;
        return prev > 0 ? prev - 1 : 0;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveState]);

  // Auto-submit cleanly when countdown hits 0
  useEffect(() => {
    if (hasActiveState && secondsLeft === 0 && !submittingRef.current) {
      void handleSubmitExam();
    }
  }, [hasActiveState, secondsLeft, handleSubmitExam]);

  const persistRemoteAnswer = useCallback(
    async (
      questionId: string,
      selectedOptions: string[],
      numericalResponse: number | null,
      isMarkedForReview: boolean
    ) => {
      const elapsedSec = Math.max(1, Math.min(300, Math.round((Date.now() - questionEnterTimeRef.current) / 1000)));
      questionEnterTimeRef.current = Date.now();
      try {
        await apiRequest(`/exams/attempts/${params.attemptId}/save-answer`, {
          method: 'PATCH',
          auth: true,
          body: {
            questionId,
            selectedOptions,
            numericalResponse,
            isMarkedForReview,
            timeSpentDeltaSeconds: elapsedSec,
          },
        });
      } catch (err) {
        setError(err instanceof ApiClientError ? err.message : 'Auto-save failed');
      }
    },
    [params.attemptId]
  );

  const saveAnswer = (
    q: AttemptQuestion,
    selectedOptions: string[],
    numericalResponse: number | null,
    isMarkedForReview: boolean,
    debounceRemote = false
  ) => {
    if (!state) return;
    setState((prev) => {
      if (!prev) return prev;
      const nextState: AttemptState = {
        ...prev,
        questions: prev.questions.map((item) =>
          item.question_id === q.question_id
            ? {
                ...item,
                selected_options: selectedOptions,
                numerical_response: numericalResponse,
                is_marked_for_review: isMarkedForReview,
              }
            : item
        ),
      };
      try {
        window.sessionStorage.setItem(`exam_attempt_${params.attemptId}`, JSON.stringify(nextState));
      } catch {
        // Ignore quota errors
      }
      return nextState;
    });

    if (debounceRemote) {
      if (numericalTimerRef.current !== null) window.clearTimeout(numericalTimerRef.current);
      numericalTimerRef.current = window.setTimeout(() => {
        void persistRemoteAnswer(q.question_id, selectedOptions, numericalResponse, isMarkedForReview);
      }, 450);
    } else {
      void persistRemoteAnswer(q.question_id, selectedOptions, numericalResponse, isMarkedForReview);
    }
  };

  if (submittedResult) {
    const res = submittedResult.result;
    const allItems = submittedResult.answerReview ?? [];
    const correctTotal =
      res.correct_count ?? allItems.filter((i) => i.is_correct === true || Number(i.marks_awarded) > 0).length;
    const incorrectTotal =
      res.incorrect_count ?? allItems.filter((i) => i.is_correct === false && Number(i.marks_awarded) <= 0).length;
    const unattemptedTotal =
      res.unattempted_count ?? allItems.filter((i) => i.is_correct === null && Number(i.marks_awarded) === 0).length;

    const filteredReview = allItems.filter((item) => {
      if (reviewFilter === 'CORRECT') return item.is_correct === true || Number(item.marks_awarded) > 0;
      if (reviewFilter === 'INCORRECT') return item.is_correct === false && Number(item.marks_awarded) <= 0;
      if (reviewFilter === 'UNATTEMPTED') return item.is_correct === null && Number(item.marks_awarded) === 0;
      return true;
    });

    const subjectBars = Array.isArray(res.subject_breakdown) ? res.subject_breakdown : [];

    return (
      <div className="mx-auto max-w-4xl space-y-5 pb-12">
        <div className="rounded-3xl border border-baby-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-6 w-6 text-emerald-500" />
              <h1 className="text-xl font-bold sm:text-2xl">Examination Analysis &amp; Solutions</h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {incorrectTotal > 0 && (
                <Link
                  href="/dashboard?tab=mistakes"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Mistake Notebook
                </Link>
              )}
              <Link
                href="/store?tab=tests"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to Tests
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-xl bg-baby-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-baby-700"
              >
                Dashboard
              </Link>
            </div>
          </div>

          {/* Score + Status Summary Cards */}
          <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="col-span-2 rounded-2xl bg-gradient-to-br from-baby-600 to-baby-500 p-4 text-white sm:col-span-1">
              <div className="text-[11px] font-semibold text-sky-100">Total Score</div>
              <div className="mt-1 text-xl font-extrabold tabular-nums">
                {res.total_score}/{res.max_score}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] font-medium text-slate-500">Accuracy</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-baby-600 dark:text-baby-400">
                {res.accuracy_percent}%
              </div>
            </div>
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-3.5 dark:border-emerald-900/40 dark:bg-emerald-950/30">
              <div className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">Correct</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-emerald-700 dark:text-emerald-300">
                {correctTotal}
              </div>
            </div>
            <div className="rounded-2xl border border-rose-100 bg-rose-50/70 p-3.5 dark:border-rose-900/40 dark:bg-rose-950/30">
              <div className="text-[11px] font-medium text-rose-700 dark:text-rose-300">Incorrect</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-rose-700 dark:text-rose-300">
                {incorrectTotal}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950">
              <div className="text-[11px] font-medium text-slate-500">Skipped</div>
              <div className="mt-1 text-lg font-bold tabular-nums text-slate-700 dark:text-slate-300">
                {unattemptedTotal}
              </div>
            </div>
          </div>

          {/* Subject-Wise Accuracy Breakdown */}
          {subjectBars.length > 0 && (
            <div className="mt-5 space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Subject-Wise Breakdown
              </h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {subjectBars.map((sb) => (
                  <div
                    key={sb.subjectId}
                    className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sb.subjectName}
                      </span>
                      <span className="tabular-nums font-bold text-baby-700 dark:text-baby-400">
                        {sb.score}/{sb.maxScore} ({sb.accuracyPercent}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-baby-500 to-baby-600"
                        style={{ width: `${Math.max(4, Math.min(100, sb.accuracyPercent))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Filter Chips */}
        <div className="no-scrollbar flex items-center gap-2 overflow-x-auto">
          {(
            [
              { id: 'ALL', label: `All (${allItems.length})` },
              { id: 'CORRECT', label: `Correct (${correctTotal})` },
              { id: 'INCORRECT', label: `Incorrect (${incorrectTotal})` },
              { id: 'UNATTEMPTED', label: `Skipped (${unattemptedTotal})` },
            ] as const
          ).map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => setReviewFilter(chip.id)}
              className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                reviewFilter === chip.id
                  ? 'bg-baby-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Full Answer Review Cards with Solutions & Bookmark */}
        <div className="space-y-3.5">
          {filteredReview.map((item) => {
            const snapRaw = item.question_snapshot;
            const qType = snapRaw?.questionType || 'SINGLE_MCQ';
            const rawOpts = Array.isArray(snapRaw?.options) ? snapRaw.options : [];
            const opts = rawOpts.map((o) => {
              const obj = o as unknown as { key?: string; text?: string; option_key?: string; option_text?: string };
              return {
                key: String(obj.key ?? obj.option_key ?? ''),
                text: String(obj.text ?? obj.option_text ?? ''),
              };
            });
            const ansKey = item.answer_key_snapshot;
            const correctKeys = ansKey?.correctOptionKeys ?? [];
            const selectedKeys = item.selected_options ?? [];

            return (
              <div
                key={item.question_id}
                className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-sm shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      Q{item.display_order}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        item.is_correct === true
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : item.is_correct === false && Number(item.marks_awarded) > 0
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : item.is_correct === false
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {item.is_correct === true ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : item.is_correct === false && Number(item.marks_awarded) <= 0 ? (
                        <XCircle className="h-3 w-3" />
                      ) : null}
                      {item.is_correct === false && Number(item.marks_awarded) > 0 ? 'Partial · ' : ''}
                      {item.marks_awarded > 0 ? `+${item.marks_awarded}` : item.marks_awarded} marks
                    </span>
                    {typeof item.time_spent_seconds === 'number' && item.time_spent_seconds > 0 && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                        <Clock className="h-3 w-3" />
                        {item.time_spent_seconds}s
                      </span>
                    )}
                  </div>

                  <BookmarkButton
                    bookmarkType="QUESTION"
                    referenceId={item.question_id}
                    initialBookmarked={bookmarkedQIds.has(item.question_id)}
                    onChange={(nextSaved) => {
                      setBookmarkedQIds((prev) => {
                        const next = new Set(prev);
                        if (nextSaved) next.add(item.question_id);
                        else next.delete(item.question_id);
                        return next;
                      });
                    }}
                  />
                </div>

                <p className="leading-relaxed text-slate-900 dark:text-slate-100">
                  {snapRaw?.promptText}
                </p>

                {qType === 'NUMERICAL' ? (
                  <div className="flex flex-wrap gap-3 text-xs">
                    <span className="rounded-xl bg-slate-100 px-3 py-1.5 font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      Your Answer: <strong>{item.numerical_response ?? 'Skipped'}</strong>
                    </span>
                    <span className="rounded-xl bg-emerald-50 px-3 py-1.5 font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                      Correct Answer: <strong>{ansKey?.numericalAnswer ?? '—'}</strong>
                    </span>
                  </div>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {opts.map((opt) => {
                      const isCorrect = correctKeys.includes(opt.key);
                      const isPicked = selectedKeys.includes(opt.key);
                      let rowCls =
                        'border-slate-200 bg-slate-50/50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-300';
                      if (isCorrect) {
                        rowCls =
                          'border-emerald-400 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-200';
                      } else if (isPicked && !isCorrect) {
                        rowCls =
                          'border-rose-400 bg-rose-50 text-rose-900 dark:border-rose-700 dark:bg-rose-950/40 dark:text-rose-200';
                      }

                      return (
                        <div
                          key={opt.key}
                          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${rowCls}`}
                        >
                          <span className="font-bold">{opt.key}.</span>
                          <span className="flex-1">{opt.text}</span>
                          {isCorrect && (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          )}
                          {isPicked && !isCorrect && (
                            <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {(ansKey?.explanationText || ansKey?.solutionImageUrl) && (
                  <div className="rounded-xl border border-sky-200/80 bg-sky-50/70 p-3 text-xs leading-relaxed text-slate-700 dark:border-slate-700 dark:bg-slate-950/70 dark:text-slate-300">
                    <div className="font-bold text-baby-700 dark:text-baby-300">Solution Explanation</div>
                    {ansKey.explanationText && <p className="mt-1">{ansKey.explanationText}</p>}
                    {ansKey.solutionImageUrl && (
                      <img
                        src={ansKey.solutionImageUrl}
                        alt="Solution diagram"
                        className="mt-2 max-h-60 rounded-lg border border-slate-200 object-contain"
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

  const currentQ = state?.questions[activeIdx];
  if (!state || !currentQ) {
    return (
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        <p>{error || 'Loading examination...'}</p>
        {error && (
          <Link
            href="/store?tab=tests"
            className="inline-flex items-center gap-1.5 rounded-xl bg-baby-500 px-4 py-2 text-xs font-semibold text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Return to CBT Tests
          </Link>
        )}
      </div>
    );
  }

  const safeSeconds = secondsLeft ?? 0;
  const mins = Math.floor(safeSeconds / 60);
  const secs = String(safeSeconds % 60).padStart(2, '0');

  return (
    <div className="grid min-w-0 select-none gap-5 lg:grid-cols-[1fr_280px] lg:gap-6">
      <div className="relative min-w-0 space-y-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:space-y-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3.5 dark:border-slate-800 sm:pb-4">
          <span className="text-xs font-semibold sm:text-sm">
            Question {activeIdx + 1} of {state.questions.length} ({currentQ.question_snapshot.questionType})
          </span>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-baby-50 px-3 py-1 text-xs font-bold text-baby-700 dark:bg-slate-800 dark:text-baby-300 sm:text-sm">
            <Clock className="h-4 w-4" />
            {mins}:{secs}
          </span>
        </div>

        {error && <div className="text-sm text-red-600">{error}</div>}

        <p className="text-base leading-relaxed">{currentQ.question_snapshot.promptText}</p>

        {currentQ.question_snapshot.questionType === 'NUMERICAL' ? (
          <input
            type="number"
            step="any"
            value={currentQ.numerical_response ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? null : Number(e.target.value);
              saveAnswer(currentQ, [], val, currentQ.is_marked_for_review, true);
            }}
            placeholder="Enter numerical value"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950 sm:w-60"
          />
        ) : (
          <div className="space-y-2.5">
            {(currentQ.question_snapshot.options ?? []).map((opt) => {
              const selected = currentQ.selected_options.includes(opt.key);
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    const nextOpts =
                      currentQ.question_snapshot.questionType === 'SINGLE_MCQ'
                        ? [opt.key]
                        : selected
                          ? currentQ.selected_options.filter((k) => k !== opt.key)
                          : [...currentQ.selected_options, opt.key];
                    saveAnswer(currentQ, nextOpts, null, currentQ.is_marked_for_review);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition ${
                    selected
                      ? 'border-baby-500 bg-baby-50 font-medium text-baby-700 dark:bg-baby-700/20 dark:text-baby-300'
                      : 'border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span className="font-bold">{opt.key}.</span>
                  <span>{opt.text}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
          <button
            type="button"
            onClick={() =>
              saveAnswer(
                currentQ,
                currentQ.selected_options,
                currentQ.numerical_response,
                !currentQ.is_marked_for_review
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 px-3.5 py-2 text-xs font-semibold text-amber-700 dark:border-amber-700 dark:text-amber-300"
          >
            <Flag className="h-3.5 w-3.5" />
            {currentQ.is_marked_for_review ? 'Unmark Review' : 'Mark for Review'}
          </button>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold disabled:opacity-40 dark:border-slate-700"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={activeIdx === state.questions.length - 1}
              onClick={() => setActiveIdx((i) => Math.min(state.questions.length - 1, i + 1))}
              className="rounded-xl bg-baby-500 px-4 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h2 className="text-sm font-semibold">Question Palette</h2>
        <div className="grid grid-cols-5 gap-2">
          {state.questions.map((q, idx) => {
            const answered = q.selected_options.length > 0 || q.numerical_response !== null;
            return (
              <button
                key={q.question_id}
                type="button"
                onClick={() => setActiveIdx(idx)}
                className={`h-9 rounded-lg text-xs font-bold ${
                  idx === activeIdx ? 'ring-2 ring-baby-500' : ''
                } ${
                  q.is_marked_for_review
                    ? 'bg-amber-400 text-slate-950'
                    : answered
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleSubmitExam()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
        >
          {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {submitting ? 'Submitting...' : 'Submit Examination'}
        </button>
      </aside>
    </div>
  );
}
