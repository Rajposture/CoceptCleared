'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FileText,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiRequest, ApiClientError } from '@/lib/api';
import { invalidateCache } from '@/lib/cache';
import { BrandLogo } from '@/components/BrandLogo';

interface IndependentUpiLinks {
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
  default: string;
}

interface OrderCheckoutPayload {
  orderId: string;
  orderNumber: string;
  baseAmountInr?: number;
  discountInr?: number;
  amountInr: number;
  merchantName: string;
  merchantUpiId?: string | null;
  gatewayMode?: 'INDEPENDENT_UPI';
  upiLinks?: IndependentUpiLinks | null;
  status: 'PENDING_PAYMENT' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'EXPIRED';
  expiresAt: string;
  purchaseId?: string | null;
  product?: { id?: string; title: string; product_type: string; reference_id?: string | null } | null;
}

interface VerifyStatusResponse {
  verified: boolean;
  status: OrderCheckoutPayload['status'];
  purchaseId?: string | null;
  reason?: string;
}

interface NativeUpiCallbackDetail {
  orderNumber?: string;
  resultCode?: number;
  status?: string;
  responseCode?: string;
  txnId?: string;
  approvalRefNo?: string;
  txnRef?: string;
  rawResponse?: string;
  elapsedMs?: number;
}

declare global {
  interface Window {
    ConceptClearedNative?: {
      openExternalAuth?: (url: string) => void;
      openUpiUrl?: (url: string) => void;
      openUpiPayment?: (url: string, orderNumber: string) => void;
      openPdfBase64?: (base64Pdf: string, fileName: string) => void;
      saveQrBase64?: (base64Png: string, fileName: string) => void;
    };
    __onConceptClearedUpiResult?: (detail: NativeUpiCallbackDetail) => void;
    __conceptClearedPendingUpiResult?: NativeUpiCallbackDetail | null;
  }
}

const UPI_APPS: Array<{
  id: 'gpay' | 'phonepe' | 'paytm' | 'bhim';
  name: string;
  subtitle: string;
  badgeText: string;
  badgeClass: string;
  ringClass: string;
}> = [
  {
    id: 'gpay',
    name: 'Google Pay',
    subtitle: 'Instant GPay UPI',
    badgeText: 'GPay',
    badgeClass: 'bg-blue-600 text-white',
    ringClass: 'hover:border-blue-400 dark:hover:border-blue-500/70',
  },
  {
    id: 'phonepe',
    name: 'PhonePe',
    subtitle: 'Instant PhonePe UPI',
    badgeText: 'Pe',
    badgeClass: 'bg-purple-700 text-white',
    ringClass: 'hover:border-purple-400 dark:hover:border-purple-500/70',
  },
  {
    id: 'paytm',
    name: 'Paytm',
    subtitle: 'Instant Paytm UPI',
    badgeText: 'Paytm',
    badgeClass: 'bg-sky-500 text-white',
    ringClass: 'hover:border-sky-400 dark:hover:border-sky-500/70',
  },
  {
    id: 'bhim',
    name: 'BHIM UPI',
    subtitle: 'BHIM / Bank UPI',
    badgeText: 'BHIM',
    badgeClass: 'bg-emerald-600 text-white',
    ringClass: 'hover:border-emerald-400 dark:hover:border-emerald-500/70',
  },
];

function formatInr(amount: number): string {
  return Number.isInteger(amount) ? String(amount) : Number(amount).toFixed(2);
}

