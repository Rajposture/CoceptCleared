import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from '../src/config/supabase';
import { submitOrderUtr } from '../src/services/payment.service';

describe('Instant UPI payment activation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  function mockOrderLookups(order: Record<string, unknown>) {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table !== 'payment_orders') return {} as never;
      return {
        select: (columns: string) =>
          columns === '*'
            ? { eq: () => ({ single: async () => ({ data: order, error: null }) }) }
            : {
                ilike: () => ({
                  in: () => ({
                    neq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
                  }),
                }),
              },
      } as never;
    });
  }

  it('uses the atomic activation RPC and returns the immediately unlocked purchase', async () => {
    const order = {
      id: '00000000-0000-4000-8000-000000000010',
      order_number: 'ORD-TEST-10',
      user_id: 'student-1',
      status: 'PENDING_PAYMENT',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    };
    const activation = {
      ...order,
      status: 'APPROVED',
      purchaseId: 'purchase-1',
      entitlementId: 'entitlement-1',
    };

    mockOrderLookups(order);
    const rpc = vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({ data: activation, error: null } as never);

    await expect(
      submitOrderUtr({
        orderId: order.id,
        userId: order.user_id,
        utrNumber: '435512987654',
      })
    ).resolves.toEqual(activation);

    expect(rpc).toHaveBeenCalledWith('activate_upi_payment', {
      p_order_id: order.id,
      p_user_id: order.user_id,
      p_utr_number: '435512987654',
      p_payer_vpa: null,
    });
  });

  it('surfaces a missing activation migration as a server error, not a client validation error', async () => {
    const order = {
      id: '00000000-0000-4000-8000-000000000010',
      order_number: 'ORD-TEST-10',
      user_id: 'student-1',
      status: 'PENDING_PAYMENT',
      expires_at: new Date(Date.now() + 60_000).toISOString(),
    };

    mockOrderLookups(order);
    vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'activate_upi_payment was not found' },
    } as never);

    await expect(
      submitOrderUtr({
        orderId: order.id,
        userId: 'student-1',
        utrNumber: '435512987654',
      })
    ).rejects.toThrow('Failed to activate payment: activate_upi_payment was not found');
  });
});
