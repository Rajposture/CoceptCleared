'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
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
  const utrSectionRef = useRef<HTMLFormElement>(null);
  const utrInputRef = useRef<HTMLInputElement>(null);
  const autoRedirectedRef = useRef(false);

  const [order, setOrder] = useState<OrderQrPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [utrNumber, setUtrNumber] = useState('');
  const [payerVpa, setPayerVpa] = useState('');
  const [upiLaunched, setUpiLaunched] = useState(false);
  const [returnedFromUpi, setReturnedFromUpi] = useState(false);
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  const fetchOrder = useCallback(async () => {
    try {
      const res = await apiRequest<OrderQrPayload>(`/payments/orders/${params.orderId}/qr`, {
        auth: true,
      });
      setError(null);
      setOrder(res.data);
      if (res.data.status === 'APPROVED') {
        invalidateCache('auth:');
        invalidateCache('pub:');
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

  // When the student returns from PhonePe/GPay/Paytm, bring Step 2 UTR input directly into view & focus it
  useEffect(() => {
    if (!upiLaunched) return;
    const handleReturn = () => {
      if (document.visibilityState === 'visible') {
        setReturnedFromUpi(true);
        window.setTimeout(() => {
          utrSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          utrInputRef.current?.focus();
        }, 120);
      }
    };
    document.addEventListener('visibilitychange', handleReturn);
    window.addEventListener('focus', handleReturn);
    return () => {
      document.removeEventListener('visibilitychange', handleReturn);
      window.removeEventListener('focus', handleReturn);
    };
  }, [upiLaunched]);

  // Automatically open the student's newly unlocked Course / PDF / Test Series right after instant unlock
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

  // Light refresh while PENDING_PAYMENT in case completed in another tab or via webhook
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
    const cleanedUtr = utrNumber.trim().replace(/[\s\-_/]+/g, '');
    if (cleanedUtr.length < 12) {
      setError('Please enter the complete 12-digit UPI UTR / Reference number from your payment receipt.');
      utrInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ status?: string; purchaseId?: string | null }>(
        `/payments/orders/${order.orderId}/submit`,
        {
          method: 'POST',
          auth: true,
          body: {
            utrNumber: cleanedUtr,
            ...(payerVpa.trim() ? { payerVpa: payerVpa.trim() } : {}),
          },
        }
      );
      invalidateCache('auth:');
      invalidateCache('pub:');
      setOrder((prev) =>
        prev
          ? {
              ...prev,
              status: 'APPROVED',
              purchaseId: res.data?.purchaseId ?? prev.purchaseId ?? null,
            }
          : prev
      );
      await fetchOrder();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to verify UTR right now. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!order) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        {error || 'Loading ConceptCleared Pay...'}
      </div>
    );
  }

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');
  const cleanedLength = utrNumber.trim().replace(/[\s\-_/]+/g, '').length;
  const productType = order.product?.product_type || 'NOTE';
  const productNoun =
    productType === 'COURSE'
      ? 'Course'
      : productType === 'TEST_SERIES'
        ? 'Test Series'
        : productType === 'BUNDLE'
          ? 'Study Bundle'
          : 'Study PDF';

  return (
    <div className="mx-auto max-w-3xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-baby-900 px-4 py-4 text-white sm:px-6 sm:py-5">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo size={36} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-baby-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              ConceptCleared Pay • Instant UPI
            </div>
            <div className="truncate text-sm font-bold sm:text-base">{order.product?.title || 'MHT-CET Study Order'}</div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[11px] text-slate-300 sm:text-xs">Order #{order.orderNumber}</div>
          <div className="text-xl font-extrabold tabular-nums sm:text-2xl">₹{order.amountInr}</div>
        </div>
      </div>

      {/* 2-Step Progress Strip while pending */}
      {order.status === 'PENDING_PAYMENT' && (
        <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-semibold dark:border-slate-800 dark:bg-slate-950/60 sm:px-6">
          <div className="flex items-center gap-3">
            <span
              className={`inline-flex items-center gap-1.5 ${
                upiLaunched ? 'text-emerald-600 dark:text-emerald-400' : 'text-baby-600 dark:text-baby-400'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold text-white ${
                  upiLaunched ? 'bg-emerald-600' : 'bg-baby-600'
                }`}
              >
                {upiLaunched ? '✓' : '1'}
              </span>
              Pay ₹{order.amountInr} via UPI
            </span>
            <ArrowRight className="h-3.5 w-3.5 text-slate-400" />
            <span
              className={`inline-flex items-center gap-1.5 ${
                upiLaunched ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <span
                className={`flex h-5 w-5 items-center justify-center rounded-full text-[10px] font-bold ${
                  upiLaunched
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                2
              </span>
              Enter UTR → Instant Unlock
            </span>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100/90 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            <Clock className="h-3 w-3" />
            {mins}:{secs}
          </span>
        </div>
      )}

      {error && (
        <div className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:mx-6 sm:text-sm">
          {error}
        </div>
      )}

      {order.status === 'PENDING_PAYMENT' ? (
        <div className="grid gap-5 p-4 sm:gap-6 sm:p-6 md:grid-cols-[260px_1fr]">
          {/* Step 1: Pay via UPI App / QR */}
          <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50 p-4 text-center dark:border-slate-800 dark:bg-slate-950 sm:p-5">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-baby-600 dark:text-baby-400">
              <Smartphone className="h-3.5 w-3.5" />
              Step 1: Pay ₹{order.amountInr}
            </div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="UPI Payment QR Code"
                className="mt-3 h-44 w-44 rounded-xl border border-slate-200 bg-white p-2 shadow-sm sm:h-48 sm:w-48"
              />
            )}
            <div className="mt-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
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
              }}
              className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-baby-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition active:scale-[0.98] hover:bg-baby-700"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Pay ₹{order.amountInr} via UPI App
            </a>
            <p className="mt-2 text-[10px] text-slate-500">
              Works with GPay, PhonePe, Paytm, BHIM &amp; all bank apps
            </p>
          </div>

          {/* Step 2: Enter 12-Digit UTR for Instant Zero-Wait Unlock */}
          <form
            ref={utrSectionRef}
            onSubmit={handleSubmitUtr}
            className={`flex flex-col justify-between space-y-4 rounded-2xl border p-4 transition sm:p-5 ${
              upiLaunched || returnedFromUpi
                ? 'border-emerald-400 bg-emerald-50/40 ring-2 ring-emerald-500/20 dark:border-emerald-600/60 dark:bg-emerald-950/20'
                : 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900/50'
            }`}
          >
            <div className="space-y-3.5">
              {(upiLaunched || returnedFromUpi) && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/50 dark:text-emerald-200">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Done paying in your UPI app? Paste the <strong>12-digit UTR / Ref No.</strong> below to unlock your{' '}
                    {productNoun.toLowerCase()} immediately!
                  </span>
                </div>
              )}

              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Step 2: Instant Access Activation
                </div>
                <h2 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                  Enter UPI UTR to Unlock Now
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  After paying <strong className="text-slate-800 dark:text-slate-200">₹{order.amountInr}</strong>, open
                  the receipt in PhonePe / GPay / Paytm, copy the <strong>12-digit UTR / UPI Ref No.</strong>, and tap
                  unlock below. No admin wait!
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    12-Digit UPI UTR / Reference Number *
                  </label>
                  <span
                    className={`text-[11px] font-bold tabular-nums ${
                      cleanedLength >= 12 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {cleanedLength >= 12 ? `${cleanedLength} chars ready ✓` : `${cleanedLength}/12+ chars`}
                  </span>
                </div>
                <input
                  ref={utrInputRef}
                  type="text"
                  required
                  minLength={12}
                  maxLength={32}
                  autoComplete="off"
                  value={utrNumber}
                  onChange={(e) => setUtrNumber(e.target.value)}
                  placeholder="e.g. 435512345678"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm font-semibold tracking-wider text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Your UPI ID (Optional)
                </label>
                <input
                  type="text"
                  value={payerVpa}
                  onChange={(e) => setPayerVpa(e.target.value)}
                  placeholder="e.g. student@oksbi"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="submit"
                disabled={submitting || cleanedLength < 12}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-sm transition active:scale-[0.98] hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-55"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Unlocking Your Access...' : `Confirm Payment & Unlock ${productNoun}`}
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Zero admin approval wait • Duplicate or fake UTRs are automatically blocked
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
                ? 'Your course access is active immediately. Opening your course content now...'
                : productType === 'TEST_SERIES'
                  ? 'Your CBT test series access is active immediately. Opening tests now...'
                  : 'Your Study PDF access is active immediately. Opening your PDF viewer now...'
              : 'This order is no longer active. Create a new checkout or message us in Chats if your amount was debited.'}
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
