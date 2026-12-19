'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BookOpen, Eye, Lock, Search } from 'lucide-react';
import { cachedApiRequest, ApiClientError, getApiBaseUrl, getStoredAccessToken } from '@/lib/api';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { FadeInView } from '@/components/motion/MotionPrimitives';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';
import { WhatsAppRequestCard } from '@/components/WhatsAppRequestCard';

interface NoteItem {
  id: string;
  product_id: string | null;
  title: string;
  summary: string | null;
  is_free: boolean;
  access_mode: 'VIEW_ONLY' | 'WATERMARKED_DOWNLOAD';
  page_count: number;
  current_version: number;
  subjects?: { name: string } | null;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
}

export default function NotesPage() {
  const router = useRouter();
  const { profile } = useAuth();
  const [notes, setNotes] = useState<NoteItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkoutNote, setCheckoutNote] = useState<NoteItem | null>(null);

  useEffect(() => {
    setLoading(true);
    const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    cachedApiRequest<NoteItem[]>(`/notes${query}`, {
      ttlMs: 90_000,
      onRevalidate: (fresh) => setNotes(fresh.data as NoteItem[]),
    })
      .then((res) => setNotes(res.data))
      .catch(() => setNotes([]))
      .finally(() => setLoading(false));
  }, [search]);

  const openFreeNote = async (noteId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setError(null);
    try {
      const token = getStoredAccessToken();
      const resp = await fetch(`${getApiBaseUrl()}/api/v1/notes/${noteId}/access`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => null);
        throw new ApiClientError(body?.error?.message || 'Unable to open free note', resp.status);
      }
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      window.open(blobUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to stream note');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold">JEE Study Notes</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Stored in private Supabase Storage with per-student watermarking &amp; AES-256 protection.
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search notes..."
            className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-900"
          />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading study notes...</div>
      ) : notes.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
          No published study notes found.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {notes.map((note, idx) => (
            <FadeInView key={note.id} delay={idx * 0.04}>
              <SpotlightCard className="flex h-full flex-col justify-between p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-baby-600 dark:text-baby-400">
                      <BookOpen className="h-4 w-4" />
                      {note.subjects?.name || 'JEE Notes'}
                    </span>
                    <span className="rounded-full bg-baby-100 px-2.5 py-0.5 text-xs font-semibold text-baby-700 dark:bg-baby-700/30 dark:text-baby-300">
                      {note.is_free ? 'Free' : `₹${note.products?.price_inr ?? 0}`}
                    </span>
                  </div>
                  <h2 className="mt-3 text-lg font-semibold text-slate-900 dark:text-white">{note.title}</h2>
                  {note.summary && <p className="mt-1 line-clamp-2 text-sm text-slate-500">{note.summary}</p>}
                  <p className="mt-3 text-xs text-slate-500">
                    v{note.current_version} • {note.page_count} pages •{' '}
                    {note.access_mode === 'VIEW_ONLY' ? 'View-Only' : 'Watermarked AES-256 PDF'}
                  </p>
                </div>

                <div className="mt-4">
                  {note.is_free ? (
                    <button
                      type="button"
                      onClick={() => openFreeNote(note.id)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-95"
                    >
                      <Eye className="h-4 w-4" />
                      Open Free PDF
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => (profile ? setCheckoutNote(note) : router.push('/login'))}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-baby-300 bg-baby-50/90 px-4 py-2 text-sm font-semibold text-baby-700 hover:bg-baby-100 dark:border-baby-700 dark:bg-baby-700/20 dark:text-baby-300"
                    >
                      <Lock className="h-4 w-4" />
                      Buy via UPI (₹{note.products?.price_inr ?? 0})
                    </button>
                  )}
                </div>
              </SpotlightCard>
            </FadeInView>
          ))}
        </div>
      )}

      {checkoutNote && checkoutNote.products && (
        <UpiPaymentModal
          productId={checkoutNote.products.id}
          title={checkoutNote.title}
          priceInr={checkoutNote.products.price_inr}
          onClose={() => setCheckoutNote(null)}
        />
      )}

      <WhatsAppRequestCard defaultQuery={search} />
    </div>
  );
}
