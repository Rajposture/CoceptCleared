import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { env } from '../config/env';
import { Errors } from '../utils/errors';
import { recordAuditLog, recordSecurityEvent } from '../utils/audit';
import { escapeHtml } from '../utils/sanitize';
import { createInAppNotification } from './notification.service';
import { sendTransactionalEmail } from './email.service';
import { deleteSupabaseGeneratedFile } from './storage.service';
import {
  createCashfreePaymentLink,
  fetchCashfreeLinkStatus,
  isCashfreeConfigured,
  normalizeGatewayPaymentRef,
  verifyCashfreeWebhookSignature,
} from './cashfree.service';

export function isCashfreeOrderRow(order: { upi_uri?: string | null }): boolean {
  return typeof order.upi_uri === 'string' && order.upi_uri.startsWith('https://');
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
        html: `<p>Hi ${escapeHtml(student.full_name || 'Student')},</p><p>Your UPI payment for order <strong>${escapeHtml(params.orderNumber)}</strong> (INR ${params.amountInr}, Ref: <code>${escapeHtml(params.reference)}</code>) has been verified and your study material is now unlocked.</p>`,
      });
    }
  } catch {
    // Email failures must never block or roll back instant access
  }
}

/**
 * Creates a 100% automatic Cashfree UPI Payment Link order.
 * Students pay in GPay / PhonePe / Paytm / BHIM and redirect directly back into ConceptCleared
 * with zero UTR entry, zero UPI ID entry, and zero manual admin approvals.
 */
export async function createManualUpiOrder(params: {
  userId: string;
  productId: string;
  couponCode?: string;
}) {
  if (!isCashfreeConfigured()) {
    throw Errors.serviceUnavailable(
      'Automatic UPI checkout is being finalized. Please configure CASHFREE_APP_ID and CASHFREE_SECRET_KEY on the API server.'
    );
  }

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

  // Reuse an existing fresh pending Cashfree checkout link if student tapped Buy twice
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
    await supabaseAdmin.from('payment_orders').delete().eq('id', order.id);
    throw Errors.serviceUnavailable(
      cfErr instanceof Error
        ? `Unable to start UPI checkout right now: ${cfErr.message}`
        : 'Unable to start UPI checkout right now. Please try again.'
    );
  }
}

/**
 * Authoritative post-payment verification for Cashfree UPI orders.
 * Called automatically when the UPI app redirects the student back to `/checkout/[orderId]?cf_return=1`.
 * Content unlocks ONLY when Cashfree confirms `link_status === 'PAID'` for the full order amount.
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
    metadata: { orderNumber: order.order_number, paymentRef: order.utr_number, reason: params.rejectionReason },
  });

  await createInAppNotification({
    userId: order.user_id,
    category: 'PAYMENT',
    title: 'Access Revoked — Order Refunded / Revoked',
    message: `Order ${order.order_number} access was revoked: ${params.rejectionReason}`,
    actionUrl: '/dashboard',
  });
}
