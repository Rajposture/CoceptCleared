import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { validateBody } from '../../middleware/validate';
import { paymentSubmitRateLimiter } from '../../middleware/rateLimit';
import { createPaymentOrderSchema, submitUtrSchema } from '../../validators/payments.schema';
import { createManualUpiOrder, submitOrderUtr } from '../../services/payment.service';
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
    return sendSuccess(res, order, 'UPI payment order created', 201);
  } catch (err) {
    return next(err);
  }
});

paymentsRouter.get('/orders/:id/qr', requireAuth, async (req, res, next) => {
  try {
    const orderId = assertValidUuid(req.params.id, 'order ID');
    const { data: order } = await supabaseAdmin
      .from('payment_orders')
      .select('*, products(id, title, product_type, reference_id)')
      .eq('id', orderId)
      .single();

    if (!order) return next(Errors.notFound('Order not found'));
    if (order.user_id !== req.user!.id && req.user!.role !== 'ADMIN') {
      return next(Errors.forbidden());
    }

    let purchaseId: string | null = null;
    if (order.status === 'APPROVED') {
      const { data: purchase } = await supabaseAdmin
        .from('purchases')
        .select('id')
        .eq('payment_order_id', order.id)
        .maybeSingle();
      purchaseId = purchase?.id ?? null;
    }

    return sendSuccess(res, {
      orderId: order.id,
      orderNumber: order.order_number,
      amountInr: order.final_amount_inr,
      merchantUpiId: order.merchant_upi_id,
      merchantName: order.merchant_name,
      upiUri: order.upi_uri,
      status: order.status,
      expiresAt: order.expires_at,
      purchaseId,
      product: order.products,
    });
  } catch (err) {
    return next(err);
  }
});

paymentsRouter.post(
  '/orders/:id/submit',
  requireAuth,
  paymentSubmitRateLimiter,
  validateBody(submitUtrSchema),
  async (req, res, next) => {
    try {
      const orderId = assertValidUuid(req.params.id, 'order ID');
      const updated = await submitOrderUtr({
        orderId,
        userId: req.user!.id,
        utrNumber: req.body.utrNumber,
        payerVpa: req.body.payerVpa || undefined,
      });
      return sendSuccess(
        res,
        updated,
        updated.status === 'UNDER_REVIEW'
          ? 'UTR submitted and queued for quick Admin verification.'
          : 'Payment confirmed! Your study material is now unlocked.'
      );
    } catch (err) {
      return next(err);
    }
  }
);

paymentsRouter.get('/history', requireAuth, async (req, res, next) => {
  try {
    const { data } = await supabaseAdmin
      .from('payment_orders')
      .select('*, products(title, product_type)')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false });
    return sendSuccess(res, data ?? []);
  } catch (err) {
    return next(err);
  }
});
