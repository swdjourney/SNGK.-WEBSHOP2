-- ==========================================================================
-- SNGK. — WEBSHOP2 Security & Logic Hardening Upgrade v7
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent) di atas schema v1–v6.
--
-- Yang diperbaiki di level PostgreSQL:
-- 1. adjust_order_stock(): Agregasi duplikat (sku, size) sebelum cek & potong
--    stok + validasi action ketat.
-- 2. create_order_atomic():
--    - Enforce store_settings.drop_status = 'LIVE' di server.
--    - Hitung ongkir server-side dari store_settings.shipping_zones (anti ubah 0).
--    - Agregasi duplikat (sku, size) sebelum cek stok & reservasi.
--    - Simpan orders.items dari nama & harga asli DB (anti manipulasi JSONB).
--    - Dukung initial_status ('WAITING PAYMENT' | 'PENDING WA') agar
--      checkout manual WA juga atomic & mengunci stok.
--    - Invoice 6 karakter unik (anti brute-force) dengan retry loop.
--    - Kode unik anti-bentrok retry hingga 60x.
-- 3. create_po_order_atomic():
--    - Lock po_campaigns FOR UPDATE, cek active/ends_at/quota di server,
--      hitung total dari po_campaigns.price, invoice 6 karakter unik.
-- 4. Trigger sync_po_booked_on_change() & decrement_po_booked_on_delete():
--    - Otomatis kurangi slot `booked` saat PO berstatus REJECTED/CANCELLED
--      atau dihapus admin, dan kembalikan jika diaktifkan lagi.
-- 5. verify_order_payment():
--    - Lock baris orders FOR UPDATE.
--    - Cegah approve pada order EXPIRED/CANCELLED/sudah CONFIRMED+.
--    - Cegah reject pada order yang stoknya sudah terpotong / sudah diproses.
-- ==========================================================================

-- Helper kecil: generate kode invoice acak 6 karakter tanpa karakter ambigu
CREATE OR REPLACE FUNCTION public.generate_sngk_code(p_prefix TEXT DEFAULT 'SNGK-')
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SET search_path = public
AS $$
DECLARE
  v_chars CONSTANT TEXT := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out TEXT := '';
  v_i INT;
BEGIN
  FOR v_i IN 1..6 LOOP
    v_out := v_out || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
  END LOOP;
  RETURN upper(COALESCE(p_prefix, 'SNGK-')) || v_out;
END;
$$;

