import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';
import { buildUpiPaymentUri } from '../src/utils/upi';

describe('Direct UPI Payment Verification & Integrity Tests (Scenarios 6, 7, 8)', () => {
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

  it('Generates valid NPCI UPI deep link URI with exact amount and order reference', () => {
    const uri = buildUpiPaymentUri({
      upiId: 'conceptcleared@okaxis',
      merchantName: 'ConceptCleared Education',
      amountInr: 499,
      orderNumber: 'ORD-20261211-ABC123',
    });
    expect(uri).toContain('upi://pay?');
    expect(uri).toContain('pa=conceptcleared%40okaxis');
    expect(uri).toContain('am=499.00');
    expect(uri).toContain('tr=ORD-20261211-ABC123');
  });

  it('Scenario 6: Student cannot call admin payment verification endpoint', async () => {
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

  it('Scenario 7: Duplicate UTR across two orders is rejected with 409 Conflict', async () => {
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
      if (table === 'payment_orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: '00000000-0000-4000-8000-000000000002',
                  order_number: 'ORD-TEST-2',
                  user_id: 'stu-1',
                  status: 'PENDING_PAYMENT',
                  expires_at: new Date(Date.now() + 3600_000).toISOString(),
                },
                error: null,
              }),
            }),
            ilike: () => ({
              in: () => ({
                neq: () => ({
                  maybeSingle: async () => ({
                    data: { id: '00000000-0000-4000-8000-000000000001', order_number: 'ORD-EXISTING' },
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'security_events') {
        return { insert: async () => ({ error: null }) } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .post('/api/v1/payments/orders/00000000-0000-4000-8000-000000000002/submit')
      .set('Authorization', 'Bearer student-jwt')
      .send({ utrNumber: '435512987654' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('Scenario 8: Incorrect verified amount cannot activate entitlement', async () => {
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
      if (table === 'payment_orders') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'ord-1',
                  order_number: 'ORD-1',
                  user_id: 'stu-1',
                  final_amount_inr: 999,
                  status: 'UNDER_REVIEW',
                },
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
      .send({ verifiedAmountInr: 100 });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toContain('must match expected order amount');
  });
});
