-- ==========================================================================
-- SNGK. — WEBSHOP2 Payment Upgrade v3 (Opsi B: On-Site Bank/QRIS + Bukti)
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent). Tidak merusak data yang sudah ada.
-- ==========================================================================

-- 1. INFO REKENING, QRIS & KODE UNIK DI STORE_SETTINGS
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS bank_name TEXT NOT NULL DEFAULT 'BCA',
  ADD COLUMN IF NOT EXISTS bank_account_no TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_account_holder TEXT NOT NULL DEFAULT 'SNGK. Official',
  ADD COLUMN IF NOT EXISTS qris_image_url TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS use_unique_code BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS payment_deadline_hours INTEGER NOT NULL DEFAULT 24,
  ADD COLUMN IF NOT EXISTS payment_note TEXT NOT NULL DEFAULT 'Transfer sesuai nominal hingga 3 digit terakhir agar verifikasi mutasi cepat & akurat.';

-- 2. METODE BAYAR, KODE UNIK & PATH BUKTI BAYAR PRIVAT DI ORDERS
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'TRANSFER',
  ADD COLUMN IF NOT EXISTS unique_code INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS payment_proof_path TEXT NOT NULL DEFAULT '';

-- 3. SAFE RPC: Pembeli menempelkan path bukti transfer ke invoice miliknya sendiri
--    (Tanpa membuka izin UPDATE umum pada tabel orders!)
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
  v_id BIGINT;
BEGIN
  IF char_length(trim(COALESCE(p_code, ''))) < 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kode invoice tidak valid');
  END IF;
  IF char_length(trim(COALESCE(p_proof_path, ''))) < 4 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'File bukti bayar tidak valid');
  END IF;

  UPDATE public.orders
  SET
    payment_proof_path = trim(p_proof_path),
    payment_method = upper(COALESCE(NULLIF(trim(p_method), ''), payment_method)),
    status = CASE
      WHEN status IN ('PENDING WA', 'UNPAID', 'WAITING PAYMENT') THEN 'WAITING VERIFY'
      ELSE status
    END
  WHERE upper(code) = upper(trim(p_code))
    AND status IN ('PENDING WA', 'UNPAID', 'WAITING PAYMENT', 'WAITING VERIFY')
  RETURNING id INTO v_id;

  IF v_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Invoice tidak ditemukan atau sudah diproses');
  END IF;

  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.attach_payment_proof(TEXT, TEXT, TEXT) TO anon, authenticated;

-- Pastikan bucket privat payment-proofs ada & policy aman
INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-proofs', 'payment-proofs', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Public upload payment proof" ON storage.objects;
CREATE POLICY "Public upload payment proof"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'payment-proofs');

DROP POLICY IF EXISTS "Admin read payment proof" ON storage.objects;
CREATE POLICY "Admin read payment proof"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (bucket_id = 'payment-proofs' AND public.is_admin());

-- Reload schema cache PostgREST agar kolom & RPC langsung dikenali
NOTIFY pgrst, 'reload schema';