-- 1. UPGRADE ADJUST_ORDER_STOCK (FOR UPDATE + AGREGASI DUPLIKAT + STRICT REJECT)
CREATE OR REPLACE FUNCTION public.adjust_order_stock(p_order_id BIGINT, p_action TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order RECORD;
  v_item RECORD;
  v_prod RECORD;
  v_cur INT;
  v_new INT;
  v_map JSONB;
  v_total_stock INT;
  v_sign INT;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: admin only';
  END IF;

  IF p_action NOT IN ('deduct', 'restore') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Aksi stok tidak valid');
  END IF;

  -- Kunci baris order agar double-click tidak pernah memotong dua kali
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order tidak ditemukan');
  END IF;

  IF p_action = 'deduct' AND v_order.stock_deducted THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Stok sudah pernah dipotong untuk pesanan ini');
  END IF;
  IF p_action = 'restore' AND NOT v_order.stock_deducted THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Stok belum dipotong sebelumnya');
  END IF;

  v_sign := CASE WHEN p_action = 'deduct' THEN -1 ELSE 1 END;

  -- PASS 1: Lock & Validasi SEMUA item ter-agregasi (anti duplikat sku+size dalam 1 order)
  IF p_action = 'deduct' THEN
    FOR v_item IN
      SELECT
        upper(trim(COALESCE(elem->>'sku', ''))) AS sku,
        COALESCE(NULLIF(trim(elem->>'size'), ''), 'L') AS size,
        SUM(GREATEST(1, COALESCE((elem->>'qty')::int, 1)))::int AS qty
      FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb)) elem
      GROUP BY upper(trim(COALESCE(elem->>'sku', ''))), COALESCE(NULLIF(trim(elem->>'size'), ''), 'L')
      ORDER BY 1, 2
    LOOP
      SELECT * INTO v_prod FROM public.products
      WHERE upper(sku) = v_item.sku
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', format('Produk %s tidak ditemukan', v_item.sku));
      END IF;

      v_map := COALESCE(v_prod.size_stock, '{}'::jsonb);

      IF v_map ? v_item.size THEN
        v_cur := GREATEST(0, COALESCE((v_map->>v_item.size)::int, 0));
      ELSE
        v_cur := GREATEST(0, v_prod.stock);
      END IF;

      IF v_cur < v_item.qty THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', format('Stok %s (%s) tidak mencukupi! Sisa %s pcs, butuh %s pcs.', v_prod.sku, v_item.size, v_cur, v_item.qty)
        );
      END IF;
    END LOOP;
  END IF;

  -- PASS 2: Terapkan pengurangan / pengembalian stok secara atomic (ter-agregasi)
  FOR v_item IN
    SELECT
      upper(trim(COALESCE(elem->>'sku', ''))) AS sku,
      COALESCE(NULLIF(trim(elem->>'size'), ''), 'L') AS size,
      SUM(GREATEST(1, COALESCE((elem->>'qty')::int, 1)))::int AS qty
    FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb)) elem
    GROUP BY upper(trim(COALESCE(elem->>'sku', ''))), COALESCE(NULLIF(trim(elem->>'size'), ''), 'L')
    ORDER BY 1, 2
  LOOP
    SELECT * INTO v_prod FROM public.products
    WHERE upper(sku) = v_item.sku
    FOR UPDATE;

    IF FOUND THEN
      v_map := COALESCE(v_prod.size_stock, '{}'::jsonb);

      IF v_map ? v_item.size THEN
        v_cur := GREATEST(0, COALESCE((v_map->>v_item.size)::int, 0));
        v_new := GREATEST(0, v_cur + (v_sign * v_item.qty));
        v_map := jsonb_set(v_map, ARRAY[v_item.size], to_jsonb(v_new), true);
        SELECT COALESCE(SUM(value::int), 0) INTO v_total_stock FROM jsonb_each_text(v_map);
      ELSE
        v_total_stock := GREATEST(0, v_prod.stock + (v_sign * v_item.qty));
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

