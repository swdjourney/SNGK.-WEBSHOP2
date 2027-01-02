-- ==========================================================================
-- SNGK. — WEBSHOP2 Security Read-Only Viewer Upgrade v11
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- Aman dijalankan berulang (idempotent) di atas schema v1–v10.
--
-- Fitur Utama v11:
-- 1. Staf Admin BISA membuka /security.html sebagai PEMANTAU (READ-ONLY)
--    HANYA JIKA diizinkan secara eksplisit oleh Super Admin.
-- 2. Default izin lihat Security = FALSE (saat ACC login Admin Studio,
--    Staf Admin tetap belum bisa buka /security.html sampai Anda aktifkan).
-- 3. Proteksi KETAT di level PostgreSQL RLS:
--    - Staf Admin hanya boleh SELECT (lihat log, audit, daftar admin, blacklist).
--    - SEMUA aksi ubah/hapus/blokir/ACC/cabut/cleanup TETAP 100% milik Super Admin!
-- ==========================================================================

-- 1. Kolom izin lihat Security (default FALSE)
ALTER TABLE public.admin_access_requests
  ADD COLUMN IF NOT EXISTS can_view_security BOOLEAN NOT NULL DEFAULT false;

-- 2. Fungsi pengecekan siapa yang boleh MELIHAT (READ-ONLY) Security Monitor
CREATE OR REPLACE FUNCTION public.can_view_security()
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
        AND can_view_security = true
        AND (approved_until IS NULL OR approved_until > now())
    )
  );
$$;

GRANT EXECUTE ON FUNCTION public.can_view_security() TO authenticated;

-- 3. RPC khusus Super Admin untuk memberi / mencabut izin Lihat Security
CREATE OR REPLACE FUNCTION public.set_staff_security_view(
  p_request_id BIGINT,
  p_allow BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin_email TEXT := '';
  v_row public.admin_access_requests%ROWTYPE;
BEGIN
  IF NOT public.is_owner() THEN
    RAISE EXCEPTION 'Unauthorized: Super Admin only';
  END IF;

  SELECT COALESCE(email, 'super-admin') INTO v_admin_email FROM auth.users WHERE id = auth.uid();

  UPDATE public.admin_access_requests
  SET can_view_security = COALESCE(p_allow, false),
      updated_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Data permintaan tidak ditemukan');
  END IF;

  PERFORM public._write_log(
    'ADMIN', v_admin_email, 'SECURITY',
    CASE WHEN v_row.can_view_security THEN 'SEC_VIEW_GRANTED' ELSE 'SEC_VIEW_REVOKED' END,
    'WARN', v_row.device_id,
    CASE
      WHEN v_row.can_view_security THEN format('Super Admin mengizinkan %s melihat Security Monitor (Read-Only)', v_row.email)
      ELSE format('Super Admin mencabut izin lihat Security Monitor dari %s', v_row.email)
    END,
    format('Device: %s (%s)', v_row.device_id, v_row.device_info),
    '', v_row.device_id, v_row.device_info
  );

  RETURN jsonb_build_object('ok', true, 'request', to_jsonb(v_row));
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_staff_security_view(BIGINT, BOOLEAN) TO authenticated;

-- 4. Jika akses perangkat dicabut/ditolak, otomatis matikan juga izin lihat Security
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
    RAISE EXCEPTION 'Unauthorized: Super Admin only';
  END IF;

  SELECT COALESCE(email, 'super-admin') INTO v_owner_email FROM auth.users WHERE id = auth.uid();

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
        can_view_security = false,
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
        can_view_security = false,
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

-- 5. Perbarui RLS SELECT saja (DELETE/INSERT/UPDATE tetap KHUSUS Super Admin!)
DROP POLICY IF EXISTS "Owner read activity logs" ON public.activity_logs;
CREATE POLICY "Owner read activity logs"
  ON public.activity_logs FOR SELECT
  TO authenticated
  USING (public.can_view_security());

-- blocked_actors: pisah SELECT (read-only viewer) dan write (Super Admin only)
DROP POLICY IF EXISTS "Owner manage blocked actors" ON public.blocked_actors;
DROP POLICY IF EXISTS "Security viewer read blocked actors" ON public.blocked_actors;
DROP POLICY IF EXISTS "Owner insert blocked actors" ON public.blocked_actors;
DROP POLICY IF EXISTS "Owner update blocked actors" ON public.blocked_actors;
DROP POLICY IF EXISTS "Owner delete blocked actors" ON public.blocked_actors;

CREATE POLICY "Security viewer read blocked actors"
  ON public.blocked_actors FOR SELECT
  TO authenticated
  USING (public.can_view_security());

CREATE POLICY "Owner insert blocked actors"
  ON public.blocked_actors FOR INSERT
  TO authenticated
  WITH CHECK (public.is_owner());

CREATE POLICY "Owner update blocked actors"
  ON public.blocked_actors FOR UPDATE
  TO authenticated
  USING (public.is_owner())
  WITH CHECK (public.is_owner());

CREATE POLICY "Owner delete blocked actors"
  ON public.blocked_actors FOR DELETE
  TO authenticated
  USING (public.is_owner());

DROP POLICY IF EXISTS "Owner read known admin devices" ON public.known_admin_devices;
CREATE POLICY "Owner read known admin devices"
  ON public.known_admin_devices FOR SELECT
  TO authenticated
  USING (public.can_view_security());

-- 6. Izinkan pemantau read-only membaca daftar akun admin (tanpa hak ubah apa pun)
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
  IF NOT public.can_view_security() THEN
    RAISE EXCEPTION 'Unauthorized: security view access required';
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

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
