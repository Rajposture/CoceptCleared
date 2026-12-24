import crypto from 'node:crypto';
import { env } from '../config/env';
import { supabaseAdmin } from '../config/supabase';
import { logger } from '../middleware/requestLogger';

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
}

interface ParsedServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

const PUSH_KEY_PREFIX = 'push_token:';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

let cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

function parseServiceAccount(): ParsedServiceAccount | null {
  const raw = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try {
    const jsonStr = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(jsonStr) as Partial<ParsedServiceAccount>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
    };
  } catch {
    logger.warn('FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON; push notifications disabled');
    return null;
  }
}

export function isPushConfigured(): boolean {
  return parseServiceAccount() !== null;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

async function getGoogleAccessToken(sa: ParsedServiceAccount): Promise<string | null> {
  if (cachedAccessToken && cachedAccessToken.expiresAtMs > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: FCM_SCOPE,
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(sa.private_key));
  const assertion = `${signingInput}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(8000),
  });

  if (!resp.ok) {
    logger.warn({ status: resp.status }, 'Failed to mint FCM OAuth access token');
    return null;
  }

  const data = (await resp.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  cachedAccessToken = {
    token: data.access_token,
    expiresAtMs: Date.now() + (data.expires_in ?? 3500) * 1000,
  };
  return data.access_token;
}

export async function saveUserPushToken(userId: string, token: string, platform: string = 'web'): Promise<void> {
  const key = `${PUSH_KEY_PREFIX}${userId}`;
  await supabaseAdmin.from('platform_settings').upsert(
    {
      key,
      value: {
        token,
        platform,
        updatedAt: new Date().toISOString(),
      },
      description: 'FCM push notification token',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );
}

export async function deleteUserPushToken(userId: string): Promise<void> {
  await supabaseAdmin.from('platform_settings').delete().eq('key', `${PUSH_KEY_PREFIX}${userId}`);
}

async function sendRawFcmMessage(
  sa: ParsedServiceAccount,
  accessToken: string,
  fcmToken: string,
  payload: PushPayload
): Promise<'SENT' | 'INVALID_TOKEN' | 'FAILED'> {
  const clickUrl = payload.url && payload.url.startsWith('/') ? `https://conceptcleared.site${payload.url}` : payload.url || 'https://conceptcleared.site/';

  const resp = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: {
        token: fcmToken,
        notification: {
          title: payload.title.slice(0, 120),
          body: payload.body.slice(0, 240),
        },
        data: {
          url: clickUrl,
        },
        webpush: {
          fcm_options: {
            link: clickUrl,
          },
          notification: {
            icon: 'https://conceptcleared.site/icon-192.png',
            badge: 'https://conceptcleared.site/icon-192.png',
          },
        },
      },
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (resp.ok) return 'SENT';
  const errText = await resp.text().catch(() => '');
  if (resp.status === 404 || /UNREGISTERED|INVALID_ARGUMENT/i.test(errText)) {
    return 'INVALID_TOKEN';
  }
  return 'FAILED';
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<boolean> {
  const sa = parseServiceAccount();
  if (!sa) return false;

  try {
    const { data } = await supabaseAdmin
      .from('platform_settings')
      .select('value')
      .eq('key', `${PUSH_KEY_PREFIX}${userId}`)
      .maybeSingle();

    const token = (data?.value as { token?: string } | null)?.token;
    if (!token) return false;

    const accessToken = await getGoogleAccessToken(sa);
    if (!accessToken) return false;

    const result = await sendRawFcmMessage(sa, accessToken, token, payload);
    if (result === 'INVALID_TOKEN') {
      await deleteUserPushToken(userId).catch(() => {});
      return false;
    }
    return result === 'SENT';
  } catch (err) {
    logger.warn({ err, userId }, 'Push delivery failed silently');
    return false;
  }
}

export async function broadcastPushToAll(payload: PushPayload): Promise<{ attempted: number; sent: number; cleaned: number }> {
  const sa = parseServiceAccount();
  if (!sa) return { attempted: 0, sent: 0, cleaned: 0 };

  try {
    const accessToken = await getGoogleAccessToken(sa);
    if (!accessToken) return { attempted: 0, sent: 0, cleaned: 0 };

    const { data: rows } = await supabaseAdmin
      .from('platform_settings')
      .select('key, value')
      .like('key', `${PUSH_KEY_PREFIX}%`)
      .limit(500);

    const targets = (rows ?? [])
      .map((r) => ({
        key: String(r.key),
        token: String((r.value as { token?: string } | null)?.token || ''),
      }))
      .filter((t) => t.token.length > 20);

    let sent = 0;
    let cleaned = 0;
    // Process in small batches of 15 to avoid overwhelming free-tier connections
    for (let i = 0; i < targets.length; i += 15) {
      const batch = targets.slice(i, i + 15);
      await Promise.all(
        batch.map(async (t) => {
          const res = await sendRawFcmMessage(sa, accessToken, t.token, payload);
          if (res === 'SENT') sent += 1;
          else if (res === 'INVALID_TOKEN') {
            cleaned += 1;
            await supabaseAdmin.from('platform_settings').delete().eq('key', t.key);
          }
        })
      );
    }

    return { attempted: targets.length, sent, cleaned };
  } catch (err) {
    logger.warn({ err }, 'Push broadcast failed silently');
    return { attempted: 0, sent: 0, cleaned: 0 };
  }
}
