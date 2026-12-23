import crypto from 'crypto';
import { supabaseAdmin } from '../config/supabase';
import { Errors } from '../utils/errors';
import { recordAuditLog, recordSecurityEvent } from '../utils/audit';
import { escapeHtml } from '../utils/sanitize';
import { createInAppNotification } from './notification.service';
import { sendTransactionalEmail } from './email.service';
import { deleteSupabaseGeneratedFile } from './storage.service';
import { buildIndependentUpiLinks, expandUpiUriToAppLinks } from '../utils/upi';
import { parseIndianBankCreditAlert } from './bank-alert-parser.service';
import {
  allocateUniqueMicroPaiseAmount,
  getMerchantUpiConfig,
  getOrCreateIndependentBridgeConfig,
  normalizeIndependentPaymentRef,
  timingSafeSecretMatch,
} from './independent-upi.service';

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
        html: `<p>Hi ${escapeHtml(student.full_name || 'Student')},</p><p>Your UPI payment for order <strong>${escapeHtml(params.orderNumber)}</strong> (INR ${params.amountInr.toFixed(2)}, Ref: <code>${escapeHtml(params.reference)}</code>) has been automatically confirmed and your study material is now unlocked.</p>`,
      });
    }
  } catch {
    // Email failures must never block or roll back instant access
  }
}

/**
 * Creates a 100% independent ConceptCleared Pay UPI order with a collision-free unique micro-paise
 * amount directly to the Admin's own Merchant UPI ID.
 *
 * Zero third-party payment gateways, zero external gateway fees, zero student UTR entry,
 * zero student UPI ID entry, and zero manual admin approvals.
 */