-- 2. HARDENED CREATE_ORDER_ATOMIC (DROP STATUS, SERVER ONGKIR, AGREGASI, CLEAN ITEMS)
CREATE OR REPLACE FUNCTION public.create_order_atomic(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_items JSONB := COALESCE(p_payload->'items', '[]'::jsonb);
  v_clean_items JSONB := '[]'::jsonb;
  v_item RECORD;
  v_prod RECORD;
  v_phys INT;
  v_reserved INT;
  v_avail INT;
  v_base_total INT := 0;
  v_subtotal INT := 0;
  v_settings RECORD;
  v_ship_zone_id TEXT := trim(COALESCE(p_payload->>'shipping_zone_id', ''));
  v_ship_zone_label TEXT := trim(COALESCE(p_payload->>'shipping_zone', ''));
  v_ship_cost INT := NULL;
  v_unique_code INT := 0;
  v_try INT := 0;
  v_grand_total INT;
  v_invoice TEXT := '';
  v_expires_at TIMESTAMPTZ;
  v_name TEXT := trim(COALESCE(p_payload->>'customer_name', ''));
  v_addr TEXT := trim(COALESCE(p_payload->>'customer_address', ''));
  v_method TEXT := upper(trim(COALESCE(p_payload->>'payment_method', 'TRANSFER')));
  v_init_status TEXT := upper(trim(COALESCE(p_payload->>'initial_status', 'WAITING PAYMENT')));
  v_order_id BIGINT;
  v_zone JSONB;
  v_found_zone BOOLEAN := false;
BEGIN
  IF char_length(v_name) < 1 OR char_length(v_addr) < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Nama dan alamat wajib diisi');
  END IF;
  IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keranjang kosong');
  END IF;

  -- Baca setting terbaru dari DB
  SELECT
    upper(COALESCE(drop_status, 'LIVE')) AS drop_status,
    COALESCE(use_unique_code, true) AS use_unique_code,
    GREATEST(1, COALESCE(payment_deadline_hours, 24)) AS deadline_hours,
    COALESCE(free_shipping_threshold, 500000) AS free_threshold,
    COALESCE(shipping_zones, '[]'::jsonb) AS shipping_zones
  INTO v_settings
  FROM public.store_settings WHERE id = 1;

  IF COALESCE(v_settings.drop_status, 'LIVE') <> 'LIVE' THEN
    RETURN jsonb_build_object('ok', false, 'error', format('Maaf, drop sedang berstatus %s.', v_settings.drop_status));
  END IF;

  IF v_method NOT IN ('TRANSFER', 'QRIS', 'WA') THEN
    v_method := 'TRANSFER';
  END IF;

  IF v_init_status NOT IN ('WAITING PAYMENT', 'PENDING WA') THEN
    v_init_status := 'WAITING PAYMENT';
  END IF;

  -- Validasi kuantitas mentah agar tidak ada angka negatif / nol / absurd
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(v_items) elem
    WHERE COALESCE((elem->>'qty')::int, 0) < 1 OR COALESCE((elem->>'qty')::int, 0) > 50
  ) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Jumlah item tidak valid (1–50 pcs per baris).');
  END IF;

  -- Lock & validasi stok tersedia TER-AGREGASI per (sku, size)
  -- Urutkan berdasarkan (sku, size) untuk mencegah deadlock antar checkout bersamaan
  FOR v_item IN
    SELECT
      upper(trim(COALESCE(elem->>'sku', ''))) AS sku,
      COALESCE(NULLIF(trim(elem->>'size'), ''), 'L') AS size,
      SUM(GREATEST(1, COALESCE((elem->>'qty')::int, 1)))::int AS qty
    FROM jsonb_array_elements(v_items) elem
    GROUP BY upper(trim(COALESCE(elem->>'sku', ''))), COALESCE(NULLIF(trim(elem->>'size'), ''), 'L')
    ORDER BY 1, 2
  LOOP
    IF v_item.sku = '' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'SKU produk tidak valid');
    END IF;

    SELECT * INTO v_prod
    FROM public.products
    WHERE upper(sku) = v_item.sku
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Produk %s tidak ditemukan', v_item.sku));
    END IF;

    IF COALESCE(v_prod.size_stock, '{}'::jsonb) ? v_item.size THEN
      v_phys := GREATEST(0, COALESCE((v_prod.size_stock->>v_item.size)::int, 0));
    ELSE
      v_phys := GREATEST(0, v_prod.stock);
    END IF;

    -- Hitung jumlah yang sedang ditahan invoice aktif (belum expired & belum potong stok)
    SELECT COALESCE(SUM(GREATEST(1, COALESCE((oi->>'qty')::int, 1))), 0)
    INTO v_reserved
    FROM public.orders o,
         jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) oi
    WHERE o.stock_deducted = false
      AND o.status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
      AND (o.expires_at IS NULL OR o.expires_at > now())
      AND upper(trim(COALESCE(oi->>'sku', ''))) = upper(v_prod.sku)
      AND COALESCE(NULLIF(trim(oi->>'size'), ''), 'L') = v_item.size;

    v_avail := GREATEST(0, v_phys - v_reserved);

    IF v_avail < v_item.qty THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', format(
          'Maaf, %s (%s) sedang habis / ditahan pembeli lain (tersedia: %s pcs).',
          v_prod.sku, v_item.size, v_avail
        )
      );
    END IF;

    -- Hitung ulang subtotal dari HARGA ASLI DI DATABASE (anti manipulasi harga)
    v_subtotal := v_subtotal + (v_prod.price * v_item.qty);

    -- Bangun JSONB item bersih langsung dari DB (anti manipulasi nama / harga di invoice & label)
    v_clean_items := v_clean_items || jsonb_build_array(
      jsonb_build_object(
        'sku', v_prod.sku,
        'name', v_prod.name,
        'size', v_item.size,
        'qty', v_item.qty,
        'price', v_prod.price
      )
    );
  END LOOP;

  -- Hitung ongkir AUTHORITATIVE dari store_settings.shipping_zones (anti manipulasi shipping_cost = 0)
  IF v_subtotal >= COALESCE(v_settings.free_threshold, 500000) THEN
    v_ship_cost := 0;
    IF jsonb_typeof(v_settings.shipping_zones) = 'array' THEN
      FOR v_zone IN SELECT value FROM jsonb_array_elements(v_settings.shipping_zones) LOOP
        IF (v_ship_zone_id <> '' AND lower(COALESCE(v_zone->>'id', '')) = lower(v_ship_zone_id))
           OR (v_ship_zone_label <> '' AND lower(COALESCE(v_zone->>'label', '')) = lower(v_ship_zone_label)) THEN
          v_ship_zone_label := COALESCE(v_zone->>'label', v_ship_zone_label);
          v_found_zone := true;
          EXIT;
        END IF;
      END LOOP;
    END IF;
  ELSE
    IF jsonb_typeof(v_settings.shipping_zones) = 'array' AND jsonb_array_length(v_settings.shipping_zones) > 0 THEN
      FOR v_zone IN SELECT value FROM jsonb_array_elements(v_settings.shipping_zones) LOOP
        IF (v_ship_zone_id <> '' AND lower(COALESCE(v_zone->>'id', '')) = lower(v_ship_zone_id))
           OR (v_ship_zone_label <> '' AND lower(COALESCE(v_zone->>'label', '')) = lower(v_ship_zone_label)) THEN
          v_ship_cost := GREATEST(0, COALESCE((v_zone->>'cost')::int, 0));
          v_ship_zone_label := COALESCE(v_zone->>'label', v_ship_zone_label);
          v_found_zone := true;
          EXIT;
        END IF;
      END LOOP;
      -- Jika zona tidak dikenali, gunakan tarif zona pertama sebagai fallback aman (tidak boleh 0 paksa)
      IF NOT v_found_zone THEN
        v_zone := v_settings.shipping_zones->0;
        v_ship_cost := GREATEST(0, COALESCE((v_zone->>'cost')::int, 0));
        v_ship_zone_label := COALESCE(v_zone->>'label', v_ship_zone_label);
      END IF;
    ELSE
      v_ship_cost := GREATEST(0, COALESCE((p_payload->>'shipping_cost')::int, 0));
    END IF;
  END IF;

  v_base_total := v_subtotal + COALESCE(v_ship_cost, 0);

  -- Generate kode unik 3 digit anti-bentrok (hanya untuk pembayaran on-site)
  IF v_settings.use_unique_code AND v_init_status = 'WAITING PAYMENT' THEN
    LOOP
      v_try := v_try + 1;
      v_unique_code := 101 + floor(random() * 888)::int;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.orders
        WHERE status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
          AND total = (v_base_total + v_unique_code)
          AND created_at >= (now() - interval '48 hours')
      ) OR v_try >= 60;
    END LOOP;
  END IF;

  v_grand_total := v_base_total + v_unique_code;
  v_expires_at := now() + make_interval(hours => COALESCE(v_settings.deadline_hours, 24));

  -- Generate kode invoice 6 karakter unik dengan retry loop
  v_try := 0;
  LOOP
    v_try := v_try + 1;
    v_invoice := public.generate_sngk_code('SNGK-');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders WHERE upper(code) = v_invoice) OR v_try >= 12;
  END LOOP;

  INSERT INTO public.orders (
    code, customer_name, customer_phone, customer_address, notes,
    items, total, shipping_zone, shipping_cost, payment_method,
    unique_code, expires_at, wa_admin, status
  ) VALUES (
    v_invoice,
    v_name,
    trim(COALESCE(p_payload->>'customer_phone', '')),
    v_addr,
    trim(COALESCE(p_payload->>'notes', '')),
    v_clean_items,
    v_grand_total,
    v_ship_zone_label,
    COALESCE(v_ship_cost, 0),
    v_method,
    v_unique_code,
    v_expires_at,
    trim(COALESCE(p_payload->>'wa_admin', 'Admin 1')),
    v_init_status
  )
  RETURNING id INTO v_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'code', v_invoice,
    'items', v_clean_items,
    'subtotal', v_subtotal,
    'shipping_zone', v_ship_zone_label,
    'shipping_cost', COALESCE(v_ship_cost, 0),
    'unique_code', v_unique_code,
    'total', v_grand_total,
    'expires_at', v_expires_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order_atomic(JSONB) TO anon, authenticated;

