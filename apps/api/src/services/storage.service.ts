import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { sha256Hex } from '../utils/crypto';

export function assertValidPdfBuffer(buffer: Buffer, maxMb = 50): { sha256Hash: string } {
  if (!buffer || buffer.length < 16) {
    throw Errors.unprocessable('Uploaded PDF file is empty or invalid.');
  }
  if (buffer.length > maxMb * 1024 * 1024) {
    throw Errors.unprocessable(`PDF exceeds maximum allowed size of ${maxMb} MB.`);
  }
  const headerSlice = buffer.subarray(0, 1024).toString('latin1');
  if (!headerSlice.includes('%PDF-')) {
    throw Errors.unprocessable('Invalid file signature: uploaded file is not a valid PDF document.');
  }
  return { sha256Hash: sha256Hex(buffer) };
}

async function uploadToPrivateBucket(params: {
  bucket: string;
  objectKey: string;
  buffer: Buffer;
  mimeType: string;
  sha256Hash: string;
  uploadedBy: string;
  retentionExpiresAt?: string | null;
}): Promise<{ storageObjectId: string }> {
  const { error: uploadError } = await supabaseAdmin.storage
    .from(params.bucket)
    .upload(params.objectKey, params.buffer, {
      contentType: params.mimeType,
      upsert: true,
    });

  if (uploadError) {
    throw new Error(`Failed to upload object to Supabase Storage (${params.bucket}): ${uploadError.message}`);
  }

  const { data: storageObj, error } = await supabaseAdmin
    .from('storage_objects')
    .upsert(
      {
        provider: 'SUPABASE_STORAGE',
        bucket_name: params.bucket,
        object_key: params.objectKey,
        mime_type: params.mimeType,
        file_size_bytes: params.buffer.length,
        sha256_hash: params.sha256Hash,
        is_private: true,
        uploaded_by: params.uploadedBy,
        retention_expires_at: params.retentionExpiresAt ?? null,
        deleted_at: null,
      },
      { onConflict: 'provider,bucket_name,object_key' }
    )
    .select('id')
    .single();

  if (error || !storageObj) {
    throw new Error(`Failed to persist storage metadata: ${error?.message}`);
  }

  return { storageObjectId: storageObj.id };
}

async function downloadFromPrivateBucket(bucket: string, objectKey: string): Promise<Buffer> {
  const { data, error } = await supabaseAdmin.storage.from(bucket).download(objectKey);

  if (error || !data) {
    throw Errors.notFound('File missing from private Supabase Storage');
  }
  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function deleteFromPrivateBucket(bucket: string, objectKey: string): Promise<void> {
  const { error } = await supabaseAdmin.storage.from(bucket).remove([objectKey]);
  if (error) {
    throw new Error(`Failed to delete object from Supabase Storage (${bucket}): ${error.message}`);
  }
  await supabaseAdmin
    .from('storage_objects')
    .update({ deleted_at: new Date().toISOString() })
    .eq('provider', 'SUPABASE_STORAGE')
    .eq('bucket_name', bucket)
    .eq('object_key', objectKey)
    .is('deleted_at', null);
}

export async function uploadPrivateMasterPdf(params: {
  objectKey: string;
  buffer: Buffer;
  uploadedBy: string;
}): Promise<{ storageObjectId: string; sha256Hash: string }> {
  const { sha256Hash } = assertValidPdfBuffer(params.buffer);
  const { storageObjectId } = await uploadToPrivateBucket({
    bucket: env.SUPABASE_MASTERS_BUCKET,
    objectKey: params.objectKey,
    buffer: params.buffer,
    mimeType: 'application/pdf',
    sha256Hash,
    uploadedBy: params.uploadedBy,
  });
  return { storageObjectId, sha256Hash };
}

export async function uploadPrivateGeneratedPdf(params: {
  objectKey: string;
  buffer: Buffer;
  uploadedBy: string;
  retentionExpiresAt: string;
}): Promise<{ storageObjectId: string; sha256Hash: string }> {
  const { sha256Hash } = assertValidPdfBuffer(params.buffer);
  const { storageObjectId } = await uploadToPrivateBucket({
    bucket: env.SUPABASE_GENERATED_BUCKET,
    objectKey: params.objectKey,
    buffer: params.buffer,
    mimeType: 'application/pdf',
    sha256Hash,
    uploadedBy: params.uploadedBy,
    retentionExpiresAt: params.retentionExpiresAt,
  });
  return { storageObjectId, sha256Hash };
}

export async function downloadPrivateGeneratedBuffer(objectKey: string): Promise<Buffer> {
  return downloadFromPrivateBucket(env.SUPABASE_GENERATED_BUCKET, objectKey);
}

export async function downloadPrivateMasterBuffer(objectKey: string): Promise<Buffer> {
  return downloadFromPrivateBucket(env.SUPABASE_MASTERS_BUCKET, objectKey);
}

export async function createShortLivedMasterUrl(objectKey: string, expiresInSeconds = 120): Promise<string> {
  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_MASTERS_BUCKET)
    .createSignedUrl(objectKey, expiresInSeconds);

  if (error || !data?.signedUrl) {
    throw new Error(`Unable to create short-lived storage URL: ${error?.message}`);
  }
  return data.signedUrl;
}

