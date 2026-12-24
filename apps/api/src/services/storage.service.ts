import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { sha256Hex } from '../utils/crypto';
import {
  isR2Configured,
  r2CreatePresignedGetUrl,
  r2DeleteObject,
  r2GetObject,
  r2HeadObject,
  r2PutObject,
} from './r2.service';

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
  if (isR2Configured()) {
    await r2PutObject(params.bucket, params.objectKey, params.buffer, params.mimeType);
  } else {
    const { error: uploadError } = await supabaseAdmin.storage
      .from(params.bucket)
      .upload(params.objectKey, params.buffer, {
        contentType: params.mimeType,
        upsert: true,
      });

    if (uploadError) {
      throw new Error(`Failed to upload object to Supabase Storage (${params.bucket}): ${uploadError.message}`);
    }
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
  if (isR2Configured()) {
    const r2Buf = await r2GetObject(bucket, objectKey);
    if (r2Buf) return r2Buf;
    // Seamless fallback to Supabase Storage for older files uploaded before R2 was enabled
  }

  const { data, error } = await supabaseAdmin.storage.from(bucket).download(objectKey);

  if (error || !data) {
    throw Errors.notFound('File missing from private storage');
  }
  const arrayBuffer = await data.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

async function deleteFromPrivateBucket(bucket: string, objectKey: string): Promise<void> {
  if (isR2Configured()) {
    await r2DeleteObject(bucket, objectKey);
    // Best-effort cleanup of any legacy copy in Supabase Storage
    await supabaseAdmin.storage.from(bucket).remove([objectKey]).catch(() => {});
  } else {
    const { error } = await supabaseAdmin.storage.from(bucket).remove([objectKey]);
    if (error) {
      throw new Error(`Failed to delete object from Supabase Storage (${bucket}): ${error.message}`);
    }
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
  if (isR2Configured() && (await r2HeadObject(env.SUPABASE_MASTERS_BUCKET, objectKey).catch(() => false))) {
    return r2CreatePresignedGetUrl(env.SUPABASE_MASTERS_BUCKET, objectKey, expiresInSeconds);
  }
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

export const CHAT_RETENTION_DAYS = 7;
export const LOG_RETENTION_DAYS = 14;
export const ABANDONED_ORDER_RETENTION_DAYS = 7;

const CHAT_IMG_EMBED_REGEX = /^\[\[img:(chat\/[0-9a-f-]{36}\/[0-9]+-[0-9a-f]{12}\.(?:png|jpg|webp))\]\]/i;

export async function uploadPrivateChatImage(params: {
  threadId: string;
  buffer: Buffer;
  uploadedBy: string;
}): Promise<{ objectKey: string; mimeType: string; sha256Hash: string; storageObjectId: string }> {
  const { mimeType, ext, sha256Hash } = assertValidChatImageBuffer(params.buffer);
  const objectKey = `chat/${params.threadId}/${Date.now()}-${sha256Hash.slice(0, 12)}.${ext}`;
  // Auto-expire chat attachments after 7 days to preserve storage for courses & study PDFs
  const retentionExpiresAt = new Date(
    Date.now() + CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000
  ).toISOString();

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
  if (isR2Configured() && (await r2HeadObject(env.SUPABASE_TEMP_BUCKET, objectKey).catch(() => false))) {
    return r2CreatePresignedGetUrl(env.SUPABASE_TEMP_BUCKET, objectKey, expiresInSeconds);
  }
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
  if (isR2Configured() && (await r2HeadObject(env.SUPABASE_GENERATED_BUCKET, objectPath).catch(() => false))) {
    return r2CreatePresignedGetUrl(env.SUPABASE_GENERATED_BUCKET, objectPath, expiresInSeconds, downloadFilename);
  }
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
  storageBackend: 'CLOUDFLARE_R2' | 'SUPABASE_STORAGE';
  quotaLimitBytes: number;
  totalBytes: number;
  usagePercent: number;
  reclaimableBytes: number;
  reclaimableFiles: number;
  generatedTtlHours: number;
  chatRetentionDays: number;
  logRetentionDays: number;
  buckets: {
    masters: { files: number; bytes: number };
    generated: { files: number; bytes: number };
    temp: { files: number; bytes: number };
  };
  tempBreakdown: {
    chatImages: { files: number; bytes: number };
    thumbnails: { files: number; bytes: number };
    other: { files: number; bytes: number };
  };
  reclaimableDb: {
    expiredChatMessages: number;
    oldLogs: number;
    abandonedOrders: number;
    supersededVersions: number;
  };
}

const SUPABASE_FREE_STORAGE_QUOTA_BYTES = 1024 * 1024 * 1024; // 1 GB
const CLOUDFLARE_R2_FREE_STORAGE_QUOTA_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB

async function safeCount(
  queryFn: () => PromiseLike<{ count?: number | null }>
): Promise<number> {
  try {
    const res = await queryFn();
    return Number(res?.count || 0);
  } catch {
    return 0;
  }
}

export async function getStorageUsageStats(): Promise<StorageUsageStats> {
  const { data: rows } = await supabaseAdmin
    .from('storage_objects')
    .select('bucket_name, object_key, file_size_bytes, retention_expires_at')
    .eq('provider', 'SUPABASE_STORAGE')
    .is('deleted_at', null);

  const nowMs = Date.now();
  const chatCutoffIso = new Date(nowMs - CHAT_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const logCutoffIso = new Date(nowMs - LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const orderCutoffIso = new Date(nowMs - ABANDONED_ORDER_RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();

  const buckets = {
    masters: { files: 0, bytes: 0 },
    generated: { files: 0, bytes: 0 },
    temp: { files: 0, bytes: 0 },
  };
  const tempBreakdown = {
    chatImages: { files: 0, bytes: 0 },
    thumbnails: { files: 0, bytes: 0 },
    other: { files: 0, bytes: 0 },
  };
  let reclaimableBytes = 0;
  let reclaimableFiles = 0;

  for (const row of rows ?? []) {
    const size = Number(row.file_size_bytes || 0);
    const key = String((row as { object_key?: string | null }).object_key || '');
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
      if (key.startsWith('chat/')) {
        tempBreakdown.chatImages.files += 1;
        tempBreakdown.chatImages.bytes += size;
      } else if (key.startsWith('thumbnails/')) {
        tempBreakdown.thumbnails.files += 1;
        tempBreakdown.thumbnails.bytes += size;
      } else {
        tempBreakdown.other.files += 1;
        tempBreakdown.other.bytes += size;
      }
      // Only count temp items with an explicit expiry timestamp (never permanent course/note thumbnails)
      if (row.retention_expires_at && new Date(row.retention_expires_at).getTime() <= nowMs) {
        reclaimableBytes += size;
        reclaimableFiles += 1;
      }
    }
  }

  // Lightweight DB bloat counters (fault-tolerant if any table is uninitialized or mocked)
  const [
    expiredChatMessages,
    oldAuditLogs,
    oldEmailLogs,
    oldSecurityEvents,
    oldReadNotifs,
    oldJobs,
    abandonedOrders,
    supersededVersions,
  ] = await Promise.all([
    safeCount(() =>
      supabaseAdmin
        .from('chat_messages')
        .select('id', { count: 'exact', head: true })
        .lt('created_at', chatCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('audit_logs')
        .select('id', { count: 'exact', head: true })
        .lt('created_at', logCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('email_logs')
        .select('id', { count: 'exact', head: true })
        .lt('created_at', logCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('security_events')
        .select('id', { count: 'exact', head: true })
        .lt('created_at', logCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('is_read', true)
        .lt('created_at', logCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('background_jobs')
        .select('id', { count: 'exact', head: true })
        .in('status', ['COMPLETED', 'FAILED'])
        .lt('created_at', logCutoffIso)
    ),
    safeCount(() =>
      supabaseAdmin
        .from('payment_orders')
        .select('id', { count: 'exact', head: true })
        .in('status', ['EXPIRED', 'PENDING_PAYMENT'])
        .lt('expires_at', orderCutoffIso)
    ),
    (async () => {
      try {
        const [{ data: activeFiles }, { count: totalVersions }] = await Promise.all([
          supabaseAdmin.from('note_files').select('active_version_id'),
          supabaseAdmin.from('note_versions').select('id', { count: 'exact', head: true }),
        ]);
        const activeCount = new Set(
          (activeFiles ?? [])
            .map((r) => (r as { active_version_id?: string | null }).active_version_id)
            .filter(Boolean)
        ).size;
        return Math.max(0, Number(totalVersions || 0) - activeCount);
      } catch {
        return 0;
      }
    })(),
  ]);

  const totalBytes = buckets.masters.bytes + buckets.generated.bytes + buckets.temp.bytes;
  const r2Active = isR2Configured();
  const quotaLimitBytes = r2Active ? CLOUDFLARE_R2_FREE_STORAGE_QUOTA_BYTES : SUPABASE_FREE_STORAGE_QUOTA_BYTES;
  const usagePercent = Number(((totalBytes / quotaLimitBytes) * 100).toFixed(2));

  return {
    storageBackend: r2Active ? 'CLOUDFLARE_R2' : 'SUPABASE_STORAGE',
    quotaLimitBytes,
    totalBytes,
    usagePercent,
    reclaimableBytes,
    reclaimableFiles,
    generatedTtlHours: env.GENERATED_PDF_TTL_HOURS,
    chatRetentionDays: CHAT_RETENTION_DAYS,
    logRetentionDays: LOG_RETENTION_DAYS,
    buckets,
    tempBreakdown,
    reclaimableDb: {
      expiredChatMessages,
      oldLogs: oldAuditLogs + oldEmailLogs + oldSecurityEvents + oldReadNotifs + oldJobs,
      abandonedOrders,
      supersededVersions,
    },
  };
}

/**
 * Automatically deletes chat messages and embedded chat photos older than `retentionDays` (default 7 days),
 * and resets stale thread previews/unreads so chat storage stays minimal.
 * When `forceAllMedia` is true, also deletes all remaining chat screenshots from `temp-files`.
 */
export async function purgeExpiredChatData(options: {
  retentionDays?: number;
  forceAllMedia?: boolean;
  limit?: number;
} = {}): Promise<{ purgedChatMessages: number; purgedChatImages: number }> {
  const { retentionDays = CHAT_RETENTION_DAYS, forceAllMedia = false, limit = 500 } = options;
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();

  let purgedChatMessages = 0;
  let purgedChatImages = 0;

  try {
    const { data: oldMessages } = await supabaseAdmin
      .from('chat_messages')
      .select('id, body')
      .lt('created_at', cutoffIso)
      .limit(limit);

    const rows = oldMessages ?? [];
    if (rows.length > 0) {
      const imageKeys = new Set<string>();
      for (const row of rows) {
        const m = typeof row.body === 'string' ? row.body.match(CHAT_IMG_EMBED_REGEX) : null;
        if (m?.[1]) imageKeys.add(m[1]);
      }

      for (const key of imageKeys) {
        try {
          await deleteFromPrivateBucket(env.SUPABASE_TEMP_BUCKET, key);
          purgedChatImages += 1;
        } catch {
          // Continue cleaning remaining images
        }
      }

      const ids = rows.map((r) => r.id);
      const { error: delErr } = await supabaseAdmin.from('chat_messages').delete().in('id', ids);
      if (!delErr) {
        purgedChatMessages = ids.length;
      }
    }

    // Clear stale previews & ghost unread badges on threads with no activity in the last 7 days
    await supabaseAdmin
      .from('chat_threads')
      .update({
        last_message_preview: null,
        student_unread_count: 0,
        admin_unread_count: 0,
      })
      .lt('last_message_at', cutoffIso)
      .not('last_message_preview', 'is', null);
  } catch {
    // Non-fatal if chat tables are not initialized yet
  }

  // Also purge any orphaned chat images in storage_objects older than retention (or all if forceAllMedia)
  try {
    let imgQuery = supabaseAdmin
      .from('storage_objects')
      .select('id, bucket_name, object_key')
      .eq('provider', 'SUPABASE_STORAGE')
      .eq('bucket_name', env.SUPABASE_TEMP_BUCKET)
      .like('object_key', 'chat/%')
      .is('deleted_at', null);

    if (!forceAllMedia) {
      imgQuery = imgQuery.lt('created_at', cutoffIso);
    }

    const { data: chatImgs } = await imgQuery.limit(limit);
    for (const img of chatImgs ?? []) {
      try {
        await deleteFromPrivateBucket(img.bucket_name, img.object_key);
        purgedChatImages += 1;
      } catch {
        // Continue cleaning remaining images
      }
    }

    // If Admin forced clearing ALL chat media, strip [[img:...]] from recent messages so chat never renders broken icons
    if (forceAllMedia) {
      const { data: imgMessages } = await supabaseAdmin
        .from('chat_messages')
        .select('id, body')
        .like('body', '[[img:chat/%')
        .limit(limit);

      for (const row of imgMessages ?? []) {
        const cleanedBody = String(row.body || '')
          .replace(CHAT_IMG_EMBED_REGEX, '')
          .trim();
        await supabaseAdmin
          .from('chat_messages')
          .update({ body: cleanedBody || '[Photo cleared to save storage]' })
          .eq('id', row.id);
      }
    }
  } catch {
    // Non-fatal
  }

  return { purgedChatMessages, purgedChatImages };
}

/**
 * Prunes routine operational logs older than `retentionDays` (default 14 days) while preserving
 * all student accounts, courses, PDFs, payments, test results, and unread notifications.
 */
export async function purgeOldSystemLogs(options: { retentionDays?: number } = {}): Promise<{
  prunedLogRows: number;
}> {
  const { retentionDays = LOG_RETENTION_DAYS } = options;
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const sessionCutoffIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const safeDelete = async (
    fn: () => PromiseLike<{ data?: unknown[] | null; error?: unknown }>
  ): Promise<number> => {
    try {
      const { data, error } = await fn();
      if (error || !Array.isArray(data)) return 0;
      return data.length;
    } catch {
      return 0;
    }
  };

  const counts = await Promise.all([
    safeDelete(() =>
      supabaseAdmin.from('audit_logs').delete().lt('created_at', cutoffIso).select('id')
    ),
    safeDelete(() =>
      supabaseAdmin.from('email_logs').delete().lt('created_at', cutoffIso).select('id')
    ),
    safeDelete(() =>
      supabaseAdmin.from('security_events').delete().lt('created_at', cutoffIso).select('id')
    ),
    safeDelete(() =>
      supabaseAdmin
        .from('notifications')
        .delete()
        .eq('is_read', true)
        .lt('created_at', cutoffIso)
        .select('id')
    ),
    safeDelete(() =>
      supabaseAdmin
        .from('background_jobs')
        .delete()
        .in('status', ['COMPLETED', 'FAILED'])
        .lt('created_at', cutoffIso)
        .select('id')
    ),
    safeDelete(() =>
      supabaseAdmin
        .from('sessions')
        .delete()
        .eq('is_revoked', true)
        .lt('created_at', sessionCutoffIso)
        .select('id')
    ),
  ]);

  return { prunedLogRows: counts.reduce((sum, n) => sum + n, 0) };
}

/**
 * Deletes unpaid EXPIRED / timed-out PENDING_PAYMENT checkout orders older than 7 days.
 * Strictly NEVER deletes APPROVED, REJECTED, or REFUNDED orders.
 */
export async function purgeAbandonedOrders(options: { retentionDays?: number } = {}): Promise<number> {
  const { retentionDays = ABANDONED_ORDER_RETENTION_DAYS } = options;
  const cutoffIso = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  try {
    const { data, error } = await supabaseAdmin
      .from('payment_orders')
      .delete()
      .in('status', ['EXPIRED', 'PENDING_PAYMENT'])
      .lt('expires_at', cutoffIso)
      .select('id');
    if (error || !Array.isArray(data)) return 0;
    return data.length;
  } catch {
    return 0;
  }
}

/**
 * Deletes replaced old PDF versions from `jee-platform-private-masters` and `note_versions`
 * while strictly preserving every active published Master PDF (`note_files.active_version_id`).
 */
export async function purgeSupersededNoteVersions(options: {
  noteId?: string;
  limit?: number;
} = {}): Promise<number> {
  const { noteId, limit = 50 } = options;
  try {
    let activeQuery = supabaseAdmin.from('note_files').select('note_id, active_version_id');
    if (noteId) activeQuery = activeQuery.eq('note_id', noteId);
    const { data: activeRows } = await activeQuery;

    const activeIds = new Set(
      (activeRows ?? [])
        .map((r) => (r as { active_version_id?: string | null }).active_version_id)
        .filter((id): id is string => Boolean(id))
    );

    let versionsQuery = supabaseAdmin
      .from('note_versions')
      .select('id, note_id, storage_object_key')
      .order('created_at', { ascending: true })
      .limit(limit * 2);
    if (noteId) versionsQuery = versionsQuery.eq('note_id', noteId);
    const { data: versions } = await versionsQuery;

    const stale = (versions ?? [])
      .filter((v) => !activeIds.has(v.id))
      .slice(0, limit);

    let purged = 0;
    for (const ver of stale) {
      try {
        // Purge any cached generated watermarked files tied to this old version first
        const { data: genFiles } = await supabaseAdmin
          .from('generated_files')
          .select('id, supabase_object_path')
          .eq('note_version_id', ver.id)
          .is('purged_at', null);

        for (const gf of genFiles ?? []) {
          try {
            await deleteSupabaseGeneratedFile(gf.supabase_object_path);
          } catch {
            // Continue
          }
        }

        // Clear generated_files rows referencing this superseded version (FK is ON DELETE RESTRICT)
        await supabaseAdmin.from('generated_files').delete().eq('note_version_id', ver.id);

        const { error: delVerErr } = await supabaseAdmin
          .from('note_versions')
          .delete()
          .eq('id', ver.id);

        if (!delVerErr) {
          if (ver.storage_object_key) {
            try {
              await deletePrivateMasterObject(ver.storage_object_key);
            } catch {
              // Storage object may already have been deleted
            }
          }
          purged += 1;
        }
      } catch {
        // Skip if version is still referenced by an active generated_files row
      }
    }

    return purged;
  } catch {
    return 0;
  }
}

export interface SmartCleanupOptions {
  forceAllGenerated?: boolean;
  purgeExpiredChat?: boolean;
  forceAllChatMedia?: boolean;
  pruneLogs?: boolean;
  pruneAbandonedOrders?: boolean;
  purgeSupersededVersions?: boolean;
  limit?: number;
}

export interface SmartCleanupResult {
  purgedGeneratedFiles: number;
  purgedTempFiles: number;
  purgedChatMessages: number;
  purgedChatImages: number;
  prunedLogRows: number;
  purgedAbandonedOrders: number;
  purgedSupersededVersions: number;
}

export async function runSmartStorageCleanup(
  options: SmartCleanupOptions = {}
): Promise<SmartCleanupResult> {
  const {
    forceAllGenerated = false,
    purgeExpiredChat = true,
    forceAllChatMedia = false,
    pruneLogs = false,
    pruneAbandonedOrders = false,
    purgeSupersededVersions = false,
    limit = 100,
  } = options;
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

  let purgedChatMessages = 0;
  let purgedChatImages = 0;
  if (purgeExpiredChat || forceAllChatMedia) {
    const chatRes = await purgeExpiredChatData({ forceAllMedia: forceAllChatMedia, limit: Math.max(limit, 250) });
    purgedChatMessages = chatRes.purgedChatMessages;
    purgedChatImages = chatRes.purgedChatImages;
  }

  let prunedLogRows = 0;
  if (pruneLogs) {
    const logRes = await purgeOldSystemLogs();
    prunedLogRows = logRes.prunedLogRows;
  }

  let purgedAbandonedOrders = 0;
  if (pruneAbandonedOrders) {
    purgedAbandonedOrders = await purgeAbandonedOrders();
  }

  let purgedSupersededVersions = 0;
  if (purgeSupersededVersions) {
    purgedSupersededVersions = await purgeSupersededNoteVersions({ limit: Math.min(limit, 50) });
  }

  return {
    purgedGeneratedFiles,
    purgedTempFiles,
    purgedChatMessages,
    purgedChatImages,
    prunedLogRows,
    purgedAbandonedOrders,
    purgedSupersededVersions,
  };
}
