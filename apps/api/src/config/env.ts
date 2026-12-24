import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_URL: z
    .string()
    .min(5)
    .default(
      process.env.NODE_ENV === 'production'
        ? 'https://conceptcleared.site'
        : 'http://localhost:3000'
    ),
  ALLOWED_ORIGINS: z.string().optional(),

  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  SUPABASE_MASTERS_BUCKET: z.string().min(3).default('jee-platform-private-masters'),
  SUPABASE_GENERATED_BUCKET: z.string().min(3).default('generated-pdfs'),
  SUPABASE_TEMP_BUCKET: z.string().min(3).default('temp-files'),
  GENERATED_PDF_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(6),
  DATABASE_URL: z.string().min(10).optional(),

  // Optional S3-compatible object storage — works with Backblaze B2 (10 GB FREE, NO credit card!) OR Cloudflare R2 (10 GB FREE)
  R2_ACCOUNT_ID: z.string().min(10).optional(),
  R2_ACCESS_KEY_ID: z.string().min(10).optional(),
  R2_SECRET_ACCESS_KEY: z.string().min(16).optional(),
  R2_BUCKET_NAME: z.string().min(3).optional(),
  S3_ENDPOINT: z.string().trim().min(3).optional(),
  S3_REGION: z.string().trim().min(2).optional(),

  RESEND_API_KEY: z.string().min(5).default('re_placeholder_key'),
  EMAIL_FROM: z.string().min(5).default('ConceptCleared <no-reply@mail.conceptcleared.site>'),
  EMAIL_REPLY_TO: z.string().email().optional(),
  EMAIL_LOGO_URL: z.string().url().optional(),

  PAYMENT_SETTLEMENT_WEBHOOK_SECRET: z.string().min(32).optional(),
  BACKEND_PUBLIC_URL: z.string().url().optional(),

  PDF_PROCESSOR_URL: z.string().url().default('http://localhost:8001'),
  PDF_PROCESSOR_SECRET: z.string().min(16),

  APP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'APP_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
  DEVICE_TOKEN_SECRET: z.string().min(16),
  JOB_SECRET: z.string().min(16),

  // Optional Firebase Auth (Google Sign-In) verification — only Project ID is needed to cryptographically verify Firebase ID tokens
  FIREBASE_PROJECT_ID: z.string().min(3).optional(),
  // Optional Firebase Service Account JSON (for free FCM HTTP v1 push notifications)
  FIREBASE_SERVICE_ACCOUNT_JSON: z.string().min(20).optional(),

  // Direct Android APK update metadata (served at GET /api/v1/app-version)
  APK_LATEST_VERSION_CODE: z.coerce.number().int().positive().default(6),
  APK_LATEST_VERSION_NAME: z.string().min(1).default('1.5'),
  APK_MIN_VERSION_CODE: z.coerce.number().int().positive().default(1),
  APK_DOWNLOAD_URL: z.string().url().default('https://conceptcleared.site/downloads/ConceptCleared.apk'),
  APK_RELEASE_NOTES: z
    .string()
    .default('Custom domain speed upgrade, smoother protected PDFs & WhatsApp deep links.'),

  // Optional production crash/error alert email recipient (throttled to prevent spam)
  ERROR_ALERT_EMAIL: z.string().email().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid backend environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Backend startup aborted due to invalid environment variables.');
}

export const env = parsed.data;