-- 3. ATOMIC OPEN PO ORDER RPC (Anti Over-Quota, Anti Expired, Anti Ubah Harga)
CREATE OR REPLACE FUNCTION public.create_po_order_atomic(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_campaign_id BIGINT := NULLIF(COALESCE(p_payload->>'campaign_id', ''), '')::bigint;
  v_po RECORD;
  v_qty INT := COALESCE((p_payload->>'qty')::int, 1);
  v_size TEXT := upper(trim(COALESCE(p_payload->>'size', 'L')));
  v_name TEXT := trim(COALESCE(p_payload->>'customer_name', ''));
  v_phone TEXT := trim(COALESCE(p_payload->>'customer_phone', ''));
  v_addr TEXT := trim(COALESCE(p_payload->>'customer_address', ''));
  v_proof TEXT := trim(COALESCE(p_payload->>'payment_proof_path', ''));
  v_total INT;
  v_code TEXT := '';
  v_try INT := 0;
  v_po_order_id BIGINT;
BEGIN
  IF v_campaign_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Campaign PO tidak valid');
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_addr) < 1 OR char_length(v_phone) < 5 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Nama, nomor WA, dan alamat wajib diisi');
  END IF;
  IF v_qty < 1 OR v_qty > 20 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Jumlah PO harus antara 1 sampai 20 pcs');
  END IF;

  -- Kunci baris campaign PO agar 2 pendaftar bersamaan tidak melewati kuota
  SELECT * INTO v_po
  FROM public.po_campaigns
  WHERE id = v_campaign_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Campaign PO tidak ditemukan');
  END IF;
  IF NOT COALESCE(v_po.active, false) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Campaign PO sedang tidak aktif');
  END IF;
  IF v_po.ends_at IS NOT NULL AND v_po.ends_at <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Periode Open PO sudah berakhir');
  END IF;
  IF v_po.quota > 0 AND (v_po.booked + v_qty) > v_po.quota THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error', format('Slot PO tidak mencukupi! Sisa %s slot.', GREATEST(0, v_po.quota - v_po.booked))
    );
  END IF;

  IF v_size = '' THEN v_size := 'L'; END IF;
  v_total := GREATEST(0, v_po.price) * v_qty;

  LOOP
    v_try := v_try + 1;
    v_code := public.generate_sngk_code('PO-');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.po_orders WHERE upper(code) = v_code) OR v_try >= 12;
  END LOOP;

  -- Insert (trigger trg_po_orders_booked akan otomatis menambah booked dalam transaksi terkunci ini)
  INSERT INTO public.po_orders (
    campaign_id, code, product_title, size, qty, total,
    customer_name, customer_phone, customer_address, payment_proof_path, status
  ) VALUES (
    v_po.id, v_code, v_po.title, v_size, v_qty, v_total,
    v_name, v_phone, v_addr, v_proof, 'WAITING VERIFY'
  )
  RETURNING id INTO v_po_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_po_order_id,
    'code', v_code,
    'total', v_total,
    'title', v_po.title,
    'sku', v_po.sku,
    'price', v_po.price,
    'booked', v_po.booked + v_qty
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_po_order_atomic(JSONB) TO anon, authenticated;

