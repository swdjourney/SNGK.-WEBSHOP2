-- ==========================================================================
-- SNGK. — WEBSHOP2 Security & Owner Approval Upgrade v10
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent) di atas schema v1–v9.
--
-- Fitur Utama v10:
-- 1. Owner Approval Gate (Admin 2 WAJIB dikonfirmasi Owner sebelum akses):
--    - Tabel admin_access_requests + RLS ketat (Owner kelola, Admin 2 baca miliknya saja).
--    - RPC request_admin_access() : Owner bypass otomatis, Admin 2 masuk antrean PENDING.
--    - RPC decide_admin_access()  : Owner Setujui (12j/24j), Tolak, atau Cabut Akses.
--    - public.is_admin() diperketat di server PostgreSQL: Admin 2 tanpa izin aktif
--      otomatis DITOLAK di level database (tidak cuma di UI!).
--    - Realtime aktif pada admin_access_requests.
-- 2. Spam Blacklist Server-Side (blocked_actors):
--    - Blokir nomor WA ('PHONE') atau perangkat ('DEVICE').
--    - Trigger BEFORE INSERT pada orders & po_orders menolak nomor terblokir.
--    - RPC block_actor(), unblock_actor(), check_actor_blocked().
-- 3. Deteksi Perangkat Baru Admin (known_admin_devices):
--    - RPC check_admin_new_device() menandai HIGH RISK jika admin login di HP/laptop baru.
-- 4. Ringkasan Admin Aktif:
--    - RPC get_admin_overview() khusus Owner untuk melihat status semua akun admin.
-- ==========================================================================

-- Helper internal: normalisasi nomor HP/WA (62812... / +62 812-... -> 0812...)
CREATE OR REPLACE FUNCTION public._norm_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v TEXT := regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g');
BEGIN
  IF v LIKE '62%' AND length(v) > 4 THEN
    v := '0' || substr(v, 3);
  END IF;
  RETURN v;
END;
$$;

-- Helper internal: cek keanggotaan murni tabel admin_users (tanpa cek approval)
CREATE OR REPLACE FUNCTION public._is_registered_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admin_users WHERE user_id = auth.uid()
  );
$$;

GRANT EXECUTE ON FUNCTION public._is_registered_admin() TO authenticated;

-- 1. TABEL ANTREAN PERSETUJUAN LOGIN ADMIN 2
CREATE TABLE IF NOT EXISTS public.admin_access_requests (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL DEFAULT '',
  device_id TEXT NOT NULL,
  device_info TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'REVOKED')),
  approved_until TIMESTAMPTZ,
  decided_by TEXT NOT NULL DEFAULT '',
  decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, device_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_access_status ON public.admin_access_requests (status, updated_at DESC);

ALTER TABLE public.admin_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manage admin access requests" ON public.admin_access_requests;
CREATE POLICY "Owner manage admin access requests"
  ON public.admin_access_requests FOR ALL
  TO authenticated
  USING (public.is_owner())
  WITH CHECK (public.is_owner());

DROP POLICY IF EXISTS "Admin read own access request" ON public.admin_access_requests;
CREATE POLICY "Admin read own access request"
  ON public.admin_access_requests FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

GRANT SELECT ON public.admin_access_requests TO authenticated;
GRANT ALL ON public.admin_access_requests TO authenticated; -- tetap dibatasi RLS di atas

