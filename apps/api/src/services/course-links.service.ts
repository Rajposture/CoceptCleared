import { supabaseAdmin } from '../config/supabase';

const COURSE_PDF_LINKS_KEY = 'course_pdf_links';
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

export async function getCoursePdfLinkMap(): Promise<CoursePdfLinkMap> {
  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', COURSE_PDF_LINKS_KEY)
    .maybeSingle();

  if (error) throw new Error(`Failed to load course PDF links: ${error.message}`);
  return normalizeLinkMap(data?.value);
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

export async function getNoteIdsForCourse(courseId: string): Promise<string[]> {
  const map = await getCoursePdfLinkMap();
  return map[courseId] ?? [];
}

/**
 * Returns the Set of EVERY noteId currently attached to any course.
 * Used to strictly segregate Course-only PDFs from the standalone Study PDFs (Master PDFs) catalog.
 */
export async function getAllCourseLinkedNoteIds(): Promise<Set<string>> {
  const map = await getCoursePdfLinkMap();
  const all = new Set<string>();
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

export async function removeCourseFromLinks(courseId: string, updatedBy?: string | null): Promise<void> {
  const map = await getCoursePdfLinkMap();
  if (courseId in map) {
    delete map[courseId];
    await saveCoursePdfLinkMap(map, updatedBy);
  }
}
