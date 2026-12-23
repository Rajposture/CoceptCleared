import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { paymentSubmitRateLimiter } from '../../middleware/rateLimit';
import { validateBody } from '../../middleware/validate';
import { createPaymentOrderSchema, nativeUpiConfirmSchema } from '../../validators/payments.schema';
import {
  checkOrderUnlockStatus,
  confirmNativeAndroidUpiPayment,
  createManualUpiOrder,
  processIndependentBankAlert,
} from '../../services/payment.service';
import {
  getOrCreateIndependentBridgeConfig,
  recordIndependentBridgeHeartbeat,
  timingSafeSecretMatch,
} from '../../services/independent-upi.service';
import { processPaymentSettlementWebhook } from '../../services/payment-webhook.service';
import { expandUpiUriToAppLinks } from '../../utils/upi';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { assertValidUuid } from '../../utils/sanitize';

export const paymentsRouter = Router();

paymentsRouter.post(
  '/orders',
  requireAuth,
  paymentSubmitRateLimiter,
  validateBody(createPaymentOrderSchema),
  async (req, res, next) => {
  try {
    const order = await createManualUpiOrder({
      userId: req.user!.id,
      productId: req.body.productId,
      couponCode: req.body.couponCode,
    });
    return sendSuccess(
      res,
      {
        id: order.id,
        orderNumber: order.order_number,
        baseAmountInr: Number(order.base_amount_inr),
        discountInr: Number(order.discount_amount_inr),
        amountInr: Number(order.final_amount_inr),
        status: order.status,
        gatewayMode: order.gatewayMode,
        upiLinks: order.upiLinks,
      },
      'ConceptCleared Pay direct UPI order ready',
      201
    );
  } catch (err) {
    return next(err);
  }
});

paymentsRouter.get('/orders/:id/qr', requireAuth, async (req, res, next) => {
  try {
    const orderId = assertValidUuid(req.params.id, 'order ID');
    const { data: order, error } = await supabaseAdmin
      .from('payment_orders')
      .select('*, products(id, title, product_type, reference_id)')
      .eq('id', orderId)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return next(Errors.notFound('Order not found'));
      return next(new Error(`Failed to load payment order: ${error.message}`));
    }
    if (!order) return next(Errors.notFound('Order not found'));
    if (order.user_id !== req.user!.id && req.user!.role !== 'ADMIN') {
      return next(Errors.forbidden());
    }

    let purchaseId: string | null = null;
    if (order.status === 'APPROVED') {
      const { data: purchase, error: purchaseError } = await supabaseAdmin
        .from('purchases')
        .select('id')
        .eq('payment_order_id', order.id)
        .maybeSingle();
      if (purchaseError) return next(purchaseError);
      purchaseId = purchase?.id ?? null;
    }

    const isPending = order.status === 'PENDING_PAYMENT';
    const upiLinks = isPending ? expandUpiUriToAppLinks(order.upi_uri) : null;

    return sendSuccess(res, {
      orderId: order.id,
      orderNumber: order.order_number,
      baseAmountInr: Number(order.base_amount_inr),
      discountInr: Number(order.discount_amount_inr),
      amountInr: Number(order.final_amount_inr),
      merchantName: order.merchant_name || 'ConceptCleared Pay',
      merchantUpiId: isPending ? order.merchant_upi_id : null,
      gatewayMode: 'INDEPENDENT_UPI',
      upiLinks,
      status: order.status,
      expiresAt: order.expires_at,
      purchaseId,
      product: order.products,
    });
  } catch (err) {
    return next(err);
  }
});

// Polled automatically by ConceptCleared Pay while awaiting bank credit settlement
paymentsRouter.post('/orders/:id/verify', requireAuth, async (req, res, next) => {
  try {
    const orderId = assertValidUuid(req.params.id, 'order ID');
    const result = await checkOrderUnlockStatus({
      orderId,
      userId: req.user!.id,
    });
    return sendSuccess(
      res,
      result,
      result.verified
        ? 'Payment confirmed! Unlocking your content now.'
        : 'Waiting for bank credit confirmation.'
    );
  } catch (err) {
    return next(err);
  }
});

