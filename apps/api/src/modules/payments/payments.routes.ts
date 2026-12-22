import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { paymentSubmitRateLimiter } from '../../middleware/rateLimit';
import { createPaymentOrderSchema, submitUtrSchema } from '../../validators/payments.schema';
import {
  createManualUpiOrder,
  isCashfreeOrderRow,
  processCashfreeWebhook,
  submitOrderUtr,
  verifyGatewayOrderPayment,
} from '../../services/payment.service';
import { processPaymentSettlementWebhook } from '../../services/payment-webhook.service';
import { supabaseAdmin } from '../../config/supabase';
import { sendSuccess } from '../../utils/response';
import { Errors } from '../../utils/errors';
import { assertValidUuid } from '../../utils/sanitize';

export const paymentsRouter = Router();

paymentsRouter.post('/orders', requireAuth, validateBody(createPaymentOrderSchema), async (req, res, next) => {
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
        amountInr: Number(order.final_amount_inr),
        status: order.status,
        gatewayMode: order.gatewayMode,
        paymentUrl: order.paymentUrl,
      },
      'UPI payment order created',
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

    const isGateway = isCashfreeOrderRow(order);

    return sendSuccess(res, {
      orderId: order.id,
      orderNumber: order.order_number,
      amountInr: Number(order.final_amount_inr),
      merchantUpiId: order.merchant_upi_id,
      merchantName: order.merchant_name,
      upiUri: isGateway ? null : order.upi_uri,
      paymentUrl: isGateway ? order.upi_uri : null,
      gatewayMode: isGateway ? 'CASHFREE' : 'DIRECT_UPI',
      status: order.status,
      expiresAt: order.expires_at,
      purchaseId,
      product: order.products,
    });
  } catch (err) {
    return next(err);
  }
});

// Authoritative post-payment verification endpoint (called automatically when UPI redirects back to the app)
paymentsRouter.post('/orders/:id/verify', requireAuth, async (req, res, next) => {
  try {
    const orderId = assertValidUuid(req.params.id, 'order ID');
    const result = await verifyGatewayOrderPayment({
      orderId,
      userId: req.user!.id,
    });
    return sendSuccess(
      res,
      result,
      result.verified ? 'Payment verified! Unlocking your content now.' : 'Payment has not completed yet.'
    );
  } catch (err) {
    return next(err);
  }
});

// Direct UPI UTR confirmation (used ONLY for Direct UPI fallback orders when Cashfree is not configured)
paymentsRouter.post(
  '/orders/:id/submit',
  requireAuth,
  paymentSubmitRateLimiter,
  validateBody(submitUtrSchema),
  async (req, res, next) => {
    try {
      const orderId = assertValidUuid(req.params.id, 'order ID');
      const activated = await submitOrderUtr({
        orderId,
        userId: req.user!.id,
        utrNumber: req.body.utrNumber,
        payerVpa: req.body.payerVpa || undefined,
      });
      return sendSuccess(
        res,
        activated,
        'Payment confirmed! Your study material is unlocked immediately.'
      );
    } catch (err) {
      return next(err);
    }
  }
);

// Signed Cashfree UPI webhook (server-to-server automatic unlock even if student closes tab right after paying)
paymentsRouter.post('/webhooks/cashfree', async (req, res, next) => {
  try {
    if (!Buffer.isBuffer(req.body)) {
      return next(Errors.badRequest('Cashfree webhook must use application/json.'));
    }
    const signature = req.get('x-webhook-signature') || '';
    const timestamp = req.get('x-webhook-timestamp') || '';
    if (!signature || !timestamp) {
      return next(Errors.badRequest('Cashfree webhook signature headers are required.'));
    }

    const result = await processCashfreeWebhook({
      rawBody: req.body,
      timestamp,
      signature,
    });
    return sendSuccess(res, result, 'Cashfree webhook processed');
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
      .select('id, order_number, final_amount_inr, status, utr_number, created_at, products(title, product_type)')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    if (error) return next(error);
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
