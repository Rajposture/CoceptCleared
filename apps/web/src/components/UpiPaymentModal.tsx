'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, X } from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';

export function UpiPaymentModal({
  productId,
  title,
  priceInr,
  onClose,
}: {
  productId: string;
  title: string;
  priceInr: number;
  onClose: () => void;
  onSubmitted?: () => void;
}) {
  const router = useRouter();
  const [couponCode, setCouponCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleProceedToCheckout = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{
        id: string;
        gatewayMode?: 'INDEPENDENT_UPI';
      }>('/payments/orders', {
        method: 'POST',
        auth: true,
        body: {
          productId,
          ...(couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        },
      });
      onClose();
      // Always stay inside ConceptCleared Pay (white-label in-app UPI buttons & live QR)
      router.push(`/checkout/${res.data.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not start UPI checkout');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
      <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-baby-200 bg-white p-5 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-baby-600 dark:text-baby-400">
              ConceptCleared Pay • 0% Fee UPI
            </span>
            <h3 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close checkout dialog"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        <div className="mt-5 space-y-4">
          <div className="flex items-center justify-between rounded-xl bg-baby-50 p-4 dark:bg-slate-800/70">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Payable Amount</div>
              <div className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">₹{priceInr}</div>
            </div>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
              0% UPI Fee
            </span>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Coupon Code (Optional)
            </label>
            <input
              type="text"
              value={couponCode}
              onChange={(e) => setCouponCode(e.target.value)}
              placeholder="e.g. CET2027"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm uppercase dark:border-slate-700 dark:bg-slate-950"
            />
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleProceedToCheckout()}
            className="w-full rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:opacity-95 active:scale-[0.99] disabled:opacity-60"
          >
            {loading ? 'Preparing ConceptCleared Pay...' : `Pay ₹${priceInr} via GPay / PhonePe / Paytm`}
          </button>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Instant unlock inside ConceptCleared — zero UTR or admin wait
          </div>
        </div>
      </div>
    </div>
  );
}
