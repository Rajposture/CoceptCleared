import crypto from 'crypto';
import { env } from '../config/env';

const CASHFREE_API_VERSION = '2023-08-01';

export type PaymentGatewayMode = 'CASHFREE' | 'UNCONFIGURED';

export function isCashfreeConfigured(): boolean {
  return Boolean(env.CASHFREE_APP_ID && env.CASHFREE_SECRET_KEY);
}

export function getActivePaymentGatewayMode(): PaymentGatewayMode {
  return isCashfreeConfigured() ? 'CASHFREE' : 'UNCONFIGURED';
}

function getCashfreeBaseUrl(): string {
  return env.CASHFREE_ENV === 'sandbox'
    ? 'https://sandbox.cashfree.com/pg'
    : 'https://api.cashfree.com/pg';
}

function getCashfreeHeaders(): Record<string, string> {
  if (!env.CASHFREE_APP_ID || !env.CASHFREE_SECRET_KEY) {
    throw new Error('Cashfree credentials are not configured');
  }
  return {
    'Content-Type': 'application/json',
    'x-api-version': CASHFREE_API_VERSION,
    'x-client-id': env.CASHFREE_APP_ID,
    'x-client-secret': env.CASHFREE_SECRET_KEY,
  };
}

function normalizePhoneForCashfree(rawPhone?: string | null): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) return digits;
  if (digits.length === 12 && digits.startsWith('91') && /^[6-9]/.test(digits.slice(2))) {
    return digits.slice(2);
  }
  // Fallback valid 10-digit placeholder when student profile has no phone saved
  return '9999999999';
}

export interface CashfreeLinkResult {
  cfLinkId: string;
  linkId: string;
  linkUrl: string;
  linkStatus: string;
}

/**
 * Creates a hosted Cashfree UPI Payment Link (`POST /pg/links`) with automatic return redirect
 * directly back to ConceptCleared after UPI payment completion.
 */
export async function createCashfreePaymentLink(params: {
  orderId: string;
  orderNumber: string;
  amountInr: number;
  purpose: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string | null;
  expiresAtIso: string;
}): Promise<CashfreeLinkResult> {
  const frontendBase = env.FRONTEND_URL.replace(/\/+$/, '');
  const returnUrl = `${frontendBase}/checkout/${params.orderId}?cf_return=1`;

  const linkMeta: Record<string, unknown> = {
    return_url: returnUrl,
    upi_intent: true,
  };
  if (env.BACKEND_PUBLIC_URL) {
    linkMeta.notify_url = `${env.BACKEND_PUBLIC_URL.replace(/\/+$/, '')}/api/v1/payments/webhooks/cashfree`;
  }

  const body = {
    link_id: params.orderNumber,
    link_amount: Number(params.amountInr.toFixed(2)),
    link_currency: 'INR',
    link_purpose: params.purpose.slice(0, 120),
    link_partial_payments: false,
    link_auto_reminders: false,
    link_expiry_time: params.expiresAtIso,
    customer_details: {
      customer_name: (params.customerName || 'Student').slice(0, 60),
      customer_email: params.customerEmail,
      customer_phone: normalizePhoneForCashfree(params.customerPhone),
    },
    link_notify: {
      send_sms: false,
      send_email: false,
    },
    link_meta: linkMeta,
  };

  const resp = await fetch(`${getCashfreeBaseUrl()}/links`, {
    method: 'POST',
    headers: getCashfreeHeaders(),
    body: JSON.stringify(body),
  });

  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok || typeof data.link_url !== 'string') {
    const msg = typeof data.message === 'string' ? data.message : `Cashfree link creation failed (HTTP ${resp.status})`;
    throw new Error(msg);
  }

  return {
    cfLinkId: String(data.cf_link_id ?? ''),
    linkId: String(data.link_id ?? params.orderNumber),
    linkUrl: data.link_url,
    linkStatus: String(data.link_status ?? 'ACTIVE'),
  };
}

export interface CashfreeLinkVerification {
  paid: boolean;
  linkStatus: string;
  amountPaidInr: number;
  bankReference: string | null;
}

