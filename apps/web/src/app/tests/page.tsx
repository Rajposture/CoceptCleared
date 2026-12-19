'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Clock, Play, Trophy } from 'lucide-react';
import { apiRequest, cachedApiRequest, ApiClientError } from '@/lib/api';
import { SpotlightCard } from '@/components/motion/SpotlightCard';
import { FadeInView } from '@/components/motion/MotionPrimitives';
import { useAuth } from '@/lib/auth-context';
import { UpiPaymentModal } from '@/components/UpiPaymentModal';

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
  const [loading, setLoading] = useState(true);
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

  const handleStartExam = async (testId: string) => {
    if (!profile) {
      router.push('/login');
      return;
    }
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
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">MHT-CET CBT Test Series</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Server-timed CET-pattern mock tests for PCM &amp; PCB with instant chapter-wise analytics.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="text-sm text-slate-500">Loading test series...</div>
      ) : series.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
          No published test series available yet.
        </div>
      ) : (
        <div className="space-y-5">
          {series.map((ts, idx) => (
            <FadeInView key={ts.id} delay={idx * 0.05}>
              <SpotlightCard className="p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-baby-600 dark:text-baby-400">
                    <Trophy className="h-4 w-4" />
                    Test Series
                  </span>
                  <h2 className="mt-1 text-xl font-semibold">{ts.title}</h2>
                  {ts.description && <p className="mt-1 text-sm text-slate-500">{ts.description}</p>}
                </div>
                {!ts.is_free && ts.products && (
                  <button
                    type="button"
                    onClick={() => (profile ? setCheckoutSeries(ts) : router.push('/login'))}
                    className="rounded-xl bg-baby-500 px-4 py-2 text-xs font-semibold text-white hover:bg-baby-600"
                  >
                    Enroll via UPI (₹{ts.products.price_inr})
                  </button>
                )}
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {(ts.tests ?? []).map((t) => (
                  <div
                    key={t.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 p-4 dark:border-slate-800"
                  >
                    <div>
                      <div className="font-medium">{t.title}</div>
                      <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5" />
                          {t.duration_minutes} min
                        </span>
                        <span>{t.total_marks} marks</span>
                        <span>{t.is_free ? 'Free' : 'Paid'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleStartExam(t.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-baby-50 px-3.5 py-2 text-xs font-semibold text-baby-700 hover:bg-baby-100 dark:bg-baby-700/20 dark:text-baby-300"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Start CBT
                    </button>
                  </div>
                ))}
              </div>
              </SpotlightCard>
            </FadeInView>
          ))}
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
