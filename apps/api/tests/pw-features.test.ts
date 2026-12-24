import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';

describe('PW-Style Student Engagement Features (Stories, Bookmarks, Mistake Notebook)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function mockStudentAuth() {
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
      if (table === 'announcements') {
        return {
          select: () => ({
            is: () => ({
              lte: () => ({
                order: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [
                        {
                          id: '11111111-1111-4111-8111-111111111111',
                          title: 'MHT-CET Mock Live',
                          body: 'Attempt Mock 1 tonight!',
                          is_pinned: true,
                          publish_at: '2026-12-24T00:00:00Z',
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'test_attempts') {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({
                order: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });
  }

  it('serves global Story Circles publicly without leaking batch-private notices', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'announcements') {
        return {
          select: () => ({
            is: (col: string, val: unknown) => {
              expect(col).toBe('target_batch_id');
              expect(val).toBeNull();
              return {
                lte: () => ({
                  order: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: '11111111-1111-4111-8111-111111111111',
                            title: 'CET Update',
                            body: 'New formula PDF uploaded.',
                            is_pinned: true,
                            publish_at: '2026-12-24T00:00:00Z',
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              };
            },
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await request(app).get('/api/v1/notifications/stories');
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].title).toBe('CET Update');
  });

  it('validates bookmark type and UUID strictly on POST /notifications/bookmarks', async () => {
    mockStudentAuth();

    const invalidRes = await request(app)
      .post('/api/v1/notifications/bookmarks')
      .set('Authorization', 'Bearer stu-jwt')
      .send({ bookmarkType: 'INVALID', referenceId: 'not-a-uuid' });

    expect(invalidRes.status).toBe(422);
  });

  it('rejects invalid bookmark types on DELETE with proper error contract (success: false, HTTP 400)', async () => {
    mockStudentAuth();

    const badDelete = await request(app)
      .delete('/api/v1/notifications/bookmarks/BADTYPE/11111111-1111-4111-8111-111111111111')
      .set('Authorization', 'Bearer stu-jwt');

    expect(badDelete.status).toBe(400);
    expect(badDelete.body.success).toBe(false);
  });

  it('requires auth for GET /results/mistakes and scopes cleanly to submitted attempts', async () => {
    const unauth = await request(app).get('/api/v1/results/mistakes');
    expect(unauth.status).toBe(401);

    mockStudentAuth();
    const res = await request(app)
      .get('/api/v1/results/mistakes')
      .set('Authorization', 'Bearer stu-jwt');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
});
