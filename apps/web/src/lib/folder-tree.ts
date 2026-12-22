export interface FolderNoteInput {
  id: string;
  product_id: string | null;
  chapter_id?: string | null;
  title: string;
  summary?: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  access_mode: 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';
  page_count: number;
  current_version: number;
  academic_programmes?: { name: string; class_level?: string | null } | null;
  subjects?: { name: string; code?: string | null } | null;
  chapters?: { name: string } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

/**
 * Splits notes into:
 * - standaloneNotes: separately published PDFs without a chapter folder (shown directly on /notes, NOT inside folders)
 * - folderNotes: chapter-assigned PDFs organized under Subject -> Class -> Chapter folders
 */
export function partitionStandaloneAndFolderNotes<T extends FolderNoteInput>(notes: T[]): {
  standaloneNotes: T[];
  folderNotes: T[];
} {
  const standaloneNotes: T[] = [];
  const folderNotes: T[] = [];
  for (const n of notes) {
    if (n.chapter_id || n.chapters?.name?.trim()) {
      folderNotes.push(n);
    } else {
      standaloneNotes.push(n);
    }
  }
  return { standaloneNotes, folderNotes };
}

export interface PurchaseEntitlementRow {
  id: string;
  purchase_id: string;
  product_id: string;
  product_type?: string;
  reference_id?: string | null;
  entitlement_type?: string;
  status: string;
  expires_at?: string | null;
  products?: {
    id?: string;
    title: string;
    product_type: string;
    reference_id?: string | null;
  } | null;
}

/**
 * Normalizes subjects like "Physics (Class 11)" and "Physics (Class 12)" into
 * a single clean top-level Subject folder ("Physics"), so students drill down
 * cleanly: Subject -> Class (11th / 12th) -> Chapter -> PDFs.
 */
export function getBaseSubjectName(note: Pick<FolderNoteInput, 'subjects'>): string {
  const raw = note.subjects?.name?.trim();
  if (!raw) return 'MHT-CET General';
  const cleaned = raw
    .replace(/\s*\((?:class\s*)?(?:11|12|xi|xii|dropper|repeater)[^)]*\)/gi, '')
    .replace(/\s*[-–—]\s*(?:class\s*)?(?:11|12|xi|xii)\b/gi, '')
    .trim();
  return cleaned || raw;
}

export function getClassFolderName(
  note: Pick<FolderNoteInput, 'academic_programmes' | 'subjects'>
): string {
  const level = (note.academic_programmes?.class_level || '').toUpperCase();
  const progName = (note.academic_programmes?.name || '').toLowerCase();
  const subjName = (note.subjects?.name || '').toLowerCase();

  if (level === 'CLASS_12' || /\b12\b|xii/.test(subjName) || /\b12\b|xii/.test(progName)) {
    return 'Class 12 (HSC + MHT-CET)';
  }
  if (level === 'CLASS_11' || /\b11\b|xi(?!i)/.test(subjName) || /\b11\b|xi(?!i)/.test(progName)) {
    return 'Class 11 (HSC + MHT-CET)';
  }
  if (level === 'DROPPER' || progName.includes('drop') || progName.includes('repeat')) {
    return 'MHT-CET Repeater / Crash';
  }
  if (level === 'FOUNDATION') {
    return 'Foundation Notes';
  }
  return 'MHT-CET Core Notes';
}

export function getChapterFolderName(note: Pick<FolderNoteInput, 'chapters'>): string {
  return note.chapters?.name?.trim() || 'Chapter & Lecture PDFs';
}

export interface SubjectFolderSummary {
  name: string;
  files: number;
  chapterCount: number;
  classCount: number;
}

