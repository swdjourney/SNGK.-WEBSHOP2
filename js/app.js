/* ==========================================================================
   SNGK. — Issue 01 Flagship Archive
   Interactive Storefront Logic (Desktop + Mobile + 3D Front/Back Flip)
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_CART = 'sngk_flagship_cart_v1';
  const STORAGE_ORDERS = 'sngk_flagship_orders_v1';
  const STORAGE_UNREAD = 'sngk_flagship_bag_unread_v1';
  const STORAGE_MODE = 'sngk_flagship_glow_mode';
  const STORAGE_THEME = 'sngk_flagship_theme_v1';
  const STORAGE_PRODUCTS = 'sngk_flagship_products_v1';
  const STORAGE_CONFIG = 'sngk_flagship_config_v1';

  const DEFAULT_CONFIG = window.SNGK_STORE_CONFIG || {};
  const DEFAULT_PRODUCTS = Array.isArray(window.SNGK_PRODUCTS) ? window.SNGK_PRODUCTS : [];
  let CONFIG = { ...DEFAULT_CONFIG, ...loadJSON(STORAGE_CONFIG, {}) };
  const storedProducts = loadJSON(STORAGE_PRODUCTS, null);
  let PRODUCTS = Array.isArray(storedProducts) && storedProducts.length > 0
    ? storedProducts
    : DEFAULT_PRODUCTS;
  const TAXONOMY = Array.isArray(window.SNGK_TAXONOMY) ? window.SNGK_TAXONOMY : [];
  const SIZE_CHARTS = window.SNGK_SIZE_CHART || { tee: [], ls: [], oneSize: [] };
  const DB = window.SNGK_DB || null;
  const SB = DB && DB.client ? DB.client : null;

  const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  let currentDept = 'ALL';
  let currentSub = 'ALL';
  let readyOnly = false;
  let sortOrder = 'featured';
  let cart = loadJSON(STORAGE_CART, []);
  let recentOrders = loadJSON(STORAGE_ORDERS, []);
  let bagUnreadCount = Number(loadJSON(STORAGE_UNREAD, 0)) || 0;
  let activeBagTab = 'cart';
  let heroList = PRODUCTS.filter((p) => p.featured);
  if (heroList.length === 0) heroList = PRODUCTS.slice(0, 3);
  let heroIndex = 0;
  let heroSide = 'FRONT';
  let cardSides = {}; // { [productId]: 'FRONT' | 'BACK' }
  let cardManualPinned = {}; // true if user clicked the card's flip button manually
  let cardHoverTimers = {}; // desktop hover dwell timers per productId
  let cardViewTimers = {}; // mobile viewport dwell timers per productId
  let cardObserver = null;
  const CARD_HOVER_FLIP_MS = 1400; // desktop hover delay before flip
  const CARD_MOBILE_FLIP_MS = 2200; // mobile scroll-pause delay before flip
  let modalProductId = null;
  let modalSide = 'FRONT';
  let modalSize = 'L';
  let modalQty = 1;
  let isModalZoomed = false;
  let isLuxeGlow = loadJSON(STORAGE_MODE, true);
  let isLightTheme = loadJSON(STORAGE_THEME, 'dark') === 'light';
  let selectedWaSlot = 1; // 1 = Admin 1, 2 = Admin 2
  let selectedShippingZoneId = '';
  let activePOCampaigns = [];
  let poCountdownTimer = null;
  let activePaymentOrder = null;
  let paymentMethodTab = 'TRANSFER';
  let paymentTimerInterval = null;
  let reservedStockMap = {}; // { 'SKU|SIZE': reservedQty }
  let isCheckoutBusy = false;
  let poFlipTimer = null;
  let poBannerSide = 'FRONT';
  let poBannerHovered = false;
  let poLightboxCampaignId = null;
  let poLightboxSide = 'FRONT';
  let poLightboxZoomed = false;
  let revealObserver = null;
  let modalAutoFlipEnabled = true; // true until user manually picks FRONT / BACK / FLIP
  let modalAutoFlipHovered = false;
  let modalAutoFlipTimer = null;
  const MODAL_AUTO_FLIP_MS = 3600;
  let heroAutoFlipTimer = null;
  let heroAutoFlipHovered = false;
  const HERO_AUTO_FLIP_MS = 5200;
  let toastTimer = null;

  // ---------- Utility Helpers ----------
  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatRp(n) {
    return 'Rp ' + Math.max(0, Math.round(Number(n) || 0)).toLocaleString('id-ID');
  }

  function generateInvoiceCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 6; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    return `SNGK-${suffix}`;
  }

  function findProduct(id) {
    return PRODUCTS.find((p) => p.id === Number(id));
  }

  function getGlowVars(p) {
    const skuMap = {
      'SGK-01': ['#E5DCC5', '#C4E4FF'], // Champagne & Ice
      'SGK-02': ['#8BC9FF', '#DCEFFF'], // Glacial Ice
      'SGK-03': ['#E5C99A', '#F5EFE0'], // Warm Bone Gold
      'SGK-04': ['#C43E47', '#E68A90'], // Signature Crimson Ruby
      'SGK-05': ['#9F84DE', '#CBBDF2'], // Nocturne Smoked Violet
      'SGK-06': ['#78B2C2', '#B6DCE6']  // Cold Steel Mist
    };
    const fallback = (p && skuMap[p.sku]) || ['#E5DCC5', '#C4E4FF'];
    const g1 = (p && p.glow) || fallback[0];
    const g2 = (p && p.glowAlt) || fallback[1];
    return `--accent-glow: ${g1}; --accent-glow-alt: ${g2};`;
  }

  function hasFrontImg(p) {
    return Boolean(p.imageFront);
  }

  function hasBackImg(p) {
    return Boolean(p.imageBack);
  }

  function getFrontSrc(p) {
    return p.imageFront || p.image;
  }

  function getBackSrc(p) {
    return p.imageBack || p.image;
  }

  function buildSpecFaceHTML(p, side, compact = false) {
    const label = side === 'BACK' ? 'BACK ARCHIVE' : 'FRONT ARCHIVE';
    const missingLabel = side === 'BACK' ? 'BACK PHOTO SOON' : 'FRONT PHOTO SOON';
    return `
      <div class="relative w-full h-full flex flex-col justify-between p-4 sm:p-6 bg-[#111114] text-left overflow-hidden">
        <img src="${escapeHtml(p.image)}" alt="" aria-hidden="true"
             class="absolute inset-0 w-full h-full object-cover opacity-[0.16] blur-[8px] scale-110 pointer-events-none" />
        <div class="absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-black/85 pointer-events-none"></div>

        <div class="relative z-10 flex items-center justify-between gap-2">
          <span class="px-2 py-0.5 rounded-full bg-black/60 border border-white/15 font-mono text-[8px] sm:text-[9px] tracking-[0.14em] text-champagne uppercase">${label}</span>
          <span class="font-mono text-[8.5px] sm:text-[9.5px] text-zinc-500">${escapeHtml(p.sku)}</span>
        </div>

        <div class="relative z-10 flex flex-col items-center text-center my-auto py-3">
          <span class="font-serif ${compact ? 'text-4xl' : 'text-5xl sm:text-6xl'} font-semibold tracking-[-0.03em] text-white/90 leading-none">SNGK<span class="italic text-champagne">.</span></span>
          <span class="font-mono text-[8px] sm:text-[9px] tracking-[0.26em] text-zinc-400 uppercase mt-2">${missingLabel}</span>
          <div class="w-10 h-px bg-champagne/40 my-3"></div>
          <p class="font-mono ${compact ? 'text-[8.5px]' : 'text-[10px]'} text-zinc-200 uppercase tracking-[0.1em] leading-relaxed">
            ${escapeHtml(p.gsm)}<br/>
            <span class="text-zinc-400">${escapeHtml(p.colorway)}</span>
          </p>
        </div>

        <div class="relative z-10 border-t border-white/10 pt-2.5 flex items-center justify-between font-mono ${compact ? 'text-[8px]' : 'text-[9.5px]'} text-zinc-400 uppercase tracking-[0.1em]">
          <span class="truncate pr-2">${escapeHtml(p.fit)}</span>
          <span class="text-champagne shrink-0">240GSM</span>
        </div>
      </div>
    `;
  }

  function getDefaultSide(p) {
    return p.defaultSide === 'BACK' ? 'BACK' : 'FRONT';
  }

  function triggerSheen(sceneEl) {
    if (!sceneEl) return;
    sceneEl.classList.remove('is-flipping');
    void sceneEl.offsetWidth;
    sceneEl.classList.add('is-flipping');
    clearTimeout(sceneEl._sheenTimer);
    sceneEl._sheenTimer = setTimeout(() => {
      sceneEl.classList.remove('is-flipping');
    }, 820);
  }

  function spinIcon(iconEl) {
    if (!iconEl) return;
    iconEl.classList.remove('flip-icon-spin');
    void iconEl.offsetWidth;
    iconEl.classList.add('flip-icon-spin');
  }

  function formatPhoneDisplay(num) {
    const d = String(num || '').replace(/[^\d]/g, '');
    if (!d) return '-';
    if (d.startsWith('62') && d.length >= 10) {
      const rest = d.slice(2);
      return `+62 ${rest.slice(0, 3)}-${rest.slice(3, 7)}-${rest.slice(7)}`;
    }
    return '+' + d;
  }

  function getWaAdmin(slot) {
    const num1 = CONFIG.whatsappNumber || '62881026084980';
    const num2 = CONFIG.whatsappNumberSecondary || '6283117100094';
    if (slot === 2 && num2) {
      return {
        number: num2,
        label: CONFIG.whatsappLabelSecondary || 'Admin 2'
      };
    }
    return {
      number: num1,
      label: CONFIG.whatsappLabel || 'Admin 1'
    };
  }

  function selectWaAdmin(slot) {
    selectedWaSlot = slot === 2 ? 2 : 1;
    document.getElementById('wa-opt-1')?.classList.toggle('active', selectedWaSlot === 1);
    document.getElementById('wa-opt-2')?.classList.toggle('active', selectedWaSlot === 2);
  }

  function getReservedQty(sku, sz) {
    if (!sku) return 0;
    const key = `${String(sku).trim().toUpperCase()}|${String(sz || 'L').trim()}`;
    return Math.max(0, Number(reservedStockMap[key]) || 0);
  }

  function getSizeStock(p, sz) {
    if (!p) return 0;
    let phys = 0;
    if (p.sizeStock && typeof p.sizeStock === 'object' && Object.prototype.hasOwnProperty.call(p.sizeStock, sz)) {
      phys = Math.max(0, Number(p.sizeStock[sz]) || 0);
    } else {
      phys = Math.max(0, Number(p.stock) || 0);
    }
    return Math.max(0, phys - getReservedQty(p.sku, sz));
  }

  function getAvailableTotalStock(p) {
    if (!p) return 0;
    if (Array.isArray(p.sizes) && p.sizes.length && p.sizeStock && Object.keys(p.sizeStock).length) {
      return p.sizes.reduce((sum, sz) => sum + getSizeStock(p, sz), 0);
    }
    return Math.max(0, Number(p.stock) || 0);
  }

  async function fetchReservedStock() {
    if (!SB) return;
    try {
      const { data, error } = await SB.rpc('get_reserved_stock');
      if (error || !Array.isArray(data)) return;
      const next = {};
      data.forEach((r) => {
        const key = `${String(r.sku || '').trim().toUpperCase()}|${String(r.size || 'L').trim()}`;
        next[key] = (next[key] || 0) + Math.max(0, Number(r.reserved_qty) || 0);
      });
      reservedStockMap = next;
    } catch {
      // ignore if RPC v6/v7 hasn't been installed yet
    }
  }

  function reconcileCartWithProducts() {
    if (!Array.isArray(cart) || cart.length === 0 || !Array.isArray(PRODUCTS) || PRODUCTS.length === 0) return;
    let changed = false;
    const next = [];
    for (const item of cart) {
      const p = PRODUCTS.find((x) => x.sku === item.sku || x.id === item.id);
      if (!p) {
        changed = true;
        continue;
      }
      const avail = getSizeStock(p, item.size);
      if (avail <= 0) {
        changed = true;
        continue;
      }
      const clampedQty = Math.min(item.qty, avail);
      if (item.price !== p.price || item.name !== p.name || item.id !== p.id || item.qty !== clampedQty || item.image !== p.image) {
        changed = true;
      }
      next.push({
        ...item,
        id: p.id,
        sku: p.sku,
        name: p.name,
        price: p.price,
        image: p.image,
        qty: clampedQty
      });
    }
    if (changed) {
      cart = next;
      saveJSON(STORAGE_CART, cart);
      updateCartUI();
    }
  }

  function getShippingZones() {
    if (Array.isArray(CONFIG.shippingZones) && CONFIG.shippingZones.length) return CONFIG.shippingZones;
    return window.SNGK_DEFAULT_SHIPPING_ZONES || [
      { id: 'jatim', label: 'Jawa Timur', cost: 10000, eta: '1–2 hari' },
      { id: 'jawa-bali', label: 'Jawa & Bali', cost: 18000, eta: '2–4 hari' },
      { id: 'luar-jawa', label: 'Luar Jawa', cost: 35000, eta: '4–7 hari' }
    ];
  }

  function getSelectedShippingZone() {
    const zones = getShippingZones();
    return zones.find((z) => z.id === selectedShippingZoneId) || zones[0];
  }

  function isDropOpen() {
    return (CONFIG.dropStatus || 'LIVE').toUpperCase() === 'LIVE';
  }

  function playSfx(kind) {
    if (window.SNGK_SOUND && typeof window.SNGK_SOUND[kind] === 'function') {
      window.SNGK_SOUND[kind]();
    }
  }

  function syncSoundButton() {
    const on = Boolean(window.SNGK_SOUND && window.SNGK_SOUND.isEnabled());
    const btn = document.getElementById('sound-toggle-btn');
    if (btn) btn.classList.toggle('is-on', on);
    document.getElementById('sound-icon-off')?.classList.toggle('hidden', on);
    document.getElementById('sound-icon-on')?.classList.toggle('hidden', !on);
  }

  function toggleSound() {
    if (!window.SNGK_SOUND) return;
    const on = window.SNGK_SOUND.toggle();
    syncSoundButton();
    showToast(on ? 'MUSIC ON ♪' : 'MUSIC MUTED');
  }

  function applyTheme() {
    document.body.classList.toggle('theme-light', isLightTheme);
    document.getElementById('theme-icon-sun')?.classList.toggle('hidden', isLightTheme);
    document.getElementById('theme-icon-moon')?.classList.toggle('hidden', !isLightTheme);
    const btn = document.getElementById('theme-toggle-btn');
    if (btn) {
      btn.classList.toggle('is-light', isLightTheme);
      btn.title = isLightTheme ? 'Kembali ke Mode Gelap' : 'Aktifkan Mode Terang';
      btn.setAttribute('aria-pressed', isLightTheme ? 'true' : 'false');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isLightTheme ? '#F4F1EA' : '#0B0B0D');
  }

  function toggleTheme() {
    isLightTheme = !isLightTheme;
    saveJSON(STORAGE_THEME, isLightTheme ? 'light' : 'dark');
    applyTheme();
    playSfx('click');
    showToast(isLightTheme ? 'MODE TERANG: ARCHIVE PAPER' : 'MODE GELAP: OBSIDIAN');
  }

  function hydrateDropStatus() {
    const status = (CONFIG.dropStatus || 'LIVE').toUpperCase();
    const banner = document.getElementById('drop-status-banner');
    const pill = document.getElementById('drop-status-pill');
    const msg = document.getElementById('drop-status-msg');
    if (!banner) return;
    if (status === 'LIVE') {
      banner.classList.add('hidden');
      return;
    }
    banner.classList.remove('hidden');
    if (pill) pill.textContent = status;
    if (msg) {
      msg.textContent =
        CONFIG.dropMessage ||
        (status === 'SOON'
          ? 'Rilisan berikutnya sedang dipersiapkan. Anda tetap dapat melihat katalog & bergabung waitlist.'
          : 'Rilisan Issue 01 telah ditutup. Pantau Instagram @sngk.official untuk informasi drop berikutnya.');
    }
  }

  function hydrateDynamicFAQs() {
    const wrap = document.getElementById('dynamic-faq-list');
    if (!wrap) return;
    const list = Array.isArray(CONFIG.faqs) && CONFIG.faqs.length
      ? CONFIG.faqs
      : (window.SNGK_DEFAULT_FAQS || []);
    if (!list.length) return;
    wrap.innerHTML = list
      .map(
        (item) => `
          <details class="group rounded-2xl bg-white/[0.03] border border-white/10 p-4">
            <summary class="text-xs font-semibold uppercase tracking-wider list-none flex justify-between items-center cursor-pointer">
              <span>${escapeHtml(item.q)}</span>
              <span class="text-zinc-400 group-open:rotate-45 transition-transform">+</span>
            </summary>
            <p class="text-xs text-zinc-400 mt-2.5 leading-relaxed">${escapeHtml(item.a)}</p>
          </details>
        `
      )
      .join('');
  }

  function renderShippingZoneOptions() {
    const sel = document.getElementById('cart-shipping-zone');
    if (!sel) return;
    const zones = getShippingZones();
    if (!selectedShippingZoneId && zones[0]) selectedShippingZoneId = zones[0].id;
    sel.innerHTML = zones
      .map(
        (z) => `<option value="${escapeHtml(z.id)}" ${z.id === selectedShippingZoneId ? 'selected' : ''}>${escapeHtml(z.label)} — ${formatRp(z.cost)} (${escapeHtml(z.eta || '')})</option>`
      )
      .join('');
  }

  function onShippingZoneChange(zoneId) {
    selectedShippingZoneId = zoneId;
    updateCartUI();
  }

  // ---------- Config Hydration ----------
  function hydrateLinks() {
    const ig = CONFIG.instagramUrl || 'https://instagram.com/sngk.official';
    const tt = CONFIG.tiktokUrl || 'https://tiktok.com/@sngk.official';
    const a1 = getWaAdmin(1);
    const a2 = getWaAdmin(2);

    ['splash-ig-link', 'footer-ig-link', 'info-ig-link', 'upcoming-ig-link'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.href = ig;
    });
    const ttEl = document.getElementById('splash-tt-link');
    if (ttEl) ttEl.href = tt;

    // Dual WhatsApp in Info Modal
    const wa1 = document.getElementById('info-wa-link-1');
    const wa2 = document.getElementById('info-wa-link-2');
    if (wa1) wa1.href = `https://wa.me/${a1.number}`;
    if (wa2) wa2.href = `https://wa.me/${a2.number}`;
    const wl1 = document.getElementById('info-wa-label-1');
    const wl2 = document.getElementById('info-wa-label-2');
    if (wl1) wl1.textContent = `WhatsApp ${a1.label}`;
    if (wl2) wl2.textContent = `WhatsApp ${a2.label}`;
    const wn1 = document.getElementById('info-wa-num-1');
    const wn2 = document.getElementById('info-wa-num-2');
    if (wn1) wn1.textContent = formatPhoneDisplay(a1.number);
    if (wn2) wn2.textContent = formatPhoneDisplay(a2.number);

    // Dual WhatsApp selector in Cart Drawer
    const ol1 = document.getElementById('wa-opt-label-1');
    const ol2 = document.getElementById('wa-opt-label-2');
    if (ol1) ol1.textContent = a1.label;
    if (ol2) ol2.textContent = a2.label;
    const on1 = document.getElementById('wa-opt-num-1');
    const on2 = document.getElementById('wa-opt-num-2');
    if (on1) on1.textContent = formatPhoneDisplay(a1.number);
    if (on2) on2.textContent = formatPhoneDisplay(a2.number);

    const hasSecond = Boolean(CONFIG.whatsappNumberSecondary);
    document.getElementById('wa-opt-2')?.classList.toggle('hidden', !hasSecond);
    if (wa2) wa2.classList.toggle('hidden', !hasSecond);

    if (CONFIG.marqueeText) {
      document.querySelectorAll('.marquee-track span').forEach((sp) => {
        sp.textContent = CONFIG.marqueeText;
      });
    }

    // Hydrate 3 Entry Gate / Splash mini preview photos
    if (Array.isArray(CONFIG.splashImages)) {
      ['splash-img-1', 'splash-img-2', 'splash-img-3'].forEach((id, idx) => {
        const el = document.getElementById(id);
        const src = String(CONFIG.splashImages[idx] || '').trim();
        if (el && src) el.src = src;
      });
    }

    hydrateDropStatus();
    hydrateDynamicFAQs();
    renderShippingZoneOptions();
    syncSoundButton();
  }

  // ---------- Fast Dual-Layer Magnetic Cursor + Velocity Stretch & Sparkle Trail ----------
  function initCursor() {
    const cursor = document.getElementById('custom-cursor');
    const dot = document.getElementById('cursor-dot');
    if (!cursor || !isFinePointer) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.body.classList.add('has-custom-cursor');

    let mx = window.innerWidth / 2;
    let my = window.innerHeight / 2;
    let cx = mx;
    let cy = my;
    let isActive = false;
    let lastSparkTime = 0;
    let lastSparkX = mx;
    let lastSparkY = my;
    let sparkCount = 0;

    function spawnSpark(x, y, vx, vy) {
      if (reduceMotion) return;
      sparkCount++;
      const el = document.createElement('div');
      el.className = sparkCount % 3 === 0 ? 'cursor-spark is-star' : 'cursor-spark';
      const driftX = (-vx * 0.14 + (Math.random() - 0.5) * 14).toFixed(1);
      const driftY = (-vy * 0.14 + (Math.random() - 0.5) * 14).toFixed(1);
      el.style.setProperty('--sx', `${x.toFixed(1)}px`);
      el.style.setProperty('--sy', `${y.toFixed(1)}px`);
      el.style.setProperty('--dx', `${driftX}px`);
      el.style.setProperty('--dy', `${driftY}px`);
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 600);
    }

    function spawnRipple(x, y) {
      if (reduceMotion) return;
      const el = document.createElement('div');
      el.className = 'cursor-ripple';
      el.style.setProperty('--rx', `${x.toFixed(1)}px`);
      el.style.setProperty('--ry', `${y.toFixed(1)}px`);
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 520);
    }

    document.addEventListener('mousemove', (e) => {
      mx = e.clientX;
      my = e.clientY;

      cursor.classList.add('cursor-visible');
      if (dot) {
        dot.classList.add('cursor-visible');
        // Instant 1:1 tracking for zero perceived latency
        dot.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
      }

      document.documentElement.style.setProperty('--mx', mx + 'px');
      document.documentElement.style.setProperty('--my', my + 'px');

      const target = e.target.closest('[data-cursor]');
      if (target) {
        isActive = true;
        cursor.classList.add('cursor-active');
        cursor.textContent = target.dataset.cursor;
        if (dot) dot.classList.add('cursor-hidden-on-active');
      } else {
        isActive = false;
        cursor.classList.remove('cursor-active');
        cursor.textContent = '';
        if (dot) dot.classList.remove('cursor-hidden-on-active');
      }

      // Elegant throttled sparkle trail when moving smoothly
      const now = performance.now();
      const sdx = mx - lastSparkX;
      const sdy = my - lastSparkY;
      const dist = Math.hypot(sdx, sdy);
      if (dist > 14 && now - lastSparkTime > 32) {
        spawnSpark(mx, my, sdx, sdy);
        lastSparkTime = now;
        lastSparkX = mx;
        lastSparkY = my;
      }
    }, { passive: true });

    document.addEventListener('mousedown', (e) => {
      cursor.classList.add('cursor-pressed');
      spawnRipple(e.clientX, e.clientY);
    });

    document.addEventListener('mouseup', () => {
      cursor.classList.remove('cursor-pressed');
    });

    document.addEventListener('mouseleave', () => {
      cursor.classList.remove('cursor-visible');
      if (dot) dot.classList.remove('cursor-visible');
    });

    function animate() {
      const dx = mx - cx;
      const dy = my - cy;
      // Much snappier follow (0.42 vs 0.16 previously)
      cx += dx * 0.42;
      cy += dy * 0.42;

      if (!reduceMotion && !isActive) {
        const speed = Math.min(Math.hypot(dx, dy), 60);
        const angle = Math.atan2(dy, dx) * (180 / Math.PI);
        const stretch = 1 + speed * 0.0065;
        const squash = 1 / Math.sqrt(stretch);
        cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0) rotate(${angle}deg) scale(${stretch.toFixed(3)}, ${squash.toFixed(3)})`;
      } else {
        cursor.style.transform = `translate3d(${cx}px, ${cy}px, 0)`;
      }

      requestAnimationFrame(animate);
    }
    animate();
  }

  // ---------- Live WIB Clocks ----------
  function updateClocks() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())} WIB`;
    const full = `${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} • ${time}`;
    const nc = document.getElementById('nav-clock');
    const sc = document.getElementById('splash-clock');
    if (nc) nc.textContent = time;
    if (sc) sc.textContent = full;
  }

  // ---------- Entry Gate ----------
  function enterArchive() {
    const splash = document.getElementById('splash-screen');
    const shop = document.getElementById('shop-app');
    const dock = document.getElementById('floating-dock');
    if (!splash || !shop || !dock) return;

    splash.classList.add('splash-curtain-exit');
    document.body.classList.remove('overflow-hidden');
    shop.classList.remove('opacity-0');
    playSfx('enter');
    setTimeout(() => {
      splash.style.display = 'none';
      dock.classList.remove('opacity-0', 'pointer-events-none');
      initMobileCardObserver();
      initScrollReveal();
    }, 620);
  }

  function backToSplash() {
    const splash = document.getElementById('splash-screen');
    const shop = document.getElementById('shop-app');
    const dock = document.getElementById('floating-dock');
    if (!splash || !shop || !dock) return;

    window.scrollTo({ top: 0, behavior: 'smooth' });
    splash.style.display = 'flex';
    dock.classList.add('opacity-0', 'pointer-events-none');
    setTimeout(() => {
      splash.classList.remove('splash-curtain-exit');
      shop.classList.add('opacity-0');
      document.body.classList.add('overflow-hidden');
    }, 20);
  }

  // ---------- Hero Flagship Spotlight with 3D Flip ----------
  function renderHero() {
    const p = heroList[heroIndex];
    if (!p) return;

    heroSide = getDefaultSide(p);

    const words = p.name.split(' ');
    const lead = words.slice(0, Math.max(1, words.length - 2)).join(' ');
    const tail = words.slice(Math.max(1, words.length - 2)).join(' ');

    document.getElementById('hero-sku').textContent = p.sku;
    document.getElementById('hero-title').innerHTML = `${escapeHtml(lead)} <span class="italic text-zinc-300">${escapeHtml(tail)}</span>`;
    document.getElementById('hero-desc').textContent = p.desc;
    document.getElementById('hero-price').textContent = formatRp(p.price);

    const imgFront = document.getElementById('hero-photo-front');
    const imgBack = document.getElementById('hero-photo-back');
    if (imgFront) {
      imgFront.src = getFrontSrc(p);
      imgFront.alt = `${p.name} — Front View`;
      imgFront.style.objectPosition = p.imageFocus || 'center';
    }
    if (imgBack) {
      imgBack.src = getBackSrc(p);
      imgBack.alt = `${p.name} — Back View`;
      imgBack.style.objectPosition = p.imageFocus || 'center';
    }

    const card = document.getElementById('hero-flip-card');
    const heroScene = document.getElementById('hero-flip-scene');
    if (heroScene) {
      heroScene.setAttribute('style', getGlowVars(p));
      heroScene.classList.add('luxe-rim');
    }
    const heroStage = document.querySelector('.hero-stage');
    if (heroStage) heroStage.setAttribute('style', getGlowVars(p));
    document.querySelectorAll('#hero-flip-card .photo-frame').forEach((el) => {
      el.setAttribute('data-cutout', p.isCutout ? 'true' : 'false');
    });
    if (card) card.classList.toggle('is-flipped', heroSide === 'BACK');

    const label = document.getElementById('hero-flip-label');
    if (label) label.textContent = `SISI: ${heroSide === 'BACK' ? 'BELAKANG' : 'DEPAN'}`;

    const dots = document.getElementById('hero-dots');
    dots.innerHTML = heroList
      .map(
        (item, idx) => `
          <button type="button" onclick="setHeroIndex(${idx})" aria-label="Tampilkan ${escapeHtml(item.name)}"
            class="h-1.5 rounded-full transition-all duration-300 ${idx === heroIndex ? 'w-7 bg-champagne' : 'w-2 bg-white/25 hover:bg-white/50'}">
          </button>
        `
      )
      .join('');
  }

  function toggleHeroFlip() {
    heroSide = heroSide === 'FRONT' ? 'BACK' : 'FRONT';
    const card = document.getElementById('hero-flip-card');
    const scene = document.getElementById('hero-flip-scene');
    const label = document.getElementById('hero-flip-label');
    const icon = document.getElementById('hero-flip-icon');

    if (card) card.classList.toggle('is-flipped', heroSide === 'BACK');
    if (label) label.textContent = `SISI: ${heroSide === 'BACK' ? 'BELAKANG' : 'DEPAN'}`;
    triggerSheen(scene);
    spinIcon(icon);
    playSfx('flip');
    restartHeroAutoFlip();
  }

  function startHeroAutoFlip() {
    stopHeroAutoFlip();
    heroAutoFlipTimer = setInterval(() => {
      if (heroAutoFlipHovered) return;
      const splash = document.getElementById('splash-screen');
      if (splash && splash.style.display !== 'none') return;
      const pm = document.getElementById('product-modal');
      if (pm && !pm.classList.contains('hidden')) return;
      toggleHeroFlip();
    }, HERO_AUTO_FLIP_MS);
  }

  function stopHeroAutoFlip() {
    if (heroAutoFlipTimer) {
      clearInterval(heroAutoFlipTimer);
      heroAutoFlipTimer = null;
    }
  }

  function restartHeroAutoFlip() {
    startHeroAutoFlip();
  }

  function bindHeroHoverPause() {
    const scene = document.getElementById('hero-flip-scene');
    if (!scene || !isFinePointer) return;
    scene.addEventListener('mouseenter', () => { heroAutoFlipHovered = true; });
    scene.addEventListener('mouseleave', () => { heroAutoFlipHovered = false; });
  }

  function cycleHeroPiece() {
    heroIndex = (heroIndex + 1) % heroList.length;
    renderHero();
  }

  function setHeroIndex(idx) {
    heroIndex = idx % heroList.length;
    renderHero();
  }

  function openHeroProduct() {
    const p = heroList[heroIndex];
    if (p) openProductModal(p.id, heroSide);
  }

  // ---------- View Switcher with Smooth Crossfade ----------
  function switchMainView(view) {
    const archive = document.getElementById('view-archive');
    const lookbook = document.getElementById('view-lookbook');
    archive.classList.toggle('hidden', view !== 'archive');
    lookbook.classList.toggle('hidden', view !== 'lookbook');
    const active = view === 'archive' ? archive : lookbook;
    active.classList.remove('view-enter');
    void active.offsetWidth;
    active.classList.add('view-enter');

    document.querySelectorAll('[data-dock]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dock === view);
    });
    playSfx('click');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Glow Mode Toggle ----------
  function applyGlowMode() {
    document.body.classList.toggle('mode-luxe', isLuxeGlow);
    document.body.classList.toggle('mode-stealth', !isLuxeGlow);
    const btn = document.getElementById('glow-toggle-btn');
    if (btn) btn.textContent = isLuxeGlow ? 'LUXE' : 'STEALTH';
  }

  function toggleGlowMode() {
    isLuxeGlow = !isLuxeGlow;
    saveJSON(STORAGE_MODE, isLuxeGlow);
    applyGlowMode();
    showToast(isLuxeGlow ? 'LUXE GLOW ACTIVE' : 'STEALTH MODE ACTIVE');
  }

  // ---------- Two-Tier Taxonomy & Filter Controls ----------
  function getProductDept(p) {
    return (p.department || 'TOPS').toUpperCase();
  }

  function matchesSub(p, subId) {
    if (!subId || subId === 'ALL') return true;
    const tags = Array.isArray(p.tags) ? p.tags.map((t) => t.toUpperCase()) : [];
    const target = subId.toUpperCase();
    return (
      (p.subCategory || '').toUpperCase() === target ||
      (p.category || '').toUpperCase() === target ||
      tags.includes(target)
    );
  }

  function countDept(deptId) {
    if (deptId === 'ALL') return PRODUCTS.length;
    return PRODUCTS.filter((p) => getProductDept(p) === deptId).length;
  }

  function renderDeptPills() {
    const wrap = document.getElementById('dept-pills');
    if (!wrap) return;

    wrap.innerHTML = TAXONOMY.map((dept) => {
      const count = countDept(dept.id);
      const isSoon = dept.id !== 'ALL' && count === 0;
      const active = currentDept === dept.id;
      return `
        <button type="button" role="tab" aria-selected="${active}"
                onclick="selectDepartment('${dept.id}')"
                class="dept-pill shrink-0 px-3.5 py-1.5 text-[10px] font-mono tracking-[0.12em] uppercase ${active ? 'active' : ''} ${isSoon ? 'is-soon' : ''}">
          <span>${escapeHtml(dept.label)}</span>
          <span class="dept-count tabular-nums">${isSoon ? 'SOON' : count}</span>
        </button>
      `;
    }).join('');
  }

  function getActiveSubOptions() {
    if (currentDept === 'ALL') {
      // Collect active sub-categories from departments that actually have items
      const activeDepts = TAXONOMY.filter((d) => d.id !== 'ALL' && countDept(d.id) > 0 && Array.isArray(d.subCategories));
      const seen = new Set(['ALL']);
      const list = [{ id: 'ALL', label: 'SEMUA MODEL' }];
      activeDepts.forEach((d) => {
        d.subCategories.forEach((sub) => {
          if (sub.id === 'ALL' || seen.has(sub.id)) return;
          seen.add(sub.id);
          list.push(sub);
        });
      });
      return list;
    }
    const deptObj = TAXONOMY.find((d) => d.id === currentDept);
    if (!deptObj || !Array.isArray(deptObj.subCategories)) return [];
    return deptObj.subCategories;
  }

  function renderSubPills() {
    const wrap = document.getElementById('sub-pills');
    if (!wrap) return;

    const deptCount = countDept(currentDept);
    const options = getActiveSubOptions();

    if (options.length === 0 || (currentDept !== 'ALL' && deptCount === 0)) {
      const deptObj = TAXONOMY.find((d) => d.id === currentDept);
      wrap.innerHTML = `<span class="font-mono text-[9.5px] tracking-[0.14em] text-zinc-500 uppercase px-1">${escapeHtml(deptObj?.description || 'Kategori mendatang')}</span>`;
      return;
    }

    const basePool = currentDept === 'ALL'
      ? PRODUCTS
      : PRODUCTS.filter((p) => getProductDept(p) === currentDept);

    wrap.innerHTML = options
      .map((sub) => {
        const subCount = sub.id === 'ALL'
          ? basePool.length
          : basePool.filter((p) => matchesSub(p, sub.id)).length;
        if (sub.id !== 'ALL' && subCount === 0) return '';
        const active = currentSub === sub.id;
        return `
          <button type="button" onclick="selectSubCategory('${escapeHtml(sub.id)}')"
                  class="sub-pill shrink-0 px-3 py-1 text-[9.5px] font-mono tracking-[0.12em] uppercase ${active ? 'active' : ''}">
            ${escapeHtml(sub.label)}${sub.id !== 'ALL' ? ` <span class="opacity-60">(${subCount})</span>` : ''}
          </button>
        `;
      })
      .join('');
  }

  function selectDepartment(deptId) {
    currentDept = deptId;
    currentSub = 'ALL';
    renderDeptPills();
    renderSubPills();
    renderProducts();
  }

  function selectSubCategory(subId) {
    currentSub = subId;
    renderSubPills();
    renderProducts();
  }

  function toggleReadyOnly() {
    readyOnly = !readyOnly;
    const btn = document.getElementById('ready-toggle-btn');
    if (btn) {
      btn.classList.toggle('active', readyOnly);
      btn.setAttribute('aria-pressed', String(readyOnly));
    }
    renderProducts();
  }

  function setSortOrder(order) {
    sortOrder = order || 'featured';
    renderProducts();
  }

  // ---------- Product Grid (with 3D Flip per Card) ----------
  function getProductStatusState(p, availTotal) {
    const total = availTotal !== undefined ? availTotal : getAvailableTotalStock(p);
    const raw = String(p?.status || '').trim().toUpperCase();
    const soldOut = total <= 0 || raw === 'SOLD OUT';
    const isLow = !soldOut && (total <= 4 || raw === 'LOW');
    const label = soldOut ? 'SOLD OUT' : isLow ? 'STOK TIPIS' : 'READY';
    const pillClass = soldOut ? 'stock-pill-soldout' : isLow ? 'stock-pill-low' : 'stock-pill-ready';
    const textClass = soldOut ? 'stock-text-soldout' : isLow ? 'stock-text-low' : 'stock-text-ready';
    return { soldOut, isLow, label, pillClass, textClass, total };
  }

  function renderProducts() {
    const grid = document.getElementById('product-grid');
    const empty = document.getElementById('empty-state');
    const upcoming = document.getElementById('upcoming-state');
    const countEl = document.getElementById('catalog-count');
    const q = (document.getElementById('search-input')?.value || '').trim().toLowerCase();

    // Show Upcoming Drop card for future departments with 0 released items
    const deptTotal = countDept(currentDept);
    if (currentDept !== 'ALL' && deptTotal === 0) {
      const deptObj = TAXONOMY.find((d) => d.id === currentDept);
      grid.innerHTML = '';
      empty.classList.add('hidden');
      if (upcoming && deptObj) {
        document.getElementById('upcoming-title').textContent = `Koleksi ${deptObj.label}`;
        document.getElementById('upcoming-desc').textContent = deptObj.soonNote || deptObj.description || 'Sedang disiapkan.';
        const subWrap = document.getElementById('upcoming-subs');
        if (subWrap) {
          subWrap.innerHTML = (deptObj.subCategories || [])
            .filter((s) => s.id !== 'ALL')
            .map((s) => `<span class="px-3 py-1 rounded-full border border-white/15 bg-white/[0.03] font-mono text-[9.5px] tracking-[0.14em] text-zinc-300 uppercase">${escapeHtml(s.label)}</span>`)
            .join('');
        }
        upcoming.classList.remove('hidden');
      }
      if (countEl) countEl.textContent = 'SEGERA HADIR';
      return;
    }

    if (upcoming) upcoming.classList.add('hidden');

    const filtered = PRODUCTS.filter((p) => {
      const matchDept = currentDept === 'ALL' || getProductDept(p) === currentDept;
      const matchSub = matchesSub(p, currentSub);
      const matchReady = !readyOnly || !getProductStatusState(p).soldOut;
      const matchQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.colorway.toLowerCase().includes(q) ||
        getProductDept(p).toLowerCase().includes(q) ||
        (p.subCategory || '').toLowerCase().includes(q);
      return matchDept && matchSub && matchReady && matchQuery;
    });

    // Apply Sort
    const sorted = [...filtered];
    if (sortOrder === 'price-asc') {
      sorted.sort((a, b) => a.price - b.price);
    } else if (sortOrder === 'price-desc') {
      sorted.sort((a, b) => b.price - a.price);
    } else if (sortOrder === 'newest') {
      sorted.sort((a, b) => b.id - a.id);
    } else {
      sorted.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || a.id - b.id);
    }

    if (countEl) {
      countEl.textContent = `${sorted.length} PRODUK`;
    }

    if (sorted.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }
    empty.classList.add('hidden');

    grid.innerHTML = sorted
      .map((p, cardIdx) => {
        const availTotal = getAvailableTotalStock(p);
        const st = getProductStatusState(p, availTotal);
        const soldOut = st.soldOut;
        const side = cardSides[p.id] || getDefaultSide(p);
        const isBack = side === 'BACK';
        const badgeClass = st.pillClass;
        const stockTextClass = st.textClass;
        const statusLabel = st.label;
        const revealDelay = (cardIdx % 3) * 75;

        return `
          <article class="product-card reveal-card flex flex-col" style="--reveal-delay: ${revealDelay}ms;">
            <div data-cursor="VIEW"
                 data-card-id="${p.id}"
                 style="${getGlowVars(p)}"
                 class="tilt-card relative aspect-[3/4] mb-3 sm:mb-4 cursor-pointer"
                 onmousemove="handleTilt(event, this)"
                 onmouseenter="onCardHoverEnter(${p.id})"
                 onmouseleave="resetTilt(this); onCardHoverLeave(${p.id});"
                 onclick="openProductModal(${p.id})">
              <div class="glow-halo"></div>

              <div id="card-scene-${p.id}" class="flip-scene luxe-rim relative z-10 w-full h-full rounded-[1.25rem] sm:rounded-[1.5rem] ${soldOut ? 'is-soldout' : ''}">
                <!-- Subtle Hover / Mobile Viewport Dwell Progress Line -->
                <div id="card-dwell-track-${p.id}" class="card-dwell-track" style="--card-dwell-ms: ${isFinePointer ? CARD_HOVER_FLIP_MS : CARD_MOBILE_FLIP_MS}ms;" aria-hidden="true">
                  <div id="card-dwell-bar-${p.id}" class="card-dwell-bar"></div>
                </div>
                <div id="card-flip-${p.id}" class="flip-card rounded-[1.25rem] sm:rounded-[1.5rem] ${isBack ? 'is-flipped' : ''}">
                  <!-- Front Face -->
                  <div class="flip-face photo-frame" data-cutout="${p.isCutout ? 'true' : 'false'}">
                    ${
                      hasFrontImg(p)
                        ? `<img src="${escapeHtml(getFrontSrc(p))}" alt="${escapeHtml(p.name)} — Front" loading="lazy" style="object-position: ${escapeHtml(p.imageFocus || 'center')}" />
                           <span class="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 z-10 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 font-mono text-[8px] sm:text-[9px] tracking-[0.14em] text-zinc-200 uppercase">FRONT</span>`
                        : buildSpecFaceHTML(p, 'FRONT', true)
                    }
                    <div class="flip-sheen"></div>
                  </div>

                  <!-- Back Face -->
                  <div class="flip-face flip-face--back photo-frame" data-cutout="${p.isCutout ? 'true' : 'false'}">
                    ${
                      hasBackImg(p)
                        ? `<img src="${escapeHtml(getBackSrc(p))}" alt="${escapeHtml(p.name)} — Back" loading="lazy" style="object-position: ${escapeHtml(p.imageFocus || 'center')}" />
                           <span class="absolute top-2.5 left-2.5 sm:top-3 sm:left-3 z-10 px-2 py-0.5 rounded-full bg-black/60 backdrop-blur-md border border-champagne/35 font-mono text-[8px] sm:text-[9px] tracking-[0.14em] text-champagne uppercase">BACK</span>`
                        : buildSpecFaceHTML(p, 'BACK', true)
                    }
                    <div class="flip-sheen"></div>
                  </div>
                </div>

                <!-- Interactive Flip Button on Card -->
                <button type="button" data-cursor="FLIP"
                        aria-label="Lihat sisi ${isBack ? 'depan' : 'belakang'} ${escapeHtml(p.name)}"
                        onclick="event.stopPropagation(); toggleCardFlip(${p.id});"
                        class="card-flip-btn absolute top-2.5 right-2.5 sm:top-3 sm:right-3 z-20 px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/20 font-mono text-[8px] sm:text-[9px] tracking-[0.1em] text-white uppercase flex items-center gap-1">
                  <span id="card-flip-icon-${p.id}">↻</span>
                  <span class="hidden sm:inline">${isBack ? 'FRONT' : 'BACK'}</span>
                </button>

                <!-- Mobile Quick Inspect/Add Button -->
                ${
                  !soldOut
                    ? `<button type="button" aria-label="Pilih ukuran ${escapeHtml(p.name)}"
                               onclick="event.stopPropagation(); openProductModal(${p.id});"
                               class="mobile-quick-add absolute bottom-2.5 right-2.5 z-20 items-center justify-center w-8 h-8 rounded-full bg-white text-obsidian font-mono text-sm font-bold shadow-xl active:scale-95 transition-transform">
                         +
                       </button>`
                    : ''
                }

                <!-- Desktop Hover-Reveal Quick Size Bar -->
                ${
                  !soldOut
                    ? `<div onclick="event.stopPropagation()" class="quick-overlay absolute bottom-3 inset-x-3 z-20 glass-luxe rounded-full py-1.5 px-2 flex items-center justify-center gap-1 border border-white/15">
                         ${p.sizes
                           .map((sz) => {
                             const szLeft = getSizeStock(p, sz);
                             return `
                               <button type="button" ${szLeft <= 0 ? 'disabled' : ''} data-cursor="ADD" onclick="addToCart(${p.id}, '${sz}', 1)"
                                       class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold transition-colors ${szLeft <= 0 ? 'text-zinc-600 line-through cursor-not-allowed' : 'text-zinc-200 hover:bg-white hover:text-obsidian'}">
                                 ${sz}
                               </button>
                             `;
                           })
                           .join('')}
                       </div>`
                    : ''
                }
              </div>
            </div>

            <div data-cursor="VIEW" onclick="openProductModal(${p.id})" class="px-0.5 sm:px-1 cursor-pointer">
              <div class="flex items-center justify-between gap-2 mb-1">
                <span class="font-mono text-[9.5px] sm:text-[10px] text-zinc-500">${escapeHtml(p.sku)}</span>
                <span class="stock-pill px-2 py-0.5 rounded-full border text-[8px] sm:text-[8.5px] font-mono ${badgeClass}"><span class="stock-dot"></span>${statusLabel}</span>
              </div>
              <h3 class="font-serif text-[17px] sm:text-xl font-medium text-white truncate leading-snug">${escapeHtml(p.name)}</h3>
              <div class="flex items-center justify-between gap-2 mt-0.5">
                <p class="font-mono text-[11px] sm:text-xs text-zinc-300 tabular-nums">${formatRp(p.price)}</p>
                <span class="font-mono text-[9.5px] tabular-nums font-medium ${stockTextClass}">
                  ${soldOut ? 'Habis' : `Stok ${availTotal} pcs`}
                </span>
              </div>
              <div class="hidden sm:flex items-center flex-wrap gap-x-2 gap-y-0.5 mt-1 font-mono text-[8.5px] tracking-wide tabular-nums">
                ${p.sizes
                  .map((sz) => {
                    const left = getSizeStock(p, sz);
                    return `<span class="${left <= 0 ? 'text-red-400/75 line-through' : left === 1 ? 'stock-text-low font-semibold' : 'text-zinc-400'}">${sz}:${left}</span>`;
                  })
                  .join('<span class="text-zinc-700">·</span>')}
              </div>
            </div>
          </article>
        `;
      })
      .join('');
    // Re-attach mobile viewport dwell observer & scroll reveal after grid renders
    initMobileCardObserver();
    initScrollReveal();
  }

  function initScrollReveal() {
    const cards = document.querySelectorAll('.reveal-card');
    if (!cards.length) return;
    if (typeof IntersectionObserver === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cards.forEach((c) => c.classList.add('is-revealed'));
      return;
    }
    if (revealObserver) revealObserver.disconnect();
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );
    cards.forEach((c) => revealObserver.observe(c));
  }

  function applyCardVisualSide(id, side) {
    const p = findProduct(id);
    if (!p) return;
    cardSides[id] = side;

    const flipEl = document.getElementById(`card-flip-${id}`);
    const sceneEl = document.getElementById(`card-scene-${id}`);
    const btn = sceneEl?.querySelector('.card-flip-btn');
    const icon = document.getElementById(`card-flip-icon-${id}`);

    if (flipEl) {
      flipEl.classList.toggle('is-flipped', side === 'BACK');
      triggerSheen(sceneEl);
      spinIcon(icon);
      if (btn) {
        const textSpan = btn.querySelector('span:last-child');
        if (textSpan && textSpan !== icon) textSpan.textContent = side === 'BACK' ? 'FRONT' : 'BACK';
        btn.setAttribute('aria-label', `Lihat sisi ${side === 'BACK' ? 'depan' : 'belakang'} ${p.name}`);
      }
    }
  }

  function startCardDwell(id, durationMs, timerStore) {
    cancelCardDwell(id, timerStore);
    const p = findProduct(id);
    if (!p) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) return;

    const track = document.getElementById(`card-dwell-track-${id}`);
    const bar = document.getElementById(`card-dwell-bar-${id}`);
    if (track && bar) {
      track.style.setProperty('--card-dwell-ms', `${durationMs}ms`);
      track.classList.add('is-visible');
      bar.classList.remove('is-running');
      void bar.offsetWidth;
      bar.classList.add('is-running');
    }

    timerStore[id] = setTimeout(() => {
      if (track) track.classList.remove('is-visible');
      if (bar) bar.classList.remove('is-running');
      const pm = document.getElementById('product-modal');
      if (pm && !pm.classList.contains('hidden')) return;
      const defaultSide = getDefaultSide(p);
      const opposite = defaultSide === 'FRONT' ? 'BACK' : 'FRONT';
      const current = cardSides[id] || defaultSide;
      if (current === defaultSide) {
        applyCardVisualSide(id, opposite);
      }
    }, durationMs);
  }

  function cancelCardDwell(id, timerStore) {
    if (timerStore && timerStore[id]) {
      clearTimeout(timerStore[id]);
      delete timerStore[id];
    }
    const track = document.getElementById(`card-dwell-track-${id}`);
    const bar = document.getElementById(`card-dwell-bar-${id}`);
    if (track) track.classList.remove('is-visible');
    if (bar) bar.classList.remove('is-running');
  }

  function onCardHoverEnter(id) {
    if (!isFinePointer || cardManualPinned[id]) return;
    const p = findProduct(id);
    if (!p) return;
    const current = cardSides[id] || getDefaultSide(p);
    if (current !== getDefaultSide(p)) return;
    startCardDwell(id, CARD_HOVER_FLIP_MS, cardHoverTimers);
  }

  function onCardHoverLeave(id) {
    if (!isFinePointer) return;
    cancelCardDwell(id, cardHoverTimers);
    if (cardManualPinned[id]) return;
    const p = findProduct(id);
    if (!p) return;
    const defaultSide = getDefaultSide(p);
    if ((cardSides[id] || defaultSide) !== defaultSide) {
      applyCardVisualSide(id, defaultSide);
    }
  }

  function initMobileCardObserver() {
    if (isFinePointer || typeof IntersectionObserver === 'undefined') return;
    if (cardObserver) {
      cardObserver.disconnect();
      cardObserver = null;
    }
    Object.keys(cardViewTimers).forEach((k) => cancelCardDwell(k, cardViewTimers));

    cardObserver = new IntersectionObserver(
      (entries) => {
        const splash = document.getElementById('splash-screen');
        const splashOpen = splash && splash.style.display !== 'none';
        const pm = document.getElementById('product-modal');
        const modalOpen = pm && !pm.classList.contains('hidden');

        entries.forEach((entry) => {
          const id = Number(entry.target.dataset.cardId);
          const p = findProduct(id);
          if (!p || cardManualPinned[id]) return;
          const defaultSide = getDefaultSide(p);

          if (entry.isIntersecting && !splashOpen && !modalOpen) {
            if ((cardSides[id] || defaultSide) === defaultSide) {
              startCardDwell(id, CARD_MOBILE_FLIP_MS, cardViewTimers);
            }
          } else {
            cancelCardDwell(id, cardViewTimers);
            if (!entry.isIntersecting && (cardSides[id] || defaultSide) !== defaultSide) {
              applyCardVisualSide(id, defaultSide);
            }
          }
        });
      },
      {
        rootMargin: '-22% 0px -22% 0px',
        threshold: 0.65
      }
    );

    document.querySelectorAll('[data-card-id]').forEach((el) => cardObserver.observe(el));
  }

  function toggleCardFlip(id) {
    const p = findProduct(id);
    if (!p) return;
    cancelCardDwell(id, cardHoverTimers);
    cancelCardDwell(id, cardViewTimers);

    const current = cardSides[id] || getDefaultSide(p);
    const next = current === 'FRONT' ? 'BACK' : 'FRONT';
    // Pin manual choice if flipped away from default; unpin when returning to default
    cardManualPinned[id] = next !== getDefaultSide(p);

    const flipEl = document.getElementById(`card-flip-${id}`);
    if (flipEl) {
      applyCardVisualSide(id, next);
    } else {
      cardSides[id] = next;
      renderProducts();
    }
  }

  function resetFilters() {
    currentDept = 'ALL';
    currentSub = 'ALL';
    readyOnly = false;
    sortOrder = 'featured';
    const search = document.getElementById('search-input');
    if (search) search.value = '';
    const readyBtn = document.getElementById('ready-toggle-btn');
    if (readyBtn) {
      readyBtn.classList.remove('active');
      readyBtn.setAttribute('aria-pressed', 'false');
    }
    const sortSel = document.getElementById('sort-select');
    if (sortSel) sortSel.value = 'featured';
    renderDeptPills();
    renderSubPills();
    renderProducts();
  }

  function handleTilt(e, el) {
    if (!isFinePointer) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    el.classList.remove('tilt-card-reset');
    el.style.transform = `perspective(820px) rotateY(${x * 9}deg) rotateX(${-y * 9}deg) scale(1.02)`;
  }

  function resetTilt(el) {
    el.classList.add('tilt-card-reset');
    el.style.transform = 'perspective(820px) rotateY(0deg) rotateX(0deg) scale(1)';
  }

  // ---------- Lookbook Grid ----------
  function renderLookbook() {
    const grid = document.getElementById('lookbook-grid');
    if (!grid) return;

    const locations = ['GRESIK, ID', 'STUDIO B', '02:14 WIB', 'ARCHIVE 04', 'RAW CUT', 'FINAL DROP'];
    const hotspotPositions = [
      'bottom-4 right-4',
      'top-12 left-4',
      'bottom-4 left-4',
      'top-12 right-4',
      'bottom-4 right-4',
      'bottom-4 left-4'
    ];

    grid.innerHTML = PRODUCTS.map(
      (p, idx) => `
        <article style="${getGlowVars(p)}" class="lookbook-card group relative glass-luxe rounded-3xl p-4 sm:p-5 flex flex-col gap-4 border border-white/10 overflow-hidden">
          <div class="flex justify-between font-mono text-[10px] text-zinc-500 uppercase tracking-wider px-1">
            <span>LOOK ${String(idx + 1).padStart(2, '0')}</span>
            <span>${locations[idx % locations.length]}</span>
          </div>

          <button type="button" data-cursor="VIEW" onclick="openProductModal(${p.id})" class="relative aspect-[3/4] w-full rounded-2xl cursor-pointer text-left block">
            <div class="glow-halo"></div>
            <div class="photo-frame luxe-rim relative z-10 w-full h-full rounded-2xl">
              <img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.name)}" loading="lazy" style="object-position: ${escapeHtml(p.imageFocus || 'center')}" />
              <span class="absolute ${hotspotPositions[idx % hotspotPositions.length]} z-10 px-3 py-1.5 rounded-full bg-white text-obsidian text-[9.5px] font-mono font-bold tracking-wider uppercase shadow-2xl group-hover:bg-champagne transition-colors flex items-center gap-2">
                <span class="w-1.5 h-1.5 rounded-full bg-obsidian animate-ping"></span>
                ${escapeHtml(p.sku)} • ${Math.round(p.price / 1000)}K
              </span>
            </div>
          </button>

          <div class="px-1">
            <h3 class="font-serif text-2xl font-medium text-white">${escapeHtml(p.name)}</h3>
            <p class="text-xs text-zinc-400 mt-1 leading-relaxed">${escapeHtml(p.colorway)} — ${escapeHtml(p.fit)}</p>
          </div>
        </article>
      `
    ).join('');
  }

  // ---------- Product Detail Modal (Interactive 3D Flip + Swipe + Zoom) ----------
  function openProductModal(id, preferredSide) {
    const p = findProduct(id);
    if (!p) return;

    modalProductId = p.id;
    modalSide = preferredSide === 'BACK' || preferredSide === 'FRONT'
      ? preferredSide
      : (cardSides[p.id] || getDefaultSide(p));
    modalSize = p.sizes.find((sz) => getSizeStock(p, sz) > 0) || (p.sizes.includes('L') ? 'L' : p.sizes[0]);
    modalQty = 1;
    isModalZoomed = false;
    modalAutoFlipEnabled = true; // always auto-showcase on open until user picks FRONT/BACK
    const activeSizeStock = getSizeStock(p, modalSize);
    const dropOpen = isDropOpen();

    document.title = `${p.name} (${p.sku}) — SNGK.`;

    const availTotal = getAvailableTotalStock(p);
    const modalStatus = getProductStatusState(p, availTotal);
    const soldOut = modalStatus.soldOut;
    const isBack = modalSide === 'BACK';
    const chartRows = SIZE_CHARTS[p.sizeChartType] || SIZE_CHARTS.tee || [];

    document.getElementById('modal-body').innerHTML = `
      <div style="${getGlowVars(p)}" class="relative bg-black/45 p-4 sm:p-7 flex flex-col items-center justify-center border-b md:border-b-0 md:border-r border-white/10">
        <div class="glow-halo"></div>

        <!-- 3D Flip Stage -->
        <div id="modal-flip-scene"
             class="flip-scene luxe-rim modal-photo-stage relative z-10 w-full max-w-[380px] aspect-[3/4] rounded-[1.5rem] cursor-zoom-in"
             onclick="toggleModalZoom()"
             onmousemove="panModalZoom(event, this)"
             onmouseleave="resetModalPan()">
          <div id="modal-flip-card" class="flip-card rounded-[1.5rem] ${isBack ? 'is-flipped' : ''}">
            <!-- Front Face -->
            <div class="flip-face photo-frame" data-cutout="${p.isCutout ? 'true' : 'false'}">
              ${
                hasFrontImg(p)
                  ? `<img id="modal-img-front" src="${escapeHtml(getFrontSrc(p))}" alt="${escapeHtml(p.name)} — Front View" style="object-position: ${escapeHtml(p.imageFocus || 'center')}" />
                     <span class="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 font-mono text-[9px] tracking-[0.14em] text-zinc-200 uppercase">FRONT VIEW</span>`
                  : buildSpecFaceHTML(p, 'FRONT', false)
              }
              <div class="flip-sheen"></div>
            </div>

            <!-- Back Face -->
            <div class="flip-face flip-face--back photo-frame" data-cutout="${p.isCutout ? 'true' : 'false'}">
              ${
                hasBackImg(p)
                  ? `<img id="modal-img-back" src="${escapeHtml(getBackSrc(p))}" alt="${escapeHtml(p.name)} — Back View" style="object-position: ${escapeHtml(p.imageFocus || 'center')}" />
                     <span class="absolute top-3 left-3 z-10 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md border border-champagne/35 font-mono text-[9px] tracking-[0.14em] text-champagne uppercase">BACK VIEW</span>`
                  : buildSpecFaceHTML(p, 'BACK', false)
              }
              <div class="flip-sheen"></div>
            </div>
          </div>

          <!-- Corner Quick Flip Button -->
          <button type="button" data-cursor="FLIP"
                  onclick="event.stopPropagation(); toggleModalFlip();"
                  aria-label="Putar tampilan depan atau belakang"
                  class="card-flip-btn absolute top-3 right-3 z-20 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/20 font-mono text-[9px] tracking-[0.14em] text-white uppercase flex items-center gap-1.5">
            <svg id="modal-flip-icon" class="w-3 h-3" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">
              <path stroke-linecap="round" stroke-linejoin="round" d="M4 4v5h5M20 20v-5h-5M5.6 18.4A9 9 0 0 0 18.4 5.6M18.4 18.4 20 15M4 9l1.6-3.4"/>
            </svg>
            <span>FLIP</span>
          </button>

          <!-- Corner Zoom Button -->
          <button id="modal-zoom-btn" type="button" onclick="event.stopPropagation(); toggleModalZoom()"
                  class="${(isBack ? hasBackImg(p) : hasFrontImg(p)) ? '' : 'hidden '}absolute bottom-3 right-3 z-20 px-3 py-1 rounded-full bg-black/65 backdrop-blur-md border border-white/15 font-mono text-[9px] tracking-[0.14em] text-champagne uppercase hover:bg-white hover:text-obsidian transition-colors">
            <span id="zoom-btn-label">PERBESAR</span>
          </button>
        </div>

        <!-- Clean Segmented Toggle FRONT | BACK -->
        <div class="relative z-10 mt-4 flex flex-col items-center gap-2 w-full">
          <div id="modal-flip-segmented" class="flip-segmented" data-side="${modalSide}" role="tablist" aria-label="Pilih sisi produk">
            <div class="flip-segmented-thumb"></div>
            <button type="button" role="tab" aria-selected="${modalSide === 'FRONT'}" data-cursor="FRONT"
                    onclick="setModalSide('FRONT', true)"
                    class="flip-seg-btn ${modalSide === 'FRONT' ? 'is-active' : ''}">
              FRONT
            </button>
            <button type="button" role="tab" aria-selected="${modalSide === 'BACK'}" data-cursor="BACK"
                    onclick="setModalSide('BACK', true)"
                    class="flip-seg-btn ${modalSide === 'BACK' ? 'is-active' : ''}">
              BACK
            </button>
          </div>
          <p class="font-mono text-[9.5px] tracking-[0.14em] text-zinc-500 uppercase text-center">
            ${isFinePointer ? 'Klik foto untuk perbesar detail' : 'Geser kiri/kanan atau tap PERBESAR'}
          </p>
        </div>
      </div>

      <div class="p-5 sm:p-8 flex flex-col gap-5">
        <div>
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center flex-wrap gap-2 font-mono text-[10px] text-zinc-400 uppercase">
              <span>${escapeHtml(p.sku)}</span>
              <span>/</span>
              <span class="text-champagne">${escapeHtml(p.category)}</span>
              <span class="stock-pill px-2 py-0.5 rounded-full border text-[9px] ${modalStatus.pillClass}"><span class="stock-dot"></span>${soldOut ? 'SOLD OUT' : modalStatus.isLow ? `STOK TIPIS • ${availTotal}` : `READY • ${availTotal}`}</span>
            </div>
            <button type="button" onclick="shareProduct('${escapeHtml(p.sku)}')"
                    class="px-2.5 py-1 rounded-full border border-white/15 bg-white/[0.04] font-mono text-[9px] tracking-[0.12em] text-zinc-300 hover:bg-white hover:text-obsidian transition-colors shrink-0">
              BAGIKAN ↗
            </button>
          </div>
          <h3 class="font-serif text-3xl sm:text-4xl font-medium mt-1 leading-tight">${escapeHtml(p.name)}</h3>
          <p class="font-mono text-lg text-white mt-1 tabular-nums">${formatRp(p.price)}</p>
          <p class="text-xs text-zinc-400 mt-3 leading-relaxed">${escapeHtml(p.desc)}</p>

          <div class="grid grid-cols-2 gap-2 mt-4 font-mono text-[10px]">
            <div class="rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
              <span class="block text-zinc-500 uppercase">Bahan</span>
              <span class="text-zinc-200">${escapeHtml(p.gsm)}</span>
            </div>
            <div class="rounded-xl bg-white/[0.03] border border-white/10 p-2.5">
              <span class="block text-zinc-500 uppercase">Warna</span>
              <span class="text-zinc-200">${escapeHtml(p.colorway)}</span>
            </div>
          </div>
        </div>

        <!-- Size Selection (with live Per-Size Stock) & Chart -->
        <div>
          <div class="flex justify-between items-center mb-2">
            <span class="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Pilih Ukuran <span id="modal-size-stock-hint" class="text-champagne ml-1.5">${activeSizeStock > 0 ? `• ${escapeHtml(modalSize)}: ${activeSizeStock <= 2 ? `SISA ${activeSizeStock}` : `${activeSizeStock} pcs`}` : `• ${escapeHtml(modalSize)}: HABIS`} <span class="text-zinc-500">(Total ${availTotal})</span></span>
            </span>
            <button type="button" onclick="document.getElementById('size-chart-box').classList.toggle('hidden')" class="font-mono text-[10px] text-champagne underline hover:text-white transition-colors">
              Panduan Ukuran (${p.sizeChartType === 'ls' ? 'Lengan Panjang' : p.sizeChartType === 'oneSize' ? 'All Size' : 'Kaos Boxy'})
            </button>
          </div>
          <div class="flex flex-wrap gap-2">
            ${p.sizes
              .map((sz) => {
                const left = getSizeStock(p, sz);
                const disabled = left <= 0;
                return `
                  <button type="button" data-size="${escapeHtml(sz)}" ${disabled ? 'disabled' : ''} onclick="pickModalSize(this, '${sz}')"
                          title="${disabled ? 'Habis' : `Sisa ${left} pcs`}"
                          class="msize-btn min-w-[50px] px-3.5 py-1.5 rounded-full text-xs font-mono font-bold border transition-all flex flex-col items-center leading-tight ${
                            sz === modalSize && !disabled ? 'bg-white text-obsidian border-white' : 'border-white/20 text-zinc-200 hover:border-white'
                          }">
                    <span>${sz}</span>
                    <span class="text-[8.5px] sm:text-[7.5px] font-normal opacity-75">${disabled ? 'HABIS' : left <= 2 ? `SISA ${left}` : left}</span>
                  </button>
                `;
              })
              .join('')}
          </div>
          <div id="size-chart-box" class="hidden mt-3 rounded-xl bg-black/50 border border-white/10 p-3.5 font-mono text-[10px] text-zinc-300">
            <div class="grid grid-cols-4 font-bold text-white border-b border-white/10 pb-1 mb-1">
              <span>UKURAN</span><span>LEBAR</span><span>PANJANG</span><span>LENGAN</span>
            </div>
            ${chartRows
              .map(
                (r) => `
                  <div class="grid grid-cols-4 py-0.5 tabular-nums">
                    <span>${r.size}</span><span>${r.width}</span><span>${r.length}</span><span>${r.sleeve}</span>
                  </div>
                `
              )
              .join('')}
          </div>
        </div>

        <!-- Interactive Size Recommender -->
        <div class="rounded-2xl bg-white/[0.03] border border-white/10 p-4">
          <p class="font-mono text-[10px] text-ice uppercase tracking-wider mb-2">Rekomendasi Ukuran</p>
          <div class="flex gap-2">
            <input id="rec-h" type="number" inputmode="numeric" placeholder="Tinggi (cm)" class="w-1/2 bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-ice" />
            <input id="rec-w" type="number" inputmode="numeric" placeholder="Berat (kg)" class="w-1/2 bg-black/40 border border-white/15 rounded-lg px-3 py-2 text-xs text-white font-mono focus:outline-none focus:border-ice" />
            <button type="button" data-cursor="CALC" onclick="calcSize()" class="px-3.5 py-2 rounded-lg bg-white/15 hover:bg-white hover:text-obsidian text-[10px] font-mono font-bold uppercase transition-colors shrink-0">CEK</button>
          </div>
          <p id="rec-out" class="text-[11px] text-zinc-400 mt-2 font-mono"></p>
        </div>

        <!-- Add to Bag OR Waitlist Notify if Sold Out / Drop Closed -->
        ${
          soldOut || !dropOpen
            ? `<form onsubmit="submitWaitlistForm(event, 'product', '${escapeHtml(p.sku)}', '${escapeHtml(p.name)}')" class="rounded-2xl bg-champagne/[0.06] border border-champagne/25 p-3.5 space-y-2 mt-auto">
                 <p class="font-mono text-[9.5px] tracking-[0.14em] text-champagne uppercase">
                   ${soldOut ? 'HABIS — DAFTAR TUNGGU RESTOCK' : `DROP ${escapeHtml(CONFIG.dropStatus)} — KABARI SAYA`}
                 </p>
                 <div class="flex gap-2">
                   <input id="waitlist-modal-contact" type="text" required placeholder="No. WA / Email..."
                          class="flex-1 bg-black/50 border border-white/15 rounded-full px-4 py-2 text-xs text-white font-mono placeholder-zinc-500 focus:outline-none focus:border-champagne" />
                   <button type="submit" class="px-4 py-2 rounded-full bg-champagne text-obsidian font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-white transition-colors whitespace-nowrap">
                     KABARI SAYA
                   </button>
                 </div>
               </form>`
            : `<div class="flex items-center gap-3 mt-auto pt-1">
                 <div class="flex items-center gap-3 bg-white/[0.06] border border-white/15 rounded-full px-3.5 py-2.5 text-xs font-mono">
                   <button type="button" onclick="changeModalQty(-1)" aria-label="Kurangi jumlah" class="w-5 h-5 flex items-center justify-center hover:text-champagne">−</button>
                   <span id="modal-qty" class="min-w-[14px] text-center tabular-nums">1</span>
                   <button type="button" onclick="changeModalQty(1)" aria-label="Tambah jumlah" class="w-5 h-5 flex items-center justify-center hover:text-champagne">+</button>
                 </div>
                 <button type="button" data-cursor="ADD" onclick="addToCart(${p.id}, getModalSize(), getModalQty()); closeProductModal();"
                         class="shimmer-btn flex-1 py-3 rounded-full text-[11px] font-bold uppercase tracking-[0.2em] transition-all bg-white text-obsidian hover:bg-champagne">
                   TAMBAH KE KERANJANG
                 </button>
               </div>`
        }
      </div>
    `;

    // Bind swipe-to-flip & auto-flip showcase
    modalAutoFlipHovered = false;
    bindModalSwipe();
    bindModalAutoHover();

    const m = document.getElementById('product-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.body.classList.add('overflow-hidden');

    scheduleModalAutoFlip();
  }

  function stopModalAutoFlip() {
    if (modalAutoFlipTimer) {
      clearTimeout(modalAutoFlipTimer);
      modalAutoFlipTimer = null;
    }
  }

  function scheduleModalAutoFlip() {
    stopModalAutoFlip();
    const m = document.getElementById('product-modal');
    if (!m || m.classList.contains('hidden')) return;
    if (!modalAutoFlipEnabled || modalAutoFlipHovered || isModalZoomed) return;

    modalAutoFlipTimer = setTimeout(() => {
      const next = modalSide === 'FRONT' ? 'BACK' : 'FRONT';
      setModalSide(next, false);
      scheduleModalAutoFlip();
    }, MODAL_AUTO_FLIP_MS);
  }

  function bindModalAutoHover() {
    const stage = document.getElementById('modal-flip-scene');
    if (!stage || !isFinePointer) return;
    stage.addEventListener('mouseenter', () => {
      modalAutoFlipHovered = true;
      stopModalAutoFlip();
    });
    stage.addEventListener('mouseleave', () => {
      modalAutoFlipHovered = false;
      if (modalAutoFlipEnabled) scheduleModalAutoFlip();
    });
  }

  function setModalSide(side, isManual = true) {
    if (side !== 'FRONT' && side !== 'BACK') return;

    // Once user clicks FRONT or BACK, lock view on that side (stop auto-flip)
    if (isManual) {
      modalAutoFlipEnabled = false;
      stopModalAutoFlip();
    }

    if (side === modalSide) return;

    // Reset zoom first so flipped image never clips mid-rotation
    if (isModalZoomed) toggleModalZoom();

    modalSide = side;
    if (modalProductId) cardSides[modalProductId] = side;

    const flipCard = document.getElementById('modal-flip-card');
    const flipScene = document.getElementById('modal-flip-scene');
    const seg = document.getElementById('modal-flip-segmented');
    const icon = document.getElementById('modal-flip-icon');
    const zoomBtn = document.getElementById('modal-zoom-btn');
    const p = findProduct(modalProductId);

    if (flipCard) flipCard.classList.toggle('is-flipped', side === 'BACK');
    if (zoomBtn && p) {
      const canZoom = side === 'BACK' ? hasBackImg(p) : hasFrontImg(p);
      zoomBtn.classList.toggle('hidden', !canZoom);
      if (flipScene) flipScene.classList.toggle('cursor-zoom-in', canZoom);
    }
    if (seg) {
      seg.dataset.side = side;
      seg.querySelectorAll('.flip-seg-btn').forEach((btn) => {
        const active = btn.textContent.trim() === side;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', String(active));
      });
    }
    triggerSheen(flipScene);
    spinIcon(icon);
    playSfx('flip');
  }

  function toggleModalFlip() {
    setModalSide(modalSide === 'FRONT' ? 'BACK' : 'FRONT', true);
  }

  function bindModalSwipe() {
    const stage = document.getElementById('modal-flip-scene');
    if (!stage) return;

    let startX = 0;
    let startY = 0;
    stage.addEventListener(
      'touchstart',
      (e) => {
        if (!e.touches || !e.touches[0]) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
      },
      { passive: true }
    );
    stage.addEventListener(
      'touchend',
      (e) => {
        if (isModalZoomed || !e.changedTouches || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - startX;
        const dy = e.changedTouches[0].clientY - startY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          toggleModalFlip();
        }
      },
      { passive: true }
    );
  }

  function getActiveModalImg() {
    return document.getElementById(modalSide === 'BACK' ? 'modal-img-back' : 'modal-img-front');
  }

  function toggleModalZoom() {
    const img = getActiveModalImg();
    const stage = document.getElementById('modal-flip-scene');
    const label = document.getElementById('zoom-btn-label');
    if (!img || !stage) return;

    isModalZoomed = !isModalZoomed;
    document.getElementById('modal-img-front')?.classList.toggle('is-zoomed', isModalZoomed && modalSide === 'FRONT');
    document.getElementById('modal-img-back')?.classList.toggle('is-zoomed', isModalZoomed && modalSide === 'BACK');
    stage.classList.toggle('cursor-zoom-out', isModalZoomed);
    stage.classList.toggle('cursor-zoom-in', !isModalZoomed);
    if (!isModalZoomed) {
      const f = document.getElementById('modal-img-front');
      const b = document.getElementById('modal-img-back');
      if (f) f.style.transformOrigin = 'center center';
      if (b) b.style.transformOrigin = 'center center';
    }
    if (label) label.textContent = isModalZoomed ? 'KECILKAN' : 'PERBESAR';
    if (isModalZoomed) stopModalAutoFlip();
    else scheduleModalAutoFlip();
  }

  function panModalZoom(e, stage) {
    if (!isModalZoomed || !isFinePointer) return;
    const img = getActiveModalImg();
    if (!img) return;
    const rect = stage.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    img.style.transformOrigin = `${px}% ${py}%`;
  }

  function resetModalPan() {
    const img = getActiveModalImg();
    if (img && isModalZoomed) {
      img.style.transformOrigin = 'center center';
    }
  }

  function shareProduct(sku) {
    const url = `${window.location.origin}${window.location.pathname}?sku=${encodeURIComponent(sku)}`;
    if (navigator.share) {
      navigator.share({ title: `SNGK. — ${sku}`, url }).catch(() => {});
    } else if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(() => showToast('LINK PRODUK DISALIN')).catch(() => showToast(url));
    } else {
      showToast(url);
    }
  }

  function pickModalSize(btn, sz) {
    modalSize = sz;
    const p = findProduct(modalProductId);
    const left = getSizeStock(p, sz);
    modalQty = Math.min(Math.max(1, left), modalQty);
    const qtyEl = document.getElementById('modal-qty');
    if (qtyEl) qtyEl.textContent = modalQty;
    const hint = document.getElementById('modal-size-stock-hint');
    if (hint && p) {
      const availTotal = getAvailableTotalStock(p);
      hint.innerHTML = `${left > 0 ? `• ${escapeHtml(sz)}: ${left <= 2 ? `SISA ${left}` : `${left} pcs`}` : `• ${escapeHtml(sz)}: HABIS`} <span class="text-zinc-500">(Total ${availTotal})</span>`;
    }
    document.querySelectorAll('.msize-btn').forEach((b) => {
      b.classList.remove('bg-white', 'text-obsidian', 'border-white');
      b.classList.add('border-white/20', 'text-zinc-200');
    });
    btn.classList.add('bg-white', 'text-obsidian', 'border-white');
    btn.classList.remove('border-white/20', 'text-zinc-200');
    playSfx('click');
  }

  function changeModalQty(delta) {
    const p = findProduct(modalProductId);
    const maxStock = Math.max(1, getSizeStock(p, modalSize));
    modalQty = Math.min(maxStock, Math.max(1, modalQty + delta));
    const el = document.getElementById('modal-qty');
    if (el) el.textContent = modalQty;
  }

  function calcSize() {
    const h = parseFloat(document.getElementById('rec-h')?.value);
    const w = parseFloat(document.getElementById('rec-w')?.value);
    const out = document.getElementById('rec-out');
    if (!out) return;
    if (!h || !w || h < 120 || w < 30) {
      out.textContent = 'Masukkan tinggi (cm) & berat (kg) yang valid.';
      return;
    }
    const score = h * 0.45 + w * 0.55;
    let size = 'M';
    let note = 'Potongan boxy seimbang';
    if (score < 105) {
      size = 'S';
      note = 'Potongan boxy pas & rapi';
    } else if (score < 114) {
      size = 'M';
      note = 'Potongan boxy seimbang';
    } else if (score < 123) {
      size = 'L';
      note = 'Boxy santai khas SNGK.';
    } else if (score < 132) {
      size = 'XL';
      note = 'Oversize lega';
    } else {
      size = 'XXL';
      note = 'Oversize maksimal';
    }
    out.innerHTML = `Rekomendasi: <span class="text-white font-bold">${size} — ${note}</span>`;

    const matchBtn = Array.from(document.querySelectorAll('.msize-btn')).find(
      (b) => b.dataset.size === size
    );
    if (matchBtn && !matchBtn.disabled) pickModalSize(matchBtn, size);
  }

  function closeProductModal() {
    stopModalAutoFlip();
    document.title = 'SNGK. — Issue 01 Flagship Archive';
    const m = document.getElementById('product-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  // ---------- Track Order Modal ----------
  function renderRecentOrders() {
    const wrap = document.getElementById('track-recent');
    if (!wrap) return;
    if (recentOrders.length === 0) {
      wrap.classList.add('hidden');
      return;
    }
    wrap.classList.remove('hidden');
    wrap.innerHTML = `
      <p class="font-mono text-[9.5px] text-zinc-500 uppercase mb-1.5">Pesanan terakhir di perangkat ini:</p>
      <div class="flex flex-wrap gap-1.5">
        ${recentOrders
          .slice(0, 3)
          .map(
            (o) => `
              <button type="button" onclick="fillTrackDemo('${escapeHtml(o.code)}')"
                      class="px-2.5 py-1 rounded-full bg-white/[0.06] border border-white/15 font-mono text-[10px] text-champagne hover:bg-white hover:text-obsidian transition-colors">
                #${escapeHtml(o.code)}
              </button>
            `
          )
          .join('')}
      </div>
    `;
  }

  function openTrackModal() {
    renderRecentOrders();
    const m = document.getElementById('track-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.body.classList.add('overflow-hidden');
  }

  function closeTrackModal() {
    const m = document.getElementById('track-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  function fillTrackDemo(code) {
    document.getElementById('track-input').value = code;
    runTrackOrder();
  }

  // ---------- Open PO Spotlight Banner + Countdown + Order Modal ----------
  function renderOpenPOBanner() {
    const section = document.getElementById('open-po-section');
    const body = document.getElementById('open-po-body');
    if (!section || !body) return;

    if (poCountdownTimer) {
      clearInterval(poCountdownTimer);
      poCountdownTimer = null;
    }
    if (poFlipTimer) {
      clearInterval(poFlipTimer);
      poFlipTimer = null;
    }

    if (!Array.isArray(activePOCampaigns) || activePOCampaigns.length === 0) {
      section.classList.add('hidden');
      return;
    }

    const po = activePOCampaigns[0];
    const pct = po.quota > 0 ? Math.min(100, Math.round((po.booked / po.quota) * 100)) : 0;
    const ended = po.endsAt && new Date(po.endsAt).getTime() <= Date.now();
    const myPO = recentOrders.find((r) => r.type === 'PO' && (Number(r.campaignId) === po.id || r.sku === po.sku));
    const isFrontPng = /\.png(\?|$)/i.test(po.image || '');
    const isBackPng = /\.png(\?|$)/i.test(po.imageBack || '');
    const hasBack = Boolean(po.imageBack);
    poBannerSide = 'FRONT';
    poBannerHovered = false;

    const backFaceHtml = hasBack
      ? `<img src="${escapeHtml(po.imageBack)}" alt="${escapeHtml(po.title)} — Back" />
         <span class="absolute bottom-2 left-2 z-10 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md border border-champagne/35 font-mono text-[8px] tracking-[0.14em] text-champagne uppercase">BACK</span>`
      : buildSpecFaceHTML(
          {
            image: po.image,
            sku: po.sku,
            gsm: 'LIMITED PRE-ORDER',
            colorway: po.title,
            fit: 'Archive Release'
          },
          'BACK',
          true
        );

    section.classList.remove('hidden');
    body.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        <div class="md:col-span-4 relative flex justify-center" style="--accent-glow:#E5DCC5;--accent-glow-alt:#C4E4FF;">
          <div class="glow-halo"></div>
          <div id="po-flip-scene" class="flip-scene luxe-rim relative z-10 w-48 sm:w-56 aspect-[3/4] rounded-2xl">
            <div id="po-flip-card" data-cursor="ZOOM" class="flip-card rounded-2xl cursor-zoom-in" onclick="openPOLightbox(${po.id})" title="Klik untuk memperbesar & lihat detail desain">
              <div class="flip-face photo-frame" data-cutout="${isFrontPng ? 'true' : 'false'}">
                <img src="${escapeHtml(po.image)}" alt="${escapeHtml(po.title)} — Front" />
                <div class="flip-sheen"></div>
                <span class="absolute top-2.5 left-2.5 z-10 px-2.5 py-0.5 rounded-full bg-champagne text-obsidian font-mono text-[8.5px] font-bold tracking-[0.14em] uppercase">OPEN PO</span>
                <span class="absolute bottom-2 left-2 z-10 px-2 py-0.5 rounded-full bg-black/65 backdrop-blur-md border border-white/15 font-mono text-[8px] tracking-[0.14em] text-zinc-200 uppercase">FRONT</span>
              </div>
              <div class="flip-face flip-face--back photo-frame" data-cutout="${hasBack && isBackPng ? 'true' : 'false'}">
                ${backFaceHtml}
                <div class="flip-sheen"></div>
              </div>
            </div>
            <button type="button" data-cursor="FLIP" onclick="event.stopPropagation(); togglePOBannerFlip();"
                    class="card-flip-btn absolute top-2.5 right-2.5 z-20 px-2.5 py-0.5 rounded-full bg-black/65 backdrop-blur-md border border-white/20 font-mono text-[8.5px] text-white uppercase flex items-center gap-1">
              <span id="po-flip-icon">↻</span><span id="po-flip-label">BACK</span>
            </button>
          </div>
        </div>
        <div class="md:col-span-8 space-y-3.5">
          <div class="flex flex-wrap items-center gap-2 font-mono text-[10px] text-champagne uppercase tracking-[0.2em]">
            <span class="w-1.5 h-1.5 rounded-full bg-champagne animate-pulse"></span>
            <span>PRE-ORDER ACTIVE</span>
            <span class="text-zinc-600">//</span>
            <span>${escapeHtml(po.sku)}</span>
          </div>
          <h3 class="font-serif text-3xl sm:text-4xl font-medium text-white leading-tight">${escapeHtml(po.title)}</h3>
          <p class="text-xs sm:text-sm text-zinc-400 max-w-xl leading-relaxed">${escapeHtml(po.description)}</p>

          <!-- Countdown -->
          <div class="flex items-center gap-2 pt-1" id="po-countdown">
            <div class="po-time-box"><span id="po-cd-d" class="block font-mono text-lg font-bold text-white tabular-nums">00</span><span class="font-mono text-[8px] text-zinc-500 uppercase">Hari</span></div>
            <div class="po-time-box"><span id="po-cd-h" class="block font-mono text-lg font-bold text-white tabular-nums">00</span><span class="font-mono text-[8px] text-zinc-500 uppercase">Jam</span></div>
            <div class="po-time-box"><span id="po-cd-m" class="block font-mono text-lg font-bold text-white tabular-nums">00</span><span class="font-mono text-[8px] text-zinc-500 uppercase">Mnt</span></div>
            <div class="po-time-box"><span id="po-cd-s" class="block font-mono text-lg font-bold text-champagne tabular-nums">00</span><span class="font-mono text-[8px] text-zinc-500 uppercase">Dtk</span></div>
          </div>

          <div class="max-w-sm">
            <div class="flex justify-between font-mono text-[9.5px] text-zinc-400 mb-1">
              <span>Slot terisi</span><span class="text-champagne tabular-nums">${po.booked} / ${po.quota}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div class="progress-fill h-full bg-champagne rounded-full" style="width:${pct}%"></div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-3 pt-1">
            <div>
              <span class="block font-mono text-lg font-bold text-white tabular-nums">${formatRp(po.price)}</span>
              ${po.dpAmount > 0 ? `<span class="font-mono text-[9.5px] text-zinc-400">DP mulai ${formatRp(po.dpAmount)}</span>` : ''}
            </div>
            <button type="button" ${ended ? 'disabled' : `onclick="openPOModal(${po.id})"`}
                    class="shimmer-btn px-6 py-2.5 rounded-full font-mono text-[10.5px] font-bold uppercase tracking-[0.18em] ${ended ? 'bg-zinc-800 text-zinc-500' : 'bg-champagne text-obsidian hover:bg-white transition-colors'}">
              ${ended ? 'PO DITUTUP' : myPO ? 'TAMBAH PO LAGI →' : 'IKUT PRE-ORDER →'}
            </button>
            ${
              myPO
                ? `<button type="button" onclick="openMyOrdersDrawer()"
                           class="px-4 py-2 rounded-full border border-emerald-400/40 bg-emerald-400/10 font-mono text-[9.5px] font-bold text-emerald-300 uppercase tracking-wider hover:bg-emerald-400/20 transition-colors">
                     ✓ TERDAFTAR (#${escapeHtml(myPO.code)}) • CEK STATUS
                   </button>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    const tick = () => {
      const diff = Math.max(0, new Date(po.endsAt).getTime() - Date.now());
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const pad = (n) => String(n).padStart(2, '0');
      const dEl = document.getElementById('po-cd-d');
      if (dEl) {
        dEl.textContent = pad(d);
        document.getElementById('po-cd-h').textContent = pad(h);
        document.getElementById('po-cd-m').textContent = pad(m);
        document.getElementById('po-cd-s').textContent = pad(s);
      }
    };
    tick();
    poCountdownTimer = setInterval(tick, 1000);

    // Pause auto-flip while hovering PO garment
    const poScene = document.getElementById('po-flip-scene');
    if (poScene && isFinePointer) {
      poScene.addEventListener('mouseenter', () => { poBannerHovered = true; });
      poScene.addEventListener('mouseleave', () => { poBannerHovered = false; });
    }

    // Automatic 3D Front <-> Back transition every 4s
    poFlipTimer = setInterval(() => {
      if (poBannerHovered) return;
      const splash = document.getElementById('splash-screen');
      if (splash && splash.style.display !== 'none') return;
      const pm = document.getElementById('product-modal');
      if (pm && !pm.classList.contains('hidden')) return;
      const pom = document.getElementById('po-modal');
      if (pom && !pom.classList.contains('hidden')) return;
      const polb = document.getElementById('po-lightbox-modal');
      if (polb && !polb.classList.contains('hidden')) return;
      togglePOBannerFlip(false);
    }, 4000);
  }

  function togglePOBannerFlip(manual = true) {
    poBannerSide = poBannerSide === 'FRONT' ? 'BACK' : 'FRONT';
    const card = document.getElementById('po-flip-card');
    const scene = document.getElementById('po-flip-scene');
    const icon = document.getElementById('po-flip-icon');
    const lbl = document.getElementById('po-flip-label');
    if (card) card.classList.toggle('is-flipped', poBannerSide === 'BACK');
    if (lbl) lbl.textContent = poBannerSide === 'BACK' ? 'FRONT' : 'BACK';
    triggerSheen(scene);
    spinIcon(icon);
    if (manual) playSfx('flip');
  }

  // ---------- PO Design Zoom Lightbox ----------
  function syncPOLightboxControls() {
    const fBtn = document.getElementById('po-lb-btn-front');
    const bBtn = document.getElementById('po-lb-btn-back');
    const zBtn = document.getElementById('po-lb-zoom-btn');
    const card = document.getElementById('po-lb-card');
    const scene = document.getElementById('po-lb-scene');
    const activeCls = 'px-3.5 py-1 rounded-full font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] transition-colors bg-white text-obsidian';
    const idleCls = 'px-3.5 py-1 rounded-full font-mono text-[9.5px] font-bold uppercase tracking-[0.14em] transition-colors text-zinc-400 hover:text-white';
    if (fBtn) fBtn.className = poLightboxSide === 'FRONT' ? activeCls : idleCls;
    if (bBtn) bBtn.className = poLightboxSide === 'BACK' ? activeCls : idleCls;
    if (card) card.classList.toggle('is-flipped', poLightboxSide === 'BACK');
    if (zBtn) zBtn.textContent = poLightboxZoomed ? 'RESET ZOOM' : 'PERBESAR 2×';
    if (scene) {
      scene.classList.toggle('cursor-zoom-out', poLightboxZoomed);
      scene.classList.toggle('cursor-zoom-in', !poLightboxZoomed);
    }
  }

  function applyPOLightboxZoom(originX = '50%', originY = '50%') {
    const activeFace = document.getElementById(poLightboxSide === 'BACK' ? 'po-lb-back' : 'po-lb-front');
    const img = activeFace?.querySelector('img');
    document.querySelectorAll('#po-lightbox-modal .flip-face img').forEach((el) => {
      if (el !== img) {
        el.style.transform = '';
        el.style.transformOrigin = '50% 50%';
      }
    });
    if (!img) return;
    if (poLightboxZoomed) {
      img.style.transition = 'transform 0.14s ease-out';
      img.style.transformOrigin = `${originX} ${originY}`;
      img.style.transform = 'scale(2.15)';
    } else {
      img.style.transition = 'transform 0.35s cubic-bezier(0.22, 1, 0.36, 1)';
      img.style.transformOrigin = '50% 50%';
      img.style.transform = '';
    }
  }

  function openPOLightbox(campaignId) {
    const po = activePOCampaigns.find((x) => x.id === Number(campaignId));
    if (!po) return;
    poLightboxCampaignId = po.id;
    poLightboxSide = poBannerSide || 'FRONT';
    poLightboxZoomed = false;

    const isFrontPng = /\.png(\?|$)/i.test(po.image || '');
    const isBackPng = /\.png(\?|$)/i.test(po.imageBack || '');
    const hasBack = Boolean(po.imageBack);

    const meta = document.getElementById('po-lb-meta');
    const title = document.getElementById('po-lb-title');
    if (meta) meta.textContent = `OPEN PO // ${po.sku}`;
    if (title) title.textContent = po.title;

    const fFace = document.getElementById('po-lb-front');
    const bFace = document.getElementById('po-lb-back');
    if (fFace) {
      fFace.setAttribute('data-cutout', isFrontPng ? 'true' : 'false');
      fFace.innerHTML = `<img src="${escapeHtml(po.image)}" alt="${escapeHtml(po.title)} — Front" class="w-full h-full object-contain pointer-events-none" /><div class="flip-sheen"></div>`;
    }
    if (bFace) {
      bFace.setAttribute('data-cutout', hasBack && isBackPng ? 'true' : 'false');
      bFace.innerHTML = hasBack
        ? `<img src="${escapeHtml(po.imageBack)}" alt="${escapeHtml(po.title)} — Back" class="w-full h-full object-contain pointer-events-none" /><div class="flip-sheen"></div>`
        : buildSpecFaceHTML(
            {
              image: po.image,
              sku: po.sku,
              gsm: 'LIMITED PRE-ORDER',
              colorway: po.title,
              fit: 'Archive Release'
            },
            'BACK',
            false
          );
    }

    syncPOLightboxControls();
    applyPOLightboxZoom();

    const m = document.getElementById('po-lightbox-modal');
    if (!m) return;
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    playSfx('click');
  }

  function closePOLightbox() {
    poLightboxZoomed = false;
    applyPOLightboxZoom();
    const m = document.getElementById('po-lightbox-modal');
    if (m) {
      m.classList.add('hidden');
      m.classList.remove('flex');
    }
    if (document.getElementById('splash-screen')?.style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  function setPOLightboxSide(side) {
    poLightboxSide = side === 'BACK' ? 'BACK' : 'FRONT';
    poLightboxZoomed = false;
    applyPOLightboxZoom();
    syncPOLightboxControls();
    triggerSheen(document.getElementById('po-lb-scene'));
    playSfx('flip');
  }

  function togglePOLightboxZoom() {
    poLightboxZoomed = !poLightboxZoomed;
    syncPOLightboxControls();
    applyPOLightboxZoom();
    playSfx('click');
  }

  function panPOLightboxZoom(e, sceneEl) {
    if (!poLightboxZoomed || !sceneEl) return;
    const rect = sceneEl.getBoundingClientRect();
    const px = Math.min(100, Math.max(0, ((e.clientX - rect.left) / rect.width) * 100));
    const py = Math.min(100, Math.max(0, ((e.clientY - rect.top) / rect.height) * 100));
    applyPOLightboxZoom(`${px.toFixed(1)}%`, `${py.toFixed(1)}%`);
  }

  function resetPOLightboxPan() {
    if (!poLightboxZoomed) return;
    applyPOLightboxZoom('50%', '50%');
  }

  function openPOModal(campaignId) {
    const po = activePOCampaigns.find((x) => x.id === Number(campaignId));
    if (!po) return;
    document.getElementById('po-modal-body').innerHTML = `
      <div>
        <p class="font-mono text-[9.5px] tracking-[0.22em] text-champagne uppercase">OPEN PRE-ORDER // ${escapeHtml(po.sku)}</p>
        <h3 class="font-serif text-3xl font-medium text-white mt-0.5">${escapeHtml(po.title)}</h3>
        <p class="font-mono text-xs text-zinc-400 mt-1">${formatRp(po.price)}${po.dpAmount > 0 ? ` • DP ${formatRp(po.dpAmount)}` : ''}</p>
        <p class="text-[11px] font-mono text-ice bg-ice/10 border border-ice/25 rounded-xl px-3.5 py-2 mt-3">${escapeHtml(po.paymentInfo)}</p>
      </div>

      <form onsubmit="submitPOOrder(event, ${po.id})" class="space-y-3">
        <div class="grid grid-cols-2 gap-2.5">
          <div>
            <label class="block font-mono text-[9px] text-zinc-400 uppercase mb-1">Ukuran</label>
            <select id="po-size" class="sort-select w-full rounded-xl px-3 py-2 text-xs font-mono text-white">
              ${po.sizes.map((sz) => `<option value="${escapeHtml(sz)}">${escapeHtml(sz)}</option>`).join('')}
            </select>
          </div>
          <div>
            <label class="block font-mono text-[9px] text-zinc-400 uppercase mb-1">Jumlah</label>
            <input id="po-qty" type="number" min="1" max="20" value="1" class="w-full bg-black/50 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white" />
          </div>
        </div>
        <input id="po-name" type="text" required placeholder="Nama Lengkap *" class="w-full bg-black/50 border border-white/15 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-champagne" />
        <input id="po-phone" type="tel" required placeholder="No. WhatsApp *" class="w-full bg-black/50 border border-white/15 rounded-xl px-4 py-2.5 text-xs text-white font-mono placeholder-zinc-500 focus:outline-none focus:border-champagne" />
        <input id="po-addr" type="text" required placeholder="Alamat Lengkap / Kota *" class="w-full bg-black/50 border border-white/15 rounded-xl px-4 py-2.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-champagne" />
        <div>
          <label class="block font-mono text-[9px] text-zinc-400 uppercase mb-1">Upload Bukti Transfer (Privat, hanya admin bisa lihat)</label>
          <input id="po-proof" type="file" accept="image/*" class="w-full text-[11px] font-mono text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:bg-white/15 file:text-white file:text-[10px] hover:file:bg-champagne hover:file:text-obsidian" />
        </div>
        <button id="po-submit-btn" type="submit" class="shimmer-btn w-full py-3 rounded-full bg-champagne text-obsidian font-mono text-[11px] font-bold uppercase tracking-[0.18em] hover:bg-white transition-colors">
          KIRIM PENDAFTARAN PO
        </button>
      </form>
    `;
    const m = document.getElementById('po-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.body.classList.add('overflow-hidden');
  }

  function closePOModal() {
    const m = document.getElementById('po-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  function validateProofFile(file) {
    if (!file) return 'Pilih file bukti transfer terlebih dahulu.';
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    const extOk = /\.(jpe?g|png|webp)$/i.test(file.name || '');
    if (!allowed.includes(file.type) && !extOk) {
      return 'Format bukti wajib JPG, PNG, atau WEBP.';
    }
    const maxBytes = 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      return 'Ukuran foto maksimal 5 MB.';
    }
    return null;
  }

  async function submitPOOrder(e, campaignId) {
    e.preventDefault();
    const po = activePOCampaigns.find((x) => x.id === Number(campaignId));
    if (!po || !SB || !DB) {
      showToast('SUPABASE BELUM TERHUBUNG');
      return;
    }

    const btn = document.getElementById('po-submit-btn');
    const size = document.getElementById('po-size').value;
    const qty = Math.max(1, parseInt(document.getElementById('po-qty').value, 10) || 1);
    const name = document.getElementById('po-name').value.trim();
    const phone = document.getElementById('po-phone').value.trim();
    const addr = document.getElementById('po-addr').value.trim();

    if (!po.active) {
      showToast('CAMPAIGN PO SEDANG TIDAK AKTIF');
      return;
    }
    if (po.endsAt && new Date(po.endsAt).getTime() <= Date.now()) {
      showToast('PERIODE OPEN PO SUDAH BERAKHIR');
      renderOpenPOBanner();
      return;
    }
    if (po.quota > 0 && po.booked + qty > po.quota) {
      showToast(`SISA SLOT PO HANYA ${Math.max(0, po.quota - po.booked)}`);
      return;
    }

    if (SB && DB) {
      // Cek blacklist server-side (nomor WA & perangkat) — aman bila SQL v10 belum dijalankan
      try {
        const { data: blk, error: blkErr } = await SB.rpc('check_actor_blocked', {
          p_phone: phone,
          p_device_id: DB.getDeviceId()
        });
        if (!blkErr && blk && blk.blocked) {
          showToast(`PENDAFTARAN DITOLAK: ${blk.reason || 'Akses diblokir admin'}`);
          return;
        }
      } catch {
        // ignore if v10 SQL not yet installed
      }
    }

    btn.disabled = true;
    btn.textContent = 'MEMPROSES...';

    let code = generateInvoiceCode().replace('SNGK-', 'PO-');
    let total = po.price * qty;
    let proofPath = '';

    const proofFile = document.getElementById('po-proof').files?.[0];
    if (proofFile) {
      const fileErr = validateProofFile(proofFile);
      if (fileErr) {
        btn.disabled = false;
        btn.textContent = 'KIRIM PENDAFTARAN PO';
        showToast(fileErr);
        return;
      }
      try {
        const ext = (proofFile.name.split('.').pop() || 'jpg').toLowerCase();
        proofPath = `${code.toLowerCase()}-${Date.now()}.${ext}`;
        const { error: upErr } = await SB.storage.from(DB.proofBucket).upload(proofPath, proofFile, {
          contentType: proofFile.type || 'image/jpeg',
          upsert: false
        });
        if (upErr) throw upErr;
      } catch (err) {
        btn.disabled = false;
        btn.textContent = 'KIRIM PENDAFTARAN PO';
        DB.logActivity({
          category: 'UPLOAD',
          action: 'PROOF_UPLOAD_FAIL',
          severity: 'WARN',
          actor_name: name || 'Pembeli PO',
          target_ref: po.sku,
          summary: `Gagal upload bukti Open PO (${po.sku}): ${err?.message || 'Error'}`
        });
        showToast(`UPLOAD BUKTI GAGAL: ${err?.message || 'Coba ulangi'}`);
        return;
      }
    }

    // Gunakan RPC atomic agar kuota, masa berlaku, dan harga PO divalidasi di PostgreSQL
    let error = null;
    const { data: poRes, error: poRpcErr } = await SB.rpc('create_po_order_atomic', {
      p_payload: {
        campaign_id: po.id,
        size,
        qty,
        customer_name: name,
        customer_phone: phone,
        customer_address: addr,
        payment_proof_path: proofPath
      }
    });

    if (!poRpcErr && poRes) {
      if (poRes.ok === false) {
        error = { message: poRes.error || 'Pendaftaran PO ditolak server' };
      } else {
        code = poRes.code || code;
        total = Number(poRes.total ?? total);
        if (poRes.booked !== undefined) po.booked = Number(poRes.booked);
      }
    } else if (poRpcErr && poRpcErr.code === 'PGRST202') {
      // Fallback jika schema-hardening-v7.sql belum dijalankan
      const { error: insErr } = await SB.from('po_orders').insert({
        campaign_id: po.id,
        code,
        product_title: po.title,
        size,
        qty,
        total,
        customer_name: name,
        customer_phone: phone,
        customer_address: addr,
        payment_proof_path: proofPath,
        status: 'WAITING VERIFY'
      });
      if (insErr) error = insErr;
      else po.booked += qty;
    } else if (poRpcErr) {
      error = poRpcErr;
    }

    btn.disabled = false;
    btn.textContent = 'KIRIM PENDAFTARAN PO';

    if (error) {
      showToast(`GAGAL PO: ${error.message}`);
      return;
    }

    DB.notifyOrderEdge({
      kind: 'po',
      code,
      name,
      phone,
      address: addr,
      total,
      items: [{ sku: po.sku, name: po.title, size, qty }]
    });

    // Save PO order into local My Orders so it appears in BAG -> PESANAN immediately
    recentOrders.unshift({
      code,
      type: 'PO',
      campaignId: po.id,
      sku: po.sku,
      title: po.title,
      total,
      date: new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
      name,
      phone,
      address: addr,
      status: 'WAITING VERIFY',
      courier: '',
      trackingNo: '',
      items: [{ sku: po.sku, name: po.title, size, qty, price: po.price }]
    });
    recentOrders = recentOrders.slice(0, 50);
    saveJSON(STORAGE_ORDERS, recentOrders);
    updateCartUI();
    renderOpenPOBanner();

    const admin = getWaAdmin(1);
    const msg = `Halo Admin ${CONFIG.handle || 'sngk.official'},\nSaya sudah daftar *OPEN PO*\nKode: *#${code}*\nProduk: ${po.title} (Size ${size}) x${qty}\nTotal: *${formatRp(total)}*\nNama: ${name}\nWA: ${phone}\nAlamat: ${addr}\nBukti Transfer: ${proofPath ? 'Sudah terupload' : 'Menyusul'}`;
    window.open(`https://wa.me/${admin.number}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    closePOModal();
    triggerBagAlert(`PO #${code} MASUK — CEK DI BAG`, true);
  }

  // ---------- Waitlist / Restock Notify ----------
  async function submitWaitlistForm(e, source, sku = '', name = '') {
    e.preventDefault();
    const inputId = source === 'upcoming' ? 'waitlist-upcoming-contact' : 'waitlist-modal-contact';
    const inp = document.getElementById(inputId);
    const contact = (inp?.value || '').trim();
    if (!contact) return;

    const dept = source === 'upcoming' ? currentDept : '';
    const size = source === 'product' ? modalSize : 'ALL';

    if (SB && DB) {
      const { error } = await SB.from('restock_requests').insert({
        product_sku: sku,
        product_name: name || `${dept} Drop`,
        department: dept,
        requested_size: size,
        contact,
        status: 'WAITING'
      });
      if (error) {
        showToast(`WAITLIST ERROR: ${error.message}`);
        return;
      }
      DB.notifyOrderEdge({
        kind: 'waitlist',
        name: contact,
        notes: `${name || dept} (${size})`
      });
    }

    if (inp) inp.value = '';
    playSfx('add');
    showToast('MASUK DAFTAR WAITLIST ✓');
  }

  async function syncFromSupabase() {
    if (!SB || !DB) return;
    try {
      const [prodRes, setRes, poRes] = await Promise.all([
        SB.from('products').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        SB.from('store_settings').select('*').eq('id', 1).maybeSingle(),
        SB.from('po_campaigns').select('*').eq('active', true).order('created_at', { ascending: false }),
        fetchReservedStock()
      ]);

      let changed = false;

      if (!setRes.error && setRes.data) {
        CONFIG = { ...DEFAULT_CONFIG, ...DB.mapSettingsFromDB(setRes.data) };
        saveJSON(STORAGE_CONFIG, CONFIG);
        hydrateLinks();
        updateCartUI();
        changed = true;
      }

      if (!prodRes.error && Array.isArray(prodRes.data) && prodRes.data.length > 0) {
        PRODUCTS = prodRes.data.map(DB.mapProductFromDB).filter(Boolean);
        saveJSON(STORAGE_PRODUCTS, PRODUCTS);
        heroList = PRODUCTS.filter((p) => p.featured);
        if (heroList.length === 0) heroList = PRODUCTS.slice(0, 3);
        heroIndex = Math.min(heroIndex, Math.max(0, heroList.length - 1));
        changed = true;
      }

      if (!poRes.error && Array.isArray(poRes.data)) {
        activePOCampaigns = poRes.data.map(DB.mapPOFromDB).filter(Boolean);
        renderOpenPOBanner();
      }

      if (changed) {
        reconcileCartWithProducts();
        renderHero();
        renderDeptPills();
        renderSubPills();
        renderProducts();
        renderLookbook();
        handleShareQueryParam();
      }
      // Silently check if any of this buyer's saved CO / PO statuses changed (e.g. to LUNAS / SHIPPED)
      syncMyOrdersLive(false);
    } catch (err) {
      console.warn('Supabase sync offline, menggunakan data lokal:', err);
    }
  }

  function handleShareQueryParam() {
    if (window._sngkShareHandled) return;
    const params = new URLSearchParams(window.location.search);
    const skuParam = (params.get('sku') || '').trim().toUpperCase();
    if (!skuParam) return;
    const match = PRODUCTS.find((p) => (p.sku || '').toUpperCase() === skuParam);
    if (!match) return;
    window._sngkShareHandled = true;
    enterArchive();
    setTimeout(() => openProductModal(match.id), 680);
  }

  async function runTrackOrder() {
    const code = document.getElementById('track-input').value.trim().toUpperCase();
    const res = document.getElementById('track-result');
    res.classList.remove('hidden');

    if (!code) {
      res.innerHTML = `<p class="text-xs text-zinc-400 font-mono">Masukkan nomor invoice terlebih dahulu.</p>`;
      return;
    }

    const renderTrackCard = (orderData) => {
      const isPO = orderData.orderType === 'PO' || orderData.type === 'PO' || String(orderData.code || '').toUpperCase().startsWith('PO-');
      const regularMap = {
        'WAITING PAYMENT': { pct: '16%', step: 0, cls: 'bg-zinc-500/20 text-zinc-200', bar: 'bg-zinc-400' },
        'PENDING WA': { pct: '22%', step: 1, cls: 'bg-ice/15 text-ice', bar: 'bg-ice' },
        'WAITING VERIFY': { pct: '30%', step: 1, cls: 'bg-amber-400/15 text-amber-200', bar: 'bg-amber-300' },
        'REJECTED': { pct: '16%', step: 0, cls: 'bg-red-500/20 text-red-300', bar: 'bg-red-400' },
        'EXPIRED': { pct: '0%', step: 0, cls: 'bg-zinc-700/40 text-zinc-400', bar: 'bg-zinc-500' },
        'CONFIRMED': { pct: '42%', step: 1, cls: 'bg-ice/20 text-ice', bar: 'bg-ice' },
        'QC': { pct: '62%', step: 2, cls: 'bg-champagne/15 text-champagne', bar: 'bg-champagne' },
        'SHIPPED': { pct: '82%', step: 3, cls: 'bg-champagne/20 text-champagne', bar: 'bg-champagne' },
        'DELIVERED': { pct: '100%', step: 4, cls: 'bg-emerald-400/15 text-emerald-300', bar: 'bg-emerald-400' }
      };
      const poMap = {
        'WAITING VERIFY': { pct: '18%', step: 1, cls: 'bg-amber-400/15 text-amber-200', bar: 'bg-amber-300' },
        'REJECTED': { pct: '12%', step: 0, cls: 'bg-red-500/20 text-red-300', bar: 'bg-red-400' },
        'PAID DP': { pct: '38%', step: 2, cls: 'bg-ice/15 text-ice', bar: 'bg-ice' },
        'LUNAS': { pct: '56%', step: 2, cls: 'bg-emerald-400/15 text-emerald-300', bar: 'bg-emerald-400' },
        'PRODUCTION': { pct: '74%', step: 3, cls: 'bg-champagne/15 text-champagne', bar: 'bg-champagne' },
        'SHIPPED': { pct: '90%', step: 4, cls: 'bg-champagne/25 text-champagne', bar: 'bg-champagne' },
        'DONE': { pct: '100%', step: 4, cls: 'bg-emerald-400/20 text-emerald-300', bar: 'bg-emerald-400' }
      };
      const st = String(orderData.status || (isPO ? 'WAITING VERIFY' : 'PENDING WA')).toUpperCase();
      const meta = (isPO ? poMap[st] : regularMap[st]) || (isPO ? poMap['WAITING VERIFY'] : regularMap['PENDING WA']);
      const stepsHtml = isPO
        ? `<span class="${meta.step >= 1 ? 'text-white' : ''}">Daftar</span>
           <span class="${meta.step >= 2 ? 'text-emerald-300' : ''}">Lunas/DP</span>
           <span class="${meta.step >= 3 ? 'text-white' : ''}">Produksi</span>
           <span class="${meta.step >= 4 ? 'text-champagne' : ''}">Kirim</span>`
        : `<span class="${meta.step >= 1 ? 'text-white' : ''}">Confirmed</span>
           <span class="${meta.step >= 2 ? 'text-white' : ''}">QC</span>
           <span class="${meta.step >= 3 ? 'text-white' : ''}">Shipped</span>
           <span class="${meta.step >= 4 ? 'text-emerald-300' : ''}">Delivered</span>`;

      res.innerHTML = `
        <div class="flex justify-between items-center font-mono text-xs mb-1.5">
          <div class="flex items-center gap-2">
            <span class="text-white font-bold">#${escapeHtml(orderData.code)}</span>
            ${isPO ? `<span class="px-1.5 py-0.5 rounded bg-champagne/15 text-champagne text-[8.5px]">OPEN PO</span>` : ''}
          </div>
          <span class="px-2.5 py-0.5 rounded-full text-[10px] ${meta.cls}">${escapeHtml(st)}</span>
        </div>
        ${orderData.title && isPO ? `<p class="font-serif text-base text-zinc-200 mb-2.5">${escapeHtml(orderData.title)}</p>` : `<div class="mb-2"></div>`}
        <div class="w-full h-1.5 bg-white/10 rounded-full overflow-hidden mb-3">
          <div class="progress-fill h-full ${meta.bar} rounded-full" style="width:0%" id="track-bar"></div>
        </div>
        <div class="grid grid-cols-4 text-[9px] font-mono text-zinc-500 text-center mb-3">
          ${stepsHtml}
        </div>
        <p class="text-[11px] text-zinc-400 font-mono">
          Total: <span class="text-white">${formatRp(orderData.total)}</span> • ${escapeHtml(orderData.date || '-')}
          ${orderData.trackingNo ? `<br/>Resi: <span class="text-champagne">${escapeHtml(orderData.courier || 'Kurir')} — ${escapeHtml(orderData.trackingNo)}</span>` : ''}
          ${orderData.status === 'REJECTED' && orderData.rejectReason ? `<br/><span class="text-red-300">Alasan ditolak: ${escapeHtml(orderData.rejectReason)}</span>` : ''}
        </p>
      `;
      setTimeout(() => {
        const b = document.getElementById('track-bar');
        if (b) b.style.width = meta.pct;
      }, 60);
    };

    // 1. Live lookup via safe Supabase RPC (checks BOTH orders & po_orders!)
    if (SB) {
      res.innerHTML = `<p class="text-xs text-zinc-400 font-mono">Mencari invoice #${escapeHtml(code)}...</p>`;
      try {
        const { data, error } = await SB.rpc('track_order', { p_code: code });
        if (!error && Array.isArray(data) && data.length > 0) {
          const row = data[0];
          const dt = row.created_at ? new Date(row.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-';
          const resolved = {
            code: row.code,
            orderType: row.order_type || (String(row.code).startsWith('PO-') ? 'PO' : 'ORDER'),
            title: row.title || '',
            status: row.status,
            courier: row.courier,
            trackingNo: row.tracking_no,
            rejectReason: row.reject_reason || '',
            expiresAt: row.expires_at ? new Date(row.expires_at).getTime() : null,
            total: row.total,
            date: dt
          };
          // Keep local cache in sync if this order belongs to this device
          const localMatch = recentOrders.find((o) => o.code === row.code);
          if (localMatch) {
            localMatch.status = row.status;
            localMatch.courier = row.courier || '';
            localMatch.trackingNo = row.tracking_no || '';
            localMatch.rejectReason = row.reject_reason || '';
            if (row.expires_at) localMatch.expiresAt = new Date(row.expires_at).getTime();
            saveJSON(STORAGE_ORDERS, recentOrders);
            renderMyOrdersInBag();
          }
          renderTrackCard(resolved);
          return;
        }
      } catch (err) {
        console.warn('Track RPC fallback ke lokal:', err);
      }
    }

    // 2. Local fallback (recent orders on this device)
    const saved = recentOrders.find((o) => o.code === code);
    if (saved) {
      renderTrackCard(saved);
      return;
    }

    // 3. Built-in demo codes
    if (code === 'SNGK-01' || code === 'SNGK-2026') {
      renderTrackCard({
        code,
        status: code === 'SNGK-01' ? 'DELIVERED' : 'SHIPPED',
        total: code === 'SNGK-01' ? 195000 : 360000,
        date: 'Demo Archive',
        courier: code === 'SNGK-2026' ? 'J&T Express' : 'JNE',
        trackingNo: code === 'SNGK-2026' ? 'JP0012345678' : 'JNE99887766'
      });
    } else {
      res.innerHTML = `<p class="text-xs text-zinc-400 font-mono">Invoice <span class="text-white">${escapeHtml(code)}</span> tidak ditemukan. Coba SNGK-01 atau SNGK-2026.</p>`;
    }
  }

  // ---------- Info Modal ----------
  function openInfoModal() {
    const m = document.getElementById('info-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
    document.body.classList.add('overflow-hidden');
  }

  function closeInfoModal() {
    const m = document.getElementById('info-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  // ---------- Cart Drawer Logic (Per-Size Stock + Shipping Zone Estimator) ----------
  function addToCart(id, size, qty = 1) {
    const p = findProduct(id);
    if (!isDropOpen()) {
      showToast(`DROP ${CONFIG.dropStatus}`);
      return;
    }
    if (!p || getProductStatusState(p).soldOut) {
      showToast('PRODUK SOLD OUT');
      return;
    }
    const maxForSize = getSizeStock(p, size);
    if (maxForSize <= 0) {
      showToast(`${size} HABIS`);
      return;
    }
    const existing = cart.find((x) => x.id === p.id && x.size === size);
    if (existing) {
      if (existing.qty + qty > maxForSize) {
        existing.qty = maxForSize;
        showToast(`MAKS STOK ${size}: ${maxForSize}`);
      } else {
        existing.qty += qty;
        showToast(`${p.sku} (${size}) MASUK KERANJANG`);
      }
    } else {
      cart.push({
        id: p.id,
        sku: p.sku,
        name: p.name,
        price: p.price,
        image: p.image,
        size,
        qty: Math.min(maxForSize, qty)
      });
      showToast(`${p.sku} (${size}) MASUK KERANJANG`);
    }
    playSfx('add');
    saveJSON(STORAGE_CART, cart);
    updateCartUI();
    triggerBagAlert(`${p.sku} (${size}) MASUK KERANJANG`, false);
  }

  // ---------- Animated Bag Notification Badge & My Orders Tab ----------
  function syncBagNotifUI() {
    const badge = document.getElementById('bag-notif-badge');
    const tabDot = document.getElementById('orders-tab-dot');
    const hasUnread = bagUnreadCount > 0;
    if (badge) {
      badge.textContent = bagUnreadCount > 9 ? '9+' : String(bagUnreadCount);
      badge.classList.toggle('hidden', !hasUnread);
    }
    if (tabDot) {
      tabDot.classList.toggle('hidden', !hasUnread);
    }
    const cartTabCnt = document.getElementById('bag-tab-cart-cnt');
    const ordTabCnt = document.getElementById('bag-tab-orders-cnt');
    if (cartTabCnt) cartTabCnt.textContent = String(cart.reduce((s, i) => s + i.qty, 0));
    if (ordTabCnt) ordTabCnt.textContent = String(recentOrders.length);
  }

  function triggerBagAlert(msg, incrementUnread = true) {
    if (incrementUnread) {
      bagUnreadCount += 1;
      saveJSON(STORAGE_UNREAD, bagUnreadCount);
    }
    syncBagNotifUI();

    const btn = document.getElementById('header-bag-btn');
    if (btn) {
      btn.classList.remove('bag-btn-pop');
      void btn.offsetWidth;
      btn.classList.add('bag-btn-pop');
    }
    if (msg) showToast(msg);
  }

  function clearBagNotif() {
    bagUnreadCount = 0;
    saveJSON(STORAGE_UNREAD, 0);
    syncBagNotifUI();
  }

  function switchBagTab(tab) {
    activeBagTab = tab === 'orders' ? 'orders' : 'cart';
    document.getElementById('bag-tab-cart')?.classList.toggle('active', activeBagTab === 'cart');
    document.getElementById('bag-tab-orders')?.classList.toggle('active', activeBagTab === 'orders');
    document.getElementById('bag-panel-cart')?.classList.toggle('hidden', activeBagTab !== 'cart');
    document.getElementById('bag-panel-orders')?.classList.toggle('hidden', activeBagTab !== 'orders');

    if (activeBagTab === 'orders') {
      clearBagNotif();
      renderMyOrdersInBag();
      syncMyOrdersLive(false);
    }
  }

  function openMyOrdersDrawer() {
    openCart();
    switchBagTab('orders');
  }

  function renderMyOrdersInBag() {
    const list = document.getElementById('bag-orders-list');
    syncBagNotifUI();
    if (!list) return;
    if (recentOrders.length === 0) {
      list.innerHTML = `
        <div class="py-16 text-center">
          <p class="font-serif text-xl italic text-zinc-300">Belum ada pesanan</p>
          <p class="font-mono text-[10px] text-zinc-500 mt-1">Riwayat checkout &amp; Open PO kamu akan tampil di sini.</p>
        </div>
      `;
      return;
    }

    const badgeTone = (st) => {
      const s = String(st || '').toUpperCase();
      if (['LUNAS', 'DONE', 'DELIVERED', 'CONFIRMED'].includes(s)) return 'bg-emerald-400/15 border-emerald-400/35 text-emerald-300';
      if (['SHIPPED', 'PRODUCTION', 'QC'].includes(s)) return 'bg-champagne/15 border-champagne/35 text-champagne';
      if (['WAITING VERIFY', 'PAID DP'].includes(s)) return 'bg-amber-400/15 border-amber-400/35 text-amber-200';
      if (s === 'REJECTED') return 'bg-red-500/20 border-red-400/40 text-red-300';
      return 'bg-white/10 border-white/15 text-zinc-300';
    };

    list.innerHTML = recentOrders
      .map((o) => {
        const isPO = o.type === 'PO' || String(o.code || '').startsWith('PO-');
        const itemsText = Array.isArray(o.items) && o.items.length
          ? o.items.map((i) => `${i.name || i.sku} (${i.size}) x${i.qty}`).join(', ')
          : (o.title || '-');
        const canResumePay = !isPO && (o.status === 'WAITING PAYMENT' || o.status === 'REJECTED');
        return `
          <div class="rounded-2xl bg-black/45 border border-white/10 p-3.5 space-y-2.5">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                  <span class="text-white font-bold">#${escapeHtml(o.code)}</span>
                  ${isPO ? `<span class="px-1.5 py-0.5 rounded bg-champagne/15 text-champagne text-[8px]">PO</span>` : ''}
                  <span class="text-zinc-500">• ${escapeHtml(o.date || '-')}</span>
                </div>
                <p class="text-xs text-zinc-300 mt-1 line-clamp-2">${escapeHtml(itemsText)}</p>
              </div>
              <span class="shrink-0 px-2 py-0.5 rounded-full border font-mono text-[8.5px] uppercase ${badgeTone(o.status)}">${escapeHtml(o.status || 'PENDING WA')}</span>
            </div>

            ${o.status === 'REJECTED' && o.rejectReason ? `<p class="text-[10.5px] font-mono text-red-300 bg-red-500/10 border border-red-400/25 rounded-xl px-2.5 py-1.5">Ditolak: ${escapeHtml(o.rejectReason)}</p>` : ''}
            ${o.trackingNo ? `<p class="font-mono text-[10px] text-champagne">Resi: ${escapeHtml(o.courier || 'Kurir')} — ${escapeHtml(o.trackingNo)}</p>` : ''}

            <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.07]">
              <span class="font-mono text-xs text-white font-bold tabular-nums">${formatRp(o.total)}</span>
              <div class="flex items-center gap-1.5">
                ${canResumePay ? `<button type="button" onclick="resumeOrderPayment('${escapeHtml(o.code)}')" class="px-2.5 py-1 rounded-full ${o.status === 'REJECTED' ? 'bg-red-400 text-obsidian' : 'bg-champagne text-obsidian'} font-mono text-[9px] font-bold uppercase hover:bg-white">${o.status === 'REJECTED' ? 'UPLOAD ULANG' : 'BAYAR'}</button>` : ''}
                <button type="button" onclick="closeCart(); openTrackWithCode('${escapeHtml(o.code)}')" class="px-2.5 py-1 rounded-full border border-white/20 font-mono text-[9px] uppercase text-white hover:bg-white hover:text-obsidian">LACAK</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function resumeOrderPayment(code) {
    const o = recentOrders.find((x) => x.code === code);
    if (!o) return;
    closeCart();
    activePaymentOrder = o;
    paymentMethodTab = o.paymentMethod || 'TRANSFER';
    renderPaymentModal();
    const pm = document.getElementById('payment-modal');
    pm.classList.remove('hidden');
    pm.classList.add('flex');
    document.body.classList.add('overflow-hidden');
  }

  async function syncMyOrdersLive(manual = false) {
    if (!SB || recentOrders.length === 0) return;
    let statusChanged = null;
    try {
      const checks = recentOrders.slice(0, 30);
      await Promise.all(
        checks.map(async (local) => {
          const { data, error } = await SB.rpc('track_order', { p_code: local.code });
          if (error || !Array.isArray(data) || data.length === 0) return;
          const row = data[0];
          if (row.status && row.status !== local.status) {
            local.status = row.status;
            statusChanged = { code: row.code, status: row.status };
          }
          if (row.courier !== undefined) local.courier = row.courier || '';
          if (row.tracking_no !== undefined) local.trackingNo = row.tracking_no || '';
          if (row.reject_reason !== undefined) local.rejectReason = row.reject_reason || '';
          if (row.expires_at) local.expiresAt = new Date(row.expires_at).getTime();
        })
      );
      saveJSON(STORAGE_ORDERS, recentOrders);
      renderMyOrdersInBag();
      if (statusChanged) {
        triggerBagAlert(`#${statusChanged.code} → ${statusChanged.status}`, true);
      } else if (manual) {
        showToast('STATUS PESANAN TERBARU ✓');
      }
    } catch {
      if (manual) showToast('OFFLINE — COBA LAGI');
    }
  }

  function updateQty(idx, delta) {
    const item = cart[idx];
    if (!item) return;
    const p = findProduct(item.id);
    const maxStock = p ? Math.max(1, getSizeStock(p, item.size)) : 99;
    item.qty += delta;
    if (item.qty <= 0) {
      cart.splice(idx, 1);
    } else if (item.qty > maxStock) {
      item.qty = maxStock;
      showToast(`MAKS STOK (${item.size}): ${maxStock}`);
    }
    saveJSON(STORAGE_CART, cart);
    updateCartUI();
  }

  function removeItem(idx) {
    cart.splice(idx, 1);
    saveJSON(STORAGE_CART, cart);
    updateCartUI();
  }

  function updateCartUI() {
    const count = cart.reduce((s, i) => s + i.qty, 0);
    const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
    const threshold = CONFIG.freeShippingThreshold || 500000;
    const isFreeShip = subtotal >= threshold && subtotal > 0;
    const zone = getSelectedShippingZone();
    const shipCost = subtotal === 0 || isFreeShip ? 0 : (Number(zone?.cost) || 0);
    const grandTotal = subtotal + shipCost;
    const pct = Math.min(100, Math.round((subtotal / threshold) * 100));
    const remaining = Math.max(0, threshold - subtotal);

    document.getElementById('nav-cart-count').textContent = count;
    document.getElementById('cart-subtitle').textContent = `${count} item`;
    document.getElementById('cart-subtotal').textContent = formatRp(subtotal);
    syncBagNotifUI();
    const shipLbl = document.getElementById('cart-shipping-label');
    if (shipLbl) {
      shipLbl.textContent = subtotal === 0 ? '—' : isFreeShip ? 'GRATIS' : formatRp(shipCost);
    }
    const grandEl = document.getElementById('cart-grand-total');
    if (grandEl) grandEl.textContent = formatRp(grandTotal);

    const shipText = document.getElementById('shipping-progress-text');
    const shipBar = document.getElementById('shipping-progress-bar');
    if (shipText && shipBar) {
      shipBar.style.width = `${pct}%`;
      if (subtotal === 0) {
        shipText.textContent = `Gratis ongkir untuk belanja min. ${formatRp(threshold)}`;
      } else if (remaining > 0) {
        shipText.textContent = `Tambah ${formatRp(remaining)} lagi untuk GRATIS ONGKIR`;
      } else {
        shipText.innerHTML = `<span class="text-champagne">✓ GRATIS ONGKIR AKTIF</span>`;
      }
    }

    const box = document.getElementById('cart-items');
    if (cart.length === 0) {
      box.innerHTML = `
        <div class="h-full flex flex-col items-center justify-center text-center py-16">
          <p class="font-serif text-2xl italic text-zinc-300">Keranjang masih kosong</p>
          <p class="font-mono text-[10px] text-zinc-500 mt-1.5">Pilih artikel dari koleksi Issue 01.</p>
        </div>
      `;
      return;
    }

    box.innerHTML = cart
      .map(
        (item, idx) => `
          <div class="flex gap-3 p-3 rounded-2xl bg-black/40 border border-white/10">
            <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.name)}" class="w-16 h-20 rounded-xl object-cover shrink-0 border border-white/10" />
            <div class="flex-1 min-w-0 flex flex-col justify-between">
              <div>
                <div class="flex justify-between items-start gap-2">
                  <h4 class="font-serif text-base font-medium truncate text-white">${escapeHtml(item.name)}</h4>
                  <button type="button" onclick="removeItem(${idx})" class="font-mono text-[9px] text-zinc-500 hover:text-red-400 transition-colors shrink-0">HAPUS</button>
                </div>
                <p class="font-mono text-[10px] text-zinc-400">${escapeHtml(item.sku)} • Ukuran ${escapeHtml(item.size)}</p>
              </div>
              <div class="flex items-center justify-between mt-2">
                <span class="font-mono text-xs text-white tabular-nums">${formatRp(item.price * item.qty)}</span>
                <div class="flex items-center gap-2.5 bg-white/10 rounded-full px-2.5 py-0.5 text-xs font-mono">
                  <button type="button" onclick="updateQty(${idx}, -1)" aria-label="Kurangi" class="hover:text-champagne">−</button>
                  <span class="tabular-nums">${item.qty}</span>
                  <button type="button" onclick="updateQty(${idx}, 1)" aria-label="Tambah" class="hover:text-champagne">+</button>
                </div>
              </div>
            </div>
          </div>
        `
      )
      .join('');
  }

  function openCart() {
    document.getElementById('cart-drawer').classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    if (bagUnreadCount > 0 || (cart.length === 0 && recentOrders.length > 0)) {
      switchBagTab('orders');
    } else {
      switchBagTab('cart');
    }
  }

  function closeCart() {
    document.getElementById('cart-drawer').classList.add('hidden');
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  // ---------- On-Site Payment Flow (Opsi B: Bank / QRIS + Kode Unik + Bukti) ----------
  function formatTotalWithUnique(total, uniqueCode) {
    const formatted = Math.max(0, Math.round(Number(total) || 0)).toLocaleString('id-ID');
    if (!uniqueCode || formatted.length < 4) return `Rp ${formatted}`;
    const head = formatted.slice(0, -3);
    const tail = formatted.slice(-3);
    return `Rp ${head}<span class="text-champagne underline decoration-champagne/50 underline-offset-4">${tail}</span>`;
  }

  function copyTextQuick(text, label) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(String(text)).then(() => showToast(`${label} DISALIN`)).catch(() => showToast(String(text)));
    } else {
      showToast(String(text));
    }
  }

  async function validateCartStockAndCollectCustomer() {
    if (cart.length === 0) {
      showToast('KERANJANG KOSONG');
      return null;
    }
    if (!isDropOpen()) {
      showToast(`DROP SEDANG ${CONFIG.dropStatus}`);
      return null;
    }

    const name = document.getElementById('cust-name').value.trim();
    const phone = document.getElementById('cust-phone').value.trim();
    const addr = document.getElementById('cust-address').value.trim();
    const notes = document.getElementById('cust-notes').value.trim() || '-';

    if (!name || !addr) {
      showToast('LENGKAPI NAMA & ALAMAT');
      if (!name) document.getElementById('cust-name').focus();
      else document.getElementById('cust-address').focus();
      return null;
    }

    if (SB && DB) {
      // Cek blacklist server-side (nomor WA & perangkat) — aman bila SQL v10 belum dijalankan
      try {
        const { data: blk, error: blkErr } = await SB.rpc('check_actor_blocked', {
          p_phone: phone,
          p_device_id: DB.getDeviceId()
        });
        if (!blkErr && blk && blk.blocked) {
          showToast(`CHECKOUT DITOLAK: ${blk.reason || 'Akses diblokir admin'}`);
          return null;
        }
      } catch {
        // ignore if v10 SQL not yet installed
      }

      try {
        const [{ data: liveRows }] = await Promise.all([
          SB.from('products').select('sku, stock, size_stock, sizes'),
          fetchReservedStock()
        ]);
        if (Array.isArray(liveRows)) {
          // Agregasi jumlah di keranjang per (sku, size) agar baris duplikat tidak lolos validasi
          const qtyMap = {};
          for (const ci of cart) {
            const k = `${String(ci.sku).toUpperCase()}|${ci.size}`;
            qtyMap[k] = (qtyMap[k] || 0) + (Number(ci.qty) || 1);
          }
          for (const [k, needQty] of Object.entries(qtyMap)) {
            const [sku, sz] = k.split('|');
            const lr = liveRows.find((r) => String(r.sku).toUpperCase() === sku);
            if (!lr) {
              showToast(`PRODUK ${sku} SUDAH TIDAK TERSEDIA`);
              await syncFromSupabase();
              return null;
            }
            const liveMap = DB.normalizeSizeStock(lr.size_stock, lr.sizes, lr.stock);
            const livePhys = Object.prototype.hasOwnProperty.call(liveMap, sz) ? liveMap[sz] : lr.stock;
            const liveAvail = Math.max(0, livePhys - getReservedQty(sku, sz));
            if (needQty > liveAvail) {
              showToast(`STOK ${sku} (${sz}) TERSISA ${liveAvail}`);
              await syncFromSupabase();
              return null;
            }
          }
        }
      } catch {
        // continue gracefully offline
      }
    }

    return { name, phone, addr, notes };
  }

  function setCheckoutButtonsDisabled(disabled) {
    const payBtn = document.getElementById('btn-proceed-pay');
    const waBtn = document.getElementById('btn-checkout-wa');
    if (payBtn) payBtn.disabled = disabled;
    if (waBtn) waBtn.disabled = disabled;
  }

  async function proceedToPayment() {
    if (isCheckoutBusy) return;
    isCheckoutBusy = true;
    setCheckoutButtonsDisabled(true);
    try {
      const cust = await validateCartStockAndCollectCustomer();
      if (!cust) return;

      let subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
      const threshold = CONFIG.freeShippingThreshold || 500000;
      const isFreeShip = subtotal >= threshold;
      const zone = getSelectedShippingZone();
      let shipZoneLabel = zone?.label || '';
      let shipCost = isFreeShip ? 0 : (Number(zone?.cost) || 0);
      let uniqueCode = 0;
      let grandTotal = subtotal + shipCost;
      let invoice = generateInvoiceCode();
      const deadlineHours = Number(CONFIG.paymentDeadlineHours) || 24;
      let expiresAt = Date.now() + deadlineHours * 3600 * 1000;
      const dateStr = new Date().toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' });
      let orderItems = cart.map((i) => ({ sku: i.sku, name: i.name, size: i.size, qty: i.qty, price: i.price }));
      const admin = getWaAdmin(selectedWaSlot);
      const method = CONFIG.qrisImageUrl && !CONFIG.bankAccountNo ? 'QRIS' : 'TRANSFER';

      if (SB && DB) {
        // Atomic server-side checkout: row-level lock + soft-hold reservation + DB price & shipping check
        const { data: atomicRes, error: atomicErr } = await SB.rpc('create_order_atomic', {
          p_payload: {
            code: invoice,
            customer_name: cust.name,
            customer_phone: cust.phone,
            customer_address: cust.addr,
            notes: cust.notes === '-' ? '' : cust.notes,
            items: orderItems,
            shipping_zone_id: zone?.id || '',
            shipping_zone: shipZoneLabel,
            shipping_cost: shipCost,
            payment_method: method,
            initial_status: 'WAITING PAYMENT',
            wa_admin: admin.label
          }
        });

        if (!atomicErr && atomicRes) {
          if (atomicRes.ok === false) {
            showToast(atomicRes.error || 'Stok sedang tidak cukup / ditahan pembeli lain');
            await syncFromSupabase();
            return;
          }
          // Use authoritative values computed by PostgreSQL (anti price & shipping tampering!)
          invoice = atomicRes.code || invoice;
          if (Array.isArray(atomicRes.items) && atomicRes.items.length) orderItems = atomicRes.items;
          subtotal = Number(atomicRes.subtotal ?? subtotal);
          shipZoneLabel = atomicRes.shipping_zone || shipZoneLabel;
          shipCost = Number(atomicRes.shipping_cost ?? shipCost);
          uniqueCode = Number(atomicRes.unique_code ?? 0);
          grandTotal = Number(atomicRes.total ?? grandTotal);
          if (atomicRes.expires_at) expiresAt = new Date(atomicRes.expires_at).getTime();
        } else if (atomicErr && atomicErr.code === 'PGRST202') {
          // Fallback if schema-concurrency-v6/v7.sql hasn't been executed yet
          if (CONFIG.useUniqueCode !== false) {
            uniqueCode = Math.floor(Math.random() * 888) + 101;
            try {
              const { data: rpcCode, error: cErr } = await SB.rpc('get_unique_payment_code', { p_base_amount: subtotal + shipCost });
              if (!cErr && Number(rpcCode) >= 100) uniqueCode = Number(rpcCode);
            } catch {}
          }
          grandTotal = subtotal + shipCost + uniqueCode;
          const { error: insErr } = await SB.from('orders').insert({
            code: invoice,
            customer_name: cust.name,
            customer_phone: cust.phone,
            customer_address: cust.addr,
            notes: cust.notes === '-' ? '' : cust.notes,
            items: orderItems,
            total: grandTotal,
            shipping_zone: shipZoneLabel,
            shipping_cost: shipCost,
            payment_method: method,
            unique_code: uniqueCode,
            expires_at: new Date(expiresAt).toISOString(),
            wa_admin: admin.label,
            status: 'WAITING PAYMENT'
          });
          if (insErr) {
            showToast(`GAGAL BUAT INVOICE: ${insErr.message}`);
            return;
          }
        } else if (atomicErr) {
          showToast(`GAGAL BUAT INVOICE: ${atomicErr.message}`);
          return;
        }

        DB.notifyOrderEdge({
          kind: 'order',
          code: invoice,
          name: cust.name,
          phone: cust.phone,
          address: cust.addr,
          shippingZone: shipZoneLabel,
          shippingCost: shipCost,
          total: grandTotal,
          waAdmin: admin.label,
          items: orderItems
        });
      } else if (CONFIG.useUniqueCode !== false) {
        uniqueCode = Math.floor(Math.random() * 888) + 101;
        grandTotal = subtotal + shipCost + uniqueCode;
      }

      const orderObj = {
        code: invoice,
        subtotal,
        total: grandTotal,
        uniqueCode,
        date: dateStr,
        name: cust.name,
        phone: cust.phone,
        address: cust.addr,
        notes: cust.notes,
        status: 'WAITING PAYMENT',
        paymentMethod: method,
        courier: '',
        trackingNo: '',
        shippingZone: shipZoneLabel,
        shippingCost: shipCost,
        waAdmin: admin.label,
        waNumber: admin.number,
        expiresAt,
        items: orderItems
      };

      recentOrders.unshift(orderObj);
      recentOrders = recentOrders.slice(0, 50);
      saveJSON(STORAGE_ORDERS, recentOrders);

      // Clear cart after invoice is safely stored so user won't double-order
      cart = [];
      saveJSON(STORAGE_CART, cart);
      updateCartUI();
      closeCart();
      fetchReservedStock().then(() => renderProducts());

      activePaymentOrder = orderObj;
      paymentMethodTab = orderObj.paymentMethod;
      renderPaymentModal();

      const pm = document.getElementById('payment-modal');
      pm.classList.remove('hidden');
      pm.classList.add('flex');
      document.body.classList.add('overflow-hidden');
      playSfx('add');
      triggerBagAlert(`INVOICE #${invoice} DIBUAT`, true);
    } finally {
      isCheckoutBusy = false;
      setCheckoutButtonsDisabled(false);
    }
  }

  function switchPaymentMethodTab(method) {
    paymentMethodTab = method === 'QRIS' ? 'QRIS' : 'TRANSFER';
    renderPaymentModal();
  }

  function previewPaymentProof(e) {
    const file = e.target.files?.[0];
    const prev = document.getElementById('pay-proof-preview');
    if (!file || !prev) return;
    prev.src = URL.createObjectURL(file);
    prev.classList.remove('hidden');
  }

  function renderPaymentModal() {
    const body = document.getElementById('payment-modal-body');
    const o = activePaymentOrder;
    if (!body || !o) return;

    if (paymentTimerInterval) {
      clearInterval(paymentTimerInterval);
      paymentTimerInterval = null;
    }

    const bankName = CONFIG.bankName || 'BCA';
    const bankNo = CONFIG.bankAccountNo || '';
    const bankHolder = CONFIG.bankAccountHolder || 'SNGK. Official';
    const qrisUrl = CONFIG.qrisImageUrl || '';
    const payNote = CONFIG.paymentNote || 'Transfer sesuai nominal hingga 3 digit terakhir agar verifikasi mutasi cepat & akurat.';

    const waFallbackMsg = `Halo Admin ${CONFIG.handle || 'sngk.official'},\nKonfirmasi pesanan *#${o.code}*\nTotal: *${formatRp(o.total)}*\nNama: ${o.name}\nMetode: ${paymentMethodTab}`;
    const waHref = `https://wa.me/${o.waNumber || getWaAdmin(1).number}?text=${encodeURIComponent(waFallbackMsg)}`;

    body.innerHTML = `
      <div class="pr-8">
        <p class="font-mono text-[9.5px] tracking-[0.24em] text-champagne uppercase">INVOICE // #${escapeHtml(o.code)}</p>
        <h3 class="font-serif text-3xl font-medium text-white mt-0.5">${o.status === 'REJECTED' ? 'Upload Ulang Bukti' : 'Selesaikan Pembayaran'}</h3>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Batas waktu: <span id="pay-countdown" class="text-champagne font-bold tabular-nums">--:--:--</span></p>
        ${o.status === 'REJECTED' && o.rejectReason ? `<p class="mt-2 text-[10.5px] font-mono text-red-300 bg-red-500/10 border border-red-400/30 rounded-xl px-3 py-2">Bukti sebelumnya ditolak: <strong>${escapeHtml(o.rejectReason)}</strong></p>` : ''}
      </div>

      <!-- Exact Total + Unique Code -->
      <div class="rounded-2xl bg-black/50 border border-champagne/30 p-4 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <div>
            <span class="block font-mono text-[9px] tracking-[0.14em] text-zinc-400 uppercase">Total Transfer Presisi</span>
            <p class="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">${formatTotalWithUnique(o.total, o.uniqueCode)}</p>
          </div>
          <button type="button" onclick="copyTextQuick('${o.total}', 'NOMINAL')"
                  class="px-3 py-1.5 rounded-full bg-white text-obsidian font-mono text-[9.5px] font-bold uppercase tracking-wider hover:bg-champagne transition-colors shrink-0">
            SALIN
          </button>
        </div>
        ${o.uniqueCode ? `<p class="font-mono text-[9.5px] text-champagne/90 leading-relaxed">Termasuk kode unik <strong>+${o.uniqueCode}</strong> • ${escapeHtml(payNote)}</p>` : `<p class="font-mono text-[9.5px] text-zinc-400">${escapeHtml(payNote)}</p>`}
      </div>

      <!-- Payment Method Tabs -->
      <div class="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-black/45 border border-white/10">
        <button type="button" onclick="switchPaymentMethodTab('TRANSFER')"
                class="py-2 rounded-full font-mono text-[10px] font-bold uppercase tracking-[0.12em] transition-all ${paymentMethodTab === 'TRANSFER' ? 'bg-white text-obsidian' : 'text-zinc-400 hover:text-white'}">
          TRANSFER BANK
        </button>
        <button type="button" onclick="switchPaymentMethodTab('QRIS')"
                class="py-2 rounded-full font-mono text-[10px] font-bold uppercase tracking-[0.12em] transition-all ${paymentMethodTab === 'QRIS' ? 'bg-white text-obsidian' : 'text-zinc-400 hover:text-white'}">
          QRIS
        </button>
      </div>

      <!-- Method Details -->
      ${
        paymentMethodTab === 'TRANSFER'
          ? `<div class="rounded-2xl bg-white/[0.03] border border-white/10 p-4 space-y-2.5">
               <div class="flex items-center justify-between gap-2">
                 <span class="font-mono text-[10px] text-zinc-400 uppercase">Bank Tujuan</span>
                 <span class="font-mono text-xs font-bold text-white">${escapeHtml(bankName)}</span>
               </div>
               <div class="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                 <div>
                   <span class="block font-mono text-[9px] text-zinc-500 uppercase">Nomor Rekening</span>
                   <span class="font-mono text-lg font-bold text-white tracking-wider tabular-nums">${bankNo ? escapeHtml(bankNo) : 'Hubungi Admin WA'}</span>
                 </div>
                 ${bankNo ? `<button type="button" onclick="copyTextQuick('${escapeHtml(bankNo)}', 'NO. REKENING')" class="px-3 py-1.5 rounded-full border border-white/25 font-mono text-[9.5px] uppercase text-white hover:bg-white hover:text-obsidian transition-colors">SALIN</button>` : ''}
               </div>
               <p class="font-mono text-[10px] text-zinc-400">a/n <strong class="text-zinc-200">${escapeHtml(bankHolder)}</strong></p>
             </div>`
          : `<div class="rounded-2xl bg-white/[0.03] border border-white/10 p-4 text-center space-y-3">
               ${
                 qrisUrl
                   ? `<img src="${escapeHtml(qrisUrl)}" alt="QRIS SNGK Official" class="w-52 max-w-full mx-auto rounded-xl bg-white p-2 shadow-xl" />
                      <a href="${escapeHtml(qrisUrl)}" download="QRIS-SNGK.png" target="_blank" rel="noopener noreferrer"
                         class="inline-block px-4 py-1.5 rounded-full border border-white/25 font-mono text-[9.5px] uppercase text-white hover:bg-white hover:text-obsidian transition-colors">
                        DOWNLOAD QRIS ↓
                      </a>`
                   : `<p class="text-xs text-zinc-400 font-mono py-6">Gambar QRIS belum diupload admin. Silakan gunakan <strong>Transfer Bank</strong> atau hubungi Admin WA di bawah.</p>`
               }
             </div>`
      }

      <!-- Upload Private Payment Proof -->
      <form onsubmit="submitOrderProof(event)" class="rounded-2xl bg-black/40 border border-white/10 p-4 space-y-3">
        <div>
          <span class="block font-mono text-[9.5px] tracking-[0.14em] text-ice uppercase mb-1">Upload Bukti Transfer (Privat)</span>
          <input id="pay-proof-input" type="file" accept="image/*" required onchange="previewPaymentProof(event)"
                 class="w-full text-[11px] font-mono text-zinc-300 file:mr-3 file:py-1.5 file:px-3 file:rounded-full file:border-0 file:bg-white/15 file:text-white file:text-[10px] hover:file:bg-champagne hover:file:text-obsidian" />
          <img id="pay-proof-preview" src="" alt="" class="hidden mt-2.5 w-28 max-h-36 object-cover rounded-xl border border-white/15" />
        </div>
        <button id="pay-proof-btn" type="submit" class="shimmer-btn w-full py-3 rounded-full bg-white text-obsidian font-mono text-[11px] font-bold uppercase tracking-[0.18em] hover:bg-champagne transition-colors">
          KIRIM BUKTI PEMBAYARAN
        </button>
      </form>

      <div class="flex items-center justify-between gap-2 text-[10px] font-mono pt-1">
        <a href="${waHref}" target="_blank" rel="noopener noreferrer" class="text-zinc-400 hover:text-champagne underline">Butuh bantuan? Chat ${escapeHtml(o.waAdmin || 'Admin')} WA ↗</a>
        <button type="button" onclick="openTrackWithCode('${escapeHtml(o.code)}')" class="text-ice hover:text-white uppercase">Lacak nanti</button>
      </div>
    `;

    const tick = () => {
      const diff = Math.max(0, (o.expiresAt || Date.now()) - Date.now());
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const pad = (n) => String(n).padStart(2, '0');
      const el = document.getElementById('pay-countdown');
      if (el) el.textContent = `${pad(h)}:${pad(m)}:${pad(s)}`;
    };
    tick();
    paymentTimerInterval = setInterval(tick, 1000);
  }

  async function submitOrderProof(e) {
    e.preventDefault();
    const o = activePaymentOrder;
    const file = document.getElementById('pay-proof-input')?.files?.[0];
    const fileErr = validateProofFile(file);
    if (fileErr) {
      showToast(fileErr);
      return;
    }
    if (!o || !SB || !DB) {
      showToast('SUPABASE BELUM TERHUBUNG');
      return;
    }

    const btn = document.getElementById('pay-proof-btn');
    btn.disabled = true;
    btn.textContent = 'MENGUPLOAD BUKTI...';

    try {
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `ord-${o.code.toLowerCase()}-${Date.now()}.${ext}`;
      const { error: upErr } = await SB.storage.from(DB.proofBucket).upload(path, file, {
        contentType: file.type || 'image/jpeg',
        upsert: false
      });
      if (upErr) throw upErr;

      const { data: rpcRes, error: rpcErr } = await SB.rpc('attach_payment_proof', {
        p_code: o.code,
        p_proof_path: path,
        p_method: paymentMethodTab
      });
      if (rpcErr || (rpcRes && rpcRes.ok === false)) {
        throw new Error(rpcErr?.message || rpcRes?.error || 'Gagal menyimpan bukti');
      }

      // Update local recent order status
      const localRec = recentOrders.find((x) => x.code === o.code);
      if (localRec) {
        localRec.status = 'WAITING VERIFY';
        localRec.paymentMethod = paymentMethodTab;
        saveJSON(STORAGE_ORDERS, recentOrders);
      }

      DB.notifyOrderEdge({
        kind: 'order',
        code: o.code,
        name: o.name,
        phone: o.phone,
        total: o.total,
        notes: `BUKTI TRANSFER TERUPLOAD (${paymentMethodTab}) — WAJIB CEK MUTASI!`
      });

      if (paymentTimerInterval) {
        clearInterval(paymentTimerInterval);
        paymentTimerInterval = null;
      }

      document.getElementById('payment-modal-body').innerHTML = `
        <div class="py-6 text-center space-y-4">
          <div class="w-14 h-14 mx-auto rounded-full bg-emerald-400/15 border border-emerald-400/40 flex items-center justify-center text-emerald-300 text-2xl">✓</div>
          <div>
            <p class="font-mono text-[10px] tracking-[0.22em] text-champagne uppercase">INVOICE #${escapeHtml(o.code)}</p>
            <h3 class="font-serif text-3xl font-medium text-white mt-1">Bukti Terkirim!</h3>
            <p class="text-xs text-zinc-400 max-w-sm mx-auto mt-2 leading-relaxed">
              Pesanan kamu berstatus <strong class="text-amber-200">WAITING VERIFY</strong>. Admin akan memverifikasi mutasi masuk sebesar <strong class="text-white">${formatRp(o.total)}</strong> sebelum memproses &amp; memotong stok.
            </p>
          </div>
          <div class="flex flex-col sm:flex-row gap-2.5 pt-2 justify-center">
            <button type="button" onclick="openTrackWithCode('${escapeHtml(o.code)}')" class="px-6 py-2.5 rounded-full bg-white text-obsidian font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] hover:bg-champagne">
              LACAK PESANAN
            </button>
            <button type="button" onclick="closePaymentModal()" class="px-6 py-2.5 rounded-full border border-white/25 font-mono text-[10.5px] uppercase text-white hover:bg-white/10">
              SELESAI
            </button>
          </div>
        </div>
      `;
      playSfx('add');
      triggerBagAlert(`#${o.code} MENUNGGU VERIFIKASI`, true);
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'KIRIM BUKTI PEMBAYARAN';
      showToast(`GAGAL: ${err.message}`);
    }
  }

  function openTrackWithCode(code) {
    closePaymentModal();
    openTrackModal();
    setTimeout(() => fillTrackDemo(code), 80);
  }

  function closePaymentModal() {
    if (paymentTimerInterval) {
      clearInterval(paymentTimerInterval);
      paymentTimerInterval = null;
    }
    const pm = document.getElementById('payment-modal');
    if (pm) {
      pm.classList.add('hidden');
      pm.classList.remove('flex');
    }
    if (document.getElementById('splash-screen').style.display === 'none') {
      document.body.classList.remove('overflow-hidden');
    }
  }

  async function checkoutWhatsApp() {
    if (isCheckoutBusy) return;
    isCheckoutBusy = true;
    setCheckoutButtonsDisabled(true);
    try {
      const cust = await validateCartStockAndCollectCustomer();
      if (!cust) return;
      const { name, phone, addr, notes } = cust;

      let subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
      const threshold = CONFIG.freeShippingThreshold || 500000;
      const zone = getSelectedShippingZone();
      let shipZoneLabel = zone?.label || '';
      let shipCost = subtotal >= threshold ? 0 : (Number(zone?.cost) || 0);
      let grandTotal = subtotal + shipCost;
      let invoice = generateInvoiceCode();
      const deadlineHours = Number(CONFIG.paymentDeadlineHours) || 24;
      let expiresAt = Date.now() + deadlineHours * 3600 * 1000;
      const dateStr = new Date().toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });

      let orderItems = cart.map((i) => ({ sku: i.sku, name: i.name, size: i.size, qty: i.qty, price: i.price }));
      const admin = getWaAdmin(selectedWaSlot);

      if (SB && DB) {
        // Atomic server-side checkout juga untuk jalur WA (lock stok + cek harga & ongkir DB)
        const { data: atomicRes, error: atomicErr } = await SB.rpc('create_order_atomic', {
          p_payload: {
            code: invoice,
            customer_name: name,
            customer_phone: phone,
            customer_address: addr,
            notes: notes === '-' ? '' : notes,
            items: orderItems,
            shipping_zone_id: zone?.id || '',
            shipping_zone: shipZoneLabel,
            shipping_cost: shipCost,
            payment_method: 'WA',
            initial_status: 'PENDING WA',
            wa_admin: admin.label
          }
        });

        if (!atomicErr && atomicRes) {
          if (atomicRes.ok === false) {
            showToast(atomicRes.error || 'Stok sedang tidak cukup / ditahan pembeli lain');
            await syncFromSupabase();
            return;
          }
          invoice = atomicRes.code || invoice;
          if (Array.isArray(atomicRes.items) && atomicRes.items.length) orderItems = atomicRes.items;
          subtotal = Number(atomicRes.subtotal ?? subtotal);
          shipZoneLabel = atomicRes.shipping_zone || shipZoneLabel;
          shipCost = Number(atomicRes.shipping_cost ?? shipCost);
          grandTotal = Number(atomicRes.total ?? grandTotal);
          if (atomicRes.expires_at) expiresAt = new Date(atomicRes.expires_at).getTime();
        } else if (atomicErr && atomicErr.code === 'PGRST202') {
          const { error: insErr } = await SB.from('orders').insert({
            code: invoice,
            customer_name: name,
            customer_phone: phone,
            customer_address: addr,
            notes: notes === '-' ? '' : notes,
            items: orderItems,
            total: grandTotal,
            shipping_zone: shipZoneLabel,
            shipping_cost: shipCost,
            payment_method: 'WA',
            expires_at: new Date(expiresAt).toISOString(),
            wa_admin: admin.label,
            status: 'PENDING WA'
          });
          if (insErr) {
            showToast(`GAGAL BUAT ORDER: ${insErr.message}`);
            return;
          }
        } else if (atomicErr) {
          showToast(`GAGAL BUAT ORDER: ${atomicErr.message}`);
          return;
        }

        DB.notifyOrderEdge({
          kind: 'order',
          code: invoice,
          name,
          phone,
          address: addr,
          shippingZone: shipZoneLabel,
          shippingCost: shipCost,
          total: grandTotal,
          waAdmin: admin.label,
          items: orderItems
        });
      }

      const isFreeShip = shipCost <= 0 && subtotal >= threshold;

      recentOrders.unshift({
        code: invoice,
        subtotal,
        total: grandTotal,
        date: dateStr,
        name,
        phone,
        address: addr,
        notes,
        status: 'PENDING WA',
        paymentMethod: 'WA',
        courier: '',
        trackingNo: '',
        shippingZone: shipZoneLabel,
        shippingCost: shipCost,
        expiresAt,
        items: orderItems
      });
      recentOrders = recentOrders.slice(0, 50);
      saveJSON(STORAGE_ORDERS, recentOrders);

      const lines = [
        `Halo Admin ${CONFIG.handle || 'sngk.official'},`,
        `Saya ingin checkout *Issue 01*`,
        `Invoice: *#${invoice}*`,
        ``,
        ...orderItems.map(
          (i) => `• ${i.name} (${i.sku}, Size ${i.size}) x${i.qty} = ${formatRp(i.price * i.qty)}`
        ),
        ``,
        `Subtotal: ${formatRp(subtotal)}`,
        `Zona Ongkir: ${shipZoneLabel || '-'}`,
        `Est. Ongkir: ${isFreeShip ? '*GRATIS ONGKIR*' : formatRp(shipCost)}`,
        `*Est. Total: ${formatRp(grandTotal)}*`,
        ``,
        `Nama: ${name}`,
        phone ? `No. WA: ${phone}` : null,
        `Alamat: ${addr}`,
        `Catatan: ${notes}`
      ].filter((line) => line !== null);

      cart = [];
      saveJSON(STORAGE_CART, cart);
      updateCartUI();
      closeCart();
      fetchReservedStock().then(() => renderProducts());

      const waUrl = `https://wa.me/${admin.number}?text=${encodeURIComponent(lines.join('\n'))}`;
      window.open(waUrl, '_blank', 'noopener,noreferrer');
      playSfx('add');
      triggerBagAlert(`ORDER #${invoice} → ${admin.label.toUpperCase()}`, true);
    } finally {
      isCheckoutBusy = false;
      setCheckoutButtonsDisabled(false);
    }
  }

  // ---------- Toast ----------
  function showToast(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('opacity-0', '-translate-y-2', 'pointer-events-none');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('opacity-0', '-translate-y-2', 'pointer-events-none');
    }, 2200);
  }

  // ---------- Global Events ----------
  function bindEscapeKey() {
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      closeProductModal();
      closeTrackModal();
      closeInfoModal();
      closePOModal();
      closePOLightbox();
      closePaymentModal();
      closeCart();
    });
  }

  // ---------- Expose handlers for inline attributes ----------
  Object.assign(window, {
    enterArchive,
    backToSplash,
    toggleHeroFlip,
    cycleHeroPiece,
    setHeroIndex,
    openHeroProduct,
    switchMainView,
    toggleGlowMode,
    selectDepartment,
    selectSubCategory,
    toggleReadyOnly,
    setSortOrder,
    renderProducts,
    toggleCardFlip,
    onCardHoverEnter,
    onCardHoverLeave,
    resetFilters,
    handleTilt,
    resetTilt,
    openProductModal,
    closeProductModal,
    setModalSide,
    toggleModalFlip,
    selectWaAdmin,
    toggleSound,
    toggleTheme,
    shareProduct,
    onShippingZoneChange,
    submitWaitlistForm,
    openPOModal,
    closePOModal,
    submitPOOrder,
    togglePOBannerFlip,
    openPOLightbox,
    closePOLightbox,
    setPOLightboxSide,
    togglePOLightboxZoom,
    panPOLightboxZoom,
    resetPOLightboxPan,
    toggleModalZoom,
    panModalZoom,
    resetModalPan,
    pickModalSize,
    changeModalQty,
    calcSize,
    getModalSize: () => modalSize,
    getModalQty: () => modalQty,
    openTrackModal,
    closeTrackModal,
    fillTrackDemo,
    runTrackOrder,
    openInfoModal,
    closeInfoModal,
    addToCart,
    updateQty,
    removeItem,
    openCart,
    closeCart,
    switchBagTab,
    openMyOrdersDrawer,
    syncMyOrdersLive,
    resumeOrderPayment,
    proceedToPayment,
    closePaymentModal,
    switchPaymentMethodTab,
    previewPaymentProof,
    submitOrderProof,
    openTrackWithCode,
    copyTextQuick,
    checkoutWhatsApp,
    showToast
  });

  // ---------- Boot ----------
  window.addEventListener('DOMContentLoaded', () => {
    hydrateLinks();
    applyTheme();
    applyGlowMode();
    initCursor();
    updateClocks();
    setInterval(updateClocks, 1000);
    bindEscapeKey();
    renderHero();
    bindHeroHoverPause();
    startHeroAutoFlip();
    renderDeptPills();
    renderSubPills();
    renderProducts();
    renderLookbook();
    updateCartUI();
    renderMyOrdersInBag();
    handleShareQueryParam();
    syncFromSupabase();
  });
})();
