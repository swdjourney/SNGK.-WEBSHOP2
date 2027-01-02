/* ==========================================================================
   SNGK. — Security & Activity Monitor (Owner Only: swd.journey@gmail.com)
   Features: Live Feed, Severity Alerts, Payment Integrity Check,
             1-Click Lockdown, Filtered Excel Export, Auto-Clean >7 Days.
   ========================================================================== */

(function () {
  'use strict';

  const OWNER_EMAIL = 'swd.journey@gmail.com';
  const DB = window.SNGK_DB || null;
  const SB = DB && DB.client ? DB.client : null;
  const PROOF_BUCKET = (DB && DB.proofBucket) || 'payment-proofs';

  const TABS = [
    { id: 'ALL', label: 'Semua' },
    { id: 'HIGH', label: 'Alert Risiko' },
    { id: 'UPLOAD', label: 'Upload Foto' },
    { id: 'ORDER_PO', label: 'Order & PO' },
    { id: 'ADMIN', label: 'Admin' },
    { id: 'USER', label: 'User' }
  ];

  let currentUser = null;
  let isReadOnlyViewer = false;
  let logs = [];
  let settings = null;
  let pendingOrders = 0;
  let pendingPO = 0;
  let activeTab = 'ALL';
  let activeRange = '7D';
  let activeView = 'overview';
  let deviceFilter = '';
  let accessRequests = [];
  let adminOverview = [];
  let blockedActors = [];
  let auditOrders = [];
  let auditPoOrders = [];
  let v10Missing = false;
  let seenLogIds = new Set();
  let hasInitialLoad = false;
  let lastKpiVals = { total: 0, high: 0, upload: 0, tx: 0 };
  let refreshTimer = null;
  let realtimeChannel = null;
  let accessChannel = null;
  let toastTimer = null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function jsAttr(str) {
    return escapeHtml(String(str == null ? '' : str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/[\r\n]/g, ' '));
  }

  function excelText(val) {
    let s = String(val == null ? '' : val);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return escapeHtml(s);
  }

  function formatWIB(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    }) + ' WIB';
  }

  function showToast(msg) {
    const t = document.getElementById('sec-toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.remove('opacity-0', '-translate-y-2', 'pointer-events-none');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.classList.add('opacity-0', '-translate-y-2', 'pointer-events-none');
    }, 2600);
  }

  function setLoginError(msg) {
    const el = document.getElementById('sec-login-error');
    if (!el) return;
    el.classList.toggle('hidden', !msg);
    el.textContent = msg || '';
  }

  function showGate() {
    stopAutoRefresh();
    if (realtimeChannel && SB) {
      SB.removeChannel(realtimeChannel);
      realtimeChannel = null;
    }
    if (accessChannel && SB) {
      SB.removeChannel(accessChannel);
      accessChannel = null;
    }
    document.getElementById('sec-login-gate').classList.remove('hidden');
    document.getElementById('sec-app').classList.add('hidden');
  }

  function applyReadOnlyUI() {
    const ro = Boolean(isReadOnlyViewer);
    document.getElementById('sec-readonly-banner')?.classList.toggle('hidden', !ro);
    document.getElementById('sec-tg-test-btn')?.classList.toggle('hidden', ro);
    document.getElementById('sec-lockdown-btn')?.classList.toggle('hidden', ro);
    document.getElementById('sec-lockdown-readonly')?.classList.toggle('hidden', !ro);
    document.getElementById('sec-cleanup-btn')?.classList.toggle('hidden', ro);
    document.getElementById('sec-approval-card')?.classList.toggle('hidden', ro);
    document.getElementById('sec-blacklist-form')?.classList.toggle('hidden', ro);
    if (ro) {
      document.getElementById('sec-approval-banner')?.classList.add('hidden');
      document.getElementById('sec-pending-req-badge')?.classList.add('hidden');
    }
    const rolePill = document.getElementById('sec-role-pill');
    if (rolePill) {
      rolePill.innerHTML = ro
        ? `<span class="w-1.5 h-1.5 rounded-full bg-ice animate-pulse"></span>Staf Admin (Read-Only)`
        : `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>Super Admin RLS Aktif`;
      rolePill.className = ro ? 'inline-flex items-center gap-1.5 text-ice' : 'inline-flex items-center gap-1.5 text-emerald-300';
    }
  }

  function showApp() {
    document.getElementById('sec-login-gate').classList.add('hidden');
    document.getElementById('sec-app').classList.remove('hidden');
    const em = document.getElementById('sec-owner-email');
    if (em) em.textContent = currentUser?.email || OWNER_EMAIL;
    applyReadOnlyUI();
  }

  async function verifyOwnerAndBoot(session) {
    if (!session || !session.user) {
      showGate();
      return;
    }
    const email = String(session.user.email || '').toLowerCase();
    let isOwner = email === OWNER_EMAIL;
    if (isOwner) {
      try {
        const { data } = await SB.rpc('is_owner');
        if (data === false) isOwner = false;
      } catch {
        // Fallback email check before v9 SQL is installed
      }
    }

    let canView = isOwner;
    if (!isOwner) {
      try {
        const { data, error } = await SB.rpc('can_view_security');
        if (!error && data === true) canView = true;
      } catch {
        // v11 SQL not yet installed — keep strictly Super Admin only
      }
    }

    if (!canView) {
      await SB.auth.signOut();
      setLoginError('Akses Security Monitor belum diizinkan oleh Super Admin untuk akun/perangkat ini.');
      DB.logActivity({
        category: 'AUTH',
        action: 'LOGIN_FAIL',
        severity: 'HIGH',
        actor_name: email || 'Akun Non-Super Admin',
        summary: `Percobaan akses /security.html ditolak untuk ${email || 'anonim'}`
      });
      showGate();
      return;
    }

    isReadOnlyViewer = !isOwner;
    currentUser = session.user;
    showApp();
    setSecView(activeView);
    renderTabs();
    await refreshAll();
    subscribeRealtime();
    toggleAutoRefresh();
    runSelfCheck(true);
  }

  async function submitOwnerLogin(e) {
    e.preventDefault();
    if (!SB) return;
    const email = document.getElementById('sec-email').value.trim();
    const password = document.getElementById('sec-password').value;
    const btn = document.getElementById('sec-login-btn');
    setLoginError('');
    btn.disabled = true;
    btn.textContent = 'MEMERIKSA...';

    const { data, error } = await SB.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    btn.textContent = 'BUKA MONITOR →';

    if (error) {
      setLoginError('Email atau password salah.');
      const res = await DB.logActivity({
        category: 'AUTH',
        action: 'LOGIN_FAIL',
        severity: 'WARN',
        actor_name: email,
        summary: `Gagal login /security.html (${email})`
      });
      if (res && res.high_risk) {
        DB.notifyOrderEdge({
          kind: 'order',
          code: 'SECURITY-ALERT',
          name: 'BRUTE FORCE DETECTED',
          notes: `⚠️ ${res.fail_count}x gagal login /security.html (${email}) dari ${DB.getDeviceInfo()} [${DB.getDeviceId()}]`
        });
      }
      return;
    }

    DB.logActivity({
      category: 'AUTH',
      action: 'LOGIN_OK',
      severity: 'INFO',
      summary: `Super Admin membuka Security Monitor (${email})`
    });
    await verifyOwnerAndBoot(data.session);
  }

  async function logoutOwner() {
    if (SB) {
      await DB.logActivity({
        category: 'AUTH',
        action: 'LOGOUT',
        severity: 'INFO',
        summary: `Super Admin logout dari Security Monitor (${currentUser?.email || ''})`
      });
      await SB.auth.signOut();
    }
    currentUser = null;
    showGate();
    const pw = document.getElementById('sec-password');
    if (pw) pw.value = '';
    setLoginError('');
  }

  function subscribeRealtime() {
    if (!SB) return;
    if (!realtimeChannel) {
      try {
        realtimeChannel = SB.channel('sngk-activity-feed')
          .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'activity_logs' }, () => {
            refreshAll();
          })
          .subscribe((status) => {
            const pill = document.getElementById('sec-realtime-pill');
            if (pill && status === 'SUBSCRIBED') {
              pill.textContent = 'Live Realtime • Auto-Clean 7 Hari';
            }
          });
      } catch {
        // Fallback gracefully to auto-refresh interval
      }
    }
    if (!accessChannel) {
      try {
        accessChannel = SB.channel('sngk-admin-access-requests')
          .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_access_requests' }, () => {
            loadAccessPanel();
          })
          .subscribe();
      } catch {
        // Ignore if v10 SQL not yet installed
      }
    }
  }

  function stopAutoRefresh() {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  }

  function toggleAutoRefresh() {
    stopAutoRefresh();
    const chk = document.getElementById('sec-auto-refresh');
    if (chk && chk.checked) {
      refreshTimer = setInterval(refreshAll, 15000);
    }
  }

  async function refreshAll() {
    if (!SB) return;
    // Live check untuk Staf Admin Read-Only: jika izin dicabut Super Admin, langsung keluar
    if (isReadOnlyViewer && currentUser) {
      try {
        const { data, error } = await SB.rpc('can_view_security');
        if (!error && data !== true) {
          await SB.auth.signOut();
          currentUser = null;
          isReadOnlyViewer = false;
          setLoginError('Akses lihat Security Monitor telah dicabut oleh Super Admin.');
          showGate();
          return;
        }
      } catch { /* ignore transient error */ }
    }
    try {
      const [logRes, setRes, ordRes, poRes] = await Promise.all([
        SB.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(500),
        SB.from('store_settings').select('*').eq('id', 1).maybeSingle(),
        SB.from('orders').select('id', { count: 'exact', head: true }).eq('status', 'WAITING VERIFY'),
        SB.from('po_orders').select('id', { count: 'exact', head: true }).eq('status', 'WAITING VERIFY')
      ]);

      if (logRes.error) {
        if (/activity_logs/i.test(logRes.error.message || '')) {
          document.getElementById('sec-logs-list').innerHTML = `
            <div class="rounded-2xl bg-amber-400/10 border border-amber-400/30 p-6 text-center space-y-2">
              <p class="font-mono text-xs text-amber-200 font-bold">SQL v9 belum dijalankan di Supabase</p>
              <p class="text-xs text-zinc-300">Jalankan file <code class="text-champagne">supabase/schema-security-v9.sql</code> di Supabase Dashboard → SQL Editor → Run.</p>
            </div>
          `;
        } else {
          showToast(`GAGAL MUAT LOG: ${logRes.error.message}`);
        }
      } else {
        logs = Array.isArray(logRes.data) ? logRes.data : [];
      }

      if (!setRes.error && setRes.data) {
        settings = DB.mapSettingsFromDB(setRes.data);
      }
      pendingOrders = ordRes.count || 0;
      pendingPO = poRes.count || 0;

      renderThreatRadar();
      renderWaveform();
      renderKPIs();
      renderIntegrityPanel();
      renderPendingNotice();
      renderTabs();
      if (!logRes.error) {
        renderLogs();
        seenLogIds = new Set(logs.map((l) => l.id));
        hasInitialLoad = true;
      }
      await loadAccessPanel();
      await loadAuditPanel();
    } catch (err) {
      showToast(`ERROR: ${err.message}`);
    }
  }

  function setSecView(view) {
    activeView = ['overview', 'logs', 'audit', 'access'].includes(view) ? view : 'overview';
    ['overview', 'logs', 'audit', 'access'].forEach((v) => {
      const panel = document.getElementById(`sec-panel-${v}`);
      if (panel) panel.classList.toggle('hidden', v !== activeView);
    });
    document.querySelectorAll('.sec-view-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.view === activeView);
    });
    if (activeView === 'access') loadAccessPanel();
    if (activeView === 'audit') loadAuditPanel();
    if (activeView === 'logs') renderLogs();
  }

  // ---------- Audit Pembayaran (Anti-Fraud & Rekonsiliasi) ----------
  const ORDER_CONFIRMED_STATES = new Set(['CONFIRMED', 'QC', 'SHIPPED', 'DELIVERED']);
  const PO_CONFIRMED_STATES = new Set(['PAID DP', 'LUNAS', 'PRODUCTION', 'SHIPPED', 'DONE']);

  function formatRp(n) {
    return 'Rp ' + Math.max(0, Math.round(Number(n) || 0)).toLocaleString('id-ID');
  }

  function buildAuditRows() {
    const rows = [];
    auditOrders.forEach((o) => {
      const isConf = ORDER_CONFIRMED_STATES.has(o.status);
      rows.push({
        kind: 'ORDER',
        code: o.code || '-',
        name: o.customer_name || 'Pembeli',
        phone: o.customer_phone || '',
        total: Number(o.total) || 0,
        method: o.payment_method || 'TRANSFER',
        status: o.status || '-',
        isConfirmed: isConf,
        isWaiting: o.status === 'WAITING VERIFY',
        isRejected: o.status === 'REJECTED',
        verifier: String(o.verified_by || '').trim(),
        verifiedAt: o.verified_at || null,
        rejectReason: o.reject_reason || '',
        proofPath: o.payment_proof_path || '',
        createdAt: o.created_at || null,
        detail: `${o.shipping_zone || '-'} • Kode Unik: ${Number(o.unique_code) || 0}`,
        noVerifierAnomaly: isConf && !String(o.verified_by || '').trim()
      });
    });
    auditPoOrders.forEach((p) => {
      const isConf = PO_CONFIRMED_STATES.has(p.status);
      rows.push({
        kind: 'PO',
        code: p.code || '-',
        name: p.customer_name || 'Pembeli PO',
        phone: p.customer_phone || '',
        total: Number(p.total) || 0,
        method: 'PO TRANSFER',
        status: p.status || '-',
        isConfirmed: isConf,
        isWaiting: p.status === 'WAITING VERIFY',
        isRejected: p.status === 'REJECTED',
        verifier: String(p.verified_by || '').trim(),
        verifiedAt: p.verified_at || null,
        rejectReason: p.reject_reason || '',
        proofPath: p.payment_proof_path || '',
        createdAt: p.created_at || null,
        detail: `${p.product_title || 'Open PO'} (${p.size || '-'}) x${p.qty || 1}`,
        noVerifierAnomaly: isConf && !String(p.verified_by || '').trim()
      });
    });
    rows.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    return rows;
  }

  function getAuditAnomalies() {
    return logs.filter((l) => {
      if (['ORDER_DELETE', 'PO_DELETE', 'SECURITY_CONFIG_CHANGED'].includes(l.action)) return true;
      if (l.action === 'PO_UPDATE' && /Total:|Qty:/i.test(l.diff_detail || '')) return true;
      if (l.action === 'PRODUCT_UPDATE' && l.severity === 'HIGH') return true;
      return false;
    });
  }

  async function loadAuditPanel() {
    if (!SB) return;
    try {
      const [ordRes, poRes] = await Promise.all([
        SB.from('orders').select('*').order('created_at', { ascending: false }).limit(400),
        SB.from('po_orders').select('*').order('created_at', { ascending: false }).limit(400)
      ]);
      if (!ordRes.error && Array.isArray(ordRes.data)) auditOrders = ordRes.data;
      if (!poRes.error && Array.isArray(poRes.data)) auditPoOrders = poRes.data;
      renderAuditPanel();
    } catch {
      // Keep calm on transient errors
    }
  }

  function renderAuditPanel() {
    const rows = buildAuditRows();
    const anomalies = getAuditAnomalies();
    const noVerifierRows = rows.filter((r) => r.noVerifierAnomaly);
    const totalAnomalyCount = anomalies.length + noVerifierRows.length;

    const badge = document.getElementById('sec-audit-anomaly-badge');
    if (badge) {
      badge.textContent = String(totalAnomalyCount);
      badge.classList.toggle('hidden', totalAnomalyCount <= 0);
    }

    const confirmedTotal = rows.filter((r) => r.isConfirmed).reduce((s, r) => s + r.total, 0);
    const confirmedCount = rows.filter((r) => r.isConfirmed).length;
    const waitingRows = rows.filter((r) => r.isWaiting);
    const waitingTotal = waitingRows.reduce((s, r) => s + r.total, 0);
    const rejectedCount = rows.filter((r) => r.isRejected).length;
    const deletedCount = logs.filter((l) => ['ORDER_DELETE', 'PO_DELETE'].includes(l.action)).length;

    const kpiWrap = document.getElementById('sec-audit-kpis');
    if (kpiWrap) {
      kpiWrap.innerHTML = `
        <div class="glass-panel rounded-3xl p-4 sm:p-5">
          <p class="font-mono text-[9px] tracking-[0.18em] text-emerald-300/80 uppercase">Uang Terkonfirmasi</p>
          <p class="font-serif text-2xl sm:text-3xl font-semibold text-white mt-1 tabular-nums">${formatRp(confirmedTotal)}</p>
          <p class="font-mono text-[10px] text-zinc-400 mt-1">${confirmedCount} transaksi Order &amp; PO</p>
        </div>
        <div class="glass-panel rounded-3xl p-4 sm:p-5">
          <p class="font-mono text-[9px] tracking-[0.18em] text-amber-200/80 uppercase">Menunggu Verifikasi</p>
          <p class="font-serif text-2xl sm:text-3xl font-semibold text-amber-200 mt-1 tabular-nums">${formatRp(waitingTotal)}</p>
          <p class="font-mono text-[10px] text-zinc-400 mt-1">${waitingRows.length} bukti perlu dicek</p>
        </div>
        <div class="glass-panel rounded-3xl p-4 sm:p-5">
          <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Ditolak / Dihapus (7H)</p>
          <p class="font-serif text-2xl sm:text-3xl font-semibold text-zinc-200 mt-1 tabular-nums">${rejectedCount} / ${deletedCount}</p>
          <p class="font-mono text-[10px] text-zinc-400 mt-1">${rejectedCount} ditolak • ${deletedCount} dihapus</p>
        </div>
        <div class="glass-panel rounded-3xl p-4 sm:p-5 ${totalAnomalyCount > 0 ? 'border-red-400/45' : ''}">
          <p class="font-mono text-[9px] tracking-[0.18em] text-red-300/80 uppercase">Anomali Integritas</p>
          <p class="font-serif text-2xl sm:text-3xl font-semibold ${totalAnomalyCount > 0 ? 'text-red-400' : 'text-emerald-300'} mt-1 tabular-nums">${totalAnomalyCount}</p>
          <p class="font-mono text-[10px] text-zinc-400 mt-1">${noVerifierRows.length} tanpa verifikator</p>
        </div>
      `;
    }

    // Rekap per Admin
    const statsWrap = document.getElementById('sec-audit-admin-stats');
    if (statsWrap) {
      const map = new Map();
      rows.filter((r) => r.verifier || r.isConfirmed || r.isRejected).forEach((r) => {
        const key = r.verifier ? r.verifier.toLowerCase() : '__none__';
        if (!map.has(key)) {
          map.set(key, {
            label: key === '__none__' ? 'Tanpa Verifikator' : r.verifier,
            isOwner: key === OWNER_EMAIL,
            isNone: key === '__none__',
            approved: 0,
            rejected: 0,
            amount: 0
          });
        }
        const st = map.get(key);
        if (r.isConfirmed) { st.approved += 1; st.amount += r.total; }
        if (r.isRejected) st.rejected += 1;
      });
      const list = Array.from(map.values()).sort((a, b) => (a.isNone ? 1 : b.isNone ? -1 : b.amount - a.amount));
      statsWrap.innerHTML = list.length ? list.map((st) => `
        <div class="rounded-2xl border ${st.isNone ? 'border-amber-400/40 bg-amber-500/[0.06]' : 'border-white/10 bg-black/35'} p-3.5 space-y-1">
          <div class="flex items-center justify-between gap-2">
            <span class="font-mono text-[9px] px-2 py-0.5 rounded-full font-bold uppercase ${st.isNone ? 'bg-amber-400 text-obsidian' : st.isOwner ? 'bg-champagne text-obsidian' : 'bg-white/10 text-zinc-200'}">
              ${st.isNone ? 'PERLU CEK' : st.isOwner ? 'SUPER ADMIN' : 'STAF ADMIN'}
            </span>
            <span class="font-mono text-[10px] font-bold text-white tabular-nums">${formatRp(st.amount)}</span>
          </div>
          <p class="font-mono text-xs text-zinc-200 break-all">${escapeHtml(st.label)}</p>
          <p class="font-mono text-[9.5px] text-zinc-400">${st.approved} disetujui • ${st.rejected} ditolak</p>
        </div>
      `).join('') : `<div class="py-6 text-center font-mono text-xs text-zinc-500 rounded-2xl bg-black/30 border border-white/10">Belum ada riwayat verifikasi.</div>`;
    }

    // Anomali & Perubahan Sensitif
    const anomWrap = document.getElementById('sec-audit-anomalies');
    const anomCnt = document.getElementById('sec-audit-anomaly-count');
    if (anomCnt) anomCnt.textContent = `${anomalies.length} temuan`;
    if (anomWrap) {
      anomWrap.innerHTML = anomalies.length ? anomalies.map((l) => `
        <div class="rounded-2xl border ${l.severity === 'HIGH' ? 'border-red-400/35 bg-red-500/[0.05]' : 'border-amber-400/30 bg-amber-500/[0.05]'} p-3 space-y-1 font-mono text-[10px]">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-2 py-0.5 rounded-full border ${sevBadge(l.severity)} text-[8.5px]">${escapeHtml(l.action)}</span>
            ${l.target_ref ? `<span class="text-champagne font-bold">${escapeHtml(l.target_ref)}</span>` : ''}
            <span class="text-zinc-500">• ${formatWIB(l.created_at)}</span>
          </div>
          <p class="text-xs text-white font-sans font-medium">${escapeHtml(l.summary)}</p>
          ${l.diff_detail ? `<p class="text-zinc-300 bg-black/40 rounded-lg px-2.5 py-1 break-words">${escapeHtml(l.diff_detail)}</p>` : ''}
          <p class="text-zinc-400">Pelaku: <strong class="text-zinc-200">${escapeHtml(l.actor_email || l.actor_name || l.actor_type)}</strong></p>
        </div>
      `).join('') : `<div class="py-8 text-center font-mono text-xs text-emerald-300/80 rounded-2xl bg-emerald-500/[0.05] border border-emerald-400/20">✓ Tidak ada anomali hapus order, ubah harga besar, atau ubah rekening 7 hari terakhir.</div>`;
    }

    renderAuditLedger();
  }

  function getFilteredAuditRows() {
    const f = document.getElementById('sec-audit-filter')?.value || 'ALL';
    const q = (document.getElementById('sec-audit-search')?.value || '').trim().toLowerCase();
    return buildAuditRows().filter((r) => {
      if (f === 'ORDER' && r.kind !== 'ORDER') return false;
      if (f === 'PO' && r.kind !== 'PO') return false;
      if (f === 'VERIFIED' && !r.isConfirmed) return false;
      if (f === 'WAITING' && !r.isWaiting) return false;
      if (f === 'REJECTED' && !r.isRejected) return false;
      if (f === 'NO_VERIFIER' && !r.noVerifierAnomaly) return false;
      if (q) {
        const hay = `${r.code} ${r.name} ${r.phone} ${r.verifier} ${r.status} ${r.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderAuditLedger() {
    const wrap = document.getElementById('sec-audit-ledger');
    const cnt = document.getElementById('sec-audit-ledger-count');
    const rows = getFilteredAuditRows();
    if (cnt) cnt.textContent = `${rows.length} transaksi`;
    if (!wrap) return;
    if (!rows.length) {
      wrap.innerHTML = `<div class="py-10 text-center font-mono text-xs text-zinc-500">Tidak ada transaksi yang cocok dengan filter ini.</div>`;
      return;
    }

    wrap.innerHTML = rows.map((r) => {
      const stClass = r.isConfirmed ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
        : r.isWaiting ? 'bg-amber-400/15 border-amber-400/40 text-amber-200'
          : r.isRejected ? 'bg-red-500/20 border-red-400/40 text-red-300'
            : 'bg-white/[0.06] border-white/15 text-zinc-300';
      return `
        <div class="rounded-2xl border ${r.noVerifierAnomaly ? 'border-amber-400/40 bg-amber-500/[0.04]' : 'border-white/10 bg-black/35'} p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
              <span class="px-2 py-0.5 rounded-full bg-white/10 text-zinc-200 font-bold">${r.kind === 'PO' ? 'OPEN PO' : 'ORDER'}</span>
              <span class="text-champagne font-bold">${escapeHtml(r.code)}</span>
              <span class="px-2 py-0.5 rounded-full border ${stClass}">${escapeHtml(r.status)}</span>
              <span class="text-zinc-500">• ${formatWIB(r.createdAt)}</span>
            </div>
            <p class="text-sm text-white font-semibold">${escapeHtml(r.name)} <span class="font-mono text-xs text-zinc-400 font-normal">${r.phone ? `(${escapeHtml(r.phone)})` : ''}</span> — <span class="font-mono text-champagne tabular-nums">${formatRp(r.total)}</span></p>
            <p class="font-mono text-[10px] text-zinc-400">${escapeHtml(r.method)} • ${escapeHtml(r.detail)}</p>
            <p class="font-mono text-[9.5px] ${r.noVerifierAnomaly ? 'text-amber-300 font-bold' : 'text-zinc-400'}">
              ${r.verifier ? `Diverifikasi oleh: <strong class="text-ice">${escapeHtml(r.verifier)}</strong>${r.verifiedAt ? ` (${formatWIB(r.verifiedAt)})` : ''}` : (r.noVerifierAnomaly ? '⚠ Terkonfirmasi tanpa jejak email verifikator!' : 'Belum diverifikasi')}
              ${r.rejectReason ? ` • Alasan tolak: <span class="text-red-300">${escapeHtml(r.rejectReason)}</span>` : ''}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            ${r.proofPath ? `<button type="button" onclick="openAuditProof('${jsAttr(r.proofPath)}')" class="px-3.5 py-1.5 rounded-full bg-ice/15 border border-ice/35 text-ice font-mono text-[9.5px] font-bold uppercase hover:bg-ice hover:text-obsidian transition-colors">Lihat Bukti ↗</button>` : `<span class="font-mono text-[9px] text-zinc-600">Tanpa bukti</span>`}
          </div>
        </div>
      `;
    }).join('');
  }

  async function openAuditProof(path) {
    if (!SB || !path) return;
    const { data, error } = await SB.storage.from(PROOF_BUCKET).createSignedUrl(path, 120);
    if (error || !data?.signedUrl) {
      showToast('GAGAL BUKA BUKTI BAYAR');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  }

  function exportAuditExcel() {
    const rows = getFilteredAuditRows();
    if (!rows.length) {
      showToast('TIDAK ADA DATA AUDIT UNTUK DIEXPORT');
      return;
    }
    const headers = ['Tipe', 'Invoice', 'Waktu WIB', 'Status', 'Pembeli', 'No. WA', 'Metode', 'Total (Rp)', 'Detail', 'Diverifikasi Oleh', 'Waktu Verifikasi', 'Alasan Tolak', 'Anomali'];
    const bodyHtml = rows.map((r, idx) => {
      const bg = r.noVerifierAnomaly ? '#FEF3C7' : (r.isRejected ? '#FEE2E2' : (idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF'));
      return `<tr>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.kind === 'PO' ? 'OPEN PO' : 'ORDER')}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;mso-number-format:'\\@';font-weight:bold;">${excelText(r.code)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;white-space:nowrap;">${excelText(formatWIB(r.createdAt))}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.status)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.name)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(r.phone)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.method)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;text-align:right;mso-number-format:'#,##0';">${Math.round(r.total)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.detail)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.verifier || '-')}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;white-space:nowrap;">${excelText(r.verifiedAt ? formatWIB(r.verifiedAt) : '-')}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.rejectReason || '-')}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(r.noVerifierAnomaly ? 'TANPA VERIFIKATOR' : 'OK')}</td>
      </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8" /><title>Audit Pembayaran SNGK</title></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:10.5pt;">
  <table>
    <thead><tr>${headers.map((h) => `<th style="background:#141416;color:#E5DCC5;font-weight:bold;padding:8px 10px;border:1px solid #333;white-space:nowrap;">${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body></html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sngk-audit-pembayaran-${new Date().toISOString().slice(0, 10)}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`EXPORT ${rows.length} DATA AUDIT ✓`);
  }

  async function runSelfCheck(silent = false) {
    const grid = document.getElementById('sec-selfcheck-grid');
    const btn = document.getElementById('sec-selfcheck-btn');
    if (!SB || !grid) return;
    if (btn) { btn.disabled = true; btn.textContent = 'MEMERIKSA...'; }

    const t0 = performance.now();
    let pingMs = null;
    let dbOk = false;
    try {
      const { error } = await SB.from('store_settings').select('id').eq('id', 1).maybeSingle();
      if (!error) {
        dbOk = true;
        pingMs = Math.round(performance.now() - t0);
      }
    } catch { /* ignore */ }

    const [v7Check, v9Check, v10Check] = await Promise.all([
      SB.rpc('get_reserved_stock').then((r) => !r.error).catch(() => false),
      SB.rpc('is_owner').then((r) => !r.error && r.data === true).catch(() => false),
      SB.rpc('check_actor_blocked', { p_phone: '', p_device_id: '' }).then((r) => !r.error).catch(() => false)
    ]);

    const payOk = Boolean(settings && settings.bankAccountNo && settings.bankAccountNo !== '1922');
    const card = (label, value, sub, ok) => `
      <div class="rounded-2xl border ${ok ? 'border-emerald-400/25 bg-emerald-500/[0.05]' : 'border-amber-400/35 bg-amber-500/[0.07]'} p-3">
        <span class="block text-[9px] text-zinc-400 uppercase">${escapeHtml(label)}</span>
        <span class="block font-bold ${ok ? 'text-emerald-300' : 'text-amber-200'} mt-0.5 tabular-nums">${escapeHtml(value)}</span>
        <span class="block text-[9.5px] text-zinc-400 mt-0.5">${escapeHtml(sub)}</span>
      </div>`;

    grid.innerHTML = [
      card('Supabase Latency', dbOk ? `${pingMs} ms` : 'GAGAL', dbOk ? 'Koneksi database aktif' : 'Cek jaringan', dbOk),
      card('Security Engine', `v7:${v7Check ? 'OK' : '-'} • v9:${v9Check ? 'OK' : '-'} • v10:${v10Check ? 'OK' : 'BELUM'}`, v10Check ? 'Semua proteksi aktif' : 'Jalankan schema-security-v10.sql', v7Check && v9Check && v10Check),
      card('Rekening Pembayaran', payOk ? 'Siap Live' : 'Perlu Cek', payOk ? `${settings.bankName} terpasang` : 'No. rekening masih contoh/kosong', payOk),
      card('Status Toko', settings?.dropStatus === 'LIVE' ? 'LIVE' : (settings?.dropStatus || '-'), settings?.dropStatus === 'LIVE' ? 'Checkout normal' : 'Checkout dikunci', settings?.dropStatus === 'LIVE')
    ].join('');

    if (btn) { btn.disabled = false; btn.textContent = 'Jalankan Cek ↻'; }
    if (!silent) showToast('SELF-CHECK SELESAI ✓');
  }

  async function loadAccessPanel() {
    if (!SB) return;
    const warn = document.getElementById('sec-v10-warning');
    try {
      const [reqRes, ovRes, blkRes] = await Promise.all([
        SB.from('admin_access_requests').select('*').order('updated_at', { ascending: false }),
        SB.rpc('get_admin_overview'),
        SB.from('blocked_actors').select('*').order('created_at', { ascending: false })
      ]);

      const missing = (reqRes.error && /admin_access_requests|does not exist/i.test(reqRes.error.message || '')) ||
        (ovRes.error && ovRes.error.code === 'PGRST202');
      v10Missing = Boolean(missing);
      if (warn) warn.classList.toggle('hidden', !v10Missing);

      if (v10Missing) {
        updatePendingApprovalBadge(0);
        const rq = document.getElementById('sec-access-requests-list');
        if (rq) rq.innerHTML = `<div class="py-6 text-center font-mono text-xs text-zinc-500">Menunggu instalasi SQL v10.</div>`;
        return;
      }

      accessRequests = Array.isArray(reqRes.data) ? reqRes.data : [];
      adminOverview = Array.isArray(ovRes.data) ? ovRes.data : [];
      blockedActors = Array.isArray(blkRes.data) ? blkRes.data : [];

      const pendingCount = accessRequests.filter((r) => r.status === 'PENDING').length;
      updatePendingApprovalBadge(pendingCount);
      renderAccessRequests();
      renderAdminOverview();
      renderBlacklist();
    } catch {
      // Keep UI calm on transient errors
    }
  }

  function updatePendingApprovalBadge(count) {
    if (isReadOnlyViewer) count = 0;
    const badge = document.getElementById('sec-pending-req-badge');
    const banner = document.getElementById('sec-approval-banner');
    const bannerTxt = document.getElementById('sec-approval-banner-text');
    if (badge) {
      badge.textContent = String(count);
      badge.classList.toggle('hidden', count <= 0);
    }
    if (banner && bannerTxt) {
      banner.classList.toggle('hidden', count <= 0);
      if (count > 0) {
        bannerTxt.textContent = `🚨 Ada ${count} permintaan login Staf Admin menunggu konfirmasi Anda sebelum bisa masuk Admin Studio!`;
      }
    }
  }

  function renderAccessRequests() {
    const wrap = document.getElementById('sec-access-requests-list');
    if (!wrap) return;
    if (accessRequests.length === 0) {
      wrap.innerHTML = `<div class="py-8 text-center font-mono text-xs text-zinc-500 rounded-2xl bg-black/30 border border-white/10">Belum ada permintaan login dari Staf Admin.</div>`;
      return;
    }

    const badgeStyle = (st, expired) => {
      if (st === 'PENDING') return 'bg-red-500/20 border-red-400/50 text-red-300 font-bold';
      if (st === 'APPROVED' && !expired) return 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300';
      if (st === 'APPROVED' && expired) return 'bg-zinc-500/20 border-zinc-400/30 text-zinc-300';
      return 'bg-amber-500/15 border-amber-400/40 text-amber-200';
    };

    wrap.innerHTML = accessRequests.map((r) => {
      const nowMs = Date.now();
      const expired30 = r.status === 'APPROVED' && r.approved_until && new Date(r.approved_until).getTime() <= nowMs;
      const lastActRaw = r.last_active_at || r.decided_at || r.updated_at || r.created_at;
      const inactive7 = r.status === 'APPROVED' && lastActRaw && (nowMs - new Date(lastActRaw).getTime()) >= 7 * 86400000;
      const expired = expired30 || inactive7;
      const statusLabel = r.status === 'APPROVED'
        ? (inactive7 ? 'NONAKTIF > 7 HARI' : expired30 ? 'LEWAT 30 HARI' : 'DISETUJUI')
        : r.status === 'PENDING' ? 'MENUNGGU IZIN' : r.status === 'REVOKED' ? 'DICABUT' : 'DITOLAK';
      return `
        <div class="rounded-2xl border ${r.status === 'PENDING' ? 'border-red-400/45 bg-red-500/[0.06]' : 'border-white/10 bg-black/35'} p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div class="space-y-1 min-w-0">
            <div class="flex flex-wrap items-center gap-2 font-mono text-[9.5px]">
              <span class="px-2 py-0.5 rounded-full border ${badgeStyle(r.status, expired)}">${statusLabel}</span>
              <button type="button" onclick="filterByDevice('${escapeHtml(r.device_id)}')" class="text-champagne underline hover:text-white">${escapeHtml(r.device_id)}</button>
              <span class="text-zinc-500">• ${formatWIB(r.updated_at || r.created_at)}</span>
            </div>
            <p class="text-sm font-semibold text-white break-all">${escapeHtml(r.email)}</p>
            <p class="font-mono text-[10px] text-zinc-400">
              Perangkat: ${escapeHtml(r.device_info || '-')}
              ${r.approved_until && !expired ? ` • Wajib ulang: <strong class="text-emerald-300">${formatWIB(r.approved_until)}</strong>` : ''}
              ${lastActRaw && r.status === 'APPROVED' ? ` • Aktif terakhir: <span class="text-zinc-200">${formatWIB(lastActRaw)}</span>` : ''}
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            ${(r.status !== 'APPROVED' || expired) ? `
              <button type="button" onclick="decideAccess(${r.id}, 'APPROVE', 720)" class="px-3.5 py-2 rounded-full bg-emerald-400 text-obsidian font-mono text-[9.5px] font-bold uppercase hover:bg-emerald-300 transition-colors">Setujui 30 Hari</button>
            ` : ''}
            ${r.status === 'PENDING' ? `
              <button type="button" onclick="decideAccess(${r.id}, 'REJECT', 0)" class="px-3.5 py-2 rounded-full border border-red-400/40 text-red-300 font-mono text-[9.5px] font-bold uppercase hover:bg-red-500 hover:text-white transition-colors">Tolak</button>
            ` : ''}
            ${(r.status === 'APPROVED' && !expired) ? `
              <button type="button" onclick="toggleStaffSecurityView(${r.id}, ${r.can_view_security ? 'false' : 'true'})" class="px-3.5 py-2 rounded-full border ${r.can_view_security ? 'border-ice/50 bg-ice/15 text-ice' : 'border-white/20 text-zinc-300 hover:border-ice/40 hover:text-ice'} font-mono text-[9.5px] font-bold uppercase transition-colors">
                ${r.can_view_security ? 'Security View: ON' : 'Izinkan Lihat Security'}
              </button>
              <button type="button" onclick="decideAccess(${r.id}, 'REVOKE', 0)" class="px-3.5 py-2 rounded-full border border-red-400/45 bg-red-500/15 text-red-200 font-mono text-[9.5px] font-bold uppercase hover:bg-red-500 hover:text-white transition-colors">Cabut Akses</button>
            ` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  async function toggleStaffSecurityView(id, allow) {
    if (!SB || isReadOnlyViewer) return;
    const { data, error } = await SB.rpc('set_staff_security_view', {
      p_request_id: id,
      p_allow: Boolean(allow)
    });
    if (error) {
      if (error.code === 'PGRST202') {
        showToast('Jalankan supabase/schema-security-v11.sql dulu');
      } else {
        showToast(`GAGAL: ${error.message}`);
      }
      return;
    }
    if (data?.ok === false) {
      showToast(`GAGAL: ${data.error || 'Error'}`);
      return;
    }
    showToast(allow ? 'IZIN LIHAT SECURITY AKTIF (READ-ONLY) ✓' : 'IZIN LIHAT SECURITY DICABUT ✓');
    await loadAccessPanel();
  }

  async function decideAccess(id, decision, hours) {
    if (!SB || isReadOnlyViewer) return;
    if (decision === 'REVOKE' && !confirm('Cabut akses perangkat Staf Admin ini sekarang? Staf Admin akan langsung terkunci di database.')) return;
    const { data, error } = await SB.rpc('decide_admin_access', {
      p_request_id: id,
      p_decision: decision,
      p_hours: hours || 720
    });
    if (error || data?.ok === false) {
      showToast(`GAGAL: ${error?.message || data?.error || 'Error'}`);
      return;
    }
    const label = decision === 'APPROVE' ? 'DISETUJUI 30 HARI ✓' : decision === 'REVOKE' ? 'AKSES DICABUT ✓' : 'DITOLAK ✓';
    showToast(label);
    await loadAccessPanel();
  }

  function renderAdminOverview() {
    const wrap = document.getElementById('sec-admins-overview');
    if (!wrap) return;
    if (adminOverview.length === 0) {
      wrap.innerHTML = `<div class="col-span-full py-6 text-center font-mono text-xs text-zinc-500">Data admin belum tersedia.</div>`;
      return;
    }
    wrap.innerHTML = adminOverview.map((a) => `
      <div class="rounded-2xl border ${a.is_owner ? 'border-champagne/40 bg-champagne/[0.05]' : 'border-white/10 bg-black/35'} p-4 space-y-2">
        <div class="flex items-center justify-between gap-2">
          <span class="px-2 py-0.5 rounded-full font-mono text-[9px] font-bold uppercase ${a.is_owner ? 'bg-champagne text-obsidian' : 'bg-white/10 text-zinc-200'}">
            ${a.is_owner ? 'SUPER ADMIN' : 'STAF ADMIN'}
          </span>
          <span class="font-mono text-[9.5px] ${a.is_owner || a.active_approved_devices > 0 ? 'text-emerald-300' : 'text-zinc-500'}">
            ${a.is_owner ? 'Akses Penuh Permanen' : `${a.active_approved_devices || 0} perangkat aktif`}
          </span>
        </div>
        <p class="text-sm font-semibold text-white break-all">${escapeHtml(a.email)}</p>
        <div class="grid grid-cols-2 gap-2 pt-1 font-mono text-[9.5px] text-zinc-400">
          <div><span class="block text-zinc-500">Login Terakhir</span><span class="text-zinc-200">${a.last_sign_in_at ? formatWIB(a.last_sign_in_at) : '-'}</span></div>
          <div><span class="block text-zinc-500">Aksi (7 Hari)</span><span class="text-ice font-bold">${a.actions_7d || 0} event</span></div>
        </div>
      </div>
    `).join('');
  }

  function renderBlacklist() {
    const wrap = document.getElementById('sec-blacklist-list');
    if (!wrap) return;
    if (blockedActors.length === 0) {
      wrap.innerHTML = `<div class="py-6 text-center font-mono text-xs text-zinc-500 rounded-2xl bg-black/30 border border-white/10">Belum ada nomor WA atau perangkat yang diblokir.</div>`;
      return;
    }
    wrap.innerHTML = blockedActors.map((b) => `
      <div class="rounded-2xl border border-white/10 bg-black/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 space-y-0.5 font-mono text-[10px]">
          <div class="flex items-center gap-2">
            <span class="px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/35 text-red-300 text-[9px] font-bold">${escapeHtml(b.actor_type)}</span>
            <strong class="text-white text-xs break-all">${escapeHtml(b.actor_value)}</strong>
          </div>
          <p class="text-zinc-400">${escapeHtml(b.reason || '-')} • ${formatWIB(b.created_at)}</p>
        </div>
        ${isReadOnlyViewer ? '' : `<button type="button" onclick="unblockActor(${b.id})" class="px-3.5 py-1.5 rounded-full border border-emerald-400/40 text-emerald-300 font-mono text-[9.5px] uppercase hover:bg-emerald-400 hover:text-obsidian transition-colors">Buka Blokir</button>`}
      </div>
    `).join('');
  }

  async function submitManualBlock(e) {
    e.preventDefault();
    if (!SB || isReadOnlyViewer) return;
    const type = document.getElementById('blk-type').value;
    const val = document.getElementById('blk-value').value.trim();
    const reason = document.getElementById('blk-reason').value.trim() || 'Spam / penyalahgunaan';
    const { data, error } = await SB.rpc('block_actor', { p_type: type, p_value: val, p_reason: reason });
    if (error || data?.ok === false) {
      showToast(`GAGAL: ${error?.message || data?.error || 'Error'}`);
      return;
    }
    document.getElementById('blk-value').value = '';
    document.getElementById('blk-reason').value = '';
    showToast(`${type} DIBLOKIR ✓`);
    await loadAccessPanel();
  }

  async function quickBlockFromLog(deviceId, phone, label) {
    if (!SB || isReadOnlyViewer) return;
    if (v10Missing) {
      showToast('Jalankan schema-security-v10.sql dulu');
      return;
    }
    const targetType = phone ? 'PHONE' : 'DEVICE';
    const targetVal = phone || deviceId;
    if (!targetVal || targetVal === 'DEV-UNKNOWN') {
      showToast('Tidak ada WA / Device ID valid');
      return;
    }
    const reason = prompt(`Blokir ${targetType}: ${targetVal} (${label || 'Pelaku'})\nMasukkan alasan blokir:`, 'Spam / order fiktif');
    if (reason === null) return;
    const { data, error } = await SB.rpc('block_actor', { p_type: targetType, p_value: targetVal, p_reason: reason });
    if (error || data?.ok === false) {
      showToast(`GAGAL: ${error?.message || data?.error || 'Error'}`);
      return;
    }
    if (phone && deviceId && deviceId !== 'DEV-UNKNOWN') {
      await SB.rpc('block_actor', { p_type: 'DEVICE', p_value: deviceId, p_reason: reason });
    }
    showToast(`BERHASIL DIBLOKIR ✓`);
    await loadAccessPanel();
  }

  async function unblockActor(id) {
    if (!SB || isReadOnlyViewer || !confirm('Buka blokir pelaku ini?')) return;
    const { data, error } = await SB.rpc('unblock_actor', { p_id: id });
    if (error || data?.ok === false) {
      showToast(`GAGAL: ${error?.message || data?.error || 'Error'}`);
      return;
    }
    showToast('BLOKIR DIBUKA ✓');
    await loadAccessPanel();
  }

  function filterByDevice(devId) {
    if (!devId) return;
    deviceFilter = String(devId).toUpperCase();
    const chip = document.getElementById('sec-device-chip');
    const txt = document.getElementById('sec-device-chip-text');
    if (chip && txt) {
      txt.textContent = `Device: ${deviceFilter}`;
      chip.classList.remove('hidden');
    }
    setSecView('logs');
    renderTabs();
    renderLogs();
  }

  function clearDeviceFilter() {
    deviceFilter = '';
    const chip = document.getElementById('sec-device-chip');
    if (chip) chip.classList.add('hidden');
    renderTabs();
    renderLogs();
  }

  function extractPhoneFromLog(l) {
    const src = `${l.actor_name || ''} ${l.diff_detail || ''}`;
    const m = src.match(/WA:\s*([0-9+\-\s]{7,18})/i) || src.match(/\(([0-9+\-\s]{8,18})\)/);
    return m ? m[1].trim() : '';
  }

  function animateNumber(id, from, to) {
    const el = document.getElementById(id);
    if (!el) return;
    if (from === to) { el.textContent = String(to); return; }
    const start = performance.now();
    const dur = 520;
    const step = (now) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(from + (to - from) * eased));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function renderThreatRadar() {
    const shell = document.getElementById('sec-radar-shell');
    const badge = document.getElementById('sec-threat-badge');
    const msg = document.getElementById('sec-threat-msg');
    const intCard = document.getElementById('sec-integrity-card');
    if (!shell || !badge || !msg) return;

    const highCnt = logs.filter((l) => l.severity === 'HIGH').length;
    const warnCnt = logs.filter((l) => l.severity === 'WARN').length;
    const isLocked = settings && settings.dropStatus !== 'LIVE';
    const payChanged24h = logs.some(
      (l) => l.action === 'SECURITY_CONFIG_CHANGED' && (Date.now() - new Date(l.created_at).getTime()) < 86400000
    );

    if (intCard) intCard.setAttribute('data-alert', payChanged24h ? 'true' : 'false');

    if (isLocked || highCnt > 0) {
      shell.setAttribute('data-level', 'CRITICAL');
      badge.className = 'px-2 py-0.5 rounded-full bg-red-500/20 border border-red-400/45 font-mono text-[9px] font-bold text-red-300 uppercase';
      badge.textContent = isLocked ? 'LOCKDOWN' : `CRITICAL (${highCnt})`;
      msg.textContent = isLocked ? 'Toko Sedang Dikunci (CLOSED)' : `${highCnt} Aksi Risiko Tinggi Terdeteksi`;
    } else if (warnCnt > 0) {
      shell.setAttribute('data-level', 'ELEVATED');
      badge.className = 'px-2 py-0.5 rounded-full bg-amber-400/15 border border-amber-400/40 font-mono text-[9px] font-bold text-amber-200 uppercase';
      badge.textContent = `ELEVATED (${warnCnt})`;
      msg.textContent = `${warnCnt} Perubahan Penting 7 Hari Terakhir`;
    } else {
      shell.setAttribute('data-level', 'SAFE');
      badge.className = 'px-2 py-0.5 rounded-full bg-emerald-400/15 border border-emerald-400/35 font-mono text-[9px] font-bold text-emerald-300 uppercase';
      badge.textContent = 'NORMAL';
      msg.textContent = 'Sistem Aman & Terpantau';
    }
  }

  function renderWaveform() {
    const wrap = document.getElementById('sec-waveform');
    const peakEl = document.getElementById('sec-pulse-peak');
    if (!wrap) return;

    const pad = (n) => String(n).padStart(2, '0');
    const localKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const days = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      days.push({
        key: localKey(d),
        label: d.toLocaleDateString('id-ID', { weekday: 'short' }),
        count: 0,
        high: 0
      });
    }
    logs.forEach((l) => {
      const k = localKey(new Date(l.created_at));
      const slot = days.find((x) => x.key === k);
      if (slot) {
        slot.count += 1;
        if (l.severity === 'HIGH') slot.high += 1;
      }
    });

    const maxVal = Math.max(1, ...days.map((d) => d.count));
    if (peakEl) peakEl.textContent = `Peak: ${Math.max(...days.map((d) => d.count))} event/hari`;

    const w = 420;
    const h = 58;
    const px = 12;
    const py = 10;
    const pts = days.map((d, i) => ({
      x: px + (i / (days.length - 1)) * (w - px * 2),
      y: h - py - (d.count / maxVal) * (h - py * 2),
      ...d
    }));
    const lineD = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    const areaD = `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${h} L ${pts[0].x.toFixed(1)} ${h} Z`;
    const hasHigh = logs.some((l) => l.severity === 'HIGH');
    const stroke = hasHigh ? '#F87171' : '#E5DCC5';
    const lastPt = pts[pts.length - 1];

    wrap.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" class="w-full h-12 overflow-visible">
        <defs>
          <linearGradient id="secWaveGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${stroke}" stop-opacity="0.32" />
            <stop offset="100%" stop-color="${stroke}" stop-opacity="0" />
          </linearGradient>
        </defs>
        <path d="${areaD}" fill="url(#secWaveGrad)" />
        <path d="${lineD}" fill="none" stroke="${stroke}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" />
        ${pts.map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${p.high > 0 ? 3.5 : 2.2}" fill="${p.high > 0 ? '#F87171' : '#C4E4FF'}"><title>${p.label}: ${p.count} aktivitas${p.high > 0 ? ` (${p.high} HIGH)` : ''}</title></circle>`).join('')}
        <circle cx="${lastPt.x.toFixed(1)}" cy="${lastPt.y.toFixed(1)}" r="6" fill="none" stroke="${stroke}" stroke-width="1.2" opacity="0.65">
          <animate attributeName="r" values="3.5;10;3.5" dur="2.2s" repeatCount="indefinite" />
          <animate attributeName="opacity" values="0.85;0;0.85" dur="2.2s" repeatCount="indefinite" />
        </circle>
      </svg>
      <div class="flex justify-between font-mono text-[8.5px] text-zinc-500 px-1">
        ${days.map((d) => `<span>${d.label} <strong class="text-zinc-300">${d.count}</strong></span>`).join('')}
      </div>
    `;
  }

  async function testTelegramSecurityAlert() {
    if (!SB || !DB) return;
    showToast('MENGIRIM TES ALERT TELEGRAM...');
    try {
      const { data, error } = await SB.functions.invoke('notify-order', {
        body: {
          kind: 'order',
          code: 'SEC-TEST',
          name: currentUser?.email || 'Super Admin',
          notes: `🛡️ TES ALERT KEAMANAN dari Security Monitor (${DB.getDeviceInfo()})`
        }
      });
      if (error || data?.results?.telegram !== 'sent') {
        showToast('GAGAL KIRIM TES TELEGRAM');
        return;
      }
      showToast('TES ALERT TERKIRIM KE TELEGRAM ✓');
    } catch {
      showToast('GAGAL KIRIM TES TELEGRAM');
    }
  }

  function renderKPIs() {
    const highCnt = logs.filter((l) => l.severity === 'HIGH').length;
    const uploadCnt = logs.filter((l) => l.category === 'UPLOAD').length;
    const txCnt = logs.filter((l) => ['ORDER', 'PO'].includes(l.category)).length;
    const wrap = document.getElementById('sec-kpi-grid');
    if (!wrap) return;
    wrap.innerHTML = `
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Total Aktivitas (7 Hari)</p>
        <p id="kpi-sec-total" class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${lastKpiVals.total}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Auto-hapus &gt; 7 hari</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5 ${highCnt > 0 ? 'border-red-400/40' : ''}">
        <p class="font-mono text-[9px] tracking-[0.18em] text-red-300/80 uppercase">Alert Risiko Tinggi</p>
        <p id="kpi-sec-high" class="font-serif text-3xl sm:text-4xl font-semibold ${highCnt > 0 ? 'text-red-400' : 'text-emerald-300'} mt-1 tabular-nums">${lastKpiVals.high}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${highCnt > 0 ? 'Perlu dicek segera' : 'Tidak ada anomali'}</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Upload Media / Bukti</p>
        <p id="kpi-sec-upload" class="font-serif text-3xl sm:text-4xl font-semibold text-ice mt-1 tabular-nums">${lastKpiVals.upload}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Foto produk, PO, QRIS, bukti</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Aktivitas Order &amp; PO</p>
        <p id="kpi-sec-tx" class="font-serif text-3xl sm:text-4xl font-semibold text-champagne mt-1 tabular-nums">${lastKpiVals.tx}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${pendingOrders + pendingPO} menunggu verifikasi</p>
      </div>
    `;
    animateNumber('kpi-sec-total', lastKpiVals.total, logs.length);
    animateNumber('kpi-sec-high', lastKpiVals.high, highCnt);
    animateNumber('kpi-sec-upload', lastKpiVals.upload, uploadCnt);
    animateNumber('kpi-sec-tx', lastKpiVals.tx, txCnt);
    lastKpiVals = { total: logs.length, high: highCnt, upload: uploadCnt, tx: txCnt };
  }

  function renderIntegrityPanel() {
    const snap = document.getElementById('sec-payment-snapshot');
    const dropDesc = document.getElementById('sec-drop-desc');
    const lockBtn = document.getElementById('sec-lockdown-btn');
    if (!settings) return;

    if (snap) {
      snap.innerHTML = `
        <div class="rounded-2xl bg-black/40 border border-white/10 p-3">
          <span class="block text-[9px] text-zinc-500 uppercase">Bank / No. Rekening</span>
          <span class="block text-white font-bold mt-0.5 tabular-nums">${escapeHtml(settings.bankName || '-')} — ${escapeHtml(settings.bankAccountNo || 'Belum diisi')}</span>
        </div>
        <div class="rounded-2xl bg-black/40 border border-white/10 p-3">
          <span class="block text-[9px] text-zinc-500 uppercase">Atas Nama</span>
          <span class="block text-champagne font-bold mt-0.5">${escapeHtml(settings.bankAccountHolder || '-')}</span>
        </div>
        <div class="rounded-2xl bg-black/40 border border-white/10 p-3 flex items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="block text-[9px] text-zinc-500 uppercase">QRIS</span>
            <span class="block text-ice mt-0.5 truncate">${settings.qrisImageUrl ? 'Aktif (Terpasang)' : 'Belum diupload'}</span>
          </div>
          ${settings.qrisImageUrl ? `<a href="${escapeHtml(settings.qrisImageUrl)}" target="_blank" rel="noopener noreferrer" class="shrink-0 text-[9px] underline text-champagne">LIHAT ↗</a>` : ''}
        </div>
      `;
    }

    const isLive = settings.dropStatus === 'LIVE';
    if (dropDesc) {
      dropDesc.innerHTML = isLive
        ? `Status toko: <strong class="text-emerald-300">LIVE (Normal)</strong>. Gunakan tombol darurat jika terjadi spam/bug.`
        : `Status toko: <strong class="text-red-300">${escapeHtml(settings.dropStatus)} (TERKUNCI)</strong>. Semua checkout ditolak server.`;
    }
    if (lockBtn) {
      lockBtn.textContent = isLive ? 'LOCKDOWN TOKO SEKARANG' : 'BUKA KEMBALI TOKO (LIVE)';
      lockBtn.className = isLive
        ? 'w-full py-2.5 rounded-full border border-red-400/45 bg-red-500/15 text-red-200 font-mono text-[10px] font-bold tracking-[0.16em] uppercase hover:bg-red-500 hover:text-white transition-colors'
        : 'w-full py-2.5 rounded-full bg-emerald-400 text-obsidian font-mono text-[10px] font-bold tracking-[0.16em] uppercase hover:bg-emerald-300 transition-colors';
    }
  }

  function renderPendingNotice() {
    const bar = document.getElementById('sec-pending-bar');
    const txt = document.getElementById('sec-pending-text');
    const total = pendingOrders + pendingPO;
    if (!bar || !txt) return;
    bar.classList.toggle('hidden', total === 0);
    if (total > 0) {
      txt.textContent = `Ada ${pendingOrders} Order & ${pendingPO} Open PO menunggu verifikasi mutasi.`;
    }
  }

  async function toggleStoreLockdown() {
    if (!SB || !settings || isReadOnlyViewer) return;
    const isLive = settings.dropStatus === 'LIVE';
    const nextStatus = isLive ? 'CLOSED' : 'LIVE';
    const ok = confirm(
      isLive
        ? 'LOCKDOWN DARURAT: Tutup sementara semua checkout & tandai toko CLOSED di server?'
        : 'Buka kembali toko ke status LIVE agar pembeli bisa checkout?'
    );
    if (!ok) return;

    const { error } = await SB.from('store_settings').update({ drop_status: nextStatus }).eq('id', 1);
    if (error) {
      showToast(`GAGAL: ${error.message}`);
      return;
    }

    DB.notifyOrderEdge({
      kind: 'order',
      code: 'SECURITY-LOCKDOWN',
      name: currentUser?.email || 'Super Admin',
      notes: isLive ? '🔒 TOKO DI-LOCKDOWN (CLOSED) DARI SECURITY MONITOR' : '🔓 TOKO DIBUKA KEMBALI (LIVE)'
    });
    await refreshAll();
    showToast(isLive ? 'TOKO BERHASIL DI-LOCKDOWN' : 'TOKO DIBUKA KEMBALI (LIVE)');
  }

  function renderTabs() {
    const wrap = document.getElementById('sec-tabs');
    if (!wrap) return;
    wrap.innerHTML = TABS.map((t) => {
      const cnt = filterLogs(t.id, 'ALL', '').length;
      const active = activeTab === t.id;
      return `<button type="button" onclick="setSecTab('${t.id}')" class="nav-tab shrink-0 px-3.5 py-1.5 rounded-full font-mono text-[9.5px] tracking-[0.12em] uppercase ${active ? 'active' : ''}">${t.label} (${cnt})</button>`;
    }).join('');
  }

  function setSecTab(tab) {
    activeTab = tab;
    renderTabs();
    renderLogs();
  }

  function setTimeRange(range) {
    activeRange = range || '7D';
    document.querySelectorAll('.range-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.range === activeRange);
    });
    renderTabs();
    renderLogs();
  }

  function filterLogs(tab = activeTab, actor = document.getElementById('sec-actor-filter')?.value || 'ALL', q = (document.getElementById('sec-search')?.value || '').trim().toLowerCase()) {
    const now = Date.now();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    return logs.filter((l) => {
      const ts = new Date(l.created_at).getTime();
      if (activeRange === 'TODAY' && ts < todayStart.getTime()) return false;
      if (activeRange === '24H' && (now - ts) > 86400000) return false;
      if (activeRange === '3D' && (now - ts) > 3 * 86400000) return false;

      if (tab === 'HIGH' && l.severity !== 'HIGH') return false;
      if (tab === 'UPLOAD' && l.category !== 'UPLOAD') return false;
      if (tab === 'ORDER_PO' && !['ORDER', 'PO', 'WAITLIST'].includes(l.category)) return false;
      if (tab === 'ADMIN' && l.actor_type !== 'ADMIN') return false;
      if (tab === 'USER' && l.actor_type !== 'USER') return false;

      if (actor === 'OWNER' && String(l.actor_email || '').toLowerCase() !== OWNER_EMAIL) return false;
      if (actor === 'ADMIN2' && (l.actor_type !== 'ADMIN' || String(l.actor_email || '').toLowerCase() === OWNER_EMAIL || !l.actor_email)) return false;
      if (actor === 'USER' && l.actor_type !== 'USER') return false;

      if (deviceFilter && String(l.device_id || '').toUpperCase() !== deviceFilter) return false;

      if (q) {
        const hay = `${l.actor_email} ${l.actor_name} ${l.device_id} ${l.device_info} ${l.category} ${l.action} ${l.target_ref} ${l.summary} ${l.diff_detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function sevBadge(sev) {
    if (sev === 'HIGH') return 'bg-red-500/20 border-red-400/45 text-red-300 font-bold';
    if (sev === 'WARN') return 'bg-amber-400/15 border-amber-400/40 text-amber-200';
    return 'bg-ice/10 border-ice/30 text-ice';
  }

  function renderLogs() {
    const list = document.getElementById('sec-logs-list');
    const cnt = document.getElementById('sec-result-count');
    const rows = filterLogs();
    if (cnt) cnt.textContent = `${rows.length} aktivitas ditampilkan`;
    if (!list) return;

    if (rows.length === 0) {
      list.innerHTML = `<div class="py-12 text-center font-mono text-xs text-zinc-500">Belum ada log aktivitas yang cocok dengan filter ini.</div>`;
      return;
    }

    list.innerHTML = rows.map((l) => {
      const actorLabel = l.actor_email || l.actor_name || l.actor_type;
      const borderTint = l.severity === 'HIGH' ? 'border-red-400/35 bg-red-500/[0.04]' : 'border-white/10 bg-black/35';
      const isNew = hasInitialLoad && !seenLogIds.has(l.id);
      const flashCol = l.severity === 'HIGH' ? 'rgba(248,113,113,0.65)' : l.severity === 'WARN' ? 'rgba(251,191,36,0.5)' : 'rgba(196,228,255,0.45)';
      return `
        <div class="rounded-2xl border ${borderTint} ${isNew ? 'log-card-new' : ''} p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3" ${isNew ? `style="--flash-color:${flashCol}"` : ''}>
          ${l.media_url ? `<a href="${escapeHtml(l.media_url)}" target="_blank" rel="noopener noreferrer" class="shrink-0 self-start"><img src="${escapeHtml(l.media_url)}" alt="" class="w-14 h-16 rounded-xl object-cover border border-white/15 bg-black/60" /></a>` : ''}
          <div class="flex-1 min-w-0 space-y-1.5">
            <div class="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px]">
              <span class="px-2 py-0.5 rounded-full border ${sevBadge(l.severity)}">${escapeHtml(l.severity)}</span>
              <span class="px-2 py-0.5 rounded-full bg-white/[0.07] text-zinc-300">${escapeHtml(l.category)}</span>
              ${l.target_ref ? `<span class="text-champagne font-bold">${escapeHtml(l.target_ref)}</span>` : ''}
              <span class="text-zinc-500">• ${formatWIB(l.created_at)}</span>
            </div>
            <p class="text-sm text-white font-medium leading-snug">${escapeHtml(l.summary)}</p>
            ${l.diff_detail ? `<p class="font-mono text-[10px] text-zinc-300 bg-black/40 border border-white/[0.07] rounded-xl px-3 py-1.5 break-words">${escapeHtml(l.diff_detail)}</p>` : ''}
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[9.5px] text-zinc-400">
              <span>Pelaku: <strong class="text-zinc-200">${escapeHtml(actorLabel)}</strong></span>
              ${l.device_info ? `<span>Perangkat: ${escapeHtml(l.device_info)}</span>` : ''}
              ${l.device_id ? `<button type="button" onclick="filterByDevice('${jsAttr(l.device_id)}')" class="text-champagne underline hover:text-white" title="Lihat semua riwayat 7 hari dari perangkat ini">${escapeHtml(l.device_id)}</button>` : ''}
              ${l.media_url ? `<a href="${escapeHtml(l.media_url)}" target="_blank" rel="noopener noreferrer" class="text-ice underline">Buka Foto ↗</a>` : ''}
              ${(() => {
                if (isReadOnlyViewer) return '';
                const ph = extractPhoneFromLog(l);
                const canBlk = l.actor_type === 'USER' && (ph || (l.device_id && l.device_id !== 'DEV-UNKNOWN'));
                return canBlk ? `<button type="button" onclick="quickBlockFromLog('${jsAttr(l.device_id || '')}', '${jsAttr(ph)}', '${jsAttr(actorLabel)}')" class="px-2 py-0.5 rounded-full bg-red-500/15 border border-red-400/35 text-red-300 font-bold hover:bg-red-500 hover:text-white transition-colors">BLOKIR</button>` : '';
              })()}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  async function cleanupLogsManual() {
    if (!SB || isReadOnlyViewer || !confirm('Hapus semua riwayat aktivitas yang lebih tua dari 7 hari sekarang?\n(Data produk, pesanan, dan PO tetap aman.)')) return;
    const { data, error } = await SB.rpc('cleanup_activity_logs', { p_days: 7 });
    if (error) { showToast(`GAGAL: ${error.message}`); return; }
    await refreshAll();
    showToast(`DIBERSIHKAN ${data || 0} LOG LAMA ✓`);
  }

  function exportLogsExcel() {
    const rows = filterLogs();
    if (rows.length === 0) {
      showToast('TIDAK ADA LOG UNTUK DIEXPORT');
      return;
    }
    const headers = ['Waktu WIB', 'Risiko', 'Tipe', 'Pelaku / Email', 'Perangkat', 'Device ID', 'Kategori', 'Aksi', 'Target', 'Ringkasan', 'Detail Sebelum -> Sesudah', 'Link Foto'];
    const bodyHtml = rows.map((l, idx) => {
      const bg = l.severity === 'HIGH' ? '#FEE2E2' : (idx % 2 === 1 ? '#F7F5F0' : '#FFFFFF');
      return `<tr>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;white-space:nowrap;">${excelText(formatWIB(l.created_at))}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;font-weight:bold;">${excelText(l.severity)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.actor_type)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.actor_email || l.actor_name)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.device_info)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(l.device_id)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.category)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.action)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;mso-number-format:'\\@';">${excelText(l.target_ref)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.summary)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.diff_detail)}</td>
        <td style="background:${bg};padding:6px 9px;border:1px solid #D4D4D8;">${excelText(l.media_url)}</td>
      </tr>`;
    }).join('');

    const html = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head><meta charset="utf-8" /><title>Log Keamanan SNGK</title></head>
<body style="font-family:Calibri,Arial,sans-serif;font-size:10.5pt;">
  <table>
    <thead><tr>${headers.map((h) => `<th style="background:#141416;color:#E5DCC5;font-weight:bold;padding:8px 10px;border:1px solid #333;white-space:nowrap;">${escapeHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body></html>`;

    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dt = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `sngk-security-log-${activeTab.toLowerCase()}-${dt}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`EXPORT ${rows.length} LOG BERHASIL ✓`);
  }

  Object.assign(window, {
    submitOwnerLogin,
    logoutOwner,
    refreshAll,
    toggleAutoRefresh,
    setSecTab,
    setSecView,
    setTimeRange,
    runSelfCheck,
    loadAccessPanel,
    loadAuditPanel,
    renderAuditLedger,
    openAuditProof,
    exportAuditExcel,
    decideAccess,
    toggleStaffSecurityView,
    submitManualBlock,
    quickBlockFromLog,
    unblockActor,
    filterByDevice,
    clearDeviceFilter,
    testTelegramSecurityAlert,
    renderLogs,
    toggleStoreLockdown,
    cleanupLogsManual,
    exportLogsExcel
  });

  window.addEventListener('DOMContentLoaded', async () => {
    if (!SB) { setLoginError('Supabase SDK gagal dimuat.'); return; }
    const { data } = await SB.auth.getSession();
    if (data && data.session) await verifyOwnerAndBoot(data.session);
  });
})();
