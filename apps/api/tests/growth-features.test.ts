import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { sendMock, insertMock } = vi.hoisted(() => ({
  sendMock: vi.fn(),
  insertMock: vi.fn(),
}));

vi.mock('../src/config/resend', () => ({
  resend: {
    emails: {
      send: sendMock,
    },
  },
}));

vi.mock('../src/config/supabase', () => ({
  supabaseAdmin: {
    from: vi.fn(() => ({
      insert: insertMock,
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
    })),
  },
  supabasePublic: {},
}));

import { createApp } from '../src/app';
import { isPushConfigured } from '../src/services/push.service';
import {
  __resetErrorAlertCooldownForTests,
  reportProductionError,
} from '../src/services/error-alert.service';

describe('Growth & Reliability Features (APK Update, Telemetry, Push)', () => {
  const app = createApp();

  beforeEach(() => {
    vi.clearAllMocks();
    __resetErrorAlertCooldownForTests();
    insertMock.mockResolvedValue({ error: null });
    sendMock.mockResolvedValue({ data: { id: 're_err_1' }, error: null });
  });

  it('GET /api/v1/app-version returns Android APK version metadata', async () => {
    const res = await request(app).get('/api/v1/app-version');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.latestVersionCode).toBeGreaterThanOrEqual(6);
    expect(typeof res.body.data.latestVersionName).toBe('string');
    expect(res.body.data.downloadUrl).toContain('ConceptCleared.apk');
  });

  it('POST /api/v1/telemetry/client-error validates payload and records crashes safely', async () => {
    const bad = await request(app).post('/api/v1/telemetry/client-error').send({ message: '' });
    expect(bad.status).toBe(400);

    const ok = await request(app)
      .post('/api/v1/telemetry/client-error')
      .send({ message: 'TypeError: Cannot read properties of undefined', path: '/courses/123', digest: 'abc123' });
    expect(ok.status).toBe(202);
    expect(ok.body.success).toBe(true);
  });

  it('reportProductionError logs to audit_logs safely without throwing', async () => {
    await expect(
      reportProductionError({
        source: 'CLIENT_RUNTIME',
        message: 'Sample crash',
        path: '/store',
      })
    ).resolves.toBeUndefined();
    expect(insertMock).toHaveBeenCalledTimes(1);
  });

  it('isPushConfigured returns boolean without throwing when unconfigured', () => {
    expect(typeof isPushConfigured()).toBe('boolean');
  });
});
