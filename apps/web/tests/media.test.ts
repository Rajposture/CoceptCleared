import { describe, expect, it } from 'vitest';
import { resolveThumbnailUrl } from '../src/lib/media';

describe('resolveThumbnailUrl', () => {
  it('resolves managed API thumbnail paths against active API base URL', () => {
    const resolved = resolveThumbnailUrl('/api/v1/media/thumbnails/courses/abc12345-deadbeef.jpg');
    expect(resolved).toMatch(/^https?:\/\/.+\/api\/v1\/media\/thumbnails\/courses\/abc12345-deadbeef\.jpg$/);
  });

  it('passes through valid HTTPS URLs and blocks unsafe schemes', () => {
    expect(resolveThumbnailUrl('https://cdn.conceptcleared.in/cover.webp')).toBe(
      'https://cdn.conceptcleared.in/cover.webp'
    );
    expect(resolveThumbnailUrl('javascript:alert(1)')).toBeNull();
    expect(resolveThumbnailUrl('http://insecure.example.com/a.jpg')).toBeNull();
    expect(resolveThumbnailUrl('data:image/svg+xml,<svg/>')).toBeNull();
    expect(resolveThumbnailUrl('')).toBeNull();
    expect(resolveThumbnailUrl(null)).toBeNull();
  });
});
