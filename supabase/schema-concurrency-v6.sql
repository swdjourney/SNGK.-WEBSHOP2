-- ==========================================================================
-- SNGK. — WEBSHOP2 Concurrency & Payment Safety Upgrade v6
-- Anti-Race-Condition (Overselling Protection) di Level PostgreSQL:
-- 1. adjust_order_stock(): Row-level lock (FOR UPDATE) + TOLAK jika stok kurang
--    (tidak lagi diam-diam menjepit ke 0).
-- 2. create_order_atomic(): Kunci baris produk + hitung stok tersedia setelah
--    dikurangi reservasi invoice aktif (WAITING PAYMENT / WAITING VERIFY)
--    + kode unik anti-bentrok + insert atomic dalam 1 transaksi!
-- 3. get_reserved_stock(): Lihat agregat stok sedang ditahan (tanpa data pembeli).
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- ==========================================================================

-- 1. UPGRADE ADJUST_ORDER_STOCK (FOR UPDATE + STRICT REJECT)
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

  -- PASS 1: Lock & Validasi SEMUA item dulu (all-or-nothing, zero partial deduct)
  IF p_action = 'deduct' THEN
    FOR v_item IN
      SELECT value FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
      ORDER BY value->>'sku', value->>'size'
    LOOP
      SELECT * INTO v_prod FROM public.products
      WHERE upper(sku) = upper(v_item->>'sku')
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object('ok', false, 'error', format('Produk %s tidak ditemukan', v_item->>'sku'));
      END IF;

      v_size := COALESCE(v_item->>'size', 'L');
      v_qty := GREATEST(1, COALESCE((v_item->>'qty')::int, 1));
      v_map := COALESCE(v_prod.size_stock, '{}'::jsonb);

      IF v_map ? v_size THEN
        v_cur := GREATEST(0, COALESCE((v_map->>v_size)::int, 0));
      ELSE
        v_cur := GREATEST(0, v_prod.stock);
      END IF;

      IF v_cur < v_qty THEN
        RETURN jsonb_build_object(
          'ok', false,
          'error', format('Stok %s (%s) tidak mencukupi! Sisa %s pcs, butuh %s pcs.', v_prod.sku, v_size, v_cur, v_qty)
        );
      END IF;
    END LOOP;
  END IF;

  -- PASS 2: Terapkan pengurangan / pengembalian stok secara atomic
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(COALESCE(v_order.items, '[]'::jsonb))
    ORDER BY value->>'sku', value->>'size'
  LOOP
    SELECT * INTO v_prod FROM public.products
    WHERE upper(sku) = upper(v_item->>'sku')
    FOR UPDATE;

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

