'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Clock, Lock, Play, Trophy } from 'lucide-react';
import { apiRequest, cachedApiRequest, ApiClientError } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';
import { isEntitlementActive, type PurchaseEntitlementRow } from '@/lib/folder-tree';

interface TestRow {
  id: string;
  title: string;
  exam_type: string;
  duration_minutes: number;
  total_marks: number;
  is_free: boolean;
}

interface TestSeriesRow {
  id: string;
  title: string;
  description: string | null;
  is_free: boolean;
  products?: { id: string; price_inr: number; mrp_inr: number } | null;
  tests: TestRow[];
}

export default function TestsPage() {
  const router = useRouter();
  const { profile } = useAuth();
  const [series, setSeries] = useState<TestSeriesRow[]>([]);
  const [ownedSeriesKeys, setOwnedSeriesKeys] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [startingTestId, setStartingTestId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkoutSeries, setCheckoutSeries] = useState<TestSeriesRow | null>(null);

  useEffect(() => {
    cachedApiRequest<TestSeriesRow[]>('/test-series', {
      ttlMs: 120_000,
      onRevalidate: (fresh) => setSeries(fresh.data as TestSeriesRow[]),
    })
      .then((res) => setSeries(res.data))
      .catch(() => setSeries([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!profile) {
      setOwnedSeriesKeys(new Set());
      return;
    }
    cachedApiRequest<PurchaseEntitlementRow[]>('/purchases/entitlements', {
      auth: true,
      ttlMs: 30_000,
    })
      .then((res) => {
        const owned = new Set<string>();
        for (const ent of res.data ?? []) {
          if (!isEntitlementActive(ent)) continue;
          const pType = ent.products?.product_type || ent.product_type;
          if (pType === 'TEST_SERIES' || pType === 'BUNDLE') {
            if (ent.reference_id) owned.add(ent.reference_id);
            if (ent.products?.reference_id) owned.add(ent.products.reference_id);
            if (ent.product_id) owned.add(`prod:${ent.product_id}`);
            if (ent.products?.id) owned.add(`prod:${ent.products.id}`);
          }
        }
        setOwnedSeriesKeys(owned);
      })
      .catch(() => setOwnedSeriesKeys(new Set()));
  }, [profile]);

  const isSeriesUnlocked = (ts: TestSeriesRow) =>
    ts.is_free ||
    profile?.role === 'ADMIN' ||
    ownedSeriesKeys.has(ts.id) ||
    Boolean(ts.products?.id && ownedSeriesKeys.has(`prod:${ts.products.id}`));

  const handleStartExam = async (testId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
    setStartingTestId(testId);
    setError(null);
    try {
      const res = await apiRequest<{ attempt: { id: string }; questions: unknown[] }>(`/exams/${testId}/start`, {
        method: 'POST',
        auth: true,
      });
      if (typeof window !== 'undefined') {
        window.sessionStorage.setItem(`exam_attempt_${res.data.attempt.id}`, JSON.stringify(res.data));
      }
      router.push(`/exams/${res.data.attempt.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to start examination');
    } finally {
      setStartingTestId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 sm:space-y-6">
      {/* Native Mobile Sub-Screen Header */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <div className="flex items-center gap-2">
          <Link
            href="/store?tab=tests"
            aria-label="Back to Store"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-200/80 bg-white text-slate-700 shadow-2xs active:scale-95 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div>
            <h1 className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              MHT-CET CBT Tests
            </h1>
            <p className="text-[11px] text-slate-500">Timed mock papers &amp; analytics</p>
          </div>
        </div>
        <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
          {series.length} Series
        </span>
      </div>

      {/* Desktop Header */}
      <div className="hidden md:block">
        <h1 className="text-2xl font-bold">MHT-CET CBT Test Series</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Server-timed CET-pattern mock tests for PCM &amp; PCB with instant chapter-wise analytics.
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/70" />
          ))}
        </div>
      ) : series.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
          No published test series available yet.
        </div>
      ) : (
        <div className="space-y-4">
          {series.map((ts) => {
            const unlocked = isSeriesUnlocked(ts);
            return (
              <div
                key={ts.id}
                className="rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:p-6"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                      <Trophy className="h-3.5 w-3.5" />
                      CBT Test Series
                    </span>
                    <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-white sm:text-xl">
                      {ts.title}
                    </h2>
                    {ts.description && (
                      <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">{ts.description}</p>
                    )}
                  </div>
                  {unlocked ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {ts.is_free ? 'Free Access' : 'Unlocked'}
                    </span>
                  ) : ts.products ? (
                    <button
                      type="button"
                      onClick={() => (profile ? setCheckoutSeries(ts) : router.push('/login'))}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white shadow-xs transition active:scale-95 hover:bg-sky-500"
                    >
                      <Lock className="h-3.5 w-3.5" />
                      Unlock • ₹{ts.products.price_inr}
                    </button>
                  ) : null}
                </div>

                <div className="mt-4 grid gap-2.5 md:grid-cols-2">
                  {(ts.tests ?? []).map((t) => {
                    const canStart = unlocked || t.is_free;
                    return (
                      <div
                        key={t.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-950/50"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                            {t.title}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] text-slate-500">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5" />
                              {t.duration_minutes} min
                            </span>
                            <span>{t.total_marks} marks</span>
                            <span className="font-semibold text-sky-600 dark:text-sky-400">
                              {t.is_free ? 'Free' : unlocked ? 'Included' : 'Paid'}
                            </span>
                          </div>
                        </div>
                        {canStart ? (
                          <button
                            type="button"
                            disabled={startingTestId === t.id}
                            onClick={() => void handleStartExam(t.id)}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition active:scale-95 hover:bg-sky-500 disabled:opacity-60"
                          >
                            <Play className="h-3.5 w-3.5" />
                            {startingTestId === t.id ? 'Starting...' : 'Start'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => (profile && ts.products ? setCheckoutSeries(ts) : router.push('/login'))}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-bold text-sky-700 active:scale-95 dark:border-sky-500/30 dark:bg-sky-500/15 dark:text-sky-300"
                          >
                            <Lock className="h-3.5 w-3.5" />
                            Unlock
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {checkoutSeries && checkoutSeries.products && (
        <UpiPaymentModal
          productId={checkoutSeries.products.id}
          title={checkoutSeries.title}
          priceInr={checkoutSeries.products.price_inr}
          onClose={() => setCheckoutSeries(null)}
        />
      )}
    </div>
  );
}
