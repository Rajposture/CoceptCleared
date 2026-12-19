import { z } from 'zod';

export const createPaymentOrderSchema = z.object({
  productId: z.string().uuid(),
  couponCode: z.string().trim().toUpperCase().max(40).optional(),
});

export const submitUtrSchema = z.object({
  utrNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{8,30}$/, 'UTR / UPI Reference number must be 8 to 30 alphanumeric characters'),
  payerVpa: z.string().trim().max(100).optional(),
});

export const adminVerifyPaymentSchema = z.object({
  verifiedAmountInr: z.coerce.number().nonnegative(),
  notes: z.string().max(1000).optional(),
});

export const adminRejectPaymentSchema = z.object({
  rejectionReason: z.string().min(5, 'Please provide a clear rejection reason').max(500),
});

export const createCouponSchema = z.object({
  code: z.string().trim().toUpperCase().min(3).max(30),
  discountType: z.enum(['FLAT', 'PERCENT']),
  discountValue: z.coerce.number().positive(),
  maxDiscountInr: z.coerce.number().positive().nullable().optional(),
  minOrderInr: z.coerce.number().min(0).default(0),
  usageLimit: z.coerce.number().int().positive().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  isActive: z.boolean().default(true),
});

export const createRefundSchema = z.object({
  purchaseId: z.string().uuid(),
  refundAmountInr: z.coerce.number().positive(),
  upiRefundUtr: z.string().max(40).optional(),
  reason: z.string().min(5).max(500),
  revokeEntitlement: z.boolean().default(true),
});
