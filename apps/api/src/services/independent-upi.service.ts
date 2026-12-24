import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { env } from '../config/env';
import { Errors } from '../utils/errors';

const UPI_ID_REGEX = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$/;
const BRIDGE_SETTING_KEY = 'upi_autoverify_bridge';
const UPI_CONFIG_SETTING_KEY = 'upi_config';

export interface MerchantUpiConfig {
  upiId: string;
  merchantName: string;
  configured: boolean;
}

export interface IndependentBridgeConfig {
  secret: string;
  source: 'ENV' | 'DATABASE';
  webhookUrl: string;
  pingUrl: string;
  lastHeartbeatAt: string | null;
  lastHeartbeatSource: string | null;
  bridgeConnected: boolean;
}

export function isValidUpiId(upiId: string): boolean {
  return UPI_ID_REGEX.test(upiId.trim());
}

/**
 * Loads the Admin's own Merchant UPI ID from `platform_settings` (`upi_config`).
 * Fails cleanly if not yet configured by the Admin (never falls back to fake placeholder VPAs).
 */
export async function getMerchantUpiConfig(): Promise<MerchantUpiConfig> {
  const { data } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', UPI_CONFIG_SETTING_KEY)
    .maybeSingle();

  const val = (data?.value ?? {}) as { upiId?: string; merchantName?: string };
  const rawUpi = typeof val.upiId === 'string' ? val.upiId.trim() : '';
  const merchantName =
    typeof val.merchantName === 'string' && val.merchantName.trim().length >= 2
      ? val.merchantName.trim()
      : 'ConceptCleared Education';

  const isPlaceholder =
    !rawUpi ||
    rawUpi.toLowerCase() === 'conceptcleared@upi' ||
    rawUpi.toLowerCase() === 'cashfree@upi' ||
    rawUpi.toLowerCase() === 'cashfree-seamless@upi' ||
    rawUpi.toLowerCase() === 'example@upi';

  const configured = !isPlaceholder && isValidUpiId(rawUpi);
  return {
    upiId: configured ? rawUpi : '',
    merchantName,
    configured,
  };
}

/**
 * Returns the private 256-bit secret that authenticates your own Bank Alert Bridge
 * (Gmail Apps Script or Android Notification Forwarder).
 *
 * Uses `PAYMENT_SETTLEMENT_WEBHOOK_SECRET` if configured in Render env, OR automatically
 * generates and persists a cryptographically random 64-char hex secret inside `platform_settings`
 * so the independent service works with ZERO extra Render environment variables.
 */
