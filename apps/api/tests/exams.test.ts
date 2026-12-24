import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';
import { evaluateQuestionResponse } from '../src/services/exam.service';

describe('Examination Engine & Answer Key Protection Tests (Scenarios 9, 10, 11)', () => {
  const app = createApp();
  const scheme = {
    version: 1,
    singleMcq: { positive: 4, negative: 1 },
    multipleMcq: { positive: 4, negative: 2, partialPerOption: 1, allowPartial: true },
    numerical: { positive: 4, negative: 0, tolerance: 0.01 },
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Evaluates Single MCQ, JEE Advanced Partial Multiple MCQ, and Numerical tolerance accurately', () => {
    const singleCorrect = evaluateQuestionResponse({
      questionType: 'SINGLE_MCQ',
      selectedOptions: ['A'],
      numericalResponse: null,
      correctOptionKeys: ['A'],
      numericalAnswer: null,
      numericalTolerance: 0.01,
      positiveMarks: 4,
      negativeMarks: 1,
      markingScheme: scheme,
    });
    expect(singleCorrect.marksAwarded).toBe(4);

    const multiPartial = evaluateQuestionResponse({
      questionType: 'MULTIPLE_MCQ',
      selectedOptions: ['A', 'B'],
      numericalResponse: null,
      correctOptionKeys: ['A', 'B', 'C'],
      numericalAnswer: null,
      numericalTolerance: 0.01,
      positiveMarks: 4,
      negativeMarks: 2,
      markingScheme: scheme,
    });
    expect(multiPartial.marksAwarded).toBe(2);

    const multiWithWrong = evaluateQuestionResponse({
      questionType: 'MULTIPLE_MCQ',
      selectedOptions: ['A', 'D'],
      numericalResponse: null,
      correctOptionKeys: ['A', 'B', 'C'],
      numericalAnswer: null,
      numericalTolerance: 0.01,
      positiveMarks: 4,
      negativeMarks: 2,
      markingScheme: scheme,
    });
    expect(multiWithWrong.marksAwarded).toBe(-2);

    const numericalOk = evaluateQuestionResponse({
      questionType: 'NUMERICAL',
      selectedOptions: [],
      numericalResponse: 1.005,
      correctOptionKeys: [],
      numericalAnswer: 1.0,
      numericalTolerance: 0.01,
      positiveMarks: 4,
      negativeMarks: 0,
      markingScheme: scheme,
    });
    expect(numericalOk.marksAwarded).toBe(4);
  });

  it('Scenario 9: Answer keys are strictly blocked while attempt is IN_PROGRESS', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'stu-1', role: 'STUDENT', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'test_attempts') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: '11111111-1111-4111-8111-111111111101', user_id: 'stu-1', status: 'IN_PROGRESS' },
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .get('/api/v1/results/attempts/11111111-1111-4111-8111-111111111101/result')
      .set('Authorization', 'Bearer student-jwt');

    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain('locked until the examination is submitted');
  });

  it('Scenario 11: Late answer modifications past must_submit_by are rejected', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'stu-1', role: 'STUDENT', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'test_attempts') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'att-expired',
                  test_id: 'test-1',
                  user_id: 'stu-1',
                  status: 'IN_PROGRESS',
                  started_at: new Date(Date.now() - 7200_000).toISOString(),
                  must_submit_by: new Date(Date.now() - 120_000).toISOString(),
                  marking_scheme_snapshot: scheme,
                },
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      }
      if (table === 'attempt_responses') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [] }),
            }),
          }),
        } as never;
      }
      if (table === 'test_results') {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'res-1', total_score: 0 } }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .patch('/api/v1/exams/attempts/att-expired/save-answer')
      .set('Authorization', 'Bearer student-jwt')
      .send({
        questionId: '77777777-7777-7777-7777-777777777701',
        selectedOptions: ['A'],
        isMarkedForReview: false,
      });

    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('time limit has expired');
  });
});