export default function CheckoutVerificationPage() {
  const params = useParams<{ orderId: string }>();
  const router = useRouter();
  const mountedRef = useRef(true);
  const autoRedirectedRef = useRef(false);
  const verifyInFlightRef = useRef(false);
  const confirmingNativeRef = useRef(false);

  const [order, setOrder] = useState<OrderCheckoutPayload | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [confirmingNative, setConfirmingNative] = useState(false);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [activeAppName, setActiveAppName] = useState<string | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [savedQrMsg, setSavedQrMsg] = useState<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchOrder = useCallback(async () => {
    try {
      const res = await apiRequest<OrderCheckoutPayload>(`/payments/orders/${params.orderId}/qr`, {
        auth: true,
      });
      if (!mountedRef.current) return;
      setError(null);
      setOrder(res.data);
      if (res.data.status === 'APPROVED') {
        invalidateCache('auth:');
        invalidateCache('pub:');
      }
      const parsedExpiry = new Date(res.data.expiresAt).getTime();
      const diff = Number.isFinite(parsedExpiry)
        ? Math.max(0, Math.floor((parsedExpiry - Date.now()) / 1000))
        : 2700;
      setSecondsLeft(diff);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err instanceof ApiClientError ? err.message : 'Unable to load payment order');
    }
  }, [params.orderId]);

  const checkPaymentStatus = useCallback(
    async (options?: { silent?: boolean }) => {
      if (verifyInFlightRef.current || confirmingNativeRef.current) return;
      verifyInFlightRef.current = true;
      const silent = options?.silent ?? false;

      if (!silent && mountedRef.current) {
        setCheckingStatus(true);
        setError(null);
        setStatusNotice(null);
      }

      try {
        const res = await apiRequest<VerifyStatusResponse>(`/payments/orders/${params.orderId}/verify`, {
          method: 'POST',
          auth: true,
        });
        if (!mountedRef.current) return;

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

        if (res.data.status === 'EXPIRED') {
          await fetchOrder();
          return;
        }

        if (!silent && mountedRef.current) {
          setStatusNotice(
            'Payment has not been confirmed yet. Complete your UPI transfer in GPay / PhonePe / Paytm to unlock immediately.'
          );
        }
      } catch (err) {
        if (!silent && mountedRef.current) {
          setError(err instanceof ApiClientError ? err.message : 'Unable to check payment status right now.');
        }
      } finally {
        verifyInFlightRef.current = false;
        if (!silent && mountedRef.current) {
          setCheckingStatus(false);
        }
      }
    },
    [params.orderId, fetchOrder]
  );

  // Listen for native Android APK UPI Intent result returned immediately by GPay / PhonePe / Paytm / BHIM
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleNativeUpiResult = (detail: NativeUpiCallbackDetail) => {
      if (!mountedRef.current || confirmingNativeRef.current) return;
      window.__conceptClearedPendingUpiResult = null;
      const status = (detail?.status || '').toUpperCase();
      const elapsedMs = typeof detail?.elapsedMs === 'number' ? detail.elapsedMs : 5000;

      if (status === 'SUCCESS') {
        confirmingNativeRef.current = true;
        setConfirmingNative(true);
        setError(null);
        setStatusNotice(null);

        void apiRequest<VerifyStatusResponse>(`/payments/orders/${params.orderId}/native-upi-confirm`, {
          method: 'POST',
          auth: true,
          body: {
            status,
            responseCode: detail.responseCode || undefined,
            txnId: detail.txnId || undefined,
            approvalRefNo: detail.approvalRefNo || undefined,
            txnRef: detail.txnRef || undefined,
            rawResponse: detail.rawResponse || undefined,
          },
        })
          .then(async (res) => {
            if (!mountedRef.current) return;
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
            } else {
              setStatusNotice(res.data.reason || 'UPI payment did not complete. Please try again.');
            }
          })
          .catch((err) => {
            if (!mountedRef.current) return;
            setError(err instanceof ApiClientError ? err.message : 'Could not confirm UPI payment.');
          })
          .finally(() => {
            confirmingNativeRef.current = false;
            if (mountedRef.current) setConfirmingNative(false);
          });
        return;
      }

      if (status === 'FAILURE' || status === 'FAILED') {
        setStatusNotice('UPI payment failed in your UPI app. No access was unlocked — please try again.');
        return;
      }

      if (status === 'CANCELLED') {
        if (elapsedMs >= 1500) {
          setStatusNotice('UPI app was closed before payment completed. Tap any UPI app below when ready.');
        }
        return;
      }

      // SUBMITTED / UNKNOWN: check server status immediately
      void checkPaymentStatus({ silent: true });
    };

    window.__onConceptClearedUpiResult = handleNativeUpiResult;

    // Also consume any UPI result delivered while the WebView was recovering from low-RAM backgrounding
    if (window.__conceptClearedPendingUpiResult) {
      handleNativeUpiResult(window.__conceptClearedPendingUpiResult);
    }

    return () => {
      delete window.__onConceptClearedUpiResult;
    };
  }, [params.orderId, fetchOrder, checkPaymentStatus]);

  // Initial load
  useEffect(() => {
    void fetchOrder();
  }, [fetchOrder]);

  // Generate dynamic UPI QR code locally locked to exact full amount + Order #
  useEffect(() => {
    const qrPayload = order?.status === 'PENDING_PAYMENT' ? order.upiLinks?.default : null;
    if (!qrPayload) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(qrPayload, {
      width: 320,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled && mountedRef.current) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [order?.status, order?.upiLinks?.default]);

  const orderIdVal = order?.orderId;
  const orderStatusVal = order?.status;

  // Live countdown timer while pending
  useEffect(() => {
    if (!orderIdVal || orderStatusVal !== 'PENDING_PAYMENT') return;
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s === null ? null : s > 0 ? s - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [orderIdVal, orderStatusVal]);

  // Check immediately when student switches back from GPay / PhonePe / Paytm
  useEffect(() => {
    if (!orderIdVal || orderStatusVal !== 'PENDING_PAYMENT') return;
    const handleResume = () => {
      if (document.visibilityState === 'visible') {
        void checkPaymentStatus({ silent: true });
      }
    };
    const handleFocus = () => {
      void checkPaymentStatus({ silent: true });
    };
    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('focus', handleFocus);
    return () => {
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('focus', handleFocus);
    };
  }, [orderIdVal, orderStatusVal, checkPaymentStatus]);

  // Background polling while pending (for web QR & bank-alert bridge settlements)
  useEffect(() => {
    if (!orderIdVal || orderStatusVal !== 'PENDING_PAYMENT') return;
    const poller = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkPaymentStatus({ silent: true });
      }
    }, 3500);
    return () => window.clearInterval(poller);
  }, [orderIdVal, orderStatusVal, checkPaymentStatus]);

  const orderPurchaseIdVal = order?.purchaseId ?? null;
  const orderProductTypeVal = order?.product?.product_type ?? null;
  const orderProductRefIdVal = order?.product?.reference_id ?? null;

  // Immediately redirect straight into the unlocked Course Content / PDF Viewer / CBT Tests (zero wait, zero reload)
  useEffect(() => {
    if (orderStatusVal !== 'APPROVED' || autoRedirectedRef.current) return;
    // For standalone Master PDFs, wait until purchaseId is available before redirecting to /viewer/[purchaseId]
    if (orderProductTypeVal === 'NOTE' && !orderPurchaseIdVal) return;

    invalidateCache('auth:');
    invalidateCache('pub:');

    const pType = orderProductTypeVal || 'NOTE';
    let targetHref = '/store?tab=courses&unlocked=1';
    if (pType === 'COURSE' && orderProductRefIdVal) {
      targetHref = `/courses/${orderProductRefIdVal}?tab=content&unlocked=1`;
    } else if (pType === 'NOTE' && orderPurchaseIdVal) {
      targetHref = `/viewer/${orderPurchaseIdVal}`;
    } else if (pType === 'TEST_SERIES') {
      targetHref = '/store?tab=tests&unlocked=1';
    }

    const dest = targetHref;
    const timer = window.setTimeout(() => {
      if (autoRedirectedRef.current) return;
      autoRedirectedRef.current = true;
      router.replace(dest);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [orderStatusVal, orderPurchaseIdVal, orderProductTypeVal, orderProductRefIdVal, router]);

  const handleOpenUpiApp = useCallback(
    (appName: string, targetUri: string | null | undefined) => {
      if (!targetUri) return;
      setError(null);
      setStatusNotice(null);
      setActiveAppName(appName);

      if (typeof window !== 'undefined') {
        window.__conceptClearedPendingUpiResult = null;
        if (typeof window.ConceptClearedNative?.openUpiPayment === 'function') {
          window.ConceptClearedNative.openUpiPayment(targetUri, order?.orderNumber || '');
          return;
        }
        if (typeof window.ConceptClearedNative?.openUpiUrl === 'function') {
          window.ConceptClearedNative.openUpiUrl(targetUri);
          return;
        }
      }
      window.location.href = targetUri;
    },
    [order?.orderNumber]
  );

  const handleSaveQr = useCallback(() => {
    if (!qrDataUrl || !order) return;
    const fileName = `ConceptCleared_UPI_${order.orderNumber}.png`;
    const base64Only = qrDataUrl.replace(/^data:image\/png;base64,/, '');

    if (typeof window !== 'undefined' && typeof window.ConceptClearedNative?.saveQrBase64 === 'function') {
      window.ConceptClearedNative.saveQrBase64(base64Only, fileName);
      setSavedQrMsg('QR saved to your Gallery! Open GPay / PhonePe / Paytm → Scan from Gallery.');
      setActiveAppName('UPI QR');
      return;
    }

    const link = document.createElement('a');
    link.href = qrDataUrl;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setSavedQrMsg('QR downloaded! Open GPay / PhonePe / Paytm → Scan from Gallery.');
    setActiveAppName('UPI QR');
  }, [qrDataUrl, order]);

  const handleCopyUpiId = useCallback(async () => {
    if (!order?.merchantUpiId) return;
    try {
      await navigator.clipboard.writeText(order.merchantUpiId);
      setCopiedUpi(true);
      window.setTimeout(() => {
        if (mountedRef.current) setCopiedUpi(false);
      }, 2200);
    } catch {
      // Ignore clipboard failure
    }
  }, [order?.merchantUpiId]);

  if (!order) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
        {error || 'Loading ConceptCleared Pay...'}
      </div>
    );
  }

  const safeSeconds = secondsLeft ?? 0;
  const mins = Math.floor(safeSeconds / 60);
  const secs = String(safeSeconds % 60).padStart(2, '0');
  const sessionExpiredLocally = order.status === 'PENDING_PAYMENT' && secondsLeft !== null && secondsLeft === 0;
  const formattedAmount = formatInr(Number(order.amountInr));

  const productType = order.product?.product_type || 'NOTE';
  const productNoun =
    productType === 'COURSE'
      ? 'Course'
      : productType === 'TEST_SERIES'
        ? 'Test Series'
        : productType === 'BUNDLE'
          ? 'Study Bundle'
          : 'Study PDF';

  const storeSuccessHref =
    productType === 'COURSE' && order.product?.reference_id
      ? `/store?tab=courses&unlocked=${encodeURIComponent(order.product.reference_id)}`
      : productType === 'NOTE' && order.purchaseId
        ? `/store?tab=notes&unlocked=${encodeURIComponent(order.purchaseId)}`
        : '/store?tab=tests&unlocked=1';

  return (
    <div className="mx-auto max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      {/* 100% Independent ConceptCleared Pay Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 px-4 py-4 text-white sm:px-6 sm:py-5">
        <div className="flex min-w-0 items-center gap-3">
          <BrandLogo size={38} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              ConceptCleared Pay • 0% Fee Direct UPI
            </div>
            <div className="truncate text-sm font-bold sm:text-base">
              {order.product?.title || 'MHT-CET Study Order'}
            </div>
          </div>
        </div>
        <div className="shrink-0 text-right">
          <div className="text-[11px] text-slate-300 sm:text-xs">Order #{order.orderNumber}</div>
          <div className="text-xl font-extrabold tabular-nums sm:text-2xl">₹{formattedAmount}</div>
        </div>
      </div>

      {error && (
        <div className="mx-4 mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300 sm:mx-6 sm:text-sm">
          {error}
        </div>
      )}

      {order.status === 'PENDING_PAYMENT' && !sessionExpiredLocally ? (
        <div className="space-y-5 p-5 sm:p-7">
          {confirmingNative ? (
            <div className="space-y-3 py-8 text-center">
              <RefreshCw className="mx-auto h-12 w-12 animate-spin text-emerald-500" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Payment Successful — Unlocking Your {productNoun}...
              </h2>
              <p className="mx-auto max-w-sm text-xs text-slate-500 dark:text-slate-400">
                Activating access to ₹{formattedAmount} order and taking you straight to your unlocked library...
              </p>
            </div>
          ) : (
            <>
              {/* Status Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 px-3 py-1 text-[11px] font-bold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                  <Clock className="h-3.5 w-3.5" />
                  Valid for {mins}:{secs}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Instant unlock after UPI payment
                </span>
              </div>

              {activeAppName && (
                <div className="flex items-start gap-3 rounded-2xl border border-baby-200 bg-baby-50/80 p-3.5 dark:border-baby-900/60 dark:bg-slate-800/60">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-baby-600 dark:text-baby-400" />
                  <div className="text-xs leading-relaxed text-slate-800 dark:text-slate-200">
                    <span className="font-bold">Waiting for {activeAppName} confirmation...</span> Complete ₹
                    {formattedAmount} and your {productNoun.toLowerCase()} will unlock and open in Store automatically!
                  </div>
                </div>
              )}

              {savedQrMsg && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
                  {savedQrMsg}
                </div>
              )}

              {statusNotice && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  {statusNotice}
                </div>
              )}

              {order.upiLinks ? (
                <div className="grid gap-5 md:grid-cols-12 md:items-start">
                  {/* Primary: 1-Tap Direct UPI App Buttons (Instant Native Android Result!) */}
                  <div className="space-y-3 md:col-span-7">
                    <div>
                      <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                        Pay ₹{formattedAmount} via UPI App
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Tap any UPI app below — right after UPI payment succeeds, your {productNoun.toLowerCase()}{' '}
                        unlocks automatically with zero UTR entry.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {UPI_APPS.map((app) => {
                        const uri = order.upiLinks?.[app.id] || order.upiLinks?.default;
                        if (!uri) return null;
                        return (
                          <button
                            key={app.id}
                            type="button"
                            onClick={() => handleOpenUpiApp(app.name, uri)}
                            className={`group flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 text-left shadow-2xs transition active:scale-[0.98] dark:border-slate-800 dark:bg-slate-950/80 ${app.ringClass}`}
                          >
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[10px] font-black tracking-tight shadow-xs ${app.badgeClass}`}
                            >
                              {app.badgeText}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-slate-900 dark:text-white sm:text-sm">
                                {app.name}
                              </div>
                              <div className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                                {app.subtitle}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleOpenUpiApp('UPI App', order.upiLinks?.default)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-3.5 text-sm font-bold text-white shadow-md transition hover:opacity-95 active:scale-[0.98]"
                    >
                      <Smartphone className="h-4 w-4" />
                      Pay ₹{formattedAmount} via Any UPI App
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Secondary: Live Dynamic UPI QR (Desktop & Second-Phone Scan) */}
                  <div className="flex flex-col items-center rounded-2xl border border-slate-200 bg-slate-50/75 p-4 text-center dark:border-slate-800 dark:bg-slate-950/60 md:col-span-5">
                    <div className="mb-2 inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200">
                      <QrCode className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Scan &amp; Pay ₹{formattedAmount}
                    </div>
                    {qrDataUrl ? (
                      <div className="rounded-2xl bg-white p-2.5 shadow-sm">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={qrDataUrl}
                          alt={`ConceptCleared Pay UPI QR for ₹${formattedAmount}`}
                          className="h-44 w-44 rounded-lg"
                        />
                      </div>
                    ) : (
                      <div className="flex h-44 w-44 items-center justify-center rounded-2xl bg-white text-xs text-slate-400">
                        Generating QR...
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleSaveQr}
                      disabled={!qrDataUrl}
                      className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-800 shadow-2xs transition hover:bg-slate-50 active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                      Save QR to Gallery
                    </button>

                    {order.merchantUpiId && (
                      <button
                        type="button"
                        onClick={() => void handleCopyUpiId()}
                        className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                      >
                        {copiedUpi ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span className="truncate">{copiedUpi ? 'UPI ID Copied!' : order.merchantUpiId}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-center text-xs font-medium text-amber-800 dark:border-amber-900/50 dark:bg-amber-950/40 dark:text-amber-200">
                  This older payment session is no longer active. Please go back and start a fresh checkout.
                </div>
              )}

              {/* Footer Status Check */}
              <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
                <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                    Zero UTR entry • Zero admin approval • Direct unlock
                  </div>
                  <button
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => void checkPaymentStatus()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                    {checkingStatus ? 'Checking...' : 'Check Unlock Status'}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        /* Unlocked / Closed / Expired Status */
        <div className="p-8 text-center">
          {order.status === 'APPROVED' ? (
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-500" />
          ) : order.status === 'REJECTED' || order.status === 'EXPIRED' || sessionExpiredLocally ? (
            <XCircle className="mx-auto h-14 w-14 text-red-500" />
          ) : (
            <RefreshCw className="mx-auto h-14 w-14 animate-spin text-baby-500" />
          )}

          <h2 className="mt-4 text-xl font-bold">
            {order.status === 'APPROVED'
              ? `Payment Confirmed — Opening Your Unlocked ${productNoun} Now!`
              : order.status === 'REJECTED'
                ? 'Order Access Revoked'
                : order.status === 'EXPIRED' || sessionExpiredLocally
                  ? 'Payment Session Expired'
                  : 'Checking Payment Status...'}
          </h2>

          <p className="mx-auto mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
            {order.status === 'APPROVED'
              ? productType === 'COURSE'
                ? 'Your course and all course PDFs are unlocked! Opening Course Content immediately...'
                : productType === 'TEST_SERIES'
                  ? 'Your CBT test series is unlocked! Opening Store immediately...'
                  : 'Your Master PDF is unlocked! Opening PDF viewer immediately...'
              : 'This payment session is no longer active. Start a fresh checkout or message us in Chats if money was debited.'}
          </p>

          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {order.status === 'APPROVED' && productType === 'COURSE' && order.product?.reference_id && (
              <Link
                href={`/courses/${order.product.reference_id}?tab=content&unlocked=1`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                Open Unlocked Course Now
              </Link>
            )}
            {order.status === 'APPROVED' && productType === 'NOTE' && order.purchaseId && (
              <Link
                href={`/viewer/${order.purchaseId}`}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500"
              >
                <FileText className="h-4 w-4" />
                Open Unlocked PDF Now
              </Link>
            )}
            {order.status === 'APPROVED' && (
              <Link
                href={storeSuccessHref}
                className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                Go to Store
              </Link>
            )}
            {order.status !== 'APPROVED' && (
              <Link
                href="/store"
                className="rounded-xl bg-baby-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-baby-600"
              >
                Back to Store
              </Link>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
