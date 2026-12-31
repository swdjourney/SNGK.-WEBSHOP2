-- ==========================================================================
-- SNGK. — WEBSHOP2 Tracking & PO Sync Upgrade v4
-- 1. Upgrade track_order(p_code) agar bisa melacak ORDER reguler (SNGK-XXXX)
--    MAUPUN PRE-ORDER (PO-XXXX) termasuk status LUNAS / PRODUCTION / SHIPPED!
-- 2. Tambah trigger otomatis update slot terisi (booked) saat ada PO baru.
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- ==========================================================================

-- Hapus versi lama agar return signature baru bisa dibuat bersih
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
      po.created_at
    FROM public.po_orders po
    WHERE upper(po.code) = upper(trim(p_code))
    LIMIT 1
  )
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.track_order(TEXT) TO anon, authenticated;

-- Trigger: otomatis tambah slot `booked` di po_campaigns saat ada pendaftar PO baru
CREATE OR REPLACE FUNCTION public.increment_po_booked()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.campaign_id IS NOT NULL THEN
    UPDATE public.po_campaigns
    SET booked = booked + GREATEST(1, COALESCE(NEW.qty, 1))
    WHERE id = NEW.campaign_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_po_orders_booked ON public.po_orders;
CREATE TRIGGER trg_po_orders_booked
  AFTER INSERT ON public.po_orders
  FOR EACH ROW EXECUTE FUNCTION public.increment_po_booked();

-- Reload schema cache PostgREST agar fungsi baru langsung aktif
NOTIFY pgrst, 'reload schema';
