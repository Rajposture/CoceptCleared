import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insertMock } = vi.hoisted(() => ({
  insertMock: vi.fn(),
}));

vi.mock('../src/config/supabase', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      insert: insertMock,
    })),
  },
  supabasePublic: {},
}));

vi.mock('../src/config/resend', () => ({
  resend: {
    emails: {
      send: vi.fn().mockResolvedValue({ data: { id: 're_test' }, error: null }),
    },
  },
}));

import {
  buildR2ObjectKey,
  encodeRfc3986,
  isR2Configured,
  r2CreatePresignedGetUrl,
} from '../src/services/r2.service';
import {
  __resetErrorAlertCooldownForTests,
  reportProductionError,
} from '../src/services/error-alert.service';

describe('Cloudflare R2 Storage & Zero-Bloat Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    __resetErrorAlertCooldownForTests();
    insertMock.mockResolvedValue({ error: null });
  });

  it('defaults safely to Supabase Storage when R2 env vars are absent', () => {
    expect(isR2Configured()).toBe(false);
  });

  it('builds clean namespaced R2 object keys and RFC3986-encoded segments', () => {
    expect(buildR2ObjectKey('jee-platform-private-masters', '/notes/physics 1.pdf')).toBe(
      'jee-platform-private-masters/notes/physics 1.pdf'
    );
    expect(encodeRfc3986("Ch 1 (Force) & Law's!.pdf")).toBe('Ch%201%20%28Force%29%20%26%20Law%27s%21.pdf');
  });

  it('generates valid AWS SigV4 presigned R2 GET URLs with optional download filename', () => {
    const url = r2CreatePresignedGetUrl(
      'generated-pdfs',
      'user-1/note-2.pdf',
      180,
      'Physics Notes.pdf',
      {
        accountId: 'abcdef1234567890',
        accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
        secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
        bucketName: 'conceptcleared-storage',
      }
    );

    const parsed = new URL(url);
    expect(parsed.hostname).toBe('abcdef1234567890.r2.cloudflarestorage.com');
    expect(parsed.pathname).toBe('/conceptcleared-storage/generated-pdfs/user-1/note-2.pdf');
    expect(parsed.searchParams.get('X-Amz-Algorithm')).toBe('AWS4-HMAC-SHA256');
    expect(parsed.searchParams.get('X-Amz-Expires')).toBe('180');
    expect(parsed.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(parsed.searchParams.get('response-content-disposition')).toBe(
      'attachment; filename="Physics Notes.pdf"'
    );
    expect(parsed.searchParams.get('X-Amz-Signature')).toMatch(/^[0-9a-f]{64}$/);
  });

  it('deduplicates identical crash reports so audit_logs cannot bloat Supabase DB', async () => {
    await reportProductionError({
      source: 'CLIENT_RUNTIME',
      message: 'Repeated error on student device',
      path: '/courses/abc',
    });
    await reportProductionError({
      source: 'CLIENT_RUNTIME',
      message: 'Repeated error on student device',
      path: '/courses/abc',
    });
    await reportProductionError({
      source: 'CLIENT_RUNTIME',
      message: 'Repeated error on student device',
      path: '/courses/abc',
    });

    // Must insert ONLY ONCE per 15-minute window
    expect(insertMock).toHaveBeenCalledTimes(1);
  });
});
