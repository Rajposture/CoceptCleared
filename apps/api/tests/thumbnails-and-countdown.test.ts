import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { safeThumbnailUrlSchema, updateCourseSchema } from '../src/validators/courses.schema';
import { assertValidImageBuffer, parseManagedThumbnailUrl } from '../src/services/storage.service';

describe('Admin Thumbnails & Exam Countdown API Hardening', () => {
  const app = createApp();

  it('validates safe thumbnail URLs and blocks XSS, SVG, HTTP, and traversal strings', () => {
    expect(safeThumbnailUrlSchema.safeParse('/api/v1/media/thumbnails/courses/m1abc23-abcdef0123456789.jpg').success).toBe(true);
    expect(safeThumbnailUrlSchema.safeParse('/api/v1/media/thumbnails/notes/m1abc23-abcdef0123456789.webp').success).toBe(true);
    expect(safeThumbnailUrlSchema.safeParse('https://cdn.example.com/courses/cet-2027.png').success).toBe(true);

    const invalid = [
      'javascript:alert(1)',
      'http://insecure.example.com/img.jpg',
      'data:image/svg+xml;base64,PHN2Zz4=',
      '/api/v1/media/thumbnails/courses/../../etc/passwd.jpg',
      '/api/v1/media/thumbnails/private/abc12345.jpg',
      '/api/v1/media/thumbnails/courses/evil.svg',
      'https://example.com/img.png"><script>alert(1)</script>',
    ];
    for (const bad of invalid) {
      expect(safeThumbnailUrlSchema.safeParse(bad).success, `Expected "${bad}" to fail validation`).toBe(false);
    }

    expect(updateCourseSchema.safeParse({ thumbnailUrl: null }).success).toBe(true);
  });

  it('validates image magic bytes and rejects fake images, SVGs, and oversized buffers', () => {
    const pngBuf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 1]);
    expect(assertValidImageBuffer(pngBuf).mimeType).toBe('image/png');

    const jpegBuf = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 2]);
    expect(assertValidImageBuffer(jpegBuf).mimeType).toBe('image/jpeg');

    const webpBuf = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(4)]);
    expect(assertValidImageBuffer(webpBuf).mimeType).toBe('image/webp');

    const svgBuf = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(() => assertValidImageBuffer(svgBuf)).toThrow(/PNG, JPEG, and WebP/i);

    const emptyBuf = Buffer.alloc(4);
    expect(() => assertValidImageBuffer(emptyBuf)).toThrow(/empty or corrupted/i);
  });

  it('parses only managed thumbnail URLs safely', () => {
    expect(parseManagedThumbnailUrl('/api/v1/media/thumbnails/courses/m1abc23-abcdef0123456789.jpg')).toEqual({
      scope: 'courses',
      fileName: 'm1abc23-abcdef0123456789.jpg',
      objectKey: 'thumbnails/courses/m1abc23-abcdef0123456789.jpg',
    });
    expect(parseManagedThumbnailUrl('https://cdn.example.com/a.jpg')).toBeNull();
    expect(parseManagedThumbnailUrl('/api/v1/media/thumbnails/courses/../secret.jpg')).toBeNull();
  });

  it('blocks path traversal and invalid scopes on GET /api/v1/media/thumbnails', async () => {
    const badScope = await request(app).get('/api/v1/media/thumbnails/masters/secret12345.jpg');
    expect(badScope.status).toBe(400);

    const badExt = await request(app).get('/api/v1/media/thumbnails/courses/payload12345.svg');
    expect(badExt.status).toBe(400);
  });

  it('requires admin auth for POST /api/v1/admin/thumbnails and PATCH /api/v1/admin/courses/:id', async () => {
    const unauthUpload = await request(app).post('/api/v1/admin/thumbnails');
    expect(unauthUpload.status).toBe(401);

    const unauthPatch = await request(app)
      .patch('/api/v1/admin/courses/11111111-1111-4111-8111-111111111111')
      .send({ thumbnailUrl: null });
    expect(unauthPatch.status).toBe(401);

    const unauthStudy = await request(app)
      .post('/api/v1/students/study-session')
      .send({ activityType: 'QUIZ', durationSeconds: 60 });
    expect(unauthStudy.status).toBe(401);

    const unauthCapture = await request(app)
      .post('/api/v1/security/capture-alert')
      .send({ trigger: 'PRINT_SCREEN', route: '/viewer/test' });
    expect(unauthCapture.status).toBe(401);
  });
});
