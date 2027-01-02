-- ==========================================================================
-- SNGK. — WEBSHOP2 Security & Activity Monitor Upgrade v9
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent) di atas schema v1–v8.
--
-- Fitur Utama:
-- 1. is_owner() : Lock RLS KHUSUS akun Owner (swd.journey@gmail.com).
-- 2. activity_logs : Audit trail admin & pembeli (auto-hapus > 7 hari).
-- 3. Trigger PostgreSQL otomatis (tidak bisa dimatikan dari browser):
--    - products (tambah/edit/hapus + diff Sebelum -> Sesudah + alert harga ≥30%)
--    - orders (order baru + spam detector ≥3x/jam + verifikasi + hapus HIGH)
--    - po_orders (PO baru + update status/qty/resi + hapus HIGH)
--    - store_settings (deteksi ubah rekening/QRIS/drop_status = HIGH RISK!)
--    - restock_requests (pendaftar waitlist baru)
-- 4. RPC log_client_event() : Log login, gagal login (brute-force ≥3x/15m),
--    upload foto (dengan URL thumbnail), logout, lockdown, & gagal upload bukti.
-- 5. RPC cleanup_activity_logs(p_days) : Bersihkan log manual khusus Owner.
-- ==========================================================================

-- 1. OWNER CHECK (Khusus akun pemilik utama)
CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.admin_users a ON a.user_id = u.id
    WHERE u.id = auth.uid()
      AND lower(COALESCE(u.email, '')) = 'swd.journey@gmail.com'
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_owner() TO authenticated;

-- 2. TABEL ACTIVITY_LOGS
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_type TEXT NOT NULL DEFAULT 'SYSTEM', -- 'ADMIN' | 'USER' | 'SYSTEM'
  actor_email TEXT NOT NULL DEFAULT '',
  actor_name TEXT NOT NULL DEFAULT '',
  device_id TEXT NOT NULL DEFAULT '',
  device_info TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'SECURITY', -- 'AUTH' | 'UPLOAD' | 'PRODUCT' | 'ORDER' | 'PO' | 'SETTINGS' | 'WAITLIST' | 'SECURITY'
  action TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'INFO', -- 'INFO' | 'WARN' | 'HIGH'
  target_ref TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '',
  diff_detail TEXT NOT NULL DEFAULT '',
  media_url TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON public.activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_severity ON public.activity_logs (severity, created_at DESC);

ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;

-- Hanya OWNER yang bisa membaca / menghapus activity_logs
DROP POLICY IF EXISTS "Owner read activity logs" ON public.activity_logs;
CREATE POLICY "Owner read activity logs"
  ON public.activity_logs FOR SELECT
  TO authenticated
  USING (public.is_owner());

DROP POLICY IF EXISTS "Owner delete activity logs" ON public.activity_logs;
CREATE POLICY "Owner delete activity logs"
  ON public.activity_logs FOR DELETE
  TO authenticated
  USING (public.is_owner());

GRANT SELECT, DELETE ON public.activity_logs TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- Helper internal: auto-hapus log lebih dari 7 hari (jalan otomatis di Supabase Free)
CREATE OR REPLACE FUNCTION public._prune_activity_logs()
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.activity_logs
  WHERE created_at < (now() - interval '7 days');
$$;

