-- ==========================================================================
-- SNGK. — WEBSHOP2 Schema Upgrade v2
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent) di atas schema.sql sebelumnya.
-- ==========================================================================

-- 1. PERLUASAN TABEL PRODUCTS (Stok per ukuran, HPP, Warna Glow, Cutout PNG)
ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS size_stock JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS hpp INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS glow TEXT NOT NULL DEFAULT '#E5DCC5',
  ADD COLUMN IF NOT EXISTS glow_alt TEXT NOT NULL DEFAULT '#C4E4FF',
  ADD COLUMN IF NOT EXISTS is_cutout BOOLEAN NOT NULL DEFAULT false;

-- Isi default size_stock & glow per SKU jika masih kosong
UPDATE public.products SET
  size_stock = CASE
    WHEN size_stock = '{}'::jsonb THEN
      jsonb_build_object(
        'S', GREATEST(1, stock / 5),
        'M', GREATEST(1, stock / 4),
        'L', GREATEST(1, stock - (GREATEST(1, stock / 5) * 2 + GREATEST(1, stock / 4))),
        'XL', GREATEST(0, stock / 5),
        'XXL', 0
      )
    ELSE size_stock
  END,
  hpp = CASE WHEN hpp = 0 THEN CASE WHEN price >= 190000 THEN 110000 ELSE 90000 END ELSE hpp END,
  glow = CASE sku
    WHEN 'SGK-01' THEN '#E5DCC5'
    WHEN 'SGK-02' THEN '#8BC9FF'
    WHEN 'SGK-03' THEN '#E5C99A'
    WHEN 'SGK-04' THEN '#C43E47'
    WHEN 'SGK-05' THEN '#9F84DE'
    WHEN 'SGK-06' THEN '#78B2C2'
    ELSE glow
  END,
  glow_alt = CASE sku
    WHEN 'SGK-01' THEN '#C4E4FF'
    WHEN 'SGK-02' THEN '#DCEFFF'
    WHEN 'SGK-03' THEN '#F5EFE0'
    WHEN 'SGK-04' THEN '#E68A90'
    WHEN 'SGK-05' THEN '#CBBDF2'
    WHEN 'SGK-06' THEN '#B6DCE6'
    ELSE glow_alt
  END;

-- 2. PERLUASAN TABEL STORE_SETTINGS (Drop Status, Shipping Zones, Dynamic FAQ)
ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS drop_status TEXT NOT NULL DEFAULT 'LIVE',
  ADD COLUMN IF NOT EXISTS drop_message TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shipping_zones JSONB NOT NULL DEFAULT '[
    {"id":"jatim","label":"Jawa Timur (Gresik, SBY, Malang)","cost":10000,"eta":"1–2 hari"},
    {"id":"jawa-bali","label":"Jawa Tengah, Jabar, Jabodetabek, Bali","cost":18000,"eta":"2–4 hari"},
    {"id":"luar-jawa","label":"Luar Jawa (Sumatera, Kalimantan, dll.)","cost":35000,"eta":"4–7 hari"}
  ]'::jsonb,
  ADD COLUMN IF NOT EXISTS faqs JSONB NOT NULL DEFAULT '[
    {"q":"Shipping & Delivery","a":"Dikirim dari Gresik, Jawa Timur setiap Senin–Sabtu menggunakan J&T / JNE. Estimasi 1–3 hari kerja Pulau Jawa. Gratis ongkir untuk belanja di atas Rp 500.000."},
    {"q":"Sizing & Exchange","a":"Tukar ukuran tersedia maksimal 2x24 jam setelah barang diterima selama stok masih ada, hangtag utuh, belum dicuci, dan disertai video unboxing."},
    {"q":"Care Guide","a":"Cuci dengan air dingin secara terbalik, hindari pemutih, jangan menyetrika langsung di atas area sablon plastisol discharge."}
  ]'::jsonb;

-- 3. PERLUASAN TABEL ORDERS (Ongkir, Estimasi Total, Flag Auto-Potong Stok)
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS shipping_zone TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS shipping_cost INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN NOT NULL DEFAULT false;

