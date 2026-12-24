import { beforeEach, describe, expect, it, vi } from 'vitest';
import { supabaseAdmin } from '../src/config/supabase';
import {
  CHAT_RETENTION_DAYS,
  purgeAbandonedOrders,
  purgeExpiredChatData,
  purgeOldSystemLogs,
  purgeSupersededNoteVersions,
  uploadPrivateChatImage,
} from '../src/services/storage.service';

describe('7-Day Chat Auto-Expiry & Smart Storage/DB Cleanup', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('stores chat images with 7-day retention instead of 30 days', async () => {
    let savedRetentionIso: string | null = null;
    vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      upload: vi.fn().mockResolvedValue({ error: null }),
    } as never);

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'storage_objects') {
        return {
          upsert: (row: { retention_expires_at: string | null }) => {
            savedRetentionIso = row.retention_expires_at;
            return {
              select: () => ({
                single: async () => ({ data: { id: 'obj-1' }, error: null }),
              }),
            };
          },
        } as never;
      }
      throw new Error(`Unexpected table ${table}`);
    });

    // Valid PNG magic header + 16 bytes
    const pngBuf = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    await uploadPrivateChatImage({
      threadId: '11111111-1111-4111-8111-111111111111',
      buffer: pngBuf,
      uploadedBy: 'stu-1',
    });

    expect(savedRetentionIso).toBeTruthy();
    const days = (Date.parse(savedRetentionIso!) - Date.now()) / (24 * 60 * 60 * 1000);
    expect(days).toBeGreaterThan(CHAT_RETENTION_DAYS - 0.1);
    expect(days).toBeLessThan(CHAT_RETENTION_DAYS + 0.1);
  });

  it('deletes expired (>7d) chat messages, removes embedded chat photos, and resets stale thread previews', async () => {
    const removedKeys: string[] = [];
    const deletedMsgIds: string[] = [];
    let staleThreadsReset = false;

    vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      remove: vi.fn().mockImplementation(async (keys: string[]) => {
        removedKeys.push(...keys);
        return { error: null };
      }),
    } as never);

    const storageObjUpdate = { eq: () => storageObjUpdate, is: async () => ({ error: null }) };

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'chat_messages') {
        return {
          select: () => ({
            lt: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 'msg-1',
                    body: '[[img:chat/11111111-1111-4111-8111-111111111111/1700000000000-abcdef123456.png]]\nDoubt photo',
                  },
                  { id: 'msg-2', body: 'Old plain text message' },
                ],
              }),
            }),
          }),
          delete: () => ({
            in: async (_col: string, ids: string[]) => {
              deletedMsgIds.push(...ids);
              return { error: null };
            },
          }),
        } as never;
      }
      if (table === 'chat_threads') {
        return {
          update: () => ({
            lt: () => ({
              not: async () => {
                staleThreadsReset = true;
                return { error: null };
              },
            }),
          }),
        } as never;
      }
      if (table === 'storage_objects') {
        return {
          update: () => storageObjUpdate,
          select: () => ({
            eq: () => ({
              eq: () => ({
                like: () => ({
                  is: () => ({
                    lt: () => ({
                      limit: async () => ({ data: [] }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const res = await purgeExpiredChatData();
    expect(res.purgedChatMessages).toBe(2);
    expect(res.purgedChatImages).toBe(1);
    expect(deletedMsgIds).toEqual(['msg-1', 'msg-2']);
    expect(removedKeys).toEqual(['chat/11111111-1111-4111-8111-111111111111/1700000000000-abcdef123456.png']);
    expect(staleThreadsReset).toBe(true);
  });

  it('prunes old logs, abandoned unpaid orders, and superseded PDF versions without touching active Master PDFs', async () => {
    const removedMasters: string[] = [];
    const deletedVersionIds: string[] = [];
    let orderStatusesFiltered: string[] = [];

    vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      remove: vi.fn().mockImplementation(async (keys: string[]) => {
        removedMasters.push(...keys);
        return { error: null };
      }),
    } as never);

    const storageObjUpdate = { eq: () => storageObjUpdate, is: async () => ({ error: null }) };

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'audit_logs' || table === 'email_logs' || table === 'security_events') {
        return {
          delete: () => ({
            lt: () => ({
              select: async () => ({ data: [{ id: 'row-1' }], error: null }),
            }),
          }),
        } as never;
      }
      if (table === 'notifications' || table === 'sessions') {
        return {
          delete: () => ({
            eq: () => ({
              lt: () => ({
                select: async () => ({ data: [{ id: 'row-1' }], error: null }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'background_jobs') {
        return {
          delete: () => ({
            in: () => ({
              lt: () => ({
                select: async () => ({ data: [{ id: 'job-1' }], error: null }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'payment_orders') {
        return {
          delete: () => ({
            in: (_col: string, statuses: string[]) => {
              orderStatusesFiltered = statuses;
              return {
                lt: () => ({
                  select: async () => ({ data: [{ id: 'ord-expired-1' }], error: null }),
                }),
              };
            },
          }),
        } as never;
      }
      if (table === 'note_files') {
        return {
          select: async () => ({
            data: [{ note_id: 'note-1', active_version_id: 'ver-active' }],
          }),
        } as never;
      }
      if (table === 'note_versions') {
        return {
          select: () => ({
            order: () => ({
              limit: async () => ({
                data: [
                  { id: 'ver-old', note_id: 'note-1', storage_object_key: 'masters/notes/note-1/v1.pdf' },
                  { id: 'ver-active', note_id: 'note-1', storage_object_key: 'masters/notes/note-1/v2.pdf' },
                ],
              }),
            }),
          }),
          delete: () => ({
            eq: async (_col: string, id: string) => {
              deletedVersionIds.push(id);
              return { error: null };
            },
          }),
        } as never;
      }
      if (table === 'generated_files') {
        return {
          select: () => ({
            eq: () => ({
              is: async () => ({ data: [] }),
            }),
          }),
          delete: () => ({
            eq: async () => ({ error: null }),
          }),
        } as never;
      }
      if (table === 'storage_objects') {
        return { update: () => storageObjUpdate } as never;
      }
      throw new Error(`Unexpected table ${table}`);
    });

    const logRes = await purgeOldSystemLogs();
    expect(logRes.prunedLogRows).toBe(6);

    const abandonedCount = await purgeAbandonedOrders();
    expect(abandonedCount).toBe(1);
    expect(orderStatusesFiltered).toEqual(['EXPIRED', 'PENDING_PAYMENT']);

    const purgedVersions = await purgeSupersededNoteVersions();
    expect(purgedVersions).toBe(1);
    expect(deletedVersionIds).toEqual(['ver-old']);
    expect(removedMasters).toEqual(['masters/notes/note-1/v1.pdf']);
  });
});