export async function createManualUpiOrder(params: {
  userId: string;
  productId: string;
  couponCode?: string;
}) {
  const upiConfig = await getMerchantUpiConfig();
  if (!upiConfig.configured) {
    throw Errors.serviceUnavailable(
      'ConceptCleared Pay UPI ID is not configured yet. Please set your Merchant UPI ID in Admin Panel -> Payments.'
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
  let couponDiscountAmount = 0;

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
      couponDiscountAmount = Math.min(baseAmount, Number(coupon.discount_value));
    } else {
      const rawPct = (baseAmount * Number(coupon.discount_value)) / 100;
      couponDiscountAmount = coupon.max_discount_inr
        ? Math.min(baseAmount, rawPct, Number(coupon.max_discount_inr))
        : Math.min(baseAmount, rawPct);
    }
  }

  const discountedAmount = Math.max(0, Number((baseAmount - couponDiscountAmount).toFixed(2)));
  if (discountedAmount < 1) {
    throw Errors.badRequest('Final payable amount must be at least ₹1 for UPI checkout.');
  }

  // Reuse an existing fresh pending independent UPI order if the student tapped Buy twice
  const minReusableExpiry = new Date(Date.now() + 10 * 60_000).toISOString();
  let reusableQuery = supabaseAdmin
    .from('payment_orders')
    .select('*')
    .eq('user_id', params.userId)
    .eq('product_id', product.id)
    .eq('status', 'PENDING_PAYMENT')
    .eq('merchant_upi_id', upiConfig.upiId)
    .like('upi_uri', 'upi://pay?%')
    .gt('expires_at', minReusableExpiry)
    .order('created_at', { ascending: false })
    .limit(1);

  reusableQuery = couponId ? reusableQuery.eq('coupon_id', couponId) : reusableQuery.is('coupon_id', null);
  const { data: reusableOrder } = await reusableQuery.maybeSingle();
  if (reusableOrder) {
    const links = expandUpiUriToAppLinks(reusableOrder.upi_uri);
    if (links) {
      return {
        ...reusableOrder,
        gatewayMode: 'INDEPENDENT_UPI' as const,
        upiLinks: links,
      };
    }
  }

  // Allocate a unique micro-paise payable amount (e.g. ₹499 → ₹498.83) for zero-collision auto-matching
  const { finalAmountInr, microDiscountInr } = await allocateUniqueMicroPaiseAmount(discountedAmount);
  const totalDiscountInr = Number((couponDiscountAmount + microDiscountInr).toFixed(2));

  const orderNumber = `ORD-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;

  // 45-minute window ensures late-minute payments still unlock cleanly even if Gmail polls 1 minute later
  const expiresAt = new Date(Date.now() + 45 * 60_000).toISOString();
  const upiLinks = buildIndependentUpiLinks({
    upiId: upiConfig.upiId,
    merchantName: upiConfig.merchantName,
    amountInr: finalAmountInr,
    orderNumber,
    note: `ConceptCleared ${orderNumber}`,
  });

  const { data: order, error: orderErr } = await supabaseAdmin
    .from('payment_orders')
    .insert({
      order_number: orderNumber,
      user_id: params.userId,
      product_id: product.id,
      coupon_id: couponId,
      base_amount_inr: baseAmount,
      discount_amount_inr: totalDiscountInr,
      final_amount_inr: finalAmountInr,
      merchant_upi_id: upiConfig.upiId,
      merchant_name: upiConfig.merchantName,
      upi_uri: upiLinks.default,
      status: 'PENDING_PAYMENT',
      expires_at: expiresAt,
    })
    .select('*')
    .single();

  if (orderErr || !order) {
    throw new Error(`Failed to create payment order: ${orderErr?.message}`);
  }

  return {
    ...order,
    gatewayMode: 'INDEPENDENT_UPI' as const,
    upiLinks,
  };
}

/**
 * Checks whether the independent bank-alert settlement listener has already confirmed & unlocked
 * this student's order. Never unlocks unpaid orders.
 */
export async function checkOrderUnlockStatus(params: { orderId: string; userId: string }) {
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
    throw Errors.forbidden('You cannot check another student order');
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

  if (order.status === 'PENDING_PAYMENT' && new Date(order.expires_at).getTime() <= Date.now()) {
    await supabaseAdmin
      .from('payment_orders')
      .update({ status: 'EXPIRED' })
      .eq('id', order.id)
      .eq('status', 'PENDING_PAYMENT');

    return {
      verified: false,
      status: 'EXPIRED' as const,
      orderId: order.id,
      orderNumber: order.order_number,
      purchaseId: null,
    };
  }

  return {
    verified: false,
    status: order.status,
    orderId: order.id,
    orderNumber: order.order_number,
    purchaseId: null,
  };
}

/**
 * Independent Bank Credit Alert Processor (`POST /api/v1/payments/independent/bank-alert`).
 *
 * Called ONLY by the Admin's own private Gmail Apps Script or Android Notification Forwarder
 * (authenticated with the timing-safe 256-bit ConceptCleared Bridge Secret).
 * Parses real Indian bank / UPI Business credit alerts, matches the exact unique micro-paise amount
 * (and optional `ORD-...` remark), and atomically unlocks the student's Course / Master PDF / Tests!
 */
export async function processIndependentBankAlert(params: {
  receivedSecret: string;
  title?: string;
  text: string;
  source?: string;
}) {
  const bridge = await getOrCreateIndependentBridgeConfig();
  if (!timingSafeSecretMatch(params.receivedSecret, bridge.secret)) {
    throw Errors.forbidden('Invalid ConceptCleared independent bridge secret.');
  }

  const parsed = parseIndianBankCreditAlert(params.title, params.text);
  if (!parsed.isCredit || parsed.amountInr === null) {
    return {
      processed: true,
      matched: false,
      ignored: true,
      reason: parsed.reason || 'Not a valid bank credit alert',
    };
  }

  const nowIso = new Date().toISOString();
  const targetAmountFixed = parsed.amountInr.toFixed(2);

  const { data: pendingOrders, error: queryErr } = await supabaseAdmin
    .from('payment_orders')
    .select('id, user_id, order_number, final_amount_inr, status, created_at')
    .eq('status', 'PENDING_PAYMENT')
    .gt('expires_at', nowIso)
    .order('created_at', { ascending: false })
    .limit(100);

  if (queryErr) {
    throw new Error(`Failed to load pending orders for bank alert matching: ${queryErr.message}`);
  }

  const candidates = pendingOrders ?? [];
  let matchedOrder =
    parsed.orderNumber
      ? candidates.find(
          (ord) =>
            ord.order_number.toUpperCase() === parsed.orderNumber &&
            Number(ord.final_amount_inr).toFixed(2) === targetAmountFixed
        )
      : undefined;

  if (!matchedOrder) {
    const exactAmountMatches = candidates.filter(
      (ord) => Number(ord.final_amount_inr).toFixed(2) === targetAmountFixed
    );
    if (exactAmountMatches.length === 1) {
      matchedOrder = exactAmountMatches[0];
    } else if (exactAmountMatches.length > 1) {
      // Unique micro-paise allocation prevents collisions; if an edge race occurred, take newest exact match
      matchedOrder = exactAmountMatches[0];
    }
  }

  if (!matchedOrder) {
    return {
      processed: true,
      matched: false,
      amountInr: parsed.amountInr,
      orderNumber: parsed.orderNumber,
      reason: 'No active pending checkout matches this exact credited amount.',
    };
  }

  const paymentRef = normalizeIndependentPaymentRef(parsed.bankReference, matchedOrder.order_number);
  const { data: activation, error: activationErr } = await supabaseAdmin.rpc('activate_upi_payment', {
    p_order_id: matchedOrder.id,
    p_user_id: matchedOrder.user_id,
    p_utr_number: paymentRef,
    p_payer_vpa: null,
  });

  if (activationErr) {
    throw new Error(`Independent UPI activation failed: ${activationErr.message}`);
  }

  await recordAuditLog({
    actorId: matchedOrder.user_id,
    actorRole: null,
    action: 'INDEPENDENT_UPI_AUTO_UNLOCKED',
    entityType: 'PAYMENT_ORDER',
    entityId: matchedOrder.id,
    metadata: {
      orderNumber: matchedOrder.order_number,
      amountInr: parsed.amountInr,
      bankReference: paymentRef,
      source: params.source || 'BANK_ALERT_BRIDGE',
    },
  });

  await sendBestEffortUnlockEmail({
    userId: matchedOrder.user_id,
    orderNumber: matchedOrder.order_number,
    amountInr: Number(matchedOrder.final_amount_inr),
    reference: paymentRef,
  });

  return {
    processed: true,
    matched: true,
    unlocked: true,
    orderId: matchedOrder.id,
    orderNumber: matchedOrder.order_number,
    amountInr: Number(matchedOrder.final_amount_inr),
    reference: paymentRef,
    purchaseId: (activation as { purchaseId?: string | null } | null)?.purchaseId ?? null,
  };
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
