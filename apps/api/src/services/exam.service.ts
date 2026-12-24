import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { MarkingSchemeConfig } from '@jee/shared-types';

const GRACE_SECONDS = 15;

export function evaluateQuestionResponse(params: {
  questionType: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
  selectedOptions: string[];
  numericalResponse: number | null;
  correctOptionKeys: string[];
  numericalAnswer: number | null;
  numericalTolerance: number;
  positiveMarks: number;
  negativeMarks: number;
  markingScheme: MarkingSchemeConfig;
}): { isCorrect: boolean | null; marksAwarded: number; status: 'CORRECT' | 'INCORRECT' | 'UNATTEMPTED' } {
  const { questionType, selectedOptions, numericalResponse, correctOptionKeys, numericalAnswer, numericalTolerance } =
    params;

  if (questionType === 'NUMERICAL') {
    if (numericalResponse === null || numericalResponse === undefined || Number.isNaN(numericalResponse)) {
      return { isCorrect: null, marksAwarded: 0, status: 'UNATTEMPTED' };
    }
    if (numericalAnswer === null || numericalAnswer === undefined) {
      return { isCorrect: false, marksAwarded: 0, status: 'INCORRECT' };
    }
    const diff = Math.abs(Number(numericalResponse) - Number(numericalAnswer));
    const tol = Number(numericalTolerance ?? params.markingScheme?.numerical?.tolerance ?? 0.01);
    if (diff <= tol) {
      return { isCorrect: true, marksAwarded: Number(params.positiveMarks), status: 'CORRECT' };
    }
    return { isCorrect: false, marksAwarded: -Math.abs(Number(params.negativeMarks)), status: 'INCORRECT' };
  }

  const uniqueSelected = Array.from(new Set(selectedOptions)).sort();
  if (uniqueSelected.length === 0) {
    return { isCorrect: null, marksAwarded: 0, status: 'UNATTEMPTED' };
  }

  const uniqueCorrect = Array.from(new Set(correctOptionKeys)).sort();

  if (questionType === 'SINGLE_MCQ') {
    const exact = uniqueSelected.length === 1 && uniqueCorrect.length === 1 && uniqueSelected[0] === uniqueCorrect[0];
    return exact
      ? { isCorrect: true, marksAwarded: Number(params.positiveMarks), status: 'CORRECT' }
      : { isCorrect: false, marksAwarded: -Math.abs(Number(params.negativeMarks)), status: 'INCORRECT' };
  }

  // MULTIPLE_MCQ (supports JEE Advanced partial marking if enabled)
  const hasAnyWrong = uniqueSelected.some((opt) => !uniqueCorrect.includes(opt));
  if (hasAnyWrong) {
    return { isCorrect: false, marksAwarded: -Math.abs(Number(params.negativeMarks)), status: 'INCORRECT' };
  }

  if (uniqueSelected.length === uniqueCorrect.length) {
    return { isCorrect: true, marksAwarded: Number(params.positiveMarks), status: 'CORRECT' };
  }

  if (params.markingScheme?.multipleMcq?.allowPartial) {
    const partialScore = uniqueSelected.length * Number(params.markingScheme.multipleMcq.partialPerOption || 1);
    return { isCorrect: false, marksAwarded: partialScore, status: 'CORRECT' };
  }

  return { isCorrect: false, marksAwarded: -Math.abs(Number(params.negativeMarks)), status: 'INCORRECT' };
}

