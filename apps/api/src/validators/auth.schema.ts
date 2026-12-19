import { z } from 'zod';

export const registerSchema = z.object({
  email: z.string().email('Valid email address is required'),
  password: z.string().min(8, 'Password must be at least 8 characters').max(72),
  fullName: z.string().min(2, 'Full name is required').max(120),
  phone: z.string().min(10).max(15).optional(),
  targetExam: z.enum(['JEE_MAIN', 'JEE_ADVANCED', 'JEE_MAIN_AND_ADVANCED']).default('JEE_MAIN_AND_ADVANCED'),
  targetYear: z.coerce.number().int().min(2025).max(2035).optional(),
  batchId: z.string().uuid().optional(),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email(),
});

export const resetPasswordSchema = z.object({
  accessToken: z.string().min(10),
  newPassword: z.string().min(8).max(72),
});

export const registerDeviceSchema = z.object({
  deviceLabel: z.string().min(2).max(100).default('Primary Browser'),
});

export const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().min(10).max(15).nullable().optional(),
  targetExam: z.enum(['JEE_MAIN', 'JEE_ADVANCED', 'JEE_MAIN_AND_ADVANCED']).optional(),
  targetYear: z.coerce.number().int().min(2025).max(2035).nullable().optional(),
  avatarUrl: z.string().max(500000).nullable().optional(),
});
