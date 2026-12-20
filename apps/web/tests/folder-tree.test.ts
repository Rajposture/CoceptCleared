import { describe, expect, it } from 'vitest';
import {
  buildChapterFolders,
  buildClassFolders,
  buildEntitlementLookup,
  buildSubjectFolders,
  getBaseSubjectName,
  getChapterPdfs,
  getClassFolderName,
  getEntitlementTargetHref,
  partitionStandaloneAndFolderNotes,
  searchFolderNotes,
  type FolderNoteInput,
  type PurchaseEntitlementRow,
} from '../src/lib/folder-tree';

const SAMPLE_NOTES: FolderNoteInput[] = [
  {
    id: 'note-1',
    product_id: 'prod-note-1',
    title: 'LIMITS Combined.pdf',
    summary: 'Complete Limits lecture notes',
    is_free: false,
    access_mode: 'WATERMARKED_DOWNLOAD',
    page_count: 24,
    current_version: 1,
    academic_programmes: { name: 'Class 11 HSC + MHT-CET Foundation', class_level: 'CLASS_11' },
    subjects: { name: 'Mathematics (Class 11)', code: 'MATH-11' },
    chapters: { name: 'Limits' },
    products: { id: 'prod-note-1', price_inr: 99, mrp_inr: 199 },
  },
  {
    id: 'note-2',
    product_id: 'prod-note-2',
    title: 'LIMITS LEC 1.pdf',
    summary: 'Standard limits & L-Hopital',
    is_free: true,
    access_mode: 'VIEW_ONLY',
    page_count: 10,
    current_version: 1,
    academic_programmes: { name: 'Class 11 HSC + MHT-CET Foundation', class_level: 'CLASS_11' },
    subjects: { name: 'Mathematics (Class 11)', code: 'MATH-11' },
    chapters: { name: 'Limits' },
    products: null,
  },
  {
    id: 'note-3',
    product_id: 'prod-note-3',
    title: 'Complex Numbers Formula Sheet.pdf',
    summary: 'Argand plane & De Moivre',
    is_free: true,
    access_mode: 'WATERMARKED_DOWNLOAD',
    page_count: 8,
    current_version: 1,
    academic_programmes: { name: 'Class 11 HSC + MHT-CET Foundation', class_level: 'CLASS_11' },
    subjects: { name: 'Mathematics (Class 11)', code: 'MATH-11' },
    chapters: { name: 'Complex Numbers' },
    products: null,
  },
  {
    id: 'note-4',
    product_id: 'prod-note-4',
    title: 'Vectors & 3D CET PYQs.pdf',
    summary: 'Class 12 MHT-CET past questions',
    is_free: false,
    access_mode: 'WATERMARKED_DOWNLOAD',
    page_count: 32,
    current_version: 1,
    academic_programmes: { name: 'Class 12 HSC + MHT-CET Target', class_level: 'CLASS_12' },
    subjects: { name: 'Mathematics (Class 12)', code: 'MATH-12' },
    chapters: { name: 'Vectors & 3D Geometry' },
    products: { id: 'prod-note-4', price_inr: 149, mrp_inr: 249 },
  },
  {
    id: 'note-5',
    product_id: null,
    title: 'Rotational Dynamics Quick Revision.pdf',
    summary: null,
    is_free: true,
    access_mode: 'WATERMARKED_DOWNLOAD',
    page_count: 14,
    current_version: 1,
    academic_programmes: { name: 'Class 12 HSC + MHT-CET Target', class_level: 'CLASS_12' },
    subjects: { name: 'Physics (Class 12)', code: 'PHY-12' },
    chapters: null,
    products: null,
  },
];

