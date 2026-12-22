'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { BrandLogo } from '@/components/BrandLogo';

interface OrderQrPayload {
  orderId: string;
  orderNumber: string;
  amountInr: number;
  merchantUpiId: string;
  merchantName: string;
  upiUri: string;
  status: 'PENDING_PAYMENT' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  expiresAt: string;
  purchaseId?: string | null;
  product?: { id?: string; title: string; product_type: string; reference_id?: string | null } | null;
}

export default function CheckoutVerificationPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const utrInputRef = useRef<HTMLInputElement>(null);
  const autoRedirectedRef = useRef(false);
  const [order, setOrder] = useState<OrderQrPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [utrNumber, setUtrNumber] = useState('');
  const [payerVpa, setPayerVpa] = useState('');
  const [upiLaunched, setUpiLaunched] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const fetchOrder = useCallback(async () => {
    try {
      const res = await apiRequest<OrderQrPayload>(`/payments/orders/${params.orderId}/qr`, {
        auth: true,
      });
      setOrder(res.data);
      if (res.data.status === 'APPROVED') {
        // Clear cached student entitlements so /notes, /courses, and /dashboard show unlocked access immediately
        invalidateCache('auth:');
      }
      const diff = Math.max(0, Math.floor((new Date(res.data.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);

      if (res.data.upiUri) {
        const dataUrl = await QRCode.toDataURL(res.data.upiUri, {
          width: 240,
          margin: 2,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        setQrDataUrl(dataUrl);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load payment order');
    }
  }, [params.orderId]);

  useEffect(() => {
    void fetchOrder();
  }, [fetchOrder]);

  // Automatically open the student's newly unlocked Course / PDF / Test Series right after instant payment unlock
  useEffect(() => {
    if (!order || order.status !== 'APPROVED' || autoRedirectedRef.current) return;
    const pType = order.product?.product_type || 'NOTE';
    let targetHref: string | null = null;
    if (pType === 'NOTE' && order.purchaseId) {
      targetHref = `/viewer/${order.purchaseId}`;
    } else if (pType === 'COURSE' && order.product?.reference_id) {
      targetHref = `/courses/${order.product.reference_id}?tab=content`;
    } else if (pType === 'TEST_SERIES') {
      targetHref = '/tests';
    }
    if (!targetHref) return;

    autoRedirectedRef.current = true;
    const dest = targetHref;
    const timer = window.setTimeout(() => {
      router.replace(dest);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [order, router]);

  // Countdown timer while pending
  useEffect(() => {
    if (!order || order.status !== 'PENDING_PAYMENT') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [order]);

  // Light refresh while PENDING_PAYMENT in case completed in another tab
  useEffect(() => {
    if (!order || order.status !== 'PENDING_PAYMENT') return;
    const poller = window.setInterval(() => {
      void fetchOrder();
    }, 10000);
    return () => window.clearInterval(poller);
  }, [order, fetchOrder]);

  const handleCopyUpi = async () => {
    if (!order) return;
    await navigator.clipboard.writeText(order.merchantUpiId);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmitUtr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!order) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ status?: string; purchaseId?: string | null }>(
        `/payments/orders/${order.orderId}/submit`,
        {
          method: 'POST',
          auth: true,
          body: {
            utrNumber: utrNumber.trim(),
            ...(payerVpa.trim() ? { payerVpa: payerVpa.trim() } : {}),
          },
        }
      );
      invalidateCache('auth:');
      invalidateCache('pub:');
      if (res.data?.status === 'APPROVED') {
        setOrder((prev) =>
          prev
            ? {
                ...prev,
                status: 'APPROVED',
                purchaseId: res.data.purchaseId ?? prev.purchaseId ?? null,
              }
            : prev
        );
      } else {
        await fetchOrder();
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to verify UTR');
    } finally {
      setSubmitting(false);
    }
  };

  if (!order) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        {error || 'Loading ConceptCleared UPI Checkout...'}
      </div>
    );
  }

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const productType = order.product?.product_type || 'NOTE';
  const productNoun =
    productType === 'COURSE'
      ? 'Course'
      : productType === 'TEST_SERIES'
        ? 'Test Series'
        : productType === 'BUNDLE'
          ? 'Study Bundle'
          : 'Watermarked PDF';

  return (
    <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      {/* Razorpay-style Branded Checkout Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-baby-900 px-4 py-4 text-white sm:px-6 sm:py-5">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo size={36} />
          <div className="min-w-0">
            <div className="text-xs font-medium text-baby-300">ConceptCleared Pay</div>
            <div className="truncate text-sm font-bold sm:text-base">{order.product?.title || 'MHT-CET Learning Order'}</div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[11px] text-slate-300 sm:text-xs">Order #{order.orderNumber}</div>
          <div className="text-xl font-bold tabular-nums sm:text-2xl">₹{order.amountInr}</div>
        </div>
      </div>

      {error && (
        <div className="mx-6 mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </div>
      )}

      {order.status === 'PENDING_PAYMENT' ? (
        <div className="grid gap-5 p-4 sm:gap-6 sm:p-6 md:grid-cols-[260px_1fr]">
          {/* Left: Scannable UPI QR */}
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-5 text-center dark:border-slate-800 dark:bg-slate-950">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Scan with any UPI App
            </div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="UPI Payment QR Code"
                className="mt-3 h-48 w-48 rounded-xl border border-slate-200 bg-white p-2 shadow-sm"
              />
            )}
            <div className="mt-3 text-xs font-semibold text-slate-800 dark:text-slate-200">
              {order.merchantName}
            </div>
            <button
              type="button"
              onClick={() => void handleCopyUpi()}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <Copy className="h-3 w-3" />
              {copied ? 'Copied UPI ID!' : order.merchantUpiId}
            </button>
            <a
              href={order.upiUri}
              onClick={() => {
                setUpiLaunched(true);
                window.setTimeout(() => {
                  utrInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  utrInputRef.current?.focus();
                }, 400);
              }}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-baby-500 px-3 py-2 text-xs font-semibold text-white hover:bg-baby-600"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Pay via UPI App
            </a>
          </div>

          {/* Right: UTR Submission Form */}
          <form onSubmit={handleSubmitUtr} className="flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              {upiLaunched && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                  <strong>Paid in your UPI app?</strong> Enter your 12-digit UTR / UPI Transaction ID from your payment
                  receipt below and tap <strong>Submit UTR &amp; Unlock Instantly</strong> — your {productNoun.toLowerCase()}{' '}
                  unlocks right away.
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold sm:text-lg">Step 2: Enter UTR to Unlock Instantly</h2>
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
                  <Clock className="h-3.5 w-3.5" />
                  {mins}:{secs}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                1. Scan the QR code or tap <strong>Pay via UPI App</strong> to pay{' '}
                <strong className="text-slate-800 dark:text-slate-200">₹{order.amountInr}</strong>.<br />
                2. Submit your UTR below for <strong>instant {productNoun.toLowerCase()} access</strong> (no admin wait).
              </p>
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                Access activates immediately when a UTR is submitted. This manual UPI flow cannot confirm bank
                settlement automatically; submit it only after your UPI app shows the payment succeeded.
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  12-Digit UTR / Reference Number *
                </label>
                <input
                  ref={utrInputRef}
                  type="text"
                  required
                  minLength={12}
                  maxLength={35}
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  placeholder="e.g. 435512987654"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  Tip: Open your payment receipt in GPay / PhonePe / Paytm and copy the 12-digit UPI Ref / UTR number.
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Your Payer UPI ID (Optional)
                </label>
                <input
                  type="text"
                  value={payerVpa}
                  onChange={(e) => setPayerVpa(e.target.value)}
                  placeholder="student@oksbi"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-emerald-600 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-60"
              >
                {submitting ? 'Unlocking Access...' : 'Submit UTR & Unlock Instantly'}
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Instant activation • {productNoun} unlocks immediately with zero approval wait
              </div>
            </div>
          </form>
        </div>
      ) : (
        /* Access activation status */
        <div className="p-8 text-center">
          {order.status === 'APPROVED' ? (
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
          ) : order.status === 'REJECTED' || order.status === 'EXPIRED' ? (
            <XCircle className="mx-auto h-14 w-14 text-red-500" />
          ) : (
            <RefreshCw className="mx-auto h-14 w-14 animate-spin text-baby-500" />
          )}

          <h2 className="mt-4 text-xl font-bold">
            {order.status === 'APPROVED'
              ? 'Access Unlocked — Opening Your Material Now!'
              : order.status === 'REJECTED'
                ? 'Order Access Revoked'
                : order.status === 'EXPIRED'
                  ? 'Payment Order Expired'
                  : 'Activating Your Instant Access...'}
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {order.status === 'APPROVED'
              ? productType === 'COURSE'
                ? 'Your course access is active with zero approval wait. Opening your course content automatically...'
                : productType === 'TEST_SERIES'
                  ? 'Your CBT test series access is active immediately. Opening tests now...'
                  : 'Your watermarked PDF access is active immediately. Opening your PDF viewer now...'
              : 'Please create a new payment order or message us in Chats if your amount was debited.'}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {order.status === 'APPROVED' && productType === 'NOTE' && order.purchaseId && (
              <Link
                href={`/viewer/${order.purchaseId}`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                <FileText className="h-4 w-4" />
                Open Unlocked PDF Now
              </Link>
            )}
            {order.status === 'APPROVED' && productType === 'COURSE' && order.product?.reference_id && (
              <Link
                href={`/courses/${order.product.reference_id}?tab=content`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                Open Course Content Now
              </Link>
            )}
            {order.status === 'APPROVED' && productType === 'TEST_SERIES' && (
              <Link
                href="/tests"
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                Start CBT Tests Now
              </Link>
            )}
            {order.status === 'UNDER_REVIEW' && (
              <button
                type="button"
                onClick={() => void fetchOrder()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Check Status Now
              </button>
            )}
            <Link
              href={order.status === 'APPROVED' && productType === 'NOTE' ? '/notes' : '/dashboard'}
              className="rounded-xl bg-baby-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
            >
              {order.status === 'APPROVED' && productType === 'NOTE' ? 'Go to Study Notes' : 'Go to Dashboard'}
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
