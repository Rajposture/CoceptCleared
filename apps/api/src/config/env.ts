import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_URL: z.string().min(5).default('http://localhost:3000'),
  ALLOWED_ORIGINS: z.string().optional(),

  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  SUPABASE_MASTERS_BUCKET: z.string().min(3).default('jee-platform-private-masters'),
  SUPABASE_GENERATED_BUCKET: z.string().min(3).default('generated-pdfs'),
  SUPABASE_TEMP_BUCKET: z.string().min(3).default('temp-files'),
  GENERATED_PDF_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(6),
  DATABASE_URL: z.string().min(10).optional(),

  RESEND_API_KEY: z.string().min(5).default('re_placeholder_key'),
  EMAIL_FROM: z.string().min(5).default('ConceptCleared <noreply@example.com>'),

  PAYMENT_SETTLEMENT_WEBHOOK_SECRET: z.string().min(32).optional(),

  // Optional Cashfree UPI Payment Gateway — enables 1-tap UPI auto-redirect & bank-verified unlock
  CASHFREE_APP_ID: z.string().min(6).optional(),
  CASHFREE_SECRET_KEY: z.string().min(10).optional(),
  CASHFREE_ENV: z.enum(['sandbox', 'production']).default('production'),
  BACKEND_PUBLIC_URL: z.string().url().optional(),

  PDF_PROCESSOR_URL: z.string().url().default('http://localhost:8001'),
  PDF_PROCESSOR_SECRET: z.string().min(16),

  APP_ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'APP_ENCRYPTION_KEY must be a 64-char hex string (32 bytes)'),
  DEVICE_TOKEN_SECRET: z.string().min(16),
  JOB_SECRET: z.string().min(16),

  // Optional Firebase Auth (Google Sign-In) verification — only Project ID is needed to cryptographically verify Firebase ID tokens
  FIREBASE_PROJECT_ID: z.string().min(3).optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid backend environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Backend startup aborted due to invalid environment variables.');
}

export const env = parsed.data;
