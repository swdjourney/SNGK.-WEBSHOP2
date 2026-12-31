/* ==========================================================================
   SNGK. — Issue 01 Flagship Archive (SNGK WEBSHOP2)
   Supabase Client Config (Publishable/Anon Key ONLY — protected by strict RLS)
   JANGAN PERNAH menaruh secret / service_role key di frontend ini.
   ========================================================================== */

(function () {
  'use strict';

  const SUPABASE_URL = 'https://xjobknquwapdprwewlyw.supabase.co';
  const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_To9YHfZh_8YVAx_oDKIHzA_BKlId1Q6';
  const STORAGE_BUCKET = 'product-images';

  window.SNGK_CONFIG = {
    supabaseUrl: SUPABASE_URL,
    supabaseKey: SUPABASE_PUBLISHABLE_KEY,
    storageBucket: STORAGE_BUCKET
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

  // ---------- Row <-> App Model Mappers ----------
  function mapProductFromDB(row) {
    if (!row) return null;
    return {
      id: Number(row.id),
      sku: row.sku,
      name: row.name,
      department: row.department || 'TOPS',
      subCategory: row.sub_category || row.category || 'HEAVY TEES',
      category: row.category || row.sub_category || 'HEAVY TEES',
      tags: Array.isArray(row.tags) && row.tags.length ? row.tags : [row.sub_category || row.category || 'HEAVY TEES'],
      price: Number(row.price) || 0,
      stock: Number(row.stock) || 0,
      status: row.status || (Number(row.stock) <= 0 ? 'SOLD OUT' : Number(row.stock) <= 4 ? 'LOW' : 'READY'),
      featured: Boolean(row.featured),
      colorway: row.colorway || '',
      gsm: row.gsm || '',
      print: row.print || '',
      fit: row.fit || '',
      photoView: row.photo_view || (row.default_side === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW'),
      defaultSide: row.default_side === 'BACK' ? 'BACK' : 'FRONT',
      image: row.image || row.image_front || row.image_back || '',
      imageFront: row.image_front || '',
      imageBack: row.image_back || '',
      imageFocus: row.image_focus || 'center 30%',
      sizes: Array.isArray(row.sizes) && row.sizes.length ? row.sizes : ['S', 'M', 'L', 'XL', 'XXL'],
      sizeChartType: row.size_chart_type || 'tee',
      desc: row.description || '',
      sortOrder: Number(row.sort_order) || 0
    };
  }

  function mapProductToDB(p) {
    return {
      sku: String(p.sku || '').trim().toUpperCase(),
      name: String(p.name || '').trim(),
      department: p.department || 'TOPS',
      sub_category: p.subCategory || p.category || 'HEAVY TEES',
      category: p.category || p.subCategory || 'HEAVY TEES',
      tags: Array.isArray(p.tags) && p.tags.length ? p.tags : [p.subCategory || p.category || 'HEAVY TEES'],
      price: Math.max(0, Math.round(Number(p.price) || 0)),
      stock: Math.max(0, Math.round(Number(p.stock) || 0)),
      status: p.status || 'READY',
      featured: Boolean(p.featured),
      colorway: p.colorway || '',
      gsm: p.gsm || '',
      print: p.print || '',
      fit: p.fit || '',
      photo_view: p.photoView || (p.defaultSide === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW'),
      default_side: p.defaultSide === 'BACK' ? 'BACK' : 'FRONT',
      image: p.image || p.imageFront || p.imageBack || '',
      image_front: p.imageFront || '',
      image_back: p.imageBack || '',
      image_focus: p.imageFocus || 'center 30%',
      sizes: Array.isArray(p.sizes) && p.sizes.length ? p.sizes : ['ALL SIZE'],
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
      shippingNote: row.shipping_note || ''
    };
  }

  function mapSettingsToDB(cfg) {
    return {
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
      shipping_note: cfg.shippingNote || ''
    };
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
      waAdmin: row.wa_admin || 'Admin 1',
      status: row.status || 'PENDING WA',
      courier: row.courier || '',
      trackingNo: row.tracking_no || '',
      date: d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
      createdAt: row.created_at
    };
  }

  window.SNGK_DB = {
    client,
    bucket: STORAGE_BUCKET,
    mapProductFromDB,
    mapProductToDB,
    mapSettingsFromDB,
    mapSettingsToDB,
    mapOrderFromDB
  };
})();
