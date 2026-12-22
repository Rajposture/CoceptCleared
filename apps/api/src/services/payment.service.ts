import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { buildUpiPaymentUri } from '../utils/upi';
import { recordAuditLog, recordSecurityEvent } from '../utils/audit';
import { escapeHtml, validateUpiUtr } from '../utils/sanitize';
import { createInAppNotification } from './notification.service';
import { sendTransactionalEmail } from './email.service';
import { deleteSupabaseGeneratedFile } from './storage.service';

export async function getMerchantUpiConfig(): Promise<{ upiId: string; merchantName: string }> {
  const { data } = await supabaseAdmin
    .from('platform_settings')
    .select('value')
    .eq('key', 'merchant_upi')
    .maybeSingle();

  const val = (data?.value as { upiId?: string; merchantName?: string } | undefined) ?? {};
  return {
    upiId: val.upiId || 'conceptcleared@okaxis',
    merchantName: val.merchantName || 'ConceptCleared Education',
  };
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

  let couponId: string | null = null;
  let discountAmount = 0;
  const baseAmount = Number(product.price_inr);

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
  const merchant = await getMerchantUpiConfig();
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
  if (order.status !== 'PENDING_PAYMENT' && order.status !== 'APPROVED') {
    throw Errors.badRequest(`Cannot submit UTR when order status is ${order.status}`);
  }
  if (order.status === 'APPROVED' && order.utr_number !== normalizedUtr) {
    throw Errors.badRequest('This order has already been activated with a different UTR reference.');
  }
  if (order.status === 'PENDING_PAYMENT' && new Date(order.expires_at) <= new Date()) {
    const { error: expireErr } = await supabaseAdmin
      .from('payment_orders')
      .update({ status: 'EXPIRED' })
      .eq('id', order.id)
      .eq('status', 'PENDING_PAYMENT');
    if (expireErr) throw new Error(`Failed to expire payment order: ${expireErr.message}`);
    throw Errors.badRequest('This payment order has expired. Please create a new order.');
  }

  // Give duplicate references a clear response; the database unique index remains the race-safe authority.
  const { data: duplicate, error: duplicateErr } = await supabaseAdmin
    .from('payment_orders')
    .select('id, order_number')
    .ilike('utr_number', normalizedUtr)
    .in('status', ['UNDER_REVIEW', 'APPROVED'])
    .neq('id', order.id)
    .maybeSingle();

  if (duplicateErr) throw new Error(`Failed to check UTR uniqueness: ${duplicateErr.message}`);
  if (duplicate) {
    await recordSecurityEvent({
      userId: params.userId,
      eventType: 'DUPLICATE_UTR_ATTEMPT',
      severity: 'HIGH',
      description: `Student attempted to reuse already-claimed UTR ${normalizedUtr} on order ${order.order_number}.`,
    });
    throw Errors.conflict('This UTR / transaction reference has already been submitted for another order.');
  }

  // This RPC commits the order, purchase, entitlement, enrollment, and audit records atomically.
  // A retry with the same UTR is safe and can repair legacy partially-activated orders.
  const { data: activation, error: activationErr } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: order.id,
    p_user_id: params.userId,
    p_utr_number: normalizedUtr,
    p_payer_vpa: params.payerVpa ?? null,
  });

  if (activationErr) {
    if (activationErr.code === '23505') {
      await recordSecurityEvent({
        userId: params.userId,
        eventType: 'DUPLICATE_UTR_ATTEMPT',
        severity: 'HIGH',
        description: `Student attempted to reuse already-claimed UTR ${normalizedUtr} on order ${order.order_number}.`,
      });
      throw Errors.conflict('This UTR / transaction reference has already been submitted for another order.');
    }
    if (activationErr.code === 'P0001') throw Errors.badRequest(activationErr.message);
    throw new Error(`Failed to activate payment: ${activationErr.message}`);
  }
  if (!activation) throw new Error('Payment activation returned no result');

  return activation;
}

export async function adminApprovePaymentOrder(params: {
  orderId: string;
  adminId: string;
  verifiedAmountInr: number;
  notes?: string;
}) {
  const { data: order } = await supabaseAdmin
    .from('payment_orders')
    .select('id, order_number, user_id, final_amount_inr, status, utr_number')
    .eq('id', params.orderId)
    .single();

  if (!order) {
    throw Errors.notFound('Payment order not found');
  }
  if (Number(params.verifiedAmountInr) !== Number(order.final_amount_inr)) {
    throw Errors.badRequest(
      `Verified amount (${params.verifiedAmountInr}) must match expected order amount (${order.final_amount_inr}).`
    );
  }

  // Allow active ADMIN to approve directly even when student paid in UPI app without typing a UTR
  if (order.status === 'PENDING_PAYMENT') {
    const fallbackUtr =
      order.utr_number && order.utr_number.trim().length >= 6
        ? order.utr_number.trim().toUpperCase()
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
    .single();

  if (student) {
    await sendTransactionalEmail({
      userId: student.id,
      to: student.email,
      templateName: 'PAYMENT_APPROVED',
      subject: `Payment Verified — Order ${order.order_number}`,
      html: `<p>Hi ${escapeHtml(student.full_name)},</p><p>Your manual UPI payment for order <strong>${escapeHtml(order.order_number)}</strong> (INR ${order.final_amount_inr}) has been verified and your study entitlement is now active.</p>`,
    });
  }

  return rpcResult;
}

export async function adminRejectPaymentOrder(params: {
  orderId: string;
  adminId: string;
  rejectionReason: string;
}) {
  const { data: order } = await supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('id', params.orderId)
    .single();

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

  // If this order was already instant-unlocked (APPROVED), immediately revoke entitlements, enrollments, and purge generated PDFs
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

      // Immediately purge any cached watermarked PDF copies for this revoked purchase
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
