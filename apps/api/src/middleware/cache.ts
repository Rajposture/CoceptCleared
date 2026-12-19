import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

interface CachedResponseEntry {
  statusCode: number;
  body: unknown;
  etag: string;
  expiresAt: number;
}

const MAX_CACHE_ENTRIES = 250;
const responseCache = new Map<string, CachedResponseEntry>();

export function clearPublicCatalogCache(): void {
  responseCache.clear();
}

/**
 * In-memory HTTP response cache + ETag + Cache-Control for public read-only catalog GET endpoints.
 * Dramatically cuts Supabase PostgreSQL round-trips and keeps Render free/starter instances fast.
 * Never caches requests carrying Authorization headers or non-GET methods.
 */
export function publicResponseCache(ttlSeconds = 60, staleWhileRevalidateSeconds = 120) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' || req.headers.authorization) {
      return next();
    }

    const cacheKey = req.originalUrl;
    const now = Date.now();
    const cached = responseCache.get(cacheKey);

    if (cached && cached.expiresAt > now) {
      res.setHeader('Cache-Control', `public, max-age=${ttlSeconds}, stale-while-revalidate=${staleWhileRevalidateSeconds}`);
      res.setHeader('ETag', cached.etag);
      res.setHeader('X-Cache', 'HIT');

      if (req.headers['if-none-match'] === cached.etag) {
        return res.status(304).end();
      }
      return res.status(cached.statusCode).json(cached.body);
    }

    const originalJson = res.json.bind(res);
    res.json = ((payload: unknown) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (responseCache.size >= MAX_CACHE_ENTRIES) {
          const firstKey = responseCache.keys().next().value;
          if (firstKey) responseCache.delete(firstKey);
        }
        const etag = `"${crypto.createHash('sha1').update(JSON.stringify(payload)).digest('hex')}"`;
        responseCache.set(cacheKey, {
          statusCode: res.statusCode,
          body: payload,
          etag,
          expiresAt: Date.now() + ttlSeconds * 1000,
        });
        res.setHeader('Cache-Control', `public, max-age=${ttlSeconds}, stale-while-revalidate=${staleWhileRevalidateSeconds}`);
        res.setHeader('ETag', etag);
        res.setHeader('X-Cache', 'MISS');
      }
      return originalJson(payload);
    }) as Response['json'];

    return next();
  };
}

/**
 * Invalidates public catalog cache whenever an Admin performs a write mutation.
 */
export function invalidateCatalogOnAdminWrite(req: Request, res: Response, next: NextFunction) {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.on('finish', () => {
      if (res.statusCode >= 200 && res.statusCode < 400) {
        clearPublicCatalogCache();
      }
    });
  }
  return next();
}
