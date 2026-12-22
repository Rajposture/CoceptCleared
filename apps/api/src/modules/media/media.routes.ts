import { Router } from 'express';
import { downloadPublicThumbnail } from '../../services/storage.service';
import { Errors } from '../../utils/errors';

export const mediaRouter = Router();

const VALID_SCOPES = new Set(['courses', 'notes']);
const SAFE_FILENAME_PATTERN = /^[a-z0-9][a-z0-9_-]{4,120}\.(jpg|png|webp)$/;

interface CachedThumbnail {
  buffer: Buffer;
  mimeType: string;
}

const MAX_CACHE_ENTRIES = 60;
const MAX_CACHE_BYTES = 12 * 1024 * 1024; // 12 MB cap
const thumbnailCache = new Map<string, CachedThumbnail>();
let totalCachedBytes = 0;

function setThumbnailCache(key: string, value: CachedThumbnail) {
  if (value.buffer.length > 2 * 1024 * 1024) return;
  if (thumbnailCache.has(key)) {
    const existing = thumbnailCache.get(key)!;
    totalCachedBytes -= existing.buffer.length;
    thumbnailCache.delete(key);
  }
  while (
    (thumbnailCache.size >= MAX_CACHE_ENTRIES || totalCachedBytes + value.buffer.length > MAX_CACHE_BYTES) &&
    thumbnailCache.size > 0
  ) {
    const oldestKey = thumbnailCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = thumbnailCache.get(oldestKey);
    if (oldest) totalCachedBytes -= oldest.buffer.length;
    thumbnailCache.delete(oldestKey);
  }
  thumbnailCache.set(key, value);
  totalCachedBytes += value.buffer.length;
}

export function evictThumbnailFromCache(scope: string, fileName: string) {
  const key = `${scope}/${fileName}`;
  const existing = thumbnailCache.get(key);
  if (existing) {
    totalCachedBytes -= existing.buffer.length;
    thumbnailCache.delete(key);
  }
}

mediaRouter.get('/thumbnails/:scope/:fileName', async (req, res, next) => {
  try {
    const { scope, fileName } = req.params;
    if (!VALID_SCOPES.has(scope) || !SAFE_FILENAME_PATTERN.test(fileName)) {
      return next(Errors.badRequest('Invalid thumbnail path'));
    }

    const cacheKey = `${scope}/${fileName}`;
    let entry = thumbnailCache.get(cacheKey);
    if (!entry) {
      entry = await downloadPublicThumbnail(scope as 'courses' | 'notes', fileName);
      setThumbnailCache(cacheKey, entry);
    } else {
      // Refresh LRU position
      thumbnailCache.delete(cacheKey);
      thumbnailCache.set(cacheKey, entry);
    }

    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Content-Length', String(entry.buffer.length));
    return res.status(200).send(entry.buffer);
  } catch (err) {
    return next(err);
  }
});