export async function startExamAttempt(userId: string, testId: string, userRole: 'STUDENT' | 'ADMIN' = 'STUDENT') {
  const { data: test, error } = await supabaseAdmin
    .from('tests')
    .select('*')
    .eq('id', testId)
    .eq('status', 'PUBLISHED')
    .single();

  if (error || !test) {
    throw Errors.notFound('Examination not found or not published');
  }

  // Check entitlement unless test is free, parent test series is free, or caller is ADMIN
  if (!test.is_free && userRole !== 'ADMIN') {
    let seriesIsFree = false;
    if (test.test_series_id) {
      const { data: parentSeries } = await supabaseAdmin
        .from('test_series')
        .select('id, is_free, status')
        .eq('id', test.test_series_id)
        .maybeSingle();
      seriesIsFree = Boolean(parentSeries?.status === 'PUBLISHED' && parentSeries?.is_free);
    }

    if (!seriesIsFree) {
      if (!test.test_series_id) {
        throw Errors.forbidden('Active test series enrollment is required to start this examination.');
      }
      const nowIso = new Date().toISOString();
      const { data: entitlement } = await supabaseAdmin
        .from('entitlements')
        .select('id')
        .eq('user_id', userId)
        .eq('product_type', 'TEST_SERIES')
        .eq('reference_id', test.test_series_id)
        .eq('status', 'ACTIVE')
        .gt('expires_at', nowIso)
        .maybeSingle();

      if (!entitlement) {
        throw Errors.forbidden('Active test series enrollment is required to start this examination.');
      }
    }
  }

  // Resume existing IN_PROGRESS attempt if not yet expired
  const { data: existingAttempt } = await supabaseAdmin
    .from('test_attempts')
    .select('*')
    .eq('user_id', userId)
    .eq('test_id', testId)
    .eq('status', 'IN_PROGRESS')
    .maybeSingle();

  if (existingAttempt) {
    if (new Date(existingAttempt.must_submit_by) > new Date()) {
      const { data: responses } = await supabaseAdmin
        .from('attempt_responses')
        .select('id, question_id, section_id, display_order, question_snapshot, selected_options, numerical_response, response_state, is_marked_for_review, time_spent_seconds')
        .eq('attempt_id', existingAttempt.id)
        .order('display_order', { ascending: true });

      return { attempt: existingAttempt, questions: responses ?? [] };
    }
    // Auto-finalize timed-out attempt before starting a fresh one
    await finalizeExamAttempt(existingAttempt.id, userId, true);
  }

  const { count: priorCount } = await supabaseAdmin
    .from('test_attempts')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('test_id', testId);

  const startedAt = new Date();
  const mustSubmitBy = new Date(startedAt.getTime() + test.duration_minutes * 60 * 1000);

  const { data: attempt, error: attErr } = await supabaseAdmin
    .from('test_attempts')
    .insert({
      test_id: testId,
      user_id: userId,
      attempt_number: (priorCount ?? 0) + 1,
      status: 'IN_PROGRESS',
      marking_scheme_snapshot: test.marking_scheme,
      started_at: startedAt.toISOString(),
      must_submit_by: mustSubmitBy.toISOString(),
    })
    .select('*')
    .single();

  if (attErr || !attempt) {
    throw new Error(`Failed to initialize test attempt: ${attErr?.message}`);
  }

  const { data: testQuestions } = await supabaseAdmin
    .from('test_questions')
    .select(`
      display_order,
      section_id,
      positive_marks_override,
      negative_marks_override,
      questions (
        id, subject_id, chapter_id, topic_id, question_type, difficulty, exam_target,
        prompt_text, diagram_url, positive_marks, negative_marks, version,
        question_options (id, option_key, option_text, image_url),
        question_answers (correct_option_keys, numerical_answer, numerical_tolerance),
        question_explanations (explanation_text, solution_image_url)
      )
    `)
    .eq('test_id', testId)
    .order('display_order', { ascending: true });

  const snapshotRows = (testQuestions ?? []).map((tq: Record<string, unknown>, idx: number) => {
    const q = Array.isArray(tq.questions) ? tq.questions[0] : (tq.questions as Record<string, unknown>);
    const ans = Array.isArray(q.question_answers) ? q.question_answers[0] : q.question_answers;
    const exp = Array.isArray(q.question_explanations) ? q.question_explanations[0] : q.question_explanations;

    const rawOptions = Array.isArray(q.question_options)
      ? (q.question_options as Array<{ id?: string; option_key: string; option_text: string; image_url?: string | null }>)
      : [];
    const normalizedOptions = rawOptions
      .map((o) => ({
        id: o.id,
        key: o.option_key,
        text: o.option_text,
        option_key: o.option_key,
        option_text: o.option_text,
        image_url: o.image_url ?? null,
      }))
      .sort((a, b) => a.key.localeCompare(b.key));

    // Public question snapshot sent to browser (NEVER contains answer key)
    const questionSnapshot = {
      id: q.id,
      subjectId: q.subject_id,
      chapterId: q.chapter_id,
      topicId: q.topic_id,
      questionType: q.question_type,
      difficulty: q.difficulty,
      promptText: q.prompt_text,
      diagramUrl: q.diagram_url,
      positiveMarks: tq.positive_marks_override ?? q.positive_marks,
      negativeMarks: tq.negative_marks_override ?? q.negative_marks,
      options: normalizedOptions,
    };

    // Server-only answer key snapshot for evaluation & post-submission review
    const answerKeySnapshot = {
      correctOptionKeys: ans?.correct_option_keys ?? [],
      numericalAnswer: ans?.numerical_answer ?? null,
      numericalTolerance: ans?.numerical_tolerance ?? 0.01,
      explanationText: exp?.explanation_text ?? '',
      solutionImageUrl: exp?.solution_image_url ?? null,
    };

    return {
      attempt_id: attempt.id,
      question_id: q.id,
      section_id: tq.section_id ?? null,
      display_order: (tq.display_order as number) || idx + 1,
      question_version: q.version ?? 1,
      question_snapshot: questionSnapshot,
      answer_key_snapshot: answerKeySnapshot,
      response_state: 'NOT_VISITED',
    };
  });

  if (snapshotRows.length > 0) {
    const { error: insertRespErr } = await supabaseAdmin.from('attempt_responses').insert(snapshotRows);
    if (insertRespErr) {
      throw new Error(`Failed to initialize attempt questions: ${insertRespErr.message}`);
    }
  }

  // Return strictly sanitized question list matching the exact snake_case shape used by resumed attempts & CBT UI
  const sanitizedQuestions = snapshotRows.map((row) => ({
    question_id: row.question_id,
    section_id: row.section_id,
    display_order: row.display_order,
    question_snapshot: row.question_snapshot,
    selected_options: [] as string[],
    numerical_response: null as number | null,
    response_state: row.response_state,
    is_marked_for_review: false,
    time_spent_seconds: 0,
  }));

  return { attempt, questions: sanitizedQuestions };
}

