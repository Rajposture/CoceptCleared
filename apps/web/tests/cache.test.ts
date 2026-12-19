import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedApiRequest } from '../src/lib/api';
import { invalidateCache } from '../src/lib/cache';

describe('Client SWR & Deduplication Cache', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    invalidateCache();
  });

  it('serves fresh cached responses without hitting the network a second time', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: [{ id: 'c1', title: 'Physics' }] }),
    } as Response);

    const first = await cachedApiRequest<Array<{ id: string }>>('/courses', { ttlMs: 60_000, persist: false });
    const second = await cachedApiRequest<Array<{ id: string }>>('/courses', { ttlMs: 60_000, persist: false });

    expect(first.data[0].id).toBe('c1');
    expect(second.data[0].id).toBe('c1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent in-flight requests for the same endpoint', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({
                ok: true,
                status: 200,
                json: async () => ({ success: true, data: { status: 'ok' } }),
              } as Response),
            20
          )
        )
    );

    const [a, b] = await Promise.all([
      cachedApiRequest<{ status: string }>('/health', { ttlMs: 60_000, persist: false }),
      cachedApiRequest<{ status: string }>('/health', { ttlMs: 60_000, persist: false }),
    ]);

    expect(a.data.status).toBe('ok');
    expect(b.data.status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('re-fetches after cache invalidation', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: [] }),
    } as Response);

    await cachedApiRequest('/notes', { ttlMs: 60_000, persist: false });
    invalidateCache('pub:/notes');
    await cachedApiRequest('/notes', { ttlMs: 60_000, persist: false });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
