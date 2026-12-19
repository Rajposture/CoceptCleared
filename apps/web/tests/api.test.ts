import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiClientError, apiRequest, getApiBaseUrl } from '../src/lib/api';

describe('Web API Client', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.NEXT_PUBLIC_API_URL;
  });

  it('defaults API base URL to http://localhost:4000 and strips trailing slashes', () => {
    expect(getApiBaseUrl()).toBe('http://localhost:4000');
    process.env.NEXT_PUBLIC_API_URL = 'https://api.example.com///';
    expect(getApiBaseUrl()).toBe('https://api.example.com');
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
});
