import crypto from 'crypto';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { customSettlementWebhookSchema } from '../validators/payments.schema';
import { Errors } from '../utils/errors';
import { sendPaymentReceiptEmail } from './email.service';

export function verifyPaymentSettlementSignature(rawBody: Buffer, signature: string, secret: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && crypto.timingSafeEqual(received, expected);
}

/**
 * Optional signed settlement webhook endpoint (HMAC-SHA256 over raw request bytes).
 * When `PAYMENT_SETTLEMENT_WEBHOOK_SECRET` is configured, a trusted bank/UPI settlement relay
 * can push signed settlement events to automatically unlock pending orders via `activate_upi_payment`.
 * Direct student UPI checkout does NOT depend on this secret being set.
 */
export async function processPaymentSettlementWebhook(params: { rawBody: Buffer; signature: string }) {
  const secret = env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET;
  if (!secret) {
    throw Errors.serviceUnavailable('Signed settlement webhook is not enabled on this server.');
  }
  if (!verifyPaymentSettlementSignature(params.rawBody, params.signature, secret)) {
    throw Errors.forbidden('Invalid payment settlement signature.');
  }

  let payload: unknown;
  try {
    payload = JSON.parse(params.rawBody.toString('utf8'));
  } catch {
    throw Errors.badRequest('Payment settlement webhook contains invalid JSON.');
  }

  const parsed = customSettlementWebhookSchema.safeParse(payload);
  if (!parsed.success) {
    throw Errors.badRequest('Payment settlement webhook has an invalid event shape.', parsed.error.flatten());
  }

  const { eventId, data } = parsed.data;
  const { data: order, error: orderError } = await supabaseAdmin
    .from('payment_orders')
    .select('id, user_id, product_id, order_number, final_amount_inr, status')
    .eq('order_number', data.orderNumber)
    .maybeSingle();

  if (orderError) throw new Error(`Failed to match settlement event ${eventId}: ${orderError.message}`);
  if (!order) throw Errors.notFound('Payment order was not found for this settlement event.');

  const expectedAmountPaise = Math.round(Number(order.final_amount_inr) * 100);
  if (data.amountPaise !== expectedAmountPaise) {
    throw Errors.conflict('Settled amount does not match the payment order.');
  }

  const normalizedRef = data.transactionId.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const { data: activation, error: activationError } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: order.id,
    p_user_id: order.user_id,
    p_utr_number: normalizedRef,
    p_payer_vpa: null,
  });

  if (activationError) {
    if (activationError.code === '23505') {
      throw Errors.conflict('This settlement transaction has already been applied to another order.');
    }
    if (activationError.code === 'P0001') throw Errors.conflict(activationError.message);
    throw new Error(`Failed to apply payment settlement: ${activationError.message}`);
  }
  if (!activation) throw new Error('Payment settlement returned no activation result');

  void (async () => {
    const { data: student } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', order.user_id)
      .maybeSingle();
    if (!student?.email) return;

    let itemTitle = 'ConceptCleared Study Material';
    let itemTypeLabel: string | null = null;
    let actionUrl = '/dashboard?tab=library';
    const act = activation as { purchaseId?: string | null; purchaseCode?: string | null };

    if (order.product_id) {
      const { data: product } = await supabaseAdmin
        .from('products')
        .select('title, product_type, reference_id')
        .eq('id', order.product_id)
        .maybeSingle();
      if (product?.title) itemTitle = product.title;
      if (product?.product_type === 'COURSE') {
        itemTypeLabel = 'Course Batch';
        if (product.reference_id) actionUrl = `/courses/${product.reference_id}`;
      } else if (product?.product_type === 'NOTE') {
        itemTypeLabel = 'Protected Study PDF';
        if (act.purchaseId) actionUrl = `/viewer/${act.purchaseId}`;
      } else if (product?.product_type === 'TEST_SERIES') {
        itemTypeLabel = 'CBT Test Series';
        actionUrl = '/store?tab=tests';
      }
    }

    await sendPaymentReceiptEmail({
      userId: student.id,
      to: student.email,
      studentName: student.full_name,
      orderNumber: order.order_number,
      itemTitle,
      itemTypeLabel,
      amountInr: Number(order.final_amount_inr),
      paymentReference: normalizedRef,
      purchaseCode: act.purchaseCode ?? null,
      actionUrl,
    });
  })().catch(() => undefined);

  return activation;
}
