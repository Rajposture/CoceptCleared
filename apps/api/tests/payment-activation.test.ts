import crypto from 'crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env';
import { supabaseAdmin } from '../src/config/supabase';
import {
  createManualUpiOrder,
  processIndependentBankAlert,
} from '../src/services/payment.service';
import { parseIndianBankCreditAlert } from '../src/services/bank-alert-parser.service';
import {
  allocateUniqueMicroPaiseAmount,
  normalizeIndependentPaymentRef,
} from '../src/services/independent-upi.service';
import {
  processPaymentSettlementWebhook,
  verifyPaymentSettlementSignature,
} from '../src/services/payment-webhook.service';

describe('ConceptCleared Pay — 100% Independent Self-Hosted UPI Engine', () => {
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
    it('parses SBI / HDFC / ICICI / GPay Business credit alerts accurately and ignores Available Balance', () => {
      const sbi = parseIndianBankCreditAlert(
        'VM-SBIUPI',
        'Dear UPI user A/C X1234 credited by Rs. 498.83 on 23Dec26 trf to RAJ Refno 435612987654. Avl Bal Rs. 25,432.10'
      );
      expect(sbi.isCredit).toBe(true);
      expect(sbi.amountInr).toBe(498.83);
      expect(sbi.bankReference).toBe('435612987654');

      const hdfc = parseIndianBankCreditAlert(
        'HDFC Bank Credit Alert',
        'Rs. 8.47 has been credited to account **4521 by VPA student@okhdfcbank (UPI Ref No 501122334455) ConceptCleared ORD-20261223-A1B2C3'
      );
      expect(hdfc.isCredit).toBe(true);
      expect(hdfc.amountInr).toBe(8.47);
      expect(hdfc.orderNumber).toBe('ORD-20261223-A1B2C3');
      expect(hdfc.bankReference).toBe('501122334455');

      const icici = parseIndianBankCreditAlert(
        undefined,
        'INR 1,498.25 credited to your A/c XX9901 via UPI/CR/435699887766/AARAV. Available Balance: INR 89,120.50'
      );
      expect(icici.isCredit).toBe(true);
      expect(icici.amountInr).toBe(1498.25);
      expect(icici.bankReference).toBe('435699887766');

      const gpayBiz = parseIndianBankCreditAlert(
        'Payment received',
        'You received ₹498.83 from Aarav Patil via Google Pay'
      );
      expect(gpayBiz.isCredit).toBe(true);
      expect(gpayBiz.amountInr).toBe(498.83);

      // Full realistic HDFC Bank email WITH boilerplate OTP/UPI-PIN and failed-transaction footer
      const hdfcWithFooter = parseIndianBankCreditAlert(
        'Credit Alert',
        'Dear Customer, Rs. 498.83 is successfully credited to your account **1234 by VPA aarav@okaxis on 23-12-26. Your UPI transaction reference number is 435612987654. Please do not share your OTP or UPI PIN with anyone. To report unauthorized or failed transactions, call 18002586161.'
      );
      expect(hdfcWithFooter.isCredit).toBe(true);
      expect(hdfcWithFooter.amountInr).toBe(498.83);
      expect(hdfcWithFooter.bankReference).toBe('435612987654');

      // Full realistic Axis Bank email WITH Available Balance + Never share OTP/MPIN footer
      const axisWithFooter = parseIndianBankCreditAlert(
        'Axis Bank Alert',
        'INR 8.47 has been credited to your Axis Bank A/c no. XX1234 via UPI/P2A/501122334455/AARAV. Available balance: INR 15,240.00. Never share OTP/MPIN/CVV with anyone.'
      );
      expect(axisWithFooter.isCredit).toBe(true);
      expect(axisWithFooter.amountInr).toBe(8.47);
      expect(axisWithFooter.bankReference).toBe('501122334455');

      const paidToYou = parseIndianBankCreditAlert('GPay', 'Aarav paid ₹498.5 to you. For any unauthorized transaction call support.');
      expect(paidToYou.isCredit).toBe(true);
      expect(paidToYou.amountInr).toBe(498.5);
    });

    it('strictly rejects debits, OTPs, failed transactions, and UPI collect requests', () => {
      expect(
        parseIndianBankCreditAlert('HDFC', 'Rs. 498.83 debited from A/c X1234 to merchant@ybl').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('SBI', 'Your OTP is 498831 for UPI transaction of Rs. 498.83').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('GPay', 'Aarav has requested Rs. 498.83 from you. Approve request to pay.').isCredit
      ).toBe(false);
      expect(
        parseIndianBankCreditAlert('UPI', 'Payment of Rs. 498.83 received status failed and reversed').isCredit
      ).toBe(false);
    });
  });

  describe('Unique Micro-Paise Amount Allocation', () => {
    it('allocates a collision-free discounted paise amount for prices >= ₹2 and avoids active amounts', async () => {
      const taken: Array<{ final_amount_inr: number }> = [];
      for (let p = 1; p <= 99; p += 1) {
        if (p !== 42) {
          taken.push({ final_amount_inr: Number((499 - p / 100).toFixed(2)) });
        }
      }
      vi.spyOn(supabaseAdmin, 'from').mockImplementation(
        () =>
          ({
            select: () => ({
              eq: () => ({
                gt: async () => ({ data: taken, error: null }),
              }),
            }),
          }) as never
      );

      const res = await allocateUniqueMicroPaiseAmount(499);
      expect(res.finalAmountInr).toBe(498.58);
      expect(res.microDiscountInr).toBe(0.42);
    });

    it('adds micro-paise for ₹1 items so payable amount always remains >= ₹1.01', async () => {
      vi.spyOn(supabaseAdmin, 'from').mockImplementation(
        () =>
          ({
            select: () => ({
              eq: () => ({
                gt: async () => ({ data: [], error: null }),
              }),
            }),
          }) as never
      );

      const res = await allocateUniqueMicroPaiseAmount(1);
      expect(res.finalAmountInr).toBeGreaterThanOrEqual(1.01);
      expect(res.finalAmountInr).toBeLessThanOrEqual(1.99);
      expect(res.microDiscountInr).toBe(0);
    });
  });

  describe('Order Creation & Bank-Alert Automatic Unlock', () => {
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

    it('rejects bank alerts with invalid secret and unlocks exact-amount pending orders with valid secret', async () => {
      await expect(
        processIndependentBankAlert({
          receivedSecret: 'wrong-secret',
          text: 'Your A/C X1234 is credited by Rs. 498.83 Refno 435612987654',
        })
      ).rejects.toThrow('Invalid ConceptCleared independent bridge secret');

      vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
        if (table === 'payment_orders') {
          return {
            select: () => ({
              eq: () => ({
                gt: () => ({
                  order: () => ({
                    limit: async () => ({
                      data: [
                        {
                          id: '00000000-0000-4000-8000-000000000010',
                          user_id: '00000000-0000-4000-8000-000000000020',
                          order_number: 'ORD-20261223-IND001',
                          final_amount_inr: 498.83,
                          status: 'PENDING_PAYMENT',
                          created_at: new Date().toISOString(),
                        },
                      ],
                      error: null,
                    }),
                  }),
                }),
              }),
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

      // 2. Exact unique micro-paise credit alert unlocks atomically!
      const unlocked = await processIndependentBankAlert({
        receivedSecret: secret,
        title: 'Bank Credit Alert',
        text: 'Dear Customer, your A/C X1234 is credited by Rs. 498.83 on 23-12-26 by UPI Ref No 435612987654. Avl Bal Rs. 25,400.00',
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
        amountPaise: 49883,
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
                  final_amount_inr: 498.83,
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
