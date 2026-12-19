import { describe, expect, it, vi, beforeEach } from 'vitest';
import { assertActiveNoteEntitlement } from '../src/services/pdf.service';
import { supabaseAdmin } from '../src/config/supabase';

describe('Document Entitlement Ownership & Expiry Enforcement (Scenarios 3, 4, 13)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('Scenario 3: Rejects access when purchase belongs to another student', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'purchases') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'pur-1', purchase_code: 'PUR-1', user_id: 'owner-student', product_id: 'prod-1' },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    await expect(assertActiveNoteEntitlement('intruder-student', 'pur-1')).rejects.toThrow(
      'You do not own this purchase'
    );
  });

  it('Scenarios 4 & 13: Rejects expired entitlement immediately even before background cleanup job runs', async () => {
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'purchases') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'pur-1', purchase_code: 'PUR-1', user_id: 'stu-1', product_id: 'prod-1' },
                error: null,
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
                maybeSingle: async () => ({
                  data: {
                    id: 'ent-1',
                    status: 'ACTIVE', // Still marked ACTIVE in DB because cleanup job hasn't run yet
                    expires_at: new Date(Date.now() - 60_000).toISOString(), // Expired 1 minute ago
                    reference_id: 'note-1',
                    product_type: 'NOTE',
                  },
                }),
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    await expect(assertActiveNoteEntitlement('stu-1', 'pur-1')).rejects.toThrow(
      'expired or been revoked'
    );
  });
});
