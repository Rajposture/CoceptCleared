import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { env } from '../config/env';
import { Errors } from '../utils/errors';
import { buildUpiPaymentUri } from '../utils/upi';
import { recordAuditLog, recordSecurityEvent } from '../utils/audit';
import { escapeHtml, validateUpiUtr } from '../utils/sanitize';
import { createInAppNotification } from './notification.service';
import { sendTransactionalEmail } from './email.service';
import { deleteSupabaseGeneratedFile } from './storage.service';
import {
  createCashfreePaymentLink,
  fetchCashfreeLinkStatus,
  getActivePaymentGatewayMode,
  isCashfreeConfigured,
  normalizeGatewayPaymentRef,
  verifyCashfreeWebhookSignature,
  type PaymentGatewayMode,
} from './cashfree.service';

const UPI_VPA_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;

export function isCashfreeOrderRow(order: { upi_uri?: string | null }): boolean {
  return typeof order.upi_uri === 'string' && order.upi_uri.startsWith('https://');
}

export async function getMerchantUpiConfig(): Promise<{ upiId: string; merchantName: string }> {
  const { data, error } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', 'merchant_upi')
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to load merchant UPI settings: ${error.message}`);
  }

  const val = (data?.value as { upiId?: string; merchantName?: string } | undefined) ?? {};
  const upiId = typeof val.upiId === 'string' ? val.upiId.trim() : '';
  const merchantName =
    typeof val.merchantName === 'string' && val.merchantName.trim()
      ? val.merchantName.trim()
      : 'ConceptCleared Education';

  if (!UPI_VPA_RE.test(upiId)) {
    throw Errors.serviceUnavailable(
      'Merchant UPI ID is not configured yet. Please save a valid UPI ID in Admin → Payments.'
    );
  }

  return { upiId, merchantName };
}

async function sendBestEffortUnlockEmail(params: {
  userId: string;
  orderNumber: string;
  amountInr: number;
  reference: string;
}) {
  try {
    const { data: student } = await supabaseAdmin
      .from('profiles')
      .select('id, email, full_name')
      .eq('id', params.userId)
      .maybeSingle();

    if (student?.email) {
      await sendTransactionalEmail({
        userId: student.id,
        to: student.email,
        templateName: 'PAYMENT_APPROVED',
        subject: `Access Unlocked — Order ${params.orderNumber}`,
        html: `<p>Hi ${escapeHtml(student.full_name || 'Student')},</p><p>Your UPI payment for order <strong>${escapeHtml(params.orderNumber)}</strong> (INR ${params.amountInr}, Ref: <code>${escapeHtml(params.reference)}</code>) is confirmed and your study material is now unlocked.</p>`,
      });
    }
  } catch {
    // Email failures must never block or roll back instant access
  }
}

export async function createManualUpiOrder(params: {
  userId: string;
  productId: string;
  couponCode?: string;
}) {
  const { data: product, error: prodErr } = await supabaseAdmin
    .from('products')
    .select('*')
    .eq('id', params.productId)
    .eq('is_active', true)
    .single();

  if (prodErr || !product) {
    throw Errors.notFound('Selected product is unavailable');
  }

  const baseAmount = Number(product.price_inr);
  if (!Number.isFinite(baseAmount) || baseAmount <= 0) {
    throw Errors.badRequest('This item is free or does not have a valid checkout price.');
  }

  // Prevent accidental double-charging if the student already holds an active entitlement
  const nowIso = new Date().toISOString();
  if (product.reference_id) {
    const { data: existingEnt } = await supabaseAdmin
      .from('entitlements')
      .select('id')
      .eq('user_id', params.userId)
      .eq('product_type', product.product_type)
      .eq('reference_id', product.reference_id)
      .eq('status', 'ACTIVE')
      .gt('expires_at', nowIso)
      .limit(1)
      .maybeSingle();

    if (existingEnt) {
      throw Errors.conflict('You already have active access to this item. Open it directly from your library.');
    }
  }

  let couponId: string | null = null;
  let discountAmount = 0;

  if (params.couponCode) {
    const { data: coupon } = await supabaseAdmin
      .from('coupons')
      .select('*')
      .eq('code', params.couponCode.toUpperCase())
      .eq('is_active', true)
      .maybeSingle();

    if (!coupon) {
      throw Errors.badRequest('Invalid or inactive coupon code');
    }
    if (coupon.valid_from && new Date(coupon.valid_from) > new Date()) {
      throw Errors.badRequest('This coupon is not active yet');
    }
    if (coupon.valid_until && new Date(coupon.valid_until) <= new Date()) {
      throw Errors.badRequest('This coupon has expired');
    }
    if (coupon.usage_limit && coupon.used_count >= coupon.usage_limit) {
      throw Errors.badRequest('Coupon redemption limit reached');
    }
    if (baseAmount < Number(coupon.min_order_inr)) {
      throw Errors.badRequest(`Minimum order amount for this coupon is INR ${coupon.min_order_inr}`);
    }

    couponId = coupon.id;
    if (coupon.discount_type === 'FLAT') {
      discountAmount = Math.min(baseAmount, Number(coupon.discount_value));
    } else {
      const rawPct = (baseAmount * Number(coupon.discount_value)) / 100;
      discountAmount = coupon.max_discount_inr
        ? Math.min(baseAmount, rawPct, Number(coupon.max_discount_inr))
        : Math.min(baseAmount, rawPct);
    }
  }

  const finalAmount = Math.max(0, Number((baseAmount - discountAmount).toFixed(2)));
  if (finalAmount < 1) {
    throw Errors.badRequest('Final payable amount must be at least ₹1 for UPI checkout.');
  }

  const gatewayMode: PaymentGatewayMode = getActivePaymentGatewayMode();

  // Mode 1: Cashfree UPI Payment Gateway (1-tap UPI intent + automatic return redirect + bank-verified unlock)
  if (gatewayMode === 'CASHFREE') {
    const minReusableExpiry = new Date(Date.now() + 10 * 60_000).toISOString();
    let reusableQuery = supabaseAdmin
      .from('payment_orders')
      .select('*')
      .eq('user_id', params.userId)
      .eq('product_id', product.id)
      .eq('status', 'PENDING_PAYMENT')
      .eq('final_amount_inr', finalAmount)
      .like('upi_uri', 'https://%')
      .gt('expires_at', minReusableExpiry)
      .order('created_at', { ascending: false })
      .limit(1);

    reusableQuery = couponId ? reusableQuery.eq('coupon_id', couponId) : reusableQuery.is('coupon_id', null);
    const { data: reusableOrder } = await reusableQuery.maybeSingle();
    if (reusableOrder) {
      return {
        ...reusableOrder,
        gatewayMode: 'CASHFREE' as const,
        paymentUrl: reusableOrder.upi_uri as string,
      };
    }

    const { data: student } = await supabaseAdmin
      .from('profiles')
      .select('full_name, email, phone')
      .eq('id', params.userId)
      .single();

    const orderNumber = `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

    const { data: order, error: orderErr } = await supabaseAdmin
      .from('payment_orders')
      .insert({
        order_number: orderNumber,
        user_id: params.userId,
        product_id: product.id,
        coupon_id: couponId,
        base_amount_inr: baseAmount,
        discount_amount_inr: discountAmount,
        final_amount_inr: finalAmount,
        merchant_upi_id: 'cashfree@upi',
        merchant_name: 'ConceptCleared Education',
        upi_uri: 'https://pending.cashfree.local',
        status: 'PENDING_PAYMENT',
        expires_at: expiresAt,
      })
      .select('*')
      .single();

    if (orderErr || !order) {
      throw new Error(`Failed to create payment order: ${orderErr?.message}`);
    }

    try {
      const cfLink = await createCashfreePaymentLink({
        orderId: order.id,
        orderNumber: order.order_number,
        amountInr: finalAmount,
        purpose: `ConceptCleared — ${product.title}`,
        customerName: student?.full_name || 'Student',
        customerEmail: student?.email || 'student@conceptcleared.in',
        customerPhone: student?.phone ?? null,
        expiresAtIso: expiresAt,
      });

      const { data: updatedOrder, error: updErr } = await supabaseAdmin
        .from('payment_orders')
        .update({ upi_uri: cfLink.linkUrl })
        .eq('id', order.id)
        .select('*')
        .single();

      if (updErr || !updatedOrder) {
        throw new Error(`Failed to save Cashfree checkout URL: ${updErr?.message}`);
      }

      return {
        ...updatedOrder,
        gatewayMode: 'CASHFREE' as const,
        paymentUrl: cfLink.linkUrl,
      };
    } catch (cfErr) {
      // Clean up the pending DB row if Cashfree link creation failed so no orphan orders linger
      await supabaseAdmin.from('payment_orders').delete().eq('id', order.id);
      throw Errors.serviceUnavailable(
        cfErr instanceof Error
          ? `Unable to start UPI checkout right now: ${cfErr.message}`
          : 'Unable to start UPI checkout right now. Please try again.'
      );
    }
  }

  // Mode 2: Direct UPI Instant Checkout (out-of-the-box fallback when Cashfree env keys are not yet configured)
  const merchant = await getMerchantUpiConfig();

  const minReusableExpiry = new Date(Date.now() + 10 * 60_000).toISOString();
  let reusableQuery = supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('user_id', params.userId)
    .eq('product_id', product.id)
    .eq('status', 'PENDING_PAYMENT')
    .eq('final_amount_inr', finalAmount)
    .eq('merchant_upi_id', merchant.upiId)
    .like('upi_uri', 'upi://%')
    .gt('expires_at', minReusableExpiry)
    .order('created_at', { ascending: false })
    .limit(1);

  reusableQuery = couponId ? reusableQuery.eq('coupon_id', couponId) : reusableQuery.is('coupon_id', null);
  const { data: reusableOrder } = await reusableQuery.maybeSingle();
  if (reusableOrder) {
    return {
      ...reusableOrder,
      gatewayMode: 'DIRECT_UPI' as const,
      paymentUrl: null,
    };
  }

  const orderNumber = `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  const upiUri = buildUpiPaymentUri({
    upiId: merchant.upiId,
    merchantName: merchant.merchantName,
    amountInr: finalAmount,
    orderNumber,
    note: product.title.slice(0, 40),
  });

  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .insert({
      order_number: orderNumber,
      user_id: params.userId,
      product_id: product.id,
      coupon_id: couponId,
      base_amount_inr: baseAmount,
      discount_amount_inr: discountAmount,
      final_amount_inr: finalAmount,
      merchant_upi_id: merchant.upiId,
      merchant_name: merchant.merchantName,
      upi_uri: upiUri,
      status: 'PENDING_PAYMENT',
    })
    .select('*')
    .single();

  if (orderErr || !order) {
    throw new Error(`Failed to create payment order: ${orderErr?.message}`);
  }

  return {
    ...order,
    gatewayMode: 'DIRECT_UPI' as const,
    paymentUrl: null,
  };
}

/**
 * Authoritative post-payment verification for Cashfree UPI orders.
 * Called immediately when the UPI app redirects the student back to `/checkout/[orderId]?cf_return=1`.
 * Content unlocks ONLY if Cashfree confirms `link_status === 'PAID'` for the full order amount.
 */
export async function verifyGatewayOrderPayment(params: { orderId: string; userId: string }) {
  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('id', params.orderId)
    .single();

  if (orderErr) {
    if (orderErr.code === 'PGRST116') throw Errors.notFound('Payment order not found');
    throw new Error(`Failed to load payment order: ${orderErr.message}`);
  }
  if (!order) throw Errors.notFound('Payment order not found');
  if (order.user_id !== params.userId) {
    throw Errors.forbidden('You cannot verify another student order');
  }

  if (order.status === 'APPROVED') {
    const { data: existingPurchase } = await supabaseAdmin
      .from('purchases')
      .select('id, purchase_code')
      .eq('payment_order_id', order.id)
      .maybeSingle();

    return {
      verified: true,
      status: 'APPROVED' as const,
      orderId: order.id,
      orderNumber: order.order_number,
      purchaseId: existingPurchase?.id ?? null,
      purchaseCode: existingPurchase?.purchase_code ?? null,
    };
  }

  if (!isCashfreeOrderRow(order) || !isCashfreeConfigured()) {
    return {
      verified: false,
      status: order.status,
      orderId: order.id,
      orderNumber: order.order_number,
      purchaseId: null,
    };
  }

  const cfStatus = await fetchCashfreeLinkStatus(order.order_number);

  if (cfStatus.linkStatus === 'EXPIRED' || cfStatus.linkStatus === 'CANCELLED') {
    await supabaseAdmin
      .from('payment_orders')
      .update({ status: 'EXPIRED' })
      .eq('id', order.id)
      .eq('status', 'PENDING_PAYMENT');
    return {
      verified: false,
      status: 'EXPIRED' as const,
      gatewayStatus: cfStatus.linkStatus,
      orderId: order.id,
      orderNumber: order.order_number,
      purchaseId: null,
    };
  }

  if (!cfStatus.paid || cfStatus.amountPaidInr < Number(order.final_amount_inr)) {
    return {
      verified: false,
      status: order.status,
      gatewayStatus: cfStatus.linkStatus,
      orderId: order.id,
      orderNumber: order.order_number,
      purchaseId: null,
    };
  }

  const paymentRef = normalizeGatewayPaymentRef(cfStatus.bankReference, order.order_number);
  const { data: activation, error: activationErr } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: order.id,
    p_user_id: order.user_id,
    p_utr_number: paymentRef,
    p_payer_vpa: null,
  });

  if (activationErr) {
    throw new Error(`Failed to activate verified payment: ${activationErr.message}`);
  }

  await sendBestEffortUnlockEmail({
    userId: order.user_id,
    orderNumber: order.order_number,
    amountInr: Number(order.final_amount_inr),
    reference: paymentRef,
  });

  return {
    verified: true,
    status: 'APPROVED' as const,
    orderId: order.id,
    orderNumber: order.order_number,
    purchaseId: (activation as { purchaseId?: string | null } | null)?.purchaseId ?? null,
    purchaseCode: (activation as { purchaseCode?: string | null } | null)?.purchaseCode ?? null,
  };
}

/**
 * Cryptographically signed Cashfree webhook processor (`POST /api/v1/payments/webhooks/cashfree`).
 * Double-checks Cashfree's server-to-server status API before unlocking so spoofed payloads can never unlock content.
 */
export async function processCashfreeWebhook(params: {
  rawBody: Buffer;
  timestamp: string;
  signature: string;
}) {
  if (!env.CASHFREE_SECRET_KEY) {
    throw Errors.serviceUnavailable('Cashfree webhook secret is not configured.');
  }
  const validSig = verifyCashfreeWebhookSignature({
    rawBody: params.rawBody,
    timestamp: params.timestamp,
    signature: params.signature,
    secretKey: env.CASHFREE_SECRET_KEY,
  });
  if (!validSig) {
    throw Errors.forbidden('Invalid Cashfree webhook signature.');
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(params.rawBody.toString('utf8')) as Record<string, unknown>;
  } catch {
    throw Errors.badRequest('Invalid JSON in Cashfree webhook payload.');
  }

  const data = (payload.data ?? {}) as Record<string, unknown>;
  const orderObj = (data.order ?? {}) as Record<string, unknown>;
  const linkId =
    (typeof data.link_id === 'string' && data.link_id) ||
    (typeof orderObj.order_id === 'string' && orderObj.order_id) ||
    '';

  if (!linkId) {
    return { processed: true, ignored: true };
  }

  const { data: order } = await supabaseAdmin
    .from('payment_orders')
    .select('id, user_id, order_number, final_amount_inr, status')
    .eq('order_number', linkId)
    .maybeSingle();

  if (!order) {
    return { processed: true, ignored: true };
  }
  if (order.status === 'APPROVED') {
    return { processed: true, alreadyApproved: true };
  }

  // Always double-verify payment status directly with Cashfree API
  const cfStatus = await fetchCashfreeLinkStatus(order.order_number);
  if (!cfStatus.paid || cfStatus.amountPaidInr < Number(order.final_amount_inr)) {
    return { processed: true, verified: false, gatewayStatus: cfStatus.linkStatus };
  }

  const paymentRef = normalizeGatewayPaymentRef(cfStatus.bankReference, order.order_number);
  const { data: activation, error: activationErr } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: order.id,
    p_user_id: order.user_id,
    p_utr_number: paymentRef,
    p_payer_vpa: null,
  });
  if (activationErr) {
    throw new Error(`Cashfree webhook activation failed: ${activationErr.message}`);
  }

  await sendBestEffortUnlockEmail({
    userId: order.user_id,
    orderNumber: order.order_number,
    amountInr: Number(order.final_amount_inr),
    reference: paymentRef,
  });

  return { processed: true, verified: true, activation };
}

/**
 * Direct UPI instant unlock (used ONLY for Direct UPI orders when Cashfree is not configured).
 * Cashfree gateway orders cannot be bypassed with student-typed UTRs.
 */
export async function submitOrderUtr(params: {
  orderId: string;
  userId: string;
  utrNumber: string;
  payerVpa?: string;
}) {
  const utrCheck = validateUpiUtr(params.utrNumber);
  if (!utrCheck.valid) {
    throw Errors.badRequest(utrCheck.reason || 'Invalid UPI UTR reference number');
  }
  const normalizedUtr = utrCheck.normalized;

  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('id', params.orderId)
    .single();

  if (orderErr) {
    if (orderErr.code === 'PGRST116') throw Errors.notFound('Payment order not found');
    throw new Error(`Failed to load payment order: ${orderErr.message}`);
  }
  if (!order) {
    throw Errors.notFound('Payment order not found');
  }
  if (order.user_id !== params.userId) {
    throw Errors.forbidden('You cannot submit payment details for another student order');
  }

  if (isCashfreeOrderRow(order)) {
    throw Errors.badRequest(
      'This order verifies automatically via UPI gateway after payment. Complete the UPI payment to unlock.'
    );
  }

  // Idempotent return if this order was already unlocked with the same UTR
  if (order.status === 'APPROVED') {
    if (order.utr_number && order.utr_number.toUpperCase() !== normalizedUtr) {
      throw Errors.conflict('This order has already been unlocked with a different UTR.');
    }
    const { data: existingPurchase } = await supabaseAdmin
      .from('purchases')
      .select('id, purchase_code')
      .eq('payment_order_id', order.id)
      .maybeSingle();

    return {
      ...order,
      status: 'APPROVED',
      purchaseId: existingPurchase?.id ?? null,
      purchaseCode: existingPurchase?.purchase_code ?? null,
    };
  }

  if (order.status !== 'PENDING_PAYMENT') {
    throw Errors.badRequest(`Cannot confirm payment when order status is ${order.status}`);
  }

  if (new Date(order.expires_at) <= new Date()) {
    await supabaseAdmin
      .from('payment_orders')
      .update({ status: 'EXPIRED' })
      .eq('id', order.id)
      .eq('status', 'PENDING_PAYMENT');
    throw Errors.badRequest('This payment order has expired. Please create a new order.');
  }

  // Anti-fraud check: ensure this UTR has NEVER been claimed on any other order
  const { data: duplicateUtr } = await supabaseAdmin
    .from('payment_orders')
    .select('id, order_number')
    .ilike('utr_number', normalizedUtr)
    .in('status', ['UNDER_REVIEW', 'APPROVED'])
    .neq('id', order.id)
    .maybeSingle();

  if (duplicateUtr) {
    await recordSecurityEvent({
      userId: params.userId,
      eventType: 'DUPLICATE_UTR_ATTEMPT',
      severity: 'HIGH',
      description: `Student attempted to reuse already-claimed UTR ${normalizedUtr} on order ${order.order_number} (originally used on ${duplicateUtr.order_number}).`,
    });
    throw Errors.conflict('This UTR / transaction reference has already been used for another order.');
  }

  const { data: activation, error: activationErr } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: order.id,
    p_user_id: params.userId,
    p_utr_number: normalizedUtr,
    p_payer_vpa: params.payerVpa?.trim() || null,
  });

  if (activationErr) {
    if (activationErr.code === '23505') {
      await recordSecurityEvent({
        userId: params.userId,
        eventType: 'DUPLICATE_UTR_ATTEMPT',
        severity: 'HIGH',
        description: `Student attempted to reuse already-claimed UTR ${normalizedUtr} on order ${order.order_number}.`,
      });
      throw Errors.conflict('This UTR / transaction reference has already been used for another order.');
    }
    if (activationErr.code === 'P0001') {
      throw Errors.badRequest(activationErr.message);
    }
    throw new Error(`Failed to activate payment: ${activationErr.message}`);
  }

  if (!activation) {
    throw new Error('Payment activation returned no result');
  }

  await sendBestEffortUnlockEmail({
    userId: params.userId,
    orderNumber: order.order_number,
    amountInr: Number(order.final_amount_inr),
    reference: normalizedUtr,
  });

  return activation;
}

export async function adminRejectPaymentOrder(params: {
  orderId: string;
  adminId: string;
  rejectionReason: string;
}) {
  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('id', params.orderId)
    .single();

  if (orderErr) {
    if (orderErr.code === 'PGRST116') throw Errors.notFound('Payment order not found');
    throw new Error(`Failed to load payment order: ${orderErr.message}`);
  }
  if (!order) {
    throw Errors.notFound('Payment order not found');
  }
  if (order.status !== 'APPROVED') {
    throw Errors.badRequest('Only unlocked paid orders can be revoked.');
  }

  const nowIso = new Date().toISOString();

  await supabaseAdmin
    .from('payment_orders')
    .update({
      status: 'REJECTED',
      rejection_reason: params.rejectionReason,
      verified_at: nowIso,
    })
    .eq('id', order.id);

  const { data: purchase } = await supabaseAdmin
    .from('purchases')
    .select('id')
    .eq('payment_order_id', order.id)
    .maybeSingle();

  if (purchase) {
    const { data: revokedEnts } = await supabaseAdmin
      .from('entitlements')
      .update({
        status: 'REVOKED',
        revoked_by: params.adminId,
        revoked_reason: params.rejectionReason,
      })
      .eq('purchase_id', purchase.id)
      .select('id');

    const entIds = (revokedEnts ?? []).map((e) => e.id);
    if (entIds.length > 0) {
      await supabaseAdmin
        .from('enrollments')
        .update({ status: 'REVOKED' })
        .in('entitlement_id', entIds);
    }

    const { data: genFiles } = await supabaseAdmin
      .from('generated_files')
      .select('id, supabase_object_path')
      .eq('purchase_id', purchase.id)
      .is('purged_at', null);

    for (const file of genFiles ?? []) {
      try {
        await deleteSupabaseGeneratedFile(file.supabase_object_path);
        await supabaseAdmin.from('generated_files').update({ purged_at: nowIso }).eq('id', file.id);
      } catch {
        // Continue purging remaining artifacts
      }
    }
  }

  await recordSecurityEvent({
    userId: order.user_id,
    eventType: 'PAYMENT_FRAUD_REVOKED',
    severity: 'HIGH',
    description: `Admin revoked unlocked order ${order.order_number} (Ref: ${order.utr_number || 'N/A'}): ${params.rejectionReason}`,
  });

  await supabaseAdmin.from('payment_verifications').insert({
    payment_order_id: order.id,
    verified_by: params.adminId,
    decision: 'REJECTED',
    bank_reference_matched: false,
    verified_amount_inr: 0,
    notes: params.rejectionReason,
  });

  await recordAuditLog({
    actorId: params.adminId,
    actorRole: 'ADMIN',
    action: 'PAYMENT_REVOKED_AFTER_APPROVAL',
    entityType: 'PAYMENT_ORDER',
    entityId: order.id,
    metadata: { orderNumber: order.order_number, utrNumber: order.utr_number, reason: params.rejectionReason },
  });

  await createInAppNotification({
    userId: order.user_id,
    category: 'PAYMENT',
    title: 'Access Revoked — Payment Not Verified',
    message: `Order ${order.order_number} was revoked: ${params.rejectionReason}`,
    actionUrl: '/dashboard',
  });
}