export async function deletePrivateMasterObject(objectKey: string): Promise<void> {
  await deleteFromPrivateBucket(env.SUPABASE_MASTERS_BUCKET, objectKey);
}

const MAX_CHAT_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024; // 4 MB

export function assertValidImageBuffer(
  buffer: Buffer,
  maxBytes = MAX_CHAT_IMAGE_BYTES
): {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  ext: 'png' | 'jpg' | 'webp';
  sha256Hash: string;
} {
  if (!buffer || buffer.length < 12) {
    throw Errors.badRequest('Image file is empty or corrupted');
  }
  if (buffer.length > maxBytes) {
    const maxMb = Math.max(1, Math.round(maxBytes / (1024 * 1024)));
    throw Errors.badRequest(`Image exceeds maximum ${maxMb} MB limit`);
  }

  let mimeType: 'image/png' | 'image/jpeg' | 'image/webp' | null = null;
  let ext: 'png' | 'jpg' | 'webp' | null = null;

  // Magic-byte verification (blocks spoofed MIME types, SVG XSS, and executables)
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    mimeType = 'image/png';
    ext = 'png';
  } else if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    mimeType = 'image/jpeg';
    ext = 'jpg';
  } else if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    mimeType = 'image/webp';
    ext = 'webp';
  }

  if (!mimeType || !ext) {
    throw Errors.badRequest('Only PNG, JPEG, and WebP images or screenshots are supported');
  }

  return { mimeType, ext, sha256Hash: sha256Hex(buffer) };
}

export function assertValidChatImageBuffer(buffer: Buffer): {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  ext: 'png' | 'jpg' | 'webp';
  sha256Hash: string;
} {
  return assertValidImageBuffer(buffer, MAX_CHAT_IMAGE_BYTES);
}

const THUMBNAIL_URL_PATTERN = /^\/api\/v1\/media\/thumbnails\/(courses|notes)\/([a-z0-9][a-z0-9_-]{4,120}\.(?:jpg|png|webp))$/;

export function parseManagedThumbnailUrl(
  url?: string | null
): { scope: 'courses' | 'notes'; fileName: string; objectKey: string } | null {
  if (!url) return null;
  const match = THUMBNAIL_URL_PATTERN.exec(url.trim());
  if (!match) return null;
  const scope = match[1] as 'courses' | 'notes';
  const fileName = match[2];
  return { scope, fileName, objectKey: `thumbnails/${scope}/${fileName}` };
}

export async function uploadPublicThumbnail(params: {
  scope: 'courses' | 'notes';
  buffer: Buffer;
  uploadedBy: string;
}): Promise<{
  objectKey: string;
  fileName: string;
  thumbnailUrl: string;
  mimeType: string;
  sha256Hash: string;
  storageObjectId: string;
}> {
  const { mimeType, ext, sha256Hash } = assertValidImageBuffer(params.buffer, MAX_THUMBNAIL_BYTES);
  const fileName = `${Date.now().toString(36)}-${sha256Hash.slice(0, 16)}.${ext}`;
  const objectKey = `thumbnails/${params.scope}/${fileName}`;

  // Permanent retention (retentionExpiresAt: null) so auto-cleanup NEVER purges active course/note covers
  const { storageObjectId } = await uploadToPrivateBucket({
    bucket: env.SUPABASE_TEMP_BUCKET,
    objectKey,
    buffer: params.buffer,
    mimeType,
    sha256Hash,
    uploadedBy: params.uploadedBy,
    retentionExpiresAt: null,
  });

  return {
    objectKey,
    fileName,
    thumbnailUrl: `/api/v1/media/thumbnails/${params.scope}/${fileName}`,
    mimeType,
    sha256Hash,
    storageObjectId,
  };
}

export async function downloadPublicThumbnail(
  scope: 'courses' | 'notes',
  fileName: string
): Promise<{ buffer: Buffer; mimeType: string }> {
  const objectKey = `thumbnails/${scope}/${fileName}`;
  const buffer = await downloadFromPrivateBucket(env.SUPABASE_TEMP_BUCKET, objectKey);
  const mimeType = fileName.endsWith('.png')
    ? 'image/png'
    : fileName.endsWith('.webp')
      ? 'image/webp'
      : 'image/jpeg';
  return { buffer, mimeType };
}

