export interface UpiPaymentUriParams {
  upiId: string;
  merchantName: string;
  amountInr: number;
  orderNumber: string;
  note?: string;
}

export function buildUpiPaymentUri(params: UpiPaymentUriParams): string {
  const query = new URLSearchParams({
    pa: params.upiId.trim(),
    pn: params.merchantName.trim(),
    am: params.amountInr.toFixed(2),
    cu: 'INR',
    tr: params.orderNumber,
    tn: params.note || `Order ${params.orderNumber}`,
  });
  return `upi://pay?${query.toString()}`;
}
