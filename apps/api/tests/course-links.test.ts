import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from '../src/config/supabase';
import { getAllCourseLinkedNoteIds, removeCourseFromLinks } from '../src/services/course-links.service';

describe('Course PDF segregation links', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the union of course-attached note IDs and permanently registered course-only note IDs', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: (_col: string, key: string) => ({
              maybeSingle: async () => ({
                data:
                  key === 'course_pdf_links'
                    ? {
                        value: {
                          '00000000-0000-4000-8000-000000000001': ['00000000-0000-4000-8000-000000000002'],
                        },
                      }
                    : {
                        value: ['00000000-0000-4000-8000-000000000003'],
                      },
                error: null,
              }),
            }),
          }),
        }) as never
    );

    await expect(getAllCourseLinkedNoteIds()).resolves.toEqual(
      new Set(['00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003'])
    );
  });

  it('returns exclusive note IDs when a course is deleted so they can be archived instead of leaking into Study PDFs', async () => {
    const upserts: Array<{ key: string; value: unknown }> = [];
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: (_col: string, key: string) => ({
              maybeSingle: async () => ({
                data:
                  key === 'course_pdf_links'
                    ? {
                        value: {
                          '00000000-0000-4000-8000-000000000001': [
                            '00000000-0000-4000-8000-000000000010',
                            '00000000-0000-4000-8000-000000000011',
                          ],
                          '00000000-0000-4000-8000-000000000002': ['00000000-0000-4000-8000-000000000011'],
                        },
                      }
                    : { value: [] },
                error: null,
              }),
            }),
          }),
          upsert: async (row: { key: string; value: unknown }) => {
            upserts.push({ key: row.key, value: row.value });
            return { error: null };
          },
        }) as never
    );

    const exclusive = await removeCourseFromLinks('00000000-0000-4000-8000-000000000001', 'admin-1');
    expect(exclusive).toEqual(['00000000-0000-4000-8000-000000000010']);
    expect(upserts.find((u) => u.key === 'course_only_note_ids')?.value).toEqual([
      '00000000-0000-4000-8000-000000000010',
      '00000000-0000-4000-8000-000000000011',
    ]);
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
