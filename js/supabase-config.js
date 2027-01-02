/* ==========================================================================
   SNGK. — Issue 01 Flagship Archive (SNGK WEBSHOP2)
   Supabase Client Config + Full v2 Mappers + Edge Function Trigger
   JANGAN PERNAH menaruh secret / service_role key di frontend ini.
   ========================================================================== */

(function () {
  'use strict';

  const SUPABASE_URL = 'https://xjobknquwapdprwewlyw.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_To9YHfZh_8YVAx_oDKIHzA_BKlId1Q6';
  const STORAGE_BUCKET = 'product-images';
  const PROOF_BUCKET = 'payment-proofs';

  window.SNGK_CONFIG = {
    supabaseUrl: SUPABASE_URL,
    supabaseKey: SUPABASE_PUBLISHABLE_KEY,
    storageBucket: STORAGE_BUCKET,
    proofBucket: PROOF_BUCKET
  };

  let client = null;
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false
      }
    });
  } else {
    console.warn('Supabase JS SDK belum termuat.');
  }
  window.SNGK_SB = client;

  function normalizeSizeStock(raw, sizes, fallbackTotal) {
    const list = Array.isArray(sizes) && sizes.length ? sizes : ['S', 'M', 'L', 'XL', 'XXL'];
    if (raw && typeof raw === 'object' && Object.keys(raw).length > 0) {
      const out = {};
      list.forEach((sz) => {
        out[sz] = Math.max(0, Number(raw[sz] ?? 0) || 0);
      });
      return out;
    }
    // Distribute legacy scalar stock cleanly across sizes
    const total = Math.max(0, Number(fallbackTotal) || 0);
    const out = {};
    list.forEach((sz) => { out[sz] = 0; });
    if (total === 0) return out;
    for (let i = 0; i < total; i++) {
      out[list[i % list.length]] += 1;
    }
    return out;
  }

  function sumSizeStock(map) {
    if (!map || typeof map !== 'object') return 0;
    return Object.values(map).reduce((s, v) => s + Math.max(0, Number(v) || 0), 0);
  }

  // ---------- Row <-> App Model Mappers ----------
  function mapProductFromDB(row) {
    if (!row) return null;
    const sizes = Array.isArray(row.sizes) && row.sizes.length ? row.sizes : ['S', 'M', 'L', 'XL', 'XXL'];
    const sizeStock = normalizeSizeStock(row.size_stock, sizes, row.stock);
    const totalStock = Object.keys(sizeStock).length ? sumSizeStock(sizeStock) : Number(row.stock) || 0;
    return {
      id: Number(row.id),
      sku: row.sku,
      name: row.name,
      department: row.department || 'TOPS',
      subCategory: row.sub_category || row.category || 'HEAVY TEES',
      category: row.category || row.sub_category || 'HEAVY TEES',
      tags: Array.isArray(row.tags) && row.tags.length ? row.tags : [row.sub_category || row.category || 'HEAVY TEES'],
      price: Number(row.price) || 0,
      hpp: Number(row.hpp) || 0,
      stock: totalStock,
      sizeStock,
      status: totalStock <= 0 ? 'SOLD OUT' : (row.status || (totalStock <= 4 ? 'LOW' : 'READY')),
      featured: Boolean(row.featured),
      colorway: row.colorway || '',
      glow: row.glow || '#E5DCC5',
      glowAlt: row.glow_alt || '#C4E4FF',
      isCutout: Boolean(row.is_cutout),
      gsm: row.gsm || '',
      print: row.print || '',
      fit: row.fit || '',
      photoView: row.photo_view || (row.default_side === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW'),
      defaultSide: row.default_side === 'BACK' ? 'BACK' : 'FRONT',
      image: row.image || row.image_front || row.image_back || '',
      imageFront: row.image_front || '',
      imageBack: row.image_back || '',
      imageFocus: row.image_focus || 'center 30%',
      sizes,
      sizeChartType: row.size_chart_type || 'tee',
      desc: row.description || '',
      sortOrder: Number(row.sort_order) || 0
    };
  }

  function mapProductToDB(p) {
    const sizes = Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['ALL SIZE'];
    const sizeStock = normalizeSizeStock(p.sizeStock, sizes, p.stock);
    const totalStock = sumSizeStock(sizeStock);
    return {
      sku: String(p.sku || '').trim().toUpperCase(),
      name: String(p.name || '').trim(),
      department: p.department || 'TOPS',
      sub_category: p.subCategory || p.category || 'HEAVY TEES',
      category: p.category || p.subCategory || 'HEAVY TEES',
      tags: Array.isArray(p.tags) && p.tags.length ? p.tags : [p.subCategory || p.category || 'HEAVY TEES'],
      price: Math.max(0, Math.round(Number(p.price) || 0)),
      hpp: Math.max(0, Math.round(Number(p.hpp) || 0)),
      stock: totalStock,
      size_stock: sizeStock,
      status: totalStock <= 0 ? 'SOLD OUT' : (p.status || (totalStock <= 4 ? 'LOW' : 'READY')),
      featured: Boolean(p.featured),
      colorway: p.colorway || '',
      glow: p.glow || '#E5DCC5',
      glow_alt: p.glowAlt || '#C4E4FF',
      is_cutout: Boolean(p.isCutout),
      gsm: p.gsm || '',
      print: p.print || '',
      fit: p.fit || '',
      photo_view: p.photoView || (p.defaultSide === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW'),
      default_side: p.defaultSide === 'BACK' ? 'BACK' : 'FRONT',
      image: p.image || p.imageFront || p.imageBack || '',
      image_front: p.imageFront || '',
      image_back: p.imageBack || '',
      image_focus: p.imageFocus || 'center 30%',
      sizes,
      size_chart_type: p.sizeChartType || 'tee',
      description: p.desc || '',
      sort_order: Number(p.sortOrder) || 0
    };
  }

  function mapSettingsFromDB(row) {
    if (!row) return {};
    return {
      brandName: row.brand_name || 'SNGK.',
      handle: row.handle || 'sngk.official',
      issueLabel: row.issue_label || 'ISSUE 01 — HEAVYWEIGHT ARCHIVE // GRESIK, ID',
      origin: row.origin || 'Gresik, Jawa Timur',
      coordinates: row.coordinates || "7°10'S 112°39'E",
      whatsappNumber: row.whatsapp_number || '62881026084980',
      whatsappLabel: row.whatsapp_label || 'Admin 1',
      whatsappNumberSecondary: row.whatsapp_number_secondary || '',
      whatsappLabelSecondary: row.whatsapp_label_secondary || 'Admin 2',
      instagramUrl: row.instagram_url || 'https://instagram.com/sngk.official',
      tiktokUrl: row.tiktok_url || 'https://tiktok.com/@sngk.official',
      freeShippingThreshold: Number(row.free_shipping_threshold ?? 500000),
      marqueeText: row.marquee_text || '',
      shippingNote: row.shipping_note || '',
      dropStatus: (row.drop_status || 'LIVE').toUpperCase(),
      dropMessage: row.drop_message || '',
      bankName: row.bank_name || 'BCA',
      bankAccountNo: row.bank_account_no || '',
      bankAccountHolder: row.bank_account_holder || 'SNGK. Official',
      qrisImageUrl: row.qris_image_url || '',
      useUniqueCode: row.use_unique_code !== false,
      paymentDeadlineHours: Number(row.payment_deadline_hours) || 24,
      paymentNote: row.payment_note || '',
      shippingZones: Array.isArray(row.shipping_zones) && row.shipping_zones.length ? row.shipping_zones : undefined,
      faqs: Array.isArray(row.faqs) && row.faqs.length ? row.faqs : undefined,
      splashImages: Array.isArray(row.splash_images) && row.splash_images.length ? row.splash_images : undefined
    };
  }

  function mapSettingsToDB(cfg) {
    const out = {
      id: 1,
      brand_name: cfg.brandName || 'SNGK.',
      handle: cfg.handle || 'sngk.official',
      issue_label: cfg.issueLabel || 'ISSUE 01 — HEAVYWEIGHT ARCHIVE // GRESIK, ID',
      origin: cfg.origin || 'Gresik, Jawa Timur',
      coordinates: cfg.coordinates || "7°10'S 112°39'E",
      whatsapp_number: String(cfg.whatsappNumber || '').replace(/[^\d]/g, '') || '62881026084980',
      whatsapp_label: cfg.whatsappLabel || 'Admin 1',
      whatsapp_number_secondary: String(cfg.whatsappNumberSecondary || '').replace(/[^\d]/g, ''),
      whatsapp_label_secondary: cfg.whatsappLabelSecondary || 'Admin 2',
      instagram_url: cfg.instagramUrl || '',
      tiktok_url: cfg.tiktokUrl || '',
      free_shipping_threshold: Math.max(0, Math.round(Number(cfg.freeShippingThreshold) || 0)),
      marquee_text: cfg.marqueeText || '',
      shipping_note: cfg.shippingNote || '',
      drop_status: (cfg.dropStatus || 'LIVE').toUpperCase(),
      drop_message: cfg.dropMessage || '',
      bank_name: cfg.bankName || 'BCA',
      bank_account_no: cfg.bankAccountNo || '',
      bank_account_holder: cfg.bankAccountHolder || 'SNGK. Official',
      qris_image_url: cfg.qrisImageUrl || '',
      use_unique_code: cfg.useUniqueCode !== false,
      payment_deadline_hours: Math.max(1, Math.round(Number(cfg.paymentDeadlineHours) || 24)),
      payment_note: cfg.paymentNote || ''
    };
    if (Array.isArray(cfg.shippingZones)) out.shipping_zones = cfg.shippingZones;
    if (Array.isArray(cfg.faqs)) out.faqs = cfg.faqs;
    if (Array.isArray(cfg.splashImages)) out.splash_images = cfg.splashImages;
    return out;
  }

  function mapOrderFromDB(row) {
    if (!row) return null;
    const d = row.created_at ? new Date(row.created_at) : new Date();
    return {
      id: Number(row.id),
      code: row.code,
      name: row.customer_name || 'Pembeli',
      phone: row.customer_phone || '',
      address: row.customer_address || '-',
      notes: row.notes || '',
      items: Array.isArray(row.items) ? row.items : [],
      total: Number(row.total) || 0,
      shippingZone: row.shipping_zone || '',
      shippingCost: Number(row.shipping_cost) || 0,
      paymentMethod: row.payment_method || 'TRANSFER',
      uniqueCode: Number(row.unique_code) || 0,
      paymentProofPath: row.payment_proof_path || '',
      verifiedBy: row.verified_by || '',
      verifiedAt: row.verified_at || null,
      rejectReason: row.reject_reason || '',
      expiresAt: row.expires_at || null,
      stockDeducted: Boolean(row.stock_deducted),
      waAdmin: row.wa_admin || 'Admin 1',
      status: row.status || 'PENDING WA',
      courier: row.courier || '',
      trackingNo: row.tracking_no || '',
      date: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
      createdAt: row.created_at
    };
  }

  function mapPOFromDB(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      title: row.title,
      sku: row.sku || 'PO-01',
      description: row.description || '',
      image: row.image || 'assets/ls-ram-skull.jpg',
      imageBack: row.image_back || '',
      price: Number(row.price) || 0,
      dpAmount: Number(row.dp_amount) || 0,
      quota: Number(row.quota) || 0,
      booked: Number(row.booked) || 0,
      sizes: Array.isArray(row.sizes) && row.sizes.length ? row.sizes : ['S', 'M', 'L', 'XL', 'XXL'],
      endsAt: row.ends_at,
      active: Boolean(row.active),
      paymentInfo: row.payment_info || 'Transfer BCA / QRIS (konfirmasi admin)'
    };
  }

  // Anonymous persistent device ID + readable device/browser label for audit trail
  function getDeviceId() {
    try {
      const k = 'sngk_device_id_v1';
      let id = localStorage.getItem(k);
      if (!id) {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        let rand = '';
        for (let i = 0; i < 6; i++) rand += chars[Math.floor(Math.random() * chars.length)];
        id = `DEV-${rand}`;
        localStorage.setItem(k, id);
      }
      return id;
    } catch {
      return 'DEV-UNKNOWN';
    }
  }

  function getDeviceInfo() {
    const ua = navigator.userAgent || '';
    let os = 'Perangkat';
    if (/android/i.test(ua)) os = 'Android';
    else if (/iphone|ipad|ipod/i.test(ua)) os = 'iPhone/iPad';
    else if (/windows/i.test(ua)) os = 'Windows';
    else if (/mac os/i.test(ua)) os = 'Mac';
    else if (/linux/i.test(ua)) os = 'Linux';

    let br = 'Browser';
    if (/edg\//i.test(ua)) br = 'Edge';
    else if (/opr\/|opera/i.test(ua)) br = 'Opera';
    else if (/chrome|crios/i.test(ua)) br = 'Chrome';
    else if (/safari/i.test(ua)) br = 'Safari';
    else if (/firefox|fxios/i.test(ua)) br = 'Firefox';
    return `${os} • ${br}`;
  }

  // Non-blocking audit logger (safe even before schema-security-v9.sql is installed)
  async function logActivity(payload) {
    if (!client) return null;
    try {
      const { data, error } = await client.rpc('log_client_event', {
        p_payload: {
          ...payload,
          device_id: getDeviceId(),
          device_info: getDeviceInfo()
        }
      });
      if (error) return null;
      return data;
    } catch {
      return null;
    }
  }

  // Non-blocking Telegram/Discord Edge Function notifier
  function notifyOrderEdge(payload) {
    if (!client) return;
    client.functions.invoke('notify-order', { body: payload }).catch(() => {
      // ignore if Edge Function hasn't been deployed yet
    });
  }

  window.SNGK_DB = {
    client,
    bucket: STORAGE_BUCKET,
    proofBucket: PROOF_BUCKET,
    normalizeSizeStock,
    sumSizeStock,
    mapProductFromDB,
    mapProductToDB,
    mapSettingsFromDB,
    mapSettingsToDB,
    mapOrderFromDB,
    mapPOFromDB,
    getDeviceId,
    getDeviceInfo,
    logActivity,
    notifyOrderEdge
  };
})();