export async function deleteManagedThumbnailByUrl(url?: string | null): Promise<void> {
  const parsed = parseManagedThumbnailUrl(url);
  if (!parsed) return;
  try {
    await deleteFromPrivateBucket(env.SUPABASE_TEMP_BUCKET, parsed.objectKey);
  } catch {
    // Non-fatal if already removed
  }
}

export async function uploadPrivateChatImage(params: {
  threadId: string;
  buffer: Buffer;
  uploadedBy: string;
}): Promise<{ objectKey: string; mimeType: string; sha256Hash: string; storageObjectId: string }> {
  const { mimeType, ext, sha256Hash } = assertValidChatImageBuffer(params.buffer);
  const objectKey = `chat/${params.threadId}/${Date.now()}-${sha256Hash.slice(0, 12)}.${ext}`;
  // Auto-expire chat attachments after 30 days to keep Supabase Free 1 GB tier clean
  const retentionExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

  const { storageObjectId } = await uploadToPrivateBucket({
    bucket: env.SUPABASE_TEMP_BUCKET,
    objectKey,
    buffer: params.buffer,
    mimeType,
    sha256Hash,
    uploadedBy: params.uploadedBy,
    retentionExpiresAt,
  });

  return { objectKey, mimeType, sha256Hash, storageObjectId };
}

export async function createSignedChatImageUrl(
  objectKey: string,
  expiresInSeconds = 3600
): Promise<string | null> {
  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_TEMP_BUCKET)
    .createSignedUrl(objectKey, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}

export async function createShortLivedGeneratedUrl(
  objectPath: string,
  expiresInSeconds = 120,
  downloadFilename?: string
): Promise<string> {
  const { data, error } = await supabaseAdmin.storage
    .from(env.SUPABASE_GENERATED_BUCKET)
    .createSignedUrl(objectPath, expiresInSeconds, downloadFilename ? { download: downloadFilename } : undefined);

  if (error || !data?.signedUrl) {
    throw new Error(`Unable to create short-lived download link: ${error?.message}`);
  }
  return data.signedUrl;
}

export async function deleteSupabaseGeneratedFile(objectPath: string): Promise<void> {
  await deleteFromPrivateBucket(env.SUPABASE_GENERATED_BUCKET, objectPath);
}

export async function uploadTemporaryFile(params: {
  objectKey: string;
  buffer: Buffer;
  mimeType?: string;
  uploadedBy: string;
  ttlMinutes?: number;
}): Promise<{ storageObjectId: string; sha256Hash: string; retentionExpiresAt: string }> {
  const sha256Hash = sha256Hex(params.buffer);
  const ttlMinutes = params.ttlMinutes ?? 60;
  const retentionExpiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000).toISOString();
  const { storageObjectId } = await uploadToPrivateBucket({
    bucket: env.SUPABASE_TEMP_BUCKET,
    objectKey: params.objectKey,
    buffer: params.buffer,
    mimeType: params.mimeType ?? 'application/octet-stream',
    sha256Hash,
    uploadedBy: params.uploadedBy,
    retentionExpiresAt,
  });
  return { storageObjectId, sha256Hash, retentionExpiresAt };
}

export async function downloadTemporaryFile(objectKey: string): Promise<Buffer> {
  return downloadFromPrivateBucket(env.SUPABASE_TEMP_BUCKET, objectKey);
}

export async function deleteTemporaryFile(objectKey: string): Promise<void> {
  await deleteFromPrivateBucket(env.SUPABASE_TEMP_BUCKET, objectKey);
}

export async function purgeExpiredTempFiles(limit = 50): Promise<number> {
  const nowIso = new Date().toISOString();
  const { data: expired } = await supabaseAdmin
    .from('storage_objects')
    .select('id, bucket_name, object_key')
    .eq('provider', 'SUPABASE_STORAGE')
    .eq('bucket_name', env.SUPABASE_TEMP_BUCKET)
    .is('deleted_at', null)
    .not('retention_expires_at', 'is', null)
    .lt('retention_expires_at', nowIso)
    .limit(limit);

  let purged = 0;
  for (const item of expired ?? []) {
    await deleteFromPrivateBucket(item.bucket_name, item.object_key);
    purged += 1;
  }
  return purged;
}

