-- Migration 003: Notes, Supabase Storage Metadata, Commerce, Manual UPI & Entitlements

CREATE TABLE public.storage_objects (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider TEXT NOT NULL DEFAULT 'SUPABASE_STORAGE' CHECK (provider IN ('SUPABASE_STORAGE')),
  bucket_name TEXT NOT NULL,
  object_key TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'application/pdf',
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0),
  sha256_hash TEXT NOT NULL,
  is_private BOOLEAN NOT NULL DEFAULT TRUE,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  retention_expires_at TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(provider, bucket_name, object_key)
);

CREATE INDEX idx_storage_objects_retention ON public.storage_objects(retention_expires_at) WHERE deleted_at IS NULL;

CREATE TABLE public.notes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NULL,
  programme_id UUID NOT NULL REFERENCES public.academic_programmes(id) ON DELETE RESTRICT,
  subject_id UUID NOT NULL REFERENCES public.subjects(id) ON DELETE RESTRICT,
  chapter_id UUID REFERENCES public.chapters(id) ON DELETE SET NULL,
  topic_id UUID REFERENCES public.topics(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  summary TEXT,
  is_free BOOLEAN NOT NULL DEFAULT FALSE,
  access_mode TEXT NOT NULL DEFAULT 'WATERMARKED_DOWNLOAD' CHECK (access_mode IN ('VIEW_ONLY', 'WATERMARKED_DOWNLOAD')),
  page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count >= 1),
  current_version INTEGER NOT NULL DEFAULT 1,
  preview_object_key TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notes_programme_subject ON public.notes(programme_id, subject_id, status);
CREATE TRIGGER trg_notes_updated_at BEFORE UPDATE ON public.notes FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.note_versions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL CHECK (version_number >= 1),
  storage_object_id UUID REFERENCES public.storage_objects(id) ON DELETE RESTRICT,
  storage_object_key TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
  page_count INTEGER NOT NULL DEFAULT 1 CHECK (page_count >= 1),
  changelog TEXT,
  uploaded_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(note_id, version_number)
);

CREATE TABLE public.note_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  active_version_id UUID NOT NULL REFERENCES public.note_versions(id) ON DELETE RESTRICT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(note_id)
);

CREATE TABLE public.generated_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL,
  note_id UUID NOT NULL REFERENCES public.notes(id) ON DELETE CASCADE,
  note_version_id UUID NOT NULL REFERENCES public.note_versions(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  storage_object_id UUID REFERENCES public.storage_objects(id) ON DELETE SET NULL,
  supabase_object_path TEXT NOT NULL,
  sha256_hash TEXT NOT NULL,
  watermark_text TEXT NOT NULL,
  is_encrypted BOOLEAN NOT NULL DEFAULT TRUE,
  download_count INTEGER NOT NULL DEFAULT 0,
  last_downloaded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL,
  purged_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(purchase_id, note_id, note_version_id)
);

CREATE INDEX idx_generated_files_user ON public.generated_files(user_id);
CREATE INDEX idx_generated_files_expires ON public.generated_files(expires_at) WHERE purged_at IS NULL;

-- Products & Pricing
CREATE TABLE public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_type TEXT NOT NULL CHECK (product_type IN ('NOTE', 'COURSE', 'TEST_SERIES', 'BUNDLE')),
  reference_id UUID NOT NULL,
  programme_id UUID REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  batch_id UUID REFERENCES public.academic_batches(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  description TEXT,
  price_inr NUMERIC(10,2) NOT NULL CHECK (price_inr >= 0),
  mrp_inr NUMERIC(10,2) NOT NULL CHECK (mrp_inr >= price_inr),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(product_type, reference_id)
);

CREATE INDEX idx_products_type_active ON public.products(product_type, is_active);

CREATE TABLE public.product_prices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  price_inr NUMERIC(10,2) NOT NULL CHECK (price_inr >= 0),
  mrp_inr NUMERIC(10,2) NOT NULL CHECK (mrp_inr >= price_inr),
  effective_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  effective_until TIMESTAMPTZ,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL
);

CREATE TABLE public.coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('FLAT', 'PERCENT')),
  discount_value NUMERIC(10,2) NOT NULL CHECK (discount_value > 0),
  max_discount_inr NUMERIC(10,2),
  min_order_inr NUMERIC(10,2) NOT NULL DEFAULT 0,
  usage_limit INTEGER CHECK (usage_limit IS NULL OR usage_limit > 0),
  used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  valid_until TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Manual UPI Payment Orders
CREATE TABLE public.payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  coupon_id UUID REFERENCES public.coupons(id) ON DELETE SET NULL,
  base_amount_inr NUMERIC(10,2) NOT NULL CHECK (base_amount_inr >= 0),
  discount_amount_inr NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (discount_amount_inr >= 0),
  final_amount_inr NUMERIC(10,2) NOT NULL CHECK (final_amount_inr >= 0),
  merchant_upi_id TEXT NOT NULL,
  merchant_name TEXT NOT NULL,
  upi_uri TEXT NOT NULL,
  utr_number TEXT,
  payer_vpa TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_PAYMENT' CHECK (
    status IN ('PENDING_PAYMENT', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'EXPIRED', 'REFUNDED')
  ),
  rejection_reason TEXT,
  submitted_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Prevent duplicate UTR across active/approved/under-review orders
CREATE UNIQUE INDEX uq_payment_orders_utr_active
  ON public.payment_orders(upper(trim(utr_number)))
  WHERE utr_number IS NOT NULL AND status IN ('UNDER_REVIEW', 'APPROVED');

CREATE INDEX idx_payment_orders_user ON public.payment_orders(user_id, created_at DESC);
CREATE INDEX idx_payment_orders_status ON public.payment_orders(status, created_at DESC);
CREATE TRIGGER trg_payment_orders_updated_at BEFORE UPDATE ON public.payment_orders FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.payment_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  verified_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'REJECTED')),
  bank_reference_matched BOOLEAN NOT NULL DEFAULT FALSE,
  verified_amount_inr NUMERIC(10,2) NOT NULL,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_code TEXT NOT NULL UNIQUE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  payment_order_id UUID NOT NULL UNIQUE REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  amount_paid_inr NUMERIC(10,2) NOT NULL CHECK (amount_paid_inr >= 0),
  purchased_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_purchases_user ON public.purchases(user_id, purchased_at DESC);

CREATE TABLE public.entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  product_type TEXT NOT NULL CHECK (product_type IN ('NOTE', 'COURSE', 'TEST_SERIES', 'BUNDLE')),
  reference_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'EXPIRED', 'REVOKED')),
  starts_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  revoked_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_entitlements_user_active ON public.entitlements(user_id, product_type, reference_id, status, expires_at);
CREATE TRIGGER trg_entitlements_updated_at BEFORE UPDATE ON public.entitlements FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.refunds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_id UUID NOT NULL REFERENCES public.purchases(id) ON DELETE RESTRICT,
  payment_order_id UUID NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  refund_amount_inr NUMERIC(10,2) NOT NULL CHECK (refund_amount_inr > 0),
  upi_refund_utr TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'INITIATED' CHECK (status IN ('INITIATED', 'COMPLETED', 'FAILED')),
  processed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);
