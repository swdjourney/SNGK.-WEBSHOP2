# SNGK. — Issue 01 Flagship Archive (Webshop v2)

Luxury dark-editorial streetwear webshop (desktop & mobile) for **sngk.official** featuring:

- **Cinematic Entry Gate** with monogram wallpaper & live WIB clock
- **Two-Tier Category & Filter Architecture** (`ALL`, `TOPS`, `OUTERWEAR`, `HEADWEAR`, `BAGS`, `ACCESSORIES` + contextual sub-categories, `READY ONLY`, sort & live search)
- **3D Interactive Front / Back Garment Flip** with hover dwell (desktop), center-viewport dwell (mobile), modal auto-flip (stops when user picks `FRONT` or `BACK`), swipe-to-flip, and zoom/pan inspection
- **Fast Dual-Layer Magnetic Cursor** with velocity stretch, sparkle trail & click ripple (desktop only)
- **Dual WhatsApp Admin Checkout** (Admin 1 & Admin 2) + persistent cart & free-shipping progress bar
- **Order Tracking Modal** synced with admin status & tracking numbers
- **SNGK. Admin Studio** (`/admin.html`) for Overview, Catalog CRUD (front/back photo upload), Orders, Settings & JSON Backup

## Files

- `index.html` — Storefront
- `admin.html` — Admin Studio (default local PIN: `2026`, change in Settings)
- `css/styles.css` & `css/admin.css` — Stylesheets
- `js/products.js` — Store config, taxonomy & catalog seed
- `js/app.js` — Storefront logic
- `js/admin.js` — Admin Studio logic
- `assets/` — Real studio flatlay photos & embossed monogram background
- `manifest.webmanifest` — Mobile Home Screen manifest

## Local Preview

```bash
python -m http.server 8000
```

Open `http://localhost:8000` (storefront) or `http://localhost:8000/admin.html` (admin).

## Next Step

Connect **Supabase** project `SNGK WEBSHOP2` (Postgres + Auth + Storage + RLS) to replace local browser storage overrides for multi-device production deployment.
