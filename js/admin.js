/* ==========================================================================
   SNGK. — Admin Studio Logic (Connected to Supabase: SNGK WEBSHOP2)
   Auth + Postgres CRUD + Storage Upload (product-images) + Realtime Sync
   ========================================================================== */

(function () {
  'use strict';

  const DB = window.SNGK_DB || null;
  const SB = DB && DB.client ? DB.client : null;
  const BUCKET = (DB && DB.bucket) || 'product-images';

  const DEFAULT_CONFIG = window.SNGK_STORE_CONFIG || {};
  const DEFAULT_PRODUCTS = Array.isArray(window.SNGK_PRODUCTS) ? window.SNGK_PRODUCTS : [];
  const TAXONOMY = Array.isArray(window.SNGK_TAXONOMY) ? window.SNGK_TAXONOMY : [];
  const ALL_SIZES = ['S', 'M', 'L', 'XL', 'XXL', 'ALL SIZE', 'ONE SIZE'];
  const ORDER_STATUSES = ['PENDING WA', 'CONFIRMED', 'QC', 'SHIPPED', 'DELIVERED'];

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
  let config = { ...DEFAULT_CONFIG };
  let products = [];
  let orders = [];
  let activeTab = 'overview';
  let catalogDept = 'ALL';
  let orderFilter = 'ALL';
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
    }, 2400);
  }

  function setLoginError(msg) {
    const err = document.getElementById('pin-error');
    if (!err) return;
    if (!msg) {
      err.classList.add('hidden');
      err.textContent = '';
    } else {
      err.classList.remove('hidden');
      err.textContent = msg;
    }
  }

  function setCloudStatus(text) {
    const el = document.getElementById('cloud-status-text');
    if (el) el.textContent = text;
  }

  // ---------- Supabase Auth ----------
  async function verifyAdminAndBoot(session) {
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
      setLoginError(`Gagal cek akses admin: ${error.message}. Pastikan supabase/schema.sql sudah dijalankan.`);
      return;
    }

    if (!adminRow) {
      await SB.auth.signOut();
      showLoginGate();
      setLoginError(`Akun ${session.user.email} belum terdaftar di tabel admin_users.`);
      return;
    }

    currentUser = session.user;
    document.getElementById('pin-gate')?.classList.add('hidden');
    document.getElementById('admin-app')?.classList.remove('hidden');
    setCloudStatus(`Supabase Live (${currentUser.email}) — SNGK WEBSHOP2`);
    await refreshAllFromDB();
  }

  function showLoginGate() {
    currentUser = null;
    document.getElementById('admin-app')?.classList.add('hidden');
    document.getElementById('pin-gate')?.classList.remove('hidden');
  }

  async function submitAdminLogin(e) {
    e.preventDefault();
    if (!SB) {
      setLoginError('Supabase SDK belum termuat.');
      return;
    }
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
      setLoginError('Email atau password salah. Pastikan user sudah dibuat di Supabase Authentication.');
      return;
    }

    await verifyAdminAndBoot(data.session);
  }

  async function lockAdmin() {
    if (SB) await SB.auth.signOut();
    showLoginGate();
    const pw = document.getElementById('auth-password');
    if (pw) pw.value = '';
    setLoginError('');
  }

  // ---------- Database Fetch ----------
  async function refreshAllFromDB() {
    if (!SB || !DB) return;
    try {
      const [prodRes, ordRes, setRes] = await Promise.all([
        SB.from('products').select('*').order('sort_order', { ascending: true }).order('id', { ascending: true }),
        SB.from('orders').select('*').order('created_at', { ascending: false }),
        SB.from('store_settings').select('*').eq('id', 1).maybeSingle()
      ]);

      if (!prodRes.error && Array.isArray(prodRes.data)) {
        products = prodRes.data.map(DB.mapProductFromDB).filter(Boolean);
      } else if (prodRes.error) {
        showToast('GAGAL MUAT PRODUK');
      }

      if (!ordRes.error && Array.isArray(ordRes.data)) {
        orders = ordRes.data.map(DB.mapOrderFromDB).filter(Boolean);
      }

      if (!setRes.error && setRes.data) {
        config = { ...DEFAULT_CONFIG, ...DB.mapSettingsFromDB(setRes.data) };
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
    ['overview', 'catalog', 'orders', 'settings'].forEach((t) => {
      document.getElementById(`tab-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    if (tab === 'settings') hydrateSettingsForm();
    if (tab === 'overview') renderOverview();
    if (tab === 'catalog') renderCatalog();
    if (tab === 'orders') renderOrders();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- Overview ----------
  function renderOverview() {
    const totalProducts = products.length;
    const totalStock = products.reduce((s, p) => s + (Number(p.stock) || 0), 0);
    const invValue = products.reduce((s, p) => s + (Number(p.price) || 0) * (Number(p.stock) || 0), 0);
    const lowItems = products.filter((p) => Number(p.stock) <= 4);
    const totalOrders = orders.length;
    const revenue = orders
      .filter((o) => o.status !== 'PENDING WA')
      .reduce((s, o) => s + (Number(o.total) || 0), 0);

    document.getElementById('kpi-grid').innerHTML = `
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Total Produk</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${totalProducts}</p>
        <p class="font-mono text-[10px] text-champagne mt-1">${products.filter((p) => p.featured).length} featured di hero</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Total Stok</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${totalStock}</p>
        <p class="font-mono text-[10px] text-ice mt-1">${lowItems.length} perlu restock/pantau</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Nilai Inventori</p>
        <p class="font-mono text-lg sm:text-2xl font-bold text-white mt-2 tabular-nums">${formatRp(invValue)}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Estimasi stok aktif</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Pesanan Masuk</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${totalOrders}</p>
        <p class="font-mono text-[10px] text-emerald-300 mt-1">Omzet terkonfirmasi: ${formatRp(revenue)}</p>
      </div>
    `;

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

    const lowEl = document.getElementById('low-stock-list');
    if (lowItems.length === 0) {
      lowEl.innerHTML = `<p class="text-xs text-zinc-400 font-mono py-6 text-center">Semua stok produk aman (&gt; 4 pcs).</p>`;
    } else {
      lowEl.innerHTML = lowItems
        .map(
          (p) => `
            <div class="flex items-center gap-3 p-2.5 rounded-2xl bg-black/35 border border-white/10">
              <img src="${escapeHtml(p.imageFront || p.image)}" alt="" class="w-10 h-12 rounded-lg object-cover shrink-0 border border-white/10" />
              <div class="flex-1 min-w-0">
                <p class="font-serif text-base font-medium truncate text-white">${escapeHtml(p.name)}</p>
                <p class="font-mono text-[9.5px] text-zinc-400">${escapeHtml(p.sku)} • ${escapeHtml(p.department || 'TOPS')}</p>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" onclick="adjustStock(${p.id}, -1)" class="w-7 h-7 rounded-full bg-white/10 hover:bg-white hover:text-obsidian font-mono text-xs">−</button>
                <span class="font-mono text-xs w-6 text-center tabular-nums text-champagne font-bold">${p.stock}</span>
                <button type="button" onclick="adjustStock(${p.id}, 1)" class="w-7 h-7 rounded-full bg-white/10 hover:bg-white hover:text-obsidian font-mono text-xs">+</button>
              </div>
            </div>
          `
        )
        .join('');
    }

    const ordEl = document.getElementById('overview-orders');
    if (orders.length === 0) {
      ordEl.innerHTML = `<p class="text-xs text-zinc-400 font-mono py-6 text-center">Belum ada pesanan masuk di Supabase.</p>`;
    } else {
      ordEl.innerHTML = orders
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

  function setCatalogDept(id) {
    catalogDept = id;
    renderAdminDeptFilters();
    renderCatalog();
  }

  function renderCatalog() {
    renderAdminDeptFilters();
    const list = document.getElementById('admin-catalog-list');
    const q = (document.getElementById('admin-search')?.value || '').trim().toLowerCase();

    const filtered = products.filter((p) => {
      const matchDept = catalogDept === 'ALL' || (p.department || 'TOPS') === catalogDept;
      const matchQ =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.colorway || '').toLowerCase().includes(q);
      return matchDept && matchQ;
    });

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="glass-panel rounded-3xl p-12 text-center">
          <p class="font-serif text-2xl italic text-zinc-300">Belum ada produk di kategori ini.</p>
          <button type="button" onclick="openProductForm()" class="mt-4 px-5 py-2 rounded-full bg-white text-obsidian font-mono text-[10px] font-bold uppercase tracking-[0.14em] hover:bg-champagne">
            + TAMBAH PRODUK
          </button>
        </div>
      `;
      return;
    }

    list.innerHTML = filtered
      .map((p) => {
        const hasBack = Boolean(p.imageBack && p.imageFront);
        return `
          <div class="glass-panel rounded-3xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
            <div class="flex items-center gap-3.5 flex-1 min-w-0">
              <img src="${escapeHtml(p.imageFront || p.imageBack || p.image)}" alt="${escapeHtml(p.name)}"
                   class="w-16 h-20 rounded-2xl object-cover border border-white/10 shrink-0 bg-black/40" />
              <div class="flex-1 min-w-0">
                <div class="flex flex-wrap items-center gap-2 mb-1">
                  <span class="font-mono text-[10px] text-zinc-500">${escapeHtml(p.sku)}</span>
                  <span class="px-2 py-0.5 rounded-full border text-[8.5px] font-mono ${statusBadgeClass(p.status)}">${escapeHtml(p.status)}</span>
                  <span class="font-mono text-[9px] text-zinc-400 uppercase">${escapeHtml(p.department || 'TOPS')} / ${escapeHtml(p.subCategory || p.category)}</span>
                  ${p.featured ? `<span class="px-2 py-0.5 rounded-full bg-champagne/15 text-champagne font-mono text-[8.5px]">HERO</span>` : ''}
                  ${hasBack ? `<span class="px-2 py-0.5 rounded-full bg-white/10 text-zinc-300 font-mono text-[8.5px]">F+B</span>` : ''}
                </div>
                <h4 class="font-serif text-xl font-medium text-white truncate">${escapeHtml(p.name)}</h4>
                <p class="font-mono text-xs text-zinc-300 mt-0.5 tabular-nums">${formatRp(p.price)} <span class="text-zinc-500">• ${escapeHtml(p.colorway || '-')}</span></p>
              </div>
            </div>

            <div class="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-end gap-2 pt-3 sm:pt-0 border-t sm:border-t-0 border-white/10">
              <div class="flex items-center gap-2 bg-black/40 border border-white/10 rounded-full px-2.5 py-1">
                <button type="button" onclick="adjustStock(${p.id}, -1)" aria-label="Kurangi stok" class="w-6 h-6 rounded-full hover:bg-white/15 font-mono text-sm">−</button>
                <span class="font-mono text-xs min-w-[26px] text-center tabular-nums font-bold">${p.stock}</span>
                <button type="button" onclick="adjustStock(${p.id}, 1)" aria-label="Tambah stok" class="w-6 h-6 rounded-full hover:bg-white/15 font-mono text-sm">+</button>
              </div>

              <div class="flex items-center gap-1.5">
                <button type="button" onclick="toggleFeatured(${p.id})" title="Toggle Hero Spotlight"
                        class="px-3 py-1.5 rounded-full border font-mono text-[9.5px] uppercase transition-colors ${
                          p.featured ? 'border-champagne/50 bg-champagne/15 text-champagne' : 'border-white/15 text-zinc-400 hover:text-white'
                        }">★</button>
                <button type="button" onclick="openProductForm(${p.id})" class="px-3.5 py-1.5 rounded-full border border-white/20 font-mono text-[9.5px] uppercase text-white hover:bg-white hover:text-obsidian transition-colors">EDIT</button>
                <button type="button" onclick="deleteProduct(${p.id})" class="px-3 py-1.5 rounded-full border border-red-400/25 font-mono text-[9.5px] uppercase text-red-300 hover:bg-red-500/20 transition-colors">DEL</button>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  async function adjustStock(id, delta) {
    const p = products.find((x) => x.id === id);
    if (!p || !SB) return;
    const newStock = Math.max(0, (Number(p.stock) || 0) + delta);
    const newStatus = computeStatus(newStock, 'AUTO');

    const { error } = await SB.from('products').update({ stock: newStock, status: newStatus }).eq('id', id);
    if (error) {
      showToast(`GAGAL UPDATE: ${error.message}`);
      return;
    }
    p.stock = newStock;
    p.status = newStatus;
    renderOverview();
    renderCatalog();
    showToast(`${p.sku} STOK: ${newStock}`);
  }

  async function toggleFeatured(id) {
    const p = products.find((x) => x.id === id);
    if (!p || !SB) return;
    const next = !p.featured;
    const { error } = await SB.from('products').update({ featured: next }).eq('id', id);
    if (error) {
      showToast(`GAGAL: ${error.message}`);
      return;
    }
    p.featured = next;
    renderCatalog();
    renderOverview();
    showToast(next ? `${p.sku} DITAMBAHKAN KE HERO` : `${p.sku} DIHAPUS DARI HERO`);
  }

  async function deleteProduct(id) {
    const p = products.find((x) => x.id === id);
    if (!p || !SB) return;
    if (!confirm(`Hapus produk ${p.name} (${p.sku}) dari Supabase?`)) return;
    const { error } = await SB.from('products').delete().eq('id', id);
    if (error) {
      showToast(`GAGAL HAPUS: ${error.message}`);
      return;
    }
    products = products.filter((x) => x.id !== id);
    renderCatalog();
    renderOverview();
    showToast(`${p.sku} DIHAPUS`);
  }

  // ---------- Product Add / Edit Modal ----------
  function populateDeptSelect() {
    const sel = document.getElementById('pf-dept');
    if (!sel) return;
    sel.innerHTML = TAXONOMY.filter((d) => d.id !== 'ALL')
      .map((d) => `<option value="${d.id}">${escapeHtml(d.label)}</option>`)
      .join('');
  }

  function populateSubCategorySelect(selectedSub) {
    const deptId = document.getElementById('pf-dept').value;
    const subSel = document.getElementById('pf-sub');
    const dept = TAXONOMY.find((d) => d.id === deptId);
    const subs = (dept?.subCategories || []).filter((s) => s.id !== 'ALL');
    subSel.innerHTML = subs.length
      ? subs.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(s.label)}</option>`).join('')
      : `<option value="OTHER">OTHER</option>`;
    if (selectedSub) subSel.value = selectedSub;
  }

  function populateAssetPickers() {
    document.querySelectorAll('#product-form-modal select[onchange*="setImageField"]').forEach((sel) => {
      sel.innerHTML = `<option value="">Pilih aset bawaan...</option>` + BUILTIN_ASSETS.map((a) => `<option value="${a}">${a.replace('assets/', '')}</option>`).join('');
    });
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

  function setImageField(side, val) {
    document.getElementById(`pf-img-${side}`).value = val;
    syncImagePreview(side);
  }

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
          canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error('Gagal kompres foto'))),
            'image/jpeg',
            0.84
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
      const blob = await compressImageToBlob(file);
      const sku = (document.getElementById('pf-sku').value || 'item').toLowerCase().replace(/[^a-z0-9-_]/g, '');
      const path = `${sku}-${side}-${Date.now()}.jpg`;

      const { error } = await SB.storage.from(BUCKET).upload(path, blob, {
        contentType: 'image/jpeg',
        upsert: true
      });
      if (error) throw error;

      const { data: pub } = SB.storage.from(BUCKET).getPublicUrl(path);
      if (pub && pub.publicUrl) {
        setImageField(side, pub.publicUrl);
        showToast('UPLOAD SUKSES');
      }
    } catch (err) {
      console.error(err);
      showToast(`UPLOAD GAGAL: ${err.message || 'Cek bucket'}`);
    }
  }

  function openProductForm(id) {
    populateDeptSelect();
    populateAssetPickers();
    const editing = id ? products.find((x) => x.id === id) : null;

    document.getElementById('pf-title').textContent = editing ? `Edit ${editing.sku}` : 'Tambah Produk';
    document.getElementById('pf-id').value = editing ? editing.id : '';
    document.getElementById('pf-name').value = editing ? editing.name : '';
    document.getElementById('pf-sku').value = editing ? editing.sku : `SGK-${String(products.length + 1).padStart(2, '0')}`;
    document.getElementById('pf-dept').value = editing ? (editing.department || 'TOPS') : 'TOPS';
    populateSubCategorySelect(editing ? editing.subCategory : undefined);
    document.getElementById('pf-chart').value = editing ? (editing.sizeChartType || 'tee') : 'tee';
    document.getElementById('pf-price').value = editing ? editing.price : 165000;
    document.getElementById('pf-stock').value = editing ? editing.stock : 10;
    document.getElementById('pf-status').value = 'AUTO';
    document.getElementById('pf-color').value = editing ? (editing.colorway || '') : '';
    document.getElementById('pf-gsm').value = editing ? (editing.gsm || '') : '240 GSM Combed Cotton';
    document.getElementById('pf-fit').value = editing ? (editing.fit || '') : '';
    document.getElementById('pf-default-side').value = editing ? (editing.defaultSide || 'FRONT') : 'FRONT';
    document.getElementById('pf-featured').checked = editing ? Boolean(editing.featured) : false;
    document.getElementById('pf-desc').value = editing ? (editing.desc || '') : '';
    document.getElementById('pf-img-front').value = editing ? (editing.imageFront || '') : '';
    document.getElementById('pf-img-back').value = editing ? (editing.imageBack || '') : '';
    syncImagePreview('front');
    syncImagePreview('back');
    renderSizeCheckboxes(editing ? editing.sizes : ['S', 'M', 'L', 'XL', 'XXL']);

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
    const stock = Math.max(0, parseInt(document.getElementById('pf-stock').value, 10) || 0);
    const statusMode = document.getElementById('pf-status').value;
    const sizes = Array.from(document.querySelectorAll('#pf-sizes input:checked')).map((el) => el.value);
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
      stock,
      status: computeStatus(stock, statusMode),
      featured: document.getElementById('pf-featured').checked,
      colorway: document.getElementById('pf-color').value.trim() || 'Matte Black',
      gsm: document.getElementById('pf-gsm').value.trim() || 'Heavyweight Material',
      fit: document.getElementById('pf-fit').value.trim() || 'Standard Fit',
      photoView: defaultSide === 'BACK' ? 'BACK VIEW' : 'FRONT VIEW',
      defaultSide,
      image: defaultSide === 'BACK' ? (back || primary) : primary,
      imageFront: front,
      imageBack: back,
      imageFocus: 'center 30%',
      sizes: sizes.length ? sizes : ['ALL SIZE'],
      sizeChartType: document.getElementById('pf-chart').value,
      desc: document.getElementById('pf-desc').value.trim() || 'Rilisan resmi SNGK. Issue 01.',
      sortOrder: idVal ? (products.find((p) => p.id === Number(idVal))?.sortOrder || 0) : products.length + 1
    };

    const row = DB.mapProductToDB(model);
    let res;
    if (idVal) {
      res = await SB.from('products').update(row).eq('id', Number(idVal)).select().single();
    } else {
      res = await SB.from('products').insert(row).select().single();
    }

    if (res.error) {
      showToast(`GAGAL SIMPAN: ${res.error.message}`);
      return;
    }

    await refreshAllFromDB();
    closeProductForm();
    showToast(`${model.sku} TERSIMPAN KE CLOUD`);
  }

  // ---------- Orders Management ----------
  function renderOrderStatusFilters() {
    const wrap = document.getElementById('order-status-filters');
    if (!wrap) return;
    const all = ['ALL', ...ORDER_STATUSES];
    wrap.innerHTML = all
      .map((st) => {
        const cnt = st === 'ALL' ? orders.length : orders.filter((o) => (o.status || 'PENDING WA') === st).length;
        const active = orderFilter === st;
        return `
          <button type="button" onclick="setOrderFilter('${st}')"
                  class="shrink-0 px-3.5 py-1.5 rounded-full font-mono text-[9.5px] tracking-[0.12em] uppercase border transition-all ${
                    active ? 'bg-white text-obsidian border-white font-bold' : 'border-white/15 text-zinc-300 hover:border-white'
                  }">
            ${st} (${cnt})
          </button>
        `;
      })
      .join('');
  }

  function setOrderFilter(st) {
    orderFilter = st;
    renderOrderStatusFilters();
    renderOrders();
  }

  function renderOrders() {
    renderOrderStatusFilters();
    const list = document.getElementById('admin-orders-list');
    const filtered = orderFilter === 'ALL' ? orders : orders.filter((o) => (o.status || 'PENDING WA') === orderFilter);

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="glass-panel rounded-3xl p-12 text-center">
          <p class="font-serif text-2xl italic text-zinc-300">Belum ada pesanan pada status ini.</p>
          <p class="font-mono text-[10px] text-zinc-500 mt-1.5">Pesanan checkout WhatsApp dari pembeli otomatis masuk ke sini.</p>
        </div>
      `;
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
                  ${o.waAdmin ? `<span class="px-2 py-0.5 rounded-full bg-white/10 text-[9px] text-zinc-300">${escapeHtml(o.waAdmin)}</span>` : ''}
                </div>
                <p class="font-serif text-xl font-medium text-white mt-0.5">${escapeHtml(o.name || 'Pembeli')}</p>
                <p class="text-xs text-zinc-400">${escapeHtml(o.address || '-')}${o.phone ? ` • ${escapeHtml(o.phone)}` : ''}</p>
                <p class="font-mono text-[10px] text-champagne mt-1">${escapeHtml(itemsText)}</p>
              </div>
              <div class="text-right">
                <p class="font-mono text-base font-bold text-white tabular-nums">${formatRp(o.total)}</p>
                <button type="button" onclick="deleteOrder(${o.id}, '${escapeHtml(o.code)}')" class="font-mono text-[9.5px] text-red-300/80 hover:text-red-300 mt-1">HAPUS</button>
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

  async function updateOrderField(orderId, dbField, value) {
    if (!SB) return;
    const { error } = await SB.from('orders').update({ [dbField]: value }).eq('id', orderId);
    if (error) {
      showToast(`GAGAL UPDATE: ${error.message}`);
      return;
    }
    const o = orders.find((x) => x.id === orderId);
    if (o) {
      if (dbField === 'tracking_no') o.trackingNo = value;
      else o[dbField] = value;
      showToast(`#${o.code} DIPERBARUI`);
    }
    renderOverview();
    if (dbField === 'status') renderOrderStatusFilters();
  }

  async function deleteOrder(orderId, code) {
    if (!SB || !confirm(`Hapus pesanan #${code}?`)) return;
    const { error } = await SB.from('orders').delete().eq('id', orderId);
    if (error) {
      showToast(`GAGAL HAPUS: ${error.message}`);
      return;
    }
    orders = orders.filter((o) => o.id !== orderId);
    renderOrders();
    renderOverview();
    showToast('PESANAN DIHAPUS');
  }

  function openOrderForm() {
    document.getElementById('of-name').value = '';
    document.getElementById('of-phone').value = '';
    document.getElementById('of-total').value = '';
    document.getElementById('of-addr').value = '';
    document.getElementById('of-notes').value = '';
    document.getElementById('of-status').value = 'CONFIRMED';
    const m = document.getElementById('order-form-modal');
    m.classList.remove('hidden');
    m.classList.add('flex');
  }

  function closeOrderForm() {
    const m = document.getElementById('order-form-modal');
    m.classList.add('hidden');
    m.classList.remove('flex');
  }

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

    if (error) {
      showToast(`GAGAL SIMPAN: ${error.message}`);
      return;
    }

    await refreshAllFromDB();
    closeOrderForm();
    showToast(`#${code} DITAMBAHKAN`);
  }

  // ---------- Settings & Backup ----------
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
      origin: document.getElementById('set-origin').value.trim()
    };

    const { error } = await SB.from('store_settings').upsert(DB.mapSettingsToDB(nextCfg), { onConflict: 'id' });
    if (error) {
      showToast(`GAGAL SIMPAN: ${error.message}`);
      return;
    }
    config = nextCfg;
    showToast('PENGATURAN DISIMPAN KE CLOUD');
  }

  async function syncSeedProductsToDB() {
    if (!SB || !DB || !confirm('Sinkronkan 6 produk bawaan Issue 01 ke Supabase (upsert berdasarkan SKU)?')) return;
    const rows = DEFAULT_PRODUCTS.map((p, idx) => DB.mapProductToDB({ ...p, sortOrder: idx + 1 }));
    const { error } = await SB.from('products').upsert(rows, { onConflict: 'sku' });
    if (error) {
      showToast(`GAGAL SYNC: ${error.message}`);
      return;
    }
    await refreshAllFromDB();
    showToast('6 PRODUK DISINKRONKAN');
  }

  function exportBackupJSON() {
    const payload = { exportedAt: new Date().toISOString(), config, products, orders };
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
          const rows = data.products.map((p, idx) => DB.mapProductToDB({ ...p, sortOrder: p.sortOrder || idx + 1 }));
          await SB.from('products').upsert(rows, { onConflict: 'sku' });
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
  }

  Object.assign(window, {
    submitAdminLogin,
    lockAdmin,
    refreshAllFromDB,
    switchTab,
    setCatalogDept,
    renderCatalog,
    adjustStock,
    toggleFeatured,
    deleteProduct,
    openProductForm,
    closeProductForm,
    populateSubCategorySelect,
    setImageField,
    syncImagePreview,
    handleImageUpload,
    saveProductForm,
    setOrderFilter,
    updateOrderField,
    deleteOrder,
    openOrderForm,
    closeOrderForm,
    saveOrderForm,
    saveSettings,
    syncSeedProductsToDB,
    exportBackupJSON,
    importBackupJSON
  });

  window.addEventListener('DOMContentLoaded', async () => {
    if (!SB) {
      setLoginError('Supabase SDK gagal dimuat.');
      return;
    }
    const { data } = await SB.auth.getSession();
    if (data && data.session) {
      await verifyAdminAndBoot(data.session);
    }
  });
})();
