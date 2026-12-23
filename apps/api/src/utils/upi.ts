export interface UpiPaymentUriParams {
  upiId: string;
  merchantName: string;
  amountInr: number;
  orderNumber: string;
  note?: string;
}

export interface IndependentUpiLinks {
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
  default: string;
}

export function buildUpiQueryString(params: UpiPaymentUriParams): string {
  const query = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.merchantName.trim(),
    am: params.amountInr.toFixed(2),
    cu: 'INR',
    tr: params.orderNumber,
    tn: params.note || `ConceptCleared ${params.orderNumber}`,
  });
  return query.toString();
}

export function buildUpiPaymentUri(params: UpiPaymentUriParams): string {
  return `upi://pay?${buildUpiQueryString(params)}`;
}

/**
 * Generates direct native app UPI URIs for all major Indian UPI apps directly to the merchant's own UPI ID
 * (zero third-party payment gateway dependencies).
 */
export function buildIndependentUpiLinks(params: UpiPaymentUriParams): IndependentUpiLinks {
  const qs = buildUpiQueryString(params);
  return {
    gpay: `tez://upi/pay?${qs}`,
    phonepe: `phonepe://pay?${qs}`,
    paytm: `paytmmp://pay?${qs}`,
    bhim: `bhim://pay?${qs}`,
    default: `upi://pay?${qs}`,
  };
}

/**
 * Derives all app-specific UPI URIs from an already-stored `upi://pay?...` URI.
 */
export function expandUpiUriToAppLinks(upiUri: string | null | undefined): IndependentUpiLinks | null {
  if (!upiUri || !upiUri.toLowerCase().startsWith('upi://pay?')) return null;
  const qs = upiUri.slice('upi://pay?'.length);
  if (!qs.includes('pa=')) return null;
  return {
    gpay: `tez://upi/pay?${qs}`,
    phonepe: `phonepe://pay?${qs}`,
    paytm: `paytmmp://pay?${qs}`,
    bhim: `bhim://pay?${qs}`,
    default: upiUri,
  };
}
