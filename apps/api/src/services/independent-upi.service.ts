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
export async function getOrCreateIndependentBridgeConfig(): Promise<IndependentBridgeConfig> {
  const backendBase = (env.BACKEND_PUBLIC_URL || 'https://conceptcleared-api.onrender.com').replace(/\/+$/, '');
  const webhookUrl = `${backendBase}/api/v1/payments/independent/bank-alert`;

  if (env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET && env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET.length >= 32) {
    return {
      secret: env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET,
      source: 'ENV',
      webhookUrl,
    };
  }

  const { data: existing } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', BRIDGE_SETTING_KEY)
    .maybeSingle();

  const existingSecret = (existing?.value as { secret?: string } | null)?.secret;
  if (typeof existingSecret === 'string' && existingSecret.length >= 32) {
    return {
      secret: existingSecret,
      source: 'DATABASE',
      webhookUrl,
    };
  }

  const generatedSecret = crypto.randomBytes(32).toString('hex');
  await supabaseAdmin.from('platform_settings').upsert(
    {
      key: BRIDGE_SETTING_KEY,
      value: {
        secret: generatedSecret,
        createdAt: new Date().toISOString(),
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
  };
}

export async function rotateIndependentBridgeSecret(adminId: string): Promise<IndependentBridgeConfig> {
  if (env.PAYMENT_SETTLEMENT_WEBHOOK_SECRET) {
    throw Errors.badRequest(
      'Bridge secret is locked by PAYMENT_SETTLEMENT_WEBHOOK_SECRET in Render environment variables. Update it in Render to rotate.'
    );
  }
  const backendBase = (env.BACKEND_PUBLIC_URL || 'https://conceptcleared-api.onrender.com').replace(/\/+$/, '');
  const newSecret = crypto.randomBytes(32).toString('hex');
  await supabaseAdmin.from('platform_settings').upsert(
    {
      key: BRIDGE_SETTING_KEY,
      value: {
        secret: newSecret,
        rotatedAt: new Date().toISOString(),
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
