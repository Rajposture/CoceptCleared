import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { escapeHtml, sanitizeSearchQuery, validateUpiUtr } from '../src/utils/sanitize';
import { updateProfileSchema } from '../src/validators/auth.schema';

describe('Production Security Hardening (Anti-Bypass, Anti-Injection, Anti-XSS, Anti-Theft)', () => {
  const app = createApp();

  it('blocks fake, dummy, sequential, repeating, and short UTR numbers while accepting genuine UPI RRNs', () => {
    const fakeUtrs = [
      '12345678',
      '000000000000',
      '111111111111',
      '999999999999',
      '123456789012',
      '987654321098',
      'TEST12345678',
      'FAKEUTR98765',
      'FREEBYPASS99',
      'AAAAAAAAAAAA',
      '121212121212',
    ];
    for (const fake of fakeUtrs) {
      expect(validateUpiUtr(fake).valid, `Expected fake UTR "${fake}" to be rejected`).toBe(false);
    }

    const realUtrs = ['435512987654', '509184726315', 'T2412201435928471625', 'UPI435591827364'];
    for (const real of realUtrs) {
      expect(validateUpiUtr(real).valid, `Expected valid UTR "${real}" to be accepted`).toBe(true);
    }
  });

  it('sanitizes PostgREST filter injection payloads and escapes HTML email content', () => {
    const payload = `admin,role.eq.ADMIN),(email.ilike.%hack%'; DROP TABLE profiles;--`;
    const clean = sanitizeSearchQuery(payload);
    expect(clean).not.toMatch(/[,()'"\\%_*;<>]/);
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });

  it('rejects XSS javascript: and SVG data URLs in profile avatarUrl while allowing HTTPS and PNG/JPEG', () => {
    expect(updateProfileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(
      updateProfileSchema.safeParse({ avatarUrl: 'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+' })
        .success
    ).toBe(false);
    expect(updateProfileSchema.safeParse({ avatarUrl: 'https://lh3.googleusercontent.com/a/photo' }).success).toBe(
      true
    );
    expect(
      updateProfileSchema.safeParse({ avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==' }).success
    ).toBe(true);
  });

  it('rejects non-UUID path parameters with 400 Bad Request instead of leaking Postgres errors', async () => {
    const [rNote, rCourse] = await Promise.all([
      request(app).get('/api/v1/notes/not-a-valid-uuid'),
      request(app).get('/api/v1/courses/1;DROP TABLE courses'),
    ]);
    expect(rNote.status).toBe(400);
    expect(rCourse.status).toBe(400);
  });

  it('sets hardened security response headers and hides X-Powered-By', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['permissions-policy']).toContain('camera=()');
  });

  it('allows CORS for conceptcleared.site, www, api, vercel, localhost, and Capacitor while blocking unknown origins', async () => {
    const allowedOrigins = [
      'https://conceptcleared.site',
      'https://www.conceptcleared.site',
      'https://api.conceptcleared.site',
      'https://conceptcleared.vercel.app',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'capacitor://localhost',
    ];
    for (const origin of allowedOrigins) {
      const res = await request(app).get('/api/v1/health').set('Origin', origin);
      expect(res.headers['access-control-allow-origin'], `Expected CORS allow for ${origin}`).toBe(origin);
      expect(res.headers['access-control-allow-credentials']).toBe('true');
    }

    const blocked = await request(app).get('/api/v1/health').set('Origin', 'https://evil.example.com');
    expect(blocked.headers['access-control-allow-origin']).toBeUndefined();
  });
});