export function buildSubjectFolders<T extends FolderNoteInput>(notes: T[]): SubjectFolderSummary[] {
  const map = new Map<string, { files: number; chapters: Set<string>; classes: Set<string> }>();
  for (const n of notes) {
    const subj = getBaseSubjectName(n);
    const entry = map.get(subj) || { files: 0, chapters: new Set<string>(), classes: new Set<string>() };
    entry.files += 1;
    entry.chapters.add(getChapterFolderName(n));
    entry.classes.add(getClassFolderName(n));
    map.set(subj, entry);
  }
  return Array.from(map.entries())
    .map(([name, meta]) => ({
      name,
      files: meta.files,
      chapterCount: meta.chapters.size,
      classCount: meta.classes.size,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface ClassFolderSummary {
  name: string;
  files: number;
  chapterCount: number;
}

export function buildClassFolders<T extends FolderNoteInput>(
  notes: T[],
  subject: string
): ClassFolderSummary[] {
  const map = new Map<string, { files: number; chapters: Set<string> }>();
  for (const n of notes) {
    if (getBaseSubjectName(n) !== subject) continue;
    const cls = getClassFolderName(n);
    const entry = map.get(cls) || { files: 0, chapters: new Set<string>() };
    entry.files += 1;
    entry.chapters.add(getChapterFolderName(n));
    map.set(cls, entry);
  }
  return Array.from(map.entries())
    .map(([name, meta]) => ({
      name,
      files: meta.files,
      chapterCount: meta.chapters.size,
    }))
    .sort((a, b) => {
      // Put Class 12 first (80% MHT-CET weightage), then Class 11, then others
      if (a.name.startsWith('Class 12') && !b.name.startsWith('Class 12')) return -1;
      if (!a.name.startsWith('Class 12') && b.name.startsWith('Class 12')) return 1;
      if (a.name.startsWith('Class 11') && !b.name.startsWith('Class 11')) return -1;
      if (!a.name.startsWith('Class 11') && b.name.startsWith('Class 11')) return 1;
      return a.name.localeCompare(b.name);
    });
}

export interface ChapterFolderSummary {
  name: string;
  files: number;
}

export function buildChapterFolders<T extends FolderNoteInput>(
  notes: T[],
  subject: string,
  classFolder: string
): ChapterFolderSummary[] {
  const map = new Map<string, number>();
  for (const n of notes) {
    if (getBaseSubjectName(n) !== subject) continue;
    if (getClassFolderName(n) !== classFolder) continue;
    const ch = getChapterFolderName(n);
    map.set(ch, (map.get(ch) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, files]) => ({ name, files }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getChapterPdfs<T extends FolderNoteInput>(
  notes: T[],
  subject: string,
  classFolder: string,
  chapter: string
): T[] {
  return notes.filter(
    (n) =>
      getBaseSubjectName(n) === subject &&
      getClassFolderName(n) === classFolder &&
      getChapterFolderName(n) === chapter
  );
}

export function searchFolderNotes<T extends FolderNoteInput>(notes: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return notes.filter((n) => {
    const hay = `${n.title} ${getBaseSubjectName(n)} ${getChapterFolderName(n)} ${getClassFolderName(n)} ${n.summary || ''}`.toLowerCase();
    return hay.includes(q);
  });
}

export function isEntitlementActive(ent: Pick<PurchaseEntitlementRow, 'status' | 'expires_at'>, nowMs = Date.now()): boolean {
  if (ent.status !== 'ACTIVE') return false;
  if (ent.expires_at && Date.parse(ent.expires_at) <= nowMs) return false;
  return true;
}

export interface EntitlementLookup {
  /** Maps noteId OR `prod:${productId}` -> purchase_id for `/viewer/${purchase_id}` */
  notePurchaseByKey: Record<string, string>;
  /** Set of courseIds and `prod:${productId}` the student actively owns */
  ownedCourseKeys: Set<string>;
}

export function buildEntitlementLookup(
  entitlements: PurchaseEntitlementRow[],
  nowMs = Date.now()
): EntitlementLookup {
  const notePurchaseByKey: Record<string, string> = {};
  const ownedCourseKeys = new Set<string>();

  for (const ent of entitlements) {
    if (!isEntitlementActive(ent, nowMs)) continue;
    const productType = (ent.product_type || ent.products?.product_type || ent.entitlement_type || '').toUpperCase();
    const refId = ent.reference_id || ent.products?.reference_id;

    if (productType === 'NOTE' || ent.entitlement_type === 'NOTE_ACCESS') {
      if (refId) notePurchaseByKey[refId] = ent.purchase_id;
      if (ent.product_id) notePurchaseByKey[`prod:${ent.product_id}`] = ent.purchase_id;
    } else if (productType === 'COURSE' || ent.entitlement_type === 'COURSE_ACCESS') {
      if (refId) ownedCourseKeys.add(refId);
      if (ent.product_id) ownedCourseKeys.add(`prod:${ent.product_id}`);
    } else {
      if (ent.product_id && ent.purchase_id) {
        notePurchaseByKey[`prod:${ent.product_id}`] = ent.purchase_id;
        ownedCourseKeys.add(`prod:${ent.product_id}`);
      }
    }
  }

  return { notePurchaseByKey, ownedCourseKeys };
}

export function getEntitlementTargetHref(ent: PurchaseEntitlementRow): string {
  const type = (ent.product_type || ent.products?.product_type || ent.entitlement_type || '').toUpperCase();
  const refId = ent.reference_id || ent.products?.reference_id;
  if ((type === 'COURSE' || ent.entitlement_type === 'COURSE_ACCESS') && refId) {
    return `/courses/${refId}`;
  }
  if ((type === 'NOTE' || ent.entitlement_type === 'NOTE_ACCESS') && ent.purchase_id) {
    return `/viewer/${ent.purchase_id}`;
  }
  if (type === 'TEST_SERIES' || ent.entitlement_type === 'TEST_SERIES_ACCESS') {
    return '/tests';
  }
  return '/dashboard';
}
