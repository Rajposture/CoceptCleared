'use client';

import React, { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { Clock, Flag, Send } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { ForensicWatermarkOverlay } from '@/components/security/ForensicWatermarkOverlay';

interface QuestionSnapshot {
  questionType: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
  promptText: string;
  options?: Array<{ key: string; text: string }>;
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

interface ReviewItem {
  question_id: string;
  display_order: number;
  question_snapshot: QuestionSnapshot;
  selected_options: string[];
  numerical_response: number | null;
  is_correct: boolean | null;
  marks_awarded: number;
}

export default function ExamSimulatorPage() {
  const params = useParams<{ attemptId: string }>();
  const [state, setState] = useState<AttemptState | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [submittedResult, setSubmittedResult] = useState<{
    result: { total_score: number; max_score: number; accuracy_percent: number };
    answerReview: ReviewItem[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const raw = window.sessionStorage.getItem(`exam_attempt_${params.attemptId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as AttemptState;
      setState(parsed);
      const diff = Math.max(0, Math.floor((new Date(parsed.attempt.must_submit_by).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    } else {
      apiRequest<{ attempt: AttemptState['attempt']; result: { total_score: number; max_score: number; accuracy_percent: number }; answerReview: ReviewItem[] }>(
        `/results/attempts/${params.attemptId}/result`,
        { auth: true }
      )
        .then((res) => setSubmittedResult({ result: res.data.result, answerReview: res.data.answerReview }))
        .catch(() => setError('Exam session expired from browser memory. Start or resume from Test Series.'));
    }
  }, [params.attemptId]);

  useEffect(() => {
    if (!state || submittedResult) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state, submittedResult]);

  const currentQ = state?.questions[activeIdx];

  const saveAnswer = async (
    q: AttemptQuestion,
    selectedOptions: string[],
    numericalResponse: number | null,
    isMarkedForReview: boolean
  ) => {
    if (!state) return;
    setState((prev) =>
      prev
        ? {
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
          }
        : prev
    );

    try {
      await apiRequest(`/exams/attempts/${params.attemptId}/save-answer`, {
        method: 'PATCH',
        auth: true,
        body: {
          questionId: q.question_id,
          selectedOptions,
          numericalResponse,
          isMarkedForReview,
          timeSpentDeltaSeconds: 5,
        },
      });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Auto-save failed');
    }
  };

  const handleSubmitExam = async () => {
    setError(null);
    try {
      await apiRequest(`/exams/attempts/${params.attemptId}/submit`, {
        method: 'POST',
        auth: true,
      });
      const reviewRes = await apiRequest<{
        result: { total_score: number; max_score: number; accuracy_percent: number };
        answerReview: ReviewItem[];
      }>(`/results/attempts/${params.attemptId}/result`, { auth: true });
      setSubmittedResult(reviewRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Submission failed');
    }
  };

  if (submittedResult) {
    return (
      <div className="space-y-6">
        <div className="rounded-3xl border border-baby-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-2xl font-bold">Examination Result</h1>
          <div className="mt-4 flex flex-wrap gap-6 text-sm">
            <div>
              <span className="text-slate-500">Score: </span>
              <span className="font-bold text-baby-600">
                {submittedResult.result.total_score} / {submittedResult.result.max_score}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Accuracy: </span>
              <span className="font-bold">{submittedResult.result.accuracy_percent}%</span>
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {submittedResult.answerReview.map((item) => (
            <div
              key={item.question_id}
              className="rounded-2xl border border-slate-200 bg-white p-5 text-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold">Q{item.display_order}</span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    item.is_correct
                      ? 'bg-emerald-100 text-emerald-700'
                      : item.is_correct === false
                        ? 'bg-red-100 text-red-700'
                        : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.marks_awarded} marks
                </span>
              </div>
              <p className="mt-2">{item.question_snapshot?.promptText}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (!state || !currentQ) {
    return <div className="text-sm text-slate-500">{error || 'Loading examination...'}</div>;
  }

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div className="grid min-w-0 select-none gap-5 lg:grid-cols-[1fr_280px] lg:gap-6">
      <div className="relative min-w-0 space-y-4 overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 sm:space-y-5 sm:p-6">
        <ForensicWatermarkOverlay compact />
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
              void saveAnswer(currentQ, [], val, currentQ.is_marked_for_review);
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
                    void saveAnswer(currentQ, nextOpts, null, currentQ.is_marked_for_review);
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
              void saveAnswer(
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
                  idx === activeIdx
                    ? 'ring-2 ring-baby-500'
                    : ''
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
          onClick={handleSubmitExam}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          <Send className="h-4 w-4" />
          Submit Examination
        </button>
      </aside>
    </div>
  );
}
