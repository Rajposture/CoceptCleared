-- Migration 007: ACID Transactional PostgreSQL Procedures

-- 1. Atomic Manual UPI Payment Approval -> Purchase -> Batch-Aligned Entitlement -> Audit Log -> Notification
CREATE OR REPLACE FUNCTION public.verify_payment_and_grant_entitlement(
  p_order_id UUID,
  p_admin_id UUID,
  p_verified_amount NUMERIC,
  p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_product public.products%ROWTYPE;
  v_programme public.academic_programmes%ROWTYPE;
  v_batch public.academic_batches%ROWTYPE;
  v_purchase_id UUID;
  v_purchase_code TEXT;
  v_entitlement_id UUID;
  v_expires_at TIMESTAMPTZ;
BEGIN
  -- Verify actor is active ADMIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_admin_id AND role = 'ADMIN' AND status = 'ACTIVE') THEN
    RAISE EXCEPTION 'Only an active ADMIN can verify payments';
  END IF;

  -- Lock payment order row
  SELECT * INTO v_order FROM public.payment_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order not found';
  END IF;

  IF v_order.status <> 'UNDER_REVIEW' THEN
    RAISE EXCEPTION 'Payment order cannot be verified from status %', v_order.status;
  END IF;

  IF v_order.utr_number IS NULL OR char_length(trim(v_order.utr_number)) < 6 THEN
    RAISE EXCEPTION 'Valid UTR/reference number is required before approval';
  END IF;

  IF p_verified_amount <> v_order.final_amount_inr THEN
    RAISE EXCEPTION 'Verified amount (%) does not match order amount (%)', p_verified_amount, v_order.final_amount_inr;
  END IF;

  SELECT * INTO v_product FROM public.products WHERE id = v_order.product_id;

  -- Compute batch-aligned expiry timestamp (prefer batch end date; fallback to programme validity days)
  IF v_product.batch_id IS NOT NULL THEN
    SELECT * INTO v_batch FROM public.academic_batches WHERE id = v_product.batch_id;
    v_expires_at := v_batch.ends_at;
  ELSIF v_product.programme_id IS NOT NULL THEN
    SELECT * INTO v_programme FROM public.academic_programmes WHERE id = v_product.programme_id;
    v_expires_at := NOW() + make_interval(days => COALESCE(v_programme.default_validity_days, 365));
  ELSE
    v_expires_at := NOW() + INTERVAL '365 days';
  END IF;

  -- Mark order approved
  UPDATE public.payment_orders
  SET status = 'APPROVED',
      verified_at = NOW()
  WHERE id = p_order_id;

  -- Record verification log
  INSERT INTO public.payment_verifications (
    payment_order_id, verified_by, decision, bank_reference_matched, verified_amount_inr, notes
  ) VALUES (
    p_order_id, p_admin_id, 'APPROVED', TRUE, p_verified_amount, p_notes
  );

  -- Increment coupon usage if applicable
  IF v_order.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count = used_count + 1 WHERE id = v_order.coupon_id;
  END IF;

  -- Create purchase record
  v_purchase_code := 'PUR-' || to_char(NOW(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  INSERT INTO public.purchases (
    purchase_code, user_id, product_id, payment_order_id, amount_paid_inr
  ) VALUES (
    v_purchase_code, v_order.user_id, v_order.product_id, p_order_id, v_order.final_amount_inr
  ) RETURNING id INTO v_purchase_id;

  -- Activate entitlement
  INSERT INTO public.entitlements (
    user_id, purchase_id, product_id, product_type, reference_id, status, starts_at, expires_at
  ) VALUES (
    v_order.user_id, v_purchase_id, v_order.product_id, v_product.product_type, v_product.reference_id, 'ACTIVE', NOW(), v_expires_at
  ) RETURNING id INTO v_entitlement_id;

  -- If product is a COURSE, upsert enrollment
  IF v_product.product_type = 'COURSE' THEN
    INSERT INTO public.enrollments (user_id, course_id, entitlement_id, status, expires_at)
    VALUES (v_order.user_id, v_product.reference_id, v_entitlement_id, 'ACTIVE', v_expires_at)
    ON CONFLICT (user_id, course_id) DO UPDATE
      SET entitlement_id = EXCLUDED.entitlement_id,
          status = 'ACTIVE',
          expires_at = GREATEST(public.enrollments.expires_at, EXCLUDED.expires_at);
  END IF;

  -- Queue individualized PDF generation if product is a NOTE
  IF v_product.product_type = 'NOTE' THEN
    INSERT INTO public.background_jobs (job_type, idempotency_key, payload)
    VALUES (
      'GENERATE_WATERMARKED_PDF',
      'pdf-gen-' || v_purchase_id::text,
      jsonb_build_object('purchaseId', v_purchase_id, 'noteId', v_product.reference_id, 'userId', v_order.user_id)
    ) ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  -- Audit log
  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
  VALUES (
    p_admin_id, 'ADMIN', 'PAYMENT_VERIFIED_AND_ACTIVATED', 'PAYMENT_ORDER', p_order_id::text,
    jsonb_build_object('purchaseId', v_purchase_id, 'entitlementId', v_entitlement_id, 'utr', v_order.utr_number, 'amount', p_verified_amount)
  );

  -- In-app notification
  INSERT INTO public.notifications (user_id, category, title, message, action_url)
  VALUES (
    v_order.user_id,
    'PAYMENT',
    'Payment Approved & Access Activated',
    'Your payment for ' || v_product.title || ' (Order ' || v_order.order_number || ') has been verified.',
    '/dashboard'
  );

  RETURN jsonb_build_object(
    'purchaseId', v_purchase_id,
    'purchaseCode', v_purchase_code,
    'entitlementId', v_entitlement_id,
    'expiresAt', v_expires_at
  );
END;
$$;

-- 2. Maintenance Sweep (Expired entitlements, stale sessions, temp files)
CREATE OR REPLACE FUNCTION public.run_maintenance_jobs()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_expired_entitlements INTEGER := 0;
  v_expired_enrollments INTEGER := 0;
  v_expired_orders INTEGER := 0;
BEGIN
  UPDATE public.entitlements
  SET status = 'EXPIRED'
  WHERE status = 'ACTIVE' AND expires_at <= NOW();
  GET DIAGNOSTICS v_expired_entitlements = ROW_COUNT;

  UPDATE public.enrollments
  SET status = 'EXPIRED'
  WHERE status = 'ACTIVE' AND expires_at <= NOW();
  GET DIAGNOSTICS v_expired_enrollments = ROW_COUNT;

  UPDATE public.payment_orders
  SET status = 'EXPIRED'
  WHERE status = 'PENDING_PAYMENT' AND expires_at <= NOW();
  GET DIAGNOSTICS v_expired_orders = ROW_COUNT;

  RETURN jsonb_build_object(
    'expiredEntitlements', v_expired_entitlements,
    'expiredEnrollments', v_expired_enrollments,
    'expiredOrders', v_expired_orders,
    'ranAt', NOW()
  );
END;
$$;