-- 4. SYNC PO BOOKED OTOMATIS SAAT STATUS PO DITOLAK / DIBATALKAN / DIHAPUS
CREATE OR REPLACE FUNCTION public.sync_po_booked_on_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_old_active BOOLEAN;
  v_new_active BOOLEAN;
BEGIN
  v_old_active := upper(COALESCE(OLD.status, '')) NOT IN ('REJECTED', 'CANCELLED');
  v_new_active := upper(COALESCE(NEW.status, '')) NOT IN ('REJECTED', 'CANCELLED');

  IF OLD.campaign_id IS NOT NULL AND v_old_active AND NOT v_new_active THEN
    UPDATE public.po_campaigns
    SET booked = GREATEST(0, booked - GREATEST(1, COALESCE(OLD.qty, 1)))
    WHERE id = OLD.campaign_id;
  ELSIF NEW.campaign_id IS NOT NULL AND NOT v_old_active AND v_new_active THEN
    UPDATE public.po_campaigns
    SET booked = booked + GREATEST(1, COALESCE(NEW.qty, 1))
    WHERE id = NEW.campaign_id;
  ELSIF OLD.campaign_id IS NOT NULL AND NEW.campaign_id = OLD.campaign_id AND v_old_active AND v_new_active AND COALESCE(NEW.qty, 1) <> COALESCE(OLD.qty, 1) THEN
    UPDATE public.po_campaigns
    SET booked = GREATEST(0, booked + (GREATEST(1, COALESCE(NEW.qty, 1)) - GREATEST(1, COALESCE(OLD.qty, 1))))
    WHERE id = NEW.campaign_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_orders_booked_update ON public.po_orders;
