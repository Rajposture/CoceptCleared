'use client';

const ALLOWED_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB
const PNG_PASSTHROUGH_BYTES = 700 * 1024; // Keep crisp PNG screenshots < 700 KB untouched
const MAX_DIMENSION_PX = 1440;

export async function prepareChatImageFile(file: File): Promise<File> {
  const mime = (file.type || '').toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(mime)) {
    throw new Error('Only PNG, JPG, and WebP images or screenshots are supported.');
  }

  // Keep small crisp PNG screenshots or small WebP/JPEG files untouched
  if (
    (mime === 'image/png' && file.size <= PNG_PASSTHROUGH_BYTES) ||
    (mime !== 'image/png' && file.size <= 450 * 1024)
  ) {
    return file;
  }

  // Compress large camera photos / high-DPI screenshots via canvas
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    if (file.size > MAX_UPLOAD_BYTES) {
      throw new Error('Image is larger than 5 MB. Please select a smaller image.');
    }
    return file;
  }

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode selected image.'));
        el.src = objectUrl;
      });

      const scale = Math.min(1, MAX_DIMENSION_PX / Math.max(img.width || 1, img.height || 1));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;

      // White fill for transparent PNGs converted to JPEG
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.84)
      );

      if (!blob) return file;
      if (blob.size > MAX_UPLOAD_BYTES) {
        throw new Error('Compressed image still exceeds 5 MB. Please crop or pick a smaller image.');
      }

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'screenshot';
      return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch (err) {
    if (file.size <= MAX_UPLOAD_BYTES) return file;
    throw err instanceof Error ? err : new Error('Unable to process image');
  }
}

export function formatChatDateLabel(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msgStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const diffDays = Math.round((todayStart - msgStart) / (24 * 60 * 60 * 1000));

    if (diffDays === 0) return 'Today';
    if (diffDays === 1) return 'Yesterday';
    return d.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return '';
  }
}

export function isDifferentDay(prevIso: string | undefined, currIso: string): boolean {
  if (!prevIso) return true;
  try {
    return new Date(prevIso).toDateString() !== new Date(currIso).toDateString();
  } catch {
    return false;
  }
}