export async function getOrCreateIndependentBridgeConfig(options?: {
  includeHeartbeat?: boolean;
}): Promise<IndependentBridgeConfig> {
  const backendBase = (
    env.BACKEND_PUBLIC_URL ||
    (env.NODE_ENV === 'production' ? 'https://api.conceptcleared.site' : 'http://localhost:4000')
  ).replace(/\/+$/, '');
  const webhookUrl = `${backendBase}/api/v1/payments/independent/bank-alert`;
  const pingUrl = `${backendBase}/api/v1/payments/independent/ping`;

  if (
    !options?.includeHeartbeat &&
    env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET &&
    env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET.length >= 32
  ) {
    return {
      secret: env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET,
      source: 'ENV',
      webhookUrl,
      pingUrl,
      lastHeartbeatAt: null,
      lastHeartbeatSource: null,
      bridgeConnected: false,
    };
  }

  let existingVal: {
    secret?: string;
    lastHeartbeatAt?: string | null;
    lastHeartbeatSource?: string | null;
  } = {};

  try {
    const { data: existing } = await supabaseAdmin
      .from('platform_settings')
      .select('value')
      .eq('key', BRIDGE_SETTING_KEY)
      .maybeSingle();
    existingVal = ((existing?.value ?? {}) as typeof existingVal) || {};
  } catch {
    if (!env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET) {
      throw Errors.serviceUnavailable('Unable to load bridge configuration right now.');
    }
  }
  const lastHeartbeatAt = typeof existingVal.lastHeartbeatAt === 'string' ? existingVal.lastHeartbeatAt : null;
  const lastHeartbeatSource =
    typeof existingVal.lastHeartbeatSource === 'string' ? existingVal.lastHeartbeatSource : null;
  // Consider bridge live if it checked in within the last 24 hours
  const bridgeConnected = Boolean(
    lastHeartbeatAt && Date.now() - new Date(lastHeartbeatAt).getTime() < 24 * 60 * 60 * 1000
  );

  if (env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET && env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET.length >= 32) {
    return {
      secret: env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET,
      source: 'ENV',
      webhookUrl,
      pingUrl,
      lastHeartbeatAt,
      lastHeartbeatSource,
      bridgeConnected,
    };
  }

  if (typeof existingVal.secret === 'string' && existingVal.secret.length >= 32) {
    return {
      secret: existingVal.secret,
      source: 'DATABASE',
      webhookUrl,
      pingUrl,
      lastHeartbeatAt,
      lastHeartbeatSource,
      bridgeConnected,
    };
  }

  const generatedSecret = crypto.randomBytes(32).toString('hex');
  await supabaseAdmin.from('platform_settings').upsert(
    {
      key: BRIDGE_SETTING_KEY,
      value: {
        secret: generatedSecret,
        createdAt: new Date().toISOString(),
        lastHeartbeatAt: null,
        lastHeartbeatSource: null,
      },
      description: 'Private secret for ConceptCleared Independent UPI Bank-Alert Auto-Verification Bridge',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );

  return {
    secret: generatedSecret,
    source: 'DATABASE',
    webhookUrl,
    pingUrl,
    lastHeartbeatAt: null,
    lastHeartbeatSource: null,
    bridgeConnected: false,
  };
}

export async function recordIndependentBridgeHeartbeat(source: string): Promise<string> {
  const nowIso = new Date().toISOString();
  try {
    const { data: existing } = await supabaseAdmin
      .from('platform_settings')
      .select('value')
      .eq('key', BRIDGE_SETTING_KEY)
      .maybeSingle();

    const prev = (existing?.value ?? {}) as Record<string, unknown>;
    await supabaseAdmin.from('platform_settings').upsert(
      {
        key: BRIDGE_SETTING_KEY,
        value: {
          ...prev,
          lastHeartbeatAt: nowIso,
          lastHeartbeatSource: source.slice(0, 60),
        },
        description: 'Private secret for ConceptCleared Independent UPI Bank-Alert Auto-Verification Bridge',
        updated_at: nowIso,
      },
      { onConflict: 'key' }
    );
  } catch {
    // Heartbeat persistence must never block payment unlocking
  }
  return nowIso;
}

export async function rotateIndependentBridgeSecret(adminId: string): Promise<IndependentBridgeConfig> {
  if (env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET) {
    throw Errors.badRequest(
      'Bridge secret is locked by PAYMENT_SETTLEMENT_WEBHOOK_SECRET in Render environment variables. Update it in Render to rotate.'
    );
  }
  const backendBase = (
    env.BACKEND_PUBLIC_URL ||
    (env.NODE_ENV === 'production' ? 'https://api.conceptcleared.site' : 'http://localhost:4000')
  ).replace(/\/+$/, '');
  const newSecret = crypto.randomBytes(32).toString('hex');
  await supabaseAdmin.from('platform_settings').upsert(
    {
      key: BRIDGE_SETTING_KEY,
      value: {
        secret: newSecret,
        rotatedAt: new Date().toISOString(),
        lastHeartbeatAt: null,
        lastHeartbeatSource: null,
      },
      description: 'Private secret for ConceptCleared Independent UPI Bank-Alert Auto-Verification Bridge',
      updated_by: adminId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'key' }
  );
  return {
    secret: newSecret,
    source: 'DATABASE',
    webhookUrl: `${backendBase}/api/v1/payments/independent/bank-alert`,
    pingUrl: `${backendBase}/api/v1/payments/independent/ping`,
    lastHeartbeatAt: null,
    lastHeartbeatSource: null,
    bridgeConnected: false,
  };
}

export function timingSafeSecretMatch(received: string, expected: string): boolean {
  if (!received || !expected) return false;
  const a = Buffer.from(received.trim(), 'utf8');
  const b = Buffer.from(expected.trim(), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Formats an extracted bank reference / synthetic settlement reference so it always satisfies
 * the database `activate_upi_payment` RPC constraint (`^[A-Z0-9]{12,30}$`, >= 8 digits).
 */
export function normalizeIndependentPaymentRef(
  rawRef: string | null | undefined,
  orderNumber: string
): string {
  const cleaned = (rawRef || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const digits = cleaned.replace(/\D/g, '');
  if (cleaned.length >= 12 && cleaned.length <= 30 && digits.length >= 8) {
    return cleaned;
  }
  // Deterministic per orderNumber so duplicate/concurrent bridge retries remain 100% idempotent
  const orderDigits = orderNumber.replace(/\D/g, '');
  const hashDigits = crypto
    .createHash('sha256')
    .update(orderNumber)
    .digest('hex')
    .replace(/[a-f]/g, (c) => String(parseInt(c, 16) % 10));
  const numericTail = `${digits}${orderDigits}${hashDigits}`.slice(0, 18);
  const candidate = `IND${numericTail}`.slice(0, 26);
  return candidate.length >= 12 ? candidate : candidate.padEnd(12, '0');
}
