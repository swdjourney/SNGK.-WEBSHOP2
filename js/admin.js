/* ==========================================================================
   SNGK. — Admin Studio v2.5 (Connected to Supabase: SNGK WEBSHOP2)
   Auth + Postgres CRUD + Storage + HPP/Charts + Print Label + Open PO + Waitlist
   ========================================================================== */

(function () {
  'use strict';

  const DB = window.SNGK_DB || null;
  const SB = DB && DB.client ? DB.client : null;
  const BUCKET = (DB && DB.bucket) || 'product-images';
  const PROOF_BUCKET = (DB && DB.proofBucket) || 'payment-proofs';

  const DEFAULT_CONFIG = window.SNGK_STORE_CONFIG || {};
  const DEFAULT_PRODUCTS = Array.isArray(window.SNGK_PRODUCTS) ? window.SNGK_PRODUCTS : [];
  const TAXONOMY = Array.isArray(window.SNGK_TAXONOMY) ? window.SNGK_TAXONOMY : [];
  const AURA_PRESETS = Array.isArray(window.SNGK_AURA_PRESETS) ? window.SNGK_AURA_PRESETS : [];
  const ALL_SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'ALL SIZE', 'ONE SIZE'];
  const ORDER_STATUSES = ['WAITING PAYMENT', 'WAITING VERIFY', 'PENDING WA', 'CONFIRMED', 'QC', 'SHIPPED', 'DELIVERED', 'REJECTED', 'EXPIRED'];
  const PO_STATUSES = ['WAITING VERIFY', 'REJECTED', 'PAID DP', 'LUNAS', 'PRODUCTION', 'SHIPPED', 'DONE'];

  const BUILTIN_ASSETS = [
    'assets/ls-ram-skull.jpg',
    'assets/ls-ram-skull-back.jpg',
    'assets/ls-mark-your-era.jpg',
    'assets/ls-mark-your-era-back.jpg',
    'assets/ls-raven-skull.jpg',
    'assets/ls-raven-skull-back.jpg',
    'assets/ls-guitar-reaper.jpg',
    'assets/boxy-grid-monogram.jpg',
    'assets/boxy-slate-underline.jpg'
  ];

  let currentUser = null;
  let isOwnerSession = false;
  let approvalPollTimer = null;
  let pendingSession = null;
  let config = { ...DEFAULT_CONFIG };
  let products = [];
  let orders = [];
  let poCampaigns = [];
  let poOrders = [];
  let waitlist = [];
  let draftZones = [];
  let draftFaqs = [];
  let activeTab = 'overview';
  let catalogDept = 'ALL';
  let orderFilter = 'ALL';
  let revenueRange = 7;
  let toastTimer = null;

  // ---------- Helpers ----------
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

  function getLocalDateKey(input) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function toLocalDateTimeInputValue(input) {
    const d = input instanceof Date ? input : new Date(input);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getOrderProductRevenue(o) {
    if (!o) return 0;
    return Math.max(0, (Number(o.total) || 0) - (Number(o.shippingCost) || 0) - (Number(o.uniqueCode) || 0));
  }

  function computeStatus(stock, manualStatus) {
    if (manualStatus && manualStatus !== 'AUTO') return manualStatus;
    if (stock <= 0) return 'SOLD OUT';
    if (stock <= 4) return 'LOW';
    return 'READY';
  }

  function statusBadgeClass(status) {
    if (status === 'SOLD OUT') return 'status-soldout';
    if (status === 'LOW') return 'status-low';
    return 'status-ready';
  }

  function showToast(msg) {
    const t = document.getElementById('admin-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('opacity-0', '-translate-y-2', 'pointer-events-none');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('opacity-0', '-translate-y-2', 'pointer-events-none');
    }, 2500);
  }

  function setLoginError(msg) {
    const err = document.getElementById('pin-error');
    if (!err) return;
    err.classList.toggle('hidden', !msg);
    err.textContent = msg || '';
  }

  function setCloudStatus(text) {
    const el = document.getElementById('cloud-status-text');
    if (el) el.textContent = text;
  }

  // ---------- Supabase Auth + Owner Approval Gate (v10) ----------
  function stopApprovalPoll() {
    if (approvalPollTimer) {
      clearInterval(approvalPollTimer);
      approvalPollTimer = null;
    }
  }

  function showApprovalGate(info, email) {
    document.getElementById('pin-gate')?.classList.add('hidden');
    document.getElementById('admin-app')?.classList.add('hidden');
    const gate = document.getElementById('owner-approval-gate');
    if (gate) gate.classList.remove('hidden');

    const st = String(info?.status || 'PENDING').toUpperCase();
    const dot = document.getElementById('approval-status-dot');
    const badge = document.getElementById('approval-status-badge');
    const desc = document.getElementById('approval-status-desc');
    const reBtn = document.getElementById('approval-rerequest-btn');

    if (badge) {
      badge.textContent = st === 'REJECTED' ? 'AKSES DITOLAK' : st === 'REVOKED' ? 'AKSES DICABUT' : 'MENUNGGU KONFIRMASI';
    }
    if (dot) {
      dot.className = st === 'PENDING'
        ? 'w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse'
        : 'w-1.5 h-1.5 rounded-full bg-red-400';
    }
    if (desc) {
      desc.innerHTML = st === 'REJECTED'
        ? 'Permintaan akses dari perangkat ini <strong>ditolak</strong> oleh Super Admin.'
        : st === 'REVOKED'
          ? 'Akses perangkat ini telah <strong>dicabut</strong> oleh Super Admin. Silakan minta ulang izin bila masih bertugas.'
          : info?.reason === 'INACTIVE_7D'
            ? 'Sesi Anda <strong>otomatis keluar</strong> karena tidak aktif membuka Admin Studio selama 7 hari. Menunggu konfirmasi ulang <span class="text-champagne">Super Admin</span>.'
            : info?.reason === 'EXPIRED_30D'
              ? 'Masa akses <strong>30 hari (1 bulan)</strong> telah berakhir. Menunggu konfirmasi ulang <span class="text-champagne">Super Admin</span>.'
              : 'Akun Anda memerlukan konfirmasi <span class="text-champagne">Super Admin</span> sebelum dapat masuk Admin Studio.';
    }
    if (reBtn) reBtn.classList.toggle('hidden', st === 'PENDING');

    const emEl = document.getElementById('approval-email');
    const diEl = document.getElementById('approval-device-info');
    const idEl = document.getElementById('approval-device-id');
    if (emEl) emEl.textContent = info?.email || email || '-';
    if (diEl) diEl.textContent = info?.device_info || DB.getDeviceInfo();
    if (idEl) idEl.textContent = info?.device_id || DB.getDeviceId();

    stopApprovalPoll();
    approvalPollTimer = setInterval(() => {
      checkOwnerApprovalNow(true);
    }, 5000);
  }

  async function checkAdminNewDeviceAndAlert(email) {
    if (!SB || !DB) return;
    try {
      const { data, error } = await SB.rpc('check_admin_new_device', {
        p_device_id: DB.getDeviceId(),
        p_device_info: DB.getDeviceInfo()
      });
      if (!error && data && data.new_device) {
        DB.notifyOrderEdge({
          kind: 'order',
          code: 'NEW-DEVICE',
          name: email || 'Admin',
          notes: `🚨 PERANGKAT BARU ADMIN!\nAkun: ${email}\nPerangkat: ${DB.getDeviceInfo()} [${DB.getDeviceId()}]\nCek segera di /security.html`
        });
      }
    } catch {
      // ignore if v10 SQL not yet installed
    }
  }

  async function verifyAdminAndBoot(session, fromFreshLogin = false) {
    if (!SB || !session || !session.user) {
      showLoginGate();
      return;
    }
    const { data: adminRow, error } = await SB
      .from('admin_users')
      .select('user_id, email')
      .eq('user_id', session.user.id)
      .maybeSingle();

    if (error) {
      showLoginGate();
      setLoginError(`Gagal cek akses admin: ${error.message}.`);
      return;
    }
    if (!adminRow) {
      await SB.auth.signOut();
      showLoginGate();
      setLoginError(`Akun ${session.user.email} belum terdaftar di admin_users.`);
      return;
    }

    pendingSession = session;
    const email = String(session.user.email || '').toLowerCase();
    isOwnerSession = email === 'swd.journey@gmail.com';

    // Owner Approval Gate (khusus non-owner / Staf Admin)
    try {
      const { data: reqRes, error: reqErr } = await SB.rpc('request_admin_access', {
        p_device_id: DB.getDeviceId(),
        p_device_info: DB.getDeviceInfo(),
        p_re_request: false
      });

      if (!reqErr && reqRes && reqRes.ok) {
        isOwnerSession = Boolean(reqRes.is_owner);
        if (!isOwnerSession && reqRes.status !== 'APPROVED') {
          if (reqRes.new_request) {
            const reasonTxt = reqRes.reason === 'INACTIVE_7D'
              ? 'Alasan: Tidak aktif > 7 hari di Admin Studio (auto-logout)\n'
              : reqRes.reason === 'EXPIRED_30D'
                ? 'Alasan: Masa akses 30 hari berakhir (konfirmasi ulang wajib)\n'
                : '';
            DB.notifyOrderEdge({
              kind: 'order',
              code: 'ADMIN-APPROVAL',
              name: session.user.email || 'Staf Admin',
              notes: `🔐 PERMINTAAN LOGIN STAF ADMIN!\n${reasonTxt}Akun: ${session.user.email}\nPerangkat: ${DB.getDeviceInfo()} [${DB.getDeviceId()}]\nSetujui / Tolak di /security.html → Akses & Blacklist`
            });
          }
          // Jika otomatis keluar karena tidak aktif > 7 hari atau lewat 30 hari, putuskan juga sesi lama di browser
          if (reqRes.reason === 'INACTIVE_7D' || reqRes.reason === 'EXPIRED_30D') {
            showToast(reqRes.reason === 'INACTIVE_7D' ? 'OTOMATIS KELUAR: TIDAK AKTIF > 7 HARI' : 'MASA AKSES 30 HARI BERAKHIR');
          }
          showApprovalGate(reqRes, session.user.email);
          return;
        }
      }
      // Jika PGRST202 (v10 SQL belum dijalankan), tetap lolos sementara agar tidak mengunci toko
    } catch {
      // ignore if v10 SQL not yet installed
    }

    stopApprovalPoll();
    currentUser = session.user;
    document.getElementById('pin-gate')?.classList.add('hidden');
    document.getElementById('owner-approval-gate')?.classList.add('hidden');
    document.getElementById('admin-app')?.classList.remove('hidden');
    setCloudStatus(`Supabase Live (${currentUser.email}) — SNGK WEBSHOP2`);
    if (fromFreshLogin) {
      await checkAdminNewDeviceAndAlert(currentUser.email);
    }
    await refreshAllFromDB();
  }

  async function checkOwnerApprovalNow(silent = false) {
    if (!SB || !pendingSession) return;
    try {
      const { data: reqRes, error: reqErr } = await SB.rpc('request_admin_access', {
        p_device_id: DB.getDeviceId(),
        p_device_info: DB.getDeviceInfo(),
        p_re_request: false
      });
      if (reqErr || !reqRes || !reqRes.ok) return;
      if (reqRes.is_owner || reqRes.status === 'APPROVED') {
        stopApprovalPoll();
        showToast('IZIN SUPER ADMIN DISETUJUI ✓');
        await verifyAdminAndBoot(pendingSession, true);
      } else {
        showApprovalGate(reqRes, pendingSession.user?.email);
        if (!silent) showToast(`STATUS: ${reqRes.status}`);
      }
    } catch {
      if (!silent) showToast('GAGAL CEK STATUS');
    }
  }

  async function requestOwnerApprovalAgain() {
    if (!SB || !pendingSession) return;
    try {
      const { data: reqRes, error: reqErr } = await SB.rpc('request_admin_access', {
        p_device_id: DB.getDeviceId(),
        p_device_info: DB.getDeviceInfo(),
        p_re_request: true
      });
      if (reqErr || !reqRes || !reqRes.ok) return;
      if (reqRes.new_request) {
        DB.notifyOrderEdge({
          kind: 'order',
          code: 'ADMIN-APPROVAL',
          name: pendingSession.user?.email || 'Staf Admin',
          notes: `🔐 PERMINTAAN ULANG LOGIN STAF ADMIN!\nAkun: ${pendingSession.user?.email}\nPerangkat: ${DB.getDeviceInfo()} [${DB.getDeviceId()}]\nSetujui / Tolak di /security.html → Akses & Blacklist`
        });
        showToast('PERMINTAAN ULANG TERKIRIM KE SUPER ADMIN ✓');
      } else {
        showToast('Tunggu sebentar sebelum meminta ulang (maks 1x / 2 menit)');
      }
      showApprovalGate(reqRes, pendingSession.user?.email);
    } catch {
      showToast('GAGAL MENGIRIM PERMINTAAN');
    }
  }

  function showLoginGate() {
    stopApprovalPoll();
    currentUser = null;
    pendingSession = null;
    isOwnerSession = false;
    document.getElementById('admin-app')?.classList.add('hidden');
    document.getElementById('owner-approval-gate')?.classList.add('hidden');
    document.getElementById('pin-gate')?.classList.remove('hidden');
  }

  async function submitAdminLogin(e) {
    e.preventDefault();
    if (!SB) { setLoginError('Supabase SDK belum termuat.'); return; }
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-password').value;
    const btn = document.getElementById('login-submit-btn');
    setLoginError('');
    btn.disabled = true;
    btn.textContent = 'MEMERIKSA...';

    const { data, error } = await SB.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = 'MASUK STUDIO →';

    if (error) {
      setLoginError('Email atau password salah.');
      const res = await DB.logActivity({
        category: 'AUTH',
        action: 'LOGIN_FAIL',
        severity: 'WARN',
        actor_name: email,
        summary: `Gagal login Admin Studio (${email})`
      });
      if (res && res.high_risk) {
        DB.notifyOrderEdge({
          kind: 'order',
          code: 'SECURITY-ALERT',
          name: 'BRUTE FORCE ADMIN',
          notes: `⚠️ ${res.fail_count}x gagal login Admin Studio (${email}) dari ${DB.getDeviceInfo()} [${DB.getDeviceId()}]`
        });
      }
      return;
    }
    DB.logActivity({
      category: 'AUTH',
      action: 'LOGIN_OK',
      severity: 'WARN',
      summary: `Login Admin Studio (${email})`
    });
    await verifyAdminAndBoot(data.session, true);
  }

  async function lockAdmin() {
    if (SB) {
      await DB.logActivity({
        category: 'AUTH',
        action: 'LOGOUT',
        severity: 'INFO',
        summary: `Logout Admin Studio (${currentUser?.email || ''})`
      });
      await SB.auth.signOut();
    }
    showLoginGate();
    const pw = document.getElementById('auth-password');
    if (pw) pw.value = '';
    setLoginError('');
  }

  // ---------- Database Fetch (with silent auto-expire of overdue invoices) ----------
  async function refreshAllFromDB() {
    if (!SB || !DB) return;
    // Live check: jika Owner mencabut akses Staf Admin, langsung kunci kembali Admin Studio
    if (currentUser && !isOwnerSession) {
      try {
        const { data: reqRes, error: reqErr } = await SB.rpc('request_admin_access', {
          p_device_id: DB.getDeviceId(),
          p_device_info: DB.getDeviceInfo(),
          p_re_request: false
        });
        if (!reqErr && reqRes && reqRes.ok && !reqRes.is_owner && reqRes.status !== 'APPROVED') {
          showApprovalGate(reqRes, currentUser.email);
          showToast('AKSES ANDA TELAH DICABUT / BERAKHIR');
          return;
        }
      } catch {
        // ignore if v10 SQL not yet installed
      }
    }
    try {
      try {
        await SB.rpc('expire_stale_orders');
      } catch {
        // ignore if RPC hasn't been installed yet
      }
      const [prodRes, ordRes, setRes, poRes, poOrdRes, wlRes] = await Promise.all([
        SB.from('products').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        SB.from('orders').select('*').order('created_at', { ascending: false }),
        SB.from('store_settings').select('*').eq('id', 1).maybeSingle(),
        SB.from('po_campaigns').select('*').order('created_at', { ascending: false }),
        SB.from('po_orders').select('*').order('created_at', { ascending: false }),
        SB.from('restock_requests').select('*').order('created_at', { ascending: false })
      ]);

      if (!prodRes.error && Array.isArray(prodRes.data)) {
        products = prodRes.data.map(DB.mapProductFromDB).filter(Boolean);
      }
      if (!ordRes.error && Array.isArray(ordRes.data)) {
        orders = ordRes.data.map(DB.mapOrderFromDB).filter(Boolean);
      }
      if (!setRes.error && setRes.data) {
        config = { ...DEFAULT_CONFIG, ...DB.mapSettingsFromDB(setRes.data) };
      }
      if (!poRes.error && Array.isArray(poRes.data)) {
        poCampaigns = poRes.data.map(DB.mapPOFromDB).filter(Boolean);
      }
      if (!poOrdRes.error && Array.isArray(poOrdRes.data)) {
        poOrders = poOrdRes.data;
      }
      if (!wlRes.error && Array.isArray(wlRes.data)) {
        waitlist = wlRes.data;
      }

      renderAll();
      if (activeTab === 'settings') hydrateSettingsForm();
    } catch (err) {
      console.error(err);
      showToast('KONEKSI SUPABASE BERMASALAH');
    }
  }

  // ---------- Tabs ----------
  function switchTab(tab) {
    activeTab = tab;
    ['overview', 'catalog', 'orders', 'po', 'waitlist', 'settings'].forEach((t) => {
      document.getElementById(`tab-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    if (tab === 'settings') hydrateSettingsForm();
    if (tab === 'overview') renderOverview();
    if (tab === 'catalog') renderCatalog();
    if (tab === 'orders') renderOrders();
    if (tab === 'po') renderPO();
    if (tab === 'waitlist') renderWaitlist();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Overview + HPP Margin + Revenue Chart ----------
  function setRevenueRange(days) {
    revenueRange = days === 30 ? 30 : 7;
    document.getElementById('rev-range-7').className = revenueRange === 7
      ? 'px-3 py-1 rounded-full font-mono text-[9px] font-bold bg-white text-obsidian'
      : 'px-3 py-1 rounded-full font-mono text-[9px] font-bold text-zinc-400 hover:text-white';
    document.getElementById('rev-range-30').className = revenueRange === 30
      ? 'px-3 py-1 rounded-full font-mono text-[9px] font-bold bg-white text-obsidian'
      : 'px-3 py-1 rounded-full font-mono text-[9px] font-bold text-zinc-400 hover:text-white';
    renderRevenueChart();
  }

  function renderRevenueChart() {
    const wrap = document.getElementById('revenue-chart');
    if (!wrap) return;
    const confirmed = orders.filter((o) => !['PENDING WA', 'WAITING PAYMENT', 'WAITING VERIFY', 'REJECTED', 'EXPIRED'].includes(o.status));
    const days = [];
    const now = new Date();
    for (let i = revenueRange - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = getLocalDateKey(d);
      const label = revenueRange === 7
        ? d.toLocaleDateString('id-ID', { weekday: 'short' })
        : `${d.getDate()}`;
      days.push({ key, label, sum: 0 });
    }
    confirmed.forEach((o) => {
      if (!o.createdAt) return;
      const k = getLocalDateKey(o.createdAt);
      const slot = days.find((x) => x.key === k);
      if (slot) slot.sum += getOrderProductRevenue(o);
    });

    const totalRange = days.reduce((s, d) => s + d.sum, 0);
    const maxVal = Math.max(1, ...days.map((d) => d.sum));
    const lbl = document.getElementById('chart-summary-label');
    if (lbl) lbl.textContent = `${revenueRange} HARI TERAKHIR: ${formatRp(totalRange)}`;

    wrap.innerHTML = days
      .map((d) => {
        const pct = d.sum > 0 ? Math.max(8, Math.round((d.sum / maxVal) * 100)) : 4;
        const showLabel = revenueRange === 7 || d.label === '1' || Number(d.label) % 5 === 0;
        return `
          <div class="flex-1 flex flex-col items-center justify-end h-full group" title="${d.key}: ${formatRp(d.sum)}">
            <div class="w-full rounded-t-md transition-all duration-500 ${d.sum > 0 ? 'bg-gradient-to-t from-champagne/40 to-champagne group-hover:to-white' : 'bg-white/[0.06]'}" style="height:${pct}%"></div>
            <span class="font-mono text-[8px] text-zinc-500 mt-1.5 ${showLabel ? '' : 'opacity-0'}">${escapeHtml(d.label)}</span>
          </div>
        `;
      })
      .join('');
  }

  function renderOverview() {
    const totalProducts = products.length;
    const totalStock = products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
    const lowItems = products.filter((p) => Number(p.stock) <= 4);
    const confirmedOrders = orders.filter((o) => !['PENDING WA', 'WAITING PAYMENT', 'WAITING VERIFY', 'REJECTED', 'EXPIRED'].includes(o.status));
    const revenue = confirmedOrders.reduce((s, o) => s + getOrderProductRevenue(o), 0);

    // Estimate HPP / Net Profit from confirmed orders
    let totalHppSold = 0;
    const skuCount = {};
    confirmedOrders.forEach((o) => {
      (Array.isArray(o.items) ? o.items : []).forEach((it) => {
        const prod = products.find((p) => p.sku === it.sku);
        const qty = Number(it.qty) || 1;
        if (prod) totalHppSold += (Number(prod.hpp) || 0) * qty;
        skuCount[it.sku] = (skuCount[it.sku] || 0) + qty;
      });
    });
    const invCost = products.reduce((s, p) => s + (Number(p.hpp) || 0) * (Number(p.stock) || 0), 0);
    const invPotentialProfit = products.reduce((s, p) => s + Math.max(0, (Number(p.price) || 0) - (Number(p.hpp) || 0)) * (Number(p.stock) || 0), 0);
    const netProfit = Math.max(0, revenue - totalHppSold);

    document.getElementById('kpi-grid').innerHTML = `
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Total Produk / Stok</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${totalProducts} <span class="text-xl text-zinc-400">/ ${totalStock}</span></p>
        <p class="font-mono text-[10px] text-ice mt-1">${lowItems.length} perlu restock (≤4)</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Omzet Terkonfirmasi</p>
        <p class="font-mono text-lg sm:text-2xl font-bold text-white mt-2 tabular-nums">${formatRp(revenue)}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${confirmedOrders.length} dari ${orders.length} order</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Est. Laba Bersih</p>
        <p class="font-mono text-lg sm:text-2xl font-bold text-emerald-300 mt-2 tabular-nums">${formatRp(netProfit)}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Potensi stok: ${formatRp(invPotentialProfit)}</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Modal Stok / Waitlist</p>
        <p class="font-mono text-lg sm:text-xl font-bold text-champagne mt-2 tabular-nums">${formatRp(invCost)}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${waitlist.length} peminat waitlist • ${poOrders.length} PO</p>
      </div>
    `;

    renderRevenueChart();

    // Top Selling SKUs
    const topEl = document.getElementById('top-sku-list');
    const ranked = Object.entries(skuCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
    topEl.innerHTML = ranked.length
      ? ranked
          .map(([sku, qty], i) => {
            const pr = products.find((p) => p.sku === sku);
            return `
              <div class="flex items-center justify-between gap-2 p-2.5 rounded-2xl bg-black/35 border border-white/10 font-mono text-[10.5px]">
                <div class="flex items-center gap-2 min-w-0">
                  <span class="text-champagne font-bold">#${i + 1}</span>
                  <span class="text-white truncate">${escapeHtml(pr ? pr.name : sku)}</span>
                </div>
                <span class="text-ice shrink-0 tabular-nums">${qty} pcs</span>
              </div>
            `;
          })
          .join('')
      : `<p class="text-xs text-zinc-500 font-mono py-6 text-center">Belum ada penjualan terkonfirmasi.</p>`;

    // Category distribution
    const depts = TAXONOMY.filter((d) => d.id !== 'ALL');
    const maxCount = Math.max(1, ...depts.map((d) => products.filter((p) => (p.department || 'TOPS') === d.id).length));
    document.getElementById('category-bars').innerHTML = depts
      .map((d) => {
        const count = products.filter((p) => (p.department || 'TOPS') === d.id).length;
        const pct = Math.round((count / maxCount) * 100);
        return `
          <div>
            <div class="flex justify-between font-mono text-[10px] mb-1">
              <span class="${count > 0 ? 'text-white' : 'text-zinc-500'}">${escapeHtml(d.label)}</span>
              <span class="text-zinc-400 tabular-nums">${count} SKU${count === 0 ? ' (SOON)' : ''}</span>
            </div>
            <div class="w-full h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
              <div class="bar-fill h-full rounded-full ${count > 0 ? 'bg-champagne' : 'bg-zinc-700'}" style="width:${pct}%"></div>
            </div>
          </div>
        `;
      })
      .join('');

    // Low stock list
    const lowEl = document.getElementById('low-stock-list');
    lowEl.innerHTML = lowItems.length === 0
      ? `<p class="text-xs text-zinc-400 font-mono py-6 text-center">Semua stok produk aman (&gt; 4 pcs).</p>`
      : lowItems
          .map(
            (p) => `
              <div class="flex items-center gap-3 p-2.5 rounded-2xl bg-black/35 border border-white/10">
                <img src="${escapeHtml(p.imageFront || p.image)}" alt="" class="w-10 h-12 rounded-lg object-cover shrink-0 border border-white/10" />
                <div class="flex-1 min-w-0">
                  <p class="font-serif text-base font-medium truncate text-white">${escapeHtml(p.name)}</p>
                  <p class="font-mono text-[9.5px] text-zinc-400">${escapeHtml(p.sku)} • Total ${p.stock} pcs</p>
                </div>
                <button type="button" onclick="openProductForm(${p.id})" class="px-3 py-1 rounded-full border border-white/20 font-mono text-[9px] uppercase hover:bg-white hover:text-obsidian">ISI</button>
              </div>
            `
          )
          .join('');

    const ordEl = document.getElementById('overview-orders');
    ordEl.innerHTML = orders.length === 0
      ? `<p class="text-xs text-zinc-400 font-mono py-6 text-center">Belum ada pesanan masuk di Supabase.</p>`
      : orders
          .slice(0, 4)
          .map(
            (o) => `
              <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-black/35 border border-white/10 font-mono text-[11px]">
                <div class="flex items-center gap-3 min-w-0">
                  <span class="text-white font-bold">#${escapeHtml(o.code)}</span>
                  <span class="text-zinc-300 truncate">${escapeHtml(o.name || 'Customer')}</span>
                </div>
                <div class="flex items-center gap-3">
                  <span class="text-zinc-400 tabular-nums">${formatRp(o.total)}</span>
                  <span class="px-2.5 py-0.5 rounded-full bg-champagne/15 text-champagne text-[9px]">${escapeHtml(o.status || 'PENDING WA')}</span>
                </div>
              </div>
            `
          )
          .join('');
  }

  // ---------- Catalog Management ----------
  function renderAdminDeptFilters() {
    const wrap = document.getElementById('admin-dept-filters');
    if (!wrap) return;
    wrap.innerHTML = TAXONOMY.map((d) => {
      const count = d.id === 'ALL' ? products.length : products.filter((p) => (p.department || 'TOPS') === d.id).length;
      const active = catalogDept === d.id;
      return `
        <button type="button" onclick="setCatalogDept('${d.id}')"
                class="shrink-0 px-3.5 py-1.5 rounded-full font-mono text-[9.5px] tracking-[0.12em] uppercase border transition-all ${
                  active ? 'bg-white text-obsidian border-white font-bold' : 'border-white/15 text-zinc-300 hover:border-white'
                }">
          ${escapeHtml(d.label)} <span class="opacity-65">(${count})</span>
        </button>
      `;
    }).join('');
  }

  function setCatalogDept(id) { catalogDept = id; renderAdminDeptFilters(); renderCatalog(); }

  function renderCatalog() {
    renderAdminDeptFilters();
    const list = document.getElementById('admin-catalog-list');
    const q = (document.getElementById('admin-search')?.value || '').trim().toLowerCase();
    const filtered = products.filter((p) => {
      const matchDept = catalogDept === 'ALL' || (p.department || 'TOPS') === catalogDept;
      const matchQ = !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || (p.colorway || '').toLowerCase().includes(q);
      return matchDept && matchQ;
    });

    if (filtered.length === 0) {
      list.innerHTML = `<div class="glass-panel rounded-3xl p-12 text-center"><p class="font-serif text-2xl italic text-zinc-300">Belum ada produk di kategori ini.</p><button type="button" onclick="openProductForm()" class="mt-4 px-5 py-2 rounded-full bg-white text-obsidian font-mono text-[10px] font-bold uppercase">+ TAMBAH PRODUK</button></div>`;
      return;
    }

    list.innerHTML = filtered
      .map((p) => {
        const profit = Math.max(0, (Number(p.price) || 0) - (Number(p.hpp) || 0));
        const szSummary = Object.entries(p.sizeStock || {}).map(([k, v]) => `${k}:${v}`).join(' · ');
        return `
          <div class="glass-panel rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
            <div class="flex items-center gap-3.5 flex-1 min-w-0">
              <div class="relative shrink-0">
                <img src="${escapeHtml(p.imageFront || p.imageBack || p.image)}" alt="${escapeHtml(p.name)}"
                     class="w-16 h-20 rounded-2xl object-cover bg-black/40"
                     style="box-shadow: 0 0 0 1.5px ${escapeHtml(p.glow || '#E5DCC5')}80, 0 0 14px -2px ${escapeHtml(p.glow || '#E5DCC5')}55;" />
              </div>
              <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center gap-1.5 mb-1">
                  <span class="font-mono text-[10px] text-zinc-500">${escapeHtml(p.sku)}</span>
                  <span class="px-2 py-0.5 rounded-full border text-[8.5px] font-mono ${statusBadgeClass(p.status)}">${escapeHtml(p.status)}</span>
                  ${p.featured ? `<span class="px-2 py-0.5 rounded-full bg-champagne/15 text-champagne font-mono text-[8px]">HERO</span>` : ''}
                  ${p.isCutout ? `<span class="px-2 py-0.5 rounded-full bg-ice/15 text-ice font-mono text-[8px]">PNG</span>` : ''}
                </div>
                <h4 class="font-serif text-xl font-medium text-white leading-snug sm:truncate">${escapeHtml(p.name)}</h4>
                <p class="font-mono text-xs text-zinc-300 mt-0.5 tabular-nums">${formatRp(p.price)} <span class="text-emerald-300/90 text-[10px]">• Laba ${formatRp(profit)}</span></p>
                ${szSummary ? `<p class="font-mono text-[10px] sm:text-[9px] text-zinc-400 sm:text-zinc-500 mt-0.5 leading-relaxed sm:truncate">${escapeHtml(szSummary)}</p>` : ''}
              </div>
            </div>

            <div class="flex flex-wrap items-center justify-between sm:justify-end gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-white/10">
              <span class="font-mono text-xs px-3 py-1 rounded-full bg-black/40 border border-white/10 tabular-nums">Stok: <strong>${p.stock}</strong></span>
              <div class="flex items-center gap-1.5 sm:gap-2">
                <button type="button" onclick="toggleFeatured(${p.id})" title="Tampilkan / sembunyikan di Hero Spotlight" aria-label="Toggle Hero Spotlight"
                        class="inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 rounded-full border font-mono text-[9.5px] ${p.featured ? 'border-champagne/50 bg-champagne/15 text-champagne' : 'border-white/20 text-zinc-300 hover:text-white'}">
                  <svg class="w-3.5 h-3.5" fill="${p.featured ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6-5.4-2.9-5.4 2.9 1-6-4.4-4.3 6.1-.9L12 3Z"/></svg>
                  <span class="sm:hidden text-[9px] font-bold">HERO</span>
                </button>
                <button type="button" onclick="openProductForm(${p.id})" class="px-3.5 py-1.5 rounded-full border border-white/20 font-mono text-[10px] sm:text-[9.5px] uppercase text-white hover:bg-white hover:text-obsidian">EDIT</button>
                <button type="button" onclick="deleteProduct(${p.id})" class="px-3 py-1.5 rounded-full border border-red-400/25 font-mono text-[10px] sm:text-[9.5px] uppercase text-red-300 hover:bg-red-500/20">HAPUS</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function toggleFeatured(id) {
    const p = products.find((x) => x.id === id);
    if (!p || !SB) return;
    const next = !p.featured;
    const { error } = await SB.from('products').update({ featured: next }).eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    p.featured = next;
    renderCatalog();
    renderOverview();
    showToast(next ? `${p.sku} → HERO` : `${p.sku} DARI HERO`);
  }

  async function deleteProduct(id) {
    const p = products.find((x) => x.id === id);
    if (!p || !SB || !confirm(`Hapus ${p.name} (${p.sku})?`)) return;
    const { error } = await SB.from('products').delete().eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    products = products.filter((x) => x.id !== id);
    renderCatalog();
    renderOverview();
    showToast(`${p.sku} DIHAPUS`);
  }

  // ---------- Product Editor Modal (Size Stock + HPP + Aura Picker + Cutout) ----------
  function populateDeptSelect() {
    const sel = document.getElementById('pf-dept');
    if (sel) sel.innerHTML = TAXONOMY.filter((d) => d.id !== 'ALL').map((d) => `<option value="${d.id}">${escapeHtml(d.label)}</option>`).join('');
  }

  function populateSubCategorySelect(selectedSub) {
    const deptId = document.getElementById('pf-dept').value;
    const subSel = document.getElementById('pf-sub');
    const dept = TAXONOMY.find((d) => d.id === deptId);
    const subs = (dept?.subCategories || []).filter((s) => s.id !== 'ALL');
    subSel.innerHTML = subs.length ? subs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join('') : `<option value="OTHER">OTHER</option>`;
    if (selectedSub) subSel.value = selectedSub;
  }

  function populateAssetPickers() {
    document.querySelectorAll('#product-form-modal select[onchange*="setImageField"]').forEach((sel) => {
      sel.innerHTML = `<option value="">Pilih aset bawaan...</option>` + BUILTIN_ASSETS.map((a) => `<option value="${a}">${a.replace('assets/', '')}</option>`).join('');
    });
  }

  function renderSizeStockInputs(selectedSizes, sizeStockMap = {}) {
    const grid = document.getElementById('pf-size-stock-grid');
    if (!grid) return;
    grid.innerHTML = ALL_SIZES.map((sz) => {
      const val = selectedSizes.includes(sz) ? Math.max(0, Number(sizeStockMap[sz] ?? 0)) : 0;
      return `
        <div class="rounded-xl bg-black/45 border border-white/10 p-1.5 text-center">
          <span class="block font-mono text-[8.5px] text-zinc-400 mb-1">${sz}</span>
          <input type="number" min="0" data-sz-stock="${sz}" value="${val}" oninput="recalcTotalStockFromSizes()"
                 class="w-full bg-transparent text-center font-mono text-xs text-white focus:outline-none" />
        </div>
      `;
    }).join('');
    recalcTotalStockFromSizes();
  }

  function recalcTotalStockFromSizes() {
    let sum = 0;
    document.querySelectorAll('[data-sz-stock]').forEach((inp) => { sum += Math.max(0, parseInt(inp.value, 10) || 0); });
    const el = document.getElementById('pf-stock');
    if (el) el.value = sum;
  }

  function updateMarginPreview() {
    const price = Number(document.getElementById('pf-price')?.value) || 0;
    const hpp = Number(document.getElementById('pf-hpp')?.value) || 0;
    const el = document.getElementById('pf-margin-preview');
    if (!el) return;
    if (price <= 0) { el.textContent = ''; return; }
    const profit = price - hpp;
    const pct = Math.round((profit / price) * 100);
    el.textContent = `Margin: ${formatRp(profit)} / pcs (${pct}%)`;
    el.className = `font-mono text-[10px] -mt-1 ${profit >= 0 ? 'text-emerald-300' : 'text-red-400'}`;
  }

  function renderAuraPresets() {
    const wrap = document.getElementById('pf-aura-presets');
    if (!wrap) return;
    wrap.innerHTML = AURA_PRESETS.map(
      (pr) => `
        <button type="button" onclick="applyAuraPreset('${pr.glow}', '${pr.glowAlt}')"
                class="px-2.5 py-1 rounded-full border border-white/15 bg-black/40 font-mono text-[9px] text-zinc-200 hover:border-white flex items-center gap-1.5">
          <span class="w-2.5 h-2.5 rounded-full" style="background: linear-gradient(135deg, ${pr.glow}, ${pr.glowAlt});"></span>
          ${escapeHtml(pr.name)}
        </button>
      `
    ).join('');
  }

  function applyAuraPreset(g1, g2) {
    document.getElementById('pf-glow').value = g1;
    document.getElementById('pf-glow-alt').value = g2;
    updateAuraPreview();
  }

  function updateAuraPreview() {
    const g1 = document.getElementById('pf-glow')?.value || '#E5DCC5';
    const g2 = document.getElementById('pf-glow-alt')?.value || '#C4E4FF';
    const box = document.getElementById('pf-aura-preview');
    if (!box) return;
    box.style.borderColor = g1;
    box.style.boxShadow = `0 0 22px -2px ${g1}88, inset 0 0 18px -6px ${g2}55`;
    box.style.background = `linear-gradient(120deg, ${g1}18, ${g2}14)`;
  }

  function renderSizeCheckboxes(selected = ['S', 'M', 'L', 'XL']) {
    const wrap = document.getElementById('pf-sizes');
    wrap.innerHTML = ALL_SIZES.map(
      (sz) => `
        <label class="size-chip cursor-pointer">
          <input type="checkbox" value="${sz}" ${selected.includes(sz) ? 'checked' : ''} class="hidden" />
          <span class="inline-block px-3 py-1 rounded-full border border-white/20 font-mono text-[10px] text-zinc-300 transition-all">${sz}</span>
        </label>
      `
    ).join('');
  }

  function setImageField(side, val) { document.getElementById(`pf-img-${side}`).value = val; syncImagePreview(side); }

  function syncImagePreview(side) {
    const val = document.getElementById(`pf-img-${side}`).value.trim();
    const img = document.getElementById(`pf-prev-${side}`);
    if (img) img.src = val || 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="60" height="72"%3E%3Crect width="60" height="72" fill="%2318181b"/%3E%3C/svg%3E';
  }

  function compressImageToBlob(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          const maxW = 1200;
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          const isPng = file.type === 'image/png';
          canvas.toBlob(
            (blob) => (blob ? resolve({ blob, ext: isPng ? 'png' : 'jpg', type: isPng ? 'image/png' : 'image/jpeg' }) : reject(new Error('Compress failed'))),
            isPng ? 'image/png' : 'image/jpeg',
            0.86
          );
        };
        img.onerror = reject;
        img.src = ev.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function handleImageUpload(e, side) {
    const file = e.target.files?.[0];
    if (!file || !SB) return;
    showToast('MENGUPLOAD FOTO...');
    try {
      const { blob, ext, type } = await compressImageToBlob(file);
      const sku = (document.getElementById('pf-sku').value || 'item').toLowerCase().replace(/[^a-z0-9-_]/g, '');
      const path = `${sku}-${side}-${Date.now()}.${ext}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: true });
      if (error) throw error;
      const { data: pub } = SB.storage.from(BUCKET).getPublicUrl(path);
      if (pub?.publicUrl) {
        setImageField(side, pub.publicUrl);
        if (ext === 'png') document.getElementById('pf-cutout').checked = true;
        DB.logActivity({
          category: 'UPLOAD',
          action: 'UPLOAD_PRODUCT_IMG',
          severity: 'WARN',
          target_ref: sku.toUpperCase(),
          summary: `Admin upload foto ${side.toUpperCase()} produk (${sku.toUpperCase()})`,
          media_url: pub.publicUrl
        });
        showToast('UPLOAD SUKSES');
      }
    } catch (err) {
      showToast(`UPLOAD GAGAL: ${err.message}`);
    }
  }

  function openProductForm(id) {
    populateDeptSelect();
    populateAssetPickers();
    renderAuraPresets();
    const editing = id ? products.find((x) => x.id === id) : null;

    document.getElementById('pf-title').textContent = editing ? `Edit ${editing.sku}` : 'Tambah Produk';
    document.getElementById('pf-id').value = editing ? editing.id : '';
    document.getElementById('pf-name').value = editing ? editing.name : '';
    document.getElementById('pf-sku').value = editing ? editing.sku : `SGK-${String(products.length + 1).padStart(2, '0')}`;
    document.getElementById('pf-dept').value = editing ? (editing.department || 'TOPS') : 'TOPS';
    populateSubCategorySelect(editing ? editing.subCategory : undefined);
    document.getElementById('pf-chart').value = editing ? (editing.sizeChartType || 'tee') : 'tee';
    document.getElementById('pf-price').value = editing ? editing.price : 165000;
    document.getElementById('pf-hpp').value = editing ? (editing.hpp || 0) : 90000;
    document.getElementById('pf-status').value = editing ? (editing.status || 'AUTO') : 'AUTO';
    document.getElementById('pf-color').value = editing ? (editing.colorway || '') : '';
    document.getElementById('pf-gsm').value = editing ? (editing.gsm || '') : '240 GSM Combed Cotton';
    document.getElementById('pf-fit').value = editing ? (editing.fit || '') : '';
    document.getElementById('pf-default-side').value = editing ? (editing.defaultSide || 'FRONT') : 'FRONT';
    document.getElementById('pf-featured').checked = editing ? Boolean(editing.featured) : false;
    document.getElementById('pf-cutout').checked = editing ? Boolean(editing.isCutout) : false;
    document.getElementById('pf-glow').value = editing ? (editing.glow || '#E5DCC5') : '#E5DCC5';
    document.getElementById('pf-glow-alt').value = editing ? (editing.glowAlt || '#C4E4FF') : '#C4E4FF';
    document.getElementById('pf-desc').value = editing ? (editing.desc || '') : '';
    document.getElementById('pf-img-front').value = editing ? (editing.imageFront || '') : '';
    document.getElementById('pf-img-back').value = editing ? (editing.imageBack || '') : '';
    syncImagePreview('front');
    syncImagePreview('back');
    const selSizes = editing ? editing.sizes : ['S', 'M', 'L', 'XL', 'XXL'];
    renderSizeCheckboxes(selSizes);
    renderSizeStockInputs(selSizes, editing ? editing.sizeStock : { S: 2, M: 3, L: 3, XL: 2, XXL: 0 });
    updateMarginPreview();
    updateAuraPreview();

    const modal = document.getElementById('product-form-modal');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  function closeProductForm() {
    const modal = document.getElementById('product-form-modal');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
  }

  async function saveProductForm(e) {
    e.preventDefault();
    if (!SB || !DB) return;

    const idVal = document.getElementById('pf-id').value;
    const sizes = Array.from(document.querySelectorAll('#pf-sizes input:checked')).map((el) => el.value);
    const activeSizes = sizes.length ? sizes : ['ALL SIZE'];
    const sizeStock = {};
    activeSizes.forEach((sz) => {
      const inp = document.querySelector(`[data-sz-stock="${sz}"]`);
      sizeStock[sz] = Math.max(0, parseInt(inp?.value, 10) || 0);
    });
    const stock = Object.values(sizeStock).reduce((s, v) => s + v, 0);
    const statusMode = document.getElementById('pf-status').value;
    const front = document.getElementById('pf-img-front').value.trim();
    const back = document.getElementById('pf-img-back').value.trim();
    const primary = front || back || 'assets/ls-ram-skull.jpg';
    const sub = document.getElementById('pf-sub').value;
    const defaultSide = document.getElementById('pf-default-side').value;

    const model = {
      sku: document.getElementById('pf-sku').value.trim().toUpperCase(),
      name: document.getElementById('pf-name').value.trim(),
      department: document.getElementById('pf-dept').value,
      subCategory: sub,
      category: sub,
      tags: sub === 'HEAVY TEES' ? ['HEAVY TEES', 'BOXY FIT'] : [sub],
      price: Math.max(0, parseInt(document.getElementById('pf-price').value, 10) || 0),
      hpp: Math.max(0, parseInt(document.getElementById('pf-hpp').value, 10) || 0),
      stock,
      sizeStock,
      status: computeStatus(stock, statusMode),
      featured: document.getElementById('pf-featured').checked,
      isCutout: document.getElementById('pf-cutout').checked,
      glow: document.getElementById('pf-glow').value,
      glowAlt: document.getElementById('pf-glow-alt').value,
      colorway: document.getElementById('pf-color').value.trim() || 'Matte Black',
      gsm: document.getElementById('pf-gsm').value.trim() || 'Heavyweight Material',
      fit: document.getElementById('pf-fit').value.trim() || 'Standard Fit',
      photoView: defaultSide === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW',
      defaultSide,
      image: defaultSide === 'BACK' ? (back || primary) : primary,
      imageFront: front,
      imageBack: back,
      imageFocus: 'center 30%',
      sizes: activeSizes,
      sizeChartType: document.getElementById('pf-chart').value,
      desc: document.getElementById('pf-desc').value.trim() || 'Rilisan resmi SNGK. Issue 01.',
      sortOrder: idVal ? (products.find((p) => p.id === Number(idVal))?.sortOrder || 0) : products.length + 1
    };

    const row = DB.mapProductToDB(model);
    const res = idVal
      ? await SB.from('products').update(row).eq('id', Number(idVal)).select().single()
      : await SB.from('products').insert(row).select().single();

    if (res.error) { showToast(`GAGAL SIMPAN: ${res.error.message}`); return; }
    await refreshAllFromDB();
    closeProductForm();
    showToast(`${model.sku} TERSIMPAN KE CLOUD`);
  }

  // ---------- Orders + Auto-Deduct Stock + Print Shipping Label ----------
  function renderOrderStatusFilters() {
    const wrap = document.getElementById('order-status-filters');
    if (!wrap) return;
    wrap.innerHTML = ['ALL', ...ORDER_STATUSES]
      .map((st) => {
        const cnt = st === 'ALL' ? orders.length : orders.filter((o) => (o.status || 'PENDING WA') === st).length;
        const active = orderFilter === st;
        return `<button type="button" onclick="setOrderFilter('${st}')" class="shrink-0 px-3.5 py-1.5 rounded-full font-mono text-[9.5px] tracking-[0.12em] uppercase border transition-all ${active ? 'bg-white text-obsidian border-white font-bold' : 'border-white/15 text-zinc-300 hover:border-white'}">${st} (${cnt})</button>`;
      })
      .join('');
  }

  function setOrderFilter(st) { orderFilter = st; renderOrderStatusFilters(); renderOrders(); }

  function renderOrders() {
    renderOrderStatusFilters();
    const list = document.getElementById('admin-orders-list');
    const filtered = orderFilter === 'ALL' ? orders : orders.filter((o) => (o.status || 'PENDING WA') === orderFilter);

    if (filtered.length === 0) {
      list.innerHTML = `<div class="glass-panel rounded-3xl p-12 text-center"><p class="font-serif text-2xl italic text-zinc-300">Belum ada pesanan pada status ini.</p></div>`;
      return;
    }

    list.innerHTML = filtered
      .map((o) => {
        const itemsText = Array.isArray(o.items) && o.items.length
          ? o.items.map((i) => `${i.sku} (${i.size}) x${i.qty}`).join(', ')
          : o.notes || '-';
        return `
          <div class="glass-panel rounded-3xl p-4 sm:p-5 space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div class="flex flex-wrap items-center gap-2 font-mono text-xs">
                  <span class="text-white font-bold">#${escapeHtml(o.code)}</span>
                  <span class="text-zinc-500">• ${escapeHtml(o.date || '-')}</span>
                  ${o.paymentMethod ? `<span class="px-2 py-0.5 rounded-full bg-ice/15 text-ice text-[9px]">${escapeHtml(o.paymentMethod)}</span>` : ''}
                  ${o.uniqueCode ? `<span class="px-2 py-0.5 rounded-full bg-champagne/15 text-champagne text-[9px]">+${o.uniqueCode}</span>` : ''}
                  ${o.status === 'WAITING VERIFY' ? `<span class="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 text-[9px] font-bold">CEK MUTASI!</span>` : ''}
                  ${o.waAdmin ? `<span class="px-2 py-0.5 rounded-full bg-white/10 text-[9px] text-zinc-300">${escapeHtml(o.waAdmin)}</span>` : ''}
                  ${o.stockDeducted ? `<span class="px-2 py-0.5 rounded-full bg-emerald-400/15 text-emerald-300 text-[9px]">STOK DIPOTONG</span>` : ''}
                </div>
                <p class="font-serif text-xl font-medium text-white mt-0.5">${escapeHtml(o.name)}</p>
                <p class="text-xs text-zinc-400">${escapeHtml(o.address)}${o.phone ? ` • ${escapeHtml(o.phone)}` : ''}</p>
                <p class="font-mono text-[10px] text-champagne mt-1">${escapeHtml(itemsText)}</p>
                ${o.shippingZone ? `<p class="font-mono text-[9.5px] text-zinc-500 mt-0.5">Zona: ${escapeHtml(o.shippingZone)} (${o.shippingCost > 0 ? formatRp(o.shippingCost) : 'Gratis'})</p>` : ''}
                ${o.rejectReason ? `<p class="font-mono text-[9.5px] text-red-300 mt-1">Ditolak: ${escapeHtml(o.rejectReason)}</p>` : ''}
                ${o.verifiedBy ? `<p class="font-mono text-[9px] text-zinc-500 mt-1">Audit: ${escapeHtml(o.verifiedBy)}${o.verifiedAt ? ` • ${new Date(o.verifiedAt).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}</p>` : ''}
              </div>
              <div class="text-right space-y-1.5">
                <p class="font-mono text-base font-bold text-white tabular-nums">${formatRp(o.total)}</p>
                <div class="flex flex-wrap justify-end gap-1.5">
                  ${o.paymentProofPath ? `<button type="button" onclick="viewPaymentProof('${escapeHtml(o.paymentProofPath)}')" class="px-2.5 py-1 rounded-full bg-ice/15 border border-ice/35 text-ice font-mono text-[9.5px] sm:text-[8.5px] uppercase hover:bg-ice hover:text-obsidian">LIHAT BUKTI</button>` : ''}
                  ${
                    !o.stockDeducted && o.status !== 'EXPIRED'
                      ? `<button type="button" onclick="openVerifyModal(${o.id})"
                                 class="px-2.5 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/45 text-emerald-200 font-mono text-[9.5px] sm:text-[8.5px] font-bold uppercase hover:bg-emerald-400 hover:text-obsidian">
                           VERIFIKASI
                         </button>`
                      : o.stockDeducted
                      ? `<button type="button" onclick="adjustOrderStock(${o.id}, 'restore')"
                                 class="px-2.5 py-1 rounded-full border border-amber-300/35 text-amber-200 font-mono text-[9.5px] sm:text-[8.5px] uppercase hover:bg-amber-400/15">
                           KEMBALIKAN STOK
                         </button>`
                      : ''
                  }
                  <button type="button" onclick="printShippingLabel('order', ${o.id})"
                          class="px-2.5 py-1 rounded-full border border-white/25 font-mono text-[9.5px] sm:text-[8.5px] uppercase text-white hover:bg-white hover:text-obsidian">
                    PRINT LABEL
                  </button>
                  <button type="button" onclick="deleteOrder(${o.id}, '${escapeHtml(o.code)}')"
                          class="px-2 py-1 font-mono text-[9.5px] sm:text-[8.5px] text-red-300/80 hover:text-red-300">HAPUS</button>
                </div>
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-3 border-t border-white/10">
              <select onchange="updateOrderField(${o.id}, 'status', this.value)" class="admin-input font-mono !py-2 !text-[10px]">
                ${ORDER_STATUSES.map((st) => `<option value="${st}" ${(o.status || 'PENDING WA') === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
              <input type="text" value="${escapeHtml(o.courier || '')}" onchange="updateOrderField(${o.id}, 'courier', this.value)" placeholder="Kurir (J&T / JNE)" class="admin-input font-mono !py-2 !text-[10px]" />
              <input type="text" value="${escapeHtml(o.trackingNo || '')}" onchange="updateOrderField(${o.id}, 'tracking_no', this.value)" placeholder="No. Resi" class="admin-input font-mono !py-2 !text-[10px]" />
            </div>
          </div>
        `;
      })
      .join('');
  }

  // ---------- Strict Payment Verification Modal (2 Mandatory Checkboxes + Reject Reason + Audit) ----------
  let verifyingOrderId = null;
  let isVerifyingBusy = false;

  async function openVerifyModal(orderId) {
    const o = orders.find((x) => x.id === orderId);
    if (!o) return;
    verifyingOrderId = orderId;
    document.getElementById('vm-title').textContent = `Verifikasi #${o.code}`;

    let proofUrl = '';
    if (o.paymentProofPath && SB) {
      const { data } = await SB.storage.from(PROOF_BUCKET).createSignedUrl(o.paymentProofPath, 180);
      if (data?.signedUrl) proofUrl = data.signedUrl;
    }

    document.getElementById('verify-modal-body').innerHTML = `
      <div class="rounded-2xl bg-black/45 border border-white/10 p-4 flex items-center justify-between gap-3">
        <div>
          <p class="font-mono text-[9px] text-zinc-400 uppercase">${escapeHtml(o.name)} • ${escapeHtml(o.paymentMethod || 'TRANSFER')}</p>
          <p class="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">${formatRp(o.total)}</p>
          ${o.uniqueCode ? `<p class="font-mono text-[10px] text-champagne">Cocokkan kode unik: <strong>+${o.uniqueCode}</strong></p>` : ''}
        </div>
        <span class="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-200 font-mono text-[9px] uppercase">${escapeHtml(o.status)}</span>
      </div>

      <div class="rounded-2xl bg-black/35 border border-white/10 p-3 text-center">
        ${
          proofUrl
            ? `<img src="${proofUrl}" alt="Bukti transfer #${escapeHtml(o.code)}" class="max-h-60 mx-auto rounded-xl border border-white/15 object-contain" />
               <a href="${proofUrl}" target="_blank" rel="noopener noreferrer" class="inline-block mt-2 font-mono text-[9.5px] text-ice underline">Buka ukuran penuh ↗</a>`
            : `<p class="font-mono text-[10.5px] text-zinc-400 py-5">Pembeli belum mengupload foto bukti transfer.</p>`
        }
      </div>

      <div class="rounded-2xl bg-emerald-500/[0.06] border border-emerald-400/25 p-3.5 space-y-2.5">
        <p class="font-mono text-[9px] tracking-[0.14em] text-emerald-300 uppercase font-bold">Checklist Wajib (Anti SS Editan / AI)</p>
        <label class="flex items-start gap-2.5 cursor-pointer text-xs text-zinc-200 leading-snug">
          <input id="vm-chk-1" type="checkbox" onchange="updateVerifyApproveState()" class="mt-0.5 w-4 h-4 accent-emerald-400 shrink-0" />
          <span>Saya <strong>SUDAH cek mutasi ASLI</strong> di m-Banking / Merchant QRIS dan nominal <strong>${formatRp(o.total)}</strong> benar-benar masuk.</span>
        </label>
        <label class="flex items-start gap-2.5 cursor-pointer text-xs text-zinc-200 leading-snug">
          <input id="vm-chk-2" type="checkbox" onchange="updateVerifyApproveState()" class="mt-0.5 w-4 h-4 accent-emerald-400 shrink-0" />
          <span>Tanggal, jam transfer, dan nama pengirim cocok dengan transaksi ini.</span>
        </label>
        <button id="vm-approve-btn" type="button" disabled onclick="submitVerifyAction('approve')"
                class="w-full py-2.5 rounded-full bg-emerald-400 text-obsidian font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] disabled:opacity-35 disabled:cursor-not-allowed hover:bg-emerald-300 transition-colors">
          ✓ TERIMA &amp; POTONG STOK
        </button>
      </div>

      <div class="rounded-2xl bg-red-500/[0.06] border border-red-400/25 p-3.5 space-y-2.5">
        <p class="font-mono text-[9px] tracking-[0.14em] text-red-300 uppercase font-bold">Atau Tolak Bukti Pembayaran</p>
        <div class="flex flex-wrap gap-1.5">
          ${['Mutasi belum masuk', 'Nominal tidak sesuai', 'Bukti buram / terpotong', 'Terindikasi editan'].map((r) => `<button type="button" onclick="document.getElementById('vm-reject-reason').value='${r}'" class="px-2.5 py-1 rounded-full border border-red-400/25 text-red-200 font-mono text-[9px] hover:bg-red-500/20">${r}</button>`).join('')}
        </div>
        <input id="vm-reject-reason" type="text" placeholder="Tulis alasan penolakan (akan dilihat pembeli)..." class="admin-input !text-[11px]" />
        <button id="vm-reject-btn" type="button" onclick="submitVerifyAction('reject')"
                class="w-full py-2 rounded-full border border-red-400/45 text-red-300 font-mono text-[10px] font-bold uppercase tracking-[0.14em] hover:bg-red-500/20 transition-colors disabled:opacity-35 disabled:cursor-not-allowed">
          TOLAK &amp; MINTA UPLOAD ULANG
        </button>
      </div>
    `;

    const m = document.getElementById('verify-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
  }

  function closeVerifyModal() {
    verifyingOrderId = null;
    const m = document.getElementById('verify-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
  }

  function updateVerifyApproveState() {
    const c1 = document.getElementById('vm-chk-1')?.checked;
    const c2 = document.getElementById('vm-chk-2')?.checked;
    const btn = document.getElementById('vm-approve-btn');
    if (btn) btn.disabled = !(c1 && c2);
  }

  async function submitVerifyAction(action) {
    if (!SB || !verifyingOrderId || isVerifyingBusy) return;
    const reason = (document.getElementById('vm-reject-reason')?.value || '').trim();
    if (action === 'reject' && reason.length < 3) {
      showToast('ISI ALASAN PENOLAKAN');
      document.getElementById('vm-reject-reason')?.focus();
      return;
    }

    isVerifyingBusy = true;
    const approveBtn = document.getElementById('vm-approve-btn');
    const rejectBtn = document.getElementById('vm-reject-btn');
    const prevApprove = approveBtn?.textContent;
    const prevReject = rejectBtn?.textContent;
    if (approveBtn) { approveBtn.disabled = true; if (action === 'approve') approveBtn.textContent = 'MEMVERIFIKASI...'; }
    if (rejectBtn) { rejectBtn.disabled = true; if (action === 'reject') rejectBtn.textContent = 'MEMPROSES...'; }

    try {
      const { data, error } = await SB.rpc('verify_order_payment', {
        p_order_id: verifyingOrderId,
        p_action: action,
        p_reason: reason
      });

      if (error) { showToast(`GAGAL: ${error.message}`); return; }
      if (data && data.ok === false) { showToast(data.error || 'GAGAL'); return; }

      await refreshAllFromDB();
      closeVerifyModal();
      showToast(action === 'approve' ? 'TERVERIFIKASI & STOK DIPOTONG ✓' : 'BUKTI DITOLAK — MENUNGGU UPLOAD ULANG');
    } finally {
      isVerifyingBusy = false;
      if (rejectBtn) { rejectBtn.disabled = false; rejectBtn.textContent = prevReject || 'TOLAK & MINTA UPLOAD ULANG'; }
      if (approveBtn) {
        approveBtn.textContent = prevApprove || '✓ TERIMA & POTONG STOK';
        updateVerifyApproveState();
      }
    }
  }

  async function adjustOrderStock(orderId, action) {
    if (!SB) return;
    const { data, error } = await SB.rpc('adjust_order_stock', { p_order_id: orderId, p_action: action });
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    if (data && data.ok === false) { showToast(data.error || 'GAGAL'); return; }
    await refreshAllFromDB();
    showToast(action === 'deduct' ? 'STOK OTOMATIS DIPOTONG ✓' : 'STOK DIKEMBALIKAN ✓');
  }

  function printShippingLabel(kind, id) {
    const rec = kind === 'po'
      ? poOrders.find((x) => x.id === id)
      : orders.find((x) => x.id === id);
    if (!rec) return;

    const code = rec.code;
    const name = kind === 'po' ? rec.customer_name : rec.name;
    const phone = kind === 'po' ? rec.customer_phone : rec.phone;
    const addr = kind === 'po' ? rec.customer_address : rec.address;
    const courier = rec.courier || 'J&T / JNE';
    const resi = kind === 'po' ? rec.tracking_no : rec.trackingNo;
    const itemsHtml = kind === 'po'
      ? `<li>${escapeHtml(rec.product_title)} (${escapeHtml(rec.size)}) x${rec.qty}</li>`
      : (Array.isArray(rec.items) && rec.items.length
          ? rec.items.map((i) => `<li>${escapeHtml(i.sku)} ${escapeHtml(i.name)} (${escapeHtml(i.size)}) x${i.qty}</li>`).join('')
          : `<li>${escapeHtml(rec.notes || '-')}</li>`);

    const win = window.open('', '_blank', 'width=460,height=650');
    if (!win) { showToast('IZINKAN POPUP UNTUK PRINT'); return; }
    win.document.write(`<!DOCTYPE html><html><head><title>Label #${escapeHtml(code)}</title>
      <style>
        @page { size: 100mm 150mm; margin: 5mm; }
        body { font-family: Arial, sans-serif; color: #000; margin: 0; padding: 12px; }
        .box { border: 2px solid #000; padding: 12px; }
        .head { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #000; padding-bottom:8px; margin-bottom:10px; }
        .brand { font-family: Georgia, serif; font-size: 26px; font-weight: 700; }
        .meta { font-family: monospace; font-size: 11px; text-align:right; }
        .label { font-size: 9px; text-transform: uppercase; letter-spacing: 1px; color: #444; margin-bottom: 2px; }
        .big { font-size: 15px; font-weight: 700; margin: 0 0 4px; }
        .addr { font-size: 12px; line-height: 1.4; margin: 0 0 10px; }
        .sec { border-top: 1px dashed #000; padding-top: 8px; margin-top: 8px; }
        ul { margin: 4px 0 0; padding-left: 16px; font-size: 11px; }
        .barcode { font-family: monospace; font-size: 18px; letter-spacing: 3px; text-align:center; border-top:2px solid #000; margin-top:12px; padding-top:8px; font-weight:700; }
      </style></head><body>
      <div class="box">
        <div class="head">
          <div class="brand">SNGK.</div>
          <div class="meta"><strong>${escapeHtml(courier)}</strong><br/>#${escapeHtml(code)}</div>
        </div>
        <div class="label">Penerima</div>
        <p class="big">${escapeHtml(name)}</p>
        <p class="addr">${escapeHtml(phone || '-')}<br/>${escapeHtml(addr)}</p>
        <div class="sec">
          <div class="label">Pengirim</div>
          <p class="addr" style="margin-bottom:0"><strong>SNGK. Official</strong> (${escapeHtml(config.origin || 'Gresik, Jawa Timur')})<br/>WA: +${escapeHtml(config.whatsappNumber || '62881026084980')}</p>
        </div>
        <div class="sec">
          <div class="label">Isi Paket</div>
          <ul>${itemsHtml}</ul>
        </div>
        <div class="barcode">${escapeHtml(resi || code)}</div>
      </div>
      <script>window.onload = () => { window.print(); };</script>
      </body></html>`);
    win.document.close();
  }

  async function updateOrderField(orderId, dbField, value) {
    if (!SB) return;
    const o = orders.find((x) => x.id === orderId);

    // Paksa jalur verifikasi resmi (cek mutasi + audit log + potong stok atomic)
    if (dbField === 'status' && o) {
      if (value === 'CONFIRMED' && !o.stockDeducted && o.status !== 'CONFIRMED') {
        renderOrders();
        showToast('GUNAKAN MODAL VERIFIKASI UNTUK KONFIRMASI & POTONG STOK');
        openVerifyModal(orderId);
        return;
      }
      if (value === 'REJECTED' && o.status !== 'REJECTED') {
        renderOrders();
        if (o.stockDeducted) {
          showToast('KEMBALIKAN STOK DULU SEBELUM MENOLAK ORDER');
          return;
        }
        openVerifyModal(orderId);
        return;
      }
      if (value === 'EXPIRED' && o.stockDeducted) {
        renderOrders();
        showToast('KEMBALIKAN STOK DULU SEBELUM SET EXPIRED');
        return;
      }
    }

    const { error } = await SB.from('orders').update({ [dbField]: value }).eq('id', orderId);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    if (o) {
      if (dbField === 'tracking_no') o.trackingNo = value;
      else o[dbField] = value;
      showToast(`#${o.code} DIPERBARUI`);
    }
    renderOverview();
    if (dbField === 'status') renderOrderStatusFilters();
  }

  async function deleteOrder(orderId, code) {
    if (!SB) return;
    const o = orders.find((x) => x.id === orderId);
    if (o && o.stockDeducted) {
      const wantRestore = confirm(`PERINGATAN: Stok untuk #${code} sudah terpotong!\n\nKlik OK untuk KEMBALIKAN STOK lalu hapus pesanan.\nKlik Cancel untuk membatalkan penghapusan.`);
      if (!wantRestore) return;
      const { data: rData, error: rErr } = await SB.rpc('adjust_order_stock', { p_order_id: orderId, p_action: 'restore' });
      if (rErr || (rData && rData.ok === false)) {
        showToast(`GAGAL KEMBALIKAN STOK: ${rErr?.message || rData?.error || 'Error'}`);
        return;
      }
    } else if (!confirm(`Hapus pesanan #${code}?`)) {
      return;
    }
    const { error } = await SB.from('orders').delete().eq('id', orderId);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAllFromDB();
    showToast(o && o.stockDeducted ? 'STOK DIKEMBALIKAN & PESANAN DIHAPUS' : 'PESANAN DIHAPUS');
  }

  function openOrderForm() {
    ['of-name', 'of-phone', 'of-total', 'of-addr', 'of-notes'].forEach((id) => { document.getElementById(id).value = ''; });
    document.getElementById('of-status').value = 'CONFIRMED';
    const m = document.getElementById('order-form-modal');
    m.classList.remove('hidden'); m.classList.add('flex');
  }
  function closeOrderForm() { const m = document.getElementById('order-form-modal'); m.classList.add('hidden'); m.classList.remove('flex'); }

  async function saveOrderForm(e) {
    e.preventDefault();
    if (!SB) return;
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 4; i++) suffix += chars[Math.floor(Math.random() * chars.length)];
    const code = `SNGK-${suffix}`;
    const { error } = await SB.from('orders').insert({
      code,
      customer_name: document.getElementById('of-name').value.trim(),
      customer_phone: document.getElementById('of-phone').value.trim(),
      total: Math.max(0, parseInt(document.getElementById('of-total').value, 10) || 0),
      customer_address: document.getElementById('of-addr').value.trim(),
      notes: document.getElementById('of-notes').value.trim(),
      status: document.getElementById('of-status').value,
      wa_admin: 'Manual'
    });
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAllFromDB();
    closeOrderForm();
    showToast(`#${code} DITAMBAHKAN`);
  }

  // ---------- Open PO Campaigns & Orders ----------
  function renderPO() {
    const campEl = document.getElementById('po-campaigns-list');
    campEl.innerHTML = poCampaigns.length
      ? poCampaigns
          .map(
            (c) => `
              <div class="glass-panel rounded-3xl p-4 flex gap-3.5">
                <img src="${escapeHtml(c.image)}" alt="" class="w-20 h-24 rounded-2xl object-contain shrink-0 border border-white/10 bg-black/40" />
                <div class="flex-1 min-w-0 flex flex-col justify-between">
                  <div>
                    <div class="flex items-center gap-2 font-mono text-[9px]">
                      <span class="px-2 py-0.5 rounded-full ${c.active ? 'bg-emerald-400/15 text-emerald-300' : 'bg-zinc-700/40 text-zinc-400'}">${c.active ? 'ACTIVE' : 'DRAFT'}</span>
                      <span class="text-zinc-500">${escapeHtml(c.sku)}</span>
                      ${c.imageBack ? `<span class="px-1.5 py-0.5 rounded-full bg-white/10 text-zinc-300 text-[9px] sm:text-[8px]">2 SISI</span>` : ''}
                    </div>
                    <h4 class="font-serif text-xl font-medium leading-snug sm:truncate text-white mt-0.5">${escapeHtml(c.title)}</h4>
                    <p class="font-mono text-[10.5px] text-champagne">${formatRp(c.price)} • Slot ${c.booked}/${c.quota}</p>
                  </div>
                  <div class="flex flex-wrap gap-1.5 pt-2">
                    <button type="button" onclick="togglePOActive(${c.id}, ${!c.active})" class="px-2.5 py-1 rounded-full border border-white/20 font-mono text-[9px] uppercase hover:bg-white hover:text-obsidian">${c.active ? 'NONAKTIF' : 'AKTIFKAN'}</button>
                    <button type="button" onclick="openPOCampaignForm(${c.id})" class="px-2.5 py-1 rounded-full border border-white/20 font-mono text-[9px] uppercase hover:bg-white hover:text-obsidian">EDIT</button>
                    <button type="button" onclick="deletePOCampaign(${c.id})" class="px-2.5 py-1 rounded-full border border-red-400/25 font-mono text-[9px] uppercase text-red-300">DEL</button>
                  </div>
                </div>
              </div>
            `
          )
          .join('')
      : `<p class="text-xs text-zinc-500 font-mono">Belum ada campaign Open PO.</p>`;

    const poOrdEl = document.getElementById('po-orders-list');
    poOrdEl.innerHTML = poOrders.length
      ? poOrders
          .map(
            (o) => `
              <div class="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-2.5">
                <div class="flex flex-wrap justify-between gap-2">
                  <div class="min-w-0">
                    <span class="font-mono text-xs text-white font-bold">#${escapeHtml(o.code)}</span>
                    <p class="font-serif text-lg text-white leading-snug">${escapeHtml(o.customer_name)} — <span class="text-zinc-400">${escapeHtml(o.product_title)} (${escapeHtml(o.size)}) x${o.qty}</span></p>
                    <p class="text-xs text-zinc-400">${escapeHtml(o.customer_phone)} • ${escapeHtml(o.customer_address)}</p>
                    ${o.reject_reason ? `<p class="font-mono text-[9.5px] text-red-300 mt-1">Ditolak: ${escapeHtml(o.reject_reason)}</p>` : ''}
                    ${o.verified_by ? `<p class="font-mono text-[9px] text-zinc-500 mt-0.5">Audit: ${escapeHtml(o.verified_by)}</p>` : ''}
                  </div>
                  <div class="text-right space-y-1.5">
                    <p class="font-mono text-sm font-bold text-champagne tabular-nums">${formatRp(o.total)}</p>
                    <div class="flex flex-wrap gap-1.5 justify-end">
                      ${o.payment_proof_path ? `<button type="button" onclick="viewPaymentProof('${escapeHtml(o.payment_proof_path)}')" class="px-2.5 py-1 rounded-full bg-ice/15 border border-ice/30 text-ice font-mono text-[9.5px] sm:text-[9px] uppercase">LIHAT BUKTI</button>` : ''}
                      <button type="button" onclick="printShippingLabel('po', ${o.id})" class="px-2.5 py-1 rounded-full border border-white/20 font-mono text-[9.5px] sm:text-[9px] uppercase hover:bg-white hover:text-obsidian">LABEL</button>
                      <button type="button" onclick="openPOOrderEdit(${o.id})" class="px-2.5 py-1 rounded-full border border-white/20 font-mono text-[9.5px] sm:text-[9px] uppercase text-white hover:bg-white hover:text-obsidian">EDIT</button>
                      <button type="button" onclick="deletePOOrder(${o.id}, '${escapeHtml(o.code)}')" class="px-2.5 py-1 rounded-full border border-red-400/25 font-mono text-[9.5px] sm:text-[9px] uppercase text-red-300 hover:bg-red-500/20">HAPUS</button>
                    </div>
                  </div>
                </div>
                <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-white/[0.08]">
                  <select onchange="updatePOOrderStatus(${o.id}, this.value)" class="admin-input font-mono !py-1.5 !text-[10px]">
                    ${PO_STATUSES.map((st) => `<option value="${st}" ${o.status === st ? 'selected' : ''}>${st}</option>`).join('')}
                  </select>
                  <input type="text" value="${escapeHtml(o.courier || '')}" onchange="updatePOOrderField(${o.id}, 'courier', this.value)" placeholder="Kurir (J&T / JNE)" class="admin-input font-mono !py-1.5 !text-[10px]" />
                  <input type="text" value="${escapeHtml(o.tracking_no || '')}" onchange="updatePOOrderField(${o.id}, 'tracking_no', this.value)" placeholder="No. Resi" class="admin-input font-mono !py-1.5 !text-[10px]" />
                </div>
              </div>
            `
          )
          .join('')
      : `<p class="text-xs text-zinc-500 font-mono py-4 text-center">Belum ada pendaftar Open PO.</p>`;

    renderPOSizeRecap();
  }

  function buildPOSizeGroups() {
    const groups = {};
    const stdSizes = ['S', 'M', 'L', 'XL', 'XXL'];
    poOrders.forEach((o) => {
      const st = String(o.status || '').toUpperCase();
      const title = o.product_title || 'Tanpa Judul';
      if (!groups[title]) {
        groups[title] = { title, activeQty: 0, rejectedQty: 0, sizes: { S: 0, M: 0, L: 0, XL: 0, XXL: 0 }, other: {} };
      }
      const q = Math.max(1, Number(o.qty) || 1);
      if (st === 'REJECTED' || st === 'CANCELLED') {
        groups[title].rejectedQty += q;
        return;
      }
      groups[title].activeQty += q;
      const sz = String(o.size || 'L').trim().toUpperCase();
      if (stdSizes.includes(sz)) groups[title].sizes[sz] += q;
      else groups[title].other[sz] = (groups[title].other[sz] || 0) + q;
    });
    return Object.values(groups);
  }

  function renderPOSizeRecap() {
    const wrap = document.getElementById('po-size-recap');
    if (!wrap) return;
    const groups = buildPOSizeGroups();
    if (groups.length === 0) {
      wrap.innerHTML = `<p class="text-xs text-zinc-500 font-mono py-2">Belum ada data PO untuk direkap.</p>`;
      return;
    }
    wrap.innerHTML = groups
      .map((g) => {
        const otherEntries = Object.entries(g.other);
        return `
          <div class="rounded-2xl bg-black/35 border border-white/10 p-4 space-y-2.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="font-serif text-lg font-medium text-white">${escapeHtml(g.title)}</h4>
              <div class="flex items-center gap-2 font-mono text-[10px]">
                <span class="px-2.5 py-0.5 rounded-full bg-champagne/15 border border-champagne/35 text-champagne font-bold tabular-nums">Total Produksi: ${g.activeQty} pcs</span>
                ${g.rejectedQty > 0 ? `<span class="text-red-300/80 tabular-nums">Ditolak: ${g.rejectedQty}</span>` : ''}
              </div>
            </div>
            <div class="grid grid-cols-5 sm:grid-cols-6 gap-2 font-mono text-center">
              ${['S', 'M', 'L', 'XL', 'XXL'].map((sz) => `
                <div class="rounded-xl bg-white/[0.03] border ${g.sizes[sz] > 0 ? 'border-champagne/30' : 'border-white/[0.07]'} py-2">
                  <span class="block text-[9px] text-zinc-400">${sz}</span>
                  <span class="block text-base font-bold tabular-nums ${g.sizes[sz] > 0 ? 'text-white' : 'text-zinc-600'}">${g.sizes[sz]}</span>
                </div>
              `).join('')}
              ${otherEntries.map(([sz, qty]) => `
                <div class="rounded-xl bg-white/[0.03] border border-ice/30 py-2">
                  <span class="block text-[9px] text-ice">${escapeHtml(sz)}</span>
                  <span class="block text-base font-bold tabular-nums text-white">${qty}</span>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      })
      .join('');
  }

  function populatePOAssetPicker() {
    const productOptions = products
      .map((p) => {
        const f = p.imageFront || p.image;
        const b = p.imageBack;
        return [
          f ? `<option value="${escapeHtml(f)}">${escapeHtml(p.sku)} Front — ${escapeHtml(p.name)}</option>` : '',
          b ? `<option value="${escapeHtml(b)}">${escapeHtml(p.sku)} Back — ${escapeHtml(p.name)}</option>` : ''
        ].join('');
      })
      .join('');
    const builtinOptions = BUILTIN_ASSETS
      .map((a) => `<option value="${a}">${a.replace('assets/', '')}</option>`)
      .join('');
    const html = `<option value="">Pilih aset...</option>` +
      (productOptions ? `<optgroup label="Foto Katalog Aktif">${productOptions}</optgroup>` : '') +
      `<optgroup label="Aset Bawaan">${builtinOptions}</optgroup>`;

    const fSel = document.getElementById('poc-asset-picker-front');
    const bSel = document.getElementById('poc-asset-picker-back');
    if (fSel) fSel.innerHTML = html;
    if (bSel) bSel.innerHTML = html;
  }

  function setPOImageField(side, val) {
    const id = side === 'back' ? 'poc-img-back' : 'poc-img';
    const inp = document.getElementById(id);
    if (inp) inp.value = val;
    syncPOImagePreview(side);
  }

  function syncPOImagePreview(side) {
    const id = side === 'back' ? 'poc-img-back' : 'poc-img';
    const prevId = side === 'back' ? 'poc-prev-back' : 'poc-prev-front';
    const val = (document.getElementById(id)?.value || '').trim();
    const img = document.getElementById(prevId);
    if (img) img.src = val || 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="60" height="72"%3E%3Crect width="60" height="72" fill="%2318181b"/%3E%3C/svg%3E';
  }

  async function handlePOImageUpload(e, side = 'front') {
    const file = e.target.files?.[0];
    if (!file || !SB) return;
    showToast(`MENGUPLOAD FOTO ${side.toUpperCase()} PO...`);
    try {
      const { blob, ext, type } = await compressImageToBlob(file);
      const sku = (document.getElementById('poc-sku').value || 'po').toLowerCase().replace(/[^a-z0-9-_]/g, '');
      const path = `po-${sku}-${side}-${Date.now()}.${ext}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: true });
      if (error) throw error;
      const { data: pub } = SB.storage.from(BUCKET).getPublicUrl(path);
      if (pub?.publicUrl) {
        setPOImageField(side, pub.publicUrl);
        DB.logActivity({
          category: 'UPLOAD',
          action: 'UPLOAD_PO_IMG',
          severity: 'WARN',
          target_ref: sku.toUpperCase(),
          summary: `Admin upload foto ${side.toUpperCase()} Open PO (${sku.toUpperCase()})`,
          media_url: pub.publicUrl
        });
        showToast(`FOTO ${side.toUpperCase()} PO DIUPLOAD ✓`);
      }
    } catch (err) {
      showToast(`UPLOAD GAGAL: ${err.message}`);
    }
  }

  function openPOCampaignForm(id) {
    populatePOAssetPicker();
    const c = id ? poCampaigns.find((x) => x.id === id) : null;
    document.getElementById('poc-id').value = c ? c.id : '';
    document.getElementById('poc-title').value = c ? c.title : '';
    document.getElementById('poc-sku').value = c ? c.sku : 'PO-01';
    document.getElementById('poc-price').value = c ? c.price : 385000;
    document.getElementById('poc-dp').value = c ? c.dpAmount : 150000;
    document.getElementById('poc-quota').value = c ? c.quota : 50;
    const d = c && c.endsAt ? new Date(c.endsAt) : new Date(Date.now() + 7 * 86400000);
    document.getElementById('poc-ends').value = toLocalDateTimeInputValue(d);
    document.getElementById('poc-img').value = c ? c.image : 'assets/ls-ram-skull.jpg';
    document.getElementById('poc-img-back').value = c ? (c.imageBack || '') : '';
    syncPOImagePreview('front');
    syncPOImagePreview('back');
    document.getElementById('poc-pay').value = c ? c.paymentInfo : 'Transfer BCA / QRIS (konfirmasi admin)';
    document.getElementById('poc-desc').value = c ? c.description : '';
    document.getElementById('poc-active').checked = c ? c.active : true;
    const m = document.getElementById('po-form-modal');
    m.classList.remove('hidden'); m.classList.add('flex');
  }
  function closePOCampaignForm() { const m = document.getElementById('po-form-modal'); m.classList.add('hidden'); m.classList.remove('flex'); }

  async function savePOCampaign(e) {
    e.preventDefault();
    if (!SB) return;
    const idVal = document.getElementById('poc-id').value;
    const row = {
      title: document.getElementById('poc-title').value.trim(),
      sku: document.getElementById('poc-sku').value.trim().toUpperCase(),
      price: Math.max(0, parseInt(document.getElementById('poc-price').value, 10) || 0),
      dp_amount: Math.max(0, parseInt(document.getElementById('poc-dp').value, 10) || 0),
      quota: Math.max(1, parseInt(document.getElementById('poc-quota').value, 10) || 50),
      ends_at: new Date(document.getElementById('poc-ends').value).toISOString(),
      image: document.getElementById('poc-img').value.trim() || 'assets/ls-ram-skull.jpg',
      image_back: document.getElementById('poc-img-back').value.trim() || '',
      payment_info: document.getElementById('poc-pay').value.trim(),
      description: document.getElementById('poc-desc').value.trim(),
      active: document.getElementById('poc-active').checked
    };
    const res = idVal
      ? await SB.from('po_campaigns').update(row).eq('id', Number(idVal))
      : await SB.from('po_campaigns').insert(row);
    if (res.error) { showToast(`GAGAL: ${res.error.message}`); return; }
    await refreshAllFromDB();
    closePOCampaignForm();
    showToast('CAMPAIGN PO TERSIMPAN');
  }

  async function togglePOActive(id, next) {
    if (!SB) return;
    const { error } = await SB.from('po_campaigns').update({ active: next }).eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    const target = poCampaigns.find((c) => c.id === id);
    if (target) target.active = next;
    renderPO();
    showToast(next ? 'PO DIAKTIFKAN DI BERANDA' : 'PO DINONAKTIFKAN');
  }

  async function deletePOCampaign(id) {
    if (!SB || !confirm('Hapus campaign PO ini?')) return;
    await SB.from('po_campaigns').delete().eq('id', id);
    await refreshAllFromDB();
    showToast('PO DIHAPUS');
  }

  async function updatePOOrderStatus(id, status) {
    if (!SB) return;
    let rejectReason = '';
    if (status === 'REJECTED') {
      rejectReason = prompt('Masukkan alasan penolakan PO (akan dilihat pembeli):', 'Mutasi belum masuk') || '';
      if (!rejectReason.trim()) { renderPO(); showToast('DIBATALKAN'); return; }
    }
    const patch = {
      status,
      verified_by: currentUser?.email || '',
      verified_at: new Date().toISOString()
    };
    if (status === 'REJECTED') patch.reject_reason = rejectReason.trim();
    else patch.reject_reason = '';
    const { error } = await SB.from('po_orders').update(patch).eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAllFromDB();
    showToast('STATUS PO DIPERBARUI');
  }

  async function updatePOOrderField(id, dbField, value) {
    if (!SB) return;
    const { error } = await SB.from('po_orders').update({ [dbField]: value }).eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    const o = poOrders.find((x) => x.id === id);
    if (o) o[dbField] = value;
    showToast('DATA PO DIPERBARUI');
  }

  function openPOOrderEdit(id) {
    const o = poOrders.find((x) => x.id === id);
    if (!o) return;
    const camp = poCampaigns.find((c) => c.id === o.campaign_id);
    const unitPrice = camp ? Number(camp.price) || 0 : Math.round((Number(o.total) || 0) / Math.max(1, Number(o.qty) || 1));

    document.getElementById('poe-id').value = o.id;
    document.getElementById('poe-unit-price').value = unitPrice;
    document.getElementById('poe-heading').textContent = `Edit #${o.code}`;
    document.getElementById('poe-size').value = String(o.size || 'L').toUpperCase();
    document.getElementById('poe-qty').value = Math.max(1, Number(o.qty) || 1);
    document.getElementById('poe-name').value = o.customer_name || '';
    document.getElementById('poe-phone').value = o.customer_phone || '';
    document.getElementById('poe-total').value = Math.max(0, Number(o.total) || 0);
    document.getElementById('poe-addr').value = o.customer_address || '';
    document.getElementById('poe-courier').value = o.courier || '';
    document.getElementById('poe-resi').value = o.tracking_no || '';

    const m = document.getElementById('po-order-edit-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
  }

  function closePOOrderEdit() {
    const m = document.getElementById('po-order-edit-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
  }

  function recalcPOEditTotal() {
    const unit = Number(document.getElementById('poe-unit-price')?.value) || 0;
    const qty = Math.max(1, parseInt(document.getElementById('poe-qty')?.value, 10) || 1);
    if (unit > 0) document.getElementById('poe-total').value = unit * qty;
  }

  async function savePOOrderEdit(e) {
    e.preventDefault();
    if (!SB) return;
    const id = Number(document.getElementById('poe-id').value);
    const patch = {
      size: document.getElementById('poe-size').value,
      qty: Math.max(1, parseInt(document.getElementById('poe-qty').value, 10) || 1),
      customer_name: document.getElementById('poe-name').value.trim(),
      customer_phone: document.getElementById('poe-phone').value.trim(),
      total: Math.max(0, parseInt(document.getElementById('poe-total').value, 10) || 0),
      customer_address: document.getElementById('poe-addr').value.trim(),
      courier: document.getElementById('poe-courier').value.trim(),
      tracking_no: document.getElementById('poe-resi').value.trim()
    };
    const { error } = await SB.from('po_orders').update(patch).eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAllFromDB();
    closePOOrderEdit();
    showToast('PENDAFTAR PO DIPERBARUI ✓');
  }

  async function deletePOOrder(id, code) {
    if (!SB || !confirm(`Hapus pendaftar PO #${code}?\nSlot terisi pada campaign akan otomatis disesuaikan.`)) return;
    const { error } = await SB.from('po_orders').delete().eq('id', id);
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAllFromDB();
    showToast(`PO #${code} DIHAPUS`);
  }

  function exportPORecapExcel() {
    if (poOrders.length === 0) {
      showToast('BELUM ADA DATA OPEN PO');
      return;
    }
    const groups = buildPOSizeGroups();
    const stdSizes = ['S', 'M', 'L', 'XL', 'XXL'];
    const grandSizes = { S: 0, M: 0, L: 0, XL: 0, XXL: 0 };
    let grandActive = 0;
    let grandRejected = 0;

    const recapRows = groups.map((g, idx) => {
      const bg = idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF';
      grandActive += g.activeQty;
      grandRejected += g.rejectedQty;
      stdSizes.forEach((sz) => { grandSizes[sz] += g.sizes[sz]; });
      const otherText = Object.entries(g.other).map(([k, v]) => `${k}: ${v}`).join(', ') || '-';
      return `<tr>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(g.title)}</td>
        ${stdSizes.map((sz) => `<td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:center;">${g.sizes[sz]}</td>`).join('')}
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:center;">${excelText(otherText)}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:right;font-weight:bold;">${g.activeQty}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:center;color:#B91C1C;">${g.rejectedQty}</td>
      </tr>`;
    }).join('');

    const recapTotalRow = `<tr>
      <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;">TOTAL PRODUKSI</td>
      ${stdSizes.map((sz) => `<td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:center;">${grandSizes[sz]}</td>`).join('')}
      <td style="background:#EFECE4;border:1px solid #999;"></td>
      <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;">${grandActive}</td>
      <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:center;color:#B91C1C;">${grandRejected}</td>
    </tr>`;

    const orderHeaders = ['Invoice', 'Tanggal', 'Status', 'Nama', 'No WA', 'Alamat', 'Produk', 'Ukuran', 'Qty', 'Total (Rp)', 'Kurir', 'No Resi', 'Audit Admin', 'Alasan Tolak'];
    let sumPOTotal = 0;
    const orderRowsHtml = poOrders.map((po, idx) => {
      const bg = idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF';
      const dt = po.created_at ? new Date(po.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
      const total = Number(po.total) || 0;
      if (!['REJECTED', 'CANCELLED'].includes(String(po.status || '').toUpperCase())) sumPOTotal += total;
      return `<tr>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(po.code)}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(dt)}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.status || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.customer_name || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(po.customer_phone || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.customer_address || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.product_title || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:center;">${excelText(po.size || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:center;">${Number(po.qty) || 1}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:right;mso-number-format:'#,##0';">${total}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.courier || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(po.tracking_no || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.verified_by || '')}</td>
        <td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;">${excelText(po.reject_reason || '')}</td>
      </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Rekap Produksi Open PO SNGK</title>
  <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Rekap PO</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
</head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;">
  <h3>REKAP UKURAN PRODUKSI OPEN PO (KONVEKSI / SABLON)</h3>
  <table>
    <thead>
      <tr>
        <th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;">Produk PO</th>
        ${stdSizes.map((sz) => `<th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;">${sz}</th>`).join('')}
        <th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;">Ukuran Lain</th>
        <th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;">Total Aktif (pcs)</th>
        <th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;">Ditolak (pcs)</th>
      </tr>
    </thead>
    <tbody>${recapRows}${recapTotalRow}</tbody>
  </table>
  <br/>
  <h3>DAFTAR LENGKAP PENDAFTAR OPEN PO</h3>
  <table>
    <thead>
      <tr>${orderHeaders.map((h) => `<th style="background:#141416;color:#E5DCC5;padding:8px 10px;border:1px solid #333;white-space:nowrap;">${escapeHtml(h)}</th>`).join('')}</tr>
    </thead>
    <tbody>
      ${orderRowsHtml}
      <tr>
        <td colspan="8" style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;">TOTAL AKTIF</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:center;">${grandActive}</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;mso-number-format:'#,##0';">${sumPOTotal}</td>
        <td colspan="4" style="background:#EFECE4;border:1px solid #999;"></td>
      </tr>
    </tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sngk-rekap-po-${getLocalDateKey(new Date())}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`EXPORT REKAP PO (${grandActive} PCS AKTIF) ✓`);
  }

  async function viewPaymentProof(path) {
    if (!SB) return;
    const { data, error } = await SB.storage.from(PROOF_BUCKET).createSignedUrl(path, 120);
    if (error || !data?.signedUrl) { showToast('GAGAL BUKA BUKTI BAYAR'); return; }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  // ---------- Waitlist / Restock Notify ----------
  function renderWaitlist() {
    const badge = document.getElementById('waitlist-count-badge');
    if (badge) badge.textContent = `${waitlist.length} PERMINTAAN`;
    const list = document.getElementById('waitlist-list');
    list.innerHTML = waitlist.length
      ? waitlist
          .map((w) => {
            const dt = w.created_at ? new Date(w.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) : '-';
            const digits = String(w.contact || '').replace(/[^\d]/g, '');
            const waHref = digits.length >= 8 ? `https://wa.me/${digits.startsWith('0') ? '62' + digits.slice(1) : digits}` : '';
            return `
              <div class="glass-panel rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div class="flex items-center gap-2 font-mono text-[10px]">
                    <span class="text-champagne font-bold">${escapeHtml(w.product_name || w.department || 'DROP')}</span>
                    <span class="text-zinc-500">• Size ${escapeHtml(w.requested_size)}</span>
                    <span class="text-zinc-600">• ${dt}</span>
                  </div>
                  <p class="font-mono text-sm text-white mt-0.5">${escapeHtml(w.contact)}</p>
                </div>
                <div class="flex items-center gap-2">
                  ${waHref ? `<a href="${waHref}" target="_blank" rel="noopener noreferrer" class="px-3 py-1.5 rounded-full bg-white text-obsidian font-mono text-[9.5px] font-bold uppercase hover:bg-champagne">CHAT WA</a>` : ''}
                  <button type="button" onclick="deleteWaitlist(${w.id})" class="px-3 py-1.5 rounded-full border border-red-400/25 font-mono text-[9.5px] uppercase text-red-300">DEL</button>
                </div>
              </div>
            `;
          })
          .join('')
      : `<div class="glass-panel rounded-3xl p-12 text-center"><p class="font-serif text-2xl italic text-zinc-300">Belum ada pendaftar waitlist.</p></div>`;
  }

  async function deleteWaitlist(id) {
    if (!SB) return;
    await SB.from('restock_requests').delete().eq('id', id);
    waitlist = waitlist.filter((w) => w.id !== id);
    renderWaitlist();
    renderOverview();
    showToast('WAITLIST DIHAPUS');
  }

  // ---------- Settings (Drop Status, Dynamic Shipping Zones, Dynamic FAQ) ----------
  function renderZonesEditor() {
    const wrap = document.getElementById('shipping-zones-editor');
    if (!wrap) return;
    wrap.innerHTML = draftZones
      .map(
        (z, i) => `
          <div class="grid grid-cols-12 gap-2 items-center">
            <input type="text" value="${escapeHtml(z.label)}" onchange="updateZoneDraft(${i},'label',this.value)" placeholder="Label Zona" class="col-span-5 admin-input !py-1.5 !text-[10.5px]" />
            <input type="number" value="${Number(z.cost) || 0}" onchange="updateZoneDraft(${i},'cost',Number(this.value))" placeholder="Ongkir" class="col-span-3 admin-input font-mono !py-1.5 !text-[10.5px]" />
            <input type="text" value="${escapeHtml(z.eta || '')}" onchange="updateZoneDraft(${i},'eta',this.value)" placeholder="1–2 hari" class="col-span-3 admin-input font-mono !py-1.5 !text-[10.5px]" />
            <button type="button" onclick="removeZoneDraft(${i})" class="col-span-1 text-red-300 font-mono text-xs">✕</button>
          </div>
        `
      )
      .join('');
  }
  function addShippingZoneRow() { draftZones.push({ id: `z-${Date.now()}`, label: 'Zona Baru', cost: 20000, eta: '2–4 hari' }); renderZonesEditor(); }
  function updateZoneDraft(i, k, v) { if (draftZones[i]) draftZones[i][k] = v; }
  function removeZoneDraft(i) { draftZones.splice(i, 1); renderZonesEditor(); }

  function renderFaqsEditor() {
    const wrap = document.getElementById('faq-editor');
    if (!wrap) return;
    wrap.innerHTML = draftFaqs
      .map(
        (f, i) => `
          <div class="rounded-2xl bg-black/30 border border-white/10 p-3 space-y-2">
            <div class="flex gap-2">
              <input type="text" value="${escapeHtml(f.q)}" onchange="updateFaqDraft(${i},'q',this.value)" placeholder="Pertanyaan" class="flex-1 admin-input !py-1.5 !text-[11px]" />
              <button type="button" onclick="removeFaqDraft(${i})" class="px-2 text-red-300 font-mono text-xs">✕</button>
            </div>
            <textarea rows="2" onchange="updateFaqDraft(${i},'a',this.value)" placeholder="Jawaban" class="admin-input !py-1.5 !text-[11px]">${escapeHtml(f.a)}</textarea>
          </div>
        `
      )
      .join('');
  }
  function addFaqRow() { draftFaqs.push({ q: 'Pertanyaan Baru', a: 'Jawaban...' }); renderFaqsEditor(); }
  function updateFaqDraft(i, k, v) { if (draftFaqs[i]) draftFaqs[i][k] = v; }
  function removeFaqDraft(i) { draftFaqs.splice(i, 1); renderFaqsEditor(); }

  function syncQrisPreview() {
    const val = (document.getElementById('set-qris-url')?.value || '').trim();
    const img = document.getElementById('set-qris-prev');
    if (img) img.src = val || 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="64" height="64"%3E%3Crect width="64" height="64" fill="%23f4f4f5"/%3E%3Ctext x="32" y="36" text-anchor="middle" font-family="monospace" font-size="10" fill="%2352525b"%3EQRIS%3C/text%3E%3C/svg%3E';
  }

  async function handleQrisUpload(e) {
    const file = e.target.files?.[0];
    if (!file || !SB) return;
    showToast('MENGUPLOAD QRIS...');
    try {
      const { blob, ext, type } = await compressImageToBlob(file);
      const path = `qris-sngk-${Date.now()}.${ext}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: true });
      if (error) throw error;
      const { data: pub } = SB.storage.from(BUCKET).getPublicUrl(path);
      if (pub?.publicUrl) {
        document.getElementById('set-qris-url').value = pub.publicUrl;
        syncQrisPreview();
        DB.logActivity({
          category: 'UPLOAD',
          action: 'UPLOAD_QRIS',
          severity: 'HIGH',
          target_ref: 'QRIS',
          summary: 'Admin upload gambar QRIS baru (belum disimpan sampai klik Simpan Pengaturan)',
          media_url: pub.publicUrl
        });
        showToast('QRIS DIUPLOAD — KLIK SIMPAN PENGATURAN');
      }
    } catch (err) {
      showToast(`UPLOAD GAGAL: ${err.message}`);
    }
  }

  const DEFAULT_SPLASH_IMAGES = [
    'assets/ls-ram-skull.jpg',
    'assets/boxy-grid-monogram.jpg',
    'assets/ls-mark-your-era.jpg'
  ];

  function populateSplashAssetPickers() {
    const productOptions = products
      .map((p) => {
        const f = p.imageFront || p.image;
        const b = p.imageBack;
        return [
          f ? `<option value="${escapeHtml(f)}">${escapeHtml(p.sku)} Front — ${escapeHtml(p.name)}</option>` : '',
          b ? `<option value="${escapeHtml(b)}">${escapeHtml(p.sku)} Back — ${escapeHtml(p.name)}</option>` : ''
        ].join('');
      })
      .join('');
    const builtinOptions = BUILTIN_ASSETS
      .map((a) => `<option value="${a}">${a.replace('assets/', '')}</option>`)
      .join('');
    const html = `<option value="">Pilih dari katalog / aset...</option>` +
      (productOptions ? `<optgroup label="Foto Katalog Aktif">${productOptions}</optgroup>` : '') +
      `<optgroup label="Aset Bawaan">${builtinOptions}</optgroup>`;

    [1, 2, 3].forEach((n) => {
      const sel = document.getElementById(`set-splash-pick-${n}`);
      if (sel) sel.innerHTML = html;
    });
  }

  function setSplashImageField(slot, val) {
    const inp = document.getElementById(`set-splash-url-${slot}`);
    if (inp) inp.value = val;
    syncSplashPreviews();
  }

  function syncSplashPreviews() {
    [1, 2, 3].forEach((n) => {
      const val = (document.getElementById(`set-splash-url-${n}`)?.value || '').trim() || DEFAULT_SPLASH_IMAGES[n - 1];
      const img = document.getElementById(`set-splash-prev-${n}`);
      if (img) img.src = val;
    });
  }

  async function handleSplashImageUpload(e, slot) {
    const file = e.target.files?.[0];
    if (!file || !SB) return;
    showToast(`MENGUPLOAD FOTO PEMBUKA ${slot}...`);
    try {
      const { blob, ext, type } = await compressImageToBlob(file);
      const path = `splash-${slot}-${Date.now()}.${ext}`;
      const { error } = await SB.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: true });
      if (error) throw error;
      const { data: pub } = SB.storage.from(BUCKET).getPublicUrl(path);
      if (pub?.publicUrl) {
        setSplashImageField(slot, pub.publicUrl);
        DB.logActivity({
          category: 'UPLOAD',
          action: 'UPLOAD_SPLASH',
          severity: 'WARN',
          target_ref: `SPLASH-${slot}`,
          summary: `Admin upload foto pembuka slot ${slot} (belum disimpan sampai klik Simpan)`,
          media_url: pub.publicUrl
        });
        showToast(`FOTO ${slot} DIUPLOAD — KLIK SIMPAN PENGATURAN`);
      }
    } catch (err) {
      showToast(`UPLOAD GAGAL: ${err.message}`);
    }
  }

  function hydrateSettingsForm() {
    document.getElementById('set-wa').value = config.whatsappNumber || '';
    document.getElementById('set-wa-label').value = config.whatsappLabel || 'Admin 1';
    document.getElementById('set-wa-2').value = config.whatsappNumberSecondary || '';
    document.getElementById('set-wa-label-2').value = config.whatsappLabelSecondary || 'Admin 2';
    document.getElementById('set-free-ship').value = config.freeShippingThreshold ?? 500000;
    document.getElementById('set-ig').value = config.instagramUrl || '';
    document.getElementById('set-tt').value = config.tiktokUrl || '';
    document.getElementById('set-marquee').value = config.marqueeText || '';
    document.getElementById('set-origin').value = config.origin || 'Gresik, Jawa Timur';
    document.getElementById('set-drop-status').value = config.dropStatus || 'LIVE';
    document.getElementById('set-drop-msg').value = config.dropMessage || '';
    document.getElementById('set-bank-name').value = config.bankName || 'BCA';
    document.getElementById('set-bank-no').value = config.bankAccountNo || '';
    document.getElementById('set-bank-holder').value = config.bankAccountHolder || 'SNGK. Official';
    document.getElementById('set-qris-url').value = config.qrisImageUrl || '';
    document.getElementById('set-pay-hours').value = config.paymentDeadlineHours || 24;
    document.getElementById('set-unique-code').checked = config.useUniqueCode !== false;
    document.getElementById('set-pay-note').value = config.paymentNote || '';
    syncQrisPreview();
    populateSplashAssetPickers();
    const splashList = Array.isArray(config.splashImages) && config.splashImages.length === 3
      ? config.splashImages
      : DEFAULT_SPLASH_IMAGES;
    [1, 2, 3].forEach((n) => {
      const inp = document.getElementById(`set-splash-url-${n}`);
      if (inp) inp.value = splashList[n - 1] || DEFAULT_SPLASH_IMAGES[n - 1];
    });
    syncSplashPreviews();
    draftZones = JSON.parse(JSON.stringify(config.shippingZones || window.SNGK_DEFAULT_SHIPPING_ZONES || []));
    draftFaqs = JSON.parse(JSON.stringify(config.faqs || window.SNGK_DEFAULT_FAQS || []));
    renderZonesEditor();
    renderFaqsEditor();
  }

  async function saveSettings(e) {
    e.preventDefault();
    if (!SB || !DB) return;
    const nextCfg = {
      ...config,
      whatsappNumber: document.getElementById('set-wa').value.trim().replace(/[^\d]/g, '') || '62881026084980',
      whatsappLabel: document.getElementById('set-wa-label').value.trim() || 'Admin 1',
      whatsappNumberSecondary: document.getElementById('set-wa-2').value.trim().replace(/[^\d]/g, ''),
      whatsappLabelSecondary: document.getElementById('set-wa-label-2').value.trim() || 'Admin 2',
      freeShippingThreshold: Math.max(0, parseInt(document.getElementById('set-free-ship').value, 10) || 0),
      instagramUrl: document.getElementById('set-ig').value.trim(),
      tiktokUrl: document.getElementById('set-tt').value.trim(),
      marqueeText: document.getElementById('set-marquee').value.trim(),
      origin: document.getElementById('set-origin').value.trim(),
      dropStatus: document.getElementById('set-drop-status').value,
      dropMessage: document.getElementById('set-drop-msg').value.trim(),
      bankName: document.getElementById('set-bank-name').value.trim() || 'BCA',
      bankAccountNo: document.getElementById('set-bank-no').value.trim(),
      bankAccountHolder: document.getElementById('set-bank-holder').value.trim() || 'SNGK. Official',
      qrisImageUrl: document.getElementById('set-qris-url').value.trim(),
      paymentDeadlineHours: Math.max(1, parseInt(document.getElementById('set-pay-hours').value, 10) || 24),
      useUniqueCode: document.getElementById('set-unique-code').checked,
      paymentNote: document.getElementById('set-pay-note').value.trim(),
      splashImages: [1, 2, 3].map((n) => (document.getElementById(`set-splash-url-${n}`)?.value || '').trim() || DEFAULT_SPLASH_IMAGES[n - 1]),
      shippingZones: draftZones,
      faqs: draftFaqs
    };
    const payload = DB.mapSettingsToDB(nextCfg);
    let { error } = await SB.from('store_settings').upsert(payload, { onConflict: 'id' });
    if (error && /splash_images/i.test(error.message || '')) {
      // Fallback jika schema-splash-v8.sql belum dijalankan di Supabase
      delete payload.splash_images;
      const retry = await SB.from('store_settings').upsert(payload, { onConflict: 'id' });
      error = retry.error;
      if (!error) {
        config = nextCfg;
        showToast('TERSIMPAN — JALANKAN SQL v8 UNTUK 3 FOTO PEMBUKA');
        return;
      }
    }
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    config = nextCfg;
    showToast('PENGATURAN DISIMPAN KE CLOUD');
  }

  async function syncSeedProductsToDB() {
    if (!SB || !DB) return;
    const guard = prompt('PERINGATAN: Ini akan menimpa ulang 6 produk bawaan (SGK-01 s/d SGK-06) kembali ke assets/*.jpg.\nKetik RESET untuk melanjutkan:');
    if (guard !== 'RESET') { showToast('DIBATALKAN'); return; }
    const rows = DEFAULT_PRODUCTS.map((p, idx) => DB.mapProductToDB({ ...p, sortOrder: idx + 1 }));
    const { error } = await SB.from('products').upsert(rows, { onConflict: 'sku' });
    if (error) { showToast(`GAGAL SYNC: ${error.message}`); return; }
    await refreshAllFromDB();
    showToast('6 PRODUK DISINKRONKAN');
  }

  function excelText(val) {
    let s = String(val == null ? '' : val);
    // Neutralize spreadsheet formula injection
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return escapeHtml(s);
  }

  function exportOrdersCSV() {
    const headers = [
      'Tipe', 'Invoice', 'Tanggal', 'Status', 'Nama', 'No WA', 'Alamat',
      'Item', 'Subtotal Produk (Rp)', 'Ongkir (Rp)', 'Kode Unik', 'Total Tagihan (Rp)',
      'Zona Ongkir', 'Metode Bayar', 'Kurir', 'No Resi', 'Stok Dipotong', 'Diverifikasi Oleh', 'Catatan / Alasan'
    ];
    const rows = [];
    orders.forEach((o) => {
      const itemsText = Array.isArray(o.items) && o.items.length
        ? o.items.map((i) => `${i.sku || ''} ${i.name || ''} (${i.size || '-'}) x${i.qty || 1}`).join('; ')
        : (o.notes || '');
      rows.push([
        'ORDER',
        o.code,
        o.date || '',
        o.status || '',
        o.name || '',
        o.phone || '',
        o.address || '',
        itemsText,
        getOrderProductRevenue(o),
        Number(o.shippingCost) || 0,
        Number(o.uniqueCode) || 0,
        Number(o.total) || 0,
        o.shippingZone || '',
        o.paymentMethod || '',
        o.courier || '',
        o.trackingNo || '',
        o.stockDeducted ? 'YA' : 'TIDAK',
        o.verifiedBy || '',
        o.rejectReason || o.notes || ''
      ]);
    });
    poOrders.forEach((po) => {
      const dt = po.created_at ? new Date(po.created_at).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
      rows.push([
        'OPEN PO',
        po.code,
        dt,
        po.status || '',
        po.customer_name || '',
        po.customer_phone || '',
        po.customer_address || '',
        `${po.product_title || ''} (${po.size || '-'}) x${po.qty || 1}`,
        Number(po.total) || 0,
        0,
        0,
        Number(po.total) || 0,
        '',
        'PO TRANSFER',
        po.courier || '',
        po.tracking_no || '',
        '-',
        po.verified_by || '',
        po.reject_reason || ''
      ]);
    });
    if (rows.length === 0) {
      showToast('BELUM ADA DATA PESANAN');
      return;
    }

    const numericCols = new Set([8, 9, 10, 11]);
    const textCols = new Set([1, 5, 15]);
    const sumSubtotal = rows.reduce((s, r) => s + (Number(r[8]) || 0), 0);
    const sumOngkir = rows.reduce((s, r) => s + (Number(r[9]) || 0), 0);
    const sumUnique = rows.reduce((s, r) => s + (Number(r[10]) || 0), 0);
    const sumTotal = rows.reduce((s, r) => s + (Number(r[11]) || 0), 0);

    const headerHtml = headers
      .map((h) => `<th style="background:#141416;color:#E5DCC5;font-weight:bold;padding:8px 10px;border:1px solid #333;white-space:nowrap;">${escapeHtml(h)}</th>`)
      .join('');

    const bodyHtml = rows
      .map((r, rIdx) => {
        const bg = rIdx % 2 === 1 ? '#F7F5F0' : '#FFFFFF';
        const cells = r
          .map((val, cIdx) => {
            if (numericCols.has(cIdx)) {
              const num = Number(val) || 0;
              return `<td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;text-align:right;mso-number-format:'#,##0';">${num}</td>`;
            }
            const fmt = textCols.has(cIdx) ? `mso-number-format:'\\@';` : '';
            return `<td style="background:${bg};padding:6px 10px;border:1px solid #D4D4D8;vertical-align:top;${fmt}">${excelText(val)}</td>`;
          })
          .join('');
        return `<tr>${cells}</tr>`;
      })
      .join('');

    const totalRowHtml = `
      <tr>
        <td colspan="8" style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;">TOTAL (${rows.length} PESANAN)</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;mso-number-format:'#,##0';">${sumSubtotal}</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;mso-number-format:'#,##0';">${sumOngkir}</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;mso-number-format:'#,##0';">${sumUnique}</td>
        <td style="background:#EFECE4;font-weight:bold;padding:8px 10px;border:1px solid #999;text-align:right;mso-number-format:'#,##0';">${sumTotal}</td>
        <td colspan="7" style="background:#EFECE4;border:1px solid #999;"></td>
      </tr>
    `;

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Rekap Pesanan SNGK</title>
  <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Rekap Pesanan</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
</head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:11pt;">
  <table>
    <thead><tr>${headerHtml}</tr></thead>
    <tbody>${bodyHtml}${totalRowHtml}</tbody>
  </table>
</body>
</html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sngk-rekap-pesanan-${getLocalDateKey(new Date())}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`EXPORT EXCEL (${rows.length} PESANAN) BERHASIL ✓`);
  }

  function exportBackupJSON() {
    const payload = { exportedAt: new Date().toISOString(), config, products, orders, poCampaigns, poOrders, waitlist };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sngk-webshop2-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('BACKUP DIUNDUH');
  }

  async function importBackupJSON(e) {
    const file = e.target.files?.[0];
    if (!file || !SB || !DB) return;
    const reader = new FileReader();
    reader.onload = async (ev) => {
      try {
        const data = JSON.parse(ev.target.result);
        if (Array.isArray(data.products) && data.products.length) {
          await SB.from('products').upsert(data.products.map((p, idx) => DB.mapProductToDB({ ...p, sortOrder: p.sortOrder || idx + 1 })), { onConflict: 'sku' });
        }
        if (data.config && typeof data.config === 'object') {
          await SB.from('store_settings').upsert(DB.mapSettingsToDB({ ...DEFAULT_CONFIG, ...data.config }), { onConflict: 'id' });
        }
        await refreshAllFromDB();
        showToast('BACKUP DIPULIHKAN');
      } catch {
        showToast('FILE JSON TIDAK VALID');
      }
    };
    reader.readAsText(file);
  }

  function renderAll() {
    renderOverview();
    renderCatalog();
    renderOrders();
    renderPO();
    renderWaitlist();
  }

  Object.assign(window, {
    submitAdminLogin, lockAdmin, refreshAllFromDB, switchTab,
    checkOwnerApprovalNow, requestOwnerApprovalAgain,
    setRevenueRange, setCatalogDept, renderCatalog, toggleFeatured, deleteProduct,
    openProductForm, closeProductForm, populateSubCategorySelect, setImageField, syncImagePreview,
    handleImageUpload, saveProductForm, recalcTotalStockFromSizes, updateMarginPreview,
    applyAuraPreset, updateAuraPreview,
    setOrderFilter, openVerifyModal, closeVerifyModal, updateVerifyApproveState, submitVerifyAction, adjustOrderStock, printShippingLabel, updateOrderField, deleteOrder,
    openOrderForm, closeOrderForm, saveOrderForm,
    syncQrisPreview, handleQrisUpload,
    setSplashImageField, syncSplashPreviews, handleSplashImageUpload,
    openPOCampaignForm, closePOCampaignForm, savePOCampaign, togglePOActive, deletePOCampaign,
    setPOImageField, syncPOImagePreview, handlePOImageUpload,
    updatePOOrderStatus, updatePOOrderField, openPOOrderEdit, closePOOrderEdit, recalcPOEditTotal, savePOOrderEdit, deletePOOrder, exportPORecapExcel, viewPaymentProof, deleteWaitlist,
    addShippingZoneRow, updateZoneDraft, removeZoneDraft,
    addFaqRow, updateFaqDraft, removeFaqDraft,
    saveSettings, syncSeedProductsToDB, exportOrdersCSV, exportBackupJSON, importBackupJSON
  });

  window.addEventListener('DOMContentLoaded', async () => {
    if (!SB) { setLoginError('Supabase SDK gagal dimuat.'); return; }
    const { data } = await SB.auth.getSession();
    if (data && data.session) await verifyAdminAndBoot(data.session);
  });
})();
