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

  const TABS = [
    { id: 'ALL', label: 'Semua' },
    { id: 'HIGH', label: 'Alert Risiko' },
    { id: 'UPLOAD', label: 'Upload Foto' },
    { id: 'ORDER_PO', label: 'Order & PO' },
    { id: 'ADMIN', label: 'Admin' },
    { id: 'USER', label: 'User' }
  ];

  let currentUser = null;
  let logs = [];
  let settings = null;
  let pendingOrders = 0;
  let pendingPO = 0;
  let activeTab = 'ALL';
  let refreshTimer = null;
  let realtimeChannel = null;
  let toastTimer = null;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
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
    document.getElementById('sec-login-gate').classList.remove('hidden');
    document.getElementById('sec-app').classList.add('hidden');
  }

  function showApp() {
    document.getElementById('sec-login-gate').classList.add('hidden');
    document.getElementById('sec-app').classList.remove('hidden');
    const em = document.getElementById('sec-owner-email');
    if (em) em.textContent = currentUser?.email || OWNER_EMAIL;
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

    if (!isOwner) {
      await SB.auth.signOut();
      setLoginError('Akses ditolak. Halaman ini khusus akun Owner (swd.journey@gmail.com).');
      DB.logActivity({
        category: 'AUTH',
        action: 'LOGIN_FAIL',
        severity: 'HIGH',
        actor_name: email || 'Akun Non-Owner',
        summary: `Percobaan akses /security.html ditolak untuk ${email || 'anonim'}`
      });
      showGate();
      return;
    }

    currentUser = session.user;
    showApp();
    renderTabs();
    await refreshAll();
    subscribeRealtime();
    toggleAutoRefresh();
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
      summary: `Owner membuka Security Monitor (${email})`
    });
    await verifyOwnerAndBoot(data.session);
  }

  async function logoutOwner() {
    if (SB) {
      await DB.logActivity({
        category: 'AUTH',
        action: 'LOGOUT',
        severity: 'INFO',
        summary: `Owner logout dari Security Monitor (${currentUser?.email || ''})`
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
    if (!SB || realtimeChannel) return;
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

      renderKPIs();
      renderIntegrityPanel();
      renderPendingNotice();
      renderTabs();
      if (!logRes.error) renderLogs();
    } catch (err) {
      showToast(`ERROR: ${err.message}`);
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
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-white mt-1 tabular-nums">${logs.length}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Auto-hapus &gt; 7 hari</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5 ${highCnt > 0 ? 'border-red-400/40' : ''}">
        <p class="font-mono text-[9px] tracking-[0.18em] text-red-300/80 uppercase">Alert Risiko Tinggi</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold ${highCnt > 0 ? 'text-red-400' : 'text-emerald-300'} mt-1 tabular-nums">${highCnt}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${highCnt > 0 ? 'Perlu dicek segera' : 'Tidak ada anomali'}</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Upload Media / Bukti</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-ice mt-1 tabular-nums">${uploadCnt}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">Foto produk, PO, QRIS, bukti</p>
      </div>
      <div class="glass-panel rounded-3xl p-4 sm:p-5">
        <p class="font-mono text-[9px] tracking-[0.18em] text-zinc-500 uppercase">Aktivitas Order &amp; PO</p>
        <p class="font-serif text-3xl sm:text-4xl font-semibold text-champagne mt-1 tabular-nums">${txCnt}</p>
        <p class="font-mono text-[10px] text-zinc-400 mt-1">${pendingOrders + pendingPO} menunggu verifikasi</p>
      </div>
    `;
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
    if (!SB || !settings) return;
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
      name: currentUser?.email || 'Owner',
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

  function filterLogs(tab = activeTab, actor = document.getElementById('sec-actor-filter')?.value || 'ALL', q = (document.getElementById('sec-search')?.value || '').trim().toLowerCase()) {
    return logs.filter((l) => {
      if (tab === 'HIGH' && l.severity !== 'HIGH') return false;
      if (tab === 'UPLOAD' && l.category !== 'UPLOAD') return false;
      if (tab === 'ORDER_PO' && !['ORDER', 'PO', 'WAITLIST'].includes(l.category)) return false;
      if (tab === 'ADMIN' && l.actor_type !== 'ADMIN') return false;
      if (tab === 'USER' && l.actor_type !== 'USER') return false;

      if (actor === 'OWNER' && String(l.actor_email || '').toLowerCase() !== OWNER_EMAIL) return false;
      if (actor === 'ADMIN2' && (l.actor_type !== 'ADMIN' || String(l.actor_email || '').toLowerCase() === OWNER_EMAIL || !l.actor_email)) return false;
      if (actor === 'USER' && l.actor_type !== 'USER') return false;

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
      return `
        <div class="rounded-2xl border ${borderTint} p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3">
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
              ${l.device_id ? `<span class="text-zinc-500">${escapeHtml(l.device_id)}</span>` : ''}
              ${l.media_url ? `<a href="${escapeHtml(l.media_url)}" target="_blank" rel="noopener noreferrer" class="text-ice underline">Buka Foto ↗</a>` : ''}
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  async function cleanupLogsManual() {
    if (!SB || !confirm('Hapus semua riwayat aktivitas yang lebih tua dari 7 hari sekarang?\n(Data produk, pesanan, dan PO tetap aman.)')) return;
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
