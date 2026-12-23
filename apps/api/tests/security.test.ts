import { describe, expect, it, vi, beforeEach } from 'vitest';
// @ts-expect-error -- supertest ships without TypeScript declarations
import request from 'supertest';
import { createApp } from '../src/app';
import { supabaseAdmin, supabasePublic } from '../src/config/supabase';
import { decryptSecret, encryptSecret, hmacDeviceToken } from '../src/utils/crypto';
import { resetAllLoginAttemptsForTests } from '../src/utils/loginGuard';

describe('Security & Authorization Test Suite (Scenarios 1-6, 12, 14)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.restoreAllMocks();
    resetAllLoginAttemptsForTests();
  });

  it('Scenario 1: Student cannot access admin APIs (403 FORBIDDEN)', async () => {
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
                data: {
                  id: 'stu-1',
                  email: 'stu@test.com',
                  full_name: 'Student One',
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
      return {
        insert: async () => ({ error: null }),
      } as never;
    });

    const res = await request(app)
      .get('/api/v1/admin/overview')
      .set('Authorization', 'Bearer valid-student-jwt');

    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('Scenario 2: Student profile update strips/ignores role escalation attempts', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    let capturedUpdatePayload: Record<string, unknown> = {};
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'stu-1',
                  email: 'stu@test.com',
                  full_name: 'Student One',
                  role: 'STUDENT',
                  status: 'ACTIVE',
                  email_verified: true,
                  batch_id: null,
                },
                error: null,
              }),
            }),
          }),
          update: (payload: Record<string, unknown>) => {
            capturedUpdatePayload = payload;
            return {
              eq: () => ({
                select: () => ({
                  single: async () => ({
                    data: { id: 'stu-1', role: 'STUDENT', ...payload },
                    error: null,
                  }),
                }),
              }),
            };
          },
        } as never;
      }
      return {} as never;
    });

    const res = await request(app)
      .patch('/api/v1/students/profile')
      .set('Authorization', 'Bearer valid-student-jwt')
      .send({ fullName: 'Updated Student', role: 'ADMIN', status: 'ACTIVE' });

    expect(res.status).toBe(200);
    expect(capturedUpdatePayload.role).toBeUndefined();
    expect(res.body.data.role).toBe('STUDENT');
  });

  it('Scenario 5: Student cannot bypass single-device lock with unrecognized device token', async () => {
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
                data: {
                  id: 'stu-1',
                  email: 'stu@test.com',
                  full_name: 'Student One',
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
                  data: {
                    id: 'dev-registered',
                    device_token_hash: hmacDeviceToken('legitimate-device-secret-token'),
                    is_active: true,
                  },
                }),
              }),
            }),
          }),
        } as never;
      }
      return {
        insert: async () => ({ error: null }),
      } as never;
    });

    const res = await request(app)
      .post('/api/v1/documents/pur-123/access')
      .set('Authorization', 'Bearer valid-student-jwt')
      .set('Cookie', ['cc_device_token=attacker-second-laptop-token']);

    expect(res.status).toBe(403);
    expect(res.body.error.message).toContain('locked to another registered device');
  });

  it('AES-256-GCM PDF password vault encrypts and decrypts losslessly without plaintext storage', () => {
    const sealed = encryptSecret('Jee2027@Secure#Pdf');
    expect(sealed.ciphertextHex).not.toContain('Jee2027');
    expect(sealed.fingerprint).toHaveLength(64);
    const recovered = decryptSecret(sealed.ciphertextHex, sealed.ivHex, sealed.authTagHex);
    expect(recovered).toBe('Jee2027@Secure#Pdf');
  });

  it('Rejects weak signup passwords (422) and sets Cache-Control: no-store on auth responses', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'weakpass@example.com',
      password: 'password123',
      fullName: 'Test Student',
    });

    expect(res.status).toBe(422);
    expect(res.headers['cache-control']).toContain('no-store');
  });

  it('Locks account with 429 after 5 consecutive failed login attempts (brute-force protection)', async () => {
    vi.spyOn(supabasePublic.auth, 'signInWithPassword').mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Invalid login credentials' } as never,
    } as never);
    vi.spyOn(supabaseAdmin, 'from').mockReturnValue({
      insert: async () => ({ error: null }),
    } as never);

    for (let i = 0; i < 4; i += 1) {
      const attempt = await request(app).post('/api/v1/auth/login').send({
        email: 'victim@example.com',
        password: 'WrongPassword!1',
      });
      expect(attempt.status).toBe(401);
    }

    const fifth = await request(app).post('/api/v1/auth/login').send({
      email: 'victim@example.com',
      password: 'WrongPassword!1',
    });
    expect(fifth.status).toBe(429);
    expect(fifth.headers['retry-after']).toBeTruthy();
  });

  it('Seamlessly transfers single-device lock when switching from Web to Android APK within monthly limit', async () => {
    vi.spyOn(supabaseAdmin.auth, 'getUser').mockResolvedValue({
      data: { user: { id: 'stu-1', email: 'stu@test.com', email_confirmed_at: '2026-01-01T00:00:00Z' } as never },
      error: null,
    });

    let previousRevoked = false;
    vi.spyOn(supabaseAdmin, 'from').mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: 'stu-1',
                  email: 'stu@test.com',
                  full_name: 'Student One',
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
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) {
              return {
                eq: () => ({
                  gte: async () => ({ count: 2, error: null }),
                }),
              };
            }
            return {
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({
                    data: {
                      id: 'dev-old-chrome',
                      device_label: 'Primary Study Browser',
                      registered_at: '2026-12-20T00:00:00Z',
                    },
                    error: null,
                  }),
                }),
              }),
            };
          },
          update: () => ({
            eq: () => ({
              eq: async () => {
                previousRevoked = true;
                return { error: null };
              },
            }),
          }),
          insert: () => ({
            select: () => ({
              single: async () => ({
                data: {
                  id: 'dev-new-apk',
                  device_label: 'ConceptCleared Android App',
                  registered_at: new Date().toISOString(),
                },
                error: null,
              }),
            }),
          }),
        } as never;
      }
      return { insert: async () => ({ error: null }) } as never;
    });

    const res = await request(app)
      .post('/api/v1/auth/device/register')
      .set('Authorization', 'Bearer valid-student-jwt')
      .send({ deviceLabel: 'ConceptCleared Android App' });

    expect(res.status).toBe(201);
    expect(previousRevoked).toBe(true);
    expect(res.body.data.device.id).toBe('dev-new-apk');
    expect(res.body.data.deviceToken).toBeTruthy();
  });
});
