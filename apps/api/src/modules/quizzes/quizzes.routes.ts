import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { submitQuizSchema } from '../../validators/exams.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { evaluateQuestionResponse } from '../../services/exam.service';

export const quizzesRouter = Router();

quizzesRouter.get('/', requireAuth, async (_req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('quizzes')
      .select('*, subjects(name), chapters(name)')
      .eq('status', 'PUBLISHED')
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});

// Returns quiz questions WITHOUT answer keys or explanations
quizzesRouter.post('/:id/start', requireAuth, async (req, res, next) => {
  try {
    const { data: quiz } = await supabaseAdmin
      .from('quizzes')
      .select('*')
      .eq('id', req.params.id)
      .eq('status', 'PUBLISHED')
      .single();

    if (!quiz) return next(Errors.notFound('Quiz not found'));

    const { data: rows } = await supabaseAdmin
      .from('quiz_questions')
      .select('display_order, questions(id, question_type, difficulty, prompt_text, diagram_url, positive_marks, negative_marks, question_options(id, option_key, option_text, image_url))')
      .eq('quiz_id', quiz.id)
      .order('display_order', { ascending: true });

    let questions = (rows ?? []).map((r) => (Array.isArray(r.questions) ? r.questions[0] : r.questions));
    if (quiz.shuffle_questions) {
      questions = questions.sort(() => Math.random() - 0.5);
    }

    return sendSuccess(res, { quiz, questions });
  } catch (err) {
    return next(err);
  }
});

// Evaluates quiz server-side and returns score + explanations post-submission
quizzesRouter.post('/:id/submit', requireAuth, validateBody(submitQuizSchema), async (req, res, next) => {
  try {
    const { data: quiz } = await supabaseAdmin
      .from('quizzes')
      .select('id, status')
      .eq('id', req.params.id)
      .eq('status', 'PUBLISHED')
      .maybeSingle();

    if (!quiz) return next(Errors.notFound('Quiz not found or not published'));

    const { data: rows } = await supabaseAdmin
      .from('quiz_questions')
      .select('questions(id, subject_id, chapter_id, topic_id, question_type, prompt_text, positive_marks, negative_marks, question_answers(correct_option_keys, numerical_answer, numerical_tolerance), question_explanations(explanation_text))')
      .eq('quiz_id', quiz.id);

    const responseMap = new Map<string, { selectedOptions: string[]; numericalResponse?: number | null }>(
      req.body.responses.map((r: { questionId: string; selectedOptions: string[]; numericalResponse?: number | null }) => [
        r.questionId,
        r,
      ])
    );

    const defaultScheme = {
      version: 1,
      singleMcq: { positive: 4, negative: 1 },
      multipleMcq: { positive: 4, negative: 2, partialPerOption: 1, allowPartial: true },
      numerical: { positive: 4, negative: 0, tolerance: 0.01 },
    };

    let totalScore = 0;
    let maxScore = 0;
    let correctCount = 0;
    let incorrectCount = 0;
    const review = [];

    for (const row of rows ?? []) {
      const q = Array.isArray(row.questions) ? row.questions[0] : (row.questions as Record<string, unknown>);
      const ans = Array.isArray(q.question_answers) ? q.question_answers[0] : q.question_answers;
      const exp = Array.isArray(q.question_explanations) ? q.question_explanations[0] : q.question_explanations;
      const userAns = responseMap.get(q.id as string);

      const evalRes = evaluateQuestionResponse({
        questionType: q.question_type as 'SINGLE_MCQ' | 'MULTIPLE_MCQ' | 'NUMERICAL',
        selectedOptions: userAns?.selectedOptions ?? [],
        numericalResponse: userAns?.numericalResponse ?? null,
        correctOptionKeys: ans?.correct_option_keys ?? [],
        numericalAnswer: ans?.numerical_answer ?? null,
        numericalTolerance: ans?.numerical_tolerance ?? 0.01,
        positiveMarks: Number(q.positive_marks),
        negativeMarks: Number(q.negative_marks),
        markingScheme: defaultScheme,
      });

      maxScore += Number(q.positive_marks);
      totalScore += evalRes.marksAwarded;
      if (evalRes.status === 'CORRECT') correctCount += 1;
      else if (evalRes.status === 'INCORRECT') incorrectCount += 1;

      review.push({
        questionId: q.id,
        promptText: q.prompt_text,
        selectedOptions: userAns?.selectedOptions ?? [],
        numericalResponse: userAns?.numericalResponse ?? null,
        correctOptionKeys: ans?.correct_option_keys ?? [],
        numericalAnswer: ans?.numerical_answer ?? null,
        explanationText: exp?.explanation_text ?? '',
        status: evalRes.status,
        marksAwarded: evalRes.marksAwarded,
      });
    }

    return sendSuccess(res, {
      quizId: req.params.id,
      totalScore,
      maxScore,
      correctCount,
      incorrectCount,
      review,
    });
  } catch (err) {
    return next(err);
  }
});