export async function saveAttemptAnswer(params: {
  attemptId: string;
  userId: string;
  questionId: string;
  selectedOptions: string[];
  numericalResponse?: number | null;
  isMarkedForReview: boolean;
  timeSpentDeltaSeconds: number;
}) {
  const { data: attempt } = await supabaseAdmin
    .from('test_attempts')
    .select('*')
    .eq('id', params.attemptId)
    .single();

  if (!attempt) {
    throw Errors.notFound('Attempt not found');
  }
  if (attempt.user_id !== params.userId) {
    throw Errors.forbidden('Attempt belongs to another student');
  }
  if (attempt.status !== 'IN_PROGRESS') {
    throw Errors.conflict('Cannot modify answers after examination submission');
  }

  const deadlineMs = new Date(attempt.must_submit_by).getTime() + GRACE_SECONDS * 1000;
  if (Date.now() > deadlineMs) {
    await finalizeExamAttempt(attempt.id, params.userId, true);
    throw Errors.conflict('Examination time limit has expired; your attempt has been auto-submitted.');
  }

  const hasAnswer =
    (params.selectedOptions && params.selectedOptions.length > 0) ||
    (params.numericalResponse !== null && params.numericalResponse !== undefined);

  let responseState = 'NOT_ANSWERED';
  if (hasAnswer && params.isMarkedForReview) responseState = 'ANSWERED_AND_MARKED';
  else if (hasAnswer) responseState = 'ANSWERED';
  else if (params.isMarkedForReview) responseState = 'MARKED_FOR_REVIEW';

  const safeDelta = Math.max(0, Math.min(3600, Math.floor(Number(params.timeSpentDeltaSeconds) || 0)));
  const { data: existingResp } = await supabaseAdmin
    .from('attempt_responses')
    .select('time_spent_seconds')
    .eq('attempt_id', params.attemptId)
    .eq('question_id', params.questionId)
    .maybeSingle();

  const nextTimeSpent = Number(existingResp?.time_spent_seconds || 0) + safeDelta;

  const { data: updated, error } = await supabaseAdmin
    .from('attempt_responses')
    .update({
      selected_options: params.selectedOptions ?? [],
      numerical_response: params.numericalResponse ?? null,
      is_marked_for_review: params.isMarkedForReview,
      response_state: responseState,
      time_spent_seconds: nextTimeSpent,
    })
    .eq('attempt_id', params.attemptId)
    .eq('question_id', params.questionId)
    .select('question_id, selected_options, numerical_response, is_marked_for_review, response_state, time_spent_seconds')
    .single();

  if (error || !updated) {
    throw Errors.notFound('Question not part of this attempt');
  }

  return updated;
}

