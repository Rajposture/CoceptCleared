import { supabaseAdmin } from '../config/supabase';

const COURSE_PDF_LINKS_KEY = 'course_pdf_links';
const COURSE_ONLY_NOTE_IDS_KEY = 'course_only_note_ids';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type CoursePdfLinkMap = Record<string, string[]>;

function normalizeLinkMap(raw: unknown): CoursePdfLinkMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: CoursePdfLinkMap = {};
  for (const [courseId, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!UUID_RE.test(courseId) || !Array.isArray(value)) continue;
    const uniqueNoteIds = Array.from(
      new Set(value.filter((item): item is string => typeof item === 'string' && UUID_RE.test(item)))
    );
    if (uniqueNoteIds.length > 0) {
      result[courseId] = uniqueNoteIds;
    }
  }
  return result;
}

function normalizeUuidArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(
    new Set(raw.filter((item): item is string => typeof item === 'string' && UUID_RE.test(item)))
  );
}

export async function getCoursePdfLinkMap(): Promise<CoursePdfLinkMap> {
  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', COURSE_PDF_LINKS_KEY)
    .maybeSingle();

  if (error) throw new Error(`Failed to load course PDF links: ${error.message}`);
  return normalizeLinkMap(data?.value);
}

export async function getCourseOnlyNoteIds(): Promise<Set<string>> {
  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', COURSE_ONLY_NOTE_IDS_KEY)
    .maybeSingle();

  if (error) throw new Error(`Failed to load course-only PDF registry: ${error.message}`);
  return new Set(normalizeUuidArray(data?.value));
}

async function saveCoursePdfLinkMap(map: CoursePdfLinkMap, updatedBy?: string | null): Promise<void> {
  const { error } = await supabaseAdmin.from('platform_settings').upsert(
    {
      key: COURSE_PDF_LINKS_KEY,
      value: map,
      description: 'Explicit mapping of Course IDs to attached Study PDF Note IDs',
      updated_by: updatedBy ?? null,
    },
    { onConflict: 'key' }
  );
  if (error) throw error;
}

async function saveCourseOnlyNoteIds(ids: Iterable<string>, updatedBy?: string | null): Promise<void> {
  const normalized = normalizeUuidArray(Array.from(ids));
  const { error } = await supabaseAdmin.from('platform_settings').upsert(
    {
      key: COURSE_ONLY_NOTE_IDS_KEY,
      value: normalized,
      description: 'Permanent registry of Note IDs uploaded for or attached exclusively to Courses',
      updated_by: updatedBy ?? null,
    },
    { onConflict: 'key' }
  );
  if (error) throw error;
}

export async function markNotesAsCourseOnly(noteIds: string[], updatedBy?: string | null): Promise<void> {
  const valid = normalizeUuidArray(noteIds);
  if (valid.length === 0) return;
  const existing = await getCourseOnlyNoteIds();
  let changed = false;
  for (const id of valid) {
    if (!existing.has(id)) {
      existing.add(id);
      changed = true;
    }
  }
  if (changed) {
    await saveCourseOnlyNoteIds(existing, updatedBy);
  }
}

export async function getNoteIdsForCourse(courseId: string): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  return map[courseId] ?? [];
}

/**
 * Returns the Set of EVERY noteId currently attached to any course OR permanently marked course-only.
 * Used to strictly segregate Course PDFs out of the standalone Study PDFs / Master PDFs catalog.
 */
export async function getAllCourseLinkedNoteIds(): Promise<Set<string>> {
  const [map, courseOnly] = await Promise.all([getCoursePdfLinkMap(), getCourseOnlyNoteIds()]);
  const all = new Set<string>(courseOnly);
  for (const noteIds of Object.values(map)) {
    for (const id of noteIds) all.add(id);
  }
  return all;
}

export async function getCourseIdsForNote(noteId: string): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  const matched: string[] = [];
  for (const [courseId, noteIds] of Object.entries(map)) {
    if (noteIds.includes(noteId)) matched.push(courseId);
  }
  return matched;
}

export async function attachNoteToCourse(
  courseId: string,
  noteId: string,
  updatedBy?: string | null
): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  const current = map[courseId] ?? [];
  if (!current.includes(noteId)) {
    map[courseId] = [noteId, ...current];
    await saveCoursePdfLinkMap(map, updatedBy);
  }
  await markNotesAsCourseOnly([noteId], updatedBy);
  return map[courseId];
}

export async function detachNoteFromCourse(
  courseId: string,
  noteId: string,
  updatedBy?: string | null
): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  const current = map[courseId] ?? [];
  const next = current.filter((id) => id !== noteId);
  if (next.length === 0) {
    delete map[courseId];
  } else {
    map[courseId] = next;
  }
  await saveCoursePdfLinkMap(map, updatedBy);
  return next;
}

export async function removeNoteFromAllCourses(noteId: string, updatedBy?: string | null): Promise<void> {
  const map = await getCoursePdfLinkMap();
  let changed = false;
  for (const [courseId, noteIds] of Object.entries(map)) {
    if (noteIds.includes(noteId)) {
      changed = true;
      const next = noteIds.filter((id) => id !== noteId);
      if (next.length === 0) delete map[courseId];
      else map[courseId] = next;
    }
  }
  if (changed) {
    await saveCoursePdfLinkMap(map, updatedBy);
  }
}

/**
 * Removes a deleted course from `course_pdf_links`, ensures its PDFs stay marked course-only,
 * and returns the note IDs that belonged EXCLUSIVELY to that course so the caller can archive them.
 */
export async function removeCourseFromLinks(courseId: string, updatedBy?: string | null): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  const detachedNoteIds = map[courseId] ?? [];
  if (courseId in map) {
    delete map[courseId];
    await saveCoursePdfLinkMap(map, updatedBy);
  }

  if (detachedNoteIds.length === 0) return [];

  // Keep detached course PDFs permanently marked course-only so they can never leak into Study PDFs
  await markNotesAsCourseOnly(detachedNoteIds, updatedBy);

  const stillLinkedElsewhere = new Set<string>();
  for (const noteIds of Object.values(map)) {
    for (const id of noteIds) stillLinkedElsewhere.add(id);
  }

  return detachedNoteIds.filter((id) => !stillLinkedElsewhere.has(id));
}
