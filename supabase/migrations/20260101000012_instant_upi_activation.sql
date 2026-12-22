-- Migration 012: Atomically activate student access when a valid UPI UTR is submitted.
-- Bank settlement is not verified by this flow; access is granted from the student's UTR claim.

CREATE OR REPLACE FUNCTION public.activate_upi_payment(
  p_order_id UUID,
  p_user_id UUID,
  p_utr_number TEXT,
  p_payer_vpa TEXT DEFAULT NULL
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
  v_was_pending BOOLEAN;
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = p_user_id
      AND status = 'ACTIVE'
      AND role IN ('STUDENT', 'ADMIN')
  ) THEN
    RAISE EXCEPTION 'An active account is required to activate payment';
  END IF;

  IF p_utr_number IS NULL OR p_utr_number !~ '^[A-Z0-9]{12,30}$'
     OR length(regexp_replace(p_utr_number, '[^0-9]', '', 'g')) < 8 THEN
    RAISE EXCEPTION 'A valid UPI UTR reference number is required';
  END IF;

  SELECT * INTO v_order
  FROM public.payment_orders
  WHERE id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment order not found';
  END IF;
  IF v_order.user_id <> p_user_id THEN
    RAISE EXCEPTION 'You cannot submit payment details for another student order';
  END IF;

  v_was_pending := v_order.status = 'PENDING_PAYMENT';
  IF v_was_pending AND v_order.expires_at <= NOW() THEN
    RAISE EXCEPTION 'This payment order has expired. Please create a new order.';
  END IF;
  IF NOT v_was_pending AND NOT (
    v_order.status = 'APPROVED' AND v_order.utr_number IS NOT DISTINCT FROM p_utr_number
  ) THEN
    RAISE EXCEPTION 'Payment order cannot be activated from status %', v_order.status;
  END IF;

  SELECT * INTO v_product
  FROM public.products
  WHERE id = v_order.product_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Purchased product is unavailable';
  END IF;

  IF v_product.batch_id IS NOT NULL THEN
    SELECT * INTO v_batch
    FROM public.academic_batches
    WHERE id = v_product.batch_id;
    v_expires_at := v_batch.ends_at;
  END IF;
  IF v_expires_at IS NULL AND v_product.programme_id IS NOT NULL THEN
    SELECT * INTO v_programme
    FROM public.academic_programmes
    WHERE id = v_product.programme_id;
    v_expires_at := NOW() + make_interval(days => COALESCE(v_programme.default_validity_days, 365));
  END IF;
  v_expires_at := COALESCE(v_expires_at, NOW() + INTERVAL '365 days');

  IF v_was_pending THEN
    UPDATE public.payment_orders
    SET utr_number = p_utr_number,
        payer_vpa = p_payer_vpa,
        status = 'APPROVED',
        submitted_at = NOW(),
        verified_at = NULL
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    IF v_order.coupon_id IS NOT NULL THEN
      UPDATE public.coupons
      SET used_count = used_count + 1
      WHERE id = v_order.coupon_id;
    END IF;
  END IF;

  INSERT INTO public.purchases (
    purchase_code, user_id, product_id, payment_order_id, amount_paid_inr
  ) VALUES (
    'PUR-' || to_char(NOW(), 'YYYYMMDD') || '-' ||
      upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    v_order.user_id,
    v_order.product_id,
    v_order.id,
    v_order.final_amount_inr
  )
  ON CONFLICT (payment_order_id) DO UPDATE
    SET payment_order_id = EXCLUDED.payment_order_id
  RETURNING id, purchase_code INTO v_purchase_id, v_purchase_code;

  SELECT id INTO v_entitlement_id
  FROM public.entitlements
  WHERE purchase_id = v_purchase_id
  ORDER BY created_at
  LIMIT 1
  FOR UPDATE;

  IF v_entitlement_id IS NULL THEN
    INSERT INTO public.entitlements (
      user_id, purchase_id, product_id, product_type, reference_id, status, starts_at, expires_at
    ) VALUES (
      v_order.user_id,
      v_purchase_id,
      v_order.product_id,
      v_product.product_type,
      v_product.reference_id,
      'ACTIVE',
      NOW(),
      v_expires_at
    )
    RETURNING id INTO v_entitlement_id;
  END IF;

  IF v_product.product_type = 'COURSE' THEN
    INSERT INTO public.enrollments (user_id, course_id, entitlement_id, status, expires_at)
    VALUES (v_order.user_id, v_product.reference_id, v_entitlement_id, 'ACTIVE', v_expires_at)
    ON CONFLICT (user_id, course_id) DO UPDATE
    SET entitlement_id = EXCLUDED.entitlement_id,
        status = 'ACTIVE',
        expires_at = GREATEST(public.enrollments.expires_at, EXCLUDED.expires_at);
  END IF;

  IF v_product.product_type = 'NOTE' THEN
    INSERT INTO public.background_jobs (job_type, idempotency_key, payload)
    VALUES (
      'GENERATE_WATERMARKED_PDF',
      'pdf-gen-' || v_purchase_id::text,
      jsonb_build_object('purchaseId', v_purchase_id, 'noteId', v_product.reference_id, 'userId', v_order.user_id)
    )
    ON CONFLICT (idempotency_key) DO NOTHING;
  END IF;

  IF v_was_pending THEN
    INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata)
    VALUES (
      p_user_id,
      'STUDENT',
      'PAYMENT_INSTANTLY_ACTIVATED',
      'PAYMENT_ORDER',
      v_order.id::text,
      jsonb_build_object(
        'orderNumber', v_order.order_number,
        'utrNumber', p_utr_number,
        'purchaseId', v_purchase_id,
        'entitlementId', v_entitlement_id,
        'amount', v_order.final_amount_inr
      )
    );

    INSERT INTO public.notifications (user_id, category, title, message, action_url)
    VALUES (
      v_order.user_id,
      'PAYMENT',
      'Access Activated',
      'Access to ' || v_product.title || ' (Order ' || v_order.order_number || ') was activated after UTR submission.',
      CASE
        WHEN v_product.product_type = 'NOTE' THEN '/viewer/' || v_purchase_id::text
        WHEN v_product.product_type = 'COURSE' THEN '/courses/' || v_product.reference_id::text
        ELSE '/dashboard'
      END
    );
  END IF;

  RETURN to_jsonb(v_order) || jsonb_build_object(
    'purchaseId', v_purchase_id,
    'purchaseCode', v_purchase_code,
    'entitlementId', v_entitlement_id,
    'expiresAt', v_expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.activate_upi_payment(UUID, UUID, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.activate_upi_payment(UUID, UUID, TEXT, TEXT) TO service_role;