-- Helper internal: tulis 1 baris log dengan email admin otomatis
CREATE OR REPLACE FUNCTION public._write_log(
  p_actor_type TEXT,
  p_actor_name TEXT,
  p_category TEXT,
  p_action TEXT,
  p_severity TEXT,
  p_target_ref TEXT,
  p_summary TEXT,
  p_diff_detail TEXT DEFAULT '',
  p_media_url TEXT DEFAULT '',
  p_device_id TEXT DEFAULT '',
  p_device_info TEXT DEFAULT ''
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := '';
  v_name TEXT := COALESCE(p_actor_name, '');
BEGIN
  IF auth.uid() IS NOT NULL THEN
    SELECT COALESCE(email, '') INTO v_email FROM auth.users WHERE id = auth.uid();
  END IF;

  IF p_actor_type = 'ADMIN' AND v_name = '' THEN
    v_name := CASE
      WHEN lower(v_email) = 'swd.journey@gmail.com' THEN 'Owner (Super Admin)'
      WHEN v_email <> '' THEN 'Staf Admin'
      ELSE 'Admin'
    END;
  END IF;

  PERFORM public._prune_activity_logs();

  INSERT INTO public.activity_logs (
    actor_type, actor_email, actor_name, device_id, device_info,
    category, action, severity, target_ref, summary, diff_detail, media_url
  ) VALUES (
    COALESCE(p_actor_type, 'SYSTEM'),
    left(v_email, 160),
    left(v_name, 160),
    left(COALESCE(p_device_id, ''), 64),
    left(COALESCE(p_device_info, ''), 120),
    upper(left(COALESCE(p_category, 'SECURITY'), 24)),
    upper(left(COALESCE(p_action, ''), 40)),
    CASE WHEN upper(COALESCE(p_severity, 'INFO')) IN ('INFO', 'WARN', 'HIGH') THEN upper(p_severity) ELSE 'INFO' END,
    left(COALESCE(p_target_ref, ''), 80),
    left(COALESCE(p_summary, ''), 300),
    left(COALESCE(p_diff_detail, ''), 1200),
    left(COALESCE(p_media_url, ''), 500)
  );
END;
$$;

-- 3. RPC PUBLIK AMAN UNTUK EVENT CLIENT (Login, Gagal Login, Upload Foto, Lockdown)
CREATE OR REPLACE FUNCTION public.log_client_event(p_payload JSONB)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cat TEXT := upper(trim(COALESCE(p_payload->>'category', 'SECURITY')));
  v_action TEXT := upper(trim(COALESCE(p_payload->>'action', 'EVENT')));
  v_sev TEXT := upper(trim(COALESCE(p_payload->>'severity', 'INFO')));
  v_actor_type TEXT := CASE WHEN auth.uid() IS NOT NULL AND public.is_admin() THEN 'ADMIN' ELSE 'USER' END;
  v_actor_name TEXT := trim(COALESCE(p_payload->>'actor_name', ''));
  v_target TEXT := trim(COALESCE(p_payload->>'target_ref', ''));
  v_summary TEXT := trim(COALESCE(p_payload->>'summary', ''));
  v_diff TEXT := trim(COALESCE(p_payload->>'diff_detail', ''));
  v_media TEXT := trim(COALESCE(p_payload->>'media_url', ''));
  v_dev_id TEXT := trim(COALESCE(p_payload->>'device_id', ''));
  v_dev_info TEXT := trim(COALESCE(p_payload->>'device_info', ''));
  v_fail_count INT := 0;
  v_is_high BOOLEAN := false;
BEGIN
  IF v_cat NOT IN ('AUTH', 'UPLOAD', 'PRODUCT', 'ORDER', 'PO', 'SETTINGS', 'WAITLIST', 'SECURITY') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Kategori log tidak valid');
  END IF;
  IF v_summary = '' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Ringkasan wajib diisi');
  END IF;

  -- Untuk login gagal (belum auth), paksa actor_type = 'USER' & deteksi brute-force ≥ 3x / 15 menit
  IF v_action = 'LOGIN_FAIL' THEN
    v_actor_type := 'ADMIN';
    IF v_actor_name = '' THEN v_actor_name := 'Percobaan Login'; END IF;
    v_sev := 'WARN';
    SELECT COUNT(*) + 1 INTO v_fail_count
    FROM public.activity_logs
    WHERE action = 'LOGIN_FAIL'
      AND created_at >= (now() - interval '15 minutes')
      AND (v_dev_id = '' OR device_id = v_dev_id);
    IF v_fail_count >= 3 THEN
      v_sev := 'HIGH';
      v_is_high := true;
    END IF;
  ELSIF v_sev = 'HIGH' THEN
    v_is_high := true;
  END IF;

  PERFORM public._write_log(
    v_actor_type, v_actor_name, v_cat, v_action, v_sev,
    v_target, v_summary, v_diff, v_media, v_dev_id, v_dev_info
  );

  RETURN jsonb_build_object('ok', true, 'high_risk', v_is_high, 'fail_count', v_fail_count);
END;
$$;

GRANT EXECUTE ON FUNCTION public.log_client_event(JSONB) TO anon, authenticated;

-- 4. RPC MANUAL CLEANUP (Khusus Owner)
CREATE OR REPLACE FUNCTION public.cleanup_activity_logs(p_days INT DEFAULT 7)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_days INT := GREATEST(1, LEAST(365, COALESCE(p_days, 7)));
  v_deleted INT := 0;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner only';
  END IF;
  DELETE FROM public.activity_logs
  WHERE created_at < (now() - make_interval(days => v_days));
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cleanup_activity_logs(INT) TO authenticated;

-- 5. TRIGGER OTOMATIS: PRODUCTS
CREATE OR REPLACE FUNCTION public.audit_products_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_diffs TEXT[] := ARRAY[]::TEXT[];
  v_sev TEXT := 'INFO';
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public._write_log('ADMIN', '', 'PRODUCT', 'PRODUCT_CREATE', 'WARN', NEW.sku,
      format('Menambah produk baru: %s (%s)', NEW.name, NEW.sku),
      format('Harga: Rp %s | Stok: %s | Dept: %s', NEW.price, NEW.stock, NEW.department));
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public._write_log('ADMIN', '', 'PRODUCT', 'PRODUCT_DELETE', 'HIGH', OLD.sku,
      format('MENGHAPUS produk: %s (%s)', OLD.name, OLD.sku),
      format('Harga terakhir: Rp %s | Stok terakhir: %s', OLD.price, OLD.stock));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.name IS DISTINCT FROM OLD.name THEN
      v_diffs := array_append(v_diffs, format('Nama: %s → %s', OLD.name, NEW.name));
    END IF;
    IF NEW.price IS DISTINCT FROM OLD.price THEN
      v_diffs := array_append(v_diffs, format('Harga: Rp %s → Rp %s', OLD.price, NEW.price));
      v_sev := 'WARN';
      IF OLD.price > 0 AND abs(NEW.price - OLD.price)::numeric / OLD.price >= 0.30 THEN
        v_sev := 'HIGH';
      END IF;
    END IF;
    IF NEW.stock IS DISTINCT FROM OLD.stock THEN
      v_diffs := array_append(v_diffs, format('Stok: %s → %s', OLD.stock, NEW.stock));
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      v_diffs := array_append(v_diffs, format('Status: %s → %s', OLD.status, NEW.status));
    END IF;
    IF NEW.image_front IS DISTINCT FROM OLD.image_front THEN
      v_diffs := array_append(v_diffs, 'Foto DEPAN diubah');
      IF v_sev = 'INFO' THEN v_sev := 'WARN'; END IF;
    END IF;
    IF NEW.image_back IS DISTINCT FROM OLD.image_back THEN
      v_diffs := array_append(v_diffs, 'Foto BELAKANG diubah');
      IF v_sev = 'INFO' THEN v_sev := 'WARN'; END IF;
    END IF;

    IF array_length(v_diffs, 1) IS NOT NULL THEN
      PERFORM public._write_log(
        CASE WHEN auth.uid() IS NOT NULL AND public.is_admin() THEN 'ADMIN' ELSE 'SYSTEM' END,
        '', 'PRODUCT', 'PRODUCT_UPDATE', v_sev, NEW.sku,
        format('Memperbarui produk %s (%s)', NEW.sku, NEW.name),
        array_to_string(v_diffs, ' | ')
      );
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_products ON public.products;
CREATE TRIGGER trg_audit_products
  AFTER INSERT OR UPDATE OR DELETE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.audit_products_trigger();

-- 6. TRIGGER OTOMATIS: ORDERS (Termasuk Deteksi Spam Order ≥ 3x/jam)
CREATE OR REPLACE FUNCTION public.audit_orders_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_recent_cnt INT := 0;
  v_sev TEXT := 'INFO';
  v_diffs TEXT[] := ARRAY[]::TEXT[];
  v_actor_name TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_actor_name := format('%s%s', NEW.customer_name, CASE WHEN NEW.customer_phone <> '' THEN ' (' || NEW.customer_phone || ')' ELSE '' END);
    IF NEW.customer_phone <> '' THEN
      SELECT COUNT(*) INTO v_recent_cnt
      FROM public.orders
      WHERE customer_phone = NEW.customer_phone
        AND status IN ('WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA')
        AND created_at >= (now() - interval '1 hour');
      IF v_recent_cnt >= 3 THEN
        v_sev := 'HIGH';
      END IF;
    END IF;
    PERFORM public._write_log(
      CASE WHEN auth.uid() IS NOT NULL AND public.is_admin() THEN 'ADMIN' ELSE 'USER' END,
      v_actor_name, 'ORDER', 'ORDER_CREATE', v_sev, NEW.code,
      format('%sOrder baru #%s — Rp %s (%s)', CASE WHEN v_sev = 'HIGH' THEN '[SPAM ALERT] ' ELSE '' END, NEW.code, NEW.total, NEW.status),
      format('Nama: %s | WA: %s | Metode: %s | Zona: %s', NEW.customer_name, NEW.customer_phone, NEW.payment_method, NEW.shipping_zone)
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public._write_log('ADMIN', '', 'ORDER', 'ORDER_DELETE', 'HIGH', OLD.code,
      format('MENGHAPUS pesanan #%s (Rp %s)', OLD.code, OLD.total),
      format('Pembeli: %s | Status terakhir: %s | Stok terpotong: %s', OLD.customer_name, OLD.status, OLD.stock_deducted));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      v_diffs := array_append(v_diffs, format('Status: %s → %s', OLD.status, NEW.status));
      IF NEW.status = 'REJECTED' THEN v_sev := 'WARN'; END IF;
    END IF;
    IF NEW.payment_proof_path IS DISTINCT FROM OLD.payment_proof_path AND NEW.payment_proof_path <> '' THEN
      v_diffs := array_append(v_diffs, 'Bukti pembayaran diupload');
      PERFORM public._write_log('USER', NEW.customer_name, 'UPLOAD', 'PROOF_UPLOAD', 'INFO', NEW.code,
        format('Pembeli upload bukti bayar #%s', NEW.code),
        format('Metode: %s | Total: Rp %s', NEW.payment_method, NEW.total));
    END IF;
    IF NEW.stock_deducted IS DISTINCT FROM OLD.stock_deducted THEN
      v_diffs := array_append(v_diffs, format('Stok dipotong: %s → %s', OLD.stock_deducted, NEW.stock_deducted));
    END IF;
    IF NEW.tracking_no IS DISTINCT FROM OLD.tracking_no THEN
      v_diffs := array_append(v_diffs, format('Resi: %s → %s', COALESCE(NULLIF(OLD.tracking_no, ''), '-'), COALESCE(NULLIF(NEW.tracking_no, ''), '-')));
    END IF;
    IF NEW.reject_reason IS DISTINCT FROM OLD.reject_reason AND NEW.reject_reason <> '' THEN
      v_diffs := array_append(v_diffs, format('Alasan tolak: %s', NEW.reject_reason));
    END IF;
    IF array_length(v_diffs, 1) IS NOT NULL THEN
      PERFORM public._write_log(
        CASE WHEN auth.uid() IS NOT NULL AND public.is_admin() THEN 'ADMIN' ELSE 'USER' END,
        CASE WHEN auth.uid() IS NOT NULL AND public.is_admin() THEN '' ELSE NEW.customer_name END,
        'ORDER', 'ORDER_UPDATE', v_sev, NEW.code,
        format('Update pesanan #%s', NEW.code),
        array_to_string(v_diffs, ' | ')
      );
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_orders ON public.orders;
CREATE TRIGGER trg_audit_orders
  AFTER INSERT OR UPDATE OR DELETE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.audit_orders_trigger();

-- 7. TRIGGER OTOMATIS: PO_ORDERS
CREATE OR REPLACE FUNCTION public.audit_po_orders_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_diffs TEXT[] := ARRAY[]::TEXT[];
  v_sev TEXT := 'INFO';
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public._write_log('USER', format('%s (%s)', NEW.customer_name, NEW.customer_phone), 'PO', 'PO_CREATE', 'INFO', NEW.code,
      format('Daftar Open PO baru #%s — %s (%s) x%s', NEW.code, NEW.product_title, NEW.size, NEW.qty),
      format('Total: Rp %s | Bukti: %s', NEW.total, CASE WHEN NEW.payment_proof_path <> '' THEN 'Ada' ELSE 'Belum ada' END));
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public._write_log('ADMIN', '', 'PO', 'PO_DELETE', 'HIGH', OLD.code,
      format('MENGHAPUS pendaftar PO #%s (%s)', OLD.code, OLD.customer_name),
      format('Produk: %s (%s) x%s | Total: Rp %s', OLD.product_title, OLD.size, OLD.qty, OLD.total));
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      v_diffs := array_append(v_diffs, format('Status: %s → %s', OLD.status, NEW.status));
      IF NEW.status = 'REJECTED' THEN v_sev := 'WARN'; END IF;
    END IF;
    IF NEW.size IS DISTINCT FROM OLD.size THEN
      v_diffs := array_append(v_diffs, format('Ukuran: %s → %s', OLD.size, NEW.size));
    END IF;
    IF NEW.qty IS DISTINCT FROM OLD.qty THEN
      v_diffs := array_append(v_diffs, format('Qty: %s → %s', OLD.qty, NEW.qty));
      v_sev := 'WARN';
    END IF;
    IF NEW.total IS DISTINCT FROM OLD.total THEN
      v_diffs := array_append(v_diffs, format('Total: Rp %s → Rp %s', OLD.total, NEW.total));
      v_sev := 'WARN';
    END IF;
    IF NEW.tracking_no IS DISTINCT FROM OLD.tracking_no THEN
      v_diffs := array_append(v_diffs, format('Resi: %s → %s', COALESCE(NULLIF(OLD.tracking_no, ''), '-'), COALESCE(NULLIF(NEW.tracking_no, ''), '-')));
    END IF;
    IF array_length(v_diffs, 1) IS NOT NULL THEN
      PERFORM public._write_log('ADMIN', '', 'PO', 'PO_UPDATE', v_sev, NEW.code,
        format('Update PO #%s (%s)', NEW.code, NEW.customer_name),
        array_to_string(v_diffs, ' | '));
    END IF;
    RETURN NEW;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_po_orders ON public.po_orders;
CREATE TRIGGER trg_audit_po_orders
  AFTER INSERT OR UPDATE OR DELETE ON public.po_orders
  FOR EACH ROW EXECUTE FUNCTION public.audit_po_orders_trigger();

-- 8. TRIGGER OTOMATIS: STORE_SETTINGS (Deteksi Pembajakan Rekening / QRIS / Lockdown!)
CREATE OR REPLACE FUNCTION public.audit_settings_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_diffs TEXT[] := ARRAY[]::TEXT[];
  v_sev TEXT := 'WARN';
BEGIN
  IF NEW.bank_name IS DISTINCT FROM OLD.bank_name THEN
    v_diffs := array_append(v_diffs, format('Bank: %s → %s', OLD.bank_name, NEW.bank_name));
    v_sev := 'HIGH';
  END IF;
  IF NEW.bank_account_no IS DISTINCT FROM OLD.bank_account_no THEN
    v_diffs := array_append(v_diffs, format('No. Rekening: %s → %s', COALESCE(NULLIF(OLD.bank_account_no, ''), '-'), COALESCE(NULLIF(NEW.bank_account_no, ''), '-')));
    v_sev := 'HIGH';
  END IF;
  IF NEW.bank_account_holder IS DISTINCT FROM OLD.bank_account_holder THEN
    v_diffs := array_append(v_diffs, format('Atas Nama: %s → %s', OLD.bank_account_holder, NEW.bank_account_holder));
    v_sev := 'HIGH';
  END IF;
  IF NEW.qris_image_url IS DISTINCT FROM OLD.qris_image_url THEN
    v_diffs := array_append(v_diffs, 'Gambar QRIS diubah');
    v_sev := 'HIGH';
  END IF;
  IF NEW.drop_status IS DISTINCT FROM OLD.drop_status THEN
    v_diffs := array_append(v_diffs, format('Status Toko: %s → %s', OLD.drop_status, NEW.drop_status));
    v_sev := 'HIGH';
  END IF;
  IF NEW.whatsapp_number IS DISTINCT FROM OLD.whatsapp_number THEN
    v_diffs := array_append(v_diffs, format('WA Admin 1: %s → %s', OLD.whatsapp_number, NEW.whatsapp_number));
  END IF;
  IF NEW.whatsapp_number_secondary IS DISTINCT FROM OLD.whatsapp_number_secondary THEN
    v_diffs := array_append(v_diffs, format('WA Admin 2: %s → %s', OLD.whatsapp_number_secondary, NEW.whatsapp_number_secondary));
  END IF;
  IF NEW.free_shipping_threshold IS DISTINCT FROM OLD.free_shipping_threshold THEN
    v_diffs := array_append(v_diffs, format('Min Gratis Ongkir: Rp %s → Rp %s', OLD.free_shipping_threshold, NEW.free_shipping_threshold));
  END IF;
  IF (to_jsonb(NEW)->'splash_images') IS DISTINCT FROM (to_jsonb(OLD)->'splash_images') THEN
    v_diffs := array_append(v_diffs, '3 Foto Pembuka diubah');
  END IF;

  IF array_length(v_diffs, 1) IS NOT NULL THEN
    PERFORM public._write_log('ADMIN', '', 'SETTINGS',
      CASE WHEN v_sev = 'HIGH' THEN 'SECURITY_CONFIG_CHANGED' ELSE 'SETTINGS_UPDATE' END,
      v_sev, 'STORE_SETTINGS',
      CASE WHEN v_sev = 'HIGH' THEN 'PERUBAHAN KRITIS: Pengaturan Pembayaran / Status Toko diubah' ELSE 'Pengaturan toko diperbarui' END,
      array_to_string(v_diffs, ' | '),
      CASE WHEN NEW.qris_image_url IS DISTINCT FROM OLD.qris_image_url THEN NEW.qris_image_url ELSE '' END);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_settings ON public.store_settings;
CREATE TRIGGER trg_audit_settings
  AFTER UPDATE ON public.store_settings
  FOR EACH ROW EXECUTE FUNCTION public.audit_settings_trigger();

-- 9. TRIGGER OTOMATIS: WAITLIST
CREATE OR REPLACE FUNCTION public.audit_waitlist_trigger()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public._write_log('USER', NEW.contact, 'WAITLIST', 'WAITLIST_JOIN', 'INFO', COALESCE(NULLIF(NEW.product_sku, ''), NEW.department),
    format('Waitlist baru: %s (%s)', COALESCE(NULLIF(NEW.product_name, ''), NEW.department), NEW.requested_size),
    format('Kontak: %s', NEW.contact));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_waitlist ON public.restock_requests;
CREATE TRIGGER trg_audit_waitlist
  AFTER INSERT ON public.restock_requests
  FOR EACH ROW EXECUTE FUNCTION public.audit_waitlist_trigger();

-- 10. Aktifkan Realtime untuk live feed (aman jika sudah aktif)
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.activity_logs;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
