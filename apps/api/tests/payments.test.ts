import { describe, expect, it, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';
import { env } from '../src/config/env';

describe('Automatic Cashfree UPI Payment Security & Zero-UTR Tests (Scenarios 6, 7, 8)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    env.CASHFREE_APP_ID = undefined;
    env.CASHFREE_SECRET_KEY = undefined;
  });

  it('requires a signature on the optional settlement webhook endpoint', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhook')
      .set('Content-Type', 'application/json')
      .send({ event: 'payment.settled' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Payment settlement signature is required.');
  });

  it('requires signature headers on the Cashfree webhook endpoint', async () => {
    const res = await request(app)
      .post('/api/v1/payments/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .send({ type: 'PAYMENT_LINK_EVENT' });

    expect(res.status).toBe(400);
    expect(res.body.error.message).toBe('Cashfree webhook signature headers are required.');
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
});
