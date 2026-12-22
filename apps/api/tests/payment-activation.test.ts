import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/config/supabase';
import {
  createManualUpiOrder,
  processCashfreeWebhook,
  verifyGatewayOrderPayment,
} from '../src/services/payment.service';
import {
  normalizeGatewayPaymentRef,
  verifyCashfreeWebhookSignature,
} from '../src/services/cashfree.service';
import {
  processPaymentSettlementWebhook,
  verifyPaymentSettlementSignature,
} from '../src/services/payment-webhook.service';

describe('Automatic Zero-UTR Cashfree UPI Gateway', () => {
  const secret = 'test-payment-settlement-secret-with-at-least-32-characters';

  beforeEach(() => {
    vi.restoreAllMocks();
    env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET = secret;
    env.CASHFREE_APP_ID = undefined;
    env.CASHFREE_SECRET_KEY = undefined;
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

  it('fails closed cleanly when Cashfree credentials are not configured instead of showing a UTR form', async () => {
    await expect(
      createManualUpiOrder({
        userId: '00000000-0000-4000-8000-000000000020',
        productId: '00000000-0000-4000-8000-000000000099',
      })
    ).rejects.toThrow('Automatic UPI checkout is being finalized');
  });

  it('verifies Cashfree Base64 HMAC-SHA256 webhook signature (timestamp + rawBody)', () => {
    const cfSecret = 'cfsk_ma_prod_secret_example_123456';
    const ts = '1797976000000';
    const rawBody = Buffer.from(
      JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: 'ORD-20261223-ABC123' } })
    );
    const validSig = crypto
      .createHmac('sha256', cfSecret)
      .update(`${ts}${rawBody.toString('utf8')}`)
      .digest('base64');

    expect(
      verifyCashfreeWebhookSignature({ rawBody, timestamp: ts, signature: validSig, secretKey: cfSecret })
    ).toBe(true);
    expect(
      verifyCashfreeWebhookSignature({ rawBody, timestamp: ts, signature: 'bad-sig', secretKey: cfSecret })
    ).toBe(false);
  });

  it('unlocks Cashfree order ONLY when Cashfree API confirms PAID for the full amount', async () => {
    env.CASHFREE_APP_ID = 'CF_APP_TEST_123';
    env.CASHFREE_SECRET_KEY = 'cfsk_test_secret_123456';
    env.CASHFREE_ENV = 'sandbox';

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
                  upi_uri: 'https://payments-test.cashfree.com/links/test123',
                  status: 'PENDING_PAYMENT',
                },
                error: null,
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

    const fetchMock = vi.spyOn(globalThis, 'fetch');
    // 1. Unpaid order must stay strictly locked
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ link_status: 'ACTIVE', link_amount: 499, link_amount_paid: 0 }),
        { status: 200 }
      )
    );
    const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({
      data: { status: 'APPROVED', purchaseId: 'purchase-cf-1', purchaseCode: 'PUR-CF1' },
      error: null,
    } as never);

    const unpaidRes = await verifyGatewayOrderPayment({
      orderId: '00000000-0000-4000-8000-000000000010',
      userId: '00000000-0000-4000-8000-000000000020',
    });
    expect(unpaidRes.verified).toBe(false);
    expect(rpc).not.toHaveBeenCalled();

    // 2. Paid order must unlock immediately via activate_upi_payment RPC
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            cf_link_id: '9876543210',
            link_status: 'PAID',
            link_amount: 499,
            link_amount_paid: 499,
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ cf_order_id: '551122334455', order_status: 'PAID' }]),
          { status: 200 }
        )
      );

    const paidRes = await verifyGatewayOrderPayment({
      orderId: '00000000-0000-4000-8000-000000000010',
      userId: '00000000-0000-4000-8000-000000000020',
    });
    expect(paidRes.verified).toBe(true);
    expect(paidRes.status).toBe('APPROVED');
    expect(paidRes.purchaseId).toBe('purchase-cf-1');
    expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
      p_order_id: '00000000-0000-4000-8000-000000000010',
      p_user_id: '00000000-0000-4000-8000-000000000020',
      p_utr_number: '551122334455',
      p_payer_vpa: null,
    });
  });

  it('processes signed Cashfree webhook and activates access atomically', async () => {
    const cfSecret = 'cfsk_test_webhook_secret_123456';
    env.CASHFREE_APP_ID = 'CF_APP_TEST_123';
    env.CASHFREE_SECRET_KEY = cfSecret;
    env.CASHFREE_ENV = 'sandbox';

    const ts = '1797976000000';
    const rawBody = Buffer.from(
      JSON.stringify({ type: 'PAYMENT_LINK_EVENT', data: { link_id: 'ORD-20261223-ABC123', link_status: 'PAID' } })
    );
    const signature = crypto.createHmac('sha256', cfSecret).update(`${ts}${rawBody.toString('utf8')}`).digest('base64');

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'payment_orders') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000010',
                  user_id: '00000000-0000-4000-8000-000000000020',
                  order_number: 'ORD-20261223-ABC123',
                  final_amount_inr: 499,
                  status: 'PENDING_PAYMENT',
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      } as never;
    });

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ cf_link_id: '1122334455', link_status: 'PAID', link_amount: 499, link_amount_paid: 499 }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ cf_order_id: '887766554433', order_status: 'PAID' }]), { status: 200 })
      );

    const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({
      data: { status: 'APPROVED', purchaseId: 'purchase-wh-1' },
      error: null,
    } as never);

    const res = await processCashfreeWebhook({ rawBody, timestamp: ts, signature });
    expect(res.verified).toBe(true);
    expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
      p_order_id: '00000000-0000-4000-8000-000000000010',
      p_user_id: '00000000-0000-4000-8000-000000000020',
      p_utr_number: '887766554433',
      p_payer_vpa: null,
    });
  });

  it('formats Cashfree gateway references to always pass activate_upi_payment validation', () => {
    const ref = normalizeGatewayPaymentRef('cf_99', 'ORD-20261223-ABC123');
    expect(ref).toMatch(/^[A-Z0-9]{12,30}$/);
    expect(ref.replace(/\D/g, '').length).toBeGreaterThanOrEqual(8);
  });

  it('verifies generic settlement HMAC and applies settlement via activate_upi_payment RPC', async () => {
    const { rawBody, signature } = signedBody(settledEvent);
    expect(verifyPaymentSettlementSignature(rawBody, signature, secret)).toBe(true);
    expect(verifyPaymentSettlementSignature(rawBody, 'invalid', secret)).toBe(false);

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
});
