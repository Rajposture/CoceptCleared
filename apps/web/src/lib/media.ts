import { apiRequest, getApiBaseUrl } from './api';

const MANAGED_THUMB_PREFIX = '/api/v1/media/thumbnails/';

/**
 * Resolves a stored course/note thumbnail URL into a browser-loadable image src.
 * - Managed API paths (`/api/v1/media/thumbnails/...`) resolve against the active API base URL
 *   so uploads work seamlessly across localhost, Render, Vercel, and Capacitor Android APK.
 * - External `https://` URLs pass through safely; any unsafe scheme returns `null`.
 */
export function resolveThumbnailUrl(url?: string | null): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(MANAGED_THUMB_PREFIX)) {
    const apiRoot = getApiBaseUrl().replace(/\/api\/v1$/i, '');
    return `${apiRoot}${trimmed}`;
  }
  if (/^https:\/\/[^\s<>"']+$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

const IMAGE_FILE_EXT_RE = /\.(png|jpe?g|webp|bmp|gif|avif|heic|heif)$/i;
const STRICT_DIRECT_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_RAW_INPUT_BYTES = 12 * 1024 * 1024; // 12 MB raw before client resize

/**
 * Client-side 16:9 thumbnail optimizer: crops/resizes large camera, phone gallery, or Canva exports
 * down to a crisp max 960x540 JPEG (~55-120 KB) for instant loading on mobile networks.
 */
export async function prepareThumbnailFile(file: File): Promise<File> {
  const looksLikeImage =
    file.type.startsWith('image/') ||
    (file.type === '' && IMAGE_FILE_EXT_RE.test(file.name));
  if (!looksLikeImage) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }
  if (file.size > MAX_RAW_INPUT_BYTES) {
    throw new Error('Image is too large (max 12 MB before compression).');
  }

  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image file'));
        el.src = objectUrl;
      });

      const targetW = Math.min(960, Math.max(img.naturalWidth || 960, 640));
      const targetH = Math.round((targetW * 9) / 16);

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      // Center-crop source to 16:9 aspect ratio without distortion
      const srcW = img.naturalWidth || targetW;
      const srcH = img.naturalHeight || targetH;
      const srcRatio = srcW / srcH;
      const targetRatio = 16 / 9;

      let sx = 0;
      let sy = 0;
      let sw = srcW;
      let sh = srcH;

      if (srcRatio > targetRatio) {
        sw = Math.round(srcH * targetRatio);
        sx = Math.round((srcW - sw) / 2);
      } else if (srcRatio < targetRatio) {
        sh = Math.round(srcW / targetRatio);
        sy = Math.round((srcH - sh) / 2);
      }

      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.86)
      );
      if (!blob) return file;

      const safeBase = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'thumbnail';
      return new File([blob], `${safeBase}.jpg`, { type: 'image/jpeg' });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    if (STRICT_DIRECT_TYPES.has(file.type) && file.size <= 4 * 1024 * 1024) return file;
    throw new Error('Unable to process this image. Please try a JPG, PNG, or WebP under 4 MB.');
  }
}

export async function uploadAdminThumbnail(file: File, scope: 'courses' | 'notes'): Promise<string> {
  const prepared = await prepareThumbnailFile(file);
  const form = new FormData();
  form.append('image', prepared);
  form.append('scope', scope);

  const res = await apiRequest<{ thumbnailUrl: string }>('/admin/thumbnails', {
    method: 'POST',
    auth: true,
    body: form,
  });
  return res.data.thumbnailUrl;
}
