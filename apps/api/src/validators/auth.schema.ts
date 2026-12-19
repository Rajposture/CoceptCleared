import { z } from 'zod';

const COMMON_WEAK_PASSWORDS = new Set([
  'password123',
  'password123!',
  'qwerty12345',
  'qwerty1234!',
  '1234567890',
  'admin12345!',
  'conceptcleared',
  'welcome123!',
]);

const strongPasswordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(72, 'Password must be at most 72 characters')
  .refine((val) => /[A-Z]/.test(val), 'Password must include at least one uppercase letter')
  .refine((val) => /[a-z]/.test(val), 'Password must include at least one lowercase letter')
  .refine((val) => /[0-9]/.test(val), 'Password must include at least one number')
  .refine((val) => /[^A-Za-z0-9]/.test(val), 'Password must include at least one special character')
  .refine(
    (val) => !COMMON_WEAK_PASSWORDS.has(val.trim().toLowerCase()),
    'This password is too common. Choose a stronger unique password.'
  );

const normalizedEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Valid email address is required')
  .max(254);

const safeFullNameSchema = z
  .string()
  .trim()
  .min(2, 'Full name is required')
  .max(120)
  .refine((val) => !/[<>]/.test(val), 'Full name contains disallowed characters');

const targetExamSchema = z.enum([
  'MHT_CET_PCM',
  'MHT_CET_PCB',
  'MHT_CET_PCMB',
  'JEE_MAIN',
  'JEE_ADVANCED',
  'JEE_MAIN_AND_ADVANCED',
]);

export const registerSchema = z.object({
  email: normalizedEmailSchema,
  password: strongPasswordSchema,
  fullName: safeFullNameSchema,
  phone: z.string().trim().min(10).max(15).optional(),
  targetExam: targetExamSchema.default('MHT_CET_PCM'),
  targetYear: z.coerce.number().int().min(2025).max(2035).optional(),
  batchId: z.string().uuid().optional(),
});

export const loginSchema = z.object({
  email: normalizedEmailSchema,
  password: z.string().min(1, 'Password is required').max(72),
});

export const forgotPasswordSchema = z.object({
  email: normalizedEmailSchema,
});

export const resetPasswordSchema = z.object({
  accessToken: z.string().min(10),
  newPassword: strongPasswordSchema,
});

export const registerDeviceSchema = z.object({
  deviceLabel: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .refine((val) => !/[<>]/.test(val), 'Device label contains disallowed characters')
    .default('Primary Browser'),
});

export const updateProfileSchema = z.object({
  fullName: safeFullNameSchema.optional(),
  phone: z.string().trim().min(10).max(15).nullable().optional(),
  targetExam: targetExamSchema.optional(),
  targetYear: z.coerce.number().int().min(2025).max(2035).nullable().optional(),
  avatarUrl: z.string().max(500000).nullable().optional(),
});
