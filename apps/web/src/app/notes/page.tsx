'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ChevronRight,
  Eye,
  FileText,
  Folder,
  FolderOpen,
  LayoutGrid,
  Lock,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  cachedApiRequest,
  ApiClientError,
  fetchAuthenticatedBlob,
  openPdfBlobCrossPlatform,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';
import { MediaThumbnail } from '@/components/MediaThumbnail';
import { BookmarkButton } from '@/components/BookmarkButton';
import {
  buildChapterFolders,
  buildClassFolders,
  buildEntitlementLookup,
  buildSubjectFolders,
  getBaseSubjectName,
  getChapterFolderName,
  getChapterPdfs,
  partitionStandaloneAndFolderNotes,
  searchFolderNotes,
  type FolderNoteInput,
  type PurchaseEntitlementRow,
} from '@/lib/folder-tree';

interface NoteItem extends FolderNoteInput {
  programme_id: string | null;
  subject_id: string | null;
  chapter_id: string | null;
  summary: string | null;
}

const EASE = [0.22, 1, 0.36, 1] as const;

/** Native-style golden Folder row for subject/chapter drill-down */
function FolderRow({
  title,
  subtitle,
  onClick,
}: {
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      whileTap={{ scale: 0.99 }}
      className="group flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 text-left shadow-xs transition-all hover:border-sky-300/80 hover:bg-sky-50/30 dark:border-white/10 dark:bg-slate-900/80 dark:hover:border-sky-500/40 dark:hover:bg-slate-900"
    >
      <div className="flex min-w-0 items-center gap-3.5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-amber-500 ring-1 ring-amber-200/70 transition-transform duration-200 group-hover:scale-105 dark:bg-amber-500/15 dark:text-amber-400 dark:ring-amber-500/25">
          <Folder className="h-6 w-6 fill-amber-400/80 text-amber-500 dark:fill-amber-400/70 dark:text-amber-300" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 group-hover:text-sky-700 dark:text-white dark:group-hover:text-sky-300 sm:text-[15px]">
            {title}
          </p>
          <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-sky-500" />
    </motion.button>
  );
}

