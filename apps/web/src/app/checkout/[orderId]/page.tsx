'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { BrandLogo } from '@/components/BrandLogo';

interface OrderCheckoutPayload {
  orderId: string;
  orderNumber: string;
  amountInr: number;
  merchantName: string;
  paymentUrl?: string | null;
  gatewayMode?: 'CASHFREE';
  status: 'PENDING_PAYMENT' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  expiresAt: string;
  purchaseId?: string | null;
  product?: { id?: string; title: string; product_type: string; reference_id?: string | null } | null;
}

interface GatewayVerifyResponse {
  verified: boolean;
  status: OrderCheckoutPayload['status'];
  gatewayStatus?: string;
  purchaseId?: string | null;
}

export default function CheckoutVerificationPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const autoRedirectedRef = useRef(false);
  const autoVerifiedRef = useRef(false);

  const [order, setOrder] = useState<OrderCheckoutPayload | null>(null);
  const [verifyingGateway, setVerifyingGateway] = useState(false);
  const [gatewayNotice, setGatewayNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [isCashfreeReturn, setIsCashfreeReturn] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const qs = new URLSearchParams(window.location.search);
    if (qs.get('cf_return') === '1') {
      setIsCashfreeReturn(true);
    }
  }, []);

  const fetchOrder = useCallback(async () => {
    try {
      const res = await apiRequest<OrderCheckoutPayload>(`/payments/orders/${params.orderId}/qr`, {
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
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to load payment order');
    }
  }, [params.orderId]);

  const verifyPaymentStatus = useCallback(
    async (options?: { silent?: boolean; retryOnPending?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setVerifyingGateway(true);
        setError(null);
        setGatewayNotice(null);
      }
      try {
        const maxAttempts = options?.retryOnPending ? 4 : 1;
        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          const res = await apiRequest<GatewayVerifyResponse>(`/payments/orders/${params.orderId}/verify`, {
            method: 'POST',
            auth: true,
          });
          if (res.data.verified && res.data.status === 'APPROVED') {
            invalidateCache('auth:');
            invalidateCache('pub:');
            setOrder((prev) =>
              prev
                ? {
                    ...prev,
                    status: 'APPROVED',
                    purchaseId: res.data.purchaseId ?? prev.purchaseId ?? null,
                  }
                : prev
            );
            await fetchOrder();
            return;
          }
          if (res.data.status === 'EXPIRED' || attempt === maxAttempts - 1) {
            if (!silent) {
              setGatewayNotice(
                res.data.status === 'EXPIRED'
                  ? 'This payment session has expired. Please start a fresh checkout.'
                  : 'Payment has not completed yet. Complete your UPI payment to unlock your content automatically.'
              );
            }
            await fetchOrder();
            return;
          }
          // Brief pause so NPCI bank settlement can finish reporting to Cashfree
          await new Promise((resolve) => window.setTimeout(resolve, 2500));
        }
      } catch (err) {
        if (!silent) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to verify payment status right now.');
        }
      } finally {
        if (!silent) {
          setVerifyingGateway(false);
        }
      }
    },
    [params.orderId, fetchOrder]
  );

  useEffect(() => {
    void fetchOrder();
  }, [fetchOrder]);

  // Immediately verify payment with bank gateway when redirected straight back from UPI app
  useEffect(() => {
    if (!order || autoVerifiedRef.current) return;
    if (order.status === 'PENDING_PAYMENT' && isCashfreeReturn) {
      autoVerifiedRef.current = true;
      void verifyPaymentStatus({ retryOnPending: true });
    }
  }, [order, isCashfreeReturn, verifyPaymentStatus]);

  // When student returns from GPay / PhonePe / Paytm back into Chrome or Android APK, verify automatically
  useEffect(() => {
    if (!order || order.status !== 'PENDING_PAYMENT') return;
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void verifyPaymentStatus({ silent: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [order, verifyPaymentStatus]);

  // Automatically open the student's newly unlocked Course / PDF / Test Series right after payment confirmation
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
    }, 900);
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

  // Background poll while pending so webhook-confirmed payments unlock automatically
  useEffect(() => {
    if (!order || order.status !== 'PENDING_PAYMENT') return;
    const poller = window.setInterval(() => {
      void fetchOrder();
    }, 6000);
    return () => window.clearInterval(poller);
  }, [order, fetchOrder]);

  if (!order) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        {error || 'Loading ConceptCleared Pay...'}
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
          : 'Study PDF';

  return (
    <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-baby-900 px-4 py-4 text-white sm:px-6 sm:py-5">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo size={36} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-medium text-baby-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              ConceptCleared Pay • Instant Automatic Unlock
            </div>
            <div className="truncate text-sm font-bold sm:text-base">{order.product?.title || 'MHT-CET Study Order'}</div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[11px] text-slate-300 sm:text-xs">Order #{order.orderNumber}</div>
          <div className="text-xl font-extrabold tabular-nums sm:text-2xl">₹{order.amountInr}</div>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:mx-6 sm:text-sm">
          {error}
        </div>
      )}

      {order.status === 'PENDING_PAYMENT' ? (
        <div className="space-y-5 p-6 text-center sm:p-8">
          {verifyingGateway ? (
            <div className="space-y-3 py-6">
              <RefreshCw className="mx-auto h-12 w-12 animate-spin text-emerald-500" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Confirming Your UPI Payment...
              </h2>
              <p className="mx-auto max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Verifying bank settlement for ₹{order.amountInr}. Your {productNoun.toLowerCase()} will open
                automatically in a moment.
              </p>
            </div>
          ) : (
            <>
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Lock className="h-7 w-7" />
              </div>

              <div>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100/90 px-3 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <Clock className="h-3 w-3" />
                  Session valid for {mins}:{secs}
                </span>
                <h2 className="mt-3 text-xl font-extrabold text-slate-900 dark:text-white">
                  Pay ₹{order.amountInr} via UPI to Unlock Instantly
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500 dark:text-slate-400 sm:text-sm">
                  Pay using GPay, PhonePe, Paytm, or BHIM. Right after payment, you will be redirected straight back to
                  ConceptCleared and your {productNoun.toLowerCase()} will open automatically — no UTR or UPI ID entry
                  needed.
                </p>
              </div>

              {gatewayNotice && (
                <div className="mx-auto max-w-md rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  {gatewayNotice}
                </div>
              )}

              <div className="mx-auto flex max-w-sm flex-col gap-2.5">
                {order.paymentUrl ? (
                  <a
                    href={order.paymentUrl}
                    className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3.5 text-sm font-bold text-white shadow-md transition active:scale-[0.98] hover:bg-emerald-700"
                  >
                    <Smartphone className="h-4 w-4" />
                    Pay ₹{order.amountInr} via UPI Now
                    <ArrowRight className="h-4 w-4" />
                  </a>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                    This legacy payment session has expired. Please go back and start a fresh checkout.
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => void verifyPaymentStatus()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Already Paid? Check &amp; Unlock
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Zero UTR entry • Zero admin approval • Direct access after payment
              </div>
            </>
          )}
        </div>
      ) : (
        /* Unlocked / Closed Status */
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
              ? 'Payment Confirmed — Opening Your Material Now!'
              : order.status === 'REJECTED'
                ? 'Order Access Revoked'
                : order.status === 'EXPIRED'
                  ? 'Payment Session Expired'
                  : 'Checking Payment Status...'}
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {order.status === 'APPROVED'
              ? productType === 'COURSE'
                ? 'Your course and all course PDFs are unlocked! Redirecting directly to Course Content...'
                : productType === 'TEST_SERIES'
                  ? 'Your CBT test series is unlocked! Opening tests now...'
                  : 'Your Master PDF is unlocked! Opening your PDF viewer now...'
              : 'This payment session is no longer active. Start a fresh checkout or message us in Chats if money was debited.'}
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