export async function optimizeMasterPdfViaProcessor(
  buffer: Buffer,
  filename = 'master.pdf'
): Promise<{ buffer: Buffer; pageCount: number | null; savedBytes: number }> {
  try {
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(buffer)], { type: 'application/pdf' }), filename);
    const resp = await fetch(`${env.PDF_PROCESSOR_URL}/api/v1/pdf/optimize`, {
      method: 'POST',
      headers: {
        'X-Internal-Secret': env.PDF_PROCESSOR_SECRET,
      },
      body: form,
      signal: AbortSignal.timeout(20_000),
    });

    if (!resp.ok) {
      return { buffer, pageCount: null, savedBytes: 0 };
    }

    const optimized = Buffer.from(await resp.arrayBuffer());
    const pageCountHeader = Number(resp.headers.get('x-pdf-page-count'));
    const finalBuf = optimized.length > 16 && optimized.length < buffer.length ? optimized : buffer;
    return {
      buffer: finalBuf,
      pageCount: Number.isInteger(pageCountHeader) && pageCountHeader > 0 ? pageCountHeader : null,
      savedBytes: Math.max(0, buffer.length - finalBuf.length),
    };
  } catch {
    // Graceful fallback if pdf-processor is temporarily unreachable
    return { buffer, pageCount: null, savedBytes: 0 };
  }
}

export interface StorageUsageStats {
  quotaLimitBytes: number;
  totalBytes: number;
  usagePercent: number;
  reclaimableBytes: number;
  reclaimableFiles: number;
  generatedTtlHours: number;
  buckets: {
    masters: { files: number; bytes: number };
    generated: { files: number; bytes: number };
    temp: { files: number; bytes: number };
  };
}

const SUPABASE_FREE_STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB

export async function getStorageUsageStats(): Promise<StorageUsageStats> {
  const { data: rows } = await supabaseAdmin
    .from('storage_objects')
    .select('bucket_name, file_size_bytes, retention_expires_at')
    .eq('provider', 'SUPABASE_STORAGE')
    .is('deleted_at', null);

  const nowMs = Date.now();
  const buckets = {
    masters: { files: 0, bytes: 0 },
    generated: { files: 0, bytes: 0 },
    temp: { files: 0, bytes: 0 },
  };
  let reclaimableBytes = 0;
  let reclaimableFiles = 0;

  for (const row of rows ?? []) {
    const size = Number(row.file_size_bytes || 0);
    if (row.bucket_name === env.SUPABASE_MASTERS_BUCKET) {
      buckets.masters.files += 1;
      buckets.masters.bytes += size;
    } else if (row.bucket_name === env.SUPABASE_GENERATED_BUCKET) {
      buckets.generated.files += 1;
      buckets.generated.bytes += size;
      // Generated watermarked PDFs can always be regenerated on demand
      if (!row.retention_expires_at || new Date(row.retention_expires_at).getTime() <= nowMs) {
        reclaimableBytes += size;
        reclaimableFiles += 1;
      }
    } else if (row.bucket_name === env.SUPABASE_TEMP_BUCKET) {
      buckets.temp.files += 1;
      buckets.temp.bytes += size;
      // Only count temp items with an explicit expiry timestamp (never permanent course/note thumbnails)
      if (row.retention_expires_at && new Date(row.retention_expires_at).getTime() <= nowMs) {
        reclaimableBytes += size;
        reclaimableFiles += 1;
      }
    }
  }

  const totalBytes = buckets.masters.bytes + buckets.generated.bytes + buckets.temp.bytes;
  const usagePercent = Number(((totalBytes / SUPABASE_FREE_STORAGE_QUOTA_BYTES) * 100).toFixed(2));

  return {
    quotaLimitBytes: SUPABASE_FREE_STORAGE_QUOTA_BYTES,
    totalBytes,
    usagePercent,
    reclaimableBytes,
    reclaimableFiles,
    generatedTtlHours: env.GENERATED_PDF_TTL_HOURS,
    buckets,
  };
}

export async function runSmartStorageCleanup(options: { forceAllGenerated?: boolean; limit?: number } = {}): Promise<{
  purgedGeneratedFiles: number;
  purgedTempFiles: number;
}> {
  const { forceAllGenerated = false, limit = 100 } = options;
  const nowIso = new Date().toISOString();

  let genQuery = supabaseAdmin
    .from('generated_files')
    .select('id, supabase_object_path')
    .is('purged_at', null);

  if (!forceAllGenerated) {
    genQuery = genQuery.lt('expires_at', nowIso);
  }

  const { data: generatedTargets } = await genQuery.limit(limit);

  let purgedGeneratedFiles = 0;
  for (const file of generatedTargets ?? []) {
    try {
      await deleteSupabaseGeneratedFile(file.supabase_object_path);
      await supabaseAdmin.from('generated_files').update({ purged_at: nowIso }).eq('id', file.id);
      purgedGeneratedFiles += 1;
    } catch {
      // Skip transient storage errors and continue cleaning remaining files
    }
  }

  let purgedTempFiles = 0;
  try {
    purgedTempFiles = await purgeExpiredTempFiles(limit);
  } catch {
    purgedTempFiles = 0;
  }

  return { purgedGeneratedFiles, purgedTempFiles };
}