CREATE TRIGGER trg_po_orders_booked_update
  AFTER UPDATE OF status, qty, campaign_id ON public.po_orders
  FOR EACH ROW EXECUTE FUNCTION public.sync_po_booked_on_change();

CREATE OR REPLACE FUNCTION public.decrement_po_booked_on_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.campaign_id IS NOT NULL AND upper(COALESCE(OLD.status, '')) NOT IN ('REJECTED', 'CANCELLED') THEN
    UPDATE public.po_campaigns
    SET booked = GREATEST(0, booked - GREATEST(1, COALESCE(OLD.qty, 1)))
    WHERE id = OLD.campaign_id;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_orders_booked_delete ON public.po_orders;
CREATE TRIGGER trg_po_orders_booked_delete
  AFTER DELETE ON public.po_orders
  FOR EACH ROW EXECUTE FUNCTION public.decrement_po_booked_on_delete();

-- 5. HARDENED VERIFY_ORDER_PAYMENT (FOR UPDATE + VALIDASI TRANSISI STATUS)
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

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Order tidak ditemukan');
  END IF;

  IF p_action = 'approve' THEN
    IF v_order.status = 'WAITING PAYMENT' AND v_order.expires_at IS NOT NULL AND v_order.expires_at < now() THEN
      UPDATE public.orders SET status = 'EXPIRED' WHERE id = p_order_id;
      RETURN jsonb_build_object('ok', false, 'error', 'Invoice sudah melewati batas waktu (EXPIRED)');
    END IF;
    IF v_order.status IN ('EXPIRED', 'CANCELLED') THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Order berstatus %s tidak dapat diverifikasi', v_order.status));
    END IF;
    IF v_order.status IN ('CONFIRMED', 'QC', 'SHIPPED', 'DELIVERED') THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Order sudah berstatus %s', v_order.status));
    END IF;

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
    IF v_order.stock_deducted OR v_order.status IN ('CONFIRMED', 'QC', 'SHIPPED', 'DELIVERED') THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Order sudah dikonfirmasi / stok terpotong. Kembalikan stok dulu sebelum menolak.');
    END IF;
    IF v_order.status IN ('EXPIRED', 'CANCELLED') THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Order sudah berstatus %s', v_order.status));
    END IF;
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

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
