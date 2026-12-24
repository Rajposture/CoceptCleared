import crypto from 'node:crypto';
import { env } from '../config/env';

export interface R2Config {
  endpointHost: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const DEFAULT_S3_REGION = 'auto';
const R2_SERVICE = 's3';

export function getR2Config(): R2Config | null {
  const accessKeyId = (env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucketName = (env.R2_BUCKET_NAME || '').trim();
  if (!accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }

  // Option A: Generic S3-compatible endpoint (e.g. Backblaze B2 — 10 GB FREE, no credit card!)
  const rawEndpoint = (env.S3_ENDPOINT || '').trim().replace(/^["']|["']$/g, '').trim();
  if (rawEndpoint) {
    try {
      const normalized = /^https?:\/\//i.test(rawEndpoint) ? rawEndpoint : `https://${rawEndpoint}`;
      const parsed = new URL(normalized);
      const regionMatch = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(parsed.hostname);
      const region = (env.S3_REGION || '').trim() || regionMatch?.[1] || DEFAULT_S3_REGION;
      return {
        endpointHost: parsed.host,
        region,
        accessKeyId,
        secretAccessKey,
        bucketName,
      };
    } catch {
      return null;
    }
  }

  // Option B: Cloudflare R2 via Account ID
  const accountId = (env.R2_ACCOUNT_ID || '').trim();
  if (!accountId) {
    return null;
  }
  return {
    endpointHost: `${accountId}.r2.cloudflarestorage.com`,
    region: (env.S3_REGION || '').trim() || DEFAULT_S3_REGION,
    accessKeyId,
    secretAccessKey,
    bucketName,
  };
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeObjectPath(bucketName: string, key: string): string {
  const cleanKey = key.replace(/^\/+/, '');
  const segments = cleanKey.split('/').map((seg) => encodeRfc3986(seg));
  return `/${encodeRfc3986(bucketName)}/${segments.join('/')}`;
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256HexBuffer(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

function deriveSigningKey(secretAccessKey: string, dateStamp: string, region: string): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, R2_SERVICE);
  return hmacSha256(kService, 'aws4_request');
}

export function buildR2ObjectKey(logicalBucket: string, objectKey: string): string {
  const cleanBucket = logicalBucket.replace(/^\/+|\/+$/g, '');
  const cleanKey = objectKey.replace(/^\/+/, '');
  return `${cleanBucket}/${cleanKey}`;
}

async function signedR2Request(params: {
  config: R2Config;
  method: 'PUT' | 'GET' | 'HEAD' | 'DELETE';
  key: string;
  body?: Buffer;
  contentType?: string;
}): Promise<Response> {
  const { config, method, key, body, contentType } = params;
  const host = config.endpointHost;
  const canonicalUri = encodeObjectPath(config.bucketName, key);
  const payloadHash = body ? sha256HexBuffer(body) : EMPTY_SHA256;
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${config.region}/${R2_SERVICE}/aws4_request`;

  const canonicalHeaders =
    `host:${host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexBuffer(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp, config.region);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const headers: Record<string, string> = {
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    Authorization: authorization,
  };
  if (contentType) {
    headers['Content-Type'] = contentType;
  }

  return fetch(`https://${host}${canonicalUri}`, {
    method,
    headers,
    ...(body ? { body: new Uint8Array(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  });
}

export async function r2PutObject(
  logicalBucket: string,
  objectKey: string,
  buffer: Buffer,
  contentType: string
): Promise<void> {
  const config = getR2Config();
  if (!config) throw new Error('Cloudflare R2 is not configured');

  const resp = await signedR2Request({
    config,
    method: 'PUT',
    key: buildR2ObjectKey(logicalBucket, objectKey),
    body: buffer,
    contentType,
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Cloudflare R2 upload failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
}

export async function r2GetObject(logicalBucket: string, objectKey: string): Promise<Buffer | null> {
  const config = getR2Config();
  if (!config) return null;

  const resp = await signedR2Request({
    config,
    method: 'GET',
    key: buildR2ObjectKey(logicalBucket, objectKey),
  });

  if (resp.status === 404) return null;
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Cloudflare R2 download failed (${resp.status}): ${errText.slice(0, 200)}`);
  }

  const arr = await resp.arrayBuffer();
  return Buffer.from(arr);
}

export async function r2HeadObject(logicalBucket: string, objectKey: string): Promise<boolean> {
  const config = getR2Config();
  if (!config) return false;

  const resp = await signedR2Request({
    config,
    method: 'HEAD',
    key: buildR2ObjectKey(logicalBucket, objectKey),
  });
  return resp.ok;
}

export async function r2DeleteObject(logicalBucket: string, objectKey: string): Promise<void> {
  const config = getR2Config();
  if (!config) return;

  const resp = await signedR2Request({
    config,
    method: 'DELETE',
    key: buildR2ObjectKey(logicalBucket, objectKey),
  });

  if (!resp.ok && resp.status !== 404) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Cloudflare R2 delete failed (${resp.status}): ${errText.slice(0, 200)}`);
  }
}

export function r2CreatePresignedGetUrl(
  logicalBucket: string,
  objectKey: string,
  expiresInSeconds = 120,
  downloadFilename?: string,
  configOverride?: R2Config
): string {
  const config = configOverride ?? getR2Config();
  if (!config) throw new Error('Cloudflare R2 is not configured');

  const safeExpires = Math.max(10, Math.min(604_800, Math.floor(expiresInSeconds)));
  const host = config.endpointHost;
  const canonicalUri = encodeObjectPath(config.bucketName, buildR2ObjectKey(logicalBucket, objectKey));
  const { amzDate, dateStamp } = formatAmzDate(new Date());
  const credentialScope = `${dateStamp}/${config.region}/${R2_SERVICE}/aws4_request`;

  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${config.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(safeExpires)],
    ['X-Amz-SignedHeaders', 'host'],
  ];

  if (downloadFilename) {
    const cleanFilename = downloadFilename.replace(/["\\\r\n]/g, '_').slice(0, 120);
    queryEntries.push(['response-content-disposition', `attachment; filename="${cleanFilename}"`]);
  }

  queryEntries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

  const canonicalQueryString = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256HexBuffer(canonicalRequest),
  ].join('\n');

  const signingKey = deriveSigningKey(config.secretAccessKey, dateStamp, config.region);
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign, 'utf8').digest('hex');

  return `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}
