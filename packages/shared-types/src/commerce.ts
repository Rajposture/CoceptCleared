export type ProductType = 'NOTE' | 'COURSE' | 'TEST_SERIES' | 'BUNDLE';

export type PaymentOrderStatus =
  | 'PENDING_PAYMENT'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'REFUNDED';

export type EntitlementStatus = 'ACTIVE' | 'EXPIRED' | 'REVOKED';

export interface Product {
  id: string;
  productType: ProductType;
  referenceId: string;
  programmeId: string | null;
  batchId: string | null;
  title: string;
  description: string | null;
  priceInr: number;
  mrpInr: number;
  isActive: boolean;
  createdAt: string;
}

export interface PaymentOrder {
  id: string;
  orderNumber: string;
  userId: string;
  productId: string;
  couponId: string | null;
  baseAmountInr: number;
  discountAmountInr: number;
  finalAmountInr: number;
  merchantUpiId: string;
  merchantName: string;
  upiUri: string;
  utrNumber: string | null;
  payerVpa: string | null;
  status: PaymentOrderStatus;
  rejectionReason: string | null;
  submittedAt: string | null;
  verifiedAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface Purchase {
  id: string;
  purchaseCode: string;
  userId: string;
  productId: string;
  paymentOrderId: string;
  amountPaidInr: number;
  purchasedAt: string;
}

export interface Entitlement {
  id: string;
  userId: string;
  purchaseId: string;
  productId: string;
  productType: ProductType;
  referenceId: string;
  status: EntitlementStatus;
  startsAt: string;
  expiresAt: string;
  revokedReason: string | null;
}

export interface Coupon {
  id: string;
  code: string;
  discountType: 'FLAT' | 'PERCENT';
  discountValue: number;
  maxDiscountInr: number | null;
  minOrderInr: number;
  usageLimit: number | null;
  usedCount: number;
  validUntil: string | null;
  isActive: boolean;
}
