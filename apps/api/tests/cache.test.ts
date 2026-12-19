import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';
import { clearPublicCatalogCache } from '../src/middleware/cache';

describe('Public Response Cache & ETag Offloading', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    clearPublicCatalogCache();
  });

  it('caches GET /api/v1/academics/exam-categories and serves ETag 304 without re-querying Supabase', async () => {
    const fromSpy = vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'exam_categories') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 'cat-1', name: 'JEE', slug: 'jee' }],
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const first = await request(app).get('/api/v1/academics/exam-categories');
    expect(first.status).toBe(200);
    expect(first.headers['x-cache']).toBe('MISS');
    expect(first.headers.etag).toBeTruthy();

    const second = await request(app).get('/api/v1/academics/exam-categories');
    expect(second.status).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');

    const third = await request(app)
      .get('/api/v1/academics/exam-categories')
      .set('If-None-Match', first.headers.etag);
    expect(third.status).toBe(304);
    expect(fromSpy).toHaveBeenCalledTimes(1);
  });
});
