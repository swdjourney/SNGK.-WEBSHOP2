-- ==========================================================================
-- SNGK. — WEBSHOP2 Entry Gate 3 Preview Photos v8
-- Menyimpan 3 foto mini pembuka di halaman awal (Splash / Entry Gate)
-- agar bisa diganti langsung dari Admin Studio -> Setelan.
-- Jalankan di Supabase Dashboard -> SQL Editor -> New query -> Run
-- ==========================================================================

ALTER TABLE public.store_settings
  ADD COLUMN IF NOT EXISTS splash_images JSONB NOT NULL DEFAULT '["assets/ls-ram-skull.jpg","assets/boxy-grid-monogram.jpg","assets/ls-mark-your-era.jpg"]'::jsonb;

-- Reload schema cache PostgREST
NOTIFY pgrst, 'reload schema';