-- 2. ATOMIC CHECKOUT RPC: Kunci baris produk + Soft-Hold Reservasi + Kode Unik
CREATE OR REPLACE FUNCTION public.create_order_atomic(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_items JSONB := COALESCE(p_payload->'items', '[]'::jsonb);
  v_item JSONB;
  v_prod RECORD;
  v_size TEXT;
  v_qty INT;
  v_phys INT;
  v_reserved INT;
  v_avail INT;
  v_base_total INT := 0;
  v_subtotal INT := 0;
  v_ship_cost INT := GREATEST(0, COALESCE((p_payload->>'shipping_cost')::int, 0));
  v_use_unique BOOLEAN := true;
  v_deadline_hours INT := 24;
  v_unique_code INT := 0;
  v_try INT := 0;
  v_grand_total INT;
  v_invoice TEXT := upper(trim(COALESCE(p_payload->>'code', '')));
  v_expires_at TIMESTAMPTZ;
  v_name TEXT := trim(COALESCE(p_payload->>'customer_name', ''));
  v_addr TEXT := trim(COALESCE(p_payload->>'customer_address', ''));
  v_order_id BIGINT;
BEGIN
  IF char_length(v_name) < 1 OR char_length(v_addr) < 1 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Nama dan alamat wajib diisi');
  END IF;
  IF jsonb_array_length(v_items) = 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Keranjang kosong');
  END IF;

  -- Baca setting terbaru
  SELECT COALESCE(use_unique_code, true), GREATEST(1, COALESCE(payment_deadline_hours, 24))
  INTO v_use_unique, v_deadline_hours
  FROM public.store_settings WHERE id = 1;

  -- Lock & validasi stok tersedia (fisik - reservasi invoice aktif)
  -- Urutkan berdasarkan sku untuk mencegah deadlock antar 2 checkout bersamaan
  FOR v_item IN
    SELECT value FROM jsonb_array_elements(v_items)
    ORDER BY value->>'sku', value->>'size'
  LOOP
    SELECT * INTO v_prod
    FROM public.products
    WHERE upper(sku) = upper(v_item->>'sku')
    FOR UPDATE;

    IF NOT FOUND THEN
      RETURN jsonb_build_object('ok', false, 'error', format('Produk %s tidak ditemukan', v_item->>'sku'));
    END IF;

    v_size := COALESCE(v_item->>'size', 'L');
    v_qty := GREATEST(1, COALESCE((v_item->>'qty')::int, 1));

    IF COALESCE(v_prod.size_stock, '{}'::jsonb) ? v_size THEN
      v_phys := GREATEST(0, COALESCE((v_prod.size_stock->>v_size)::int, 0));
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
      AND upper(oi->>'sku') = upper(v_prod.sku)
      AND COALESCE(oi->>'size', 'L') = v_size;

    v_avail := GREATEST(0, v_phys - v_reserved);

    IF v_avail < v_qty THEN
      RETURN jsonb_build_object(
        'ok', false,
        'error', format(
          'Maaf, %s (%s) sedang habis / ditahan pembeli lain (tersedia: %s pcs).',
          v_prod.sku, v_size, v_avail
        )
      );
    END IF;

    -- Hitung ulang subtotal dari HARGA ASLI DI DATABASE (anti manipulasi harga dari client!)
    v_subtotal := v_subtotal + (v_prod.price * v_qty);
  END LOOP;

  -- Cek aturan gratis ongkir dari DB juga
  IF v_subtotal >= COALESCE((SELECT free_shipping_threshold FROM public.store_settings WHERE id = 1), 500000) THEN
    v_ship_cost := 0;
  END IF;

  v_base_total := v_subtotal + v_ship_cost;

  -- Generate kode unik 3 digit anti-bentrok di dalam transaksi terkunci
  IF v_use_unique THEN
    LOOP
      v_try := v_try + 1;
      v_unique_code := 101 + floor(random() * 888)::int;
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.orders
        WHERE status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
          AND total = (v_base_total + v_unique_code)
          AND created_at >= (now() - interval '48 hours')
      ) OR v_try >= 25;
    END LOOP;
  END IF;

  v_grand_total := v_base_total + v_unique_code;
  v_expires_at := now() + make_interval(hours => v_deadline_hours);

  -- Pastikan kode invoice unik
  IF v_invoice = '' OR EXISTS (SELECT 1 FROM public.orders WHERE upper(code) = v_invoice) THEN
    v_invoice := 'SNGK-' || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
  END IF;

  INSERT INTO public.orders (
    code, customer_name, customer_phone, customer_address, notes,
    items, total, shipping_zone, shipping_cost, payment_method,
    unique_code, expires_at, wa_admin, status
  ) VALUES (
    v_invoice,
    v_name,
    COALESCE(p_payload->>'customer_phone', ''),
    v_addr,
    COALESCE(p_payload->>'notes', ''),
    v_items,
    v_grand_total,
    COALESCE(p_payload->>'shipping_zone', ''),
    v_ship_cost,
    COALESCE(p_payload->>'payment_method', 'TRANSFER'),
    v_unique_code,
    v_expires_at,
    COALESCE(p_payload->>'wa_admin', 'Admin 1'),
    'WAITING PAYMENT'
  )
  RETURNING id INTO v_order_id;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_order_id,
    'code', v_invoice,
    'subtotal', v_subtotal,
    'shipping_cost', v_ship_cost,
    'unique_code', v_unique_code,
    'total', v_grand_total,
    'expires_at', v_expires_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.create_order_atomic(JSONB) TO anon, authenticated;

-- 3. PUBLIC SAFE AGGREGATE: Stok yang sedang ditahan invoice aktif (tanpa data pembeli)
CREATE OR REPLACE FUNCTION public.get_reserved_stock()
RETURNS TABLE (
  sku TEXT,
  size TEXT,
  reserved_qty INTEGER
)
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT
    upper(oi->>'sku') AS sku,
    COALESCE(oi->>'size', 'L') AS size,
    SUM(GREATEST(1, COALESCE((oi->>'qty')::int, 1)))::int AS reserved_qty
  FROM public.orders o,
       jsonb_array_elements(COALESCE(o.items, '[]'::jsonb)) oi
  WHERE o.stock_deducted = false
    AND o.status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
    AND (o.expires_at IS NULL OR o.expires_at > now())
  GROUP BY upper(oi->>'sku'), COALESCE(oi->>'size', 'L');
$$;

GRANT EXECUTE ON FUNCTION public.get_reserved_stock() TO anon, authenticated;

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
