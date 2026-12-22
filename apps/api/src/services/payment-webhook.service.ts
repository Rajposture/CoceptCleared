import crypto from 'crypto';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { customSettlementWebhookSchema } from '../validators/payments.schema';
import { Errors } from '../utils/errors';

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
    .select('id, user_id, order_number, final_amount_inr, status')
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
  return activation;
}
