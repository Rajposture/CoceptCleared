import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { buildUpiPaymentUri } from '../utils/upi';
import { recordAuditLog, recordSecurityEvent } from '../utils/audit';
import { escapeHtml, validateUpiUtr } from '../utils/sanitize';
import { createInAppNotification } from './notification.service';
import { sendTransactionalEmail } from './email.service';
import { deleteSupabaseGeneratedFile } from './storage.service';

const UPI_VPA_RE = /^[a-zA-Z0-9._-]{2,64}@[a-zA-Z0-9.-]{2,64}$/;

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
  const merchantName = typeof val.merchantName === 'string' && val.merchantName.trim()
    ? val.merchantName.trim()
    : 'ConceptCleared Education';

  if (!UPI_VPA_RE.test(upiId)) {
    throw Errors.serviceUnavailable(
      'Merchant UPI ID is not configured yet. Please ask the administrator to save a valid UPI ID in Admin → UPI Payments.'
    );
  }

  return { upiId, merchantName };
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

  const merchant = await getMerchantUpiConfig();

  // Reuse an existing fresh PENDING_PAYMENT order for the same student/product/amount/UPI
  // so accidental double-clicks do not spam the order ledger
  const minReusableExpiry = new Date(Date.now() + 10 * 60_000).toISOString();
  let reusableQuery = supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('user_id', params.userId)
    .eq('product_id', product.id)
    .eq('status', 'PENDING_PAYMENT')
    .eq('final_amount_inr', finalAmount)
    .eq('merchant_upi_id', merchant.upiId)
    .gt('expires_at', minReusableExpiry)
    .order('created_at', { ascending: false })
    .limit(1);

  reusableQuery = couponId ? reusableQuery.eq('coupon_id', couponId) : reusableQuery.is('coupon_id', null);
  const { data: reusableOrder } = await reusableQuery.maybeSingle();
  if (reusableOrder) {
    return reusableOrder;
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

  return order;
}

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

  // Atomically activate payment, purchase, entitlement, enrollment, audit log, and notification via DB RPC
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

  // Best-effort confirmation email (never blocks instant unlock)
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
        subject: `Access Unlocked — Order ${order.order_number}`,
        html: `<p>Hi ${escapeHtml(student.full_name || 'Student')},</p><p>Your UPI payment for order <strong>${escapeHtml(order.order_number)}</strong> (INR ${order.final_amount_inr}, UTR: <code>${escapeHtml(normalizedUtr)}</code>) has been confirmed and your access is now active.</p>`,
      });
    }
  } catch {
    // Email failures must never roll back or fail instant access
  }

  return activation;
}

export async function adminApprovePaymentOrder(params: {
  orderId: string;
  adminId: string;
  verifiedAmountInr: number;
  notes?: string;
}) {
  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .select('id, order_number, user_id, final_amount_inr, status, utr_number')
    .eq('id', params.orderId)
    .single();

  if (orderErr) {
    if (orderErr.code === 'PGRST116') throw Errors.notFound('Payment order not found');
    throw new Error(`Failed to load payment order: ${orderErr.message}`);
  }
  if (!order) {
    throw Errors.notFound('Payment order not found');
  }
  if (Number(params.verifiedAmountInr) !== Number(order.final_amount_inr)) {
    throw Errors.badRequest(
      `Verified amount (${params.verifiedAmountInr}) must match expected order amount (${order.final_amount_inr}).`
    );
  }
  if (order.status === 'APPROVED') {
    throw Errors.conflict('This payment order is already approved and unlocked.');
  }

  if (order.status === 'PENDING_PAYMENT') {
    const fallbackUtr =
      order.utr_number && order.utr_number.trim().length >= 6
        ? order.utr_number.trim()
        : `ADMIN-${order.order_number}`;
    const { error: prepErr } = await supabaseAdmin
      .from('payment_orders')
      .update({
        status: 'UNDER_REVIEW',
        utr_number: fallbackUtr,
        submitted_at: new Date().toISOString(),
      })
      .eq('id', order.id)
      .eq('status', 'PENDING_PAYMENT');

    if (prepErr) {
      throw Errors.badRequest(`Failed to prepare order for approval: ${prepErr.message}`);
    }
  }

  const { data: rpcResult, error } = await supabaseAdmin.rpc('verify_payment_and_grant_entitlement', {
    p_order_id: params.orderId,
    p_admin_id: params.adminId,
    p_verified_amount: params.verifiedAmountInr,
    p_notes: params.notes ?? null,
  });

  if (error) {
    throw Errors.badRequest(error.message);
  }

  const { data: student } = await supabaseAdmin
    .from('profiles')
    .select('id, email, full_name')
    .eq('id', order.user_id)
    .maybeSingle();

  if (student?.email) {
    try {
      await sendTransactionalEmail({
        userId: student.id,
        to: student.email,
        templateName: 'PAYMENT_APPROVED',
        subject: `Payment Verified — Order ${order.order_number}`,
        html: `<p>Hi ${escapeHtml(student.full_name || 'Student')},</p><p>Your UPI payment for order <strong>${escapeHtml(order.order_number)}</strong> (INR ${order.final_amount_inr}) has been verified and your study entitlement is now active.</p>`,
      });
    } catch {
      // Do not fail approval if SMTP/Resend fails
    }
  }

  return rpcResult;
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
  if (order.status !== 'UNDER_REVIEW' && order.status !== 'PENDING_PAYMENT' && order.status !== 'APPROVED') {
    throw Errors.badRequest(`Cannot reject or revoke order in status ${order.status}`);
  }

  const wasApproved = order.status === 'APPROVED';
  const nowIso = new Date().toISOString();

  await supabaseAdmin
    .from('payment_orders')
    .update({
      status: 'REJECTED',
      rejection_reason: params.rejectionReason,
      verified_at: nowIso,
    })
    .eq('id', order.id);

  // If this order was already instant-unlocked (APPROVED), immediately revoke purchases/entitlements/enrollments and purge generated PDFs
  if (wasApproved) {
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
      description: `Admin revoked instant-unlocked order ${order.order_number} (UTR: ${order.utr_number || 'N/A'}): ${params.rejectionReason}`,
    });
  }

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
    action: wasApproved ? 'PAYMENT_REVOKED_AFTER_APPROVAL' : 'PAYMENT_REJECTED',
    entityType: 'PAYMENT_ORDER',
    entityId: order.id,
    metadata: { orderNumber: order.order_number, utrNumber: order.utr_number, reason: params.rejectionReason },
  });

  await createInAppNotification({
    userId: order.user_id,
    category: 'PAYMENT',
    title: wasApproved ? 'Access Revoked — Payment Not Verified' : 'Payment Verification Rejected',
    message: `Order ${order.order_number} was ${wasApproved ? 'revoked' : 'rejected'}: ${params.rejectionReason}`,
    actionUrl: '/dashboard',
  });
}