-- 4. TABEL WAITLIST / RESTOCK NOTIFY
CREATE TABLE IF NOT EXISTS public.restock_requests (
  id BIGSERIAL PRIMARY KEY,
  product_sku TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL DEFAULT '',
  requested_size TEXT NOT NULL DEFAULT 'ALL',
  contact TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'WAITING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.restock_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can join waitlist" ON public.restock_requests;
CREATE POLICY "Public can join waitlist"
  ON public.restock_requests FOR INSERT
  TO anon, authenticated
  WITH CHECK (char_length(trim(contact)) >= 5);

DROP POLICY IF EXISTS "Admin read waitlist" ON public.restock_requests;
CREATE POLICY "Admin read waitlist"
  ON public.restock_requests FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin update waitlist" ON public.restock_requests;
CREATE POLICY "Admin update waitlist"
  ON public.restock_requests FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin delete waitlist" ON public.restock_requests;
CREATE POLICY "Admin delete waitlist"
  ON public.restock_requests FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 5. SISTEM OPEN PO (Pre-Order Campaigns + Orders + Private Payment Proofs)
CREATE TABLE IF NOT EXISTS public.po_campaigns (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT 'PO-01',
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT 'assets/ls-ram-skull.jpg',
  image_back TEXT NOT NULL DEFAULT '',
  price INTEGER NOT NULL DEFAULT 185000 CHECK (price >= 0),
  dp_amount INTEGER NOT NULL DEFAULT 0 CHECK (dp_amount >= 0),
  quota INTEGER NOT NULL DEFAULT 50 CHECK (quota >= 0),
  booked INTEGER NOT NULL DEFAULT 0 CHECK (booked >= 0),
  sizes TEXT[] NOT NULL DEFAULT ARRAY['S','M','L','XL','XXL'],
  ends_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '7 days'),
  active BOOLEAN NOT NULL DEFAULT true,
  payment_info TEXT NOT NULL DEFAULT 'Transfer BCA / QRIS (konfirmasi via admin WA)',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.po_campaigns ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read active PO" ON public.po_campaigns;
CREATE POLICY "Public read active PO"
  ON public.po_campaigns FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin manage PO" ON public.po_campaigns;
CREATE POLICY "Admin manage PO"
  ON public.po_campaigns FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE TABLE IF NOT EXISTS public.po_orders (
  id BIGSERIAL PRIMARY KEY,
  campaign_id BIGINT REFERENCES public.po_campaigns(id) ON DELETE SET NULL,
  code TEXT UNIQUE NOT NULL,
  product_title TEXT NOT NULL,
  size TEXT NOT NULL DEFAULT 'L',
  qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 1),
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL,
  payment_proof_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'WAITING VERIFY',
  courier TEXT NOT NULL DEFAULT '',
  tracking_no TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.po_orders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public insert PO order" ON public.po_orders;
CREATE POLICY "Public insert PO order"
  ON public.po_orders FOR INSERT
  TO anon, authenticated
  WITH CHECK (char_length(trim(customer_name)) >= 1 AND qty >= 1);

DROP POLICY IF EXISTS "Admin manage PO orders" ON public.po_orders;
CREATE POLICY "Admin manage PO orders"
  ON public.po_orders FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Private Storage Bucket untuk Bukti Transfer PO (hanya admin yang bisa lihat)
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

DROP POLICY IF EXISTS "Admin delete payment proof" ON storage.objects;
CREATE POLICY "Admin delete payment proof"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'payment-proofs' AND public.is_admin());

-- 6. SAFE RPC: Deduct / Restore Stok per Ukuran (Atomic, khusus Admin!)
CREATE OR REPLACE FUNCTION public.adjust_order_stock(p_order_id BIGINT, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_item JSONB;
  v_prod RECORD;
  v_size TEXT;
  v_qty INT;
  v_cur INT;
  v_new INT;
  v_map JSONB;
  v_total_stock INT;
  v_sign INT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin only';
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order not found');
  END IF;

  IF p_action = 'deduct' AND v_order.stock_deducted THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Stok sudah pernah dipotong untuk pesanan ini');
  END IF;
  IF p_action = 'restore' AND NOT v_order.stock_deducted THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Stok belum dipotong sebelumnya');
  END IF;

  v_sign := CASE WHEN p_action = 'deduct' THEN -1 ELSE 1 END;

  FOR v_item IN SELECT * FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
  LOOP
    SELECT * INTO v_prod FROM public.products WHERE upper(sku) = upper(v_item->>'sku');
    IF FOUND THEN
      v_size := COALESCE(v_item->>'size', 'L');
      v_qty := GREATEST(1, COALESCE((v_item->>'qty')::int, 1));
      v_map := COALESCE(v_prod.size_stock, '{}'::jsonb);

      IF v_map ? v_size THEN
        v_cur := GREATEST(0, COALESCE((v_map->>v_size)::int, 0));
        v_new := GREATEST(0, v_cur + (v_sign * v_qty));
        v_map := jsonb_set(v_map, ARRAY[v_size], to_jsonb(v_new), true);
        SELECT COALESCE(SUM(value::int), 0) INTO v_total_stock FROM jsonb_each_text(v_map);
      ELSE
        v_total_stock := GREATEST(0, v_prod.stock + (v_sign * v_qty));
      END IF;

      UPDATE public.products
      SET
        size_stock = v_map,
        stock = v_total_stock,
        status = CASE
          WHEN v_total_stock <= 0 THEN 'SOLD OUT'
          WHEN v_total_stock <= 4 THEN 'LOW'
          ELSE 'READY'
        END
      WHERE id = v_prod.id;
    END IF;
  END LOOP;

  UPDATE public.orders
  SET stock_deducted = (p_action = 'deduct')
  WHERE id = p_order_id;

  RETURN jsonb_build_object('ok', true, 'deducted', (p_action = 'deduct'));
END;
$$;

GRANT EXECUTE ON FUNCTION public.adjust_order_stock(BIGINT, TEXT) TO authenticated;

-- 7. EXPLICIT GRANTS UNTUK TABEL & SEQUENCE BARU
GRANT SELECT, INSERT, UPDATE, DELETE ON public.restock_requests TO authenticated;
GRANT INSERT ON public.restock_requests TO anon;

GRANT SELECT ON public.po_campaigns TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.po_campaigns TO authenticated;

GRANT INSERT ON public.po_orders TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.po_orders TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Seed 1 contoh campaign Open PO (non-aktif default agar tidak mengganggu sampai diaktifkan admin)
INSERT INTO public.po_campaigns (title, sku, description, image, price, dp_amount, quota, booked, ends_at, active)
SELECT
  'Issue 02 — Archive Hoodie Heavyweight',
  'PO-HD-01',
  'Hoodie 420GSM boxy fleece edisi Open PO perdana. Sablon puff discharge belakang + woven tag khusus.',
  'assets/ls-ram-skull.jpg',
  385000,
  150000,
  50,
  14,
  now() + interval '7 days',
  false
WHERE NOT EXISTS (SELECT 1 FROM public.po_campaigns);
