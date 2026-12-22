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
        gatewayMode?: 'CASHFREE' | 'DIRECT_UPI';
        paymentUrl?: string | null;
      }>('/payments/orders', {
        method: 'POST',
        auth: true,
        body: {
          productId,
          ...(couponCode.trim() ? { couponCode: couponCode.trim().toUpperCase() } : {}),
        },
      });
      onClose();
      if (res.data.gatewayMode === 'CASHFREE' && res.data.paymentUrl) {
        window.location.assign(res.data.paymentUrl);
        return;
      }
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
              ConceptCleared Pay • Instant UPI
            </span>
            <h3 className="mt-1 text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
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
          <div className="rounded-xl bg-baby-50 p-4 dark:bg-slate-800/70">
            <div className="text-xs text-slate-500 dark:text-slate-400">Payable Amount</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white">₹{priceInr}</div>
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
            className="w-full rounded-xl bg-gradient-to-r from-baby-500 to-baby-600 px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-60"
          >
            {loading ? 'Opening UPI Checkout...' : `Pay ₹${priceInr} via UPI`}
          </button>
          <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
            Unlocks automatically after UPI payment — zero admin wait
          </div>
        </div>
      </div>
    </div>
  );
}
