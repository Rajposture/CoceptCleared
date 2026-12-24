import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, apiRequest, cachedApiRequest, getApiBaseUrl } from '../src/lib/api';
import { invalidateCache, readCache, writeCache } from '../src/lib/cache';

describe('Web API Client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invalidateCache();
    delete process.env.NEXT_PUBLIC_API_URL;
  });

  it('defaults API base URL to http://localhost:4000 and strips trailing slashes', () => {
    expect(getApiBaseUrl()).toBe('http://localhost:4000');
    process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com///';
    expect(getApiBaseUrl()).toBe('https://api.example.com');
  });

  it('auto-selects https://api.conceptcleared.site on production hosts when NEXT_PUBLIC_API_URL is unset', () => {
    const originalWindow = (globalThis as { window?: unknown }).window;
    try {
      (globalThis as { window?: { location: { hostname: string } } }).window = {
        location: { hostname: 'conceptcleared.site' },
      };
      expect(getApiBaseUrl()).toBe('https://api.conceptcleared.site');

      (globalThis as { window?: { location: { hostname: string } } }).window = {
        location: { hostname: 'www.conceptcleared.site' },
      };
      expect(getApiBaseUrl()).toBe('https://api.conceptcleared.site');

      (globalThis as { window?: { location: { hostname: string } } }).window = {
        location: { hostname: 'localhost' },
      };
      expect(getApiBaseUrl()).toBe('http://localhost:4000');
    } finally {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    }
  });

  it('calls /api/v1 endpoints with credentials included and parses success envelopes', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { status: 'ok' } }),
    } as Response);

    const res = await apiRequest<{ status: string }>('/health');
    expect(res.data.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:4000/api/v1/health',
      expect.objectContaining({
        credentials: 'include',
      })
    );
  });

  it('throws ApiClientError with server code and message on HTTP errors', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({
        success: false,
        error: { code: 'FORBIDDEN', message: 'Device registration required' },
      }),
    } as Response);

    await expect(apiRequest('/documents/pur-1/access', { method: 'POST' })).rejects.toMatchObject({
      name: 'Error',
      status: 403,
      code: 'FORBIDDEN',
      message: 'Device registration required',
    });
  });

  it('bypasses stale Study PDF catalog cache when refreshing the student panel', async () => {
    writeCache(
      'pub:/notes?limit=200',
      { success: true, data: [{ id: 'course-pdf' }] },
      60_000,
      false
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: [{ id: 'standalone-pdf' }] }),
    } as Response);

    const response = await cachedApiRequest<Array<{ id: string }>>('/notes?limit=200', {
      forceRefresh: true,
      staleWhileRevalidate: false,
    });

    expect(response.data).toEqual([{ id: 'standalone-pdf' }]);
  });

  it('invalidates the Study PDF catalog cache after a course PDF is attached', async () => {
    writeCache('pub:/notes?limit=200', { success: true, data: [] }, 60_000, false);
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({ success: true, data: { courseId: 'course-1', noteId: 'course-pdf' } }),
    } as Response);

    await apiRequest('/admin/courses/course-1/notes', {
      method: 'POST',
      body: { noteId: 'course-pdf' },
      auth: true,
    });

    expect(readCache('pub:/notes?limit=200')).toBeNull();
  });
});
