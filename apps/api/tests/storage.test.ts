import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin } from '../src/config/supabase';
import { hmacDeviceToken } from '../src/utils/crypto';
import {
  deletePrivateMasterObject,
  getStorageUsageStats,
  purgeExpiredTempFiles,
  runSmartStorageCleanup,
  uploadPrivateMasterPdf,
  uploadTemporaryFile,
} from '../src/services/storage.service';
import { processPendingBackgroundJobs } from '../src/services/jobs.service';

describe('Supabase Storage Replacement & Document Security Tests', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('uploads private master PDF to Supabase Storage and records SUPABASE_STORAGE metadata', async () => {
    const uploadMock = vi.fn().mockResolvedValue({ error: null });
    const storageFromSpy = vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      upload: uploadMock,
    } as never);

    const upsertMock = vi.fn().mockReturnValue({
      select: () => ({
        single: async () => ({ data: { id: 'obj-123' }, error: null }),
      }),
    });

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'storage_objects') {
        return { upsert: upsertMock } as never;
      }
      return {} as never;
    });

    const pdfBuf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
    const result = await uploadPrivateMasterPdf({
      objectKey: 'masters/notes/note-1/v1.pdf',
      buffer: pdfBuf,
      uploadedBy: 'admin-1',
    });

    expect(result.storageObjectId).toBe('obj-123');
    expect(result.sha256Hash).toHaveLength(64);
    expect(storageFromSpy).toHaveBeenCalledWith('jee-platform-private-masters');
    expect(uploadMock).toHaveBeenCalledWith('masters/notes/note-1/v1.pdf', pdfBuf, {
      contentType: 'application/pdf',
      upsert: true,
    });
    expect(upsertMock).toHaveBeenCalledWith(
      expect.objectContaining({
        provider: 'SUPABASE_STORAGE',
        bucket_name: 'jee-platform-private-masters',
        object_key: 'masters/notes/note-1/v1.pdf',
        is_private: true,
      }),
      { onConflict: 'provider,bucket_name,object_key' }
    );
  });

  it('rejects non-PDF payloads before touching Supabase Storage', async () => {
    const storageFromSpy = vi.spyOn(supabaseAdmin.storage, 'from');
    await expect(
      uploadPrivateMasterPdf({
        objectKey: 'masters/notes/note-1/bad.pdf',
        buffer: Buffer.from('MZ_NOT_A_PDF_EXECUTABLE_PAYLOAD'),
        uploadedBy: 'admin-1',
      })
    ).rejects.toThrow('Invalid file signature');
    expect(storageFromSpy).not.toHaveBeenCalled();
  });

  it('streams private master PDF page for authorized single-device student with no-store headers', async () => {
    const rawDeviceToken = 'device-secret-token-1';
    const tokenHash = hmacDeviceToken(rawDeviceToken);
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'stu-1',
                  email: 'stu@example.com',
                  full_name: 'Aarav Sharma',
                  role: 'STUDENT',
                  status: 'ACTIVE',
                  email_verified: true,
                  batch_id: null,
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'dev-1', device_token_hash: tokenHash, is_active: true },
                }),
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      }
      if (table === 'purchases') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'pur-1', purchase_code: 'PUR-001', user_id: 'stu-1', product_id: 'prod-1' },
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
                    status: 'ACTIVE',
                    expires_at: futureIso,
                    reference_id: 'note-1',
                    product_type: 'NOTE',
                  },
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'notes') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'note-1',
                  title: 'Rotational Motion',
                  access_mode: 'WATERMARKED_DOWNLOAD',
                  page_count: 5,
                  status: 'PUBLISHED',
                },
              }),
            }),
          }),
        } as never;
      }
      if (table === 'note_files') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { note_versions: { storage_object_key: 'masters/notes/note-1/v1.pdf' } },
              }),
            }),
          }),
        } as never;
      }
      return { insert: async () => ({ error: null }) } as never;
    });

    const downloadMock = vi.fn().mockResolvedValue({
      data: new Blob(['%PDF-1.4 stream-bytes'], { type: 'application/pdf' }),
      error: null,
    });
    const storageFromSpy = vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      download: downloadMock,
    } as never);

    const res = await request(app)
      .get('/api/v1/documents/00000000-0000-4000-8000-000000000011/pages/1')
      .set('Authorization', 'Bearer valid-jwt')
      .set('Cookie', [`cc_device_token=${rawDeviceToken}`]);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('application/pdf');
    expect(res.headers['cache-control']).toContain('no-store');
    expect(storageFromSpy).toHaveBeenCalledWith('jee-platform-private-masters');
    expect(downloadMock).toHaveBeenCalledWith('masters/notes/note-1/v1.pdf');
  });

  it('generates watermarked PDF via Python processor using storage_object_key and returns signed Supabase URL', async () => {
    const rawDeviceToken = 'device-secret-token-2';
    const tokenHash = hmacDeviceToken(rawDeviceToken);
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@example.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        supabase_object_path: 'stu-1/pur-1/v1.pdf',
        sha256_hash: 'a'.repeat(64),
        page_count: 2,
        file_size_bytes: 2048,
        watermark_text: 'ConceptCleared Protected Content | Ref: PUR-20261211-ABCD1234',
        is_encrypted: true,
      }),
    } as Response);

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'stu-1',
                  email: 'stu@example.com',
                  full_name: 'Aarav Sharma',
                  role: 'STUDENT',
                  status: 'ACTIVE',
                  email_verified: true,
                  batch_id: null,
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      if (table === 'devices') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: 'dev-1', device_token_hash: tokenHash, is_active: true },
                }),
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      }
      if (table === 'purchases') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: { id: 'pur-1', purchase_code: 'PUR-001', user_id: 'stu-1', product_id: 'prod-1' },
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
                    status: 'ACTIVE',
                    expires_at: futureIso,
                    reference_id: 'note-1',
                    product_type: 'NOTE',
                  },
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'notes') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'note-1',
                  title: 'Rotational Motion',
                  access_mode: 'WATERMARKED_DOWNLOAD',
                  page_count: 2,
                  status: 'PUBLISHED',
                },
              }),
            }),
          }),
        } as never;
      }
      if (table === 'note_files') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  active_version_id: 'ver-1',
                  note_versions: { id: 'ver-1', version_number: 1, storage_object_key: 'masters/notes/note-1/v1.pdf' },
                },
              }),
            }),
          }),
        } as never;
      }
      if (table === 'access_credentials') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null }),
              }),
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'cred-1' }, error: null }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      }
      if (table === 'generated_files') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    gt: () => ({
                      maybeSingle: async () => ({ data: null }),
                    }),
                  }),
                }),
              }),
            }),
            is: () => ({
              lt: () => ({
                limit: async () => ({ data: [] }),
              }),
            }),
          }),
          upsert: () => ({
            select: () => ({
              single: async () => ({
                data: {
                  id: 'gen-1',
                  supabase_object_path: 'stu-1/pur-1/v1.pdf',
                  sha256_hash: 'a'.repeat(64),
                  is_encrypted: true,
                  download_count: 0,
                },
                error: null,
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                lt: () => ({
                  select: () => ({
                    maybeSingle: async () => ({ data: { id: 'gen-1' }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'storage_objects') {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'so-gen-1' }, error: null }),
            }),
          }),
        } as never;
      }
      return { insert: async () => ({ error: null }) } as never;
    });

    const createSignedUrlMock = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://example.supabase.co/storage/v1/object/sign/generated-pdfs/stu-1/pur-1/v1.pdf?token=abc' },
      error: null,
    });
    const storageFromSpy = vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      createSignedUrl: createSignedUrlMock,
    } as never);

    const res = await request(app)
      .post('/api/v1/documents/00000000-0000-4000-8000-000000000011/download')
      .set('Authorization', 'Bearer valid-jwt')
      .set('Cookie', [`cc_device_token=${rawDeviceToken}`]);

    expect(res.status).toBe(200);
    expect(res.body.data.downloadUrl).toContain('generated-pdfs');
    expect(res.body.data.isEncrypted).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://localhost:8001/api/v1/pdf/personalize',
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"storage_object_key":"masters/notes/note-1/v1.pdf"'),
      })
    );
    expect(storageFromSpy).toHaveBeenCalledWith('generated-pdfs');
    expect(createSignedUrlMock).toHaveBeenCalledWith('stu-1/pur-1/v1.pdf', 60, {
      download: 'Rotational_Motion_PUR-001.pdf',
    });
  });

  it('deletes master PDFs and purges expired generated + temp files via Supabase Storage', async () => {
    const removeMock = vi.fn().mockResolvedValue({ error: null });
    const uploadMock = vi.fn().mockResolvedValue({ error: null });
    const storageFromSpy = vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({
      remove: removeMock,
      upload: uploadMock,
    } as never);

    const updateChain = {
      eq: () => updateChain,
      is: async () => ({ error: null }),
    };

    vi.spyOn(supabaseAdmin, 'rpc').mockResolvedValue({ data: { expired_entitlements: 1 }, error: null } as never);
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'generated_files') {
        return {
          select: () => ({
            is: () => ({
              lt: () => ({
                limit: async () => ({
                  data: [{ id: 'gen-exp-1', supabase_object_path: 'stu-1/pur-1/v1.pdf' }],
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: () => ({
                lt: () => ({
                  select: () => ({
                    maybeSingle: async () => ({ data: { id: 'gen-1' }, error: null }),
                  }),
                }),
              }),
            }),
          }),
        } as never;
      }
      if (table === 'storage_objects') {
        return {
          upsert: () => ({
            select: () => ({
              single: async () => ({ data: { id: 'so-tmp-1' }, error: null }),
            }),
          }),
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({
                  not: () => ({
                    lt: () => ({
                      limit: async () => ({
                        data: [{ id: 'so-tmp-1', bucket_name: 'temp-files', object_key: 'tmp/upload-1.pdf' }],
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: () => updateChain,
        } as never;
      }
      if (table === 'background_jobs') {
        return {
          select: () => ({
            in: () => ({
              lte: () => ({
                order: () => ({
                  limit: async () => ({ data: [] }),
                }),
              }),
            }),
          }),
        } as never;
      }
      return {} as never;
    });

    await uploadTemporaryFile({
      objectKey: 'tmp/upload-1.pdf',
      buffer: Buffer.from('temp-bytes'),
      uploadedBy: 'admin-1',
      ttlMinutes: 15,
    });
    await deletePrivateMasterObject('masters/notes/note-1/v1.pdf');
    const summary = await processPendingBackgroundJobs();
    const purgedTemp = await purgeExpiredTempFiles();

    expect(storageFromSpy).toHaveBeenCalledWith('jee-platform-private-masters');
    expect(storageFromSpy).toHaveBeenCalledWith('generated-pdfs');
    expect(storageFromSpy).toHaveBeenCalledWith('temp-files');
    expect(removeMock).toHaveBeenCalledWith(['masters/notes/note-1/v1.pdf']);
    expect(removeMock).toHaveBeenCalledWith(['stu-1/pur-1/v1.pdf']);
    expect(removeMock).toHaveBeenCalledWith(['tmp/upload-1.pdf']);
    expect(summary.purgedFiles).toBe(1);
    expect(summary.purgedTempFiles).toBe(1);
    expect(purgedTemp).toBe(1);
  });

  it('computes Supabase Free 1GB storage stats and runs force smart cleanup', async () => {
    const removeMock = vi.fn().mockResolvedValue({ error: null });
    vi.spyOn(supabaseAdmin.storage, 'from').mockReturnValue({ remove: removeMock } as never);

    const pastIso = new Date(Date.now() - 3600_000).toISOString();
    const updateChain = { eq: () => updateChain, is: async () => ({ error: null }) };

    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'storage_objects') {
        return {
          select: () => ({
            eq: () => ({
              is: async () => ({
                data: [
                  { bucket_name: 'jee-platform-private-masters', file_size_bytes: 2 * 1024 * 1024, retention_expires_at: null },
                  { bucket_name: 'generated-pdfs', file_size_bytes: 3 * 1024 * 1024, retention_expires_at: pastIso },
                ],
              }),
              eq: () => ({
                is: () => ({
                  not: () => ({
                    lt: () => ({
                      limit: async () => ({ data: [] }),
                    }),
                  }),
                }),
              }),
            }),
          }),
          update: () => updateChain,
        } as never;
      }
      if (table === 'generated_files') {
        return {
          select: () => ({
            is: () => ({
              limit: async () => ({
                data: [{ id: 'gen-1', supabase_object_path: 'u1/p1/v1.pdf' }],
              }),
            }),
          }),
          update: () => ({ eq: async () => ({ error: null }) }),
        } as never;
      }
      return {} as never;
    });

    const stats = await getStorageUsageStats();
    expect(stats.buckets.masters.files).toBe(1);
    expect(stats.buckets.generated.files).toBe(1);
    expect(stats.reclaimableFiles).toBe(1);

    const cleaned = await runSmartStorageCleanup({ forceAllGenerated: true });
    expect(cleaned.purgedGeneratedFiles).toBe(1);
    expect(removeMock).toHaveBeenCalledWith(['u1/p1/v1.pdf']);
  });
});
