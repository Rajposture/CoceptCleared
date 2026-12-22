import { z } from 'zod';
import { validateUpiUtr } from '../utils/sanitize';

export const createPaymentOrderSchema = z.object({
  productId: z.string().uuid(),
  couponCode: z.string().trim().toUpperCase().max(40).optional(),
});

export const submitUtrSchema = z.object({
  utrNumber: z
    .string()
    .trim()
    .superRefine((val, ctx) => {
      const check = validateUpiUtr(val);
      if (!check.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: check.reason || 'Invalid UPI UTR / Reference number',
        });
      }
    }),
  payerVpa: z
    .string()
    .trim()
    .max(100)
    .regex(/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/, 'Invalid UPI ID format (e.g., name@okaxis)')
    .optional()
    .or(z.literal('')),
});

export const customSettlementWebhookSchema = z.object({
  eventId: z.string().uuid(),
  event: z.literal('payment.settled'),
  data: z.object({
    orderNumber: z.string().regex(/^ORD-\d{8}-[A-F0-9]{6}$/),
    transactionId: z.string().regex(/^[A-Za-z0-9_-]{12,30}$/),
    amountPaise: z.number().int().positive(),
    currency: z.literal('INR'),
    status: z.literal('SUCCESS'),
  }),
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
