export interface StudyPdfCatalogEntry {
  id: string;
  is_free?: boolean | null;
  product_id?: string | null;
  is_course_only?: boolean | null;
}

/**
 * Strictly retains ONLY standalone Master PDFs published via the Master Study PDFs studio.
 * Excludes:
 *  1. Any note explicitly marked `is_course_only === true`
 *  2. Any note currently attached to a course OR registered in `course_only_note_ids`
 *  3. Any paid note with `product_id === null` (course-exclusive attachment without a standalone store product)
 */
export function filterStandaloneStudyPdfs<T extends StudyPdfCatalogEntry>(
  notes: readonly T[],
  courseExclusiveNoteIds: ReadonlySet<string>
): T[] {
  return notes.filter((note) => {
    if (note.is_course_only === true) return false;
    if (courseExclusiveNoteIds.has(note.id)) return false;
    if (note.is_free === false && !note.product_id) return false;
    return true;
  });
}
