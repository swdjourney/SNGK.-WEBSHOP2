-- ==========================================================================
-- SNGK. — WEBSHOP2 Payment Validation Hardening v5
-- 1. Audit log 2 admin (verified_by, verified_at, reject_reason) di orders & po_orders
-- 2. Batas waktu nyata (expires_at) + RPC auto-expire invoice lewat batas bayar
-- 3. RPC verify_order_payment (atomic approve + potong stok / reject + alasan)
-- 4. Upgrade attach_payment_proof (dukung UPLOAD ULANG saat status REJECTED)
-- 5. Upgrade track_order (kembalikan reject_reason & expires_at)
-- 6. RPC get_unique_payment_code (mencegah kode unik bentrok di hari yang sama)
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- ==========================================================================

-- 1. KOLOM AUDIT & EXPIRY
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ;

ALTER TABLE public.po_orders
  ADD COLUMN IF NOT EXISTS verified_by TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reject_reason TEXT NOT NULL DEFAULT '';

-- 2. RPC ANTI-BENTROK KODE UNIK (3 digit 101..989)
CREATE OR REPLACE FUNCTION public.get_unique_payment_code(p_base_amount INTEGER)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_code INT;
  v_try INT := 0;
BEGIN
  LOOP
    v_try := v_try + 1;
    v_code := 101 + floor(random() * 888)::int;
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.orders
      WHERE status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
        AND total = (GREATEST(0, COALESCE(p_base_amount, 0)) + v_code)
        AND created_at >= (now() - interval '48 hours')
    ) OR v_try >= 25;
  END LOOP;
  RETURN v_code;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_unique_payment_code(INTEGER) TO anon, authenticated;

-- 3. UPGRADE ATTACH_PAYMENT_PROOF (izinkan upload ulang saat REJECTED, tolak EXPIRED)
CREATE OR REPLACE FUNCTION public.attach_payment_proof(
  p_code TEXT,
  p_proof_path TEXT,
  p_method TEXT DEFAULT 'TRANSFER'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
BEGIN
  IF char_length(trim(COALESCE(p_code, ''))) < 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode invoice tidak valid');
  END IF;
  IF char_length(trim(COALESCE(p_proof_path, ''))) < 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'File bukti bayar tidak valid');
  END IF;

  SELECT * INTO v_order
  FROM public.orders
  WHERE upper(code) = upper(trim(p_code))
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invoice tidak ditemukan');
  END IF;

  IF v_order.status = 'EXPIRED' OR (v_order.status = 'WAITING PAYMENT' AND v_order.expires_at IS NOT NULL AND v_order.expires_at < now()) THEN
    UPDATE public.orders SET status = 'EXPIRED' WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', false, 'error', 'Batas waktu pembayaran invoice sudah berakhir (EXPIRED)');
  END IF;

  IF v_order.status NOT IN ('PENDING WA', 'UNPAID', 'WAITING PAYMENT', 'WAITING VERIFY', 'REJECTED') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invoice sudah diproses dan tidak bisa upload ulang');
  END IF;

  UPDATE public.orders
  SET
    payment_proof_path = trim(p_proof_path),
    payment_method = upper(COALESCE(NULLIF(trim(p_method), ''), payment_method)),
    status = 'WAITING VERIFY',
    reject_reason = ''
  WHERE id = v_order.id;

  RETURN jsonb_build_object('ok', true, 'id', v_order.id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.attach_payment_proof(TEXT, TEXT, TEXT) TO anon, authenticated;

-- 4. RPC VERIFY_ORDER_PAYMENT (Atomic Approve+Deduct / Reject+Reason + Audit Log)
CREATE OR REPLACE FUNCTION public.verify_order_payment(
  p_order_id BIGINT,
  p_action TEXT,
  p_reason TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT;
  v_order RECORD;
  v_stock_res JSONB;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin only';
  END IF;

  SELECT COALESCE(email, auth.uid()::text) INTO v_email
  FROM auth.users WHERE id = auth.uid();

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order tidak ditemukan');
  END IF;

  IF p_action = 'approve' THEN
    IF NOT v_order.stock_deducted THEN
      SELECT public.adjust_order_stock(p_order_id, 'deduct') INTO v_stock_res;
      IF COALESCE((v_stock_res->>'ok')::boolean, false) = false THEN
        RETURN v_stock_res;
      END IF;
    END IF;

    UPDATE public.orders
    SET
      status = 'CONFIRMED',
      reject_reason = '',
      verified_by = v_email,
      verified_at = now()
    WHERE id = p_order_id;

    RETURN jsonb_build_object('ok', true, 'status', 'CONFIRMED', 'verified_by', v_email);
  ELSIF p_action = 'reject' THEN
    IF char_length(trim(COALESCE(p_reason, ''))) < 3 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Alasan penolakan wajib diisi minimal 3 karakter');
    END IF;

    UPDATE public.orders
    SET
      status = 'REJECTED',
      reject_reason = trim(p_reason),
      verified_by = v_email,
      verified_at = now()
    WHERE id = p_order_id;

    RETURN jsonb_build_object('ok', true, 'status', 'REJECTED', 'verified_by', v_email);
  END IF;

  RETURN jsonb_build_object('ok', false, 'error', 'Aksi tidak dikenal');
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_order_payment(BIGINT, TEXT, TEXT) TO authenticated;

-- 5. RPC AUTO-EXPIRE INVOICE LEWAT BATAS WAKTU
CREATE OR REPLACE FUNCTION public.expire_stale_orders()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INT := 0;
BEGIN
  IF NOT public.is_admin() THEN
    RETURN 0;
  END IF;
  UPDATE public.orders
  SET status = 'EXPIRED'
  WHERE status = 'WAITING PAYMENT'
    AND expires_at IS NOT NULL
    AND expires_at < now();
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.expire_stale_orders() TO authenticated;

-- 6. UPGRADE TRACK_ORDER (sertakan reject_reason & expires_at)
DROP FUNCTION IF EXISTS public.track_order(TEXT);

CREATE OR REPLACE FUNCTION public.track_order(p_code TEXT)
RETURNS TABLE (
  code TEXT,
  order_type TEXT,
  title TEXT,
  status TEXT,
  courier TEXT,
  tracking_no TEXT,
  total INTEGER,
  reject_reason TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  (
    SELECT
      o.code,
      'ORDER'::TEXT AS order_type,
      'Regular Order'::TEXT AS title,
      o.status,
      o.courier,
      o.tracking_no,
      o.total,
      o.reject_reason,
      o.expires_at,
      o.created_at
    FROM public.orders o
    WHERE upper(o.code) = upper(trim(p_code))
    LIMIT 1
  )
  UNION ALL
  (
    SELECT
      po.code,
      'PO'::TEXT AS order_type,
      po.product_title AS title,
      po.status,
      po.courier,
      po.tracking_no,
      po.total,
      po.reject_reason,
      NULL::TIMESTAMPTZ AS expires_at,
      po.created_at
    FROM public.po_orders po
    WHERE upper(po.code) = upper(trim(p_code))
    LIMIT 1
  )
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.track_order(TEXT) TO anon, authenticated;

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
