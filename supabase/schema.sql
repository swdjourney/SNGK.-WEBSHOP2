-- ==========================================================================
-- SNGK. — Issue 01 Flagship Archive (SNGK WEBSHOP2)
-- Production Supabase Schema: Tables + Safe RLS + Tracking RPC + Storage
-- Jalankan seluruh script ini di Supabase Dashboard -> SQL Editor -> Run
-- ==========================================================================

-- 1. ADMIN USERS (Whitelist siapa saja yang boleh akses Admin Studio)
CREATE TABLE IF NOT EXISTS public.admin_users (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- Helper function: cek apakah user login ada di admin_users
CREATE OR REPLACE FUNCTION public.is_admin()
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

DROP POLICY IF EXISTS "Admin can read own admin row" ON public.admin_users;
CREATE POLICY "Admin can read own admin row"
  ON public.admin_users FOR SELECT
  TO authenticated
  USING (user_id = auth.uid());

-- 2. STORE SETTINGS (Singleton row id = 1)
CREATE TABLE IF NOT EXISTS public.store_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  brand_name TEXT NOT NULL DEFAULT 'SNGK.',
  handle TEXT NOT NULL DEFAULT 'sngk.official',
  issue_label TEXT NOT NULL DEFAULT 'ISSUE 01 — HEAVYWEIGHT ARCHIVE // GRESIK, ID',
  origin TEXT NOT NULL DEFAULT 'Gresik, Jawa Timur',
  coordinates TEXT NOT NULL DEFAULT '7°10''S 112°39''E',
  whatsapp_number TEXT NOT NULL DEFAULT '62881026084980',
  whatsapp_label TEXT NOT NULL DEFAULT 'Admin 1',
  whatsapp_number_secondary TEXT NOT NULL DEFAULT '6283117100094',
  whatsapp_label_secondary TEXT NOT NULL DEFAULT 'Admin 2',
  instagram_url TEXT NOT NULL DEFAULT 'https://instagram.com/sngk.official',
  tiktok_url TEXT NOT NULL DEFAULT 'https://tiktok.com/@sngk.official',
  free_shipping_threshold INTEGER NOT NULL DEFAULT 500000,
  marquee_text TEXT NOT NULL DEFAULT 'SNGK.OFFICIAL // ISSUE 01 — 240GSM HEAVYWEIGHT COTTON // LIMITED RUN // NO RESTOCK',
  shipping_note TEXT NOT NULL DEFAULT 'Dikirim dari Gresik, Jawa Timur (J&T / JNE). Estimasi 1–3 hari kerja Pulau Jawa.',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read store settings" ON public.store_settings;
CREATE POLICY "Public can read store settings"
  ON public.store_settings FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin can modify store settings" ON public.store_settings;
CREATE POLICY "Admin can modify store settings"
  ON public.store_settings FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

INSERT INTO public.store_settings (id) VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- 3. PRODUCTS TABLE
CREATE TABLE IF NOT EXISTS public.products (
  id BIGSERIAL PRIMARY KEY,
  sku TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  department TEXT NOT NULL DEFAULT 'TOPS',
  sub_category TEXT NOT NULL DEFAULT 'HEAVY TEES',
  category TEXT NOT NULL DEFAULT 'HEAVY TEES',
  tags TEXT[] NOT NULL DEFAULT ARRAY['HEAVY TEES'],
  price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  status TEXT NOT NULL DEFAULT 'READY',
  featured BOOLEAN NOT NULL DEFAULT false,
  colorway TEXT NOT NULL DEFAULT 'Matte Black',
  gsm TEXT NOT NULL DEFAULT '240 GSM Combed Cotton',
  print TEXT NOT NULL DEFAULT 'Plastisol Discharge',
  fit TEXT NOT NULL DEFAULT 'Boxy Fit',
  photo_view TEXT NOT NULL DEFAULT 'FRONT VIEW',
  default_side TEXT NOT NULL DEFAULT 'FRONT',
  image TEXT NOT NULL DEFAULT '',
  image_front TEXT NOT NULL DEFAULT '',
  image_back TEXT NOT NULL DEFAULT '',
  image_focus TEXT NOT NULL DEFAULT 'center 30%',
  sizes TEXT[] NOT NULL DEFAULT ARRAY['S','M','L','XL','XXL'],
  size_chart_type TEXT NOT NULL DEFAULT 'tee',
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read products" ON public.products;
CREATE POLICY "Public can read products"
  ON public.products FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admin can insert products" ON public.products;
CREATE POLICY "Admin can insert products"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin can update products" ON public.products;
CREATE POLICY "Admin can update products"
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin can delete products" ON public.products;
CREATE POLICY "Admin can delete products"
  ON public.products FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- 4. ORDERS TABLE (Checkout WA + Order Tracking)
CREATE TABLE IF NOT EXISTS public.orders (
  id BIGSERIAL PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_address TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total INTEGER NOT NULL DEFAULT 0 CHECK (total >= 0),
  wa_admin TEXT NOT NULL DEFAULT 'Admin 1',
  status TEXT NOT NULL DEFAULT 'PENDING WA',
  courier TEXT NOT NULL DEFAULT '',
  tracking_no TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;

-- Pembeli boleh membuat pesanan baru (checkout WA) tanpa harus login
DROP POLICY IF EXISTS "Public can create orders" ON public.orders;
CREATE POLICY "Public can create orders"
  ON public.orders FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    char_length(trim(code)) >= 4
    AND char_length(trim(customer_name)) >= 1
    AND total >= 0
  );

-- Hanya admin yang bisa melihat daftar lengkap / mengubah / menghapus pesanan
DROP POLICY IF EXISTS "Admin can read orders" ON public.orders;
CREATE POLICY "Admin can read orders"
  ON public.orders FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Admin can update orders" ON public.orders;
CREATE POLICY "Admin can update orders"
  ON public.orders FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admin can delete orders" ON public.orders;
CREATE POLICY "Admin can delete orders"
  ON public.orders FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- Safe Public RPC untuk Track Order (hanya kembalikan status non-sensitif berdasarkan kode tepat)
CREATE OR REPLACE FUNCTION public.track_order(p_code TEXT)
RETURNS TABLE (
  code TEXT,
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
  SELECT o.code, o.status, o.courier, o.tracking_no, o.total, o.created_at
  FROM public.orders o
  WHERE upper(o.code) = upper(trim(p_code))
  LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION public.track_order(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- 4B. EXPLICIT TABLE & SEQUENCE GRANTS (Wajib untuk project Supabase terbaru dengan RLS)
GRANT USAGE ON SCHEMA public TO anon, authenticated;

GRANT SELECT ON public.admin_users TO authenticated;

GRANT SELECT ON public.store_settings TO anon, authenticated;
GRANT INSERT, UPDATE ON public.store_settings TO authenticated;

GRANT SELECT ON public.products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated;

GRANT INSERT ON public.orders TO anon, authenticated;
GRANT SELECT, UPDATE, DELETE ON public.orders TO authenticated;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

-- 5. AUTO UPDATED_AT TRIGGER
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_products_updated ON public.products;
CREATE TRIGGER trg_products_updated
  BEFORE UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_orders_updated ON public.orders;
CREATE TRIGGER trg_orders_updated
  BEFORE UPDATE ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_settings_updated ON public.store_settings;
CREATE TRIGGER trg_settings_updated
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 6. STORAGE BUCKET: product-images (Public Read, Admin Upload/Delete)
INSERT INTO storage.buckets (id, name, public)
VALUES ('product-images', 'product-images', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "Public read product images" ON storage.objects;
CREATE POLICY "Public read product images"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'product-images');

DROP POLICY IF EXISTS "Admin upload product images" ON storage.objects;
CREATE POLICY "Admin upload product images"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'product-images' AND public.is_admin());

DROP POLICY IF EXISTS "Admin update product images" ON storage.objects;
CREATE POLICY "Admin update product images"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin());

DROP POLICY IF EXISTS "Admin delete product images" ON storage.objects;
CREATE POLICY "Admin delete product images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (bucket_id = 'product-images' AND public.is_admin());

-- 7. SEED 6 PRODUK ISSUE 01 (Aman dijalankan ulang / idempotent)
INSERT INTO public.products (
  sku, name, department, sub_category, category, tags, price, stock, status, featured,
  colorway, gsm, print, fit, photo_view, default_side, image, image_front, image_back,
  image_focus, sizes, size_chart_type, description, sort_order
) VALUES
(
  'SGK-01', 'Ram Skull Archive LS', 'TOPS', 'LONG SLEEVE', 'LONG SLEEVE', ARRAY['LONG SLEEVE'],
  195000, 7, 'READY', true, 'Jet Black', '240 GSM Combed Cotton',
  'Plastisol Discharge + Sleeve Thorn Print', 'Relaxed Boxy Long Sleeve',
  'FRONT VIEW', 'FRONT', 'assets/ls-ram-skull.jpg', 'assets/ls-ram-skull.jpg', 'assets/ls-ram-skull-back.jpg',
  'center 28%', ARRAY['S','M','L','XL','XXL'], 'ls',
  'Siluet lengan panjang hitam pekat berbahan 240GSM heavyweight combed cotton dengan ilustrasi tengkorak domba mekanis, tipografi metal SNGK, dan ornamen duri di kedua lengan.',
  1
),
(
  'SGK-02', 'Mark Your Era LS', 'TOPS', 'LONG SLEEVE', 'LONG SLEEVE', ARRAY['LONG SLEEVE'],
  195000, 3, 'LOW', true, 'Washed Charcoal', '240 GSM Washed Cotton',
  'Halftone Photo Print + Brush Sleeve Accents', 'Relaxed Boxy Long Sleeve',
  'FRONT VIEW', 'FRONT', 'assets/ls-mark-your-era.jpg', 'assets/ls-mark-your-era.jpg', 'assets/ls-mark-your-era-back.jpg',
  'center 30%', ARRAY['S','M','L','XL','XXL'], 'ls',
  'Terinspirasi dari arsip panggung bawah tanah. Foto halftone monokrom "MARK YOUR ERA" di atas katun washed charcoal dengan logo SNGK bergaya distressed dan aksen lengan tajam.',
  2
),
(
  'SGK-03', 'Grid Monogram Boxy Tee', 'TOPS', 'HEAVY TEES', 'BOXY FIT', ARRAY['HEAVY TEES','BOXY FIT'],
  165000, 8, 'READY', false, 'Washed Charcoal', '240 GSM Washed Heavy Cotton',
  'Soft-Hand Cream Discharge Back Print', 'Boxy Drop-Shoulder',
  'BACK VIEW', 'BACK', 'assets/boxy-grid-monogram.jpg', '', 'assets/boxy-grid-monogram.jpg',
  'center 34%', ARRAY['S','M','L','XL','XXL'], 'tee',
  'Kaos boxy-fit berwarna washed charcoal dengan sablon punggung monogram serif "SN / GK" berwarna krem, lengkap dengan garis grid arsitektural dan crop marks presisi.',
  3
),
(
  'SGK-04', 'Slate Serif Boxy Tee', 'TOPS', 'HEAVY TEES', 'HEAVY TEES', ARRAY['HEAVY TEES','BOXY FIT'],
  165000, 6, 'READY', false, 'Washed Slate Grey', '240 GSM Washed Heavy Cotton',
  'Matte Black Stencil Serif + Crimson Square Mark', 'Boxy Drop-Shoulder',
  'BACK VIEW', 'BACK', 'assets/boxy-slate-underline.jpg', '', 'assets/boxy-slate-underline.jpg',
  'center 32%', ARRAY['S','M','L','XL','XXL'], 'tee',
  'Warna washed slate grey yang tenang dan kontras tajam. Menampilkan grafis tipografi serif "SNGK" terpotong garis horizontal dengan tanda titik merah ikonik di bagian belakang.',
  4
),
(
  'SGK-05', 'Raven & Skull LS', 'TOPS', 'LONG SLEEVE', 'LONG SLEEVE', ARRAY['LONG SLEEVE'],
  195000, 4, 'LOW', true, 'Washed Charcoal', '240 GSM Washed Cotton',
  'High-Detail White Discharge Ink', 'Relaxed Boxy Long Sleeve',
  'FRONT VIEW', 'FRONT', 'assets/ls-raven-skull.jpg', 'assets/ls-raven-skull.jpg', 'assets/ls-raven-skull-back.jpg',
  'center 30%', ARRAY['S','M','L','XL','XXL'], 'ls',
  'Lengan panjang washed charcoal dengan ilustrasi gagak di atas tengkorak yang dililit kawat berduri. Dipadukan wordmark SNGK bergerigi dan rib cuff tebal anti melar.',
  5
),
(
  'SGK-06', 'Reaper Chord LS', 'TOPS', 'LONG SLEEVE', 'LONG SLEEVE', ARRAY['LONG SLEEVE'],
  195000, 5, 'READY', false, 'Washed Charcoal', '240 GSM Washed Cotton',
  'High-Detail White Discharge Ink', 'Relaxed Boxy Long Sleeve',
  'FRONT VIEW', 'FRONT', 'assets/ls-guitar-reaper.jpg', 'assets/ls-guitar-reaper.jpg', '',
  'center 30%', ARRAY['S','M','L','XL','XXL'], 'ls',
  'Artikel grafis edisi terbatas bergaya retro metal. Ilustrasi grim reaper memainkan gitar elektrik dengan bilah sabit di atas katun washed charcoal 240GSM.',
  6
)
ON CONFLICT (sku) DO NOTHING;

-- ==========================================================================
-- LANGKAH TERAKHIR UNTUK MENGAKTIFKAN ADMIN LOGIN:
-- 1. Buka Supabase Dashboard -> Authentication -> Users -> Add user
--    (buat email + password admin kamu, centang "Auto Confirm User")
-- 2. Setelah user dibuat, jalankan query berikut (ganti email-nya):
--
-- INSERT INTO public.admin_users (user_id, email)
-- SELECT id, email FROM auth.users WHERE email = 'EMAIL_ADMIN_KAMU@gmail.com'
-- ON CONFLICT (user_id) DO NOTHING;
-- ==========================================================================