/** Native-style Red PDF file row */
function PdfFileRow({
  note,
  entitlementId,
  bookmarked = false,
  onBookmarkChange,
  onOpenFree,
  onOpenPurchased,
  onBuy,
  showFolderMeta = false,
}: {
  note: NoteItem;
  entitlementId?: string;
  bookmarked?: boolean;
  onBookmarkChange?: (noteId: string, nextSaved: boolean) => void;
  onOpenFree: (noteId: string) => void;
  onOpenPurchased: (entitlementId: string) => void;
  onBuy: (note: NoteItem) => void;
  showFolderMeta?: boolean;
}) {
  const isOwned = Boolean(entitlementId);
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white/95 px-4 py-3.5 shadow-xs transition-colors hover:border-sky-300/70 dark:border-white/10 dark:bg-slate-900/80 dark:hover:border-sky-500/40">
      <div className="flex min-w-0 items-center gap-3.5">
        {/* Admin Cover Thumbnail OR Crisp Red PDF Icon Badge */}
        <div className="relative h-12 w-14 shrink-0 overflow-hidden rounded-xl">
          <MediaThumbnail
            src={note.thumbnail_url}
            alt={note.title}
            className="h-full w-full object-cover"
            fallback={
              <div className="flex h-full w-full flex-col items-center justify-center bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200/80 dark:bg-rose-500/15 dark:text-rose-400 dark:ring-rose-500/25">
                <FileText className="h-5 w-5" />
                <span className="mt-0.5 text-[8px] font-extrabold uppercase leading-none tracking-wider">PDF</span>
              </div>
            }
          />
        </div>

        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{note.title}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
            {showFolderMeta && (
              <>
                <span className="font-medium text-sky-600 dark:text-sky-400">{getBaseSubjectName(note)}</span>
                {note.chapters?.name?.trim() && (
                  <>
                    <span>•</span>
                    <span className="truncate">{getChapterFolderName(note)}</span>
                  </>
                )}
                <span>•</span>
              </>
            )}
            <span>{note.page_count} pages</span>
            <span>•</span>
            <span className="inline-flex items-center gap-0.5">
              <ShieldCheck className="h-3 w-3 text-emerald-500" />
              {note.access_mode === 'VIEW_ONLY' ? 'View-only' : 'Protected'}
            </span>
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        <BookmarkButton
          bookmarkType="NOTE"
          referenceId={note.id}
          initialBookmarked={bookmarked}
          onChange={(nextSaved) => onBookmarkChange?.(note.id, nextSaved)}
        />
        {note.is_free ? (
          <button
            type="button"
            onClick={() => onOpenFree(note.id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-sky-500 active:scale-[0.98]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>Open</span>
          </button>
        ) : isOwned && entitlementId ? (
          <button
            type="button"
            onClick={() => onOpenPurchased(entitlementId)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-500 active:scale-[0.98]"
          >
            <Eye className="h-3.5 w-3.5" />
            <span>View PDF</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onBuy(note)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 transition hover:bg-sky-100 active:scale-[0.98] dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
          >
            <Lock className="h-3.5 w-3.5" />
            <span>₹{note.products?.price_inr ?? 0}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export default function NotesPage() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const { profile, ensureDeviceRegistered } = useAuth();

  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [entitlementsByNote, setEntitlementsByNote] = useState<Record<string, string>>({});
  const [bookmarkedNoteIds, setBookmarkedNoteIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkoutNote, setCheckoutNote] = useState<NoteItem | null>(null);
  const [viewMode, setViewMode] = useState<'folders' | 'all'>('folders');

  // Hierarchical drill-down state: Subject -> Class -> Chapter -> PDFs
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [selectedClass, setSelectedClass] = useState<string | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [navDir, setNavDir] = useState<1 | -1>(1);

  useEffect(() => {
    setLoading(true);
    cachedApiRequest<NoteItem[]>('/notes?limit=200', {
      ttlMs: 90_000,
      forceRefresh: true,
      staleWhileRevalidate: false,
      onRevalidate: (fresh) => setNotes(fresh.data as NoteItem[]),
    })
      .then((res) => setNotes(res.data ?? []))
      .catch(() => setNotes([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!profile) {
      setEntitlementsByNote({});
      setBookmarkedNoteIds(new Set());
      return;
    }
    cachedApiRequest<Array<{ bookmark_type: string; reference_id: string }>>('/notifications/bookmarks', {
      auth: true,
      ttlMs: 30_000,
    })
      .then((res) => {
        setBookmarkedNoteIds(
          new Set(
            (res.data ?? []).filter((b) => b.bookmark_type === 'NOTE').map((b) => b.reference_id)
          )
        );
      })
      .catch(() => setBookmarkedNoteIds(new Set()));

    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', {
      auth: true,
      ttlMs: 10_000,
      forceRefresh: true,
      onRevalidate: (fresh) => {
        const { notePurchaseByKey } = buildEntitlementLookup((fresh.data as PurchaseEntitlementRow[]) ?? []);
        setEntitlementsByNote(notePurchaseByKey);
      },
    })
      .then((res) => {
        const { notePurchaseByKey } = buildEntitlementLookup(res.data ?? []);
        setEntitlementsByNote(notePurchaseByKey);
      })
      .catch(() => setEntitlementsByNote({}));
  }, [profile]);

  const getEntitlementId = (note: NoteItem) =>
    entitlementsByNote[note.id] || (note.product_id ? entitlementsByNote[`prod:${note.product_id}`] : undefined);

  const handleBookmarkChange = (noteId: string, nextSaved: boolean) => {
    setBookmarkedNoteIds((prev) => {
      const next = new Set(prev);
      if (nextSaved) next.add(noteId);
      else next.delete(noteId);
      return next;
    });
  };

  const openFreeNote = async (noteId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    const targetNote = notes.find((n) => n.id === noteId);
    const fetchAndOpen = async () => {
      const blob = await fetchAuthenticatedBlob(`/notes/${noteId}/access`, {
        method: 'POST',
        includeDeviceToken: true,
      });
      openPdfBlobCrossPlatform(blob, targetNote?.title || 'ConceptCleared_Notes');
    };

    try {
      if (!targetNote?.is_free && profile.role === 'STUDENT') {
        await ensureDeviceRegistered(false);
      }
      await fetchAndOpen();
    } catch (err) {
      if (
        profile.role === 'STUDENT' &&
        err instanceof ApiClientError &&
        err.status === 403 &&
        /device/i.test(err.message)
      ) {
        try {
          await ensureDeviceRegistered(true);
          await fetchAndOpen();
          return;
        } catch (retryErr) {
          setError(retryErr instanceof ApiClientError ? retryErr.message : 'Unable to stream note');
          return;
        }
      }
      setError(err instanceof ApiClientError ? err.message : 'Unable to stream note');
    }
  };

  const handleBuy = (note: NoteItem) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setCheckoutNote(note);
  };

  // Separate standalone PDFs (published directly without a chapter) from chapter-folder PDFs
  const { standaloneNotes, folderNotes } = useMemo(
    () => partitionStandaloneAndFolderNotes(notes),
    [notes]
  );

  // Search filter across title, subject, chapter, class, summary
  const searchResults = useMemo(() => searchFolderNotes(notes, search), [notes, search]);

  // Level 1: Subjects (ONLY chapter-organized notes go into folders; standalone PDFs appear directly)
  const subjectFolders = useMemo(() => buildSubjectFolders(folderNotes), [folderNotes]);

  // Level 2: Class / Track folders within selectedSubject
  const classFolders = useMemo(
    () => (selectedSubject ? buildClassFolders(folderNotes, selectedSubject) : []),
    [folderNotes, selectedSubject]
  );

  // Level 3: Chapters within selectedSubject + selectedClass
  const chapterFolders = useMemo(
    () => (selectedSubject && selectedClass ? buildChapterFolders(folderNotes, selectedSubject, selectedClass) : []),
    [folderNotes, selectedSubject, selectedClass]
  );

  // Level 4: PDFs within selectedSubject + selectedClass + selectedChapter
  const activeChapterPdfs = useMemo(
    () =>
      selectedSubject && selectedClass && selectedChapter
        ? getChapterPdfs(folderNotes, selectedSubject, selectedClass, selectedChapter)
        : [],
    [folderNotes, selectedSubject, selectedClass, selectedChapter]
  );

  // Drill-down navigation helpers
  const drillSubject = (subj: string) => {
    setNavDir(1);
    setSelectedSubject(subj);
    setSelectedClass(null);
    setSelectedChapter(null);
  };

  const drillClass = (cls: string) => {
    setNavDir(1);
    setSelectedClass(cls);
    setSelectedChapter(null);
  };

  const drillChapter = (ch: string) => {
    setNavDir(1);
    setSelectedChapter(ch);
  };

  const goBack = () => {
    setNavDir(-1);
    if (selectedChapter) {
      setSelectedChapter(null);
    } else if (selectedClass) {
      setSelectedClass(null);
    } else if (selectedSubject) {
      setSelectedSubject(null);
    }
  };

  const resetToRoot = () => {
    setNavDir(-1);
    setSelectedSubject(null);
    setSelectedClass(null);
    setSelectedChapter(null);
  };

  const depth = selectedChapter ? 3 : selectedClass ? 2 : selectedSubject ? 1 : 0;
  const currentHeaderTitle =
    selectedChapter || selectedClass || selectedSubject || 'MHT-CET Study Notes';
  const stageKey = `${selectedSubject || 'root'}|${selectedClass || ''}|${selectedChapter || ''}`;

  const isSearching = search.trim().length > 0;

  return (
    <div className="space-y-5">
      {/* Native App-Style Folder Header + Search */}
      <div className="overflow-hidden rounded-3xl border border-slate-200/80 bg-white/90 shadow-xs backdrop-blur-xl dark:border-white/10 dark:bg-slate-900/80">
        {/* Top bar with Back arrow & Folder Title */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3.5 dark:border-white/10 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            {depth > 0 && viewMode === 'folders' && !isSearching ? (
              <button
                type="button"
                onClick={goBack}
                aria-label="Go back to parent folder"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition active:scale-95 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-slate-200"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            ) : (
              <>
                <Link
                  href="/store?tab=notes"
                  aria-label="Back to Store"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition active:scale-95 dark:border-white/10 dark:bg-white/5 dark:text-slate-200 md:hidden"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300 md:flex">
                  <FolderOpen className="h-5 w-5" />
                </div>
              </>
            )}

            <div className="min-w-0">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-xl">
                {isSearching ? `Search Results (${searchResults.length})` : currentHeaderTitle}
              </h1>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400 sm:text-xs">
                {notes.length} Study Material{notes.length === 1 ? '' : 's'} · Private AES-256 Vault
              </p>
            </div>
          </div>

          {/* Toggle Folders / All Files */}
          <div className="flex shrink-0 items-center rounded-xl border border-slate-200 bg-slate-100/80 p-0.5 text-xs dark:border-white/10 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setViewMode('folders')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition ${
                viewMode === 'folders'
                  ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-800 dark:text-sky-300'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <Folder className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Folders</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('all')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-semibold transition ${
                viewMode === 'all'
                  ? 'bg-white text-sky-700 shadow-xs dark:bg-slate-800 dark:text-sky-300'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">All</span>
            </button>
          </div>
        </div>

        {/* Clickable Breadcrumb Trail */}
        {viewMode === 'folders' && !isSearching && depth > 0 && (
          <div className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-xs dark:border-white/5 dark:bg-white/[0.02] sm:px-6">
            <button
              type="button"
              onClick={resetToRoot}
              className="shrink-0 font-medium text-sky-600 hover:underline dark:text-sky-400"
            >
              All Subjects
            </button>
            {selectedSubject && (
              <>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <button
                  type="button"
                  onClick={() => drillSubject(selectedSubject)}
                  className={`shrink-0 ${
                    !selectedClass
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : 'font-medium text-sky-600 hover:underline dark:text-sky-400'
                  }`}
                >
                  {selectedSubject}
                </button>
              </>
            )}
            {selectedClass && (
              <>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <button
                  type="button"
                  onClick={() => drillClass(selectedClass)}
                  className={`shrink-0 ${
                    !selectedChapter
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : 'font-medium text-sky-600 hover:underline dark:text-sky-400'
                  }`}
                >
                  {selectedClass}
                </button>
              </>
            )}
            {selectedChapter && (
              <>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span className="shrink-0 font-semibold text-slate-900 dark:text-white">
                  {selectedChapter}
                </span>
              </>
            )}
          </div>
        )}

        {/* Search content input */}
        <div className="px-4 py-3 sm:px-6">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search content (chapters, subjects, PDFs)..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-10 pr-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-400 focus:bg-white focus:outline-none dark:border-white/10 dark:bg-slate-950 dark:text-white"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-2 rounded-lg p-1 text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Main Content Area */}
      {loading ? (
        <div className="space-y-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-[70px] animate-pulse rounded-2xl border border-slate-200/70 bg-white/70 dark:border-white/5 dark:bg-white/[0.03]"
            />
          ))}
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500 dark:border-slate-800">
          No published study notes found yet.
        </div>
      ) : isSearching ? (
        searchResults.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
            No PDFs or chapters matched &ldquo;{search}&rdquo;. Request it below via our Study Desk!
          </div>
        ) : (
          <div className="space-y-2.5">
            {searchResults.map((note) => (
              <PdfFileRow
                key={note.id}
                note={note}
                entitlementId={getEntitlementId(note)}
                bookmarked={bookmarkedNoteIds.has(note.id)}
                onBookmarkChange={handleBookmarkChange}
                onOpenFree={openFreeNote}
                onOpenPurchased={(entId) => router.push(`/viewer/${entId}`)}
                onBuy={handleBuy}
                showFolderMeta
              />
            ))}
          </div>
        )
      ) : viewMode === 'all' ? (
        <div className="space-y-2.5">
          {notes.map((note) => (
            <PdfFileRow
              key={note.id}
              note={note}
              entitlementId={getEntitlementId(note)}
              bookmarked={bookmarkedNoteIds.has(note.id)}
              onBookmarkChange={handleBookmarkChange}
              onOpenFree={openFreeNote}
              onOpenPurchased={(entId) => router.push(`/viewer/${entId}`)}
              onBuy={handleBuy}
              showFolderMeta
            />
          ))}
        </div>
      ) : (
        /* Animated 4-Level Hierarchical Folder Drill-Down */
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={stageKey}
            initial={reduce ? false : { opacity: 0, x: navDir * 18 }}
            animate={{ opacity: 1, x: 0 }}
            exit={reduce ? undefined : { opacity: 0, x: navDir * -18 }}
            transition={{ duration: 0.22, ease: EASE }}
            className="space-y-2.5"
          >
            {/* LEVEL 0: STANDALONE PDFs (direct, NOT in folders) + CHAPTER FOLDERS (when present) */}
            {depth === 0 && (
              <div className="space-y-5">
                {standaloneNotes.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Study Notes &amp; PDFs ({standaloneNotes.length})
                    </p>
                    {standaloneNotes.map((note) => (
                      <PdfFileRow
                        key={note.id}
                        note={note}
                        entitlementId={getEntitlementId(note)}
                        bookmarked={bookmarkedNoteIds.has(note.id)}
                        onBookmarkChange={handleBookmarkChange}
                        onOpenFree={openFreeNote}
                        onOpenPurchased={(entId) => router.push(`/viewer/${entId}`)}
                        onBuy={handleBuy}
                        showFolderMeta
                      />
                    ))}
                  </div>
                )}

                {subjectFolders.length > 0 && (
                  <div className="space-y-2.5">
                    <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                      Chapter Folders ({subjectFolders.length} Subject{subjectFolders.length === 1 ? '' : 's'})
                    </p>
                    {subjectFolders.map((subj) => (
                      <FolderRow
                        key={subj.name}
                        title={subj.name}
                        subtitle={`${subj.files} file${subj.files === 1 ? '' : 's'} · ${subj.chapterCount} chapter${subj.chapterCount === 1 ? '' : 's'}`}
                        onClick={() => drillSubject(subj.name)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* LEVEL 1: CLASS / TRACK */}
            {depth === 1 && (
              <>
                <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Select Class / Track ({classFolders.length})
                </p>
                {classFolders.map((cls) => (
                  <FolderRow
                    key={cls.name}
                    title={cls.name}
                    subtitle={`${cls.files} file${cls.files === 1 ? '' : 's'} · ${cls.chapterCount} chapter${cls.chapterCount === 1 ? '' : 's'}`}
                    onClick={() => drillClass(cls.name)}
                  />
                ))}
              </>
            )}

            {/* LEVEL 2: CHAPTERS */}
            {depth === 2 && (
              <>
                <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Select Chapter ({chapterFolders.length})
                </p>
                {chapterFolders.map((ch) => (
                  <FolderRow
                    key={ch.name}
                    title={ch.name}
                    subtitle={`${ch.files} PDF file${ch.files === 1 ? '' : 's'}`}
                    onClick={() => drillChapter(ch.name)}
                  />
                ))}
              </>
            )}

            {/* LEVEL 3: PDFs INSIDE CHAPTER */}
            {depth === 3 && (
              <>
                <p className="px-1 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  PDF Notes ({activeChapterPdfs.length})
                </p>
                {activeChapterPdfs.map((note) => (
                  <PdfFileRow
                    key={note.id}
                    note={note}
                    entitlementId={getEntitlementId(note)}
                    bookmarked={bookmarkedNoteIds.has(note.id)}
                    onBookmarkChange={handleBookmarkChange}
                    onOpenFree={openFreeNote}
                    onOpenPurchased={(entId) => router.push(`/viewer/${entId}`)}
                    onBuy={handleBuy}
                  />
                ))}
              </>
            )}
          </motion.div>
        </AnimatePresence>
      )}

      {checkoutNote && checkoutNote.products && (
        <UpiPaymentModal
          productId={checkoutNote.products.id}
          title={checkoutNote.title}
          priceInr={checkoutNote.products.price_inr}
          onClose={() => setCheckoutNote(null)}
        />
      )}
    </div>
  );
}