/**
 * Authoritative server-to-server check with Cashfree (`GET /pg/links/{link_id}` + `/orders`).
 * Guarantees content unlocks ONLY when Cashfree confirms `link_status === 'PAID'` and full amount received.
 */
export async function fetchCashfreeLinkStatus(orderNumber: string): Promise<CashfreeLinkVerification> {
  const headers = getCashfreeHeaders();
  const baseUrl = getCashfreeBaseUrl();

  const resp = await fetch(`${baseUrl}/links/${encodeURIComponent(orderNumber)}`, {
    method: 'GET',
    headers,
  });

  const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
  if (!resp.ok) {
    const msg = typeof data.message === 'string' ? data.message : `Cashfree verification failed (HTTP ${resp.status})`;
    throw new Error(msg);
  }

  const linkStatus = String(data.link_status ?? 'ACTIVE').toUpperCase();
  const amountPaidInr = Number(data.link_amount_paid ?? 0);
  const linkAmountInr = Number(data.link_amount ?? 0);
  const paid = linkStatus === 'PAID' && amountPaidInr >= linkAmountInr && amountPaidInr > 0;

  let bankReference: string | null = null;
  if (paid) {
    // Best-effort lookup of the actual bank UTR / Cashfree order reference
    try {
      const ordersResp = await fetch(`${baseUrl}/links/${encodeURIComponent(orderNumber)}/orders`, {
        method: 'GET',
        headers,
      });
      if (ordersResp.ok) {
        const ordersData = (await ordersResp.json().catch(() => [])) as Array<Record<string, unknown>>;
        if (Array.isArray(ordersData)) {
          const paidOrd = ordersData.find((o) => String(o.order_status || '').toUpperCase() === 'PAID') ?? ordersData[0];
          const rawRef = String(paidOrd?.cf_order_id ?? paidOrd?.order_id ?? data.cf_link_id ?? '');
          const cleaned = rawRef.toUpperCase().replace(/[^A-Z0-9]/g, '');
          if (cleaned.length >= 8) {
            bankReference = cleaned;
          }
        }
      }
    } catch {
      // Fallback to cf_link_id below
    }

    if (!bankReference) {
      const fallbackDigits = String(data.cf_link_id || Date.now()).replace(/\D/g, '').padStart(10, '0');
      bankReference = `CF${fallbackDigits}`.slice(0, 28);
    }
  }

  return {
    paid,
    linkStatus,
    amountPaidInr,
    bankReference,
  };
}

/**
 * Verifies Cashfree webhook signature (`x-webhook-signature` = Base64 HMAC-SHA256 of `timestamp + rawBody`).
 */
export function verifyCashfreeWebhookSignature(params: {
  rawBody: Buffer;
  timestamp: string;
  signature: string;
  secretKey: string;
}): boolean {
  if (!params.timestamp || !params.signature || !params.secretKey) return false;
  const signedPayload = `${params.timestamp}${params.rawBody.toString('utf8')}`;
  const expected = crypto.createHmac('sha256', params.secretKey).update(signedPayload).digest('base64');
  const expectedBuf = Buffer.from(expected, 'utf8');
  const receivedBuf = Buffer.from(params.signature.trim(), 'utf8');
  return expectedBuf.length === receivedBuf.length && crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

/**
 * Formats a Cashfree payment reference / UTR to satisfy `activate_upi_payment`'s
 * `^[A-Z0-9]{12,30}$` (>= 8 numeric digits) constraint cleanly.
 */
export function normalizeGatewayPaymentRef(rawRef: string | null | undefined, orderNumber: string): string {
  const cleaned = (rawRef || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (cleaned.length >= 12 && cleaned.length <= 30 && digits.length >= 8) {
    return cleaned;
  }
  const orderDigits = orderNumber.replace(/\D/g, '');
  const numericTail = `${digits}${orderDigits}${String(Date.now()).slice(-6)}`.slice(0, 16);
  const candidate = `CF${numericTail}`.slice(0, 24);
  return candidate.length >= 12 ? candidate : candidate.padEnd(12, '0');
}
