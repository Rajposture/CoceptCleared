import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { requireRole } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { bulkImportQuestionsSchema, createQuestionSchema } from '../../validators/questions.schema';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { buildPaginationMeta, parsePagination } from '../../utils/pagination';
import { recordAuditLog } from '../../utils/audit';
import { sanitizeSearchQuery } from '../../utils/sanitize';

export const questionBankRouter = Router();

// Strictly ADMIN-only: students never query raw question bank with answer keys
questionBankRouter.get('/', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    const { page, limit, from, to } = parsePagination(req.query);
    let query = supabaseAdmin
      .from('questions')
      .select(
        '*, subjects(name), chapters(name), question_options(*), question_answers(*), question_explanations(*), question_tags(tag)',
        { count: 'exact' }
      )
      .eq('is_active', true);

    if (req.query.subjectId) query = query.eq('subject_id', String(req.query.subjectId));
    if (req.query.chapterId) query = query.eq('chapter_id', String(req.query.chapterId));
    if (req.query.difficulty) query = query.eq('difficulty', String(req.query.difficulty));
    if (req.query.examTarget) query = query.eq('exam_target', String(req.query.examTarget));
    const cleanSearch = sanitizeSearchQuery(req.query.search);
    if (cleanSearch) query = query.ilike('prompt_text', `%${cleanSearch}%`);

    const { data, count } = await query.order('created_at', { ascending: false }).range(from, to);
    return sendSuccess(res, data ?? [], undefined, 200, buildPaginationMeta(page, limit, count ?? 0));
  } catch (err) {
    return next(err);
  }
});

questionBankRouter.post('/', requireAuth, requireRole('ADMIN'), validateBody(createQuestionSchema), async (req, res, next) => {
  try {
    const body = req.body;
    const { data: question, error } = await supabaseAdmin
      .from('questions')
      .insert({
        subject_id: body.subjectId,
        chapter_id: body.chapterId,
        topic_id: body.topicId ?? null,
        question_type: body.questionType,
        difficulty: body.difficulty,
        exam_target: body.examTarget,
        prompt_text: body.promptText,
        diagram_url: body.diagramUrl ?? null,
        positive_marks: body.positiveMarks,
        negative_marks: body.negativeMarks,
        created_by: req.user!.id,
      })
      .select('*')
      .single();

    if (error || !question) return next(error);

    if (body.options.length > 0) {
      await supabaseAdmin.from('question_options').insert(
        body.options.map((o: { optionKey: string; optionText: string; imageUrl?: string | null }) => ({
          question_id: question.id,
          option_key: o.optionKey,
          option_text: o.optionText,
          image_url: o.imageUrl ?? null,
        }))
      );
    }

    await supabaseAdmin.from('question_answers').insert({
      question_id: question.id,
      correct_option_keys: body.correctOptionKeys,
      numerical_answer: body.numericalAnswer ?? null,
      numerical_tolerance: body.numericalTolerance,
    });

    await supabaseAdmin.from('question_explanations').insert({
      question_id: question.id,
      explanation_text: body.explanationText,
    });

    if (body.tags.length > 0) {
      await supabaseAdmin.from('question_tags').insert(
        body.tags.map((tag: string) => ({ question_id: question.id, tag: tag.trim().toLowerCase() }))
      );
    }

    await recordAuditLog({
      actorId: req.user!.id,
      actorRole: 'ADMIN',
      action: 'QUESTION_CREATED',
      entityType: 'QUESTION',
      entityId: question.id,
    });

    return sendSuccess(res, question, 'Question added to bank', 201);
  } catch (err) {
    return next(err);
  }
});

questionBankRouter.post(
  '/bulk-import',
  requireAuth,
  requireRole('ADMIN'),
  validateBody(bulkImportQuestionsSchema),
  async (req, res, next) => {
    try {
      let imported = 0;
      for (const item of req.body.questions) {
        const { data: q } = await supabaseAdmin
          .from('questions')
          .insert({
            subject_id: item.subjectId,
            chapter_id: item.chapterId,
            topic_id: item.topicId ?? null,
            question_type: item.questionType,
            difficulty: item.difficulty,
            exam_target: item.examTarget,
            prompt_text: item.promptText,
            positive_marks: item.positiveMarks,
            negative_marks: item.negativeMarks,
            created_by: req.user!.id,
          })
          .select('id')
          .single();

        if (q) {
          if (item.options.length > 0) {
            await supabaseAdmin.from('question_options').insert(
              item.options.map((o: { optionKey: string; optionText: string }) => ({
                question_id: q.id,
                option_key: o.optionKey,
                option_text: o.optionText,
              }))
            );
          }
          await supabaseAdmin.from('question_answers').insert({
            question_id: q.id,
            correct_option_keys: item.correctOptionKeys,
            numerical_answer: item.numericalAnswer ?? null,
            numerical_tolerance: item.numericalTolerance,
          });
          await supabaseAdmin.from('question_explanations').insert({
            question_id: q.id,
            explanation_text: item.explanationText,
          });
          imported += 1;
        }
      }

      return sendSuccess(res, { importedCount: imported }, `Imported ${imported} questions`, 201);
    } catch (err) {
      return next(err);
    }
  }
);