// Native Android APK UPI Intent callback confirmation (invoked automatically when GPay/PhonePe/Paytm returns Status=SUCCESS)
paymentsRouter.post(
  '/orders/:id/native-upi-confirm',
  requireAuth,
  validateBody(nativeUpiConfirmSchema),
  async (req, res, next) => {
    try {
      const orderId = assertValidUuid(req.params.id, 'order ID');
      const result = await confirmNativeAndroidUpiPayment({
        orderId,
        userId: req.user!.id,
        status: req.body.status,
        responseCode: req.body.responseCode,
        txnId: req.body.txnId,
        approvalRefNo: req.body.approvalRefNo,
        txnRef: req.body.txnRef,
        rawResponse: req.body.rawResponse,
      });
      return sendSuccess(
        res,
        result,
        result.verified
          ? 'Payment confirmed! Redirecting to your unlocked library.'
          : result.reason || 'Payment was not confirmed.'
      );
    } catch (err) {
      return next(err);
    }
  }
);

// Manual student UTR / UPI ID submission is permanently removed
paymentsRouter.post('/orders/:id/submit', requireAuth, (_req, _res, next) =>
  next(
    Errors.gone(
      'Manual UTR and UPI ID submission has been removed. Pay the exact UPI amount shown to unlock access automatically.'
    )
  )
);

// Heartbeat endpoint so Admin's Gmail Script / Android Bridge confirms live connection in Admin Panel
paymentsRouter.post('/independent/ping', async (req, res, next) => {
  try {
    const headerSecret =
      req.get('x-conceptcleared-secret') ||
      (req.get('authorization')?.startsWith('Bearer ') ? req.get('authorization')!.slice(7) : '') ||
      '';
    if (!headerSecret) {
      return next(Errors.forbidden('ConceptCleared independent bridge secret header is required.'));
    }
    const bridge = await getOrCreateIndependentBridgeConfig();
    if (!timingSafeSecretMatch(headerSecret, bridge.secret)) {
      return next(Errors.forbidden('Invalid ConceptCleared independent bridge secret.'));
    }
    const body = (req.body ?? {}) as { source?: unknown };
    const source = typeof body.source === 'string' && body.source.trim() ? body.source.trim() : 'BANK_ALERT_BRIDGE';
    const lastHeartbeatAt = await recordIndependentBridgeHeartbeat(source);
    return sendSuccess(res, { connected: true, source, lastHeartbeatAt }, 'Bridge heartbeat received');
  } catch (err) {
    return next(err);
  }
});

// Private Independent Bank-Alert Settlement Bridge (called ONLY by Admin's own Gmail Script or Android Bridge)
paymentsRouter.post('/independent/bank-alert', async (req, res, next) => {
  try {
    const headerSecret =
      req.get('x-conceptcleared-secret') ||
      (req.get('authorization')?.startsWith('Bearer ') ? req.get('authorization')!.slice(7) : '') ||
      '';
    if (!headerSecret) {
      return next(Errors.forbidden('ConceptCleared independent bridge secret header is required.'));
    }

    const body = (req.body ?? {}) as { title?: unknown; text?: unknown; message?: unknown; source?: unknown };
    const title = typeof body.title === 'string' ? body.title.slice(0, 300) : undefined;
    const rawText =
      typeof body.text === 'string'
        ? body.text
        : typeof body.message === 'string'
          ? body.message
          : '';
    if (!rawText.trim()) {
      return next(Errors.badRequest('Bank alert text is required.'));
    }

    const source = typeof body.source === 'string' ? body.source.slice(0, 60) : 'BANK_ALERT_BRIDGE';
    const result = await processIndependentBankAlert({
      receivedSecret: headerSecret,
      title,
      text: rawText.slice(0, 4000),
      source,
    });
    void recordIndependentBridgeHeartbeat(source);

    return sendSuccess(res, result, result.matched ? 'Payment matched and unlocked' : 'Bank alert processed');
  } catch (err) {
    return next(err);
  }
});

// Optional signed generic settlement webhook
paymentsRouter.post('/webhook', async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return next(Errors.badRequest('Payment settlement webhook must use application/json.'));
    }
    const signature = req.get('x-payment-signature');
    if (!signature) return next(Errors.badRequest('Payment settlement signature is required.'));

    await processPaymentSettlementWebhook({ rawBody: req.body, signature });
    return sendSuccess(res, { processed: true }, 'Payment settlement processed');
  } catch (err) {
    return next(err);
  }
});

paymentsRouter.get('/history', requireAuth, async (req, res, next) => {
  try {
    const { data, error } = await supabaseAdmin
      .from('payment_orders')
      .select('id, order_number, final_amount_inr, status, utr_number, expires_at, created_at, products(title, product_type)')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
