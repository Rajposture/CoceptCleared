import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';

describe('Independent ConceptCleared Pay Security & Zero-UTR Route Tests (Scenarios 6, 7, 8)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('requires a signature on the optional settlement webhook endpoint', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .send({ event: 'payment.settled' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Payment settlement signature is required.');
  });

  it('strictly blocks unauthenticated callers on the independent bank-alert bridge endpoint', async () => {
    const res = await request(app)
      .post('/api/v1/payments/independent/bank-alert')
      .send({ text: 'A/C credited by Rs. 498.83 Refno 435612987654' });

    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain('bridge secret');
  });

  it('Scenario 6: Student cannot access admin payment endpoints', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'stu-1', role: 'STUDENT', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return { insert: async () => ({ error: null }) } as never;
    });

    const res = await request(app)
      .post('/api/v1/admin/payments/ord-1/verify')
      .set('Authorization', 'Bearer student-jwt')
      .send({ verifiedAmountInr: 499 });

    expect(res.status).toBe(403);
  });

  it('Scenario 7: Manual student UTR / UPI ID submission endpoint is permanently removed (410 Gone)', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'stu-1', role: 'STUDENT', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .post('/api/v1/payments/orders/00000000-0000-4000-8000-000000000002/submit')
      .set('Authorization', 'Bearer student-jwt')
      .send({ utrNumber: '435512987654' });

    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('GONE');
  });

  it('Scenario 8: Manual admin payment approval endpoint is permanently removed (410 Gone)', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'adm-1', email: 'admin@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'adm-1', role: 'ADMIN', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .post('/api/v1/admin/payments/ord-1/verify')
      .set('Authorization', 'Bearer admin-jwt')
      .send({ verifiedAmountInr: 499 });

    expect(res.status).toBe(410);
    expect(res.body.error.code).toBe('GONE');
  });

  it('returns Independent UPI app links while PENDING_PAYMENT and strips them once APPROVED', async () => {
    const directUpiUri =
      'upi://pay?pa=rajposture%40okaxis&pn=ConceptCleared+Education&am=498.83&cu=INR&tr=ORD-20261223-QR001&tn=ConceptCleared+ORD-20261223-QR001';

    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    let currentStatus: 'PENDING_PAYMENT' | 'APPROVED' = 'PENDING_PAYMENT';
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'stu-1', role: 'STUDENT', status: 'ACTIVE', email_verified: true },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'payment_orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000055',
                  order_number: 'ORD-20261223-QR001',
                  user_id: 'stu-1',
                  base_amount_inr: 499,
                  discount_amount_inr: 0.17,
                  final_amount_inr: 498.83,
                  merchant_name: 'ConceptCleared Education',
                  merchant_upi_id: 'rajposture@okaxis',
                  upi_uri: directUpiUri,
                  status: currentStatus,
                  expires_at: new Date(Date.now() + 20 * 60_000).toISOString(),
                  products: { id: 'p-1', title: 'MATHS', product_type: 'COURSE', reference_id: 'c-1' },
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'purchases') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: { id: 'pur-123' }, error: null }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    const pendingRes = await request(app)
      .get('/api/v1/payments/orders/00000000-0000-4000-8000-000000000055/qr')
      .set('Authorization', 'Bearer student-jwt');

    expect(pendingRes.status).toBe(200);
    expect(pendingRes.body.data.gatewayMode).toBe('INDEPENDENT_UPI');
    expect(pendingRes.body.data.amountInr).toBe(498.83);
    expect(pendingRes.body.data.merchantUpiId).toBe('rajposture@okaxis');
    expect(pendingRes.body.data.upiLinks.gpay).toContain('tez://upi/pay?');
    expect(pendingRes.body.data.upiLinks.phonepe).toContain('phonepe://pay?');
    expect(pendingRes.body.data.upiLinks.paytm).toContain('paytmmp://pay?');
    expect(pendingRes.body.data.upiLinks.default).toBe(directUpiUri);

    currentStatus = 'APPROVED';
    const approvedRes = await request(app)
      .get('/api/v1/payments/orders/00000000-0000-4000-8000-000000000055/qr')
      .set('Authorization', 'Bearer student-jwt');

    expect(approvedRes.status).toBe(200);
    expect(approvedRes.body.data.upiLinks).toBeNull();
    expect(approvedRes.body.data.merchantUpiId).toBeNull();
    expect(approvedRes.body.data.purchaseId).toBe('pur-123');
  });
});
