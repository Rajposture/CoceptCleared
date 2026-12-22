import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from '../src/config/supabase';
import { getAllCourseLinkedNoteIds } from '../src/services/course-links.service';

describe('Course PDF segregation links', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns all course-attached note IDs for exclusion from standalone Study PDFs', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  value: {
                    '00000000-0000-4000-8000-000000000001': ['00000000-0000-4000-8000-000000000002'],
                  },
                },
                error: null,
              }),
            }),
          }),
        }) as never
    );

    await expect(getAllCourseLinkedNoteIds()).resolves.toEqual(
      new Set(['00000000-0000-4000-8000-000000000002'])
    );
  });

  it('fails closed when the link map cannot be read instead of leaking course PDFs into Study PDFs', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: { message: 'database unavailable' } }),
            }),
          }),
        }) as never
    );

    await expect(getAllCourseLinkedNoteIds()).rejects.toThrow(
      'Failed to load course PDF links: database unavailable'
    );
  });
});
