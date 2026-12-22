import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/config/supabase';
import { getMerchantUpiConfig, submitOrderUtr } from '../src/services/payment.service';
import {
  processPaymentSettlementWebhook,
  verifyPaymentSettlementSignature,
} from '../src/services/payment-webhook.service';

describe('Direct UPI Instant Activation & Optional Signed Settlement Webhook', () => {
  const secret = 'test-payment-settlement-secret-with-at-least-32-characters';

  beforeEach(() => {
    vi.restoreAllMocks();
    env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET = secret;
  });

  function signedBody(payload: unknown) {
    const rawBody = Buffer.from(JSON.stringify(payload));
    const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
    return { rawBody, signature };
  }

  const settledEvent = {
    eventId: '00000000-0000-4000-8000-000000000001',
    event: 'payment.settled',
    data: {
      orderNumber: 'ORD-20261223-ABC123',
      transactionId: 'UPITXN123456789',
      amountPaise: 49900,
      currency: 'INR',
      status: 'SUCCESS',
    },
  };

  it('verifies HMAC over the exact request bytes', () => {
    const { rawBody, signature } = signedBody(settledEvent);
    expect(verifyPaymentSettlementSignature(rawBody, signature, secret)).toBe(true);
    expect(verifyPaymentSettlementSignature(Buffer.from(`${rawBody.toString()} `), signature, secret)).toBe(false);
    expect(verifyPaymentSettlementSignature(rawBody, 'invalid', secret)).toBe(false);
  });

  it('rejects missing merchant UPI configuration cleanly instead of falling back to an invalid UPI ID', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }) as never
    );

    await expect(getMerchantUpiConfig()).rejects.toThrow('Merchant UPI ID is not configured yet');
  });

  it('instantly activates a valid student UPI UTR through the atomic activate_upi_payment RPC', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'payment_orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000010',
                  user_id: '00000000-0000-4000-8000-000000000020',
                  order_number: 'ORD-20261223-ABC123',
                  final_amount_inr: 499,
                  status: 'PENDING_PAYMENT',
                  expires_at: new Date(Date.now() + 600_000).toISOString(),
                },
                error: null,
              }),
            }),
            ilike: () => ({
              in: () => ({
                neq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const activation = { status: 'APPROVED', purchaseId: 'purchase-1', entitlementId: 'entitlement-1' };
    const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({ data: activation, error: null } as never);

    await expect(
      submitOrderUtr({
        orderId: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000020',
        utrNumber: '4355 1298 7654',
        payerVpa: 'student@okaxis',
      })
    ).resolves.toEqual(activation);

    expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
      p_order_id: '00000000-0000-4000-8000-000000000010',
      p_user_id: '00000000-0000-4000-8000-000000000020',
      p_utr_number: '435512987654',
      p_payer_vpa: 'student@okaxis',
    });
  });

  it('applies matching signed webhook settlement through activate_upi_payment RPC', async () => {
    const { rawBody, signature } = signedBody(settledEvent);
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000010',
                  user_id: '00000000-0000-4000-8000-000000000020',
                  order_number: settledEvent.data.orderNumber,
                  final_amount_inr: 499,
                  status: 'PENDING_PAYMENT',
                },
                error: null,
              }),
            }),
          }),
        }) as never
    );
    const activation = { status: 'APPROVED', purchaseId: 'purchase-1', entitlementId: 'entitlement-1' };
    const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({ data: activation, error: null } as never);

    await expect(processPaymentSettlementWebhook({ rawBody, signature })).resolves.toEqual(activation);
    expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
      p_order_id: '00000000-0000-4000-8000-000000000010',
      p_user_id: '00000000-0000-4000-8000-000000000020',
      p_utr_number: 'UPITXN123456789',
      p_payer_vpa: null,
    });
  });

  it('rejects invalid signatures before looking up or activating an order', async () => {
    const { rawBody } = signedBody(settledEvent);
    const rpc = vi.spyOn(supabaseAdmin, 'rpc');
    await expect(processPaymentSettlementWebhook({ rawBody, signature: '0'.repeat(64) })).rejects.toThrow(
      'Invalid payment settlement signature'
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('rejects an amount mismatch without invoking the activation RPC', async () => {
    const { rawBody, signature } = signedBody(settledEvent);
    vi.spyOn(supabaseAdmin, 'from').mockImplementation(
      () =>
        ({
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000010',
                  user_id: '00000000-0000-4000-8000-000000000020',
                  order_number: settledEvent.data.orderNumber,
                  final_amount_inr: 500,
                  status: 'PENDING_PAYMENT',
                },
                error: null,
              }),
            }),
          }),
        }) as never
    );
    const rpc = vi.spyOn(supabaseAdmin, 'rpc');

    await expect(processPaymentSettlementWebhook({ rawBody, signature })).rejects.toThrow(
      'Settled amount does not match the payment order'
    );
    expect(rpc).not.toHaveBeenCalled();
  });
});
