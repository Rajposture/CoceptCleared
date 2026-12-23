import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/config/supabase';
import {
  confirmNativeAndroidUpiPayment,
  createManualUpiOrder,
  processIndependentBankAlert,
} from '../src/services/payment.service';
import { parseIndianBankCreditAlert } from '../src/services/bank-alert-parser.service';
import { normalizeIndependentPaymentRef } from '../src/services/independent-upi.service';
import {
  processPaymentSettlementWebhook,
  verifyPaymentSettlementSignature,
} from '../src/services/payment-webhook.service';

describe('ConceptCleared Pay — 100% Independent Self-Hosted UPI Engine (Full Profit, Zero Discount)', () => {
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

  describe('Indian Bank & UPI Business Credit Alert Parser', () => {
    it('parses SBI / HDFC / ICICI / Axis / GPay Business credit alerts accurately and ignores Available Balance & footers', () => {
      const sbi = parseIndianBankCreditAlert(
        'VM-SBIUPI',
        'Dear UPI user A/C X1234 credited by Rs. 499.00 on 23Dec26 trf to RAJ Refno 435612987654. Avl Bal Rs. 25,432.10'
      );
      expect(sbi.isCredit).toBe(true);
      expect(sbi.amountInr).toBe(499);
      expect(sbi.bankReference).toBe('435612987654');

      const hdfcWithFooter = parseIndianBankCreditAlert(
        'Credit Alert',
        'Dear Customer, Rs. 499.00 is successfully credited to your account **1234 by VPA aarav@okaxis on 23-12-26. Your UPI transaction reference number is 435612987654. Please do not share your OTP or UPI PIN with anyone. To report unauthorized or failed transactions, call 18002586161.'
      );
      expect(hdfcWithFooter.isCredit).toBe(true);
      expect(hdfcWithFooter.amountInr).toBe(499);
      expect(hdfcWithFooter.bankReference).toBe('435612987654');

      const axisWithFooter = parseIndianBankCreditAlert(
        'Axis Bank Alert',
        'INR 9.00 has been credited to your Axis Bank A/c no. XX1234 via UPI/P2A/501122334455/AARAV. Available balance: INR 15,240.00. Never share OTP/MPIN/CVV with anyone.'
      );
      expect(axisWithFooter.isCredit).toBe(true);
      expect(axisWithFooter.amountInr).toBe(9);
      expect(axisWithFooter.bankReference).toBe('501122334455');

      const paidToYou = parseIndianBankCreditAlert('GPay', 'Aarav paid ₹499 to you. For any unauthorized transaction call support.');
      expect(paidToYou.isCredit).toBe(true);
      expect(paidToYou.amountInr).toBe(499);

      const accountNumberNotUtr = parseIndianBankCreditAlert(
        'Bank Credit Alert',
        'Rs. 499.00 credited to your Account No. 501001234567 via UPI from student@okaxis.'
      );
      expect(accountNumberNotUtr.isCredit).toBe(true);
      expect(accountNumberNotUtr.amountInr).toBe(499);
      expect(accountNumberNotUtr.bankReference).toBeNull();
    });

    it('strictly rejects debits, OTPs, failed transactions, and UPI collect requests', () => {
      expect(
        parseIndianBankCreditAlert('HDFC', 'Rs. 499.00 debited from A/c X1234 to merchant@ybl').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('SBI', 'Your OTP is 498831 for UPI transaction of Rs. 499.00').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('GPay', 'Aarav has requested Rs. 499.00 from you. Approve request to pay.').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('UPI', 'Payment of Rs. 499.00 received status failed and reversed').isCredit
      ).toBe(false);
    });
  });

  describe('Full-Price Order Creation (Zero Discount)', () => {
    it('fails closed when Admin has not configured a real Merchant UPI ID yet', async () => {
      vi.spyOn(supabaseAdmin, 'from').mockImplementation(
        () =>
          ({
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { value: { upiId: 'conceptcleared@upi', merchantName: 'ConceptCleared' } },
                  error: null,
                }),
              }),
            }),
          }) as never
      );

      await expect(
        createManualUpiOrder({
          userId: '00000000-0000-4000-8000-000000000020',
          productId: '00000000-0000-4000-8000-000000000099',
        })
      ).rejects.toThrow('ConceptCleared Pay UPI ID is not configured yet');
    });

    it('charges the exact full product price with zero automatic discount', async () => {
      let insertedPayload: Record<string, unknown> = {};
      vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
        if (table === 'platform_settings') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { value: { upiId: 'rajposture@okaxis', merchantName: 'ConceptCleared Education' } },
                  error: null,
                }),
              }),
            }),
          } as never;
        }
        if (table === 'products') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  single: async () => ({
                    data: {
                      id: '00000000-0000-4000-8000-000000000099',
                      title: 'MATHS',
                      product_type: 'COURSE',
                      reference_id: '00000000-0000-4000-8000-000000000077',
                      price_inr: 499,
                      is_active: true,
                    },
                    error: null,
                  }),
                }),
              }),
            }),
          } as never;
        }
        if (table === 'entitlements') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      gt: () => ({
                        limit: () => ({
                          maybeSingle: async () => ({ data: null, error: null }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
          } as never;
        }
        if (table === 'payment_orders') {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    eq: () => ({
                      eq: () => ({
                        like: () => ({
                          gt: () => ({
                            order: () => ({
                              limit: () => ({
                                is: () => ({
                                  maybeSingle: async () => ({ data: null, error: null }),
                                }),
                              }),
                            }),
                          }),
                        }),
                      }),
                    }),
                  }),
                }),
              }),
            }),
            insert: (payload: Record<string, unknown>) => {
              insertedPayload = payload;
              return {
                select: () => ({
                  single: async () => ({
                    data: { id: '00000000-0000-4000-8000-000000000010', ...payload },
                    error: null,
                  }),
                }),
              };
            },
          } as never;
        }
        return {} as never;
      });

      const order = await createManualUpiOrder({
        userId: '00000000-0000-4000-8000-000000000020',
        productId: '00000000-0000-4000-8000-000000000099',
      });

      expect(insertedPayload.base_amount_inr).toBe(499);
      expect(insertedPayload.discount_amount_inr).toBe(0);
      expect(insertedPayload.final_amount_inr).toBe(499);
      expect(order.upiLinks.default).toContain('am=499.00');
    });
  });

  describe('Native Android APK UPI Confirmation & Bank-Alert Bridge', () => {
    it('rejects failed, cancelled, bad-code, and mismatched-txnRef native UPI callbacks and unlocks only on valid SUCCESS', async () => {
      vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
        if (table === 'payment_orders') {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    id: '00000000-0000-4000-8000-000000000010',
                    user_id: '00000000-0000-4000-8000-000000000020',
                    order_number: 'ORD-20261223-APK001',
                    final_amount_inr: 499,
                    status: 'PENDING_PAYMENT',
                    expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
                  },
                  error: null,
                }),
              }),
            }),
          } as never;
        }
        if (table === 'audit_logs') {
          return { insert: async () => ({ error: null }) } as never;
        }
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
        } as never;
      });

      const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({
        data: { status: 'APPROVED', purchaseId: 'purchase-apk-1', purchaseCode: 'PUR-APK1' },
        error: null,
      } as never);

      // 1. FAILURE never unlocks
      const failed = await confirmNativeAndroidUpiPayment({
        orderId: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000020',
        status: 'FAILURE',
        responseCode: 'ZM',
      });
      expect(failed.verified).toBe(false);
      expect(rpc).not.toHaveBeenCalled();

      // 2. Non-00 NPCI error code never unlocks even if status says SUCCESS
      const badCode = await confirmNativeAndroidUpiPayment({
        orderId: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000020',
        status: 'SUCCESS',
        responseCode: 'U30',
      });
      expect(badCode.verified).toBe(false);
      expect(rpc).not.toHaveBeenCalled();

      // 3. Mismatched txnRef throws Forbidden
      await expect(
        confirmNativeAndroidUpiPayment({
          orderId: '00000000-0000-4000-8000-000000000010',
          userId: '00000000-0000-4000-8000-000000000020',
          status: 'SUCCESS',
          responseCode: '00',
          txnRef: 'ORD-20261223-OTHER9',
        })
      ).rejects.toThrow('does not match this payment order');

      // 4. Valid Status=SUCCESS + responseCode=00 + matching txnRef + real ApprovalRefNo unlocks atomically!
      const ok = await confirmNativeAndroidUpiPayment({
        orderId: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000020',
        status: 'SUCCESS',
        responseCode: '00',
        txnRef: 'ORD-20261223-APK001',
        approvalRefNo: '435612987654',
      });
      expect(ok.verified).toBe(true);
      expect(ok.status).toBe('APPROVED');
      expect(ok.purchaseId).toBe('purchase-apk-1');
      expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
        p_order_id: '00000000-0000-4000-8000-000000000010',
        p_user_id: '00000000-0000-4000-8000-000000000020',
        p_utr_number: '435612987654',
        p_payer_vpa: null,
      });

      // 5. PhonePe build returning its own provider txnRef (T261223...) instead of ORD-... still unlocks cleanly!
      const phonepeOk = await confirmNativeAndroidUpiPayment({
        orderId: '00000000-0000-4000-8000-000000000010',
        userId: '00000000-0000-4000-8000-000000000020',
        status: 'SUCCESS',
        responseCode: '00',
        txnRef: 'T261223213500123456',
      });
      expect(phonepeOk.verified).toBe(true);
      expect(rpc).toHaveBeenLastCalledWith('activate_upi_payment', {
        p_order_id: '00000000-0000-4000-8000-000000000010',
        p_user_id: '00000000-0000-4000-8000-000000000020',
        p_utr_number: 'T261223213500123456',
        p_payer_vpa: null,
      });
    });

    it('rejects bank alerts with invalid secret and unlocks exact-amount pending orders with valid secret', async () => {
      await expect(
        processIndependentBankAlert({
          receivedSecret: 'wrong-secret',
          text: 'Your A/C X1234 is credited by Rs. 499.00 Refno 435612987654',
        })
      ).rejects.toThrow('Invalid ConceptCleared independent bridge secret');

      vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
        if (table === 'payment_orders') {
          return {
            select: () => ({
              eq: (col: string) => {
                if (col === 'order_number' || col === 'utr_number') {
                  return {
                    eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                    maybeSingle: async () => ({ data: null, error: null }),
                  };
                }
                return {
                  gt: () => ({
                    order: () => ({
                      limit: async () => ({
                        data: [
                          {
                            id: '00000000-0000-4000-8000-000000000010',
                            user_id: '00000000-0000-4000-8000-000000000020',
                            order_number: 'ORD-20261223-IND001',
                            final_amount_inr: 499,
                            status: 'PENDING_PAYMENT',
                            created_at: new Date().toISOString(),
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                };
              },
            }),
          } as never;
        }
        if (table === 'audit_logs') {
          return { insert: async () => ({ error: null }) } as never;
        }
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        } as never;
      });

      const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({
        data: { status: 'APPROVED', purchaseId: 'purchase-ind-1' },
        error: null,
      } as never);

      // 1. Underpaid transfer with order code in remark must NEVER unlock!
      const underpaid = await processIndependentBankAlert({
        receivedSecret: secret,
        text: 'A/C credited by Rs. 1.00 ORD-20261223-IND001 Ref 998877665544',
      });
      expect(underpaid.matched).toBe(false);
      expect(rpc).not.toHaveBeenCalled();

      // 2. Exact full-amount credit alert unlocks atomically!
      const unlocked = await processIndependentBankAlert({
        receivedSecret: secret,
        title: 'Bank Credit Alert',
        text: 'Dear Customer, your A/C X1234 is credited by Rs. 499.00 on 23-12-26 by UPI Ref No 435612987654. Avl Bal Rs. 25,400.00',
        source: 'GMAIL_APPS_SCRIPT',
      });

      expect(unlocked.matched).toBe(true);
      expect(unlocked.unlocked).toBe(true);
      expect(unlocked.orderNumber).toBe('ORD-20261223-IND001');
      expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
        p_order_id: '00000000-0000-4000-8000-000000000010',
        p_user_id: '00000000-0000-4000-8000-000000000020',
        p_utr_number: '435612987654',
        p_payer_vpa: null,
      });
    });

    it('normalizes synthetic settlement references deterministically to satisfy activate_upi_payment validation', () => {
      const ref1 = normalizeIndependentPaymentRef(null, 'ORD-20261223-ABC123');
      const ref2 = normalizeIndependentPaymentRef(null, 'ORD-20261223-ABC123');
      expect(ref1).toBe(ref2);
      expect(ref1).toMatch(/^[A-Z0-9]{12,30}$/);
      expect(ref1.replace(/\D/g, '').length).toBeGreaterThanOrEqual(8);
    });
  });

  it('verifies generic settlement HMAC and applies settlement via activate_upi_payment RPC', async () => {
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
