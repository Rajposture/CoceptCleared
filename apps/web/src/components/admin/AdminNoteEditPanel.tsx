'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { FileUp, Loader2, Pencil, Plus, Save, X } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { ThumbnailUploader } from '@/components/admin/ThumbnailUploader';
import type { AdminOptionItem } from '@/components/admin/AdminCourseEditPanel';

export interface EditableNote {
  id: string;
  programme_id?: string | null;
  subject_id?: string | null;
  chapter_id?: string | null;
  title: string;
  summary?: string | null;
  thumbnail_url?: string | null;
  is_free: boolean;
  access_mode: string;
  page_count: number;
  current_version: number;
  status: string;
  subjects?: { id?: string; name: string } | null;
  chapters?: { id?: string; name: string } | null;
  products?: { id?: string; price_inr: number; mrp_inr?: number; is_active?: boolean } | null;
}

export function AdminNoteEditPanel({
  note,
  programmes,
  subjects,
  courseExclusive = false,
  onSaved,
  onThumbnailSaved,
  onClose,
  onSuccess,
  onError,
}: {
  note: EditableNote;
  programmes: AdminOptionItem[];
  subjects: AdminOptionItem[];
  courseExclusive?: boolean;
  onSaved: (updated: EditableNote) => void;
  onThumbnailSaved?: (updated: EditableNote) => void;
  onClose: () => void;
  onSuccess: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const [title, setTitle] = useState(note.title);
  const [summary, setSummary] = useState(note.summary ?? '');
  const [programmeId, setProgrammeId] = useState(note.programme_id ?? programmes[0]?.id ?? '');
  const [subjectId, setSubjectId] = useState(note.subject_id ?? subjects[0]?.id ?? '');
  const [chapters, setChapters] = useState<AdminOptionItem[]>([]);
  const [chapterId, setChapterId] = useState(note.chapter_id ?? '');
  const [newChapterName, setNewChapterName] = useState('');
  const [creatingChapter, setCreatingChapter] = useState(false);
  const [accessMode, setAccessMode] = useState<'WATERMARKED_DOWNLOAD' | 'VIEW_ONLY'>(
    note.access_mode === 'VIEW_ONLY' ? 'VIEW_ONLY' : 'WATERMARKED_DOWNLOAD'
  );
  const [status, setStatus] = useState<'PUBLISHED' | 'DRAFT'>(
    note.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED'
  );
  const [isFree, setIsFree] = useState(Boolean(note.is_free));
  const [priceInr, setPriceInr] = useState(
    note.products?.price_inr ? String(note.products.price_inr) : '99'
  );
  const [mrpInr, setMrpInr] = useState(
    note.products?.mrp_inr ? String(note.products.mrp_inr) : ''
  );
  const [thumbnailUrl, setThumbnailUrl] = useState<string | null>(note.thumbnail_url ?? null);
  const [thumbUploading, setThumbUploading] = useState(false);
  const [autoSavingThumb, setAutoSavingThumb] = useState(false);

  // Optional replacement Master PDF (creates version v{n+1})
  const [replacementPdf, setReplacementPdf] = useState<File | null>(null);
  const [changelog, setChangelog] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredSubjects = useMemo(() => {
    if (!programmeId) return subjects;
    const matched = subjects.filter((s) => s.programme_id === programmeId);
    // Always preserve the note's currently linked subject so editing a cross-programme course PDF never clobbers it
    if (subjectId && !matched.some((s) => s.id === subjectId)) {
      const currentSubj = subjects.find((s) => s.id === subjectId);
      if (currentSubj) return [currentSubj, ...matched];
    }
    return matched.length > 0 ? matched : subjects;
  }, [programmeId, subjects, subjectId]);

  useEffect(() => {
    if (filteredSubjects.length > 0 && !filteredSubjects.some((s) => s.id === subjectId)) {
      setSubjectId(filteredSubjects[0].id);
      setChapterId('');
    }
  }, [filteredSubjects, subjectId]);

  useEffect(() => {
    if (!subjectId) {
      setChapters([]);
      setChapterId('');
      return;
    }
    let cancelled = false;
    apiRequest<AdminOptionItem[]>(`/academics/chapters?subjectId=${encodeURIComponent(subjectId)}`)
      .then((res) => {
        if (cancelled) return;
        const rows = res.data ?? [];
        setChapters(rows);
        setChapterId((prev) => (prev && rows.some((c) => c.id === prev) ? prev : ''));
      })
      .catch(() => {
        if (!cancelled) setChapters([]);
      });
    return () => {
      cancelled = true;
    };
  }, [subjectId]);

  const handleCreateChapter = async () => {
    const trimmed = newChapterName.trim();
    if (!subjectId || trimmed.length < 2) return;
    setCreatingChapter(true);
    try {
      const created = await apiRequest<AdminOptionItem>('/admin/chapters', {
        method: 'POST',
        auth: true,
        body: {
          subjectId,
          chapterNumber: chapters.length + 1,
          name: trimmed,
          slug: `${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString(36)}`,
        },
      });
      setChapters((prev) => [...prev, created.data]);
      setChapterId(created.data.id);
      setNewChapterName('');
      onSuccess(`Chapter folder "${trimmed}" created and selected.`);
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to create chapter');
    } finally {
      setCreatingChapter(false);
    }
  };

  const handleThumbnailChange = async (nextUrl: string | null) => {
    setThumbnailUrl(nextUrl);
    setAutoSavingThumb(true);
    try {
      const res = await apiRequest<EditableNote>(`/admin/notes/${note.id}`, {
        method: 'PATCH',
        auth: true,
        body: { thumbnailUrl: nextUrl },
      });
      invalidateCache('pub:');
      invalidateCache('auth:');
      onThumbnailSaved?.(res.data);
      onSuccess(nextUrl ? 'PDF cover thumbnail saved & live!' : 'PDF cover thumbnail removed.');
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to save PDF thumbnail');
    } finally {
      setAutoSavingThumb(false);
    }
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (cleanTitle.length < 3) {
      onError('PDF title must be at least 3 characters.');
      return;
    }

    const parsedPrice = isFree || courseExclusive ? 0 : Math.max(0, Number(priceInr));
    if (!isFree && !courseExclusive && (!Number.isFinite(parsedPrice) || parsedPrice < 1)) {
      onError('Paid study PDFs must have a price of at least ₹1.');
      return;
    }
    const rawMrp = mrpInr.trim() ? Number(mrpInr) : parsedPrice;
    const parsedMrp =
      isFree || courseExclusive ? 0 : Math.max(parsedPrice, Number.isFinite(rawMrp) ? rawMrp : parsedPrice);

    setSaving(true);
    try {
      const metaRes = await apiRequest<EditableNote>(`/admin/notes/${note.id}`, {
        method: 'PATCH',
        auth: true,
        body: {
          programmeId: programmeId || undefined,
          subjectId: subjectId || undefined,
          chapterId: chapterId || null,
          title: cleanTitle,
          summary: summary.trim() || null,
          thumbnailUrl,
          isFree,
          accessMode,
          priceInr: parsedPrice,
          mrpInr: parsedMrp,
          status,
        },
      });

      let finalNote = metaRes.data;

      if (replacementPdf) {
        const form = new FormData();
        form.append('pdfFile', replacementPdf);
        form.append(
          'changelog',
          changelog.trim() || `Updated Master PDF v${(finalNote.current_version ?? note.current_version) + 1}`
        );
        const verRes = await apiRequest<{ version_number?: number; page_count?: number }>(
          `/admin/notes/${note.id}/versions`,
          {
            method: 'POST',
            auth: true,
            body: form,
          }
        );
        finalNote = {
          ...finalNote,
          current_version: verRes.data?.version_number ?? finalNote.current_version + 1,
          page_count: verRes.data?.page_count ?? finalNote.page_count,
        };
      }

      invalidateCache('pub:');
      invalidateCache('auth:');
      onSaved(finalNote);
      onSuccess(
        replacementPdf
          ? `Saved changes & published v${finalNote.current_version} for "${finalNote.title}".`
          : `Saved changes to "${finalNote.title}".`
      );
    } catch (err) {
      onError(err instanceof ApiClientError ? err.message : 'Unable to update study PDF');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSaveNote}
      className="space-y-3.5 rounded-2xl border border-baby-200/90 bg-slate-50/80 p-3.5 dark:border-baby-800/60 dark:bg-slate-950/70 sm:p-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 pb-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
          <Pencil className="h-3.5 w-3.5 text-baby-500" />
          Edit Master PDF Details, Pricing &amp; File
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close PDF editor"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            PDF Title *
          </label>
          <input
            type="text"
            required
            minLength={3}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Programme
          </label>
          <select
            value={programmeId}
            onChange={(e) => setProgrammeId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          >
            {programmes.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Subject
          </label>
          <select
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          >
            {filteredSubjects.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Placement / Chapter Folder
          </label>
          <select
            value={chapterId}
            onChange={(e) => setChapterId(e.target.value)}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">Standalone PDF (Outside folders)</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Quick Add Chapter Folder
          </label>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newChapterName}
              onChange={(e) => setNewChapterName(e.target.value)}
              placeholder="New chapter name"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              type="button"
              disabled={creatingChapter || !subjectId || newChapterName.trim().length < 2}
              onClick={() => void handleCreateChapter()}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-baby-200 bg-baby-50 px-2.5 py-2 text-xs font-semibold text-baby-700 disabled:opacity-50 dark:border-baby-700 dark:bg-baby-950/50 dark:text-baby-300"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Protection Mode
          </label>
          <select
            value={accessMode}
            onChange={(e) => setAccessMode(e.target.value as 'WATERMARKED_DOWNLOAD' | 'VIEW_ONLY')}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="WATERMARKED_DOWNLOAD">Watermarked PDF Download</option>
            <option value="VIEW_ONLY">Strict Browser View-Only</option>
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Visibility Status
          </label>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value as 'PUBLISHED' | 'DRAFT')}
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="PUBLISHED">Published (Visible to Students)</option>
            <option value="DRAFT">Draft (Hidden from Students)</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            {courseExclusive ? 'Course PDF Access' : 'Pricing'}
          </label>
          {courseExclusive ? (
            <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              <input
                type="checkbox"
                checked={isFree}
                onChange={(e) => setIsFree(e.target.checked)}
              />
              Free Preview PDF (unchecked = unlocked automatically for enrolled Course students only)
            </label>
          ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div className="grid w-40 grid-cols-2 rounded-xl bg-slate-200/80 p-1 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setIsFree(false)}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  !isFree ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white' : 'text-slate-500'
                }`}
              >
                Paid
              </button>
              <button
                type="button"
                onClick={() => setIsFree(true)}
                className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                  isFree ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-950 dark:text-white' : 'text-slate-500'
                }`}
              >
                Free
              </button>
            </div>
            {!isFree && (
              <>
                <div className="relative w-28">
                  <span className="pointer-events-none absolute left-3 top-2 text-xs font-semibold text-slate-400">
                    ₹
                  </span>
                  <input
                    type="number"
                    min={1}
                    required
                    value={priceInr}
                    onChange={(e) => setPriceInr(e.target.value)}
                    placeholder="Price"
                    className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-7 pr-2.5 text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div className="relative w-36">
                  <span className="pointer-events-none absolute left-3 top-2 text-[11px] font-medium text-slate-400">
                    MRP ₹
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={mrpInr}
                    onChange={(e) => setMrpInr(e.target.value)}
                    placeholder="Optional"
                    className="w-full rounded-xl border border-slate-200 bg-white py-1.5 pl-14 pr-2.5 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </>
            )}
          </div>
          )}
        </div>

        <div className="md:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            Summary / Description (Optional)
          </label>
          <textarea
            rows={2}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Brief description of what this study note covers"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-baby-400 dark:border-slate-700 dark:bg-slate-900"
          />
        </div>

        <div className="md:col-span-2">
          <ThumbnailUploader
            scope="notes"
            value={thumbnailUrl}
            onChange={(nextUrl) => void handleThumbnailChange(nextUrl)}
            onUploadingChange={setThumbUploading}
            compact
            label={
              autoSavingThumb
                ? 'Saving PDF cover thumbnail...'
                : 'PDF Cover Thumbnail (16:9 — Saves automatically on upload!)'
            }
          />
        </div>

        {/* Optional: Upload New Replacement PDF Version */}
        <div className="space-y-2 rounded-xl border border-dashed border-slate-300 bg-white p-3 dark:border-slate-700 dark:bg-slate-900 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
                Replace Master PDF File (Optional — Current: v{note.current_version})
              </div>
              <p className="text-[10px] text-slate-500">
                Students who already unlocked this PDF automatically get the updated v{note.current_version + 1} file.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-baby-300 bg-baby-50 px-3 py-1.5 text-[11px] font-semibold text-baby-700 hover:bg-baby-100 dark:border-baby-700 dark:bg-baby-950/60 dark:text-baby-300">
              <FileUp className="h-3.5 w-3.5" />
              {replacementPdf ? 'Change PDF' : 'Choose New PDF'}
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setReplacementPdf(e.target.files?.[0] ?? null)}
                className="sr-only"
              />
            </label>
          </div>
          {replacementPdf && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                {replacementPdf.name} ({(replacementPdf.size / 1024).toFixed(0)} KB)
                <button
                  type="button"
                  onClick={() => setReplacementPdf(null)}
                  className="ml-0.5 text-emerald-600 hover:text-rose-600"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
              <input
                type="text"
                value={changelog}
                onChange={(e) => setChangelog(e.target.value)}
                placeholder="Version note (e.g. Fixed typo on page 4)"
                className="min-w-[180px] flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="submit"
          disabled={saving || thumbUploading || autoSavingThumb}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:opacity-60 dark:bg-baby-600 dark:hover:bg-baby-500"
        >
          {saving || thumbUploading || autoSavingThumb ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Save className="h-3.5 w-3.5" />
          )}
          {thumbUploading || autoSavingThumb
            ? 'Saving Thumbnail...'
            : saving
              ? replacementPdf
                ? 'Uploading PDF & Saving...'
                : 'Saving...'
              : replacementPdf
                ? `Save & Publish v${note.current_version + 1}`
                : 'Save PDF Changes'}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