describe('Folder Drill-Down Tree (Subject -> Class -> Chapter -> PDFs)', () => {
  it('merges Class 11 and Class 12 variants under a single top-level Subject folder', () => {
    expect(getBaseSubjectName({ subjects: { name: 'Mathematics (Class 11)' } })).toBe('Mathematics');
    expect(getBaseSubjectName({ subjects: { name: 'Mathematics (Class 12)' } })).toBe('Mathematics');
    expect(getBaseSubjectName({ subjects: { name: 'Physics - Class 12' } })).toBe('Physics');

    const subjects = buildSubjectFolders(SAMPLE_NOTES);
    expect(subjects.map((s) => s.name)).toEqual(['Mathematics', 'Physics']);
    expect(subjects[0]).toEqual({ name: 'Mathematics', files: 4, chapterCount: 3, classCount: 2 });
    expect(subjects[1]).toEqual({ name: 'Physics', files: 1, chapterCount: 1, classCount: 1 });
  });

  it('orders Class 12 ahead of Class 11 within a subject and drills cleanly to chapters and PDFs', () => {
    const classes = buildClassFolders(SAMPLE_NOTES, 'Mathematics');
    expect(classes.map((c) => c.name)).toEqual(['Class 12 (HSC + MHT-CET)', 'Class 11 (HSC + MHT-CET)']);
    expect(classes[0]).toEqual({ name: 'Class 12 (HSC + MHT-CET)', files: 1, chapterCount: 1 });
    expect(classes[1]).toEqual({ name: 'Class 11 (HSC + MHT-CET)', files: 3, chapterCount: 2 });

    const chapters = buildChapterFolders(SAMPLE_NOTES, 'Mathematics', 'Class 11 (HSC + MHT-CET)');
    expect(chapters).toEqual([
      { name: 'Complex Numbers', files: 1 },
      { name: 'Limits', files: 2 },
    ]);

    const pdfs = getChapterPdfs(SAMPLE_NOTES, 'Mathematics', 'Class 11 (HSC + MHT-CET)', 'Limits');
    expect(pdfs.map((p) => p.title)).toEqual(['LIMITS Combined.pdf', 'LIMITS LEC 1.pdf']);
  });

  it('falls back gracefully when a note has no chapter assigned and supports instant search', () => {
    expect(getClassFolderName(SAMPLE_NOTES[4])).toBe('Class 12 (HSC + MHT-CET)');
    const physChapters = buildChapterFolders(SAMPLE_NOTES, 'Physics', 'Class 12 (HSC + MHT-CET)');
    expect(physChapters).toEqual([{ name: 'Chapter & Lecture PDFs', files: 1 }]);

    expect(searchFolderNotes(SAMPLE_NOTES, 'limits').map((n) => n.id)).toEqual(['note-1', 'note-2']);
    expect(searchFolderNotes(SAMPLE_NOTES, 'vectors').map((n) => n.id)).toEqual(['note-4']);
    expect(searchFolderNotes(SAMPLE_NOTES, 'physics').map((n) => n.id)).toEqual(['note-5']);
  });

  it('partitions separately published standalone PDFs outside folders while keeping chapter PDFs in folders', () => {
    const { standaloneNotes, folderNotes } = partitionStandaloneAndFolderNotes(SAMPLE_NOTES);
    expect(standaloneNotes.map((n) => n.id)).toEqual(['note-5']);
    expect(folderNotes.map((n) => n.id)).toEqual(['note-1', 'note-2', 'note-3', 'note-4']);
  });
});

describe('Entitlement Lookup & Viewer Routing', () => {
  const now = Date.parse('2026-12-19T12:00:00Z');
  const entitlements: PurchaseEntitlementRow[] = [
    {
      id: 'ent-1',
      purchase_id: 'pur-note-1',
      product_id: 'prod-note-1',
      entitlement_type: 'NOTE_ACCESS',
      status: 'ACTIVE',
      expires_at: '2027-06-01T00:00:00Z',
      products: { id: 'prod-note-1', title: 'LIMITS Combined.pdf', product_type: 'NOTE', reference_id: 'note-1' },
    },
    {
      id: 'ent-2',
      purchase_id: 'pur-course-1',
      product_id: 'prod-course-1',
      entitlement_type: 'COURSE_ACCESS',
      status: 'ACTIVE',
      expires_at: '2027-06-01T00:00:00Z',
      products: { id: 'prod-course-1', title: 'Toppers PCM MHT-CET', product_type: 'COURSE', reference_id: 'course-1' },
    },
    {
      id: 'ent-expired',
      purchase_id: 'pur-note-4',
      product_id: 'prod-note-4',
      entitlement_type: 'NOTE_ACCESS',
      status: 'ACTIVE',
      expires_at: '2026-01-01T00:00:00Z',
      products: { id: 'prod-note-4', title: 'Expired PDF', product_type: 'NOTE', reference_id: 'note-4' },
    },
  ];

  it('maps active note purchases to purchase_id for /viewer/[purchaseId] and ignores expired rows', () => {
    const lookup = buildEntitlementLookup(entitlements, now);
    expect(lookup.notePurchaseByKey['note-1']).toBe('pur-note-1');
    expect(lookup.notePurchaseByKey['prod:prod-note-1']).toBe('pur-note-1');
    expect(lookup.notePurchaseByKey['note-4']).toBeUndefined();
    expect(lookup.ownedCourseKeys.has('course-1')).toBe(true);
    expect(lookup.ownedCourseKeys.has('prod:prod-course-1')).toBe(true);
  });

  it('resolves Start Learning target routes accurately for courses, notes, and test series', () => {
    expect(getEntitlementTargetHref(entitlements[0])).toBe('/viewer/pur-note-1');
    expect(getEntitlementTargetHref(entitlements[1])).toBe('/courses/course-1');
    expect(
      getEntitlementTargetHref({
        id: 'ent-3',
        purchase_id: 'pur-ts-1',
        product_id: 'prod-ts-1',
        status: 'ACTIVE',
        products: { title: 'MHT-CET Mocks', product_type: 'TEST_SERIES', reference_id: 'ts-1' },
      })
    ).toBe('/tests');
  });
});
