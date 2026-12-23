'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { FilePlus2, HelpCircle, Trophy } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';

interface OptionItem {
  id: string;
  name: string;
}

interface TestSeriesItem {
  id: string;
  title: string;
  is_free: boolean;
  products?: { price_inr: number } | null;
  tests?: Array<{ id: string; title: string; duration_minutes: number; total_marks: number }>;
}

interface QuestionItem {
  id: string;
  question_type: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
  difficulty: string;
  prompt_text: string;
  subjects?: { name: string } | null;
}

export function AdminTestsTab({
  programmes,
  subjects,
  onSuccess,
  onError,
}: {
  programmes: OptionItem[];
  subjects: OptionItem[];
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [seriesList, setSeriesList] = useState<TestSeriesItem[]>([]);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [chapters, setChapters] = useState<OptionItem[]>([]);
  const [mobileSection, setMobileSection] = useState<'series' | 'question' | 'test'>('series');

  // 1. Test Series state
  const [seriesProgId, setSeriesProgId] = useState(programmes[0]?.id ?? '');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [seriesDesc, setSeriesDesc] = useState('');
  const [seriesFree, setSeriesFree] = useState(false);
  const [seriesPrice, setSeriesPrice] = useState('499');
  const [savingSeries, setSavingSeries] = useState(false);

  // 2. Question Bank state
  const [qSubjectId, setQSubjectId] = useState(subjects[0]?.id ?? '');
  const [qChapterId, setQChapterId] = useState('');
  const [qType, setQType] = useState<'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL'>('SINGLE_MCQ');
  const [qDifficulty, setQDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD' | 'ADVANCED'>('MEDIUM');
  const [qPrompt, setQPrompt] = useState('');
  const [optA, setOptA] = useState('');
  const [optB, setOptB] = useState('');
  const [optC, setOptC] = useState('');
  const [optD, setOptD] = useState('');
  const [correctKeys, setCorrectKeys] = useState<Array<'A' | 'B' | 'C' | 'D'>>(['A']);
  const [numAnswer, setNumAnswer] = useState('');
  const [qExplanation, setQExplanation] = useState('');
  const [savingQuestion, setSavingQuestion] = useState(false);

  // 3. Test creation state
  const [testSeriesId, setTestSeriesId] = useState('');
  const [testProgId, setTestProgId] = useState(programmes[0]?.id ?? '');
  const [testTitle, setTestTitle] = useState('');
  const [examType, setExamType] = useState<'FULL_MOCK' | 'SUBJECT_TEST' | 'CHAPTER_TEST' | 'PART_TEST'>('CHAPTER_TEST');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [totalMarks, setTotalMarks] = useState('100');
  const [testFree, setTestFree] = useState(true);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [savingTest, setSavingTest] = useState(false);

  useEffect(() => {
    if (!seriesProgId && programmes[0]) setSeriesProgId(programmes[0].id);
    if (!testProgId && programmes[0]) setTestProgId(programmes[0].id);
  }, [programmes, seriesProgId, testProgId]);

  useEffect(() => {
    if (!qSubjectId && subjects[0]) setQSubjectId(subjects[0].id);
  }, [subjects, qSubjectId]);

  useEffect(() => {
    if (!qSubjectId) {
      setChapters([]);
      setQChapterId('');
      return;
    }
    apiRequest<OptionItem[]>(`/academics/chapters?subjectId=${qSubjectId}`)
      .then((res) => {
        setChapters(res.data);
        setQChapterId(res.data[0]?.id ?? '');
      })
      .catch(() => {
        setChapters([]);
        setQChapterId('');
      });
  }, [qSubjectId]);

  const loadData = useCallback(async () => {
    try {
      const [tsRes, qRes] = await Promise.all([
        apiRequest<TestSeriesItem[]>('/test-series'),
        apiRequest<QuestionItem[]>('/question-bank?limit=50', { auth: true }),
      ]);
      setSeriesList(tsRes.data);
      setQuestions(qRes.data);
      if (!testSeriesId && tsRes.data[0]) setTestSeriesId(tsRes.data[0].id);
    } catch {
      // Ignore initial empty errors
    }
  }, [testSeriesId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateSeries = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSeries(true);
    try {
      const slugVal =
        seriesSlug.trim() ||
        `${seriesTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-${Date.now().toString().slice(-4)}`;
      await apiRequest('/admin/test-series', {
        method: 'POST',
        auth: true,
        body: {
          programmeId: seriesProgId,
          title: seriesTitle.trim(),
          slug: slugVal,
          description: seriesDesc.trim() || null,
          isFree: seriesFree,
          priceInr: seriesFree ? 0 : Number(seriesPrice),
          mrpInr: seriesFree ? 0 : Number(seriesPrice),
          status: 'PUBLISHED',
        },
      });
      invalidateCache('pub:');
      setSeriesTitle('');
      setSeriesSlug('');
      setSeriesDesc('');
      onSuccess('Test series created and published.');
      await loadData();
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create test series');
    } finally {
      setSavingSeries(false);
    }
  };

  const handleCreateQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qChapterId) {
      onError('Select a chapter for the question (ensure seed.sql or chapters exist for this subject).');
      return;
    }
    setSavingQuestion(true);
    try {
      const isNumerical = qType === 'NUMERICAL';
      await apiRequest('/question-bank', {
        method: 'POST',
        auth: true,
        body: {
          subjectId: qSubjectId,
          chapterId: qChapterId,
          questionType: qType,
          difficulty: qDifficulty,
          examTarget: 'JEE_MAIN',
          promptText: qPrompt.trim(),
          positiveMarks: 4,
          negativeMarks: isNumerical ? 0 : 1,
          options: isNumerical
            ? []
            : [
                { optionKey: 'A', optionText: optA.trim() },
                { optionKey: 'B', optionText: optB.trim() },
                { optionKey: 'C', optionText: optC.trim() },
                { optionKey: 'D', optionText: optD.trim() },
              ],
          correctOptionKeys: isNumerical ? [] : correctKeys.length > 0 ? correctKeys : ['A'],
          numericalAnswer: isNumerical ? Number(numAnswer) : null,
          numericalTolerance: 0.01,
          explanationText: qExplanation.trim() || 'Refer to standard MHT-CET concept derivation.',
        },
      });
      setQPrompt('');
      setOptA('');
      setOptB('');
      setOptC('');
      setOptD('');
      setNumAnswer('');
      setQExplanation('');
      onSuccess('Question added to question bank.');
      await loadData();
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create question');
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleCreateTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedQuestionIds.length === 0) {
      onError('Select at least 1 question from the Question Bank below.');
      return;
    }
    setSavingTest(true);
    try {
      await apiRequest('/admin/tests', {
        method: 'POST',
        auth: true,
        body: {
          testSeriesId: testSeriesId || null,
          programmeId: testProgId,
          title: testTitle.trim(),
          examType,
          durationMinutes: Number(durationMinutes),
          totalMarks: Number(totalMarks),
          isFree: testFree,
          status: 'PUBLISHED',
          questionIds: selectedQuestionIds,
        },
      });
      invalidateCache('pub:');
      setTestTitle('');
      setSelectedQuestionIds([]);
      onSuccess('CBT Examination created and published.');
      await loadData();
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create CBT examination');
    } finally {
      setSavingTest(false);
    }
  };

  const toggleQuestionSelection = (id: string) => {
    setSelectedQuestionIds((prev) => (prev.includes(id) ? prev.filter((q) => q !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Mobile Compact 3-Step Workflow Selector */}
      <div className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-white p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900 md:hidden">
        {(
          [
            { id: 'series', label: '1. Series' },
            { id: 'question', label: '2. Question' },
            { id: 'test', label: '3. Publish' },
          ] as const
        ).map((sec) => (
          <button
            key={sec.id}
            type="button"
            onClick={() => setMobileSection(sec.id)}
            className={`rounded-lg py-1.5 text-[11px] font-semibold transition ${
              mobileSection === sec.id
                ? 'bg-slate-900 text-white dark:bg-baby-500'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {sec.label}
          </button>
        ))}
      </div>

      {/* 1. Create Test Series */}
      <form
        onSubmit={handleCreateSeries}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'series' ? 'hidden md:block' : 'block'
        }`}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <Trophy className="h-5 w-5 text-baby-500" />
          1. Create &amp; Publish Test Series
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <input
            type="text"
            required
            minLength={3}
            value={seriesTitle}
            onChange={(e) => setSeriesTitle(e.target.value)}
            placeholder="Series title (e.g. MHT-CET 2027 PCM Full Mock Test Series)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <input
            type="text"
            value={seriesSlug}
            onChange={(e) => setSeriesSlug(e.target.value)}
            placeholder="Slug (auto-generated if blank)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            required
            value={seriesProgId}
            onChange={(e) => setSeriesProgId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Programme</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={seriesFree} onChange={(e) => setSeriesFree(e.target.checked)} />
              Free Series
            </label>
            {!seriesFree && (
              <input
                type="number"
                min={1}
                value={seriesPrice}
                onChange={(e) => setSeriesPrice(e.target.value)}
                placeholder="Price INR"
                className="w-32 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm dark:border-slate-700 dark:bg-slate-950"
              />
            )}
          </div>
          <input
            type="text"
            value={seriesDesc}
            onChange={(e) => setSeriesDesc(e.target.value)}
            placeholder="Description (optional)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 md:col-span-2"
          />
        </div>
        <button
          type="submit"
          disabled={savingSeries}
          className="rounded-xl bg-baby-500 px-5 py-2 text-sm font-semibold text-white hover:bg-baby-600 disabled:opacity-60"
        >
          {savingSeries ? 'Creating...' : 'Create Test Series'}
        </button>
      </form>

      {/* 2. Add Question to Question Bank */}
      <form
        onSubmit={handleCreateQuestion}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'question' ? 'hidden md:block' : 'block'
        }`}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <HelpCircle className="h-5 w-5 text-baby-500" />
          2. Add Question to Bank
        </h2>
        <div className="grid gap-3 md:grid-cols-4">
          <select
            required
            value={qSubjectId}
            onChange={(e) => setQSubjectId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Subject</option>
            {subjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <select
            required
            value={qChapterId}
            onChange={(e) => setQChapterId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Chapter</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            value={qType}
            onChange={(e) => setQType(e.target.value as typeof qType)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="SINGLE_MCQ">Single MCQ</option>
            <option value="MULTIPLE_MCQ">Multiple MCQ</option>
            <option value="NUMERICAL">Numerical</option>
          </select>
          <select
            value={qDifficulty}
            onChange={(e) => setQDifficulty(e.target.value as typeof qDifficulty)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="EASY">Easy</option>
            <option value="MEDIUM">Medium</option>
            <option value="HARD">Hard</option>
            <option value="ADVANCED">Advanced</option>
          </select>
        </div>

        <textarea
          rows={2}
          required
          minLength={5}
          value={qPrompt}
          onChange={(e) => setQPrompt(e.target.value)}
          placeholder="Question prompt text..."
          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
        />

        {qType === 'NUMERICAL' ? (
          <input
            type="number"
            step="any"
            required
            value={numAnswer}
            onChange={(e) => setNumAnswer(e.target.value)}
            placeholder="Correct numerical answer (e.g. 9.8)"
            className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 sm:w-64"
          />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              type="text"
              required
              value={optA}
              onChange={(e) => setOptA(e.target.value)}
              placeholder="Option A"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={optB}
              onChange={(e) => setOptB(e.target.value)}
              placeholder="Option B"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={optC}
              onChange={(e) => setOptC(e.target.value)}
              placeholder="Option C"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="text"
              required
              value={optD}
              onChange={(e) => setOptD(e.target.value)}
              placeholder="Option D"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="flex flex-wrap items-center gap-2 text-xs sm:col-span-2">
              <span className="font-semibold">
                {qType === 'MULTIPLE_MCQ' ? 'Correct Options (select 1 or more):' : 'Correct Option:'}
              </span>
              {(['A', 'B', 'C', 'D'] as const).map((k) => {
                const isSelected = correctKeys.includes(k);
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      if (qType === 'MULTIPLE_MCQ') {
                        setCorrectKeys((prev) =>
                          prev.includes(k)
                            ? prev.length > 1
                              ? prev.filter((item) => item !== k)
                              : prev
                            : [...prev, k].sort()
                        );
                      } else {
                        setCorrectKeys([k]);
                      }
                    }}
                    className={`rounded-lg px-3 py-1 font-bold ${
                      isSelected
                        ? 'bg-emerald-600 text-white'
                        : 'border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {k}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <input
          type="text"
          required
          minLength={2}
          value={qExplanation}
          onChange={(e) => setQExplanation(e.target.value)}
          placeholder="Solution / explanation (revealed to students only after exam submission)"
          className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
        />

        <button
          type="submit"
          disabled={savingQuestion}
          className="rounded-xl bg-slate-900 px-5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-600"
        >
          {savingQuestion ? 'Saving...' : 'Add Question to Bank'}
        </button>
      </form>

      {/* 3. Create & Publish CBT Examination */}
      <form
        onSubmit={handleCreateTest}
        className={`space-y-4 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6 ${
          mobileSection !== 'test' ? 'hidden md:block' : 'block'
        }`}
      >
        <h2 className="flex items-center gap-2 text-base font-semibold">
          <FilePlus2 className="h-5 w-5 text-baby-500" />
          3. Create &amp; Publish CBT Examination
        </h2>
        <div className="grid gap-3 md:grid-cols-2">
          <input
            type="text"
            required
            minLength={3}
            value={testTitle}
            onChange={(e) => setTestTitle(e.target.value)}
            placeholder="Test title (e.g. Kinematics Chapter Mock #1)"
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          />
          <select
            value={testSeriesId}
            onChange={(e) => setTestSeriesId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Attach to Test Series (Optional)</option>
            {seriesList.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
          <select
            required
            value={testProgId}
            onChange={(e) => setTestProgId(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">Select Programme</option>
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select
            value={examType}
            onChange={(e) => setExamType(e.target.value as typeof examType)}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="CHAPTER_TEST">Chapter Test</option>
            <option value="SUBJECT_TEST">Subject Test</option>
            <option value="PART_TEST">Part Test</option>
            <option value="FULL_MOCK">Full MHT-CET Mock</option>
          </select>
          <div className="flex gap-2">
            <input
              type="number"
              min={5}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              placeholder="Minutes"
              className="w-1/2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
            <input
              type="number"
              min={4}
              value={totalMarks}
              onChange={(e) => setTotalMarks(e.target.value)}
              placeholder="Total Marks"
              className="w-1/2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={testFree} onChange={(e) => setTestFree(e.target.checked)} />
            Free Test (No paid series required to start)
          </label>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
            Select Questions ({selectedQuestionIds.length} selected from {questions.length} in bank)
          </div>
          {questions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-4 text-xs text-slate-500 dark:border-slate-700">
              Add at least one question in Step 2 above before creating a test.
            </div>
          ) : (
            <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2 dark:border-slate-800">
              {questions.map((q) => {
                const checked = selectedQuestionIds.includes(q.id);
                return (
                  <label
                    key={q.id}
                    className={`flex cursor-pointer items-start gap-2.5 rounded-lg p-2 text-xs ${
                      checked ? 'bg-baby-50 dark:bg-baby-700/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleQuestionSelection(q.id)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0">
                      <div className="line-clamp-1 font-medium">{q.prompt_text}</div>
                      <div className="text-[11px] text-slate-500">
                        {q.subjects?.name || 'Subject'} • {q.question_type} • {q.difficulty}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={savingTest || selectedQuestionIds.length === 0}
          className="rounded-xl bg-emerald-600 px-5 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {savingTest ? 'Publishing...' : 'Publish CBT Examination'}
        </button>
      </form>
    </div>
  );
}