-- Perketat public.is_admin() di level PostgreSQL:
-- Owner (swd.journey@gmail.com) SELALU true; Admin 2 WAJIB punya persetujuan aktif (belum kedaluwarsa).
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT public.is_owner() OR (
    EXISTS (SELECT 1 FROM public.admin_users WHERE user_id = auth.uid())
    AND EXISTS (
      SELECT 1 FROM public.admin_access_requests
      WHERE user_id = auth.uid()
        AND status = 'APPROVED'
        AND (approved_until IS NULL OR approved_until > now())
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- 2. RPC: ADMIN 2 MEMINTA / CEK STATUS PERSETUJUAN AKSES DARI OWNER
CREATE OR REPLACE FUNCTION public.request_admin_access(
  p_device_id TEXT DEFAULT '',
  p_device_info TEXT DEFAULT '',
  p_re_request BOOLEAN DEFAULT false
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT := '';
  v_dev_id TEXT := upper(left(trim(COALESCE(p_device_id, '')), 64));
  v_dev_info TEXT := left(trim(COALESCE(p_device_info, '')), 120);
  v_row public.admin_access_requests%ROWTYPE;
  v_new_req BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR NOT public._is_registered_admin() THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Unauthorized');
  END IF;

  SELECT COALESCE(email, '') INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_dev_id = '' THEN v_dev_id := 'DEV-UNKNOWN'; END IF;

  -- Owner selalu lolos tanpa perlu approval
  IF public.is_owner() THEN
    RETURN jsonb_build_object(
      'ok', true,
      'is_owner', true,
      'status', 'APPROVED',
      'approved_until', null,
      'new_request', false,
      'device_id', v_dev_id,
      'email', v_email
    );
  END IF;

  SELECT * INTO v_row
  FROM public.admin_access_requests
  WHERE user_id = v_uid AND device_id = v_dev_id
  LIMIT 1;

  IF NOT FOUND THEN
    INSERT INTO public.admin_access_requests (user_id, email, device_id, device_info, status)
    VALUES (v_uid, v_email, v_dev_id, v_dev_info, 'PENDING')
    RETURNING * INTO v_row;
    v_new_req := true;

    PERFORM public._write_log(
      'ADMIN', v_email, 'AUTH', 'ACCESS_REQUESTED', 'HIGH', v_dev_id,
      format('Staf Admin (%s) meminta izin akses dari perangkat %s', v_email, COALESCE(NULLIF(v_dev_info, ''), v_dev_id)),
      format('Device ID: %s | Menunggu konfirmasi Super Admin di /security.html', v_dev_id),
      '', v_dev_id, v_dev_info
    );
  ELSE
    -- Jika masa izin habis, otomatis kembali PENDING
    IF v_row.status = 'APPROVED' AND v_row.approved_until IS NOT NULL AND v_row.approved_until <= now() THEN
      UPDATE public.admin_access_requests
      SET status = 'PENDING', approved_until = NULL, device_info = v_dev_info, updated_at = now()
      WHERE id = v_row.id
      RETURNING * INTO v_row;
      v_new_req := true;

      PERFORM public._write_log(
        'ADMIN', v_email, 'AUTH', 'ACCESS_EXPIRED', 'WARN', v_dev_id,
        format('Masa akses Staf Admin (%s) berakhir — meminta ulang konfirmasi', v_email),
        format('Device ID: %s', v_dev_id),
        '', v_dev_id, v_dev_info
      );
    -- Jika user menekan Minta Ulang Akses (rate-limit 2 menit agar tidak spam Telegram)
    ELSIF p_re_request AND v_row.status IN ('REJECTED', 'REVOKED') AND v_row.updated_at < (now() - interval '2 minutes') THEN
      UPDATE public.admin_access_requests
      SET status = 'PENDING', approved_until = NULL, device_info = v_dev_info, updated_at = now()
      WHERE id = v_row.id
      RETURNING * INTO v_row;
      v_new_req := true;

      PERFORM public._write_log(
        'ADMIN', v_email, 'AUTH', 'ACCESS_RE_REQUESTED', 'HIGH', v_dev_id,
        format('Staf Admin (%s) mengajukan ulang permintaan akses', v_email),
        format('Device ID: %s | Sebelumnya: %s', v_dev_id, 'ditolak/dicabut'),
        '', v_dev_id, v_dev_info
      );
    ELSE
      -- Perbarui label perangkat bila berubah
      UPDATE public.admin_access_requests
      SET device_info = CASE WHEN v_dev_info <> '' THEN v_dev_info ELSE device_info END,
          email = CASE WHEN v_email <> '' THEN v_email ELSE email END
      WHERE id = v_row.id;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'is_owner', false,
    'request_id', v_row.id,
    'status', v_row.status,
    'approved_until', v_row.approved_until,
    'new_request', v_new_req,
    'device_id', v_row.device_id,
    'device_info', v_row.device_info,
    'email', v_row.email,
    'decided_at', v_row.decided_at
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.request_admin_access(TEXT, TEXT, BOOLEAN) TO authenticated;

-- 3. RPC: OWNER MENYETUJUI / MENOLAK / MENCABUT AKSES ADMIN 2
CREATE OR REPLACE FUNCTION public.decide_admin_access(
  p_request_id BIGINT,
  p_decision TEXT,
  p_hours INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_dec TEXT := upper(trim(COALESCE(p_decision, '')));
  v_hours INT := GREATEST(1, LEAST(720, COALESCE(p_hours, 12)));
  v_owner_email TEXT := '';
  v_row public.admin_access_requests%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner only';
  END IF;

  SELECT COALESCE(email, 'owner') INTO v_owner_email FROM auth.users WHERE id = auth.uid();

  SELECT * INTO v_row FROM public.admin_access_requests WHERE id = p_request_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Permintaan tidak ditemukan');
  END IF;

  IF v_dec = 'APPROVE' THEN
    UPDATE public.admin_access_requests
    SET status = 'APPROVED',
        approved_until = now() + make_interval(hours => v_hours),
        decided_by = v_owner_email,
        decided_at = now(),
        updated_at = now()
    WHERE id = p_request_id
    RETURNING * INTO v_row;

    PERFORM public._write_log(
      'ADMIN', v_owner_email, 'SECURITY', 'ACCESS_APPROVED', 'WARN', v_row.device_id,
      format('Super Admin menyetujui akses %s selama %s jam', v_row.email, v_hours),
      format('Device: %s (%s) | Berlaku s/d: %s', v_row.device_id, v_row.device_info, v_row.approved_until),
      '', v_row.device_id, v_row.device_info
    );
  ELSIF v_dec = 'REJECT' THEN
    UPDATE public.admin_access_requests
    SET status = 'REJECTED',
        approved_until = NULL,
        decided_by = v_owner_email,
        decided_at = now(),
        updated_at = now()
    WHERE id = p_request_id
    RETURNING * INTO v_row;

    PERFORM public._write_log(
      'ADMIN', v_owner_email, 'SECURITY', 'ACCESS_REJECTED', 'WARN', v_row.device_id,
      format('Super Admin MENOLAK akses %s', v_row.email),
      format('Device: %s (%s)', v_row.device_id, v_row.device_info),
      '', v_row.device_id, v_row.device_info
    );
  ELSIF v_dec = 'REVOKE' THEN
    UPDATE public.admin_access_requests
    SET status = 'REVOKED',
        approved_until = NULL,
        decided_by = v_owner_email,
        decided_at = now(),
        updated_at = now()
    WHERE id = p_request_id
    RETURNING * INTO v_row;

    PERFORM public._write_log(
      'ADMIN', v_owner_email, 'SECURITY', 'ACCESS_REVOKED', 'HIGH', v_row.device_id,
      format('Super Admin MENCABUT akses %s', v_row.email),
      format('Device: %s (%s) — sesi admin langsung dikunci', v_row.device_id, v_row.device_info),
      '', v_row.device_id, v_row.device_info
    );
  ELSE
    RETURN jsonb_build_object('ok', false, 'error', 'Keputusan tidak valid');
  END IF;

  RETURN jsonb_build_object('ok', true, 'request', to_jsonb(v_row));
END;
$$;

GRANT EXECUTE ON FUNCTION public.decide_admin_access(BIGINT, TEXT, INT) TO authenticated;

-- 4. TABEL BLACKLIST SPAM SERVER-SIDE (blocked_actors)
CREATE TABLE IF NOT EXISTS public.blocked_actors (
  id BIGSERIAL PRIMARY KEY,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('PHONE', 'DEVICE')),
  actor_value TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT 'Spam / penyalahgunaan',
  blocked_by TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (actor_type, actor_value)
);

ALTER TABLE public.blocked_actors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner manage blocked actors" ON public.blocked_actors;
CREATE POLICY "Owner manage blocked actors"
  ON public.blocked_actors FOR ALL
  TO authenticated
  USING (public.is_owner())
  WITH CHECK (public.is_owner());

GRANT ALL ON public.blocked_actors TO authenticated;

-- RPC cek blokir (aman untuk pembeli anonim saat checkout / Open PO)
CREATE OR REPLACE FUNCTION public.check_actor_blocked(
  p_phone TEXT DEFAULT '',
  p_device_id TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := public._norm_phone(p_phone);
  v_dev TEXT := upper(trim(COALESCE(p_device_id, '')));
  v_hit public.blocked_actors%ROWTYPE;
BEGIN
  IF v_dev <> '' AND v_dev <> 'DEV-UNKNOWN' THEN
    SELECT * INTO v_hit
    FROM public.blocked_actors
    WHERE actor_type = 'DEVICE' AND upper(actor_value) = v_dev
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('blocked', true, 'match_type', 'DEVICE', 'reason', v_hit.reason);
    END IF;
  END IF;

  IF v_phone <> '' AND length(v_phone) >= 6 THEN
    SELECT * INTO v_hit
    FROM public.blocked_actors
    WHERE actor_type = 'PHONE' AND public._norm_phone(actor_value) = v_phone
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('blocked', true, 'match_type', 'PHONE', 'reason', v_hit.reason);
    END IF;
  END IF;

  RETURN jsonb_build_object('blocked', false);
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_actor_blocked(TEXT, TEXT) TO anon, authenticated;

-- RPC blokir pelaku (khusus Owner)
CREATE OR REPLACE FUNCTION public.block_actor(
  p_type TEXT,
  p_value TEXT,
  p_reason TEXT DEFAULT 'Spam / penyalahgunaan'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_type TEXT := upper(trim(COALESCE(p_type, '')));
  v_val TEXT := trim(COALESCE(p_value, ''));
  v_reason TEXT := left(COALESCE(NULLIF(trim(p_reason), ''), 'Spam / penyalahgunaan'), 240);
  v_owner_email TEXT := '';
  v_row public.blocked_actors%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner only';
  END IF;

  IF v_type NOT IN ('PHONE', 'DEVICE') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Tipe harus PHONE atau DEVICE');
  END IF;

  IF v_type = 'PHONE' THEN
    v_val := public._norm_phone(v_val);
    IF length(v_val) < 6 THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Nomor WA tidak valid');
    END IF;
  ELSE
    v_val := upper(v_val);
    IF length(v_val) < 5 OR v_val = 'DEV-UNKNOWN' THEN
      RETURN jsonb_build_object('ok', false, 'error', 'Device ID tidak valid');
    END IF;
  END IF;

  SELECT COALESCE(email, 'owner') INTO v_owner_email FROM auth.users WHERE id = auth.uid();

  INSERT INTO public.blocked_actors (actor_type, actor_value, reason, blocked_by)
  VALUES (v_type, v_val, v_reason, v_owner_email)
  ON CONFLICT (actor_type, actor_value)
  DO UPDATE SET reason = EXCLUDED.reason, blocked_by = EXCLUDED.blocked_by, created_at = now()
  RETURNING * INTO v_row;

  PERFORM public._write_log(
    'ADMIN', v_owner_email, 'SECURITY', 'ACTOR_BLOCKED', 'WARN', v_val,
    format('Memblokir %s: %s', v_type, v_val),
    format('Alasan: %s', v_reason),
    '', CASE WHEN v_type = 'DEVICE' THEN v_val ELSE '' END, ''
  );

  RETURN jsonb_build_object('ok', true, 'entry', to_jsonb(v_row));
END;
$$;

GRANT EXECUTE ON FUNCTION public.block_actor(TEXT, TEXT, TEXT) TO authenticated;

-- RPC buka blokir (khusus Owner)
CREATE OR REPLACE FUNCTION public.unblock_actor(p_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.blocked_actors%ROWTYPE;
  v_owner_email TEXT := '';
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner only';
  END IF;

  SELECT COALESCE(email, 'owner') INTO v_owner_email FROM auth.users WHERE id = auth.uid();

  DELETE FROM public.blocked_actors WHERE id = p_id RETURNING * INTO v_row;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Data blokir tidak ditemukan');
  END IF;

  PERFORM public._write_log(
    'ADMIN', v_owner_email, 'SECURITY', 'ACTOR_UNBLOCKED', 'INFO', v_row.actor_value,
    format('Membuka blokir %s: %s', v_row.actor_type, v_row.actor_value),
    ''
  );

  RETURN jsonb_build_object('ok', true);
END;
$$;

GRANT EXECUTE ON FUNCTION public.unblock_actor(BIGINT) TO authenticated;

-- Trigger BEFORE INSERT untuk memblokir nomor WA di server PostgreSQL (orders & po_orders)
CREATE OR REPLACE FUNCTION public.enforce_phone_not_blocked()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := public._norm_phone(NEW.customer_phone);
BEGIN
  IF v_phone <> '' AND length(v_phone) >= 6 THEN
    IF EXISTS (
      SELECT 1 FROM public.blocked_actors
      WHERE actor_type = 'PHONE'
        AND public._norm_phone(actor_value) = v_phone
    ) THEN
      RAISE EXCEPTION 'Maaf, nomor WhatsApp ini tidak dapat membuat pesanan (diblokir admin).'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_orders_phone ON public.orders;
CREATE TRIGGER trg_block_orders_phone
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_phone_not_blocked();

DROP TRIGGER IF EXISTS trg_block_po_orders_phone ON public.po_orders;
CREATE TRIGGER trg_block_po_orders_phone
  BEFORE INSERT ON public.po_orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_phone_not_blocked();

-- 5. DETEKSI PERANGKAT BARU ADMIN (known_admin_devices)
CREATE TABLE IF NOT EXISTS public.known_admin_devices (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL,
  device_id TEXT NOT NULL,
  device_info TEXT NOT NULL DEFAULT '',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (email, device_id)
);

ALTER TABLE public.known_admin_devices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Owner read known admin devices" ON public.known_admin_devices;
CREATE POLICY "Owner read known admin devices"
  ON public.known_admin_devices FOR SELECT
  TO authenticated
  USING (public.is_owner());

GRANT SELECT ON public.known_admin_devices TO authenticated;

CREATE OR REPLACE FUNCTION public.check_admin_new_device(
  p_device_id TEXT DEFAULT '',
  p_device_info TEXT DEFAULT ''
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email TEXT := '';
  v_dev_id TEXT := upper(left(trim(COALESCE(p_device_id, '')), 64));
  v_dev_info TEXT := left(trim(COALESCE(p_device_info, '')), 120);
  v_is_new BOOLEAN := false;
BEGIN
  IF auth.uid() IS NULL OR NOT public._is_registered_admin() THEN
    RETURN jsonb_build_object('ok', false, 'new_device', false);
  END IF;

  SELECT lower(COALESCE(email, '')) INTO v_email FROM auth.users WHERE id = auth.uid();
  IF v_email = '' THEN
    RETURN jsonb_build_object('ok', false, 'new_device', false);
  END IF;
  IF v_dev_id = '' THEN v_dev_id := 'DEV-UNKNOWN'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.known_admin_devices
    WHERE email = v_email AND device_id = v_dev_id
  ) THEN
    UPDATE public.known_admin_devices
    SET last_seen_at = now(),
        device_info = CASE WHEN v_dev_info <> '' THEN v_dev_info ELSE device_info END
    WHERE email = v_email AND device_id = v_dev_id;
  ELSE
    INSERT INTO public.known_admin_devices (email, device_id, device_info)
    VALUES (v_email, v_dev_id, v_dev_info);
    v_is_new := true;

    PERFORM public._write_log(
      'ADMIN', v_email, 'AUTH', 'NEW_DEVICE_LOGIN', 'HIGH', v_dev_id,
      format('PERANGKAT BARU: %s login dari %s', v_email, COALESCE(NULLIF(v_dev_info, ''), v_dev_id)),
      format('Device ID baru: %s (belum pernah terlihat sebelumnya untuk akun ini)', v_dev_id),
      '', v_dev_id, v_dev_info
    );
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'new_device', v_is_new,
    'email', v_email,
    'device_id', v_dev_id,
    'device_info', v_dev_info
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_admin_new_device(TEXT, TEXT) TO authenticated;

-- 6. RPC RINGKASAN SEMUA ADMIN AKTIF (Khusus Owner)
CREATE OR REPLACE FUNCTION public.get_admin_overview()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_result JSONB := '[]'::jsonb;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: owner only';
  END IF;

  SELECT COALESCE(jsonb_agg(item ORDER BY (item->>'is_owner')::boolean DESC, item->>'email' ASC), '[]'::jsonb)
  INTO v_result
  FROM (
    SELECT jsonb_build_object(
      'email', lower(COALESCE(u.email, a.email)),
      'is_owner', lower(COALESCE(u.email, a.email)) = 'swd.journey@gmail.com',
      'last_sign_in_at', u.last_sign_in_at,
      'actions_7d', (
        SELECT COUNT(*) FROM public.activity_logs l
        WHERE lower(l.actor_email) = lower(COALESCE(u.email, a.email))
      ),
      'last_action_at', (
        SELECT MAX(l.created_at) FROM public.activity_logs l
        WHERE lower(l.actor_email) = lower(COALESCE(u.email, a.email))
      ),
      'known_devices', (
        SELECT COUNT(*) FROM public.known_admin_devices d
        WHERE d.email = lower(COALESCE(u.email, a.email))
      ),
      'active_approved_devices', (
        SELECT COUNT(*) FROM public.admin_access_requests r
        WHERE r.user_id = a.user_id
          AND r.status = 'APPROVED'
          AND (r.approved_until IS NULL OR r.approved_until > now())
      )
    ) AS item
    FROM public.admin_users a
    JOIN auth.users u ON u.id = a.user_id
  ) t;

  RETURN v_result;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_admin_overview() TO authenticated;

-- 7. Aktifkan Realtime untuk antrean persetujuan Admin 2
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_access_requests;
EXCEPTION
  WHEN OTHERS THEN NULL;
END $$;

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
