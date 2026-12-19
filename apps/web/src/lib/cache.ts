const CACHE_PREFIX = 'cc_cache_v1:';

interface CacheEnvelope<T> {
  value: T;
  storedAt: number;
  ttlMs: number;
}

const memoryCache = new Map<string, CacheEnvelope<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

function storageKey(key: string): string {
  return `${CACHE_PREFIX}${key}`;
}

export function readCache<T>(key: string, allowStale = false): { value: T; isStale: boolean } | null {
  const now = Date.now();
  const mem = memoryCache.get(key) as CacheEnvelope<T> | undefined;
  if (mem) {
    const isStale = now - mem.storedAt > mem.ttlMs;
    if (!isStale || allowStale) {
      return { value: mem.value, isStale };
    }
  }

  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(storageKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEnvelope<T>;
    if (!parsed || typeof parsed.storedAt !== 'number' || typeof parsed.ttlMs !== 'number') {
      return null;
    }
    memoryCache.set(key, parsed);
    const isStale = now - parsed.storedAt > parsed.ttlMs;
    if (!isStale || allowStale) {
      return { value: parsed.value, isStale };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeCache<T>(key: string, value: T, ttlMs: number, persist = true): void {
  const envelope: CacheEnvelope<T> = {
    value,
    storedAt: Date.now(),
    ttlMs,
  };
  memoryCache.set(key, envelope);

  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(storageKey(key), JSON.stringify(envelope));
    } catch {
      // Ignore quota exceeded errors; memory cache still serves requests
    }
  }
}

export function invalidateCache(prefix?: string): void {
  if (!prefix) {
    memoryCache.clear();
    inflightRequests.clear();
  } else {
    for (const k of Array.from(memoryCache.keys())) {
      if (k.startsWith(prefix)) memoryCache.delete(k);
    }
    for (const k of Array.from(inflightRequests.keys())) {
      if (k.startsWith(prefix)) inflightRequests.delete(k);
    }
  }

  if (typeof window === 'undefined') return;
  try {
    const fullPrefix = prefix ? storageKey(prefix) : CACHE_PREFIX;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith(fullPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore storage access errors
  }
}

export async function deduplicatedFetch<T>(key: string, fetcher: () => Promise<T>): Promise<T> {
  const existing = inflightRequests.get(key) as Promise<T> | undefined;
  if (existing) return existing;

  const promise = fetcher().finally(() => {
    inflightRequests.delete(key);
  });
  inflightRequests.set(key, promise);
  return promise;
}
