# SNGK. — Roadmap & Catatan Pengembangan Ke Depan

Dokumen ini berisi daftar fitur, otomasi, dan persiapan jangka panjang untuk **SNGK. — Issue 01 Flagship Archive** agar mudah dicentang dan dieksekusi bertahap.

---

## Status Fondasi Saat Ini (Sudah Live)
- **Hosting:** Vercel (`https://sngk-webshop2.vercel.app/`)
- **Database, Auth, Storage & Realtime:** Supabase (`SNGK WEBSHOP2`)
- **Halaman Aktif:**
  - Toko Pembeli (`/`) — katalog, lightbox zoom 3D Open PO, mode gelap/terang, checkout atomik (`create_order_atomic`), reservasi stok, upload bukti bayar, lacak order.
  - Admin Studio (`/admin.html`) — katalog, stok per ukuran, HPP/margin, verifikasi mutasi, cetak label, Open PO + rekap ukuran `.xls`, waitlist, 3 foto pembuka, export Excel `.xls`.
  - Security Monitor (`/security.html`) — `Ringkasan`, `Log Aktivitas`, `Audit Pembayaran`, `Akses & Blacklist`, Threat Radar, Lockdown Toko 1-klik, Blacklist WA/Device server-side, deteksi perangkat baru admin, aturan Staf Admin **wajib 30 hari + auto-logout 7 hari tidak aktif**, dan mode **`READ-ONLY`** opsional untuk Staf Admin.
- **Notifikasi:** Bot Telegram `@sngk_order_bot` via Supabase Edge Function `notify-order`.

---

## Checklist Sebelum Mulai Promosi (Wajib Cek)
- [ ] Ganti nomor rekening contoh (`BCA — 1922`) ke nomor rekening asli di **Admin Studio → Setelan**.
- [ ] Upload **QRIS resmi** terbaru jika memakai metode QRIS.
- [ ] Pastikan **`supabase/schema-splash-v8.sql`** sudah dijalankan jika ingin mengubah 3 foto pembuka.
- [ ] Pastikan **`supabase/schema-security-v11.sql`** sudah dijalankan agar aturan **30 hari + 7 hari tidak aktif + Read-Only Security Staf Admin** aktif di database.
- [ ] Pastikan token bot Telegram yang aktif di Secrets Edge Function sudah yang baru (hasil `/revoke`) dan hapus fungsi sisa lama jika masih ada (mis. `dynamic-api`).
- [ ] Uji 1× alur lengkap: checkout → upload bukti → notif Telegram → verifikasi di Admin Studio → cek muncul di `/security.html → Audit Pembayaran`.

---

## Tahap 1 — Kepercayaan Brand & Persiapan Iklan *(Prioritas Awal)*
- [ ] **Domain Sendiri** — sambung ke Vercel *(gratis setup, biaya domain tahunan)*
  - Opsi hemat: `.my.id` (±Rp 15.000 – Rp 35.000 / tahun)
  - Opsi profesional: `.com` (±Rp 140.000 – Rp 180.000 / tahun) atau `.id` (±Rp 200.000 – Rp 250.000 / tahun)
- [ ] **Cloudflare di Depan Domain** *(Gratis)* — proteksi anti-DDoS/bot spam + cache gambar lebih cepat.
- [ ] **Google Analytics & Search Console** *(Gratis)* — pantau jumlah pengunjung, produk terfavorit, dan sumber trafik (IG, TikTok, Google).
- [ ] **Meta Pixel (IG/FB) & TikTok Pixel** *(Gratis pasang)* — tracking & *retargeting* pengunjung yang belum menyelesaikan checkout saat mulai beriklan.
- [ ] **Kode Voucher / Diskon (`DROP10`, `BUNDLE2`)** *(Gratis)* — untuk promo opening, bundling, atau kode khusus KOL/influencer.
- [ ] **Galeri Testimoni / Lookbook Pembeli** *(Gratis)* — tampilkan foto pembeli asli untuk menaikkan tingkat kepercayaan.

---

## Tahap 2 — Pengalaman Pembeli & Otomasi Ringan *(Saat Order Mulai Rutin)*
- [ ] **API Ongkir Otomatis Level Kota (RajaOngkir)** *(Ada kuota gratis)* — dipasang lewat Supabase Edge Function agar API key tetap aman.
- [ ] **Notifikasi Email Invoice & Resi Otomatis (Resend)** *(Gratis ±3.000 email/bulan)* — pembeli otomatis menerima email konfirmasi saat order dibuat, diverifikasi, dan dikirim.
- [ ] **PWA (Install Jadi Aplikasi di HP)** *(Gratis)* — ikon SNGK. bisa ditambahkan ke layar utama HP pembeli & admin tanpa harus upload ke Play Store.
- [ ] **Flash Drop Countdown / Early Access** *(Gratis)* — akses duluan pakai link/password khusus untuk pembeli loyal sebelum drop dibuka untuk umum.
- [ ] **Akun Member Pembeli (Opsional)** *(Gratis di Supabase)* — simpan alamat & riwayat order permanen lintas perangkat.

---

## Tahap 3 — Skala Menengah & Besar *(Saat Order Harian Sudah Padat)*
- [ ] **Payment Gateway Otomatis (Midtrans / Xendit / Tripay)**
  - Daftar & mode Sandbox gratis tanpa biaya bulanan.
  - Live memerlukan **verifikasi KTP/rekening** (1–3 hari kerja) dan **biaya per transaksi** (QRIS ~0,7%, VA ±Rp 2.500 – Rp 4.500/trx).
  - *Disarankan saat order sudah puluhan per hari agar tidak perlu cek mutasi manual.*
- [ ] **API Pengiriman & Pickup Otomatis (Biteship / KiriminAja)** *(Saldo/biaya per resi)* — ongkir akurat sampai level kecamatan, booking pickup kurir, dan resi otomatis.
- [ ] **Notifikasi WhatsApp Otomatis ke Pembeli (Fonnte / WA Cloud API)** *(Berbayar sesuai paket)* — alternatif email untuk kirim invoice & resi langsung ke WA.
- [ ] **Multi-Bahasa / Multi-Currency (IDR & USD)** *(Gratis)* — jika mulai ada pembeli luar negeri.

---

## Tahap 4 — Upgrade Infrastruktur *(Saat Trafik Drop Rame)*
*(Tidak perlu bikin ulang website — cukup klik upgrade di dashboard)*
- [ ] **Supabase Pro** (±\$25/bulan) — backup database harian otomatis, project tidak pernah auto-pause, DB 8 GB, Storage 100 GB, egress 250 GB.
- [ ] **Vercel Pro** (±\$20/bulan) — kapasitas trafik besar & lisensi komersial penuh.

---

## Urutan Eksekusi Paling Disarankan
1. Selesaikan **Checklist Sebelum Promosi** di atas.
2. Beli **Domain Sendiri** (`.my.id` / `.com`) + pasang **Cloudflare**.
3. Tambah **Kode Voucher**, **Google Analytics**, dan **Meta/TikTok Pixel**.
4. Pasang **API Ongkir otomatis (RajaOngkir)** & **Email Invoice otomatis (Resend)**.
5. Aktifkan **Payment Gateway** saat order harian sudah ramai.
6. Upgrade **Supabase Pro / Vercel Pro** saat trafik drop sudah ratusan–ribuan pengunjung serentak.

---
*Terakhir diperbarui: 2 Januari 2027*