export async function finalizeExamAttempt(attemptId: string, userId: string, isAutoSubmit = false) {
  const { data: attempt } = await supabaseAdmin
    .from('test_attempts')
    .select('*')
    .eq('id', attemptId)
    .single();

  if (!attempt) {
    throw Errors.notFound('Attempt not found');
  }
  if (attempt.user_id !== userId) {
    throw Errors.forbidden('Attempt belongs to another student');
  }

  // Idempotent: if already submitted, return existing result
  if (attempt.status !== 'IN_PROGRESS') {
    const { data: existingResult } = await supabaseAdmin
      .from('test_results')
      .select('*')
      .eq('attempt_id', attemptId)
      .single();
    return existingResult;
  }

  const { data: responses } = await supabaseAdmin
    .from('attempt_responses')
    .select('*')
    .eq('attempt_id', attemptId)
    .order('display_order', { ascending: true });

  const scheme = attempt.marking_scheme_snapshot as MarkingSchemeConfig;
  let totalScore = 0;
  let maxScore = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;

  const subjectMap = new Map<string, { subjectId: string; score: number; maxScore: number; correct: number; attempted: number }>();

  for (const row of responses ?? []) {
    const qSnap = row.question_snapshot as {
      subjectId: string;
      chapterId: string;
      topicId: string | null;
      questionType: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
      positiveMarks: number;
      negativeMarks: number;
    };
    const aSnap = row.answer_key_snapshot as {
      correctOptionKeys: string[];
      numericalAnswer: number | null;
      numericalTolerance: number;
    };

    const evalRes = evaluateQuestionResponse({
      questionType: qSnap.questionType,
      selectedOptions: row.selected_options ?? [],
      numericalResponse: row.numerical_response,
      correctOptionKeys: aSnap.correctOptionKeys ?? [],
      numericalAnswer: aSnap.numericalAnswer,
      numericalTolerance: aSnap.numericalTolerance ?? 0.01,
      positiveMarks: Number(qSnap.positiveMarks),
      negativeMarks: Number(qSnap.negativeMarks),
      markingScheme: scheme,
    });

    maxScore += Number(qSnap.positiveMarks);
    totalScore += evalRes.marksAwarded;
    if (evalRes.status === 'CORRECT') correctCount += 1;
    else if (evalRes.status === 'INCORRECT') incorrectCount += 1;
    else unattemptedCount += 1;

    const subEntry = subjectMap.get(qSnap.subjectId) ?? {
      subjectId: qSnap.subjectId,
      score: 0,
      maxScore: 0,
      correct: 0,
      attempted: 0,
    };
    subEntry.score += evalRes.marksAwarded;
    subEntry.maxScore += Number(qSnap.positiveMarks);
    if (evalRes.status !== 'UNATTEMPTED') {
      subEntry.attempted += 1;
      if (evalRes.status === 'CORRECT') subEntry.correct += 1;
    }
    subjectMap.set(qSnap.subjectId, subEntry);

    await supabaseAdmin
      .from('attempt_responses')
      .update({
        is_correct: evalRes.isCorrect,
        marks_awarded: evalRes.marksAwarded,
      })
      .eq('id', row.id);
  }

  const totalAttempted = correctCount + incorrectCount;
  const accuracyPercent = totalAttempted > 0 ? Number(((correctCount / totalAttempted) * 100).toFixed(2)) : 0;

  const subjectIds = Array.from(subjectMap.keys()).filter(Boolean);
  let subjectNameMap = new Map<string, string>();
  if (subjectIds.length > 0) {
    const { data: subjectRows } = await supabaseAdmin
      .from('subjects')
      .select('id, name')
      .in('id', subjectIds);
    subjectNameMap = new Map((subjectRows ?? []).map((s) => [s.id as string, s.name as string]));
  }

  const subjectBreakdown = Array.from(subjectMap.values()).map((s) => ({
    subjectId: s.subjectId,
    subjectName: subjectNameMap.get(s.subjectId) || s.subjectId,
    score: Number(s.score.toFixed(2)),
    maxScore: Number(s.maxScore.toFixed(2)),
    accuracyPercent: s.attempted > 0 ? Number(((s.correct / s.attempted) * 100).toFixed(2)) : 0,
  }));

  const nowIso = new Date().toISOString();
  const timeSpentSeconds = Math.max(
    1,
    Math.floor((Date.now() - new Date(attempt.started_at).getTime()) / 1000)
  );

  await supabaseAdmin
    .from('test_attempts')
    .update({
      status: isAutoSubmit ? 'AUTO_SUBMITTED' : 'SUBMITTED',
      submitted_at: nowIso,
      time_spent_seconds: timeSpentSeconds,
    })
    .eq('id', attemptId);

  const { data: result, error: resErr } = await supabaseAdmin
    .from('test_results')
    .upsert(
      {
        attempt_id: attemptId,
        test_id: attempt.test_id,
        user_id: userId,
        total_score: Number(totalScore.toFixed(2)),
        max_score: Number(maxScore.toFixed(2)),
        accuracy_percent: accuracyPercent,
        correct_count: correctCount,
        incorrect_count: incorrectCount,
        unattempted_count: unattemptedCount,
        subject_breakdown: subjectBreakdown,
      },
      { onConflict: 'attempt_id' }
    )
    .select('*')
    .single();

  if (resErr) {
    throw new Error(`Failed to persist test result: ${resErr.message}`);
  }

  // Aggregate & persist real schema-matching result_analytics rows (subject + chapter + topic)
  try {
    const topicBuckets = new Map<
      string,
      {
        subjectId: string;
        chapterId: string | null;
        topicId: string | null;
        attempted: number;
        correct: number;
        incorrect: number;
        timeSeconds: number;
      }
    >();

    for (const row of responses ?? []) {
      const qSnap = row.question_snapshot as {
        subjectId?: string;
        chapterId?: string | null;
        topicId?: string | null;
        questionType?: 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL';
      };
      if (!qSnap?.subjectId) continue;

      const hasAttempt =
        (Array.isArray(row.selected_options) && row.selected_options.length > 0) ||
        (row.numerical_response !== null && row.numerical_response !== undefined);
      if (!hasAttempt) continue;

      const chapterId = qSnap.chapterId ?? null;
      const topicId = qSnap.topicId ?? null;
      const bucketKey = `${qSnap.subjectId}|${chapterId ?? ''}|${topicId ?? ''}`;
      const bucket = topicBuckets.get(bucketKey) ?? {
        subjectId: qSnap.subjectId,
        chapterId,
        topicId,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        timeSeconds: 0,
      };
      bucket.attempted += 1;
      // Note: marks_awarded is updated per row right above during finalize
      const marks = Number(row.marks_awarded ?? 0);
      if (row.is_correct === true || marks > 0) {
        bucket.correct += 1;
      } else {
        bucket.incorrect += 1;
      }
      bucket.timeSeconds += Math.max(0, Math.round(Number(row.time_spent_seconds ?? 0)));
      topicBuckets.set(bucketKey, bucket);
    }

    for (const b of topicBuckets.values()) {
      let existingQuery = supabaseAdmin
        .from('result_analytics')
        .select('id, attempted_count, correct_count, incorrect_count, total_time_seconds')
        .eq('user_id', userId)
        .eq('subject_id', b.subjectId);
      existingQuery = b.chapterId ? existingQuery.eq('chapter_id', b.chapterId) : existingQuery.is('chapter_id', null);
      existingQuery = b.topicId ? existingQuery.eq('topic_id', b.topicId) : existingQuery.is('topic_id', null);

      const { data: existingRow } = await existingQuery.maybeSingle();
      if (existingRow) {
        await supabaseAdmin
          .from('result_analytics')
          .update({
            attempted_count: Number(existingRow.attempted_count || 0) + b.attempted,
            correct_count: Number(existingRow.correct_count || 0) + b.correct,
            incorrect_count: Number(existingRow.incorrect_count || 0) + b.incorrect,
            total_time_seconds: Number(existingRow.total_time_seconds || 0) + b.timeSeconds,
            updated_at: nowIso,
          })
          .eq('id', existingRow.id);
      } else {
        await supabaseAdmin.from('result_analytics').insert({
          user_id: userId,
          subject_id: b.subjectId,
          chapter_id: b.chapterId,
          topic_id: b.topicId,
          attempted_count: b.attempted,
          correct_count: b.correct,
          incorrect_count: b.incorrect,
          total_time_seconds: b.timeSeconds,
          updated_at: nowIso,
        });
      }
    }
  } catch {
    // Non-fatal analytics aggregation error must not fail exam submission
  }

  return result;
}
