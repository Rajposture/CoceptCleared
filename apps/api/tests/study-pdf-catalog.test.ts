import { describe, expect, it } from 'vitest';
import { filterStandaloneStudyPdfs } from '../src/services/study-pdf-catalog';

describe('filterStandaloneStudyPdfs', () => {
  it('excludes course-linked, course-only, and orphaned unpaid course PDFs while keeping standalone Master PDFs', () => {
    const notes = [
      { id: 'course-upload', is_course_only: true, is_free: false, product_id: null },
      { id: 'legacy-course-pdf', is_course_only: false, is_free: false, product_id: 'prod-1' },
      { id: 'orphan-deleted-course-pdf', is_free: false, product_id: null },
      { id: 'master-paid-pdf', is_free: false, product_id: 'prod-master-1' },
      { id: 'master-free-pdf', is_free: true, product_id: null },
    ];

    expect(filterStandaloneStudyPdfs(notes, new Set(['legacy-course-pdf']))).toEqual([
      { id: 'master-paid-pdf', is_free: false, product_id: 'prod-master-1' },
      { id: 'master-free-pdf', is_free: true, product_id: null },
    ]);
  });
});
